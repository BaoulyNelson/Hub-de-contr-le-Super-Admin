import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink, RefreshCw } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ConnectionTestResult,
  HubProject,
  PeriodOption,
  ProjectSnapshot,
  ProjectUpdateInput,
  SyncLogEntry,
} from '../../domain/hub.ts';
import { formatDateTime, formatRelativeTime, formatShortDate } from '../../lib/dates.ts';
import {
  ENVIRONMENT_LABELS,
  formatLatency,
  formatMinorMoney,
  formatMoneyList,
  formatNumber,
  formatPercent,
  PROJECT_TYPE_LABELS,
} from '../../lib/format.ts';
import { ErrorState } from '../../components/ErrorState.tsx';
import { StatusPill } from '../../components/StatusPill.tsx';
import { ProjectForm } from '../projects-admin/ProjectForm.tsx';

type DetailTab = 'overview' | 'history' | 'health' | 'sync-log' | 'config';

const TABS: Array<{ id: DetailTab; label: string }> = [
  { id: 'overview', label: 'Vue d’ensemble' },
  { id: 'history', label: 'Historique' },
  { id: 'health', label: 'Santé' },
  { id: 'sync-log', label: 'Journal de synchronisation' },
  { id: 'config', label: 'Configuration' },
];

const CHART_COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed'];

