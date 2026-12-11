import {
  consolidateKpis,
  evaluateProjectAlerts,
  isSnapshotStale,
} from '../domain/aggregation.ts';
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
  ProjectWithSnapshot,
  SyncLogEntry,
} from '../domain/hub.ts';
import { apiFetch } from '../lib/apiClient.ts';
import { evaluatePasswordStrength } from '../lib/passwordPolicy.ts';
import { createDeterministicDemoDataset, type DemoSeedDataset } from './demoSeed.ts';
import type { HubDataProvider } from './HubDataProvider.ts';

const PERIOD_HOURS: Record<PeriodOption, number> = {
  '24h': 24,
  '7d': 24 * 7,
  '30d': 24 * 30,
  '90d': 24 * 90,
};

export class MockProvider implements HubDataProvider {
  readonly kind = 'mock' as const;
  private data: DemoSeedDataset;
  private demoPasswordUpdatedAt: string | null = null;
  private demoLastPassword: string | null = null;
  private demoLastPin: string | null = null;
  private demoRecoveryCodesRemaining = 0;

  constructor(nowMs: number = Date.now()) {
    this.data = createDeterministicDemoDataset(nowMs);
  }

  private getLatestSnapshotsMap(): Map<string, ProjectSnapshot> {
    const map = new Map<string, ProjectSnapshot>();
    for (const [projectId, snaps] of this.data.snapshotsByProject.entries()) {
      if (snaps.length > 0) {
        map.set(projectId, snaps[snaps.length - 1]);
      }
    }
    return map;
  }

