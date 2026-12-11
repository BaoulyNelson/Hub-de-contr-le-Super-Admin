import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAndSanitizeTelemetry } from '../src/domain/telemetry.ts';

function validPayload() {
  return {
    schema_version: '1.0',
    generated_at: '2026-12-10T19:54:00Z',
    project: {
      code: 'clairlivre',
      name: 'ClairLivre',
      type: 'accounting_saas',
      environment: 'production',
      app_version: '2026.12.1',
    },
    capabilities: ['health', 'tenants', 'subscriptions', 'users', 'quotas'],
    health: {
      status: 'ok',
      database_ok: true,
      db_latency_ms: 4,
      critical_errors_24h: 0,
      last_error_at: null,
    },
    tenants: {
      total: 128,
      active: 97,
      trial: 21,
      suspended: 6,
      free: 4,
      created_last_30d: 14,
    },
    subscriptions: {
      paid_active: 76,
      trials_running: 21,
      trials_expiring_7d: 5,
      pending_payments: 3,
      overdue: 2,
      mrr: [{ currency: 'usd', amount_minor: 456000 }],
      collected_last_30d: [
        { currency: 'USD', amount_minor: 512000 },
        { currency: 'HTG', amount_minor: 18400000 },
      ],
    },
    users: {
      total: 412,
      active_30d: 298,
      mfa_enabled: 87,
      mfa_adoption_pct: 21.1,
    },
    quotas: [{ key: 'seats', label: 'Sièges utilisateurs', used: 412, limit: null }],
    alerts: [
      {
        code: 'payments_pending',
        severity: 'warning',
        message: '3 paiements en attente de validation',
        count: 3,
      },
    ],
    custom_metrics: [
      { key: 'invoices_issued_30d', label: 'Factures émises (30 j)', value: 1840, unit: 'count' },
    ],
  };
}

test('Contrat télémétrie : accepte un payload v1.0 valide et normalise la devise', () => {
  const res = validateAndSanitizeTelemetry(validPayload());
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.project.code, 'clairlivre');
    assert.equal(res.data.subscriptions?.mrr[0].currency, 'USD');
  }
});

test('Contrat télémétrie : tolère les champs inconnus en plus mais les supprime avant stockage', () => {
  const raw = {
    ...validPayload(),
    extra_top_level: 'secret-inattendu',
    tenants: {
      ...validPayload().tenants,
      customer_emails: ['fuite@exemple.ht'],
    },
  };
  const res = validateAndSanitizeTelemetry(raw);
  assert.equal(res.ok, true);
  if (res.ok) {
    const serialized = JSON.stringify(res.data);
    assert.equal(serialized.includes('extra_top_level'), false);
    assert.equal(serialized.includes('customer_emails'), false);
    assert.equal(serialized.includes('fuite@exemple.ht'), false);
  }
});

test('Contrat télémétrie : accepte les sections absentes ou null (Non applicable)', () => {
  const raw = {
    schema_version: '1.3',
    generated_at: '2026-12-10T19:54:00Z',
    project: {
      code: 'radyo_mab_yal',
      name: 'Radyo Mab Yal FM',
      type: 'radio_media',
      environment: 'production',
    },
    capabilities: ['health'],
    health: {
      status: 'ok',
      database_ok: true,
    },
    tenants: null,
    subscriptions: null,
  };
  const res = validateAndSanitizeTelemetry(raw);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.tenants, null);
    assert.equal(res.data.subscriptions, null);
    assert.equal(res.data.users, null);
  }
});

test('Contrat télémétrie : rejette une version majeure incompatible', () => {
  const raw = { ...validPayload(), schema_version: '2.0' };
  const res = validateAndSanitizeTelemetry(raw);
  assert.equal(res.ok, false);
});

test('Contrat télémétrie : rejette les types invalides (montant flottant, date sans Z, MFA > 100)', () => {
  const floatMoney = validPayload();
  floatMoney.subscriptions.mrr[0].amount_minor = 45.6;
  assert.equal(validateAndSanitizeTelemetry(floatMoney).ok, false);

  const badDate = { ...validPayload(), generated_at: '2026-12-10T19:54:00' };
  assert.equal(validateAndSanitizeTelemetry(badDate).ok, false);

  const badMfa = validPayload();
  badMfa.users.mfa_adoption_pct = 120;
  assert.equal(validateAndSanitizeTelemetry(badMfa).ok, false);
});
