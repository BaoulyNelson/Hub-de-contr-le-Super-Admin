import crypto from 'node:crypto';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import type { AdminProfile, HubProject, HubSettings, ProjectSnapshot, ProjectWithSnapshot } from '../src/domain/hub.ts';
import {
  consolidateKpis,
  evaluateProjectAlerts,
  isSnapshotStale,
} from '../src/domain/aggregation.ts';
import { PROJECT_ENVIRONMENTS, PROJECT_TYPES } from '../src/domain/telemetry.ts';
import {
  clearLoginFailures,
  clearSessionCookie,
  consumeRecoveryCode,
  createSessionPayload,
  generateRecoveryCodes,
  hashPassword,
  isHttpsRequest,
  isLoginLocked,
  isValidPinFormat,
  lockSessionPayload,
  matchesAdminIdentifier,
  recordLoginFailure,
  refreshSessionPayload,
  resolveAdminAuthConfig,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  stripDomainPrefix,
  unlockSessionPayload,
  verifyPassword,
  verifySessionToken,
  verifyTotp,
  type SessionPayload,
} from './auth.ts';
import { evaluatePasswordStrength } from '../src/lib/passwordPolicy.ts';
import { validateHttpsUrlSyntax } from './collector/ssrfGuard.ts';
import { TelemetryCollectorService } from './collector/scheduler.ts';
import {
  assertEncryptionKey,
  encryptToken,
  extractTokenLast4,
  isEncryptionKeyConfigured,
} from './crypto.ts';
import {
  buildGoogleAuthorizeUrl,
  consumeOAuthState,
  createOAuthState,
  exchangeGoogleCodeForUser,
  getGoogleRedirectUri,
  GOOGLE_CALLBACK_PATH,
  GOOGLE_STATE_COOKIE_NAME,
  isGoogleOAuthConfigured,
  renderOAuthCallbackHtml,
  type VerifiedGoogleUser,
} from './googleOAuth.ts';
import {
  stripProjectSecret,
  type HubRepository,
  type StoredProjectRecord,
} from './repository/HubRepository.ts';

declare module 'express-serve-static-core' {
  interface Request {
    hubSession?: SessionPayload;
  }
}

const PERIOD_HOURS: Record<string, number> = {
  '24h': 24,
  '7d': 24 * 7,
  '30d': 24 * 30,
  '90d': 24 * 90,
};

function apiError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message } });
}

const LoginBodySchema = z
  .object({
    email: z.string().trim().min(2, 'Identifiant requis').max(160).optional(),
    identifier: z.string().trim().min(2, 'Identifiant requis').max(160).optional(),
    password: z.string().min(1, 'Mot de passe ou PIN requis').max(256),
    totpCode: z.string().trim().max(12).optional(),
  })
  .refine((data) => Boolean(data.identifier?.trim() || data.email?.trim()), {
    message: 'Identifiant ou adresse e-mail requis',
  });

const SetupBodySchema = z
  .object({
    email: z.string().trim().min(2).max(160).optional(),
    identifier: z.string().trim().min(2).max(160).optional(),
    username: z.string().trim().min(2).max(80).optional(),
    password: z.string().min(10, 'Le mot de passe doit contenir au moins 10 caractères').max(128),
    pin: z.string().trim().regex(/^\d{4,8}$/, 'Le PIN doit contenir entre 4 et 8 chiffres').optional(),
  })
  .refine((data) => Boolean(data.identifier?.trim() || data.email?.trim()), {
    message: 'Identifiant ou adresse e-mail requis',
  });

const PinUpdateBodySchema = z.object({
  currentPassword: z.string().max(256).optional(),
  pin: z
    .union([
      z.string().trim().regex(/^\d{4,8}$/, 'Le code PIN doit contenir entre 4 et 8 chiffres.'),
      z.null(),
    ]),
});

const ChangePasswordBodySchema = z.object({
  currentPassword: z.string().max(256).optional(),
  newPassword: z.string().min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères').max(128),
});

const RegenerateRecoveryCodesBodySchema = z.object({
  currentPassword: z.string().max(256).optional(),
});

const ResetPasswordBodySchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide'),
  recoveryCode: z.string().trim().min(8, 'Code de secours invalide').max(32),
  newPassword: z.string().min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères').max(128),
});

const UnlockBodySchema = z.object({
  password: z.string().max(256).optional(),
  totpCode: z.string().trim().max(12).optional(),
  resumeDemo: z.boolean().optional(),
});

const ProjectCreateSchema = z.object({
  name: z.string().trim().min(2, 'Nom requis').max(120),
  code: z
    .string()
    .trim()
    .min(2, 'Code requis')
    .max(64)
    .regex(/^[a-z0-9_-]+$/i, 'Le code ne doit contenir que lettres, chiffres, tirets ou underscores'),
  type: z.enum(PROJECT_TYPES),
  environment: z.enum(PROJECT_ENVIRONMENTS),
  baseUrl: z.string().trim().url('URL de base invalide'),
  telemetryPath: z.string().trim().min(1).max(200).default('/api/superadmin/telemetry/summary/'),
  adminConsoleUrl: z.string().trim().url('URL console invalide').nullable().optional(),
  enabled: z.boolean().default(true),
  syncIntervalMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  token: z.string().trim().min(8, 'Le jeton doit contenir au moins 8 caractères').max(512),
});

const ProjectPatchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_-]+$/i)
    .optional(),
  type: z.enum(PROJECT_TYPES).optional(),
  environment: z.enum(PROJECT_ENVIRONMENTS).optional(),
  baseUrl: z.string().trim().url().optional(),
  telemetryPath: z.string().trim().min(1).max(200).optional(),
  adminConsoleUrl: z.string().trim().url().nullable().optional(),
  enabled: z.boolean().optional(),
  syncIntervalMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  token: z.string().trim().min(8).max(512).optional(),
});

const RotateTokenSchema = z.object({
  token: z.string().trim().min(8, 'Le nouveau jeton doit contenir au moins 8 caractères').max(512),
});

const TestConnectionSchema = z.object({
  baseUrl: z.string().trim().url('URL de base invalide'),
  telemetryPath: z.string().trim().min(1).max(200).default('/api/superadmin/telemetry/summary/'),
  token: z.string().trim().min(1).max(512).optional(),
});

export const SafeImageDataUrlSchema = z
  .string()
  .max(720_000, 'Image trop volumineuse (500 Ko maximum).')
  .regex(
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/,
    'Format d’image non pris en charge (PNG, JPEG ou WebP uniquement).',
  )
  .nullable();

const OptionalHttpsUrlSchema = z
  .string()
  .trim()
  .max(300)
  .refine((v) => {
    if (!v) return true;
    try {
      return new URL(v).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL HTTPS valide requise');

const PlatformConfigSchema = z.object({
  platformName: z.string().trim().min(2, 'Nom de plateforme requis').max(120),
  tagline: z.string().trim().max(200),
  organizationName: z.string().trim().max(120),
  logoDataUrl: SafeImageDataUrlSchema,
  supportEmail: z.string().trim().max(160),
  supportPhone: z.string().trim().max(60),
  address: z.string().trim().max(200),
  city: z.string().trim().max(100),
  country: z.string().trim().max(100),
  websiteUrl: OptionalHttpsUrlSchema,
});

const AdminProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Nom complet requis').max(120),
  username: z
    .string()
    .trim()
    .min(2, 'Nom d’utilisateur : 2 caractères minimum')
    .max(64, 'Nom d’utilisateur trop long')
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      'Le nom d’utilisateur ne doit contenir que lettres, chiffres, points, tirets ou underscores',
    )
    .optional(),
  jobTitle: z.string().trim().max(120),
  department: z.string().trim().max(120),
  email: z.string().trim().email('Adresse e-mail invalide').max(160),
  phone: z.string().trim().max(60),
  language: z.string().trim().min(2).max(60),
  city: z.string().trim().max(100),
  country: z.string().trim().max(100),
  websiteOrLinkedIn: OptionalHttpsUrlSchema,
  bio: z.string().trim().max(1000),
  avatarDataUrl: SafeImageDataUrlSchema,
});

