import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeIndicativeConversion,
  consolidateKpis,
  isSnapshotStale,
  sumMoneyByCurrency,
} from '../src/domain/aggregation.ts';
import { DEMO_DEFAULT_SETTINGS, createDeterministicDemoDataset } from '../src/providers/demoSeed.ts';
import type { ProjectWithSnapshot } from '../src/domain/hub.ts';

test('Agrégation : n’additionne jamais des devises différentes', () => {
  const summed = sumMoneyByCurrency([
    [
      { currency: 'USD', amount_minor: 456000 },
      { currency: 'HTG', amount_minor: 18400000 },
    ],
    [
      { currency: 'USD', amount_minor: 124000 },
      { currency: 'EUR', amount_minor: 50000 },
    ],
  ]);

  assert.deepEqual(summed, [
    { currency: 'EUR', amount_minor: 50000 },
    { currency: 'HTG', amount_minor: 18400000 },
    { currency: 'USD', amount_minor: 580000 },
  ]);
});

test('Agrégation : exclut les sections nulles et suit exactement la couverture', () => {
  const fixedNow = Date.parse('2026-12-10T12:00:00Z');
  const seed = createDeterministicDemoDataset(fixedNow);

  const items: ProjectWithSnapshot[] = seed.projects.map((project) => {
    const snaps = seed.snapshotsByProject.get(project.id) ?? [];
    return {
      project,
      latestSnapshot: snaps[snaps.length - 1] ?? null,
      isStale: false,
      openAlertsCount: 0,
      activeTenantsTrend: [],
    };
  });

  // Désactiver un projet et vérifier qu'il est exclu du périmètre éligible
  items[4].project.enabled = false;

  const kpis = consolidateKpis(items, [], DEMO_DEFAULT_SETTINGS);
  // 4 projets activés ; Radyo Mab Yal FM a tenants=null et subscriptions=null => 3 reporting sur 4
  assert.equal(kpis.projectsEnabled, 4);
  assert.equal(kpis.tenantsCoverage.eligible, 4);
  assert.equal(kpis.tenantsCoverage.reporting, 3);
  assert.equal(kpis.subscriptionsCoverage.reporting, 3);
  assert.equal(kpis.usersCoverage.reporting, 4);
  // Somme des tenants actifs des 3 projets (ClairLivre 97 + Klasik 34 + PaieExpress 14) = 145
  assert.equal(kpis.activeTenants, 145);
});

test('Agrégation : détecte les données obsolètes au-delà de 2 intervalles', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const fresh = new Date(now - 8 * 60_000).toISOString();
  const stale = new Date(now - 11 * 60_000).toISOString();

  assert.equal(isSnapshotStale(fresh, null, 5, now), false);
  assert.equal(isSnapshotStale(stale, null, 5, now), true);
  assert.equal(isSnapshotStale(stale, 10, 5, now), false);
});

test('Agrégation : conversion indicative optionnelle sans altérer les totaux par devise', () => {
  const estimate = computeIndicativeConversion(
    [
      { currency: 'USD', amount_minor: 10000 }, // 100 USD
      { currency: 'HTG', amount_minor: 1320000 }, // 13 200 HTG / 132 = 100 USD
    ],
    'USD',
    { HTG: 132 },
  );
  assert.deepEqual(estimate, { currency: 'USD', amount_minor: 20000 });
});
