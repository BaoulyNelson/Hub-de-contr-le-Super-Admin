import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import type { HubRepository, StoredRecoveryCode } from './repository/HubRepository.ts';

export const SESSION_COOKIE_NAME = 'hub_sa_session';
const SESSION_SLIDING_TTL_MS = 2 * 60 * 60 * 1000; // 2 heures glissantes
const SESSION_MAX_TTL_MS = 12 * 60 * 60 * 1000; // 12 heures maximum
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SESSION_SECRET;
}

export type SessionPayload = {
  sub: string;
  demo: boolean;
  iat: number;
  exp: number;
  maxExp: number;
  sv?: number;
  locked?: boolean;
};

type FailureTracker = {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number | null;
};

const loginFailures = new Map<string, FailureTracker>();

function failureKey(ip: string, email: string): string {
  return `${ip}:${email.trim().toLowerCase()}`;
}

export function isLoginLocked(ip: string, email: string, nowMs: number = Date.now()): boolean {
  const entry = loginFailures.get(failureKey(ip, email));
  if (!entry) return false;
  if (entry.lockedUntil && nowMs < entry.lockedUntil) {
    return true;
  }
  if (entry.lockedUntil && nowMs >= entry.lockedUntil) {
    loginFailures.delete(failureKey(ip, email));
  }
  return false;
}

export function recordLoginFailure(ip: string, email: string, nowMs: number = Date.now()): void {
  const key = failureKey(ip, email);
  const existing = loginFailures.get(key);
  if (!existing || nowMs - existing.firstAttemptAt > LOCKOUT_WINDOW_MS) {
    loginFailures.set(key, { count: 1, firstAttemptAt: nowMs, lockedUntil: null });
    return;
  }
  const nextCount = existing.count + 1;
  loginFailures.set(key, {
    count: nextCount,
    firstAttemptAt: existing.firstAttemptAt,
    lockedUntil: nextCount >= MAX_LOGIN_ATTEMPTS ? nowMs + LOCKOUT_DURATION_MS : null,
  });
}

export function clearLoginFailures(ip: string, email: string): void {
  loginFailures.delete(failureKey(ip, email));
}