const SettingsUpdateSchema = z.object({
  globalSyncIntervalMinutes: z.number().int().min(1).max(1440),
  idleTimeoutMinutes: z.number().int().min(1).max(240).default(10),
  timezone: z.string().trim().min(2).max(80),
  retentionDays: z.number().int().min(7).max(365),
  preferredMode: z.enum(['demo', 'live']),
  baseIndicativeCurrency: z.string().trim().regex(/^[A-Za-z]{3}$/).transform((s) => s.toUpperCase()),
  indicativeRatesPerBase: z.record(
    z.string().regex(/^[A-Za-z]{3}$/),
    z.number().positive(),
  ),
  thresholds: z.object({
    offlineMinutes: z.number().int().min(1).max(1440),
    highLatencyMs: z.number().int().min(50).max(30_000),
    pendingPaymentsMax: z.number().int().min(0).max(10_000),
    minMfaAdoptionPct: z.number().min(0).max(100),
    trialsExpiringWarnCount: z.number().int().min(0).max(10_000),
  }),
  platform: PlatformConfigSchema.optional(),
});

export function getEffectiveHubMode(): 'demo' | 'live' {
  if (process.env.NODE_ENV === 'production') return 'live';
  return process.env.HUB_MODE?.trim().toLowerCase() === 'live' ? 'live' : 'demo';
}

function validateHttpsConsoleUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') {
    throw new Error('L’URL de la console d’administration doit utiliser HTTPS.');
  }
  return parsed.toString();
}

