import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { TelemetryCollectorService } from '../server/collector/scheduler.ts';
import { createHubApp } from '../server/index.ts';
import { JsonHubRepository } from '../server/repository/JsonHubRepository.ts';
import { evaluatePasswordStrength, generateStrongPassword } from '../src/lib/passwordPolicy.ts';

test('Politique de mots de passe : valide complexité, rejette préfixe e-mail et génère un mot de passe fort', () => {
  assert.equal(evaluatePasswordStrength('tropcourt', 'admin@exemple.ht').valid, false);
  assert.equal(evaluatePasswordStrength('sansmajuscule123!', 'admin@exemple.ht').valid, false);
  assert.equal(evaluatePasswordStrength('SansSpecial1234', 'admin@exemple.ht').valid, false);
  assert.equal(evaluatePasswordStrength('MonAdminSuper123!', 'admin@exemple.ht').valid, false);

  const strong = evaluatePasswordStrength('Klasik#Hub2026!', 'admin@exemple.ht');
  assert.equal(strong.valid, true);
  assert.equal(strong.score, 4);

  const generated = generateStrongPassword(18);
  assert.equal(generated.length, 18);
  assert.equal(evaluatePasswordStrength(generated, 'admin@exemple.ht').valid, true);
});

test('Gestion complète des mots de passe : changement, révocation des autres sessions et codes de secours', async () => {
  const prevKey = process.env.HUB_ENCRYPTION_KEY;
  const prevMode = process.env.HUB_MODE;
  const prevSameSite = process.env.HUB_COOKIE_SAMESITE;

  process.env.HUB_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.HUB_MODE = 'live';
  process.env.HUB_COOKIE_SAMESITE = 'Strict';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-pwd-test-'));
  const repo = new JsonHubRepository(path.join(tmpDir, 'store.json'));
  const collector = new TelemetryCollectorService(repo);
  const app = createHubApp({ repo, collector });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Adresse invalide');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Setup rejette mot de passe faible
    const weakSetup = await fetch(`${baseUrl}/api/hub/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
      body: JSON.stringify({ email: 'directeur@hub.ht', password: 'motdepassefaible' }),
    });
    assert.equal(weakSetup.status, 400);

    // 2. Setup valide
    const initialPwd = 'ClairLivre#2026!';
    const okSetup = await fetch(`${baseUrl}/api/hub/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
      body: JSON.stringify({ email: 'directeur@hub.ht', password: initialPwd }),
    });
    assert.equal(okSetup.status, 201);
    const cookieSession1 = (okSetup.headers.get('set-cookie') ?? '').split(';')[0];

    // 3. Seconde session ouverte sur un autre navigateur
    const login2 = await fetch(`${baseUrl}/api/hub/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
      body: JSON.stringify({ email: 'directeur@hub.ht', password: initialPwd }),
    });
    assert.equal(login2.status, 200);
    const cookieSession2 = (login2.headers.get('set-cookie') ?? '').split(';')[0];

    // 4. Changement de mot de passe refusé si mot de passe actuel erroné
    const badCurrent = await fetch(`${baseUrl}/api/hub/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: cookieSession1,
      },
      body: JSON.stringify({
        currentPassword: 'MauvaisPassword99!',
        newPassword: 'NouveauHub#2027!',
      }),
    });
    assert.equal(badCurrent.status, 401);

    // 5. Changement de mot de passe valide depuis la session 1
    const secondPwd = 'NouveauHub#2027!';
    const changed = await fetch(`${baseUrl}/api/hub/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: cookieSession1,
      },
      body: JSON.stringify({
        currentPassword: initialPwd,
        newPassword: secondPwd,
      }),
    });
    assert.equal(changed.status, 200);
    const refreshedCookie1 = (changed.headers.get('set-cookie') ?? '').split(';')[0];

    // 6. La session 2 (ancienne session) est automatiquement révoquée !
    const revokedCheck = await fetch(`${baseUrl}/api/hub/projects`, {
      headers: { Cookie: cookieSession2 },
    });
    assert.equal(revokedCheck.status, 401);

    // La nouvelle session 1 reste active
    const activeCheck = await fetch(`${baseUrl}/api/hub/projects`, {
      headers: { Cookie: refreshedCookie1 },
    });
    assert.equal(activeCheck.status, 200);

    // 7. Génération des 8 codes de secours (refusée sans bon mot de passe)
    const badGen = await fetch(`${baseUrl}/api/hub/auth/recovery-codes/regenerate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: refreshedCookie1,
      },
      body: JSON.stringify({ currentPassword: initialPwd }),
    });
    assert.equal(badGen.status, 401);

    const okGen = await fetch(`${baseUrl}/api/hub/auth/recovery-codes/regenerate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-CSRF': '1',
        Cookie: refreshedCookie1,
      },
      body: JSON.stringify({ currentPassword: secondPwd }),
    });
    assert.equal(okGen.status, 200);
    const genBody = (await okGen.json()) as { codes: string[]; remaining: number };
    assert.equal(genBody.remaining, 8);
    assert.equal(genBody.codes.length, 8);

    // 8. Réinitialisation via code de secours (usage unique)
    const thirdPwd = 'RecupereHub#2028!';
    const resetOk = await fetch(`${baseUrl}/api/hub/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
      body: JSON.stringify({
        email: 'directeur@hub.ht',
        recoveryCode: genBody.codes[0],
        newPassword: thirdPwd,
      }),
    });
    assert.equal(resetOk.status, 200);
    const resetBody = (await resetOk.json()) as {
      authenticated: boolean;
      recoveryCodesRemaining: number;
    };
    assert.equal(resetBody.authenticated, true);
    assert.equal(resetBody.recoveryCodesRemaining, 7);

    // 9. Rejeu du même code de secours refusé
    const replayReset = await fetch(`${baseUrl}/api/hub/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
      body: JSON.stringify({
        email: 'directeur@hub.ht',
        recoveryCode: genBody.codes[0],
        newPassword: 'EncoreUnAutre#2029!',
      }),
    });
    assert.equal(replayReset.status, 401);

    // 10. Connexion finale avec le troisième mot de passe
    const login3 = await fetch(`${baseUrl}/api/hub/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-CSRF': '1' },
      body: JSON.stringify({ email: 'directeur@hub.ht', password: thirdPwd }),
    });
    assert.equal(login3.status, 200);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.HUB_ENCRYPTION_KEY = prevKey;
    process.env.HUB_MODE = prevMode;
    process.env.HUB_COOKIE_SAMESITE = prevSameSite;
  }
});
