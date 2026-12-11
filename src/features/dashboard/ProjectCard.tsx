import { AlertTriangle, Clock, ExternalLink, RefreshCw } from 'lucide-react';
import type { ProjectWithSnapshot } from '../../domain/hub.ts';
import { formatDateTime, formatRelativeTime } from '../../lib/dates.ts';
import {
  ENVIRONMENT_LABELS,
  formatLatency,
  formatMoneyList,
  formatNumber,
  PROJECT_TYPE_LABELS,
} from '../../lib/format.ts';
import { ErrorState } from '../../components/ErrorState.tsx';
import { Sparkline } from '../../components/Sparkline.tsx';
import { StatusPill } from '../../components/StatusPill.tsx';

function getSafeHttpsHref(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function getFriendlySyncError(status: ProjectWithSnapshot['project']['status'], rawMessage: string | null) {
  if (status === 'auth_error') {
    return { title: 'Jeton refusé', message: rawMessage || 'Vérifiez ou renouvelez le jeton.' };
  }
  if (status === 'schema_error') {
    return { title: 'Réponse invalide', message: rawMessage || 'Le format JSON ne respecte pas le contrat v1.x.' };
  }
  return { title: 'Projet injoignable', message: rawMessage || 'Impossible d’obtenir une réponse valide.' };
}

export function ProjectCard({
  item,
  timezone,
  offline,
  syncing,
  onSync,
  onOpenDetail,
}: {
  item: ProjectWithSnapshot;
  timezone: string;
  offline: boolean;
  syncing: boolean;
  onSync: (projectId: string) => void;
  onOpenDetail: (projectId: string) => void;
}) {
  const { project, latestSnapshot, isStale, openAlertsCount, activeTenantsTrend } = item;
  const summary = latestSnapshot?.summary;
  const consoleHref = getSafeHttpsHref(project.adminConsoleUrl);
  const hasSyncFailure =
    project.status === 'offline' || project.status === 'auth_error' || project.status === 'schema_error';
  const errInfo = hasSyncFailure ? getFriendlySyncError(project.status, project.lastErrorMessage) : null;

  return (
    <article className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-50">
              <button
                type="button"
                onClick={() => onOpenDetail(project.id)}
                className="text-left hover:text-blue-600 hover:underline dark:hover:text-blue-400"
              >
                {project.name}
              </button>
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>{PROJECT_TYPE_LABELS[project.type]}</span>
              <span aria-hidden="true">·</span>
              <span>{ENVIRONMENT_LABELS[project.environment]}</span>
              {project.appVersion && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">v{project.appVersion}</span>
                </>
              )}
            </div>
          </div>
          <StatusPill status={project.status} />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span
            title={`Dernière synchronisation réussie : ${formatDateTime(project.lastSyncSuccessAt, timezone)}`}
            className="inline-flex items-center gap-1.5"
          >
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Synchro : {formatRelativeTime(project.lastSyncSuccessAt)}</span>
          </span>
          <span className="font-mono tabular-nums">
            Latence : {formatLatency(project.lastLatencyMs)}
          </span>
        </div>

        {isStale && (
          <div
            title={`Dernier instantané valide : ${formatDateTime(project.lastSyncSuccessAt, timezone)}`}
            className="mt-3 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-300"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Données obsolètes ({formatDateTime(project.lastSyncSuccessAt, timezone)})
            </span>
          </div>
        )}

        {errInfo && (
          <div className="mt-3">
            <ErrorState
              compact
              title={errInfo.title}
              message={errInfo.message}
              onRetry={offline || !project.enabled || syncing ? undefined : () => onSync(project.id)}
            />
          </div>
        )}

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Tenants actifs</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {summary ? formatNumber(summary.tenants?.active ?? null) : 'Non applicable'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Payants / Essais</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {summary?.subscriptions
                ? `${formatNumber(summary.subscriptions.paid_active)} / ${formatNumber(summary.subscriptions.trials_running)}`
                : 'Non applicable'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">MRR estimé</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {summary ? formatMoneyList(summary.subscriptions?.mrr ?? null) : 'Non applicable'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Comptes actifs (30 j)</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {summary ? formatNumber(summary.users?.active_30d ?? null) : 'Non applicable'}
            </dd>
          </div>
        </dl>

        <div className="mt-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Évolution tenants actifs</span>
            <span className="font-mono tabular-nums">
              {openAlertsCount > 0 ? `${openAlertsCount} alerte(s)` : 'Aucune alerte'}
            </span>
          </div>
          <div className="mt-1.5">
            {summary?.tenants ? (
              <Sparkline
                values={activeTenantsTrend}
                label={`Tendance des tenants actifs pour ${project.name}`}
              />
            ) : (
              <div className="flex h-8 items-center text-xs text-slate-400 dark:text-slate-500">
                Non applicable
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => onSync(project.id)}
          disabled={offline || !project.enabled || syncing}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{syncing ? 'Synchro…' : 'Synchroniser'}</span>
        </button>

        <div className="flex items-center gap-2">
          {consoleHref && (
            <a
              href={consoleHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <span>Ouvrir la console</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          <button
            type="button"
            onClick={() => onOpenDetail(project.id)}
            className="inline-flex h-9 items-center rounded-md bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-700"
          >
            Détails
          </button>
        </div>
      </div>
    </article>
  );
}
