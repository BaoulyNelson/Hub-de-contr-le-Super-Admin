import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { TelemetryCollectorService } from '../server/collector/scheduler.ts';
import { createHubApp, SafeImageDataUrlSchema } from '../server/index.ts';
import {
  DEFAULT_PLATFORM_CONFIG,
  JsonHubRepository,
} from '../server/repository/JsonHubRepository.ts';

test('Validation image : accepte PNG/JPEG/WebP valides et rejette SVG ou payloads invalides', () => {
  assert.equal(SafeImageDataUrlSchema.safeParse('data:image/png;base64,iVBORw0KGgo=').success, true);
  assert.equal(SafeImageDataUrlSchema.safeParse('data:image/jpeg;base64,/9j/4AAQSkZJRg==').success, true);
  assert.equal(SafeImageDataUrlSchema.safeParse('data:image/webp;base64,UklGRh4=').success, true);
  assert.equal(SafeImageDataUrlSchema.safeParse(null).success, true);

  assert.equal(
    SafeImageDataUrlSchema.safeParse('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+').success,
    false,
  );
  assert.equal(SafeImageDataUrlSchema.safeParse('javascript:alert(1)').success, false);
});

test('Métadonnées de partage : Open Graph et Twitter pointent vers le logo public', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const imageUrl = 'https://baouly.onrender.com/api/hub/share/logo';

  assert.ok(html.includes(`<meta property="og:image" content="${imageUrl}" />`));
  assert.ok(html.includes(`<meta name="twitter:image" content="${imageUrl}" />`));
});

