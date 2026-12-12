import type {
  AlertSeverity,
  MoneyAmount,
  ProjectEnvironment,
  ProjectType,
  TelemetrySummary,
} from './telemetry.ts';

export type ProjectStatus =
  | 'online'
  | 'degraded'
  | 'offline'
  | 'auth_error'
  | 'schema_error'
  | 'disabled'
  | 'never_synced';

export type PeriodOption = '24h' | '7d' | '30d' | '90d';

export type HubProject = {
  id: string;
  name: string;
  code: string;
  type: ProjectType;
  environment: ProjectEnvironment;
  baseUrl: string;
  telemetryPath: string;
  adminConsoleUrl: string | null;
  enabled: boolean;
  syncIntervalMinutes: number | null; // null = utilise l'intervalle global
  tokenConfigured: boolean;
  tokenLast4: string | null;
  status: ProjectStatus;
  lastSyncAttemptAt: string | null;
  lastSyncSuccessAt: string | null;
  lastLatencyMs: number | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  consecutiveFailures: number;
  appVersion: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProjectSnapshot = {
  id: string;
  projectId: string;
  collectedAt: string;
  latencyMs: number;
  summary: TelemetrySummary;
};

export type ProjectWithSnapshot = {
  project: HubProject;
  latestSnapshot: ProjectSnapshot | null;
  isStale: boolean;
  openAlertsCount: number;
  activeTenantsTrend: number[];
};

export type SyncOutcome = 'success' | 'degraded' | 'offline' | 'auth_error' | 'schema_error';

export type SyncLogEntry = {
  id: string;
  projectId: string;
  timestamp: string;
  durationMs: number;
  outcome: SyncOutcome;
  httpStatus: number | null;
  errorMessage: string | null;
};

export type AuditAction =
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.logout'
  | 'auth.setup'
  | 'auth.locked'
  | 'auth.unlocked'
  | 'auth.unlock_failed'
  | 'auth.password_changed'
  | 'auth.password_reset'
  | 'auth.pin_updated'
  | 'auth.recovery_codes_regenerated'
  | 'project.created'
  | 'project.updated'
  | 'project.deleted'
  | 'project.toggled'
  | 'project.token_rotated'
  | 'project.tested'
  | 'project.synced'
  | 'sync.all'
  | 'settings.updated'
  | 'profile.updated';

export type AuditLogEntry = {
  id: string;
  timestamp: string;
  actor: string;
  action: AuditAction;
  targetType: 'project' | 'settings' | 'auth' | 'system';
  targetId: string | null;
  targetLabel: string | null;
  summary: string;
};

export type HubAlert = {
  id: string;
  projectId: string;
  projectName: string;
  projectCode: string;
  source: 'project' | 'hub_rule';
  code: string;
  severity: AlertSeverity;
  message: string;
  count: number | null;
  detectedAt: string;
};

export type AlertThresholds = {
  offlineMinutes: number;
  highLatencyMs: number;
  pendingPaymentsMax: number;
  minMfaAdoptionPct: number;
  trialsExpiringWarnCount: number;
};

export type PlatformConfig = {
  platformName: string;
  tagline: string;
  organizationName: string;
  logoDataUrl: string | null;
  supportEmail: string;
  supportPhone: string;
  address: string;
  city: string;
  country: string;
  websiteUrl: string;
};

export type AdminProfile = {
  fullName: string;
  username?: string;
  jobTitle: string;
  department: string;
  email: string;
  phone: string;
  language: string;
  city: string;
  country: string;
  websiteOrLinkedIn: string;
  bio: string;
  avatarDataUrl: string | null;
};

export type HubSettings = {
  globalSyncIntervalMinutes: number;
  idleTimeoutMinutes?: number;
  timezone: string;
  retentionDays: number;
  preferredMode: 'demo' | 'live';
  baseIndicativeCurrency: string;
  indicativeRatesPerBase: Record<string, number>; // ex: { HTG: 132, EUR: 0.92 } signifie 1 USD = 132 HTG
  thresholds: AlertThresholds;
  platform?: PlatformConfig;
};

export type CoverageInfo = {
  reporting: number;
  eligible: number;
};

export type ConsolidatedKpis = {
  projectsOnline: number;
  projectsEnabled: number;
  projectsTotal: number;
  activeTenants: number;
  tenantsCoverage: CoverageInfo;
  trialsRunning: number;
  paidSubscriptions: number;
  pendingPayments: number;
  subscriptionsCoverage: CoverageInfo;
  cumulatedActiveUsers30d: number;
  usersCoverage: CoverageInfo;
  openAlertsCount: number;
  mrrByCurrency: MoneyAmount[];
  collected30dByCurrency: MoneyAmount[];
  indicativeMrrEstimate: MoneyAmount | null;
  indicativeCollected30dEstimate: MoneyAmount | null;
};

export type HubOverview = {
  mode: 'demo' | 'live';
  liveReady: boolean;
  generatedAt: string;
  kpis: ConsolidatedKpis;
  projects: ProjectWithSnapshot[];
  settings: HubSettings;
};

export type ConnectionTestResult = {
  reachable: boolean;
  authenticated: boolean;
  schemaValid: boolean;
  httpStatus: number | null;
  latencyMs: number;
  appVersion: string | null;
  projectCode: string | null;
  message: string;
  issues: string[];
};

export type ProjectInput = {
  name: string;
  code: string;
  type: ProjectType;
  environment: ProjectEnvironment;
  baseUrl: string;
  telemetryPath: string;
  adminConsoleUrl: string | null;
  enabled: boolean;
  syncIntervalMinutes: number | null;
  token?: string;
};

export type ProjectUpdateInput = Partial<ProjectInput>;

export type AuthSessionState = {
  authenticated: boolean;
  locked?: boolean;
  mode: 'demo' | 'live';
  liveReady: boolean;
  requiresSetup: boolean;
  totpEnabled: boolean;
  demoLoginAllowed: boolean;
  googleAuthEnabled: boolean;
  adminEmail: string | null;
  adminUsername?: string | null;
  adminDisplayName?: string | null;
  adminAvatarDataUrl?: string | null;
  platformLogoDataUrl?: string | null;
  companyName?: string | null;
  idleTimeoutMinutes?: number;
  pinEnabled?: boolean;
  expiresAt: string | null;
  passwordSource?: 'env' | 'claimed' | 'unconfigured';
  passwordUpdatedAt?: string | null;
  recoveryCodesRemaining?: number;
};
