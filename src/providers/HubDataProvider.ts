import type {
  AdminProfile,
  AuditLogEntry,
  AuthSessionState,
  ConnectionTestResult,
  HubAlert,
  HubOverview,
  HubProject,
  HubSettings,
  PeriodOption,
  ProjectInput,
  ProjectSnapshot,
  ProjectUpdateInput,
  SyncLogEntry,
} from '../domain/hub.ts';

export interface HubDataProvider {
  readonly kind: 'mock' | 'http';

  getAuthState(): Promise<AuthSessionState>;
  login(identifier: string, password: string, totpCode?: string): Promise<AuthSessionState>;
  setupAdmin(identifier: string, password: string): Promise<AuthSessionState>;
  changePassword(input: { currentPassword?: string; newPassword: string }): Promise<AuthSessionState>;
  updatePin(input: { currentPassword?: string; pin: string | null }): Promise<AuthSessionState>;
  regenerateRecoveryCodes(currentPassword?: string): Promise<{ codes: string[]; remaining: number }>;
  resetPasswordWithRecoveryCode(input: {
    email: string;
    recoveryCode: string;
    newPassword: string;
  }): Promise<AuthSessionState>;
  demoLogin(): Promise<AuthSessionState>;
  lockSession(): Promise<AuthSessionState>;
  unlockSession(input: {
    password?: string;
    totpCode?: string;
    resumeDemo?: boolean;
  }): Promise<AuthSessionState>;
  getGoogleAuthUrl(): Promise<{ url: string }>;
  logout(): Promise<void>;

  getOverview(period: PeriodOption): Promise<HubOverview>;
  getProjects(): Promise<HubProject[]>;
  createProject(input: ProjectInput): Promise<HubProject>;
  updateProject(id: string, input: ProjectUpdateInput): Promise<HubProject>;
  deleteProject(id: string): Promise<void>;
  rotateProjectToken(id: string, newToken: string): Promise<HubProject>;
  testProjectConnection(
    id: string | null,
    draft?: { baseUrl: string; telemetryPath: string; token?: string },
  ): Promise<ConnectionTestResult>;

  syncProject(id: string): Promise<HubProject>;
  syncAll(): Promise<{ synced: number; failed: number }>;

  getProjectSnapshots(id: string, period: PeriodOption): Promise<ProjectSnapshot[]>;
  getProjectSyncLogs(id: string): Promise<SyncLogEntry[]>;
  getAlerts(): Promise<HubAlert[]>;
  getAuditLogs(): Promise<AuditLogEntry[]>;
  getSettings(): Promise<HubSettings>;
  updateSettings(settings: HubSettings): Promise<HubSettings>;
  getProfile(): Promise<AdminProfile>;
  updateProfile(profile: AdminProfile): Promise<AdminProfile>;
}
