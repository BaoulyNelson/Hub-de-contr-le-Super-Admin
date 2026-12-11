import type {
  AdminProfile,
  AuditLogEntry,
  HubProject,
  HubSettings,
  ProjectSnapshot,
  SyncLogEntry,
} from '../../src/domain/hub.ts';
import type { EncryptedSecret } from '../crypto.ts';

export type StoredProjectRecord = HubProject & {
  encryptedToken: EncryptedSecret | null;
};

export type StoredRecoveryCode = {
  hash: string;
  usedAt: string | null;
};

export type StoredAdminRecord = {
  email: string;
  username?: string;
  passwordHash: string;
  pinHash?: string | null;
  pinUpdatedAt?: string | null;
  claimedAt: string;
  passwordUpdatedAt?: string;
  sessionVersion?: number;
  recoveryCodes?: StoredRecoveryCode[];
};

export interface HubRepository {
  getProjects(): Promise<StoredProjectRecord[]>;
  getProjectById(id: string): Promise<StoredProjectRecord | null>;
  saveProject(project: StoredProjectRecord): Promise<void>;
  deleteProject(id: string): Promise<boolean>;

  getSnapshots(projectId: string, sinceIso?: string): Promise<ProjectSnapshot[]>;
  getLatestSnapshotsByProject(): Promise<Map<string, ProjectSnapshot>>;
  addSnapshot(snapshot: ProjectSnapshot, retentionDays: number): Promise<void>;

  getSyncLogs(projectId: string, limit?: number): Promise<SyncLogEntry[]>;
  addSyncLog(entry: SyncLogEntry): Promise<void>;

  getAuditLogs(limit?: number): Promise<AuditLogEntry[]>;
  addAuditLog(entry: AuditLogEntry): Promise<void>;

  getSettings(): Promise<HubSettings>;
  saveSettings(settings: HubSettings): Promise<void>;

  getProfile(): Promise<AdminProfile>;
  saveProfile(profile: AdminProfile): Promise<void>;

  getAdminCredentials(): Promise<StoredAdminRecord | null>;
  claimAdminCredentials(record: StoredAdminRecord): Promise<boolean>;
  saveAdminCredentials(record: StoredAdminRecord): Promise<void>;
}

export function stripProjectSecret(record: StoredProjectRecord): HubProject {
  const { encryptedToken: _omitted, ...publicProject } = record;
  return publicProject;
}
