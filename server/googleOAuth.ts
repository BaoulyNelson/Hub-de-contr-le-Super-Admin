import crypto from 'node:crypto';
import type { Request } from 'express';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;

export const GOOGLE_STATE_COOKIE_NAME = 'hub_google_oauth_state';
export const GOOGLE_CALLBACK_PATH = '/auth/google/callback';

export type VerifiedGoogleUser = {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
};

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __hubGoogleOAuthStates?: Map<string, PendingStateEntry>;
};

const pendingStates = (globalStore.__hubGoogleOAuthStates ??= new Map());

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function isGoogleOAuthConfigured(): boolean {
  const clientId = process.env['GOOGLE_CLIENT_ID']?.trim();
  const clientSecret = process.env['GOOGLE_CLIENT_SECRET']?.trim();
  return Boolean(clientId && clientSecret);
}

export function getAppUrl(req?: Request): string {
  const configured = process.env['APP_URL']?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  if (req) {
    const proto =
      (typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : undefined) ||
      (req.secure ? 'https' : 'http');
    const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost:3000').split(',')[0].trim();
    return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

export function getGoogleRedirectUri(req?: Request): string {
  return `${getAppUrl(req)}${GOOGLE_CALLBACK_PATH}`;
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function buildGoogleAuthorizeUrl(state: string, redirectUri: string): string {
  const clientId = process.env['GOOGLE_CLIENT_ID']?.trim();
  if (!clientId) {
    throw new Error('GOOGLE_CLIENT_ID manquant.');
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCodeForUser(
  code: string,
  redirectUri: string,
): Promise<VerifiedGoogleUser> {
  const clientId = process.env['GOOGLE_CLIENT_ID']?.trim() || '';
  const clientSecret = process.env['GOOGLE_CLIENT_SECRET']?.trim() || '';
  if (!clientId || !clientSecret) {
    throw new Error('Identifiants Google Cloud OAuth manquants.');
  }

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(8000),
  });

  const tokenData = (await tokenResp.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!tokenResp.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'Échec de l’échange du code Google.');
  }

  const userResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
    },
    signal: AbortSignal.timeout(8000),
  });

  const profile = (await userResp.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };

  if (!userResp.ok || !profile.sub || !profile.email) {
    throw new Error('Impossible de récupérer le profil Google vérifié.');
  }

  return {
    sub: profile.sub,
    email: profile.email.trim().toLowerCase(),
    emailVerified: profile.email_verified === true,
    name: typeof profile.name === 'string' ? profile.name.trim() : undefined,
    picture: typeof profile.picture === 'string' ? profile.picture.trim() : undefined,
  };
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Échec de l’authentification Google.' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Connexion Google réussie. Cette fenêtre va se fermer automatiquement.'
    : 'Connexion Google refusée ou annulée. Vous pouvez fermer cette fenêtre.';

  return `<!doctype html>
<html lang="fr">
  <head><meta charset="utf-8" /><title>Authentification Google</title></head>
  <body style="font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
