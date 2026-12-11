import crypto from 'node:crypto';
import type {
  ConnectionTestResult,
  HubProject,
  HubSettings,
  ProjectSnapshot,
  ProjectStatus,
  SyncLogEntry,
} from '../../src/domain/hub.ts';
import { decryptToken } from '../crypto.ts';
import { stripProjectSecret, type HubRepository, type StoredProjectRecord } from '../repository/HubRepository.ts';
import { fetchProjectTelemetry, type FetchLike } from './fetchTelemetry.ts';
import type { DnsResolver } from './ssrfGuard.ts';

const MAX_CONCURRENCY = 4;

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      try {
        const value = await worker(items[idx]);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

export class TelemetryCollectorService {
  private readonly repo: HubRepository;
  private readonly fetchImpl?: FetchLike;
  private readonly dnsResolver?: DnsResolver;
  private timer: NodeJS.Timeout | null = null;
  private runningCycle = false;

  constructor(repo: HubRepository, opts?: { fetchImpl?: FetchLike; dnsResolver?: DnsResolver }) {
    this.repo = repo;
    this.fetchImpl = opts?.fetchImpl;
    this.dnsResolver = opts?.dnsResolver;
  }

  async testConnection(params: {
    baseUrl: string;
    telemetryPath: string;
    token: string;
    highLatencyMs?: number;
  }): Promise<ConnectionTestResult> {
    const res = await fetchProjectTelemetry({
      baseUrl: params.baseUrl,
      telemetryPath: params.telemetryPath,
      token: params.token,
      highLatencyMs: params.highLatencyMs,
      fetchImpl: this.fetchImpl,
      dnsResolver: this.dnsResolver,
    });

    if (res.outcome === 'success' || res.outcome === 'degraded') {
      return {
        reachable: true,
        authenticated: true,
        schemaValid: true,
        httpStatus: res.httpStatus,
        latencyMs: res.latencyMs,
        appVersion: res.summary?.project.app_version ?? null,
        projectCode: res.summary?.project.code ?? null,
        message:
          res.outcome === 'degraded'
            ? 'Connexion réussie, mais le projet signale un état dégradé.'
            : 'Connexion et schéma v1.x validés avec succès.',
        issues: [],
      };
    }

    return {
      reachable: res.reachable,
      authenticated: res.authenticated,
      schemaValid: res.schemaValid,
      httpStatus: res.httpStatus,
      latencyMs: res.latencyMs,
      appVersion: null,
      projectCode: null,
      message: res.errorMessage ?? 'Échec du test de connexion.',
      issues: res.issues,
    };
  }

  async syncProject(projectId: string): Promise<HubProject | null> {
    const record = await this.repo.getProjectById(projectId);
    if (!record) return null;

    const settings = await this.repo.getSettings();
    const nowIso = new Date().toISOString();

    if (!record.enabled) {
      const updated: StoredProjectRecord = {
        ...record,
        status: 'disabled',
        updatedAt: nowIso,
      };
      await this.repo.saveProject(updated);
      return stripProjectSecret(updated);
    }

    if (!record.encryptedToken) {
      const updated: StoredProjectRecord = {
        ...record,
        status: 'auth_error',
        lastSyncAttemptAt: nowIso,
        lastErrorCode: 'TOKEN_MISSING',
        lastErrorMessage: 'Aucun jeton configuré pour ce projet.',
        consecutiveFailures: record.consecutiveFailures + 1,
        updatedAt: nowIso,
      };
      await this.repo.saveProject(updated);
      await this.repo.addSyncLog({
        id: crypto.randomUUID(),
        projectId: record.id,
        timestamp: nowIso,
        durationMs: 0,
        outcome: 'auth_error',
        httpStatus: null,
        errorMessage: 'Aucun jeton configuré pour ce projet.',
      });
      return stripProjectSecret(updated);
    }

    let plainToken: string;
    try {
      plainToken = decryptToken(record.encryptedToken);
    } catch {
      const updated: StoredProjectRecord = {
        ...record,
        status: 'auth_error',
        lastSyncAttemptAt: nowIso,
        lastErrorCode: 'TOKEN_DECRYPT_FAILED',
        lastErrorMessage: 'Impossible de déchiffrer le jeton du projet avec la clé actuelle.',
        consecutiveFailures: record.consecutiveFailures + 1,
        updatedAt: nowIso,
      };
      await this.repo.saveProject(updated);
      return stripProjectSecret(updated);
    }

    const res = await fetchProjectTelemetry({
      baseUrl: record.baseUrl,
      telemetryPath: record.telemetryPath,
      token: plainToken,
      highLatencyMs: settings.thresholds.highLatencyMs,
      fetchImpl: this.fetchImpl,
      dnsResolver: this.dnsResolver,
    });

    const syncLog: SyncLogEntry = {
      id: crypto.randomUUID(),
      projectId: record.id,
      timestamp: nowIso,
      durationMs: res.latencyMs,
      outcome: res.outcome,
      httpStatus: res.httpStatus,
      errorMessage: res.errorMessage,
    };
    await this.repo.addSyncLog(syncLog);

    let nextStatus: ProjectStatus;
    if (res.outcome === 'success') nextStatus = 'online';
    else if (res.outcome === 'degraded') nextStatus = 'degraded';
    else if (res.outcome === 'auth_error') nextStatus = 'auth_error';
    else if (res.outcome === 'schema_error') nextStatus = 'schema_error';
    else nextStatus = 'offline';

    const succeeded = res.summary !== null && (res.outcome === 'success' || res.outcome === 'degraded');

    if (succeeded && res.summary) {
      const snapshot: ProjectSnapshot = {
        id: crypto.randomUUID(),
        projectId: record.id,
        collectedAt: nowIso,
        latencyMs: res.latencyMs,
        summary: res.summary,
      };
      await this.repo.addSnapshot(snapshot, settings.retentionDays);
    }

    const updated: StoredProjectRecord = {
      ...record,
      status: nextStatus,
      lastSyncAttemptAt: nowIso,
      lastSyncSuccessAt: succeeded ? nowIso : record.lastSyncSuccessAt,
      lastLatencyMs: res.reachable ? res.latencyMs : record.lastLatencyMs,
      lastErrorCode: res.errorCode,
      lastErrorMessage: res.errorMessage,
      consecutiveFailures: succeeded ? 0 : record.consecutiveFailures + 1,
      appVersion: res.summary?.project.app_version ?? record.appVersion,
      updatedAt: nowIso,
    };

    await this.repo.saveProject(updated);
    return stripProjectSecret(updated);
  }

  async syncAllEnabled(): Promise<{ synced: number; failed: number }> {
    const projects = await this.repo.getProjects();
    const enabled = projects.filter((p) => p.enabled);

    const results = await runWithConcurrency(enabled, MAX_CONCURRENCY, (p) => this.syncProject(p.id));
    let synced = 0;
    let failed = 0;
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value && (r.value.status === 'online' || r.value.status === 'degraded')) {
        synced += 1;
      } else {
        failed += 1;
      }
    }
    return { synced, failed };
  }

  private isProjectDue(project: StoredProjectRecord, settings: HubSettings, nowMs: number): boolean {
    if (!project.enabled) return false;
    if (!project.lastSyncAttemptAt) return true;
    const baseIntervalMin = Math.max(1, project.syncIntervalMinutes ?? settings.globalSyncIntervalMinutes);
    const backoffFactor = Math.pow(2, Math.min(project.consecutiveFailures, 4));
    const effectiveIntervalMin = Math.min(60, baseIntervalMin * backoffFactor);
    const elapsedMs = nowMs - Date.parse(project.lastSyncAttemptAt);
    return elapsedMs >= effectiveIntervalMin * 60_000;
  }

  startScheduler(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
    this.timer.unref();
  }

  stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    if (this.runningCycle) return;
    this.runningCycle = true;
    try {
      const settings = await this.repo.getSettings();
      const projects = await this.repo.getProjects();
      const nowMs = Date.now();
      const due = projects.filter((p) => this.isProjectDue(p, settings, nowMs));
      if (due.length > 0) {
        await runWithConcurrency(due, MAX_CONCURRENCY, (p) => this.syncProject(p.id));
      }
    } finally {
      this.runningCycle = false;
    }
  }
}
