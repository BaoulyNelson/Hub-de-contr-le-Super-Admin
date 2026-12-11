import { z } from 'zod';

export const PROJECT_TYPES = [
  'accounting_saas',
  'education_erp',
  'radio_media',
  'generic_saas',
  'other',
] as const;

export type ProjectType = (typeof PROJECT_TYPES)[number];

export const PROJECT_ENVIRONMENTS = ['production', 'staging', 'development'] as const;
export type ProjectEnvironment = (typeof PROJECT_ENVIRONMENTS)[number];

export const HEALTH_STATUSES = ['ok', 'degraded', 'down'] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export const ALERT_SEVERITIES = ['info', 'warning', 'critical'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

const isoUtcRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export const MoneyAmountSchema = z
  .object({
    currency: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{3}$/, 'Code devise ISO 4217 attendu (3 lettres)')
      .transform((val) => val.toUpperCase()),
    amount_minor: z.number().int('Le montant doit être un entier en unité mineure'),
  })
  .passthrough();

export const TelemetryProjectMetaSchema = z
  .object({
    code: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(120),
    type: z.enum(PROJECT_TYPES),
    environment: z.enum(PROJECT_ENVIRONMENTS),
    app_version: z.string().trim().min(1).max(64).optional().nullable(),
  })
  .passthrough();

export const TelemetryHealthSchema = z
  .object({
    status: z.enum(HEALTH_STATUSES),
    database_ok: z.boolean(),
    db_latency_ms: z.number().nonnegative().nullable().optional(),
    critical_errors_24h: z.number().int().nonnegative().nullable().optional(),
    last_error_at: z
      .string()
      .refine((v) => isoUtcRegex.test(v) && !Number.isNaN(Date.parse(v)), 'Horodatage UTC ISO 8601 invalide')
      .nullable()
      .optional(),
  })
  .passthrough();

export const TelemetryTenantsSchema = z
  .object({
    total: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    trial: z.number().int().nonnegative(),
    suspended: z.number().int().nonnegative(),
    free: z.number().int().nonnegative(),
    created_last_30d: z.number().int().nonnegative(),
  })
  .passthrough();

export const TelemetrySubscriptionsSchema = z
  .object({
    paid_active: z.number().int().nonnegative(),
    trials_running: z.number().int().nonnegative(),
    trials_expiring_7d: z.number().int().nonnegative(),
    pending_payments: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    mrr: z.array(MoneyAmountSchema),
    collected_last_30d: z.array(MoneyAmountSchema),
  })
  .passthrough();

export const TelemetryUsersSchema = z
  .object({
    total: z.number().int().nonnegative(),
    active_30d: z.number().int().nonnegative(),
    mfa_enabled: z.number().int().nonnegative().nullable().optional(),
    mfa_adoption_pct: z.number().min(0).max(100).nullable().optional(),
  })
  .passthrough();

export const TelemetryQuotaSchema = z
  .object({
    key: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(120),
    used: z.number().nonnegative(),
    limit: z.number().nonnegative().nullable(),
  })
  .passthrough();

export const TelemetryAlertSchema = z
  .object({
    code: z.string().trim().min(1).max(64),
    severity: z.enum(ALERT_SEVERITIES),
    message: z.string().trim().min(1).max(300),
    count: z.number().int().nonnegative().optional().nullable(),
  })
  .passthrough();

export const TelemetryCustomMetricSchema = z
  .object({
    key: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(120),
    value: z.number(),
    unit: z.string().trim().min(1).max(32),
  })
  .passthrough();

export const TelemetrySummarySchema = z
  .object({
    schema_version: z
      .string()
      .trim()
      .refine((v) => /^1\.\d+$/.test(v), {
        message: 'Schéma incompatible : la version majeure attendue est 1.x',
      }),
    generated_at: z
      .string()
      .refine((v) => isoUtcRegex.test(v) && !Number.isNaN(Date.parse(v)), {
        message: 'generated_at doit être une date ISO 8601 en UTC (suffixe Z)',
      }),
    project: TelemetryProjectMetaSchema,
    capabilities: z.array(z.string().trim().min(1).max(64)),
    health: TelemetryHealthSchema,
    tenants: TelemetryTenantsSchema.nullable().optional(),
    subscriptions: TelemetrySubscriptionsSchema.nullable().optional(),
    users: TelemetryUsersSchema.nullable().optional(),
    quotas: z.array(TelemetryQuotaSchema).nullable().optional(),
    alerts: z.array(TelemetryAlertSchema).nullable().optional(),
    custom_metrics: z.array(TelemetryCustomMetricSchema).nullable().optional(),
  })
  .passthrough();

export type MoneyAmount = {
  currency: string;
  amount_minor: number;
};