function decodeBase32(secret: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = secret.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotpCode(secretBase32: string, stepOffset: number = 0, nowMs: number = Date.now()): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(nowMs / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secretBase32: string, candidateCode: string, nowMs: number = Date.now()): boolean {
  const normalized = candidateCode.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;

  const candidateBuf = Buffer.from(normalized, 'utf8');
  let valid = false;
  for (const offset of [-1, 0, 1]) {
    const expected = Buffer.from(generateTotpCode(secretBase32, offset, nowMs), 'utf8');
    if (expected.length === candidateBuf.length && crypto.timingSafeEqual(expected, candidateBuf)) {
      valid = true;
    }
  }
  return valid;
}

export function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined, nowMs: number = Date.now()): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (
      typeof decoded.sub !== 'string' ||
      typeof decoded.demo !== 'boolean' ||
      typeof decoded.iat !== 'number' ||
      typeof decoded.exp !== 'number' ||
      typeof decoded.maxExp !== 'number' ||
      (decoded.locked !== undefined && typeof decoded.locked !== 'boolean')
    ) {
      return null;
    }
    if (nowMs >= decoded.exp || nowMs >= decoded.maxExp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function isHttpsRequest(req: Request): boolean {
  if (process.env.HUB_FORCE_SECURE_COOKIE === 'true') return true;
  if (req.secure) return true;
  const fwdProto = req.headers['x-forwarded-proto'];
  if (typeof fwdProto === 'string') {
    return fwdProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function setSessionCookie(req: Request, res: Response, payload: SessionPayload): void {
  const token = signSessionToken(payload);
  const secure = isHttpsRequest(req);
  const configuredSameSite = process.env.HUB_COOKIE_SAMESITE?.trim().toLowerCase();

  let sameSite: 'strict' | 'lax' | 'none' = 'lax';
  if (configuredSameSite === 'strict') {
    sameSite = 'strict';
  } else if (secure) {
    // SameSite=None sans Partitioned permet au cookie émis par la popup OAuth d'être lu dans l'iframe.
    sameSite = 'none';
  }

  const maxAgeMs = Math.max(0, Math.min(SESSION_SLIDING_TTL_MS, payload.maxExp - Date.now()));
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    `SameSite=${sameSite === 'strict' ? 'Strict' : sameSite === 'none' ? 'None' : 'Lax'}`,
  ];
  if (secure) parts.push('Secure');

  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const configuredSameSite = process.env.HUB_COOKIE_SAMESITE?.trim().toLowerCase();
  const sameSite = configuredSameSite === 'strict' ? 'Strict' : secure ? 'None' : 'Lax';
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0', `SameSite=${sameSite}`];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createSessionPayload(
  email: string,
  demo: boolean,
  nowMs: number = Date.now(),
  sessionVersion: number = 1,
): SessionPayload {
  return {
    sub: email,
    demo,
    iat: nowMs,
    exp: nowMs + SESSION_SLIDING_TTL_MS,
    maxExp: nowMs + SESSION_MAX_TTL_MS,
    sv: sessionVersion,
    locked: false,
  };
}

export function refreshSessionPayload(current: SessionPayload, nowMs: number = Date.now()): SessionPayload {
  return {
    ...current,
    exp: Math.min(current.maxExp, nowMs + SESSION_SLIDING_TTL_MS),
  };
}

export function lockSessionPayload(current: SessionPayload): SessionPayload {
  return {
    ...current,
    locked: true,
  };
}

export function unlockSessionPayload(current: SessionPayload, nowMs: number = Date.now()): SessionPayload {
  return {
    ...current,
    locked: false,
    exp: Math.min(current.maxExp, nowMs + SESSION_SLIDING_TTL_MS),
  };
}

export async function resolveAdminAuthConfig(repo: HubRepository): Promise<{
  source: 'env' | 'claimed' | 'unconfigured';
  email: string | null;
  username: string | null;
  passwordHash: string | null;
  pinHash: string | null;
  totpSecret: string | null;
  passwordUpdatedAt: string | null;
  sessionVersion: number;
  recoveryCodesRemaining: number;
}> {
  const envHash = process.env.HUB_ADMIN_PASSWORD_HASH?.trim();
  const envEmail = process.env.HUB_ADMIN_EMAIL?.trim() || 'elconquistadorbaoulyn@hub.local';
  const envUsername = process.env.HUB_ADMIN_USERNAME?.trim() || 'BaoulyNelson';
  const totpSecret = process.env.HUB_ADMIN_TOTP_SECRET?.trim() || null;

  if (envHash) {
    return {
      source: 'env',
      email: envEmail,
      username: envUsername,
      passwordHash: envHash,
      pinHash: null,
      totpSecret,
      passwordUpdatedAt: null,
      sessionVersion: 1,
      recoveryCodesRemaining: 0,
    };
  }

  const claimed = await repo.getAdminCredentials();
  if (claimed) {
    const remaining = (claimed.recoveryCodes ?? []).filter((c) => !c.usedAt).length;
    return {
      source: 'claimed',
      email: claimed.email,
      username: claimed.username?.trim() || 'BaoulyNelson',
      passwordHash: claimed.passwordHash,
      pinHash: claimed.pinHash ?? null,
      totpSecret,
      passwordUpdatedAt: claimed.passwordUpdatedAt ?? claimed.claimedAt ?? null,
      sessionVersion: claimed.sessionVersion ?? 1,
      recoveryCodesRemaining: remaining,
    };
  }

  return {
    source: 'unconfigured',
    email: null,
    username: null,
    passwordHash: null,
    pinHash: null,
    totpSecret,
    passwordUpdatedAt: null,
    sessionVersion: 1,
    recoveryCodesRemaining: 0,
  };
}

export function stripDomainPrefix(identifier: string): string {
  const trimmed = identifier.trim();
  const slashIdx = trimmed.lastIndexOf('\\');
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1).trim() : trimmed;
}

export function matchesAdminIdentifier(
  candidateInput: string,
  authConfig: { email: string | null; username: string | null },
  profileOrFullName?:
    | { fullName?: string | null; username?: string | null; email?: string | null }
    | string
    | null,
): boolean {
  if (!authConfig.email) return false;
  const raw = candidateInput.trim().toLowerCase();
  const bare = stripDomainPrefix(candidateInput).toLowerCase();
  if (!raw || !bare) return false;

  const profileObj =
    typeof profileOrFullName === 'string'
      ? { fullName: profileOrFullName }
      : (profileOrFullName ?? {});

  const allowed = new Set<string>();
  const addEmailVariants = (mail: string | null | undefined) => {
    const normalized = mail?.trim().toLowerCase();
    if (!normalized) return;
    allowed.add(normalized);
    const local = normalized.split('@')[0]?.trim();
    if (local && (raw.includes('\\') || !raw.includes('@'))) {
      allowed.add(local);
    }
  };

  addEmailVariants(authConfig.email);
  addEmailVariants(profileObj.email);

  if (authConfig.username?.trim()) {
    allowed.add(authConfig.username.trim().toLowerCase());
  }
  if (profileObj.username?.trim()) {
    allowed.add(profileObj.username.trim().toLowerCase());
  }
  if (profileObj.fullName?.trim()) {
    allowed.add(profileObj.fullName.trim().toLowerCase());
  }

  return allowed.has(raw) || allowed.has(bare);
}

export function isValidPinFormat(candidate: string): boolean {
  return /^\d{4,8}$/.test(candidate.trim());
}

export function verifyPassword(plainPassword: string, hash: string): boolean {
  try {
    return bcrypt.compareSync(plainPassword, hash);
  } catch {
    return false;
  }
}

export function hashPassword(plainPassword: string): string {
  return bcrypt.hashSync(plainPassword, 12);
}

const RECOVERY_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function normalizeRecoveryCode(raw: string): string {
  const stripped = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (stripped.length !== 12) return stripped;
  return `${stripped.slice(0, 4)}-${stripped.slice(4, 8)}-${stripped.slice(8, 12)}`;
}

export function generateRecoveryCodes(count: number = 8): {
  plainCodes: string[];
  stored: StoredRecoveryCode[];
} {
  const plainCodes: string[] = [];
  const stored: StoredRecoveryCode[] = [];

  for (let i = 0; i < count; i++) {
    let raw = '';
    for (let j = 0; j < 12; j++) {
      raw += RECOVERY_CODE_ALPHABET[crypto.randomInt(RECOVERY_CODE_ALPHABET.length)];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
    plainCodes.push(formatted);
    stored.push({
      hash: bcrypt.hashSync(formatted, 10),
      usedAt: null,
    });
  }

  return { plainCodes, stored };
}

export function consumeRecoveryCode(
  storedCodes: StoredRecoveryCode[] | undefined,
  candidateRaw: string,
): { matched: boolean; nextCodes: StoredRecoveryCode[] } {
  const normalized = normalizeRecoveryCode(candidateRaw);
  const codes = (storedCodes ?? []).map((entry) => ({ ...entry }));
  if (normalized.length !== 14) {
    return { matched: false, nextCodes: codes };
  }

  let matchedIndex = -1;
  for (let i = 0; i < codes.length; i++) {
    if (codes[i].usedAt) continue;
    if (verifyPassword(normalized, codes[i].hash) && matchedIndex === -1) {
      matchedIndex = i;
    }
  }

  if (matchedIndex === -1) {
    return { matched: false, nextCodes: codes };
  }

  codes[matchedIndex].usedAt = new Date().toISOString();
  return { matched: true, nextCodes: codes };
}
