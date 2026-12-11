import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { TelemetryCollectorService } from '../server/collector/scheduler.ts';
import { createHubApp } from '../server/index.ts';
import { JsonHubRepository } from '../server/repository/JsonHubRepository.ts';

test('Isolation des secrets : aucune réponse API ne contient un jeton et les routes exigent une session + CSRF', async () => {
  const prevKey = process.env.HUB_ENCRYPTION_KEY;
  const prevMode = process.env.HUB_MODE;
  const prevSameSite = process.env.HUB_COOKIE_SAMESITE;

  process.env.HUB_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.HUB_MODE = 'live';
  process.env.HUB_COOKIE_SAMESITE = 'Strict';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-'));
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

    // 1. Accès non authentifié refusé (401)
    const unauthRes = await fetch(`${baseUrl}/api/hub/projects`);
    assert.equal(unauthRes.status, 401);

    // 2. Mutation sans en-tête CSRF refusée (403)
    const noCsrfRes = await fetch(`${baseUrl}/api/hub/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@exemple.ht', password: 'MotDePasseSuperLong123!' }),
    });
    assert.equal(noCsrfRes.status, 403);

    // 3. Initialisation admin valide avec en-tête CSRF
    const setupRes = await fetch(`${baseUrl}/api/hub/auth/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
      },
      body: JSON.stringify({ email: 'admin@exemple.ht', password: 'MotDePasseSuperLong123!' }),
    });
    assert.equal(setupRes.status, 201);
    const setCookieHeader = setupRes.headers.get('set-cookie') ?? '';
    assert.ok(setCookieHeader.includes('HttpOnly'));
    assert.ok(setCookieHeader.includes('SameSite=Strict'));
    const cookiePair = setCookieHeader.split(';')[0];

    const secretToken1 = 'jeton-secret-projet-initial-XYZ9876';
    const secretToken2 = 'jeton-secret-projet-rote-ABCD1234';

    // 4. Création d'un projet avec jeton en écriture seule
    const createRes = await fetch(`${baseUrl}/api/hub/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        name: 'ClairLivre',
        code: 'clairlivre',
        type: 'accounting_saas',
        environment: 'production',
        baseUrl: 'https://clairlivre.exemple.ht',
        telemetryPath: '/api/superadmin/telemetry/summary/',
        adminConsoleUrl: 'https://clairlivre.exemple.ht/admin/',
        enabled: true,
        token: secretToken1,
      }),
    });
    assert.equal(createRes.status, 201);
    const createText = await createRes.text();
    assert.equal(createText.includes(secretToken1), false);
    const createdObj = JSON.parse(createText);
    assert.equal(createdObj.project.tokenConfigured, true);
    assert.equal(createdObj.project.tokenLast4, '9876');

    const projectId = createdObj.project.id as string;

    // 5. Rotation de jeton
    const rotateRes = await fetch(`${baseUrl}/api/hub/projects/${projectId}/rotate-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: cookiePair,
      },
      body: JSON.stringify({ token: secretToken2 }),
    });
    assert.equal(rotateRes.status, 200);
    const rotateText = await rotateRes.text();
    assert.equal(rotateText.includes(secretToken1), false);
    assert.equal(rotateText.includes(secretToken2), false);

    // 6. Vérification sur toutes les routes de lecture qu'aucun secret ne fuit
    const endpoints = [
      '/api/hub/projects',
      '/api/hub/overview?period=7d',
      '/api/hub/alerts',
      '/api/hub/audit-log',
      `/api/hub/projects/${projectId}/sync-log`,
      `/api/hub/projects/${projectId}/snapshots?period=30d`,
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${baseUrl}${ep}`, { headers: { Cookie: cookiePair } });
      assert.equal(res.status, 200, `Échec sur ${ep}`);
      const body = await res.text();
      assert.equal(body.includes(secretToken1), false, `Fuite secretToken1 sur ${ep}`);
      assert.equal(body.includes(secretToken2), false, `Fuite secretToken2 sur ${ep}`);
      assert.equal(body.includes('encryptedToken'), false, `Champ encryptedToken exposé sur ${ep}`);
    }
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.HUB_ENCRYPTION_KEY = prevKey;
    process.env.HUB_MODE = prevMode;
    process.env.HUB_COOKIE_SAMESITE = prevSameSite;
  }
});
