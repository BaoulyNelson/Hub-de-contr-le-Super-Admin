import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminProfile,
  AuditLogEntry,
  HubSettings,
  PlatformConfig,
  ProjectSnapshot,
  SyncLogEntry,
} from '../../src/domain/hub.ts';
import type { HubRepository, StoredAdminRecord, StoredProjectRecord } from './HubRepository.ts';

type StoreSchema = {
  projects: StoredProjectRecord[];
  snapshots: ProjectSnapshot[];
  syncLogs: SyncLogEntry[];
  auditLogs: AuditLogEntry[];
  settings: HubSettings;
  profile: AdminProfile;
  adminCredentials: StoredAdminRecord | null;
};

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  platformName: 'Hub de contrôle Super-Admin',
  tagline: 'Console de supervision SaaS multi-projets',
  organizationName: 'HUB',
  logoDataUrl: null,
  supportEmail: 'support@plateforme.ht',
  supportPhone: '',
  address: '',
  city: 'Port-au-Prince',
  country: 'Haïti',
  websiteUrl: '',
};

export const DEFAULT_ADMIN_PROFILE: AdminProfile = {
  fullName: 'BaoulyNelson',
  username: 'BaoulyNelson',
  jobTitle: 'Super-administrateur Plateforme',
  department: 'Direction & Administration',
  email: 'elconquistadorbaoulyn@hub.local',
  phone: '',
  language: 'Français',
  city: 'Port-au-Prince',
  country: 'Haïti',
  websiteOrLinkedIn: '',
  bio: 'Supervision des plateformes SaaS multi-tenant, gouvernance et sécurité.',
  avatarDataUrl: null,
};

export const DEFAULT_HUB_SETTINGS: HubSettings = {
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
  platform: structuredClone(DEFAULT_PLATFORM_CONFIG),
};

export class JsonHubRepository implements HubRepository {
  private readonly filePath: string;
  private state: StoreSchema;

  constructor(filePath: string) {
    const resolved = path.resolve(filePath);
    const dataDir = path.dirname(resolved);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    this.filePath = resolved;
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): StoreSchema {
    if (!fs.existsSync(this.filePath)) {
      return {
        projects: [],
        snapshots: [],
        syncLogs: [],
        auditLogs: [],
        settings: structuredClone(DEFAULT_HUB_SETTINGS),
        profile: structuredClone(DEFAULT_ADMIN_PROFILE),
        adminCredentials: null,
      };
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreSchema>;
      return {
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
        snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
        syncLogs: Array.isArray(parsed.syncLogs) ? parsed.syncLogs : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        settings: parsed.settings
          ? {
              ...DEFAULT_HUB_SETTINGS,
              ...parsed.settings,
              thresholds: {
                ...DEFAULT_HUB_SETTINGS.thresholds,
                ...(parsed.settings.thresholds ?? {}),
              },
              indicativeRatesPerBase: {
                ...DEFAULT_HUB_SETTINGS.indicativeRatesPerBase,
                ...(parsed.settings.indicativeRatesPerBase ?? {}),
              },
              platform: {
                ...DEFAULT_PLATFORM_CONFIG,
                ...(parsed.settings.platform ?? {}),
              },
            }
          : structuredClone(DEFAULT_HUB_SETTINGS),
        profile: parsed.profile
          ? { ...DEFAULT_ADMIN_PROFILE, ...parsed.profile }
          : structuredClone(DEFAULT_ADMIN_PROFILE),
        adminCredentials: parsed.adminCredentials ?? null,
      };
    } catch {
      return {
        projects: [],
        snapshots: [],
        syncLogs: [],
        auditLogs: [],
        settings: structuredClone(DEFAULT_HUB_SETTINGS),
        profile: structuredClone(DEFAULT_ADMIN_PROFILE),
        adminCredentials: null,
      };
    }
  }

