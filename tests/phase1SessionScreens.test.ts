import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { TelemetryCollectorService } from '../server/collector/scheduler.ts';
import {
  createSessionPayload,
  lockSessionPayload,
  signSessionToken,
  verifySessionToken,
} from '../server/auth.ts';
import { createHubApp, getEffectiveHubMode } from '../server/index.ts';
import {
  DEFAULT_PLATFORM_CONFIG,
  JsonHubRepository,
} from '../server/repository/JsonHubRepository.ts';
import { computeIdleTimers } from '../src/hooks/useIdleAutoLock.ts';

function extractCookiePair(res: Response): string {
  const header = res.headers.get('set-cookie') ?? '';
  return header.split(';')[0] ?? '';
}

test('Le mode réel est imposé en production même si le mode démo est configuré', () => {
  const prevMode = process.env.HUB_MODE;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.HUB_MODE = 'demo';
  process.env.NODE_ENV = 'production';

  try {
    assert.equal(getEffectiveHubMode(), 'live');
  } finally {
    if (prevMode === undefined) delete process.env.HUB_MODE;
    else process.env.HUB_MODE = prevMode;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});

test('Phase 1 — Verrouillage réel serveur, réauthentification correcte/incorrecte, limitation et blocage 423 des données', async () => {
  const prevKey = process.env.HUB_ENCRYPTION_KEY;
  const prevMode = process.env.HUB_MODE;
  const prevSameSite = process.env.HUB_COOKIE_SAMESITE;

  process.env.HUB_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.HUB_MODE = 'live';
  process.env.HUB_COOKIE_SAMESITE = 'Strict';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-phase1-'));
  const storePath = path.join(tmpDir, 'store.json');
  const repo = new JsonHubRepository(storePath);
  const publicLogo = 'data:image/png;base64,iVBORw0KGgo=';
  const initialSettings = await repo.getSettings();
  await repo.saveSettings({
    ...initialSettings,
    platform: {
      ...DEFAULT_PLATFORM_CONFIG,
      ...(initialSettings.platform ?? {}),
      logoDataUrl: publicLogo,
    },
  });
  const collector = new TelemetryCollectorService(repo);
  const app = createHubApp({ repo, collector });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Adresse invalide');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Avant authentification : aucune identité exposée
    const preAuthMe = await fetch(`${baseUrl}/api/hub/auth/me`);
    assert.equal(preAuthMe.status, 200);
    const preAuthJson = await preAuthMe.json();
    assert.equal(preAuthJson.authenticated, false);
    assert.equal(preAuthJson.locked, false);
    assert.equal(preAuthJson.adminEmail, null);
    assert.equal(preAuthJson.adminDisplayName, null);
    assert.equal(preAuthJson.companyName, null);
    assert.equal(preAuthJson.platformLogoDataUrl, publicLogo);
    assert.equal(preAuthJson.idleTimeoutMinutes, 10);

    // 2. Setup Super-Admin initial
    const password = 'HubPhase1#StrongPassword99';
    const setupRes = await fetch(`${baseUrl}/api/hub/auth/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
      },
      body: JSON.stringify({ email: 'patron@entreprise.ht', password }),
    });
    assert.equal(setupRes.status, 201);
    const initialCookie = extractCookiePair(setupRes);
    assert.ok(initialCookie.startsWith('hub_sa_session='));

    // 3. Verrouillage côté serveur
    const lockRes = await fetch(`${baseUrl}/api/hub/auth/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: initialCookie,
      },
      body: JSON.stringify({}),
    });
    assert.equal(lockRes.status, 200);
    const lockedCookie = extractCookiePair(lockRes);
    const lockJson = await lockRes.json();
    assert.equal(lockJson.authenticated, true);
    assert.equal(lockJson.locked, true);
    assert.equal(lockJson.adminEmail, 'patron@entreprise.ht');

    // 4. Aucune route protégée accessible pendant le verrouillage (HTTP 423 SESSION_LOCKED)
    const protectedEndpoints = [
      '/api/hub/projects',
      '/api/hub/overview?period=7d',
      '/api/hub/alerts',
      '/api/hub/audit-log',
      '/api/hub/profile',
      '/api/hub/settings',
    ];
    for (const ep of protectedEndpoints) {
      const blockedRes = await fetch(`${baseUrl}${ep}`, {
        headers: { Cookie: lockedCookie },
      });
      assert.equal(blockedRes.status, 423, `La route ${ep} doit renvoyer 423 pendant le verrouillage`);
      const errBody = await blockedRes.json();
      assert.equal(errBody.error.code, 'SESSION_LOCKED');
    }

    // 5. Pendant le verrouillage, /auth/me ne prolonge pas exp
    const meLockedRes = await fetch(`${baseUrl}/api/hub/auth/me`, {
      headers: { Cookie: lockedCookie },
    });
    assert.equal(meLockedRes.status, 200);
    assert.equal(meLockedRes.headers.get('set-cookie'), null);
    const meLockedJson = await meLockedRes.json();
    assert.equal(meLockedJson.locked, true);
    assert.equal(meLockedJson.expiresAt, lockJson.expiresAt);

    // 6. Réauthentification incorrecte (401) puis limitation temporaire (429 après 5 tentatives)
    for (let attempt = 1; attempt <= 5; attempt++) {
      const badUnlock = await fetch(`${baseUrl}/api/hub/auth/unlock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Hub-CSRF': '1',
          Cookie: lockedCookie,
        },
        body: JSON.stringify({ password: 'MauvaisMotDePasse!' }),
      });
      assert.equal(badUnlock.status, 401);
      const badJson = await badUnlock.json();
      assert.equal(badJson.error.code, 'INVALID_CREDENTIALS');
    }

    const rateLimitedUnlock = await fetch(`${baseUrl}/api/hub/auth/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: lockedCookie,
      },
      body: JSON.stringify({ password }),
    });
    assert.equal(rateLimitedUnlock.status, 429);
    const limitJson = await rateLimitedUnlock.json();
    assert.equal(limitJson.error.code, 'TOO_MANY_ATTEMPTS');

    // 7. « Autre utilisateur » depuis l'état verrouillé = déconnexion complète et invalidation du cookie
    const logoutWhileLocked = await fetch(`${baseUrl}/api/hub/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: lockedCookie,
      },
      body: JSON.stringify({}),
    });
    assert.equal(logoutWhileLocked.status, 200);
    const clearedHeader = logoutWhileLocked.headers.get('set-cookie') ?? '';
    assert.ok(clearedHeader.includes('Max-Age=0'));

    // 8. Nouvelle connexion puis verrouillage et déverrouillage valide (après reset compteur lors de nouvelle IP/login)
    // On teste avec un autre utilisateur ou réinitialisation par login sur autre mail ? Non, le compteur est par (ip, email).
    // Utilisons resetPassword ou vérifions via X-Forwarded-For différent (trust proxy activé) pour simuler une réauthentification propre.
    const reloginRes = await fetch(`${baseUrl}/api/hub/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        'X-Forwarded-For': '203.0.113.42',
      },
      body: JSON.stringify({ email: 'patron@entreprise.ht', password }),
    });
    assert.equal(reloginRes.status, 200);
    const freshCookie = extractCookiePair(reloginRes);

    const lock2 = await fetch(`${baseUrl}/api/hub/auth/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        'X-Forwarded-For': '203.0.113.42',
        Cookie: freshCookie,
      },
      body: JSON.stringify({}),
    });
    assert.equal(lock2.status, 200);
    const lockedCookie2 = extractCookiePair(lock2);

    const goodUnlock = await fetch(`${baseUrl}/api/hub/auth/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        'X-Forwarded-For': '203.0.113.42',
        Cookie: lockedCookie2,
      },
      body: JSON.stringify({ password }),
    });
    assert.equal(goodUnlock.status, 200);
    const unlockedCookie = extractCookiePair(goodUnlock);
    const unlockJson = await goodUnlock.json();
    assert.equal(unlockJson.authenticated, true);
    assert.equal(unlockJson.locked, false);

    // 9. L'accès aux données refonctionne après réauthentification
    const projectsAfterUnlock = await fetch(`${baseUrl}/api/hub/projects`, {
      headers: { Cookie: unlockedCookie },
    });
    assert.equal(projectsAfterUnlock.status, 200);

    // 10. Configuration de idleTimeoutMinutes persistée côté serveur
    const currentSettingsRes = await fetch(`${baseUrl}/api/hub/settings`, {
      headers: { Cookie: unlockedCookie },
    });
    const currentSettingsJson = await currentSettingsRes.json();
    const saveSettingsRes = await fetch(`${baseUrl}/api/hub/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: unlockedCookie,
      },
      body: JSON.stringify({
        ...currentSettingsJson.settings,
        idleTimeoutMinutes: 15,
      }),
    });
    assert.equal(saveSettingsRes.status, 200);
    const savedSettings = await saveSettingsRes.json();
    assert.equal(savedSettings.settings.idleTimeoutMinutes, 15);

    // 11. Journal d'audit contient auth.locked, auth.unlock_failed et auth.unlocked
    const logsRes = await fetch(`${baseUrl}/api/hub/audit-log`, {
      headers: { Cookie: unlockedCookie },
    });
    const logsJson = await logsRes.json();
    const actions = new Set((logsJson.logs as Array<{ action: string }>).map((l) => l.action));
    assert.ok(actions.has('auth.locked'));
    assert.ok(actions.has('auth.unlock_failed'));
    assert.ok(actions.has('auth.unlocked'));
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.HUB_ENCRYPTION_KEY = prevKey;
    process.env.HUB_MODE = prevMode;
    process.env.HUB_COOKIE_SAMESITE = prevSameSite;
  }
});

test('Phase 1 — Expiration de session serveur pendant le verrouillage et minuterie d’inactivité', async () => {
  const prevKey = process.env.HUB_ENCRYPTION_KEY;
  const prevMode = process.env.HUB_MODE;

  process.env.HUB_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.HUB_MODE = 'live';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-phase1-exp-'));
  const storePath = path.join(tmpDir, 'store.json');
  const repo = new JsonHubRepository(storePath);
  const collector = new TelemetryCollectorService(repo);
  const app = createHubApp({ repo, collector });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Adresse invalide');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Jeton verrouillé déjà expiré côté serveur
    const pastNow = Date.now() - 3 * 60 * 60 * 1000;
    const expiredLockedPayload = lockSessionPayload(createSessionPayload('patron@entreprise.ht', false, pastNow, 1));
    assert.equal(verifySessionToken(signSessionToken(expiredLockedPayload)), null);

    const expiredCookie = `hub_sa_session=${encodeURIComponent(signSessionToken(expiredLockedPayload))}`;

    // /unlock refuse une session expirée avec 401 SESSION_EXPIRED
    const unlockExpired = await fetch(`${baseUrl}/api/hub/auth/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: expiredCookie,
      },
      body: JSON.stringify({ password: 'HubPhase1#StrongPassword99' }),
    });
    assert.equal(unlockExpired.status, 401);
    const expiredJson = await unlockExpired.json();
    assert.equal(expiredJson.error.code, 'SESSION_EXPIRED');

    // /auth/me nettoie le cookie expiré et renvoie unauthenticated
    const meExpired = await fetch(`${baseUrl}/api/hub/auth/me`, {
      headers: { Cookie: expiredCookie },
    });
    assert.equal(meExpired.status, 200);
    assert.ok((meExpired.headers.get('set-cookie') ?? '').includes('Max-Age=0'));
    const meJson = await meExpired.json();
    assert.equal(meJson.authenticated, false);
    assert.equal(meJson.adminEmail, null);

    // Vérification du calcul d'inactivité (10 min par défaut, avertissement 30s avant)
    const defaultTimers = computeIdleTimers(10);
    assert.equal(defaultTimers.totalMs, 600_000);
    assert.equal(defaultTimers.warnAfterMs, 570_000);
    assert.equal(defaultTimers.warningSeconds, 30);

    const customTimers = computeIdleTimers(1);
    assert.equal(customTimers.totalMs, 60_000);
    assert.equal(customTimers.warnAfterMs, 30_000);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.HUB_ENCRYPTION_KEY = prevKey;
    process.env.HUB_MODE = prevMode;
  }
});

