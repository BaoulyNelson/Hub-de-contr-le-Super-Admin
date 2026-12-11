import type {
  AdminProfile,
  AuditLogEntry,
  HubProject,
  HubSettings,
  PlatformConfig,
  ProjectSnapshot,
  SyncLogEntry,
} from '../domain/hub.ts';
import type { TelemetrySummary } from '../domain/telemetry.ts';

function createPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEMO_DEFAULT_PLATFORM: PlatformConfig = {
  platformName: 'Hub de contrôle Super-Admin',
  tagline: 'Console de supervision SaaS multi-projets',
  organizationName: 'HUB',
  logoDataUrl: null,
  supportEmail: 'supervision@exemple.ht',
  supportPhone: '+509 4400-0000',
  address: 'Delmas 60, Musseau',
  city: 'Port-au-Prince',
  country: 'Haïti',
  websiteUrl: 'https://hub.exemple.ht',
};

export const DEMO_DEFAULT_PROFILE: AdminProfile = {
  fullName: 'BaoulyNelson',
  username: 'BaoulyNelson',
  jobTitle: 'Super-administrateur Plateforme',
  department: 'Direction & Administration',
  email: 'elconquistadorbaoulyn@hub.local',
  phone: '+509 4452-1822',
  language: 'Français',
  city: 'Port-au-Prince',
  country: 'Haïti',
  websiteOrLinkedIn: 'https://hub.exemple.ht',
  bio: 'Supervision des plateformes SaaS multi-tenant (ClairLivre, Klasik ERP, Radyo Mab Yal FM).',
  avatarDataUrl: null,
};

export const DEMO_DEFAULT_SETTINGS: HubSettings = {
  globalSyncIntervalMinutes: 5,
  idleTimeoutMinutes: 10,
  timezone: 'America/Port-au-Prince',
  retentionDays: 90,
  preferredMode: 'demo',
  baseIndicativeCurrency: 'USD',
  indicativeRatesPerBase: {
    HTG: 132,
    EUR: 0.92,
  },
  thresholds: {
    offlineMinutes: 10,
    highLatencyMs: 1200,
    pendingPaymentsMax: 5,
    minMfaAdoptionPct: 25,
    trialsExpiringWarnCount: 3,
  },
  platform: structuredClone(DEMO_DEFAULT_PLATFORM),
};

export type DemoSeedDataset = {
  projects: HubProject[];
  snapshotsByProject: Map<string, ProjectSnapshot[]>;
  syncLogsByProject: Map<string, SyncLogEntry[]>;
  auditLogs: AuditLogEntry[];
  settings: HubSettings;
  profile: AdminProfile;
};