  private pushAudit(
    action: AuditLogEntry['action'],
    targetType: AuditLogEntry['targetType'],
    targetId: string | null,
    targetLabel: string | null,
    summary: string,
  ): void {
    this.data.auditLogs.unshift({
      id: `audit-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      actor: 'demo-superadmin@hub.local',
      action,
      targetType,
      targetId,
      targetLabel,
      summary,
    });
  }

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
    const strength = evaluatePasswordStrength(input.newPassword, 'demo-superadmin@hub.local');
    if (!strength.valid) {
      throw new Error(strength.errorMessage ?? 'Mot de passe trop faible.');
    }
    if (this.demoLastPassword && this.demoLastPassword === input.newPassword) {
      throw new Error('Le nouveau mot de passe doit être différent du mot de passe actuel.');
    }
    if (this.demoLastPassword && input.currentPassword !== this.demoLastPassword) {
      throw new Error('Le mot de passe actuel saisi est incorrect (session démo).');
    }

    const nowIso = new Date().toISOString();
    this.demoLastPassword = input.newPassword;
    this.demoPasswordUpdatedAt = nowIso;
    this.pushAudit(
      'auth.password_changed',
      'auth',
      null,
      'demo-superadmin@hub.local',
      'Modification simulée du mot de passe (mode démonstration)',
    );

    const current = await this.getAuthState();
    return {
      ...current,
      passwordSource: 'claimed',
      passwordUpdatedAt: this.demoPasswordUpdatedAt,
      pinEnabled: Boolean(this.demoLastPin),
      recoveryCodesRemaining: this.demoRecoveryCodesRemaining,
    };
  }

  async updatePin(input: { currentPassword?: string; pin: string | null }): Promise<AuthSessionState> {
    if (this.demoLastPassword && input.currentPassword !== this.demoLastPassword) {
      throw new Error('Mot de passe actuel incorrect (session démo).');
    }
    if (input.pin !== null && !/^\d{4,8}$/.test(input.pin.trim())) {
      throw new Error('Le code PIN doit contenir entre 4 et 8 chiffres.');
    }
    this.demoLastPin = input.pin ? input.pin.trim() : null;
    this.pushAudit(
      'auth.pin_updated',
      'auth',
      null,
      'demo-superadmin@hub.local',
      this.demoLastPin
        ? 'Configuration simulée du code PIN (mode démonstration)'
        : 'Désactivation simulée du code PIN (mode démonstration)',
    );
    const current = await this.getAuthState();
    return {
      ...current,
      pinEnabled: Boolean(this.demoLastPin),
    };
  }

  async regenerateRecoveryCodes(currentPassword?: string): Promise<{ codes: string[]; remaining: number }> {
    if (this.demoLastPassword && currentPassword !== this.demoLastPassword) {
      throw new Error('Mot de passe actuel requis ou incorrect (session démo).');
    }
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    const codes: string[] = [];
    const buf = new Uint32Array(12);
    for (let i = 0; i < 8; i++) {
      globalThis.crypto.getRandomValues(buf);
      let raw = '';
      for (let j = 0; j < 12; j++) {
        raw += alphabet[buf[j] % alphabet.length];
      }
      codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
    }
    this.demoRecoveryCodesRemaining = codes.length;
    this.pushAudit(
      'auth.recovery_codes_regenerated',
      'auth',
      null,
      'demo-superadmin@hub.local',
      'Génération simulée de 8 codes de secours (mode démonstration)',
    );
    return { codes, remaining: codes.length };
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
    if ((this.demoLastPassword || this.demoLastPin) && !input.resumeDemo) {
      const okPwd = Boolean(this.demoLastPassword && input.password === this.demoLastPassword);
      const okPin = Boolean(this.demoLastPin && input.password?.trim() === this.demoLastPin);
      if (!okPwd && !okPin) {
        throw new Error('Mot de passe ou PIN invalide.');
      }
      return apiFetch<AuthSessionState>('/api/hub/auth/unlock', {
        method: 'POST',
        body: JSON.stringify({ resumeDemo: true }),
      });
    }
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
    const latestMap = this.getLatestSnapshotsMap();
    const alerts = evaluateProjectAlerts(this.data.projects, latestMap, this.data.settings);
    const hours = PERIOD_HOURS[period];
    const cutoff = Date.now() - hours * 3600_000;

    const projects: ProjectWithSnapshot[] = this.data.projects.map((project) => {
      const snaps = (this.data.snapshotsByProject.get(project.id) ?? []).filter(
        (s) => Date.parse(s.collectedAt) >= cutoff,
      );
      const latestSnapshot = latestMap.get(project.id) ?? null;
      const trend = snaps
        .map((s) => s.summary.tenants?.active)
        .filter((v): v is number => typeof v === 'number');

      return {
        project: { ...project },
        latestSnapshot,
        isStale:
          project.enabled &&
          isSnapshotStale(
            project.lastSyncSuccessAt,
            project.syncIntervalMinutes,
            this.data.settings.globalSyncIntervalMinutes,
          ),
        openAlertsCount: alerts.filter((a) => a.projectId === project.id).length,
        activeTenantsTrend: trend.slice(-24),
      };
    });

    return {
      mode: 'demo',
      liveReady: false,
      generatedAt: new Date().toISOString(),
      kpis: consolidateKpis(projects, alerts, this.data.settings),
      projects,
      settings: structuredClone(this.data.settings),
    };
  }

  async getProjects(): Promise<HubProject[]> {
    return this.data.projects.map((p) => ({ ...p }));
  }

  async createProject(input: ProjectInput): Promise<HubProject> {
    const nowIso = new Date().toISOString();
    const token = input.token ?? 'demo-token-0000';
    const created: HubProject = {
      id: `proj-${Date.now()}`,
      name: input.name,
      code: input.code.toLowerCase(),
      type: input.type,
      environment: input.environment,
      baseUrl: input.baseUrl,
      telemetryPath: input.telemetryPath,
      adminConsoleUrl: input.adminConsoleUrl,
      enabled: input.enabled,
      syncIntervalMinutes: input.syncIntervalMinutes,
      tokenConfigured: true,
      tokenLast4: token.slice(-4),
      status: input.enabled ? 'never_synced' : 'disabled',
      lastSyncAttemptAt: null,
      lastSyncSuccessAt: null,
      lastLatencyMs: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      consecutiveFailures: 0,
      appVersion: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.data.projects.push(created);
    this.data.snapshotsByProject.set(created.id, []);
    this.data.syncLogsByProject.set(created.id, []);
    this.pushAudit('project.created', 'project', created.id, created.name, `Ajout du projet ${created.name} (démo)`);
    return { ...created };
  }

  async updateProject(id: string, input: ProjectUpdateInput): Promise<HubProject> {
    const idx = this.data.projects.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Projet introuvable.');
    const prev = this.data.projects[idx];
    const nextEnabled = input.enabled !== undefined ? input.enabled : prev.enabled;
    const updated: HubProject = {
      ...prev,
      name: input.name ?? prev.name,
      code: input.code ? input.code.toLowerCase() : prev.code,
      type: input.type ?? prev.type,
      environment: input.environment ?? prev.environment,
      baseUrl: input.baseUrl ?? prev.baseUrl,
      telemetryPath: input.telemetryPath ?? prev.telemetryPath,
      adminConsoleUrl:
        input.adminConsoleUrl !== undefined ? input.adminConsoleUrl : prev.adminConsoleUrl,
      enabled: nextEnabled,
      syncIntervalMinutes:
        input.syncIntervalMinutes !== undefined ? input.syncIntervalMinutes : prev.syncIntervalMinutes,
      tokenLast4: input.token ? input.token.slice(-4) : prev.tokenLast4,
      status: !nextEnabled ? 'disabled' : prev.status === 'disabled' ? 'online' : prev.status,
      updatedAt: new Date().toISOString(),
    };
    this.data.projects[idx] = updated;
    this.pushAudit('project.updated', 'project', updated.id, updated.name, `Modification du projet ${updated.name} (démo)`);
    return { ...updated };
  }

  async deleteProject(id: string): Promise<void> {
    const existing = this.data.projects.find((p) => p.id === id);
    this.data.projects = this.data.projects.filter((p) => p.id !== id);
    this.data.snapshotsByProject.delete(id);
    this.data.syncLogsByProject.delete(id);
    if (existing) {
      this.pushAudit('project.deleted', 'project', id, existing.name, `Suppression du projet ${existing.name} (démo)`);
    }
  }

  async rotateProjectToken(id: string, newToken: string): Promise<HubProject> {
    const idx = this.data.projects.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Projet introuvable.');
    const prev = this.data.projects[idx];
    const updated: HubProject = {
      ...prev,
      tokenConfigured: true,
      tokenLast4: newToken.slice(-4),
      status: prev.status === 'auth_error' ? 'online' : prev.status,
      lastErrorCode: prev.status === 'auth_error' ? null : prev.lastErrorCode,
      lastErrorMessage: prev.status === 'auth_error' ? null : prev.lastErrorMessage,
      consecutiveFailures: prev.status === 'auth_error' ? 0 : prev.consecutiveFailures,
      updatedAt: new Date().toISOString(),
    };
    this.data.projects[idx] = updated;
    this.pushAudit(
      'project.token_rotated',
      'project',
      updated.id,
      updated.name,
      `Rotation du jeton pour ${updated.name} (****${updated.tokenLast4})`,
    );
    return { ...updated };
  }

  async testProjectConnection(
    id: string | null,
    _draft?: { baseUrl: string; telemetryPath: string; token?: string },
  ): Promise<ConnectionTestResult> {
    const project = id ? this.data.projects.find((p) => p.id === id) : null;
    if (project?.status === 'offline') {
      return {
        reachable: false,
        authenticated: false,
        schemaValid: false,
        httpStatus: null,
        latencyMs: 8001,
        appVersion: null,
        projectCode: null,
        message: 'Délai d’attente dépassé lors du test (simulation hors ligne).',
        issues: [],
      };
    }
    if (project?.status === 'auth_error') {
      return {
        reachable: true,
        authenticated: false,
        schemaValid: false,
        httpStatus: 401,
        latencyMs: 92,
        appVersion: null,
        projectCode: null,
        message: 'Jeton refusé par le projet (HTTP 401).',
        issues: [],
      };
    }
    if (project) {
      this.pushAudit('project.tested', 'project', project.id, project.name, `Test de connexion ${project.name} : valide`);
    }
    return {
      reachable: true,
      authenticated: true,
      schemaValid: true,
      httpStatus: 200,
      latencyMs: project?.lastLatencyMs ?? 96,
      appVersion: project?.appVersion ?? '2026.12.1',
      projectCode: project?.code ?? 'nouveau_projet',
      message: 'Connexion et schéma v1.x validés (simulation démo).',
      issues: [],
    };
  }

  async syncProject(id: string): Promise<HubProject> {
    const idx = this.data.projects.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Projet introuvable.');
    const prev = this.data.projects[idx];
    const nowIso = new Date().toISOString();

    if (!prev.enabled) {
      return { ...prev };
    }

    const logs = this.data.syncLogsByProject.get(id) ?? [];
    if (prev.status === 'offline' || prev.status === 'auth_error') {
      const outcome = prev.status === 'offline' ? 'offline' : 'auth_error';
      logs.unshift({
        id: `log-${Date.now()}`,
        projectId: id,
        timestamp: nowIso,
        durationMs: prev.status === 'offline' ? 8001 : 94,
        outcome,
        httpStatus: prev.status === 'auth_error' ? 401 : null,
        errorMessage: prev.lastErrorMessage,
      });
      this.data.syncLogsByProject.set(id, logs);
      const updated = { ...prev, lastSyncAttemptAt: nowIso, consecutiveFailures: prev.consecutiveFailures + 1 };
      this.data.projects[idx] = updated;
      return { ...updated };
    }

    const snaps = this.data.snapshotsByProject.get(id) ?? [];
    const lastSnap = snaps[snaps.length - 1];
    if (lastSnap) {
      snaps.push({
        ...structuredClone(lastSnap),
        id: `snap-${Date.now()}`,
        collectedAt: nowIso,
      });
      this.data.snapshotsByProject.set(id, snaps);
    }

    logs.unshift({
      id: `log-${Date.now()}`,
      projectId: id,
      timestamp: nowIso,
      durationMs: prev.lastLatencyMs ?? 90,
      outcome: prev.status === 'degraded' ? 'degraded' : 'success',
      httpStatus: 200,
      errorMessage: null,
    });
    this.data.syncLogsByProject.set(id, logs);

    const updated: HubProject = {
      ...prev,
      lastSyncAttemptAt: nowIso,
      lastSyncSuccessAt: nowIso,
      updatedAt: nowIso,
    };
    this.data.projects[idx] = updated;
    this.pushAudit('project.synced', 'project', updated.id, updated.name, `Synchronisation manuelle de ${updated.name} (démo)`);
    return { ...updated };
  }

  async syncAll(): Promise<{ synced: number; failed: number }> {
    let synced = 0;
    let failed = 0;
    for (const project of this.data.projects) {
      if (!project.enabled) continue;
      const updated = await this.syncProject(project.id);
      if (updated.status === 'online' || updated.status === 'degraded') {
        synced += 1;
      } else {
        failed += 1;
      }
    }
    this.pushAudit('sync.all', 'system', null, 'Tous les projets', `Synchronisation globale (démo) : ${synced} réussi(s), ${failed} en échec`);
    return { synced, failed };
  }

  async getProjectSnapshots(id: string, period: PeriodOption): Promise<ProjectSnapshot[]> {
    const hours = PERIOD_HOURS[period];
    const cutoff = Date.now() - hours * 3600_000;
    return (this.data.snapshotsByProject.get(id) ?? []).filter(
      (s) => Date.parse(s.collectedAt) >= cutoff,
    );
  }

  async getProjectSyncLogs(id: string): Promise<SyncLogEntry[]> {
    return [...(this.data.syncLogsByProject.get(id) ?? [])];
  }

  async getAlerts(): Promise<HubAlert[]> {
    return evaluateProjectAlerts(this.data.projects, this.getLatestSnapshotsMap(), this.data.settings);
  }

  async getAuditLogs(): Promise<AuditLogEntry[]> {
    return [...this.data.auditLogs];
  }

  async getSettings(): Promise<HubSettings> {
    return structuredClone(this.data.settings);
  }

  async updateSettings(settings: HubSettings): Promise<HubSettings> {
    this.data.settings = structuredClone(settings);
    this.pushAudit('settings.updated', 'settings', null, 'Paramètres globaux', 'Mise à jour des paramètres (démo)');
    return structuredClone(this.data.settings);
  }

  async getProfile(): Promise<AdminProfile> {
    return structuredClone(this.data.profile);
  }

  async updateProfile(profile: AdminProfile): Promise<AdminProfile> {
    this.data.profile = structuredClone(profile);
    this.pushAudit('profile.updated', 'auth', null, profile.fullName, `Mise à jour du profil (${profile.fullName})`);
    return structuredClone(this.data.profile);
  }
}