  private persist(): void {
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  async getProjects(): Promise<StoredProjectRecord[]> {
    return this.state.projects.map((p) => structuredClone(p));
  }

  async getProjectById(id: string): Promise<StoredProjectRecord | null> {
    const found = this.state.projects.find((p) => p.id === id);
    return found ? structuredClone(found) : null;
  }

  async saveProject(project: StoredProjectRecord): Promise<void> {
    const idx = this.state.projects.findIndex((p) => p.id === project.id);
    if (idx >= 0) {
      this.state.projects[idx] = structuredClone(project);
    } else {
      this.state.projects.push(structuredClone(project));
    }
    this.persist();
  }

  async deleteProject(id: string): Promise<boolean> {
    const before = this.state.projects.length;
    this.state.projects = this.state.projects.filter((p) => p.id !== id);
    if (this.state.projects.length === before) return false;
    this.state.snapshots = this.state.snapshots.filter((s) => s.projectId !== id);
    this.state.syncLogs = this.state.syncLogs.filter((l) => l.projectId !== id);
    this.persist();
    return true;
  }

  async getSnapshots(projectId: string, sinceIso?: string): Promise<ProjectSnapshot[]> {
    const sinceMs = sinceIso ? Date.parse(sinceIso) : 0;
    return this.state.snapshots
      .filter((s) => s.projectId === projectId && (!sinceIso || Date.parse(s.collectedAt) >= sinceMs))
      .sort((a, b) => Date.parse(a.collectedAt) - Date.parse(b.collectedAt))
      .map((s) => structuredClone(s));
  }

  async getLatestSnapshotsByProject(): Promise<Map<string, ProjectSnapshot>> {
    const latest = new Map<string, ProjectSnapshot>();
    for (const snap of this.state.snapshots) {
      const existing = latest.get(snap.projectId);
      if (!existing || Date.parse(snap.collectedAt) > Date.parse(existing.collectedAt)) {
        latest.set(snap.projectId, structuredClone(snap));
      }
    }
    return latest;
  }

  async addSnapshot(snapshot: ProjectSnapshot, retentionDays: number): Promise<void> {
    this.state.snapshots.push(structuredClone(snapshot));
    const cutoffMs = Date.now() - Math.max(1, retentionDays) * 86_400_000;
    this.state.snapshots = this.state.snapshots.filter((s) => Date.parse(s.collectedAt) >= cutoffMs);
    this.persist();
  }

  async getSyncLogs(projectId: string, limit: number = 100): Promise<SyncLogEntry[]> {
    return this.state.syncLogs
      .filter((l) => l.projectId === projectId)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, limit)
      .map((l) => structuredClone(l));
  }

  async addSyncLog(entry: SyncLogEntry): Promise<void> {
    this.state.syncLogs.unshift(structuredClone(entry));
    // Conserve les 200 derniers logs par projet
    const counts = new Map<string, number>();
    this.state.syncLogs = this.state.syncLogs.filter((l) => {
      const n = (counts.get(l.projectId) ?? 0) + 1;
      counts.set(l.projectId, n);
      return n <= 200;
    });
    this.persist();
  }

  async getAuditLogs(limit: number = 200): Promise<AuditLogEntry[]> {
    return this.state.auditLogs.slice(0, limit).map((a) => structuredClone(a));
  }

  async addAuditLog(entry: AuditLogEntry): Promise<void> {
    this.state.auditLogs.unshift(structuredClone(entry));
    if (this.state.auditLogs.length > 1000) {
      this.state.auditLogs.length = 1000;
    }
    this.persist();
  }

  async getSettings(): Promise<HubSettings> {
    return structuredClone(this.state.settings);
  }

  async saveSettings(settings: HubSettings): Promise<void> {
    this.state.settings = structuredClone(settings);
    this.persist();
  }

  async getProfile(): Promise<AdminProfile> {
    return structuredClone(this.state.profile);
  }

  async saveProfile(profile: AdminProfile): Promise<void> {
    this.state.profile = structuredClone(profile);
    this.persist();
  }

  async getAdminCredentials(): Promise<StoredAdminRecord | null> {
    return this.state.adminCredentials ? structuredClone(this.state.adminCredentials) : null;
  }

  async claimAdminCredentials(record: StoredAdminRecord): Promise<boolean> {
    if (this.state.adminCredentials) {
      return false;
    }
    this.state.adminCredentials = structuredClone(record);
    this.persist();
    return true;
  }

  async saveAdminCredentials(record: StoredAdminRecord): Promise<void> {
    this.state.adminCredentials = structuredClone(record);
    this.persist();
  }
}