function getSafeHttpsHref(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function ProjectDetailView({
  project,
  latestSnapshot,
  isStale,
  timezone,
  offline,
  syncing,
  loadSnapshots,
  loadSyncLogs,
  onBack,
  onSync,
  onUpdateProject,
  onTestConnection,
}: {
  project: HubProject;
  latestSnapshot: ProjectSnapshot | null;
  isStale: boolean;
  timezone: string;
  offline: boolean;
  syncing: boolean;
  loadSnapshots: (projectId: string, period: PeriodOption) => Promise<ProjectSnapshot[]>;
  loadSyncLogs: (projectId: string) => Promise<SyncLogEntry[]>;
  onBack: () => void;
  onSync: (projectId: string) => void;
  onUpdateProject: (id: string, input: ProjectUpdateInput) => Promise<void>;
  onTestConnection: (
    id: string | null,
    draft?: { baseUrl: string; telemetryPath: string; token?: string },
  ) => Promise<ConnectionTestResult>;
}) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const [period, setPeriod] = useState<PeriodOption>('30d');
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [loadingSub, setLoadingSub] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingSub(true);
    setSubError(null);
    Promise.all([loadSnapshots(project.id, period), loadSyncLogs(project.id)])
      .then(([snaps, logs]) => {
        if (!cancelled) {
          setSnapshots(snaps);
          setSyncLogs(logs);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSubError(err instanceof Error ? err.message : 'Erreur de chargement de l’historique.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSub(false);
      });
    return () => {
      cancelled = true;
    };
  }, [project.id, period, loadSnapshots, loadSyncLogs]);

  const currencies = useMemo(() => {
    const set = new Set<string>();
    for (const s of snapshots) {
      for (const m of s.summary.subscriptions?.mrr ?? []) {
        set.add(m.currency);
      }
    }
    return Array.from(set).sort();
  }, [snapshots]);

  const chartData = useMemo(() => {
    return snapshots.map((s) => {
      const row: Record<string, string | number | null> = {
        dateLabel: formatShortDate(s.collectedAt, timezone),
        tenantsActive: s.summary.tenants?.active ?? null,
        tenantsTrial: s.summary.tenants?.trial ?? null,
        paidActive: s.summary.subscriptions?.paid_active ?? null,
        usersActive30d: s.summary.users?.active_30d ?? null,
        latencyMs: s.latencyMs,
      };
      for (const cur of currencies) {
        const found = s.summary.subscriptions?.mrr.find((m) => m.currency === cur);
        row[`mrr_${cur}`] = found ? Number((found.amount_minor / 100).toFixed(2)) : null;
      }
      return row;
    });
  }, [snapshots, currencies, timezone]);

  const summary = latestSnapshot?.summary;
  const consoleHref = getSafeHttpsHref(project.adminConsoleUrl);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retour au tableau de bord</span>
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50">{project.name}</h2>
            <StatusPill status={project.status} />
            {isStale && (
              <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Données obsolètes ({formatDateTime(project.lastSyncSuccessAt, timezone)})
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono">{project.code}</span>
            <span aria-hidden="true">·</span>
            <span>{PROJECT_TYPE_LABELS[project.type]}</span>
            <span aria-hidden="true">·</span>
            <span>{ENVIRONMENT_LABELS[project.environment]}</span>
            {project.appVersion && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">v{project.appVersion}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Synchro : {formatRelativeTime(project.lastSyncSuccessAt)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSync(project.id)}
            disabled={offline || !project.enabled || syncing}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{syncing ? 'Synchronisation…' : 'Synchroniser'}</span>
          </button>
          {consoleHref && (
            <a
              href={consoleHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <span>Ouvrir la console</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      {/* Onglets */}
      <div
        role="tablist"
        aria-label="Sections du projet"
        className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`border-b-2 px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Onglet 1 : Vue d'ensemble */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {!summary ? (
            <ErrorState
              title="Aucun instantané valide disponible"
              message={project.lastErrorMessage || 'Ce projet n’a pas encore été synchronisé avec succès.'}
              onRetry={offline || !project.enabled || syncing ? undefined : () => onSync(project.id)}
            />
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Tenants */}
              <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tenants (organisations)</h3>
                {summary.tenants === null ? (
                  <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Non applicable pour ce projet.</p>
                ) : (
                  <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-slate-500">Total</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.tenants.total)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Actifs</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.tenants.active)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">En essai</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.tenants.trial)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Suspendus</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.tenants.suspended)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Gratuits</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.tenants.free)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Créés (30 j)</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.tenants.created_last_30d)}</dd>
                    </div>
                  </dl>
                )}
              </section>

              {/* Abonnements & revenus */}
              <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Abonnements et revenus</h3>
                {summary.subscriptions === null ? (
                  <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Non applicable pour ce projet.</p>
                ) : (
                  <div className="mt-4 space-y-4">
                    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                      <div>
                        <dt className="text-xs text-slate-500">Payants actifs</dt>
                        <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.subscriptions.paid_active)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">Essais en cours</dt>
                        <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.subscriptions.trials_running)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">Expirent sous 7 j</dt>
                        <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.subscriptions.trials_expiring_7d)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">En attente validation</dt>
                        <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.subscriptions.pending_payments)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">Impayés</dt>
                        <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.subscriptions.overdue)}</dd>
                      </div>
                    </dl>
                    <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800">
                      <div>
                        <div className="text-xs text-slate-500">MRR estimé (par devise)</div>
                        <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                          {formatMoneyList(summary.subscriptions.mrr)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Encaissé sur 30 j</div>
                        <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                          {formatMoneyList(summary.subscriptions.collected_last_30d)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Utilisateurs */}
              <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Utilisateurs et 2FA</h3>
                {summary.users === null ? (
                  <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Non applicable pour ce projet.</p>
                ) : (
                  <dl className="mt-4 grid grid-cols-2 gap-4">
                    <div>
                      <dt className="text-xs text-slate-500">Comptes totaux</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.users.total)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Comptes actifs (30 j)</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.users.active_30d)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">2FA activé</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatNumber(summary.users.mfa_enabled)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Adoption 2FA</dt>
                      <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{formatPercent(summary.users.mfa_adoption_pct)}</dd>
                    </div>
                  </dl>
                )}
              </section>

              {/* Quotas & Métriques personnalisées */}
              <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Quotas et indicateurs métier</h3>
                <div className="mt-4 space-y-4">
                  <div>
                    <div className="text-xs font-medium text-slate-500">Quotas</div>
                    {!summary.quotas || summary.quotas.length === 0 ? (
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Non applicable</p>
                    ) : (
                      <div className="mt-2 space-y-2.5">
                        {summary.quotas.map((q) => {
                          const pct = q.limit && q.limit > 0 ? Math.min(100, (q.used / q.limit) * 100) : null;
                          return (
                            <div key={q.key}>
                              <div className="flex justify-between text-xs">
                                <span className="text-slate-700 dark:text-slate-300">{q.label}</span>
                                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                  {formatNumber(q.used)} / {q.limit === null ? 'Illimité' : formatNumber(q.limit)}
                                </span>
                              </div>
                              {pct !== null && (
                                <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                                  <div className="h-full bg-blue-600" style={{ width: `${pct}%` }} />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-xs font-medium text-slate-500">Métriques personnalisées</div>
                    {!summary.custom_metrics || summary.custom_metrics.length === 0 ? (
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Non applicable</p>
                    ) : (
                      <dl className="mt-2 grid grid-cols-2 gap-3">
                        {summary.custom_metrics.map((m) => (
                          <div key={m.key}>
                            <dt className="text-xs text-slate-500">{m.label}</dt>
                            <dd className="font-mono text-sm font-semibold tabular-nums">
                              {formatNumber(m.value)} {m.unit === 'percent' ? '%' : ''}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* Onglet 2 : Historique */}
      {tab === 'history' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Évolution historique sur la période
            </h3>
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
              {(['24h', '7d', '30d', '90d'] as PeriodOption[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    period === p
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {subError && <ErrorState title="Historique indisponible" message={subError} />}

          {loadingSub ? (
            <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          ) : chartData.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              Aucun instantané enregistré sur cette période.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Tenants actifs et essais
                </h4>
                {summary?.tenants === null ? (
                  <p className="mt-6 text-sm text-slate-500">Non applicable pour ce projet.</p>
                ) : (
                  <div className="mt-4 h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                        <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Line type="monotone" dataKey="tenantsActive" name="Tenants actifs" stroke="#2563eb" dot={false} strokeWidth={2} />
                        <Line type="monotone" dataKey="tenantsTrial" name="En essai" stroke="#d97706" dot={false} strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  MRR estimé par devise (en unités principales)
                </h4>
                {summary?.subscriptions === null || currencies.length === 0 ? (
                  <p className="mt-6 text-sm text-slate-500">Non applicable pour ce projet.</p>
                ) : (
                  <div className="mt-4 h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                        <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        {currencies.map((cur, idx) => (
                          <Line
                            key={cur}
                            type="monotone"
                            dataKey={`mrr_${cur}`}
                            name={`MRR (${cur})`}
                            stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                            dot={false}
                            strokeWidth={2}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Comptes actifs (30 j)
                </h4>
                {summary?.users === null ? (
                  <p className="mt-6 text-sm text-slate-500">Non applicable pour ce projet.</p>
                ) : (
                  <div className="mt-4 h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                        <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="usersActive30d" name="Comptes actifs (30 j)" stroke="#16a34a" dot={false} strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Latence du collecteur (ms)
                </h4>
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                      <XAxis dataKey="dateLabel" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="latencyMs" name="Latence (ms)" stroke="#7c3aed" dot={false} strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Onglet 3 : Santé */}
      {tab === 'health' && (
        <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Santé de l’instance</h3>
          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">Statut déclaré par l’instance</dt>
              <dd className="mt-1 font-mono text-sm font-semibold">{summary?.health.status ?? 'Inconnu'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Base de données</dt>
              <dd className="mt-1 text-sm font-semibold">
                {summary ? (summary.health.database_ok ? 'Opérationnelle' : 'En défaut') : 'Inconnu'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Latence SQL déclarée</dt>
              <dd className="mt-1 font-mono text-sm font-semibold tabular-nums">
                {formatLatency(summary?.health.db_latency_ms)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Latence HTTP collecteur</dt>
              <dd className="mt-1 font-mono text-sm font-semibold tabular-nums">
                {formatLatency(project.lastLatencyMs)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Erreurs critiques (24 h)</dt>
              <dd className="mt-1 font-mono text-sm font-semibold tabular-nums">
                {formatNumber(summary?.health.critical_errors_24h ?? null)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Dernière erreur critique</dt>
              <dd className="mt-1 font-mono text-xs">
                {summary?.health.last_error_at ? formatDateTime(summary.health.last_error_at, timezone) : 'Aucune'}
              </dd>
            </div>
          </dl>

          <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-500">Capacités déclarées par le contrat</div>
            <div className="mt-2 font-mono text-xs text-slate-700 dark:text-slate-300">
              {summary ? summary.capabilities.join(' · ') : 'Non synchronisé'}
            </div>
          </div>

          {summary && summary.subscriptions && (
            <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="text-xs font-medium text-slate-500">Derniers encaissements (30 j)</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                {summary.subscriptions.collected_last_30d.length === 0
                  ? 'Aucun montant'
                  : summary.subscriptions.collected_last_30d
                      .map((m) => formatMinorMoney(m.amount_minor, m.currency))
                      .join(' · ')}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Onglet 4 : Journal de synchronisation */}
      {tab === 'sync-log' && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                <th className="px-4 py-3">Date / Heure</th>
                <th className="px-4 py-3">Résultat</th>
                <th className="px-4 py-3 text-right">Code HTTP</th>
                <th className="px-4 py-3 text-right">Durée</th>
                <th className="px-4 py-3">Détail technique</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {syncLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    Aucune tentative de synchronisation enregistrée.
                  </td>
                </tr>
              ) : (
                syncLogs.map((log) => (
                  <tr key={log.id} className="h-10">
                    <td className="px-4 py-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatDateTime(log.timestamp, timezone)}
                    </td>
                    <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                      {log.outcome}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {log.httpStatus ?? '—'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatLatency(log.durationMs)}
                    </td>
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-300">
                      {log.errorMessage || 'OK'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Onglet 5 : Configuration */}
      {tab === 'config' && (
        <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Configuration du projet
          </h3>
          <ProjectForm
            initialProject={project}
            offline={offline}
            onTestConnection={onTestConnection}
            onSubmit={async (data) => {
              await onUpdateProject(project.id, data as ProjectUpdateInput);
            }}
            onCancel={() => setTab('overview')}
          />
        </div>
      )}
    </div>
  );
}