export type TelemetryProjectMeta = {
  code: string;
  name: string;
  type: ProjectType;
  environment: ProjectEnvironment;
  app_version?: string | null;
};

export type TelemetryHealth = {
  status: HealthStatus;
  database_ok: boolean;
  db_latency_ms?: number | null;
  critical_errors_24h?: number | null;
  last_error_at?: string | null;
};

export type TelemetryTenants = {
  total: number;
  active: number;
  trial: number;
  suspended: number;
  free: number;
  created_last_30d: number;
};

export type TelemetrySubscriptions = {
  paid_active: number;
  trials_running: number;
  trials_expiring_7d: number;
  pending_payments: number;
  overdue: number;
  mrr: MoneyAmount[];
  collected_last_30d: MoneyAmount[];
};

export type TelemetryUsers = {
  total: number;
  active_30d: number;
  mfa_enabled?: number | null;
  mfa_adoption_pct?: number | null;
};

export type TelemetryQuota = {
  key: string;
  label: string;
  used: number;
  limit: number | null;
};

export type TelemetryAlert = {
  code: string;
  severity: AlertSeverity;
  message: string;
  count?: number | null;
};

export type TelemetryCustomMetric = {
  key: string;
  label: string;
  value: number;
  unit: string;
};

export type TelemetrySummary = {
  schema_version: string;
  generated_at: string;
  project: TelemetryProjectMeta;
  capabilities: string[];
  health: TelemetryHealth;
  tenants: TelemetryTenants | null;
  subscriptions: TelemetrySubscriptions | null;
  users: TelemetryUsers | null;
  quotas: TelemetryQuota[] | null;
  alerts: TelemetryAlert[];
  custom_metrics: TelemetryCustomMetric[] | null;
};

export type ValidationResult =
  | { ok: true; data: TelemetrySummary }
  | { ok: false; errorMessage: string; issues: string[] };

/**
 * Valide un payload brut selon le contrat v1.x (tolérant aux champs inconnus)
 * puis supprime explicitement tout champ non prévu avant stockage/affichage.
 */
export function validateAndSanitizeTelemetry(raw: unknown): ValidationResult {
  const parsed = TelemetrySummarySchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'racine';
      return `${path}: ${issue.message}`;
    });
    return {
      ok: false,
      errorMessage: issues[0] ?? 'Réponse télémétrique invalide',
      issues,
    };
  }

  const d = parsed.data;
  const sanitized: TelemetrySummary = {
    schema_version: d.schema_version,
    generated_at: d.generated_at,
    project: {
      code: d.project.code,
      name: d.project.name,
      type: d.project.type,
      environment: d.project.environment,
      app_version: d.project.app_version ?? null,
    },
    capabilities: Array.from(new Set(d.capabilities)),
    health: {
      status: d.health.status,
      database_ok: d.health.database_ok,
      db_latency_ms: d.health.db_latency_ms ?? null,
      critical_errors_24h: d.health.critical_errors_24h ?? null,
      last_error_at: d.health.last_error_at ?? null,
    },
    tenants: d.tenants
      ? {
          total: d.tenants.total,
          active: d.tenants.active,
          trial: d.tenants.trial,
          suspended: d.tenants.suspended,
          free: d.tenants.free,
          created_last_30d: d.tenants.created_last_30d,
        }
      : null,
    subscriptions: d.subscriptions
      ? {
          paid_active: d.subscriptions.paid_active,
          trials_running: d.subscriptions.trials_running,
          trials_expiring_7d: d.subscriptions.trials_expiring_7d,
          pending_payments: d.subscriptions.pending_payments,
          overdue: d.subscriptions.overdue,
          mrr: d.subscriptions.mrr.map((m) => ({
            currency: m.currency,
            amount_minor: m.amount_minor,
          })),
          collected_last_30d: d.subscriptions.collected_last_30d.map((m) => ({
            currency: m.currency,
            amount_minor: m.amount_minor,
          })),
        }
      : null,
    users: d.users
      ? {
          total: d.users.total,
          active_30d: d.users.active_30d,
          mfa_enabled: d.users.mfa_enabled ?? null,
          mfa_adoption_pct: d.users.mfa_adoption_pct ?? null,
        }
      : null,
    quotas: d.quotas
      ? d.quotas.map((q) => ({
          key: q.key,
          label: q.label,
          used: q.used,
          limit: q.limit,
        }))
      : null,
    alerts: d.alerts
      ? d.alerts.map((a) => ({
          code: a.code,
          severity: a.severity,
          message: a.message,
          count: a.count ?? null,
        }))
      : [],
    custom_metrics: d.custom_metrics
      ? d.custom_metrics.map((c) => ({
          key: c.key,
          label: c.label,
          value: c.value,
          unit: c.unit,
        }))
      : null,
  };

  return { ok: true, data: sanitized };
}
