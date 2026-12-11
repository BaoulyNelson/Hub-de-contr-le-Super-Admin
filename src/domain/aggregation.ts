import type {
  ConsolidatedKpis,
  HubAlert,
  HubProject,
  HubSettings,
  ProjectSnapshot,
  ProjectStatus,
  ProjectWithSnapshot,
} from './hub.ts';
import type { MoneyAmount, ProjectEnvironment, ProjectType } from './telemetry.ts';

export type ProjectFilters = {
  search: string;
  type: ProjectType | 'all';
  status: ProjectStatus | 'all';
  environment: ProjectEnvironment | 'all';
  alertsOnly: boolean;
  sortBy: 'name' | 'status' | 'alerts' | 'lastSync';
};

export function isSnapshotStale(
  lastSyncSuccessAt: string | null,
  projectIntervalMinutes: number | null,
  globalIntervalMinutes: number,
  nowMs: number = Date.now(),
): boolean {
  if (!lastSyncSuccessAt) return false;
  const parsed = Date.parse(lastSyncSuccessAt);
  if (Number.isNaN(parsed)) return false;
  const interval = Math.max(1, projectIntervalMinutes ?? globalIntervalMinutes);
  const maxAgeMs = interval * 2 * 60_000;
  return nowMs - parsed > maxAgeMs;
}

export function sumMoneyByCurrency(lists: MoneyAmount[][]): MoneyAmount[] {
  const totals = new Map<string, number>();
  for (const list of lists) {
    for (const item of list) {
      const code = item.currency.toUpperCase();
      totals.set(code, (totals.get(code) ?? 0) + item.amount_minor);
    }
  }
  return Array.from(totals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount_minor]) => ({ currency, amount_minor }));
}

/**
 * Calcule une estimation indicative dans la devise de base en utilisant les taux saisis
 * dans les paramètres (ex. base=USD, indicativeRatesPerBase={ HTG: 132 }).
 * Ne modifie jamais les montants réels par devise.
 */
export function computeIndicativeConversion(
  amounts: MoneyAmount[],
  baseCurrency: string,
  ratesPerBase: Record<string, number>,
): MoneyAmount | null {
  if (amounts.length === 0) return null;
  const base = baseCurrency.toUpperCase();
  let totalMinor = 0;

  for (const item of amounts) {
    const code = item.currency.toUpperCase();
    if (code === base) {
      totalMinor += item.amount_minor;
      continue;
    }
    const rate = ratesPerBase[code];
    if (!rate || !Number.isFinite(rate) || rate <= 0) {
      return null; // Conversion impossible si un taux manque
    }
    totalMinor += Math.round(item.amount_minor / rate);
  }

  return { currency: base, amount_minor: totalMinor };
}

export function consolidateKpis(
  items: ProjectWithSnapshot[],
  alerts: HubAlert[],
  settings: HubSettings,
): ConsolidatedKpis {
  const enabledItems = items.filter((item) => item.project.enabled);
  const projectsOnline = enabledItems.filter((item) => item.project.status === 'online').length;

  let activeTenants = 0;
  let tenantsReporting = 0;
  let trialsRunning = 0;
  let paidSubscriptions = 0;
  let pendingPayments = 0;
  let subscriptionsReporting = 0;
  let cumulatedActiveUsers30d = 0;
  let usersReporting = 0;

  const mrrLists: MoneyAmount[][] = [];
  const collectedLists: MoneyAmount[][] = [];

  for (const item of enabledItems) {
    const snap = item.latestSnapshot?.summary;
    if (!snap) continue;

    if (snap.tenants !== null) {
      tenantsReporting += 1;
      activeTenants += snap.tenants.active;
    }

    if (snap.subscriptions !== null) {
      subscriptionsReporting += 1;
      trialsRunning += snap.subscriptions.trials_running;
      paidSubscriptions += snap.subscriptions.paid_active;
      pendingPayments += snap.subscriptions.pending_payments;
      mrrLists.push(snap.subscriptions.mrr);
      collectedLists.push(snap.subscriptions.collected_last_30d);
    }

    if (snap.users !== null) {
      usersReporting += 1;
      cumulatedActiveUsers30d += snap.users.active_30d;
    }
  }

  const mrrByCurrency = sumMoneyByCurrency(mrrLists);
  const collected30dByCurrency = sumMoneyByCurrency(collectedLists);

  return {
    projectsOnline,
    projectsEnabled: enabledItems.length,
    projectsTotal: items.length,
    activeTenants,
    tenantsCoverage: { reporting: tenantsReporting, eligible: enabledItems.length },
    trialsRunning,
    paidSubscriptions,
    pendingPayments,
    subscriptionsCoverage: { reporting: subscriptionsReporting, eligible: enabledItems.length },
    cumulatedActiveUsers30d,
    usersCoverage: { reporting: usersReporting, eligible: enabledItems.length },
    openAlertsCount: alerts.length,
    mrrByCurrency,
    collected30dByCurrency,
    indicativeMrrEstimate: computeIndicativeConversion(
      mrrByCurrency,
      settings.baseIndicativeCurrency,
      settings.indicativeRatesPerBase,
    ),
    indicativeCollected30dEstimate: computeIndicativeConversion(
      collected30dByCurrency,
      settings.baseIndicativeCurrency,
      settings.indicativeRatesPerBase,
    ),
  };
}

