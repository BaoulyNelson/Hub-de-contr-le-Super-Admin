import { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import type { AlertThresholds, HubAlert } from '../../domain/hub.ts';
import type { AlertSeverity } from '../../domain/telemetry.ts';
import { formatDateTime, formatRelativeTime } from '../../lib/dates.ts';
import { EmptyState } from '../../components/EmptyState.tsx';

const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  critical: 'Critique',
  warning: 'Avertissement',
  info: 'Information',
};

const SEVERITY_STYLE: Record<AlertSeverity, { classes: string; Icon: typeof AlertCircle }> = {
  critical: {
    classes:
      'border-red-200 bg-red-50 text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300',
    Icon: AlertCircle,
  },
  warning: {
    classes:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/60 dark:text-amber-300',
    Icon: AlertTriangle,
  },
  info: {
    classes:
      'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/70 dark:bg-blue-950/60 dark:text-blue-300',
    Icon: Info,
  },
};

export function AlertsView({
  alerts,
  thresholds,
  timezone,
  onOpenProject,
  onOpenSettings,
}: {
  alerts: HubAlert[];
  thresholds: AlertThresholds;
  timezone: string;
  onOpenProject: (projectId: string) => void;
  onOpenSettings: () => void;
}) {
  const [severityFilter, setSeverityFilter] = useState<AlertSeverity | 'all'>('all');

  const filtered = useMemo(() => {
    return alerts.filter((a) => severityFilter === 'all' || a.severity === severityFilter);
  }, [alerts, severityFilter]);

  const counts = useMemo(() => {
    const c = { critical: 0, warning: 0, info: 0 };
    for (const a of alerts) c[a.severity] += 1;
    return c;
  }, [alerts]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
            Centre d’alertes consolidé
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {counts.critical} critique(s) · {counts.warning} avertissement(s) · {counts.info} information(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filtrer par gravité"
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900"
          >
            {(
              [
                { id: 'all', label: 'Toutes' },
                { id: 'critical', label: 'Critiques' },
                { id: 'warning', label: 'Avertissements' },
                { id: 'info', label: 'Infos' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSeverityFilter(opt.id)}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                  severityFilter === opt.id
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Configurer les seuils
          </button>
        </div>
      </div>

      {/* Rappel des règles seuils actives */}
      <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <span className="text-slate-500">Hors ligne</span>
          <div className="mt-0.5 font-mono font-semibold tabular-nums">&ge; {thresholds.offlineMinutes} min</div>
        </div>
        <div>
          <span className="text-slate-500">Latence élevée</span>
          <div className="mt-0.5 font-mono font-semibold tabular-nums">&gt; {thresholds.highLatencyMs} ms</div>
        </div>
        <div>
          <span className="text-slate-500">Paiements en attente</span>
          <div className="mt-0.5 font-mono font-semibold tabular-nums">&gt; {thresholds.pendingPaymentsMax}</div>
        </div>
        <div>
          <span className="text-slate-500">Adoption 2FA min</span>
          <div className="mt-0.5 font-mono font-semibold tabular-nums">&lt; {thresholds.minMfaAdoptionPct} %</div>
        </div>
        <div>
          <span className="text-slate-500">Essais expirant (7 j)</span>
          <div className="mt-0.5 font-mono font-semibold tabular-nums">&ge; {thresholds.trialsExpiringWarnCount}</div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Aucune alerte active"
          description="Tous les indicateurs surveillés respectent actuellement les seuils configurés."
        />
      ) : (
        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {filtered.map((alert) => {
            const { classes, Icon } = SEVERITY_STYLE[alert.severity];
            return (
              <div
                key={alert.id}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${classes}`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{SEVERITY_LABEL[alert.severity]}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenProject(alert.projectId)}
                      className="text-sm font-semibold text-slate-900 hover:text-blue-600 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                    >
                      {alert.projectName}
                    </button>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {alert.source === 'hub_rule' ? 'Règle du Hub' : 'Remontée projet'} ·{' '}
                      <span title={formatDateTime(alert.detectedAt, timezone)}>
                        {formatRelativeTime(alert.detectedAt)}
                      </span>
                    </span>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{alert.message}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenProject(alert.projectId)}
                  className="inline-flex h-9 items-center self-start rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 sm:self-center dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Voir le projet
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