export function createHubApp(options: {
  repo: HubRepository;
  collector: TelemetryCollectorService;
  exchangeGoogleCode?: (code: string, redirectUri: string) => Promise<VerifiedGoogleUser>;
  googleAuthConfigured?: () => boolean;
}): express.Express {
  const { repo, collector } = options;
  const exchangeGoogleCode = options.exchangeGoogleCode ?? exchangeGoogleCodeForUser;
  const checkGoogleAuthConfigured = options.googleAuthConfigured ?? isGoogleOAuthConfigured;
  const app = express();
  app.set('trust proxy', 1);

  const strictFrameDeny = process.env.HUB_STRICT_FRAME_DENY === 'true';
  const forceHttpsHeaders = process.env.HUB_FORCE_SECURE_COOKIE === 'true';

  app.use(
    helmet({
      frameguard: strictFrameDeny ? { action: 'deny' } : false,
      strictTransportSecurity: forceHttpsHeaders
        ? { maxAge: 31536000, includeSubDomains: true }
        : false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'https://*.googleusercontent.com'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: strictFrameDeny
            ? ["'none'"]
            : ["'self'", 'https://aistudio.google.com', 'https://*.google.com'],
          ...(forceHttpsHeaders ? {} : { upgradeInsecureRequests: null }),
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Protection CSRF : vérification de l'en-tête personnalisé + Origin sur toutes les mutations /api/hub/*
  const csrfMiddleware = (req: Request, res: Response, next: NextFunction): void => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      next();
      return;
    }

    const customHeader = req.get('X-Hub-CSRF');
    if (customHeader !== '1') {
      apiError(res, 403, 'CSRF_HEADER_MISSING', 'En-tête de sécurité CSRF requis.');
      return;
    }

    const origin = req.get('Origin');
    if (origin) {
      let originHost: string;
      try {
        originHost = new URL(origin).host;
      } catch {
        apiError(res, 403, 'INVALID_ORIGIN', 'Origine de requête invalide.');
        return;
      }
      const expectedHost = (req.get('X-Forwarded-Host') || req.get('Host') || '').split(',')[0].trim();
      if (expectedHost && originHost !== expectedHost) {
        apiError(res, 403, 'ORIGIN_MISMATCH', 'Origine de requête non autorisée.');
        return;
      }
    }

    next();
  };

  app.use('/api/hub', csrfMiddleware);

  app.get('/api/hub/share/logo', (req, res, next) => {
    void repo
      .getSettings()
      .then((settings) => {
        const dataUrl = settings.platform?.logoDataUrl;
        const match = dataUrl
          ? /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl)
          : null;
        res.setHeader('Cache-Control', 'public, max-age=300');

        if (match) {
          const contentType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1];
          res.type(contentType).send(Buffer.from(match[2], 'base64'));
          return;
        }

        res.sendFile(path.resolve(process.cwd(), 'public/share-default.png'), (err) => {
          if (err) next(err);
        });
      })
      .catch(next);
  });

  // Middleware de session super-admin (bloque aussi les sessions verrouillées)
  const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = verifySessionToken(rawCookie);
      if (!session) {
        if (rawCookie) clearSessionCookie(req, res);
        apiError(res, 401, 'UNAUTHORIZED', 'Authentification super-admin requise.');
        return;
      }
      if (!session.demo) {
        const authConfig = await resolveAdminAuthConfig(repo);
        if (authConfig.source === 'claimed' && (session.sv ?? 1) !== authConfig.sessionVersion) {
          clearSessionCookie(req, res);
          apiError(res, 401, 'SESSION_REVOKED', 'Session expirée suite à une modification du mot de passe.');
          return;
        }
      }
      if (session.locked) {
        apiError(res, 423, 'SESSION_LOCKED', 'Session verrouillée. Réauthentification requise.');
        return;
      }
      const refreshed = refreshSessionPayload(session);
      setSessionCookie(req, res, refreshed);
      req.hubSession = refreshed;
      next();
    } catch (err) {
      next(err);
    }
  };

  async function buildAuthStateResponse(params: {
    authenticated: boolean;
    locked?: boolean;
    authConfig: Awaited<ReturnType<typeof resolveAdminAuthConfig>>;
    adminEmail: string | null;
    expiresAt: string | null;
    overrideMode?: 'demo' | 'live';
  }) {
    const mode = params.overrideMode ?? getEffectiveHubMode();
    const settings = await repo.getSettings();
    const idleTimeoutMinutes = settings.idleTimeoutMinutes ?? 10;

    if (!params.authenticated) {
      return {
        authenticated: false,
        locked: false,
        mode,
        liveReady: isEncryptionKeyConfigured(),
        requiresSetup: params.authConfig.source === 'unconfigured',
        totpEnabled: Boolean(params.authConfig.totpSecret),
        demoLoginAllowed: getEffectiveHubMode() === 'demo',
        googleAuthEnabled: checkGoogleAuthConfigured(),
        adminEmail: null,
        adminUsername: null,
        adminDisplayName: null,
        adminAvatarDataUrl: null,
        platformLogoDataUrl: settings.platform?.logoDataUrl ?? null,
        companyName: null,
        idleTimeoutMinutes,
        pinEnabled: false,
        expiresAt: null,
        passwordSource: params.authConfig.source,
        passwordUpdatedAt: params.authConfig.passwordUpdatedAt,
        recoveryCodesRemaining: params.authConfig.recoveryCodesRemaining,
      };
    }

    const profile = await repo.getProfile();
    const companyName =
      settings.platform?.organizationName?.trim() ||
      settings.platform?.platformName?.trim() ||
      'HUB';

    return {
      authenticated: true,
      locked: Boolean(params.locked),
      mode,
      liveReady: isEncryptionKeyConfigured(),
      requiresSetup: params.authConfig.source === 'unconfigured',
      totpEnabled: Boolean(params.authConfig.totpSecret),
      demoLoginAllowed: getEffectiveHubMode() === 'demo',
      googleAuthEnabled: checkGoogleAuthConfigured(),
      adminEmail: params.adminEmail,
      adminUsername: profile.username?.trim() || params.authConfig.username || 'BaoulyNelson',
      adminDisplayName: profile.fullName || profile.username || params.authConfig.username || 'BaoulyNelson',
      adminAvatarDataUrl: profile.avatarDataUrl ?? null,
      platformLogoDataUrl: settings.platform?.logoDataUrl ?? null,
      companyName,
      idleTimeoutMinutes,
      pinEnabled: Boolean(params.authConfig.pinHash),
      expiresAt: params.expiresAt,
      passwordSource: params.authConfig.source,
      passwordUpdatedAt: params.authConfig.passwordUpdatedAt,
      recoveryCodesRemaining: params.authConfig.recoveryCodesRemaining,
    };
  }

  // ------------------------- Routes d'authentification -------------------------
  app.get('/api/hub/auth/me', async (req, res) => {
    const authConfig = await resolveAdminAuthConfig(repo);
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = verifySessionToken(rawCookie);

    if (
      session &&
      (session.demo || authConfig.source !== 'claimed' || (session.sv ?? 1) === authConfig.sessionVersion)
    ) {
      if (session.locked) {
        // Ne prolonge pas l'expiration pendant le verrouillage
        res.json(
          await buildAuthStateResponse({
            authenticated: true,
            locked: true,
            authConfig,
            adminEmail: session.sub,
            expiresAt: new Date(session.exp).toISOString(),
          }),
        );
        return;
      }

      const refreshed = refreshSessionPayload(session);
      setSessionCookie(req, res, refreshed);
      res.json(
        await buildAuthStateResponse({
          authenticated: true,
          locked: false,
          authConfig,
          adminEmail: refreshed.sub,
          expiresAt: new Date(refreshed.exp).toISOString(),
        }),
      );
      return;
    }

    if (rawCookie) {
      clearSessionCookie(req, res);
    }

    res.json(
      await buildAuthStateResponse({
        authenticated: false,
        locked: false,
        authConfig,
        adminEmail: null,
        expiresAt: null,
      }),
    );
  });

  app.post('/api/hub/auth/setup', async (req, res) => {
    const authConfig = await resolveAdminAuthConfig(repo);
    if (authConfig.source !== 'unconfigured') {
      apiError(res, 403, 'ALREADY_CONFIGURED', 'Le compte super-administrateur est déjà configuré.');
      return;
    }

    const parsed = SetupBodySchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Paramètres invalides.');
      return;
    }

    const rawIdentifier = (parsed.data.email ?? parsed.data.identifier ?? '').trim();
    const bare = stripDomainPrefix(rawIdentifier);
    let email: string;
    let username: string;

    if (bare.includes('@')) {
      email = bare.toLowerCase();
      username = parsed.data.username?.trim() || 'BaoulyNelson';
    } else {
      const normalizedBare = bare.toLowerCase();
      if (normalizedBare === 'baoulynelson' || normalizedBare === 'elconquistadorbaoulyn') {
        email = 'elconquistadorbaoulyn@hub.local';
        username = parsed.data.username?.trim() || 'BaoulyNelson';
      } else {
        const safeSlug = normalizedBare.replace(/[^a-z0-9._-]/g, '') || 'admin';
        email = `${safeSlug}@hub.local`;
        username = parsed.data.username?.trim() || bare;
      }
    }

    const strength = evaluatePasswordStrength(parsed.data.password, email);
    if (!strength.valid) {
      apiError(res, 400, 'WEAK_PASSWORD', strength.errorMessage ?? 'Mot de passe trop faible.');
      return;
    }

    const nowIso = new Date().toISOString();
    const passwordHash = hashPassword(parsed.data.password);
    const pinHash = parsed.data.pin ? hashPassword(parsed.data.pin) : null;
    const claimed = await repo.claimAdminCredentials({
      email,
      username,
      passwordHash,
      pinHash,
      pinUpdatedAt: pinHash ? nowIso : null,
      claimedAt: nowIso,
      passwordUpdatedAt: nowIso,
      sessionVersion: 1,
      recoveryCodes: [],
    });

    if (!claimed) {
      apiError(res, 409, 'ALREADY_CONFIGURED', 'Le compte super-administrateur a déjà été initialisé.');
      return;
    }

    const session = createSessionPayload(email, false, Date.now(), 1);
    setSessionCookie(req, res, session);

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: email,
      action: 'auth.setup',
      targetType: 'auth',
      targetId: null,
      targetLabel: email,
      summary: 'Initialisation du compte super-administrateur',
    });

    const updatedAuthConfig = await resolveAdminAuthConfig(repo);
    res.status(201).json(
      await buildAuthStateResponse({
        authenticated: true,
        locked: false,
        authConfig: updatedAuthConfig,
        adminEmail: email,
        expiresAt: new Date(session.exp).toISOString(),
      }),
    );
  });

  app.post('/api/hub/auth/login', async (req, res) => {
    const parsed = LoginBodySchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', 'Identifiants ou code 2FA invalides.');
      return;
    }

    const clientIp = req.ip || 'unknown';
    const rawIdentifier = (parsed.data.identifier ?? parsed.data.email ?? '').trim();
    const lockKey = rawIdentifier.toLowerCase();

    if (isLoginLocked(clientIp, lockKey)) {
      apiError(
        res,
        429,
        'TOO_MANY_ATTEMPTS',
        'Trop de tentatives de connexion. Patientez quelques minutes avant de réessayer.',
      );
      return;
    }

    const authConfig = await resolveAdminAuthConfig(repo);
    if (authConfig.source === 'unconfigured' || !authConfig.passwordHash || !authConfig.email) {
      apiError(res, 403, 'SETUP_REQUIRED', 'Veuillez d’abord initialiser le compte super-administrateur.');
      return;
    }

    const profile = await repo.getProfile();
    const identifierMatches = matchesAdminIdentifier(rawIdentifier, authConfig, profile);
    const candidateSecret = parsed.data.password;
    const passwordValid = verifyPassword(candidateSecret, authConfig.passwordHash);
    const pinValid = Boolean(
      authConfig.pinHash &&
        isValidPinFormat(candidateSecret) &&
        verifyPassword(candidateSecret.trim(), authConfig.pinHash),
    );
    const totpValid = authConfig.totpSecret
      ? verifyTotp(authConfig.totpSecret, parsed.data.totpCode ?? '')
      : true;

    if (!identifierMatches || (!passwordValid && !pinValid) || !totpValid) {
      recordLoginFailure(clientIp, lockKey);
      await repo.addAuditLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        actor: lockKey,
        action: 'auth.login_failed',
        targetType: 'auth',
        targetId: null,
        targetLabel: lockKey,
        summary: 'Tentative de connexion échouée',
      });
      apiError(res, 401, 'INVALID_CREDENTIALS', 'Identifiants ou code 2FA invalides.');
      return;
    }

    clearLoginFailures(clientIp, lockKey);
    const session = createSessionPayload(authConfig.email, false, Date.now(), authConfig.sessionVersion);
    setSessionCookie(req, res, session);

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: authConfig.email,
      action: 'auth.login',
      targetType: 'auth',
      targetId: null,
      targetLabel: authConfig.email,
      summary: pinValid && !passwordValid
        ? 'Connexion super-administrateur réussie via PIN'
        : 'Connexion super-administrateur réussie',
    });

    res.json(
      await buildAuthStateResponse({
        authenticated: true,
        locked: false,
        authConfig,
        adminEmail: authConfig.email,
        expiresAt: new Date(session.exp).toISOString(),
      }),
    );
  });

  app.post('/api/hub/auth/demo-login', async (req, res) => {
    if (getEffectiveHubMode() !== 'demo') {
      apiError(res, 403, 'DEMO_DISABLED', 'La connexion démo est désactivée en mode réel.');
      return;
    }

    const session = createSessionPayload('demo-superadmin@hub.local', true);
    setSessionCookie(req, res, session);

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: 'demo-superadmin@hub.local',
      action: 'auth.login',
      targetType: 'auth',
      targetId: null,
      targetLabel: 'Session démonstration',
      summary: 'Ouverture d’une session en mode démonstration',
    });

    const authConfig = await resolveAdminAuthConfig(repo);
    res.json(
      await buildAuthStateResponse({
        authenticated: true,
        locked: false,
        authConfig,
        adminEmail: session.sub,
        expiresAt: new Date(session.exp).toISOString(),
        overrideMode: 'demo',
      }),
    );
  });

  app.post('/api/hub/auth/lock', async (req, res) => {
    const authConfig = await resolveAdminAuthConfig(repo);
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = verifySessionToken(rawCookie);

    if (
      !session ||
      (!session.demo && authConfig.source === 'claimed' && (session.sv ?? 1) !== authConfig.sessionVersion)
    ) {
      if (rawCookie) clearSessionCookie(req, res);
      apiError(res, 401, 'UNAUTHORIZED', 'Authentification requise.');
      return;
    }

    const lockedPayload = lockSessionPayload(session);
    setSessionCookie(req, res, lockedPayload);

    if (!session.locked) {
      await repo.addAuditLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        actor: session.sub,
        action: 'auth.locked',
        targetType: 'auth',
        targetId: null,
        targetLabel: session.sub,
        summary: 'Verrouillage de la session Super-Admin',
      });
    }

    res.json(
      await buildAuthStateResponse({
        authenticated: true,
        locked: true,
        authConfig,
        adminEmail: session.sub,
        expiresAt: new Date(lockedPayload.exp).toISOString(),
        overrideMode: session.demo ? 'demo' : undefined,
      }),
    );
  });

  app.post('/api/hub/auth/unlock', async (req, res) => {
    const authConfig = await resolveAdminAuthConfig(repo);
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = verifySessionToken(rawCookie);

    if (
      !session ||
      (!session.demo && authConfig.source === 'claimed' && (session.sv ?? 1) !== authConfig.sessionVersion)
    ) {
      if (rawCookie) clearSessionCookie(req, res);
      apiError(res, 401, 'SESSION_EXPIRED', 'Votre session a expiré. Veuillez vous reconnecter.');
      return;
    }

    const parsed = UnlockBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', 'Paramètres de réauthentification invalides.');
      return;
    }

    const clientIp = req.ip || 'unknown';
    if (isLoginLocked(clientIp, session.sub)) {
      apiError(
        res,
        429,
        'TOO_MANY_ATTEMPTS',
        'Trop de tentatives de déverrouillage. Patientez quelques minutes avant de réessayer.',
      );
      return;
    }

    const hasServerPassword =
      (authConfig.source === 'claimed' || authConfig.source === 'env') && Boolean(authConfig.passwordHash);

    let verified = false;
    if (hasServerPassword && authConfig.passwordHash) {
      const candidateSecret = parsed.data.password ?? '';
      const pwdOk = candidateSecret.length > 0 && verifyPassword(candidateSecret, authConfig.passwordHash);
      const pinOk = Boolean(
        authConfig.pinHash &&
          isValidPinFormat(candidateSecret) &&
          verifyPassword(candidateSecret.trim(), authConfig.pinHash),
      );
      const totpOk = authConfig.totpSecret
        ? verifyTotp(authConfig.totpSecret, parsed.data.totpCode ?? '')
        : true;
      verified = (pwdOk || pinOk) && totpOk;
    } else if (session.demo && getEffectiveHubMode() === 'demo') {
      // En mode démonstration sans mot de passe local configuré, reprise explicite autorisée (jamais via mot de passe arbitraire)
      verified = parsed.data.resumeDemo === true && !parsed.data.password;
    }

    if (!verified) {
      recordLoginFailure(clientIp, session.sub);
      await repo.addAuditLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        actor: session.sub,
        action: 'auth.unlock_failed',
        targetType: 'auth',
        targetId: null,
        targetLabel: session.sub,
        summary: 'Tentative de déverrouillage échouée',
      });
      apiError(res, 401, 'INVALID_CREDENTIALS', 'Mot de passe ou code de vérification invalide.');
      return;
    }

    clearLoginFailures(clientIp, session.sub);
    const unlockedPayload = unlockSessionPayload(session);
    setSessionCookie(req, res, unlockedPayload);

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: session.sub,
      action: 'auth.unlocked',
      targetType: 'auth',
      targetId: null,
      targetLabel: session.sub,
      summary: 'Session déverrouillée après réauthentification',
    });

    res.json(
      await buildAuthStateResponse({
        authenticated: true,
        locked: false,
        authConfig,
        adminEmail: session.sub,
        expiresAt: new Date(unlockedPayload.exp).toISOString(),
        overrideMode: session.demo ? 'demo' : undefined,
      }),
    );
  });

  app.post('/api/hub/auth/change-password', requireAuth, async (req, res) => {
    if (req.hubSession?.demo) {
      apiError(
        res,
        403,
        'DEMO_SESSION',
        'La modification serveur du mot de passe est désactivée pour une session de démonstration.',
      );
      return;
    }

    const parsed = ChangePasswordBodySchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Données invalides.');
      return;
    }

    const authConfig = await resolveAdminAuthConfig(repo);
    if (authConfig.source === 'env') {
      apiError(
        res,
        403,
        'ENV_MANAGED',
        'Le mot de passe est verrouillé par la variable d’environnement HUB_ADMIN_PASSWORD_HASH.',
      );
      return;
    }

    const actorEmail = (authConfig.email ?? req.hubSession?.sub ?? 'superadmin@hub.local').toLowerCase();
    const strength = evaluatePasswordStrength(parsed.data.newPassword, actorEmail);
    if (!strength.valid) {
      apiError(res, 400, 'WEAK_PASSWORD', strength.errorMessage ?? 'Mot de passe trop faible.');
      return;
    }

    const nowIso = new Date().toISOString();
    let nextSessionVersion = 1;

    if (authConfig.source === 'unconfigured') {
      await repo.saveAdminCredentials({
        email: actorEmail,
        passwordHash: hashPassword(parsed.data.newPassword),
        claimedAt: nowIso,
        passwordUpdatedAt: nowIso,
        sessionVersion: 1,
        recoveryCodes: [],
      });
    } else {
      const currentStored = await repo.getAdminCredentials();
      if (!currentStored) {
        apiError(res, 500, 'CREDENTIALS_MISSING', 'Identifiants administrateur introuvables.');
        return;
      }
      const currentPwd = parsed.data.currentPassword ?? '';
      if (!currentPwd || !verifyPassword(currentPwd, currentStored.passwordHash)) {
        apiError(res, 401, 'INVALID_CURRENT_PASSWORD', 'Le mot de passe actuel est incorrect.');
        return;
      }
      if (verifyPassword(parsed.data.newPassword, currentStored.passwordHash)) {
        apiError(
          res,
          400,
          'SAME_PASSWORD',
          'Le nouveau mot de passe doit être différent du mot de passe actuel.',
        );
        return;
      }

      nextSessionVersion = (currentStored.sessionVersion ?? 1) + 1;
      await repo.saveAdminCredentials({
        ...currentStored,
        passwordHash: hashPassword(parsed.data.newPassword),
        passwordUpdatedAt: nowIso,
        sessionVersion: nextSessionVersion,
      });
    }

    const freshSession = createSessionPayload(actorEmail, false, Date.now(), nextSessionVersion);
    setSessionCookie(req, res, freshSession);

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: actorEmail,
      action: 'auth.password_changed',
      targetType: 'auth',
      targetId: null,
      targetLabel: actorEmail,
      summary: 'Mot de passe Super-Admin modifié (autres sessions révoquées)',
    });

    const updatedConfig = await resolveAdminAuthConfig(repo);
    res.json(
      await buildAuthStateResponse({
        authenticated: true,
        locked: false,
        authConfig: updatedConfig,
        adminEmail: actorEmail,
        expiresAt: new Date(freshSession.exp).toISOString(),
      }),
    );
  });

  app.post('/api/hub/auth/pin', requireAuth, async (req, res) => {
    if (req.hubSession?.demo) {
      apiError(
        res,
        403,
        'DEMO_SESSION',
        'La configuration serveur du code PIN est désactivée pour une session de démonstration.',
      );
      return;
    }

    const parsed = PinUpdateBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Code PIN invalide.');
      return;
    }

    const authConfig = await resolveAdminAuthConfig(repo);
    if (authConfig.source === 'env') {
      apiError(
        res,
        403,
        'ENV_MANAGED',
        'La gestion du code PIN local est désactivée lorsque HUB_ADMIN_PASSWORD_HASH est défini.',
      );
      return;
    }
    if (authConfig.source === 'unconfigured') {
      apiError(
        res,
        400,
        'PASSWORD_REQUIRED',
        'Définissez d’abord un mot de passe local avant d’activer un code PIN.',
      );
      return;
    }

    const currentStored = await repo.getAdminCredentials();
    if (!currentStored) {
      apiError(res, 500, 'CREDENTIALS_MISSING', 'Identifiants administrateur introuvables.');
      return;
    }

    const currentPwd = parsed.data.currentPassword ?? '';
    if (!currentPwd || !verifyPassword(currentPwd, currentStored.passwordHash)) {
      apiError(res, 401, 'INVALID_CURRENT_PASSWORD', 'Mot de passe actuel requis ou incorrect.');
      return;
    }

    const nowIso = new Date().toISOString();
    const nextPinHash = parsed.data.pin ? hashPassword(parsed.data.pin) : null;
    await repo.saveAdminCredentials({
      ...currentStored,
      pinHash: nextPinHash,
      pinUpdatedAt: nextPinHash ? nowIso : null,
    });

    const actor = req.hubSession?.sub ?? currentStored.email;
    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor,
      action: 'auth.pin_updated',
      targetType: 'auth',
      targetId: null,
      targetLabel: currentStored.email,
      summary: nextPinHash
        ? 'Code PIN rapide activé ou mis à jour'
        : 'Code PIN rapide désactivé',
    });

    const updatedConfig = await resolveAdminAuthConfig(repo);
    res.json(
      await buildAuthStateResponse({
        authenticated: true,
        locked: false,
        authConfig: updatedConfig,
        adminEmail: actor,
        expiresAt: new Date(req.hubSession!.exp).toISOString(),
      }),
    );
  });

  app.post('/api/hub/auth/recovery-codes/regenerate', requireAuth, async (req, res) => {
    if (req.hubSession?.demo) {
      apiError(
        res,
        403,
        'DEMO_SESSION',
        'La génération serveur de codes de secours est désactivée en session démonstration.',
      );
      return;
    }

    const parsed = RegenerateRecoveryCodesBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', 'Requête invalide.');
      return;
    }

    const authConfig = await resolveAdminAuthConfig(repo);
    if (authConfig.source === 'env') {
      apiError(
        res,
        403,
        'ENV_MANAGED',
        'Les codes de secours ne sont pas disponibles lorsque HUB_ADMIN_PASSWORD_HASH est défini.',
      );
      return;
    }
    if (authConfig.source === 'unconfigured') {
      apiError(
        res,
        400,
        'PASSWORD_REQUIRED',
        'Définissez d’abord un mot de passe local avant de générer des codes de secours.',
      );
      return;
    }

    const currentStored = await repo.getAdminCredentials();
    if (!currentStored) {
      apiError(res, 500, 'CREDENTIALS_MISSING', 'Identifiants administrateur introuvables.');
      return;
    }

    const currentPwd = parsed.data.currentPassword ?? '';
    if (!currentPwd || !verifyPassword(currentPwd, currentStored.passwordHash)) {
      apiError(res, 401, 'INVALID_CURRENT_PASSWORD', 'Mot de passe actuel requis ou incorrect.');
      return;
    }

    const { plainCodes, stored } = generateRecoveryCodes(8);
    await repo.saveAdminCredentials({
      ...currentStored,
      recoveryCodes: stored,
    });

    const actor = req.hubSession?.sub ?? currentStored.email;
    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor,
      action: 'auth.recovery_codes_regenerated',
      targetType: 'auth',
      targetId: null,
      targetLabel: currentStored.email,
      summary: 'Génération de 8 nouveaux codes de secours à usage unique',
    });

    res.json({
      codes: plainCodes,
      remaining: plainCodes.length,
    });
  });

  app.post('/api/hub/auth/reset-password', async (req, res) => {
    const parsed = ResetPasswordBodySchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Paramètres invalides.');
      return;
    }

    const clientIp = req.ip || 'unknown';
    const emailInput = parsed.data.email.toLowerCase();

    if (isLoginLocked(clientIp, emailInput)) {
      apiError(
        res,
        429,
        'TOO_MANY_ATTEMPTS',
        'Trop de tentatives. Patientez quelques minutes avant de réessayer.',
      );
      return;
    }

    const authConfig = await resolveAdminAuthConfig(repo);
    if (authConfig.source !== 'claimed') {
      apiError(
        res,
        403,
        'RESET_UNAVAILABLE',
        'La réinitialisation par code de secours n’est pas disponible pour cette configuration.',
      );
      return;
    }

    const currentStored = await repo.getAdminCredentials();
    if (!currentStored) {
      apiError(res, 403, 'RESET_UNAVAILABLE', 'Aucun compte local configuré.');
      return;
    }

    const emailMatches = emailInput === currentStored.email.toLowerCase();
    const consumed = consumeRecoveryCode(currentStored.recoveryCodes, parsed.data.recoveryCode);

    if (!emailMatches || !consumed.matched) {
      recordLoginFailure(clientIp, emailInput);
      await repo.addAuditLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        actor: emailInput,
        action: 'auth.login_failed',
        targetType: 'auth',
        targetId: null,
        targetLabel: emailInput,
        summary: 'Tentative de réinitialisation par code de secours échouée',
      });
      apiError(res, 401, 'INVALID_RECOVERY_CODE', 'Adresse e-mail ou code de secours invalide.');
      return;
    }

    const strength = evaluatePasswordStrength(parsed.data.newPassword, currentStored.email);
    if (!strength.valid) {
      apiError(res, 400, 'WEAK_PASSWORD', strength.errorMessage ?? 'Mot de passe trop faible.');
      return;
    }

    if (verifyPassword(parsed.data.newPassword, currentStored.passwordHash)) {
      apiError(
        res,
        400,
        'SAME_PASSWORD',
        'Le nouveau mot de passe doit être différent de l’ancien.',
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const nextSessionVersion = (currentStored.sessionVersion ?? 1) + 1;

    await repo.saveAdminCredentials({
      ...currentStored,
      passwordHash: hashPassword(parsed.data.newPassword),
      passwordUpdatedAt: nowIso,
      sessionVersion: nextSessionVersion,
      recoveryCodes: consumed.nextCodes,
    });

    clearLoginFailures(clientIp, emailInput);
    const freshSession = createSessionPayload(currentStored.email, false, Date.now(), nextSessionVersion);
    setSessionCookie(req, res, freshSession);

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: currentStored.email,
      action: 'auth.password_reset',
      targetType: 'auth',
      targetId: null,
      targetLabel: currentStored.email,
      summary: 'Réinitialisation du mot de passe via code de secours (sessions révoquées)',
    });

    const updatedConfig = await resolveAdminAuthConfig(repo);
    res.json(
      await buildAuthStateResponse({
        authenticated: true,
        locked: false,
        authConfig: updatedConfig,
        adminEmail: currentStored.email,
        expiresAt: new Date(freshSession.exp).toISOString(),
      }),
    );
  });

  app.get('/api/hub/auth/google/url', (req, res) => {
    if (!checkGoogleAuthConfigured()) {
      apiError(
        res,
        503,
        'GOOGLE_AUTH_DISABLED',
        'Définissez GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans vos secrets serveur pour activer Google OAuth.',
      );
      return;
    }

    const { state, nonce } = createOAuthState();
    const secure = isHttpsRequest(req);
    res.cookie(GOOGLE_STATE_COOKIE_NAME, nonce, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: GOOGLE_CALLBACK_PATH,
      maxAge: 10 * 60 * 1000,
    });

    const redirectUri = getGoogleRedirectUri(req);
    const url = buildGoogleAuthorizeUrl(state, redirectUri);
    res.json({ url });
  });

  app.get([GOOGLE_CALLBACK_PATH, `${GOOGLE_CALLBACK_PATH}/`], async (req, res) => {
    const errorParam = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[GOOGLE_STATE_COOKIE_NAME] as string | undefined;

    const secure = isHttpsRequest(req);
    res.clearCookie(GOOGLE_STATE_COOKIE_NAME, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: GOOGLE_CALLBACK_PATH,
    });

    if (errorParam) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Autorisation Google annulée ou refusée.'));
      return;
    }

    if (!code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'État OAuth invalide ou expiré. Réessayez.'));
      return;
    }

    if (!checkGoogleAuthConfigured()) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Connexion Google non configurée côté serveur.'));
      return;
    }

    const clientIp = req.ip || 'unknown';
    try {
      const redirectUri = getGoogleRedirectUri(req);
      const identity = await exchangeGoogleCode(code, redirectUri);
      const email = identity.email.toLowerCase();

      if (!identity.emailVerified) {
        res
          .status(403)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Votre adresse e-mail Google doit être vérifiée.'));
        return;
      }

      if (isLoginLocked(clientIp, email)) {
        res
          .status(429)
          .type('html')
          .send(
            renderOAuthCallbackHtml(
              false,
              'Trop de tentatives de connexion. Patientez quelques minutes avant de réessayer.',
            ),
          );
        return;
      }

      const authConfig = await resolveAdminAuthConfig(repo);
      const currentProfile = await repo.getProfile();
      const allowedEmails = new Set<string>();

      const envAllowlist = process.env.HUB_ALLOWED_GOOGLE_EMAILS?.trim();
      if (envAllowlist) {
        for (const item of envAllowlist.split(',')) {
          const normalized = item.trim().toLowerCase();
          if (normalized) allowedEmails.add(normalized);
        }
      }
      if (authConfig.source === 'claimed' && authConfig.email) {
        allowedEmails.add(authConfig.email.toLowerCase());
      } else if (authConfig.source === 'env' && process.env.HUB_ADMIN_EMAIL?.trim()) {
        allowedEmails.add(process.env.HUB_ADMIN_EMAIL.trim().toLowerCase());
      }
      if (
        currentProfile.email &&
        currentProfile.email !== 'superadmin@plateforme.ht' &&
        !currentProfile.email.endsWith('.local')
      ) {
        allowedEmails.add(currentProfile.email.trim().toLowerCase());
      }

      if (allowedEmails.size > 0 && !allowedEmails.has(email)) {
        recordLoginFailure(clientIp, email);
        await repo.addAuditLog({
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          actor: email,
          action: 'auth.login_failed',
          targetType: 'auth',
          targetId: null,
          targetLabel: email,
          summary: 'Tentative de connexion Google Cloud OAuth refusée (compte non autorisé)',
        });
        res
          .status(403)
          .type('html')
          .send(
            renderOAuthCallbackHtml(
              false,
              'Ce compte Google n’est pas autorisé à accéder à ce Hub Super-Admin.',
            ),
          );
        return;
      }

      if (allowedEmails.size === 0) {
        await repo.saveProfile({
          ...currentProfile,
          email,
          fullName:
            currentProfile.fullName === 'Super-Administrateur' && identity.name
              ? identity.name
              : currentProfile.fullName,
        });
      }

      clearLoginFailures(clientIp, email);
      const mode = getEffectiveHubMode();
      const session = createSessionPayload(email, mode === 'demo', Date.now(), authConfig.sessionVersion);
      setSessionCookie(req, res, session);

      await repo.addAuditLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        actor: email,
        action: 'auth.login',
        targetType: 'auth',
        targetId: null,
        targetLabel: email,
        summary: 'Connexion Super-Admin via Google Cloud OAuth',
      });

      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Erreur callback Google OAuth:', err);
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            err instanceof Error ? err.message : 'Erreur lors de la validation Google OAuth.',
          ),
        );
    }
  });

  app.post('/api/hub/auth/logout', async (req, res) => {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = verifySessionToken(rawCookie);
    clearSessionCookie(req, res);

    if (session) {
      await repo.addAuditLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        actor: session.sub,
        action: 'auth.logout',
        targetType: 'auth',
        targetId: null,
        targetLabel: session.sub,
        summary: 'Déconnexion du Hub',
      });
    }
    res.json({ ok: true });
  });

  // ------------------------- Helpers métier -------------------------
  async function buildOverview(period: string) {
    const settings = await repo.getSettings();
    const records = await repo.getProjects();
    const latestMap = await repo.getLatestSnapshotsByProject();
    const hours = PERIOD_HOURS[period] ?? 24 * 7;
    const sinceIso = new Date(Date.now() - hours * 3600_000).toISOString();

    const publicProjects: HubProject[] = records.map(stripProjectSecret);
    const alerts = evaluateProjectAlerts(publicProjects, latestMap, settings);

    const projects: ProjectWithSnapshot[] = await Promise.all(
      publicProjects.map(async (project) => {
        const latestSnapshot = latestMap.get(project.id) ?? null;
        const history = await repo.getSnapshots(project.id, sinceIso);
        const trend = history
          .map((s) => s.summary.tenants?.active)
          .filter((v): v is number => typeof v === 'number');
        const projectAlertsCount = alerts.filter((a) => a.projectId === project.id).length;

        return {
          project,
          latestSnapshot,
          isStale:
            project.enabled &&
            isSnapshotStale(
              project.lastSyncSuccessAt,
              project.syncIntervalMinutes,
              settings.globalSyncIntervalMinutes,
            ),
          openAlertsCount: projectAlertsCount,
          activeTenantsTrend: trend.slice(-24),
        };
      }),
    );

    return {
      mode: getEffectiveHubMode(),
      liveReady: isEncryptionKeyConfigured(),
      generatedAt: new Date().toISOString(),
      kpis: consolidateKpis(projects, alerts, settings),
      projects,
      settings,
    };
  }

  // ------------------------- Routes protégées -------------------------
  app.get('/api/hub/overview', requireAuth, async (req, res) => {
    const period = typeof req.query.period === 'string' ? req.query.period : '7d';
    const overview = await buildOverview(period);
    res.json(overview);
  });

  app.get('/api/hub/projects', requireAuth, async (_req, res) => {
    const records = await repo.getProjects();
    res.json({ projects: records.map(stripProjectSecret) });
  });

  app.post('/api/hub/projects', requireAuth, async (req, res) => {
    if (!isEncryptionKeyConfigured()) {
      apiError(
        res,
        503,
        'ENCRYPTION_KEY_MISSING',
        'HUB_ENCRYPTION_KEY manquante : impossible de chiffrer le jeton du projet.',
      );
      return;
    }

    const parsed = ProjectCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Données de projet invalides.');
      return;
    }

    const data = parsed.data;
    try {
      validateHttpsUrlSyntax(data.baseUrl);
      validateHttpsConsoleUrl(data.adminConsoleUrl);
    } catch (err) {
      apiError(res, 400, 'INVALID_URL', err instanceof Error ? err.message : 'URL invalide.');
      return;
    }

    const existing = await repo.getProjects();
    if (existing.some((p) => p.code.toLowerCase() === data.code.toLowerCase())) {
      apiError(res, 409, 'DUPLICATE_CODE', 'Un projet avec ce code existe déjà.');
      return;
    }

    assertEncryptionKey();
    const encryptedToken = encryptToken(data.token);
    const nowIso = new Date().toISOString();

    const record: StoredProjectRecord = {
      id: crypto.randomUUID(),
      name: data.name,
      code: data.code.toLowerCase(),
      type: data.type,
      environment: data.environment,
      baseUrl: data.baseUrl.replace(/\/+$/, ''),
      telemetryPath: data.telemetryPath.startsWith('/') ? data.telemetryPath : `/${data.telemetryPath}`,
      adminConsoleUrl: data.adminConsoleUrl ?? null,
      enabled: data.enabled,
      syncIntervalMinutes: data.syncIntervalMinutes ?? null,
      tokenConfigured: true,
      tokenLast4: extractTokenLast4(data.token),
      encryptedToken,
      status: data.enabled ? 'never_synced' : 'disabled',
      lastSyncAttemptAt: null,
      lastSyncSuccessAt: null,
      lastLatencyMs: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      consecutiveFailures: 0,
      appVersion: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await repo.saveProject(record);
    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: req.hubSession?.sub ?? 'superadmin',
      action: 'project.created',
      targetType: 'project',
      targetId: record.id,
      targetLabel: record.name,
      summary: `Ajout du projet ${record.name} (${record.code})`,
    });

    res.status(201).json({ project: stripProjectSecret(record) });
  });

  app.patch('/api/hub/projects/:id', requireAuth, async (req, res) => {
    const existing = await repo.getProjectById(req.params.id);
    if (!existing) {
      apiError(res, 404, 'NOT_FOUND', 'Projet introuvable.');
      return;
    }

    const parsed = ProjectPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Données invalides.');
      return;
    }

    const patch = parsed.data;
    try {
      if (patch.baseUrl) validateHttpsUrlSyntax(patch.baseUrl);
      if (patch.adminConsoleUrl !== undefined) validateHttpsConsoleUrl(patch.adminConsoleUrl);
    } catch (err) {
      apiError(res, 400, 'INVALID_URL', err instanceof Error ? err.message : 'URL invalide.');
      return;
    }

    let encryptedToken = existing.encryptedToken;
    let tokenConfigured = existing.tokenConfigured;
    let tokenLast4 = existing.tokenLast4;

    if (patch.token) {
      if (!isEncryptionKeyConfigured()) {
        apiError(
          res,
          503,
          'ENCRYPTION_KEY_MISSING',
          'HUB_ENCRYPTION_KEY manquante : impossible de chiffrer le jeton.',
        );
        return;
      }
      encryptedToken = encryptToken(patch.token);
      tokenConfigured = true;
      tokenLast4 = extractTokenLast4(patch.token);
    }

    const nextEnabled = patch.enabled !== undefined ? patch.enabled : existing.enabled;
    const nextStatus =
      !nextEnabled
        ? 'disabled'
        : existing.status === 'disabled'
          ? existing.lastSyncSuccessAt
            ? 'online'
            : 'never_synced'
          : existing.status;

    const nowIso = new Date().toISOString();
    const updated: StoredProjectRecord = {
      ...existing,
      name: patch.name ?? existing.name,
      code: patch.code ? patch.code.toLowerCase() : existing.code,
      type: patch.type ?? existing.type,
      environment: patch.environment ?? existing.environment,
      baseUrl: patch.baseUrl ? patch.baseUrl.replace(/\/+$/, '') : existing.baseUrl,
      telemetryPath: patch.telemetryPath
        ? patch.telemetryPath.startsWith('/')
          ? patch.telemetryPath
          : `/${patch.telemetryPath}`
        : existing.telemetryPath,
      adminConsoleUrl:
        patch.adminConsoleUrl !== undefined ? patch.adminConsoleUrl : existing.adminConsoleUrl,
      enabled: nextEnabled,
      syncIntervalMinutes:
        patch.syncIntervalMinutes !== undefined
          ? patch.syncIntervalMinutes
          : existing.syncIntervalMinutes,
      encryptedToken,
      tokenConfigured,
      tokenLast4,
      status: nextStatus,
      updatedAt: nowIso,
    };

    await repo.saveProject(updated);
    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: req.hubSession?.sub ?? 'superadmin',
      action:
        patch.enabled !== undefined && Object.keys(patch).length === 1
          ? 'project.toggled'
          : 'project.updated',
      targetType: 'project',
      targetId: updated.id,
      targetLabel: updated.name,
      summary: `Mise à jour du projet ${updated.name}`,
    });

    res.json({ project: stripProjectSecret(updated) });
  });

  app.delete('/api/hub/projects/:id', requireAuth, async (req, res) => {
    const existing = await repo.getProjectById(req.params.id);
    if (!existing) {
      apiError(res, 404, 'NOT_FOUND', 'Projet introuvable.');
      return;
    }

    await repo.deleteProject(existing.id);
    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: req.hubSession?.sub ?? 'superadmin',
      action: 'project.deleted',
      targetType: 'project',
      targetId: existing.id,
      targetLabel: existing.name,
      summary: `Suppression du projet ${existing.name} (${existing.code})`,
    });

    res.json({ ok: true });
  });

  app.post('/api/hub/projects/:id/rotate-token', requireAuth, async (req, res) => {
    if (!isEncryptionKeyConfigured()) {
      apiError(
        res,
        503,
        'ENCRYPTION_KEY_MISSING',
        'HUB_ENCRYPTION_KEY manquante : impossible de chiffrer le nouveau jeton.',
      );
      return;
    }

    const existing = await repo.getProjectById(req.params.id);
    if (!existing) {
      apiError(res, 404, 'NOT_FOUND', 'Projet introuvable.');
      return;
    }

    const parsed = RotateTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Jeton invalide.');
      return;
    }

    const nowIso = new Date().toISOString();
    const updated: StoredProjectRecord = {
      ...existing,
      encryptedToken: encryptToken(parsed.data.token),
      tokenConfigured: true,
      tokenLast4: extractTokenLast4(parsed.data.token),
      updatedAt: nowIso,
    };

    await repo.saveProject(updated);
    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: req.hubSession?.sub ?? 'superadmin',
      action: 'project.token_rotated',
      targetType: 'project',
      targetId: updated.id,
      targetLabel: updated.name,
      summary: `Rotation du jeton pour ${updated.name} (****${updated.tokenLast4})`,
    });

    res.json({ project: stripProjectSecret(updated) });
  });

  app.post('/api/hub/projects/:id/test', requireAuth, async (req, res) => {
    const project = await repo.getProjectById(req.params.id);
    if (!project) {
      apiError(res, 404, 'NOT_FOUND', 'Projet introuvable.');
      return;
    }

    const parsed = TestConnectionSchema.safeParse({
      baseUrl: req.body?.baseUrl ?? project.baseUrl,
      telemetryPath: req.body?.telemetryPath ?? project.telemetryPath,
      token: req.body?.token,
    });

    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Paramètres invalides.');
      return;
    }

    let tokenToUse = parsed.data.token;
    if (!tokenToUse) {
      if (!project.encryptedToken || !isEncryptionKeyConfigured()) {
        apiError(res, 400, 'TOKEN_MISSING', 'Aucun jeton disponible pour tester la connexion.');
        return;
      }
      const { decryptToken } = await import('./crypto.ts');
      tokenToUse = decryptToken(project.encryptedToken);
    }

    const settings = await repo.getSettings();
    const result = await collector.testConnection({
      baseUrl: parsed.data.baseUrl,
      telemetryPath: parsed.data.telemetryPath,
      token: tokenToUse,
      highLatencyMs: settings.thresholds.highLatencyMs,
    });

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: req.hubSession?.sub ?? 'superadmin',
      action: 'project.tested',
      targetType: 'project',
      targetId: project.id,
      targetLabel: project.name,
      summary: `Test de connexion ${project.name} : ${result.schemaValid ? 'valide' : result.message}`,
    });

    res.json(result);
  });

  app.post('/api/hub/projects/test-draft', requireAuth, async (req, res) => {
    const parsed = TestConnectionSchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.token) {
      apiError(res, 400, 'INVALID_INPUT', 'URL, chemin et jeton sont requis pour le test.');
      return;
    }
    const settings = await repo.getSettings();
    const result = await collector.testConnection({
      baseUrl: parsed.data.baseUrl,
      telemetryPath: parsed.data.telemetryPath,
      token: parsed.data.token,
      highLatencyMs: settings.thresholds.highLatencyMs,
    });
    res.json(result);
  });

  app.post('/api/hub/projects/:id/sync', requireAuth, async (req, res) => {
    const updated = await collector.syncProject(req.params.id);
    if (!updated) {
      apiError(res, 404, 'NOT_FOUND', 'Projet introuvable.');
      return;
    }

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: req.hubSession?.sub ?? 'superadmin',
      action: 'project.synced',
      targetType: 'project',
      targetId: updated.id,
      targetLabel: updated.name,
      summary: `Synchronisation manuelle de ${updated.name} (statut : ${updated.status})`,
    });

    res.json({ project: updated });
  });

  app.post('/api/hub/sync-all', requireAuth, async (req, res) => {
    const summary = await collector.syncAllEnabled();
    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: req.hubSession?.sub ?? 'superadmin',
      action: 'sync.all',
      targetType: 'system',
      targetId: null,
      targetLabel: 'Tous les projets',
      summary: `Synchronisation globale : ${summary.synced} réussi(s), ${summary.failed} en échec`,
    });
    res.json(summary);
  });

  app.get('/api/hub/projects/:id/snapshots', requireAuth, async (req, res) => {
    const project = await repo.getProjectById(req.params.id);
    if (!project) {
      apiError(res, 404, 'NOT_FOUND', 'Projet introuvable.');
      return;
    }
    const period = typeof req.query.period === 'string' ? req.query.period : '30d';
    const hours = PERIOD_HOURS[period] ?? 24 * 30;
    const sinceIso = new Date(Date.now() - hours * 3600_000).toISOString();
    const snapshots = await repo.getSnapshots(project.id, sinceIso);
    res.json({ snapshots });
  });

  app.get('/api/hub/projects/:id/sync-log', requireAuth, async (req, res) => {
    const project = await repo.getProjectById(req.params.id);
    if (!project) {
      apiError(res, 404, 'NOT_FOUND', 'Projet introuvable.');
      return;
    }
    const logs = await repo.getSyncLogs(project.id, 100);
    res.json({ logs });
  });

  app.get('/api/hub/alerts', requireAuth, async (_req, res) => {
    const settings = await repo.getSettings();
    const records = await repo.getProjects();
    const latestMap = await repo.getLatestSnapshotsByProject();
    const alerts = evaluateProjectAlerts(records.map(stripProjectSecret), latestMap, settings);
    res.json({ alerts });
  });

  app.get('/api/hub/audit-log', requireAuth, async (_req, res) => {
    const logs = await repo.getAuditLogs(200);
    res.json({ logs });
  });

  app.get('/api/hub/settings', requireAuth, async (_req, res) => {
    const settings = await repo.getSettings();
    res.json({ settings });
  });

  app.put('/api/hub/settings', requireAuth, async (req, res) => {
    const parsed = SettingsUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Paramètres invalides.');
      return;
    }

    const nextSettings: HubSettings = parsed.data;
    await repo.saveSettings(nextSettings);
    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: req.hubSession?.sub ?? 'superadmin',
      action: 'settings.updated',
      targetType: 'settings',
      targetId: null,
      targetLabel: 'Paramètres globaux',
      summary: `Mise à jour des paramètres (intervalle ${nextSettings.globalSyncIntervalMinutes} min, fuseau ${nextSettings.timezone})`,
    });

    res.json({ settings: nextSettings });
  });

  app.get('/api/hub/profile', requireAuth, async (_req, res) => {
    const profile = await repo.getProfile();
    res.json({ profile });
  });

  app.put('/api/hub/profile', requireAuth, async (req, res) => {
    const parsed = AdminProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      apiError(res, 400, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Profil invalide.');
      return;
    }

    const currentProfile = await repo.getProfile();
    const nextUsername = parsed.data.username?.trim() || currentProfile.username || 'BaoulyNelson';
    const nextProfile: AdminProfile = {
      ...parsed.data,
      username: nextUsername,
    };
    await repo.saveProfile(nextProfile);

    if (!req.hubSession?.demo) {
      const currentCreds = await repo.getAdminCredentials();
      if (currentCreds) {
        const nextEmail = nextProfile.email.trim().toLowerCase();
        const credsChanged =
          nextUsername !== (currentCreds.username ?? '') ||
          nextEmail !== currentCreds.email.toLowerCase();
        if (credsChanged) {
          await repo.saveAdminCredentials({
            ...currentCreds,
            username: nextUsername,
            email: nextEmail,
          });
          if (nextEmail !== currentCreds.email.toLowerCase()) {
            const refreshedSession = createSessionPayload(
              nextEmail,
              false,
              Date.now(),
              currentCreds.sessionVersion ?? 1,
            );
            setSessionCookie(req, res, refreshedSession);
          }
        }
      }
    }

    await repo.addAuditLog({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      actor: req.hubSession?.sub ?? 'superadmin',
      action: 'profile.updated',
      targetType: 'auth',
      targetId: null,
      targetLabel: nextProfile.fullName,
      summary: `Mise à jour du profil Super-Admin (${nextProfile.fullName} · @${nextUsername})`,
    });

    res.json({ profile: nextProfile });
  });

  // Tout appel inconnu sous /api/* renvoie un JSON 404 propre
  app.use('/api', (_req, res) => {
    apiError(res, 404, 'NOT_FOUND', 'Route API introuvable.');
  });

  return app;
}
