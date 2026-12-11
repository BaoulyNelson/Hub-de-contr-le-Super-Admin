import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPrivateOrReservedIp,
  SsrfValidationError,
  validateSafeOutboundUrl,
} from '../server/collector/ssrfGuard.ts';
import { fetchProjectTelemetry } from '../server/collector/fetchTelemetry.ts';

test('SSRF Guard : refuse HTTP simple et URL avec identifiants intégrés', async () => {
  await assert.rejects(
    () => validateSafeOutboundUrl('http://app.exemple.ht/api/superadmin/telemetry/summary/'),
    SsrfValidationError,
  );
  await assert.rejects(
    () => validateSafeOutboundUrl('https://admin:pass@app.exemple.ht/api/superadmin/telemetry/summary/'),
    SsrfValidationError,
  );
});

test('SSRF Guard : détecte toutes les plages IP privées, loopback, link-local et métadonnées', () => {
  const blocked = [
    '127.0.0.1',
    '127.0.1.1',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.10',
    '169.254.169.254',
    '::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIp(ip), true, `IP ${ip} devrait être bloquée`);
  }

  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  assert.equal(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946'), false);
});

test('SSRF Guard : bloque un domaine résolvant vers une IP privée/métadonnée', async () => {
  await assert.rejects(
    () =>
      validateSafeOutboundUrl('https://evil.exemple.ht/api/superadmin/telemetry/summary/', async () => [
        { address: '169.254.169.254', family: 4 },
      ]),
    SsrfValidationError,
  );

  const ok = await validateSafeOutboundUrl(
    'https://clairlivre.exemple.ht/api/superadmin/telemetry/summary/',
    async () => [{ address: '93.184.216.34', family: 4 }],
  );
  assert.equal(ok.hostname, 'clairlivre.exemple.ht');
});

test('Collector fetchTelemetry : refuse les redirections HTTP (302)', async () => {
  const result = await fetchProjectTelemetry({
    baseUrl: 'https://clairlivre.exemple.ht',
    telemetryPath: '/api/superadmin/telemetry/summary/',
    token: 'jeton-test-12345678',
    dnsResolver: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1:8080/internal' },
      }),
  });

  assert.equal(result.outcome, 'offline');
  assert.equal(result.errorCode, 'REDIRECT_BLOCKED');
});