test('Phase 1 — Identifiants HUB\\BaoulyNelson / HUB\\elconquistadorbaoulyn, code PIN rapide et photo de profil sur verrouillage', async () => {
  const prevKey = process.env.HUB_ENCRYPTION_KEY;
  const prevMode = process.env.HUB_MODE;

  process.env.HUB_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.HUB_MODE = 'live';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-phase1-pin-'));
  const storePath = path.join(tmpDir, 'store.json');
  const repo = new JsonHubRepository(storePath);
  const collector = new TelemetryCollectorService(repo);
  const app = createHubApp({ repo, collector });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Adresse invalide');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Avant auth : aucune photo ni état PIN exposé
    const preMe = await (await fetch(`${baseUrl}/api/hub/auth/me`)).json();
    assert.equal(preMe.adminAvatarDataUrl, null);
    assert.equal(preMe.pinEnabled, false);

    // 2. Initialisation avec identifiant par défaut BaoulyNelson
    const password = 'HubSuperAdmin#2026Strong!';
    const setupRes = await fetch(`${baseUrl}/api/hub/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
      body: JSON.stringify({ identifier: 'BaoulyNelson', password }),
    });
    assert.equal(setupRes.status, 201);
    const setupCookie = extractCookiePair(setupRes);
    const setupJson = await setupRes.json();
    assert.equal(setupJson.adminEmail, 'elconquistadorbaoulyn@hub.local');

    // 3. Mise à jour photo de profil + vérification présence dans l'état verrouillé
    const profileRes = await fetch(`${baseUrl}/api/hub/profile`, {
      headers: { Cookie: setupCookie },
    });
    assert.equal(profileRes.status, 200);
    const { profile } = await profileRes.json();
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

    const saveProfileRes = await fetch(`${baseUrl}/api/hub/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: setupCookie,
      },
      body: JSON.stringify({
        ...profile,
        fullName: 'BaoulyNelson',
        email: 'elconquistadorbaoulyn@hub.local',
        avatarDataUrl: tinyPngDataUrl,
      }),
    });
    assert.equal(saveProfileRes.status, 200);

    // 4. Configuration du code PIN rapide (6 chiffres)
    const pinRes = await fetch(`${baseUrl}/api/hub/auth/pin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: setupCookie,
      },
      body: JSON.stringify({ currentPassword: password, pin: '482910' }),
    });
    assert.equal(pinRes.status, 200);
    const pinJson = await pinRes.json();
    assert.equal(pinJson.pinEnabled, true);
    assert.equal(pinJson.adminAvatarDataUrl, tinyPngDataUrl);

    // 5. Verrouillage : la photo de profil reste renvoyée pour l'avatar tant que l'utilisateur n'est pas déconnecté
    const lockRes = await fetch(`${baseUrl}/api/hub/auth/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: setupCookie,
      },
      body: JSON.stringify({}),
    });
    assert.equal(lockRes.status, 200);
    const lockedCookie = extractCookiePair(lockRes);
    const lockJson = await lockRes.json();
    assert.equal(lockJson.locked, true);
    assert.equal(lockJson.adminAvatarDataUrl, tinyPngDataUrl);
    assert.equal(lockJson.pinEnabled, true);

    // 6. Mauvais PIN refusé (401), puis déverrouillage réussi par PIN
    const badPinUnlock = await fetch(`${baseUrl}/api/hub/auth/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: lockedCookie,
      },
      body: JSON.stringify({ password: '999999' }),
    });
    assert.equal(badPinUnlock.status, 401);

    const goodPinUnlock = await fetch(`${baseUrl}/api/hub/auth/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: lockedCookie,
      },
      body: JSON.stringify({ password: '482910' }),
    });
    assert.equal(goodPinUnlock.status, 200);
    const unlockedJson = await goodPinUnlock.json();
    assert.equal(unlockedJson.locked, false);

    // 7. Connexion directe via HUB\BaoulyNelson, HUB\elconquistadorbaoulyn, BaoulyNelson et email complet + PIN ou mot de passe
    const loginVariants = [
      { identifier: 'BaoulyNelson', secret: '482910' },
      { identifier: 'HUB\\BaoulyNelson', secret: password },
      { identifier: 'HUB\\elconquistadorbaoulyn', secret: '482910' },
      { identifier: 'elconquistadorbaoulyn@hub.local', secret: password },
    ];
    for (const variant of loginVariants) {
      const res = await fetch(`${baseUrl}/api/hub/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
        body: JSON.stringify({ identifier: variant.identifier, password: variant.secret }),
      });
      assert.equal(res.status, 200, `Connexion attendue 200 pour ${variant.identifier}`);
      const json = await res.json();
      assert.equal(json.authenticated, true);
      assert.equal(json.adminAvatarDataUrl, tinyPngDataUrl);
    }

    // 8. Modification du username + e-mail dans le profil -> connexion avec le nouveau username ET le nouvel e-mail
    const updateIdentityRes = await fetch(`${baseUrl}/api/hub/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: setupCookie,
      },
      body: JSON.stringify({
        ...profile,
        fullName: 'Baouly Nelson',
        username: 'BaoulyCustom99',
        email: 'baouly.custom@entreprise.ht',
        avatarDataUrl: tinyPngDataUrl,
      }),
    });
    assert.equal(updateIdentityRes.status, 200);
    const updatedCookieFromProfile = extractCookiePair(updateIdentityRes) || setupCookie;

    for (const updatedVariant of [
      { identifier: 'BaoulyCustom99', secret: password },
      { identifier: 'HUB\\BaoulyCustom99', secret: '482910' },
      { identifier: 'baouly.custom@entreprise.ht', secret: password },
    ]) {
      const res = await fetch(`${baseUrl}/api/hub/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
        body: JSON.stringify({ identifier: updatedVariant.identifier, password: updatedVariant.secret }),
      });
      assert.equal(res.status, 200, `Connexion attendue 200 pour ${updatedVariant.identifier}`);
      const json = await res.json();
      assert.equal(json.adminUsername, 'BaoulyCustom99');
      assert.equal(json.adminEmail, 'baouly.custom@entreprise.ht');
    }

    // 9. Déconnexion complète : aucune photo ni donnée personnelle exposée ensuite
    const logoutRes = await fetch(`${baseUrl}/api/hub/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: updatedCookieFromProfile,
      },
      body: JSON.stringify({}),
    });
    assert.equal(logoutRes.status, 200);
    const postLogoutMe = await (await fetch(`${baseUrl}/api/hub/auth/me`)).json();
    assert.equal(postLogoutMe.authenticated, false);
    assert.equal(postLogoutMe.adminAvatarDataUrl, null);
    assert.equal(postLogoutMe.adminUsername, null);
    assert.equal(postLogoutMe.pinEnabled, false);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.HUB_ENCRYPTION_KEY = prevKey;
    process.env.HUB_MODE = prevMode;
  }
});