test('Aperçu de partage : expose le logo de plateforme sans authentification et fournit une image de secours', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-share-image-'));
  const repo = new JsonHubRepository(path.join(tmpDir, 'store.json'));
  const collector = new TelemetryCollectorService(repo);
  const app = createHubApp({ repo, collector });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Adresse invalide');
    const imageUrl = `http://127.0.0.1:${addr.port}/api/hub/share/logo`;

    const fallbackResponse = await fetch(imageUrl);
    assert.equal(fallbackResponse.status, 200);
    assert.match(fallbackResponse.headers.get('content-type') ?? '', /^image\/png/);
    assert.ok((await fallbackResponse.arrayBuffer()).byteLength > 0);

    const logoBytes = Buffer.from('iVBORw0KGgo=', 'base64');
    const settings = await repo.getSettings();
    await repo.saveSettings({
      ...settings,
      platform: {
        ...(settings.platform ?? DEFAULT_PLATFORM_CONFIG),
        logoDataUrl: `data:image/png;base64,${logoBytes.toString('base64')}`,
      },
    });

    const logoResponse = await fetch(imageUrl);
    assert.equal(logoResponse.status, 200);
    assert.match(logoResponse.headers.get('content-type') ?? '', /^image\/png/);
    assert.deepEqual(Buffer.from(await logoResponse.arrayBuffer()), logoBytes);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

async function startGoogleOAuthFlow(baseUrl: string): Promise<{ state: string; stateCookiePair: string }> {
  const res = await fetch(`${baseUrl}/api/hub/auth/google/url`);
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie') ?? '';
  assert.ok(setCookie.includes('hub_google_oauth_state='));
  assert.ok(setCookie.includes('HttpOnly'));
  const stateCookiePair = setCookie.split(';')[0];

  const payload = (await res.json()) as { url: string };
  const authUrl = new URL(payload.url);
  assert.equal(authUrl.origin, 'https://accounts.google.com');
  assert.equal(authUrl.pathname, '/o/oauth2/v2/auth');
  assert.equal(authUrl.searchParams.get('client_id'), 'test-client-id.apps.googleusercontent.com');
  assert.ok(authUrl.searchParams.get('redirect_uri')?.endsWith('/auth/google/callback'));
  const state = authUrl.searchParams.get('state') ?? '';
  assert.ok(state.length >= 32);

  return { state, stateCookiePair };
}

test('Google Cloud OAuth : vérifie state+cookie CSRF, e-mail vérifié, liste autorisée et session HttpOnly', async () => {
  const prevKey = process.env.HUB_ENCRYPTION_KEY;
  const prevMode = process.env.HUB_MODE;
  const prevSameSite = process.env.HUB_COOKIE_SAMESITE;
  const prevAllow = process.env.HUB_ALLOWED_GOOGLE_EMAILS;
  const prevClientId = process.env.GOOGLE_CLIENT_ID;
  const prevClientSecret = process.env.GOOGLE_CLIENT_SECRET;

  process.env.HUB_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.HUB_MODE = 'live';
  process.env.HUB_COOKIE_SAMESITE = 'Strict';
  process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
  delete process.env.HUB_ALLOWED_GOOGLE_EMAILS;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-google-test-'));
  const repo = new JsonHubRepository(path.join(tmpDir, 'store.json'));
  const collector = new TelemetryCollectorService(repo);

  const app = createHubApp({
    repo,
    collector,
    googleAuthConfigured: () => true,
    exchangeGoogleCode: async (code) => {
      if (code === 'valid-admin-code') {
        return {
          sub: 'sub-admin-1',
          email: 'directeur@plateforme.ht',
          emailVerified: true,
          name: 'Directeur Plateforme',
        };
      }
      if (code === 'unverified-email-code') {
        return {
          sub: 'sub-unverified',
          email: 'directeur@plateforme.ht',
          emailVerified: false,
        };
      }
      if (code === 'other-user-code') {
        return {
          sub: 'sub-other',
          email: 'intrus@autre.com',
          emailVerified: true,
        };
      }
      throw new Error('Code invalide');
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Adresse invalide');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Rejette state invalide ou cookie manquant
    const invalidStateRes = await fetch(
      `${baseUrl}/auth/google/callback?code=valid-admin-code&state=forged-state`,
    );
    assert.equal(invalidStateRes.status, 400);
    const invalidStateHtml = await invalidStateRes.text();
    assert.ok(invalidStateHtml.includes('OAUTH_AUTH_ERROR'));

    // 2. Rejette un state valide si le cookie navigateur lié est absent
    const flow1 = await startGoogleOAuthFlow(baseUrl);
    const missingCookieRes = await fetch(
      `${baseUrl}/auth/google/callback?code=valid-admin-code&state=${encodeURIComponent(flow1.state)}`,
    );
    assert.equal(missingCookieRes.status, 400);
    assert.ok((await missingCookieRes.text()).includes('OAUTH_AUTH_ERROR'));

    // 3. Rejette un e-mail Google non vérifié
    const flow2 = await startGoogleOAuthFlow(baseUrl);
    const unverifiedRes = await fetch(
      `${baseUrl}/auth/google/callback?code=unverified-email-code&state=${encodeURIComponent(flow2.state)}`,
      { headers: { Cookie: flow2.stateCookiePair } },
    );
    assert.equal(unverifiedRes.status, 403);
    assert.ok((await unverifiedRes.text()).includes('OAUTH_AUTH_ERROR'));

    // 4. Premier accès Google autorisé sur un Hub vierge + session HttpOnly non partitionnée
    const flow3 = await startGoogleOAuthFlow(baseUrl);
    const okRes = await fetch(
      `${baseUrl}/auth/google/callback?code=valid-admin-code&state=${encodeURIComponent(flow3.state)}`,
      { headers: { Cookie: flow3.stateCookiePair } },
    );
    assert.equal(okRes.status, 200);
    const okHtml = await okRes.text();
    assert.ok(okHtml.includes('OAUTH_AUTH_SUCCESS'));

    const setCookies = okRes.headers.getSetCookie();
    const sessionHeader = setCookies.find((c) => c.startsWith('hub_sa_session='));
    assert.ok(sessionHeader);
    assert.ok(sessionHeader.includes('HttpOnly'));
    assert.equal(sessionHeader.includes('Partitioned'), false);
    const sessionCookiePair = sessionHeader.split(';')[0];

    // 5. Rejeu du même state refusé (usage unique)
    const replayRes = await fetch(
      `${baseUrl}/auth/google/callback?code=valid-admin-code&state=${encodeURIComponent(flow3.state)}`,
      { headers: { Cookie: flow3.stateCookiePair } },
    );
    assert.equal(replayRes.status, 400);

    // 6. Un autre compte Google est ensuite refusé
    const flow4 = await startGoogleOAuthFlow(baseUrl);
    const intrusRes = await fetch(
      `${baseUrl}/auth/google/callback?code=other-user-code&state=${encodeURIComponent(flow4.state)}`,
      { headers: { Cookie: flow4.stateCookiePair } },
    );
    assert.equal(intrusRes.status, 403);
    assert.ok((await intrusRes.text()).includes('OAUTH_AUTH_ERROR'));

    // 7. Vérification /api/hub/auth/me et PUT /api/hub/profile avec la session Google
    const meRes = await fetch(`${baseUrl}/api/hub/auth/me`, {
      headers: { Cookie: sessionCookiePair },
    });
    assert.equal(meRes.status, 200);
    const meBody = (await meRes.json()) as {
      authenticated: boolean;
      adminEmail: string;
      googleAuthEnabled: boolean;
    };
    assert.equal(meBody.authenticated, true);
    assert.equal(meBody.adminEmail, 'directeur@plateforme.ht');
    assert.equal(meBody.googleAuthEnabled, true);

    const profRes = await fetch(`${baseUrl}/api/hub/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: sessionCookiePair,
      },
      body: JSON.stringify({
        fullName: 'Jean Baptiste',
        jobTitle: 'Super-Admin',
        department: 'Direction',
        email: 'directeur@plateforme.ht',
        phone: '+509 4452-1822',
        language: 'Français',
        city: 'Port-au-Prince',
        country: 'Haïti',
        websiteOrLinkedIn: 'https://exemple.ht',
        bio: 'Profil vérifié',
        avatarDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      }),
    });
    assert.equal(profRes.status, 200);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.HUB_ENCRYPTION_KEY = prevKey;
    process.env.HUB_MODE = prevMode;
    process.env.HUB_COOKIE_SAMESITE = prevSameSite;
    if (prevAllow === undefined) delete process.env.HUB_ALLOWED_GOOGLE_EMAILS;
    else process.env.HUB_ALLOWED_GOOGLE_EMAILS = prevAllow;
    if (prevClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevClientId;
    if (prevClientSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = prevClientSecret;
  }
});