export function evaluateProjectAlerts(
  projects: HubProject[],
  latestByProject: Map<string, ProjectSnapshot>,
  settings: HubSettings,
  nowMs: number = Date.now(),
): HubAlert[] {
  const alerts: HubAlert[] = [];
  const { thresholds } = settings;

  for (const project of projects) {
    if (!project.enabled) continue;
    const snap = latestByProject.get(project.id);

    // 1. Alertes remontées directement par le projet dans son dernier instantané
    if (snap) {
      for (const a of snap.summary.alerts) {
        alerts.push({
          id: `${project.id}:project:${a.code}`,
          projectId: project.id,
          projectName: project.name,
          projectCode: project.code,
          source: 'project',
          code: a.code,
          severity: a.severity,
          message: a.message,
          count: a.count ?? null,
          detectedAt: snap.collectedAt,
        });
      }
    }

    // 2. Règles seuils du Hub
    if (project.status === 'auth_error') {
      alerts.push({
        id: `${project.id}:hub:auth_error`,
        projectId: project.id,
        projectName: project.name,
        projectCode: project.code,
        source: 'hub_rule',
        code: 'auth_error',
        severity: 'critical',
        message: 'Jeton refusé par le projet (401/403). Rotation ou vérification requise.',
        count: 1,
        detectedAt: project.lastSyncAttemptAt ?? new Date(nowMs).toISOString(),
      });
    } else if (project.status === 'schema_error') {
      alerts.push({
        id: `${project.id}:hub:schema_error`,
        projectId: project.id,
        projectName: project.name,
        projectCode: project.code,
        source: 'hub_rule',
        code: 'schema_error',
        severity: 'warning',
        message: 'Réponse télémétrique non conforme au contrat v1.x.',
        count: 1,
        detectedAt: project.lastSyncAttemptAt ?? new Date(nowMs).toISOString(),
      });
    } else if (project.status === 'offline') {
      const refIso = project.lastSyncSuccessAt ?? project.lastSyncAttemptAt;
      const elapsedMin = refIso ? Math.round((nowMs - Date.parse(refIso)) / 60_000) : thresholds.offlineMinutes;
      if (!refIso || elapsedMin >= thresholds.offlineMinutes) {
        alerts.push({
          id: `${project.id}:hub:offline`,
          projectId: project.id,
          projectName: project.name,
          projectCode: project.code,
          source: 'hub_rule',
          code: 'project_offline',
          severity: 'critical',
          message: `Projet hors ligne depuis ${Math.max(1, elapsedMin)} min.`,
          count: 1,
          detectedAt: project.lastSyncAttemptAt ?? new Date(nowMs).toISOString(),
        });
      }
    }

    if (
      project.lastLatencyMs !== null &&
      project.lastLatencyMs > thresholds.highLatencyMs &&
      project.status !== 'offline'
    ) {
      alerts.push({
        id: `${project.id}:hub:high_latency`,
        projectId: project.id,
        projectName: project.name,
        projectCode: project.code,
        source: 'hub_rule',
        code: 'high_latency',
        severity: 'warning',
        message: `Latence élevée mesurée (${project.lastLatencyMs} ms > ${thresholds.highLatencyMs} ms).`,
        count: null,
        detectedAt: project.lastSyncAttemptAt ?? new Date(nowMs).toISOString(),
      });
    }

    if (snap?.summary.subscriptions) {
      const { pending_payments, trials_expiring_7d } = snap.summary.subscriptions;
      if (pending_payments > thresholds.pendingPaymentsMax) {
        const alreadyReported = snap.summary.alerts.some((a) => a.code === 'payments_pending');
        if (!alreadyReported) {
          alerts.push({
            id: `${project.id}:hub:pending_payments`,
            projectId: project.id,
            projectName: project.name,
            projectCode: project.code,
            source: 'hub_rule',
            code: 'pending_payments_threshold',
            severity: 'warning',
            message: `${pending_payments} paiements en attente dépassent le seuil (${thresholds.pendingPaymentsMax}).`,
            count: pending_payments,
            detectedAt: snap.collectedAt,
          });
        }
      }
      if (trials_expiring_7d >= thresholds.trialsExpiringWarnCount && trials_expiring_7d > 0) {
        alerts.push({
          id: `${project.id}:hub:trials_expiring`,
          projectId: project.id,
          projectName: project.name,
          projectCode: project.code,
          source: 'hub_rule',
          code: 'trials_expiring_7d',
          severity: 'info',
          message: `${trials_expiring_7d} essai(s) arrivent à expiration sous 7 jours.`,
          count: trials_expiring_7d,
          detectedAt: snap.collectedAt,
        });
      }
    }

    if (
      snap?.summary.users &&
      snap.summary.users.mfa_adoption_pct !== null &&
      snap.summary.users.mfa_adoption_pct !== undefined &&
      snap.summary.users.mfa_adoption_pct < thresholds.minMfaAdoptionPct
    ) {
      alerts.push({
        id: `${project.id}:hub:low_mfa`,
        projectId: project.id,
        projectName: project.name,
        projectCode: project.code,
        source: 'hub_rule',
        code: 'low_mfa_adoption',
        severity: 'info',
        message: `Adoption 2FA faible (${snap.summary.users.mfa_adoption_pct.toFixed(1)} % < ${thresholds.minMfaAdoptionPct} %).`,
        count: null,
        detectedAt: snap.collectedAt,
      });
    }
  }

  const severityRank: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => {
    const rankDiff = (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9);
    if (rankDiff !== 0) return rankDiff;
    return Date.parse(b.detectedAt) - Date.parse(a.detectedAt);
  });
}

