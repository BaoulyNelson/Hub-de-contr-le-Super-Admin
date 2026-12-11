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
import { apiFetch } from '../lib/apiClient.ts';
import type { HubDataProvider } from './HubDataProvider.ts';

export class HttpProvider implements HubDataProvider {
  readonly kind = 'http' as const;

  async getAuthState(): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/me');
  }

  async login(identifier: string, password: string, totpCode?: string): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, email: identifier, password, totpCode }),
    });
  }

  async setupAdmin(identifier: string, password: string): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ identifier, email: identifier, password }),
    });
  }

  async changePassword(input: { currentPassword?: string; newPassword: string }): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async updatePin(input: { currentPassword?: string; pin: string | null }): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/pin', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async regenerateRecoveryCodes(currentPassword?: string): Promise<{ codes: string[]; remaining: number }> {
    return apiFetch<{ codes: string[]; remaining: number }>('/api/hub/auth/recovery-codes/regenerate', {
      method: 'POST',
      body: JSON.stringify({ currentPassword }),
    });
  }

  async resetPasswordWithRecoveryCode(input: {
    email: string;
    recoveryCode: string;
    newPassword: string;
  }): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async demoLogin(): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async lockSession(): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/lock', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async unlockSession(input: {
    password?: string;
    totpCode?: string;
    resumeDemo?: boolean;
  }): Promise<AuthSessionState> {
    return apiFetch<AuthSessionState>('/api/hub/auth/unlock', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async getGoogleAuthUrl(): Promise<{ url: string }> {
    return apiFetch<{ url: string }>('/api/hub/auth/google/url');
  }

  async logout(): Promise<void> {
    await apiFetch('/api/hub/auth/logout', { method: 'POST', body: JSON.stringify({}) });
  }

  async getOverview(period: PeriodOption): Promise<HubOverview> {
    return apiFetch<HubOverview>(`/api/hub/overview?period=${encodeURIComponent(period)}`);
  }

  async getProjects(): Promise<HubProject[]> {
    const res = await apiFetch<{ projects: HubProject[] }>('/api/hub/projects');
    return res.projects;
  }

  async createProject(input: ProjectInput): Promise<HubProject> {
    const res = await apiFetch<{ project: HubProject }>('/api/hub/projects', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.project;
  }

  async updateProject(id: string, input: ProjectUpdateInput): Promise<HubProject> {
    const res = await apiFetch<{ project: HubProject }>(`/api/hub/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return res.project;
  }

  async deleteProject(id: string): Promise<void> {
    await apiFetch(`/api/hub/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  }

  async rotateProjectToken(id: string, newToken: string): Promise<HubProject> {
    const res = await apiFetch<{ project: HubProject }>(
      `/api/hub/projects/${encodeURIComponent(id)}/rotate-token`,
      {
        method: 'POST',
        body: JSON.stringify({ token: newToken }),
      },
    );
    return res.project;
  }

  async testProjectConnection(
    id: string | null,
    draft?: { baseUrl: string; telemetryPath: string; token?: string },
  ): Promise<ConnectionTestResult> {
    if (id) {
      return apiFetch<ConnectionTestResult>(`/api/hub/projects/${encodeURIComponent(id)}/test`, {
        method: 'POST',
        body: JSON.stringify(draft ?? {}),
      });
    }
    return apiFetch<ConnectionTestResult>('/api/hub/projects/test-draft', {
      method: 'POST',
      body: JSON.stringify(draft ?? {}),
    });
  }

  async syncProject(id: string): Promise<HubProject> {
    const res = await apiFetch<{ project: HubProject }>(`/api/hub/projects/${encodeURIComponent(id)}/sync`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return res.project;
  }

  async syncAll(): Promise<{ synced: number; failed: number }> {
    return apiFetch<{ synced: number; failed: number }>('/api/hub/sync-all', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async getProjectSnapshots(id: string, period: PeriodOption): Promise<ProjectSnapshot[]> {
    const res = await apiFetch<{ snapshots: ProjectSnapshot[] }>(
      `/api/hub/projects/${encodeURIComponent(id)}/snapshots?period=${encodeURIComponent(period)}`,
    );
    return res.snapshots;
  }

  async getProjectSyncLogs(id: string): Promise<SyncLogEntry[]> {
    const res = await apiFetch<{ logs: SyncLogEntry[] }>(
      `/api/hub/projects/${encodeURIComponent(id)}/sync-log`,
    );
    return res.logs;
  }

  async getAlerts(): Promise<HubAlert[]> {
    const res = await apiFetch<{ alerts: HubAlert[] }>('/api/hub/alerts');
    return res.alerts;
  }

  async getAuditLogs(): Promise<AuditLogEntry[]> {
    const res = await apiFetch<{ logs: AuditLogEntry[] }>('/api/hub/audit-log');
    return res.logs;
  }

  async getSettings(): Promise<HubSettings> {
    const res = await apiFetch<{ settings: HubSettings }>('/api/hub/settings');
    return res.settings;
  }

  async updateSettings(settings: HubSettings): Promise<HubSettings> {
    const res = await apiFetch<{ settings: HubSettings }>('/api/hub/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    return res.settings;
  }

  async getProfile(): Promise<AdminProfile> {
    const res = await apiFetch<{ profile: AdminProfile }>('/api/hub/profile');
    return res.profile;
  }

  async updateProfile(profile: AdminProfile): Promise<AdminProfile> {
    const res = await apiFetch<{ profile: AdminProfile }>('/api/hub/profile', {
      method: 'PUT',
      body: JSON.stringify(profile),
    });
    return res.profile;
  }
}
