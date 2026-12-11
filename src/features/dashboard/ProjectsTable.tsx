import { ExternalLink, RefreshCw } from 'lucide-react';
import type { ProjectWithSnapshot } from '../../domain/hub.ts';
import { formatDateTime, formatRelativeTime } from '../../lib/dates.ts';
import {
  ENVIRONMENT_LABELS,
  formatLatency,
  formatMoneyList,
  formatNumber,
  PROJECT_TYPE_LABELS,
} from '../../lib/format.ts';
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

export function ProjectsTable({
  items,
  timezone,
  offline,
  syncingIds,
  onSync,
  onOpenDetail,
}: {
  items: ProjectWithSnapshot[];
  timezone: string;
  offline: boolean;
  syncingIds: Set<string>;
  onSync: (projectId: string) => void;
  onOpenDetail: (projectId: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
            <th className="px-4 py-3">Projet</th>
            <th className="px-4 py-3">Statut</th>
            <th className="px-4 py-3">Dernière synchro</th>
            <th className="px-4 py-3 text-right">Latence</th>
            <th className="px-4 py-3 text-right">Tenants actifs</th>
            <th className="px-4 py-3 text-right">Payants</th>
            <th className="px-4 py-3 text-right">MRR</th>
            <th className="px-4 py-3 text-right">Alertes</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) => {
            const { project, latestSnapshot, isStale, openAlertsCount } = item;
            const summary = latestSnapshot?.summary;
            const syncing = syncingIds.has(project.id);
            const consoleHref = getSafeHttpsHref(project.adminConsoleUrl);

            return (
              <tr
                key={project.id}
                className="h-12 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
              >
                <td className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(project.id)}
                    className="font-semibold text-slate-900 hover:text-blue-600 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                  >
                    {project.name}
                  </button>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {PROJECT_TYPE_LABELS[project.type]} · {ENVIRONMENT_LABELS[project.environment]}
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill status={project.status} />
                    {isStale && (
                      <span
                        title={formatDateTime(project.lastSyncSuccessAt, timezone)}
                        className="text-xs font-medium text-amber-700 dark:text-amber-400"
                      >
                        Obsolète
                      </span>
                    )}
                  </div>
                </td>
                <td
                  className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300"
                  title={formatDateTime(project.lastSyncSuccessAt, timezone)}
                >
                  {formatRelativeTime(project.lastSyncSuccessAt)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700 tabular-nums dark:text-slate-300">
                  {formatLatency(project.lastLatencyMs)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                  {summary ? formatNumber(summary.tenants?.active ?? null) : 'Non applicable'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-900 tabular-nums dark:text-slate-100">
                  {summary ? formatNumber(summary.subscriptions?.paid_active ?? null) : 'Non applicable'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-900 tabular-nums dark:text-slate-100">
                  {summary ? formatMoneyList(summary.subscriptions?.mrr ?? null) : 'Non applicable'}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                  <span
                    className={
                      openAlertsCount > 0
                        ? 'font-semibold text-amber-700 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {formatNumber(openAlertsCount)}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right">
                  <div className="inline-flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onSync(project.id)}
                      disabled={offline || !project.enabled || syncing}
                      aria-label={`Synchroniser ${project.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                      <span>Synchro</span>
                    </button>
                    {consoleHref && (
                      <a
                        href={consoleHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Ouvrir la console de ${project.name}`}
                        className="inline-flex h-8 items-center rounded border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenDetail(project.id)}
                      className="inline-flex h-8 items-center rounded bg-slate-900 px-2.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                    >
                      Détails
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