const STATUS_PRIORITY: Record<ProjectStatus, number> = {
  offline: 0,
  auth_error: 1,
  schema_error: 2,
  degraded: 3,
  never_synced: 4,
  online: 5,
  disabled: 6,
};

export function filterAndSortProjects(
  items: ProjectWithSnapshot[],
  filters: ProjectFilters,
): ProjectWithSnapshot[] {
  const query = filters.search.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (query) {
      const hay = `${item.project.name} ${item.project.code}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    if (filters.type !== 'all' && item.project.type !== filters.type) return false;
    if (filters.status !== 'all' && item.project.status !== filters.status) return false;
    if (filters.environment !== 'all' && item.project.environment !== filters.environment) return false;
    if (filters.alertsOnly && item.openAlertsCount === 0) return false;
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case 'status': {
        const diff = STATUS_PRIORITY[a.project.status] - STATUS_PRIORITY[b.project.status];
        return diff !== 0 ? diff : a.project.name.localeCompare(b.project.name, 'fr');
      }
      case 'alerts': {
        const diff = b.openAlertsCount - a.openAlertsCount;
        return diff !== 0 ? diff : a.project.name.localeCompare(b.project.name, 'fr');
      }
      case 'lastSync': {
        const ta = a.project.lastSyncSuccessAt ? Date.parse(a.project.lastSyncSuccessAt) : 0;
        const tb = b.project.lastSyncSuccessAt ? Date.parse(b.project.lastSyncSuccessAt) : 0;
        return tb - ta;
      }
      case 'name':
      default:
        return a.project.name.localeCompare(b.project.name, 'fr');
    }
  });
}