export function createDeterministicDemoDataset(nowMs: number = Date.now()): DemoSeedDataset {
  const rng = createPrng(20261210);
  const iso = (offsetMinutes: number) => new Date(nowMs - offsetMinutes * 60_000).toISOString();

  const projects: HubProject[] = [
    {
      id: 'proj-clairlivre',
      name: 'ClairLivre',
      code: 'clairlivre',
      type: 'accounting_saas',
      environment: 'production',
      baseUrl: 'https://clairlivre.exemple.ht',
      telemetryPath: '/api/superadmin/telemetry/summary/',
      adminConsoleUrl: 'https://clairlivre.exemple.ht/admin/',
      enabled: true,
      syncIntervalMinutes: null,
      tokenConfigured: true,
      tokenLast4: '9a4F',
      status: 'online',
      lastSyncAttemptAt: iso(2),
      lastSyncSuccessAt: iso(2),
      lastLatencyMs: 84,
      lastErrorCode: null,
      lastErrorMessage: null,
      consecutiveFailures: 0,
      appVersion: '2026.12.1',
      createdAt: iso(90 * 24 * 60),
      updatedAt: iso(2),
    },
    {
      id: 'proj-klasik-erp',
      name: 'Klasik ERP',
      code: 'klasik_erp',
      type: 'education_erp',
      environment: 'production',
      baseUrl: 'https://klasik-erp.exemple.ht',
      telemetryPath: '/api/superadmin/telemetry/summary/',
      adminConsoleUrl: 'https://klasik-erp.exemple.ht/supervision/',
      enabled: true,
      syncIntervalMinutes: 5,
      tokenConfigured: true,
      tokenLast4: '3c8B',
      status: 'degraded',
      lastSyncAttemptAt: iso(3),
      lastSyncSuccessAt: iso(3),
      lastLatencyMs: 1840,
      lastErrorCode: null,
      lastErrorMessage: null,
      consecutiveFailures: 0,
      appVersion: '2026.11.4',
      createdAt: iso(90 * 24 * 60),
      updatedAt: iso(3),
    },
    {
      id: 'proj-radyo-mab',
      name: 'Radyo Mab Yal FM',
      code: 'radyo_mab_yal',
      type: 'radio_media',
      environment: 'production',
      baseUrl: 'https://radyomabyal.exemple.ht',
      telemetryPath: '/api/superadmin/telemetry/summary/',
      adminConsoleUrl: 'https://radyomabyal.exemple.ht/console/',
      enabled: true,
      syncIntervalMinutes: 10,
      tokenConfigured: true,
      tokenLast4: '7k2M',
      status: 'online',
      lastSyncAttemptAt: iso(4),
      lastSyncSuccessAt: iso(4),
      lastLatencyMs: 112,
      lastErrorCode: null,
      lastErrorMessage: null,
      consecutiveFailures: 0,
      appVersion: '2026.10.2',
      createdAt: iso(90 * 24 * 60),
      updatedAt: iso(4),
    },
    {
      id: 'proj-paie-express',
      name: 'PaieExpress HT',
      code: 'paie_express',
      type: 'generic_saas',
      environment: 'staging',
      baseUrl: 'https://staging-paie.exemple.ht',
      telemetryPath: '/api/superadmin/telemetry/summary/',
      adminConsoleUrl: 'https://staging-paie.exemple.ht/admin/',
      enabled: true,
      syncIntervalMinutes: 5,
      tokenConfigured: true,
      tokenLast4: '5p1Q',
      status: 'offline',
      lastSyncAttemptAt: iso(1),
      lastSyncSuccessAt: iso(26),
      lastLatencyMs: null,
      lastErrorCode: 'TIMEOUT',
      lastErrorMessage: 'Délai d’attente dépassé lors de l’appel au projet (8 s).',
      consecutiveFailures: 4,
      appVersion: '2026.12.0-rc2',
      createdAt: iso(90 * 24 * 60),
      updatedAt: iso(1),
    },
    {
      id: 'proj-scolaire-plus',
      name: 'ScolairePlus',
      code: 'scolaire_plus',
      type: 'education_erp',
      environment: 'production',
      baseUrl: 'https://scolaireplus.exemple.ht',
      telemetryPath: '/api/superadmin/telemetry/summary/',
      adminConsoleUrl: 'https://scolaireplus.exemple.ht/admin/',
      enabled: true,
      syncIntervalMinutes: 5,
      tokenConfigured: true,
      tokenLast4: '1x9Z',
      status: 'auth_error',
      lastSyncAttemptAt: iso(2),
      lastSyncSuccessAt: iso(185),
      lastLatencyMs: 95,
      lastErrorCode: 'AUTH_ERROR',
      lastErrorMessage: 'Jeton refusé par le projet (HTTP 401).',
      consecutiveFailures: 6,
      appVersion: '2026.09.8',
      createdAt: iso(90 * 24 * 60),
      updatedAt: iso(2),
    },
  ];

  const snapshotsByProject = new Map<string, ProjectSnapshot[]>();
  const syncLogsByProject = new Map<string, SyncLogEntry[]>();

  // Génère 90 jours d'historique déterministe (1 point par jour + point le plus récent)
  for (const project of projects) {
    const snaps: ProjectSnapshot[] = [];
    const logs: SyncLogEntry[] = [];

    for (let day = 90; day >= 0; day -= 1) {
      const progress = (90 - day) / 90;
      const noise = (rng() - 0.5) * 0.08;
      let collectedAt = iso(day * 24 * 60 + 2);
      if (day === 0 && project.lastSyncSuccessAt) {
        collectedAt = project.lastSyncSuccessAt;
      }

      let summary: TelemetrySummary;
      let latencyMs = 90;

      if (project.id === 'proj-clairlivre') {
        const active = Math.round(72 + progress * 25 + noise * 12);
        const trial = Math.round(14 + progress * 7 + rng() * 4);
        const paid = Math.round(55 + progress * 21 + noise * 6);
        const usdMrr = paid * 6000;
        const htgMrr = paid * 220000;
        latencyMs = day === 0 ? 84 : Math.round(68 + rng() * 45);
        summary = {
          schema_version: '1.0',
          generated_at: collectedAt,
          project: {
            code: project.code,
            name: project.name,
            type: project.type,
            environment: project.environment,
            app_version: project.appVersion,
          },
          capabilities: ['health', 'tenants', 'subscriptions', 'users', 'quotas', 'custom_metrics'],
          health: {
            status: 'ok',
            database_ok: true,
            db_latency_ms: 4,
            critical_errors_24h: 0,
            last_error_at: null,
          },
          tenants: {
            total: active + trial + 10,
            active: day === 0 ? 97 : active,
            trial: day === 0 ? 21 : trial,
            suspended: 6,
            free: 4,
            created_last_30d: 14,
          },
          subscriptions: {
            paid_active: day === 0 ? 76 : paid,
            trials_running: day === 0 ? 21 : trial,
            trials_expiring_7d: 5,
            pending_payments: 3,
            overdue: 2,
            mrr: [{ currency: 'USD', amount_minor: day === 0 ? 456000 : usdMrr }],
            collected_last_30d: [
              { currency: 'USD', amount_minor: day === 0 ? 512000 : Math.round(usdMrr * 1.1) },
              { currency: 'HTG', amount_minor: day === 0 ? 18400000 : htgMrr },
            ],
          },
          users: {
            total: 412,
            active_30d: Math.round(230 + progress * 68),
            mfa_enabled: 87,
            mfa_adoption_pct: 21.1,
          },
          quotas: [
            { key: 'seats', label: 'Sièges utilisateurs', used: 412, limit: null },
            { key: 'storage_gb', label: 'Stockage pièces comptables (Go)', used: 184, limit: 500 },
          ],
          alerts:
            day === 0
              ? [
                  {
                    code: 'payments_pending',
                    severity: 'warning',
                    message: '3 paiements en attente de validation',
                    count: 3,
                  },
                ]
              : [],
          custom_metrics: [
            { key: 'invoices_issued_30d', label: 'Factures émises (30 j)', value: 1840, unit: 'count' },
          ],
        };
      } else if (project.id === 'proj-klasik-erp') {
        const active = Math.round(28 + progress * 6 + rng() * 2);
        const paid = Math.round(24 + progress * 7);
        latencyMs = day === 0 ? 1840 : day < 3 ? Math.round(1450 + rng() * 450) : Math.round(240 + rng() * 140);
        summary = {
          schema_version: '1.0',
          generated_at: collectedAt,
          project: {
            code: project.code,
            name: project.name,
            type: project.type,
            environment: project.environment,
            app_version: project.appVersion,
          },
          capabilities: ['health', 'tenants', 'subscriptions', 'users', 'quotas', 'custom_metrics'],
          health: {
            status: day === 0 ? 'degraded' : 'ok',
            database_ok: true,
            db_latency_ms: day === 0 ? 418 : 28,
            critical_errors_24h: day === 0 ? 2 : 0,
            last_error_at: day === 0 ? iso(18) : null,
          },
          tenants: {
            total: 42,
            active: day === 0 ? 34 : active,
            trial: 5,
            suspended: 2,
            free: 1,
            created_last_30d: 4,
          },
          subscriptions: {
            paid_active: day === 0 ? 31 : paid,
            trials_running: 5,
            trials_expiring_7d: 2,
            pending_payments: 6,
            overdue: 3,
            mrr: [
              { currency: 'HTG', amount_minor: day === 0 ? 46500000 : paid * 1500000 },
              { currency: 'USD', amount_minor: day === 0 ? 124000 : paid * 4000 },
            ],
            collected_last_30d: [
              { currency: 'HTG', amount_minor: 48200000 },
              { currency: 'USD', amount_minor: 138000 },
            ],
          },
          users: {
            total: 1240,
            active_30d: Math.round(760 + progress * 130),
            mfa_enabled: 180,
            mfa_adoption_pct: 14.5,
          },
          quotas: [
            { key: 'learners', label: 'Apprenants inscrits', used: 18420, limit: 25000 },
            { key: 'sms_credits', label: 'Notifications SMS mensuelles', used: 9200, limit: 15000 },
          ],
          alerts:
            day === 0
              ? [
                  {
                    code: 'db_slow_queries',
                    severity: 'warning',
                    message: 'Temps de réponse SQL élevé sur le module bulletins',
                    count: 2,
                  },
                ]
              : [],
          custom_metrics: [
            { key: 'bulletins_30d', label: 'Bulletins générés (30 j)', value: 6420, unit: 'count' },
          ],
        };
      } else if (project.id === 'proj-radyo-mab') {
        latencyMs = day === 0 ? 112 : Math.round(80 + rng() * 50);
        summary = {
          schema_version: '1.0',
          generated_at: collectedAt,
          project: {
            code: project.code,
            name: project.name,
            type: project.type,
            environment: project.environment,
            app_version: project.appVersion,
          },
          capabilities: ['health', 'users', 'quotas', 'custom_metrics'],
          health: {
            status: 'ok',
            database_ok: true,
            db_latency_ms: 9,
            critical_errors_24h: 0,
            last_error_at: null,
          },
          tenants: null,
          subscriptions: null,
          users: {
            total: 28,
            active_30d: 24,
            mfa_enabled: 19,
            mfa_adoption_pct: 67.9,
          },
          quotas: [
            { key: 'audio_storage_gb', label: 'Archives audio (Go)', used: 312, limit: 500 },
            { key: 'stream_slots', label: 'Capacité auditeurs simultanés', used: 1480, limit: 5000 },
          ],
          alerts: [],
          custom_metrics: [
            { key: 'podcasts_30d', label: 'Émissions archivées (30 j)', value: 64, unit: 'count' },
            { key: 'stream_uptime_pct', label: 'Disponibilité flux audio', value: 99.8, unit: 'percent' },
          ],
        };
      } else if (project.id === 'proj-paie-express') {
        const active = Math.round(10 + progress * 4);
        latencyMs = Math.round(120 + rng() * 60);
        summary = {
          schema_version: '1.0',
          generated_at: collectedAt,
          project: {
            code: project.code,
            name: project.name,
            type: project.type,
            environment: project.environment,
            app_version: project.appVersion,
          },
          capabilities: ['health', 'tenants', 'subscriptions', 'users'],
          health: {
            status: 'ok',
            database_ok: true,
            db_latency_ms: 14,
            critical_errors_24h: 0,
            last_error_at: null,
          },
          tenants: {
            total: 19,
            active: day === 0 ? 14 : active,
            trial: 3,
            suspended: 2,
            free: 0,
            created_last_30d: 2,
          },
          subscriptions: {
            paid_active: 12,
            trials_running: 3,
            trials_expiring_7d: 1,
            pending_payments: 0,
            overdue: 1,
            mrr: [{ currency: 'USD', amount_minor: 96000 }],
            collected_last_30d: [{ currency: 'USD', amount_minor: 102000 }],
          },
          users: {
            total: 84,
            active_30d: 61,
            mfa_enabled: 28,
            mfa_adoption_pct: 33.3,
          },
          quotas: null,
          alerts: [],
          custom_metrics: null,
        };
      } else {
        // ScolairePlus (auth_error, dernier instantané valide il y a 185 min)
        const active = Math.round(9 + progress * 2);
        latencyMs = 95;
        summary = {
          schema_version: '1.0',
          generated_at: collectedAt,
          project: {
            code: project.code,
            name: project.name,
            type: project.type,
            environment: project.environment,
            app_version: project.appVersion,
          },
          capabilities: ['health', 'tenants', 'subscriptions', 'users'],
          health: {
            status: 'ok',
            database_ok: true,
            db_latency_ms: 11,
            critical_errors_24h: 0,
            last_error_at: null,
          },
          tenants: {
            total: 15,
            active: day === 0 ? 11 : active,
            trial: 2,
            suspended: 1,
            free: 1,
            created_last_30d: 1,
          },
          subscriptions: {
            paid_active: 10,
            trials_running: 2,
            trials_expiring_7d: 1,
            pending_payments: 1,
            overdue: 0,
            mrr: [{ currency: 'HTG', amount_minor: 12500000 }],
            collected_last_30d: [{ currency: 'HTG', amount_minor: 12500000 }],
          },
          users: {
            total: 210,
            active_30d: 145,
            mfa_enabled: 18,
            mfa_adoption_pct: 8.6,
          },
          quotas: null,
          alerts: [],
          custom_metrics: null,
        };
      }

      snaps.push({
        id: `snap-${project.code}-${day}`,
        projectId: project.id,
        collectedAt,
        latencyMs,
        summary,
      });
    }

    snapshotsByProject.set(project.id, snaps);

    // Logs de synchronisation récents
    if (project.id === 'proj-paie-express') {
      logs.push(
        {
          id: `log-${project.code}-1`,
          projectId: project.id,
          timestamp: iso(1),
          durationMs: 8002,
          outcome: 'offline',
          httpStatus: null,
          errorMessage: 'Délai d’attente dépassé lors de l’appel au projet (8 s).',
        },
        {
          id: `log-${project.code}-2`,
          projectId: project.id,
          timestamp: iso(11),
          durationMs: 8004,
          outcome: 'offline',
          httpStatus: null,
          errorMessage: 'Délai d’attente dépassé lors de l’appel au projet (8 s).',
        },
        {
          id: `log-${project.code}-3`,
          projectId: project.id,
          timestamp: iso(26),
          durationMs: 138,
          outcome: 'success',
          httpStatus: 200,
          errorMessage: null,
        },
      );
    } else if (project.id === 'proj-scolaire-plus') {
      logs.push(
        {
          id: `log-${project.code}-1`,
          projectId: project.id,
          timestamp: iso(2),
          durationMs: 95,
          outcome: 'auth_error',
          httpStatus: 401,
          errorMessage: 'Jeton refusé par le projet (HTTP 401).',
        },
        {
          id: `log-${project.code}-2`,
          projectId: project.id,
          timestamp: iso(185),
          durationMs: 104,
          outcome: 'success',
          httpStatus: 200,
          errorMessage: null,
        },
      );
    } else if (project.id === 'proj-klasik-erp') {
      logs.push(
        {
          id: `log-${project.code}-1`,
          projectId: project.id,
          timestamp: iso(3),
          durationMs: 1840,
          outcome: 'degraded',
          httpStatus: 200,
          errorMessage: null,
        },
        {
          id: `log-${project.code}-2`,
          projectId: project.id,
          timestamp: iso(8),
          durationMs: 1520,
          outcome: 'degraded',
          httpStatus: 200,
          errorMessage: null,
        },
      );
    } else {
      logs.push(
        {
          id: `log-${project.code}-1`,
          projectId: project.id,
          timestamp: project.lastSyncAttemptAt ?? iso(2),
          durationMs: project.lastLatencyMs ?? 90,
          outcome: 'success',
          httpStatus: 200,
          errorMessage: null,
        },
        {
          id: `log-${project.code}-2`,
          projectId: project.id,
          timestamp: iso(12),
          durationMs: (project.lastLatencyMs ?? 90) + 12,
          outcome: 'success',
          httpStatus: 200,
          errorMessage: null,
        },
      );
    }

    syncLogsByProject.set(project.id, logs);
  }

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'audit-1',
      timestamp: iso(15),
      actor: 'superadmin@hub.local',
      action: 'sync.all',
      targetType: 'system',
      targetId: null,
      targetLabel: 'Tous les projets',
      summary: 'Synchronisation globale : 3 réussi(s), 2 en échec',
    },
    {
      id: 'audit-2',
      timestamp: iso(95),
      actor: 'superadmin@hub.local',
      action: 'project.tested',
      targetType: 'project',
      targetId: 'proj-clairlivre',
      targetLabel: 'ClairLivre',
      summary: 'Test de connexion ClairLivre : valide',
    },
    {
      id: 'audit-3',
      timestamp: iso(340),
      actor: 'superadmin@hub.local',
      action: 'settings.updated',
      targetType: 'settings',
      targetId: null,
      targetLabel: 'Paramètres globaux',
      summary: 'Mise à jour des seuils d’alerte et des taux indicatifs',
    },
  ];

  return {
    projects,
    snapshotsByProject,
    syncLogsByProject,
    auditLogs,
    settings: structuredClone(DEMO_DEFAULT_SETTINGS),
    profile: structuredClone(DEMO_DEFAULT_PROFILE),
  };
}
