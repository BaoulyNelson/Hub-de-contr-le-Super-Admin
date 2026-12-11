import { useMemo, useState } from 'react';
import { LayoutGrid, List, Plus, RefreshCw, Search } from 'lucide-react';
import { filterAndSortProjects, type ProjectFilters } from '../../domain/aggregation.ts';
import type { HubOverview, PeriodOption, ProjectStatus } from '../../domain/hub.ts';
import { PROJECT_ENVIRONMENTS, PROJECT_TYPES, type ProjectEnvironment, type ProjectType } from '../../domain/telemetry.ts';
import {
  ENVIRONMENT_LABELS,
  formatMinorMoney,
  formatNumber,
  PROJECT_TYPE_LABELS,
  STATUS_LABELS,
} from '../../lib/format.ts';
import { formatDateTime } from '../../lib/dates.ts';
import { EmptyState } from '../../components/EmptyState.tsx';
import { ErrorState } from '../../components/ErrorState.tsx';
import { KpiCard } from '../../components/KpiCard.tsx';
import { DashboardSkeleton } from '../../components/Skeleton.tsx';
import { ProjectCard } from './ProjectCard.tsx';
import { ProjectsTable } from './ProjectsTable.tsx';

const PERIODS: Array<{ value: PeriodOption; label: string }> = [
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 j' },
  { value: '30d', label: '30 j' },
  { value: '90d', label: '90 j' },
];

export function DashboardView({
  overview,
  loading,
  error,
  period,
  offline,
  syncingAll,
  syncingIds,
  nextAutoSyncLabel,
  onChangePeriod,
  onRetry,
  onSyncAll,
  onSyncProject,
  onOpenProject,
  onAddProject,
  onSwitchToDemo,
  onOpenAlerts,
}: {
  overview: HubOverview | null;
  loading: boolean;
  error: string | null;
  period: PeriodOption;
  offline: boolean;
  syncingAll: boolean;
  syncingIds: Set<string>;
  nextAutoSyncLabel: string;
  onChangePeriod: (p: PeriodOption) => void;
  onRetry: () => void;
  onSyncAll: () => void;
  onSyncProject: (projectId: string) => void;
  onOpenProject: (projectId: string) => void;
  onAddProject: () => void;
  onSwitchToDemo?: () => void;
  onOpenAlerts: () => void;
}) {
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [filters, setFilters] = useState<ProjectFilters>({
    search: '',
    type: 'all',
    status: 'all',
    environment: 'all',
    alertsOnly: false,
    sortBy: 'status',
  });

  const filteredProjects = useMemo(() => {
    if (!overview) return [];
    return filterAndSortProjects(overview.projects, filters);
  }, [overview, filters]);

  if (loading && !overview) {
    return <DashboardSkeleton />;
  }

  if (error && !overview) {
    return <ErrorState title="Chargement du tableau de bord impossible" message={error} onRetry={onRetry} />;
  }

  if (!overview || overview.projects.length === 0) {
    return (
      <EmptyState
        title="Aucun projet connecté"
        description="Connectez votre premier projet SaaS exposant l’endpoint de télémétrie v1.0, ou explorez la console avec le jeu de démonstration."
        actions={
          <>
            <button
              type="button"
              onClick={onAddProject}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Ajouter un projet</span>
            </button>
            {onSwitchToDemo && (
              <button
                type="button"
                onClick={onSwitchToDemo}
                className="inline-flex h-10 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Essayer le mode démo
              </button>
            )}
          </>
        }
      />
    );
  }

  const { kpis, settings } = overview;

  return (
    <div className="space-y-6">
      {/* Bandeau d'état synchro + action principale */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50" style={{ textWrap: 'balance' }}>
            Activité consolidée multi-projets
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Mis à jour le {formatDateTime(overview.generatedAt, settings.timezone)} · {nextAutoSyncLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Période d’analyse"
            className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900"
          >
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => onChangePeriod(p.value)}
                className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  period === p.value
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onSyncAll}
            disabled={offline || syncingAll}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-blue-600 px-3.5 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{syncingAll ? 'Synchronisation…' : 'Tout synchroniser'}</span>
          </button>
        </div>
      </div>

      {error && <ErrorState title="Actualisation partielle" message={error} onRetry={onRetry} />}

      {/* Bandeau de KPIs consolidés (ligne 1) */}
      <section aria-label="Indicateurs clés consolidés">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <KpiCard
            label="Organisations actives"
            value={formatNumber(kpis.activeTenants)}
            helper={`${kpis.tenantsCoverage.reporting} projet(s) sur ${kpis.tenantsCoverage.eligible} activés`}
          />
          <KpiCard
            label="Essais en cours"
            value={formatNumber(kpis.trialsRunning)}
            helper={`${kpis.subscriptionsCoverage.reporting} projet(s) sur ${kpis.subscriptionsCoverage.eligible} avec abonnements`}
          />
          <KpiCard
            label="Abonnements payants"
            value={formatNumber(kpis.paidSubscriptions)}
            helper={`${kpis.subscriptionsCoverage.reporting} projet(s) sur ${kpis.subscriptionsCoverage.eligible}`}
          />
          <KpiCard
            label="Comptes actifs (30 j)"
            value={formatNumber(kpis.cumulatedActiveUsers30d)}
            helper={`Cumulés non dédupliqués (${kpis.usersCoverage.reporting}/${kpis.usersCoverage.eligible})`}
          />
          <KpiCard
            label="Alertes & paiements en attente"
            value={`${formatNumber(kpis.openAlertsCount)} / ${formatNumber(kpis.pendingPayments)}`}
            emphasis={kpis.openAlertsCount > 0 ? 'warning' : 'default'}
            footer={
              <button
                type="button"
                onClick={onOpenAlerts}
                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                Ouvrir le centre d’alertes
              </button>
            }
          />
          <KpiCard
            label="Projets en ligne"
            value={`${formatNumber(kpis.projectsOnline)} / ${formatNumber(kpis.projectsEnabled)}`}
            emphasis={kpis.projectsOnline < kpis.projectsEnabled ? 'warning' : 'default'}
            helper={`${formatNumber(kpis.projectsTotal)} projet(s) enregistrés`}
          />
        </div>

        {/* Ligne 2 : MRR par devise (sans jamais additionner de devises différentes) */}
        <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
                MRR estimé par devise ({kpis.subscriptionsCoverage.reporting} projet(s) sur {kpis.subscriptionsCoverage.eligible})
              </div>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-6 gap-y-2">
                {kpis.mrrByCurrency.length === 0 ? (
                  <span className="text-sm text-slate-500 dark:text-slate-400">Aucun montant</span>
                ) : (
                  kpis.mrrByCurrency.map((item) => (
                    <div key={item.currency} className="flex items-baseline gap-2">
                      <span className="font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-slate-50">
                        {formatMinorMoney(item.amount_minor, item.currency)}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">{item.currency}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {kpis.indicativeMrrEstimate && (
              <div className="border-t border-slate-100 pt-3 md:border-t-0 md:border-l md:pt-0 md:pl-6 dark:border-slate-800">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Estimation indicative consolidée ({kpis.indicativeMrrEstimate.currency})
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                  ≈ {formatMinorMoney(kpis.indicativeMrrEstimate.amount_minor, kpis.indicativeMrrEstimate.currency)}
                </div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500">
                  Estimation selon les taux saisis dans les paramètres
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Barre de filtres */}
      <section
        aria-label="Filtres des projets"
        className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <label htmlFor="filter-search" className="sr-only">
              Rechercher un projet par nom ou code
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="filter-search"
              type="search"
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
              placeholder="Rechercher un projet…"
              className="h-10 w-full rounded-md border border-slate-300 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="filter-type" className="sr-only">
              Type de projet
            </label>
            <select
              id="filter-type"
              value={filters.type}
              onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value as ProjectType | 'all' }))}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">Tous les types</option>
              {PROJECT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {PROJECT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-status" className="sr-only">
              Statut
            </label>
            <select
              id="filter-status"
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as ProjectStatus | 'all' }))}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">Tous les statuts</option>
              {(Object.keys(STATUS_LABELS) as ProjectStatus[]).map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-env" className="sr-only">
              Environnement
            </label>
            <select
              id="filter-env"
              value={filters.environment}
              onChange={(e) =>
                setFilters((f) => ({ ...f, environment: e.target.value as ProjectEnvironment | 'all' }))
              }
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="all">Tous environnements</option>
              {PROJECT_ENVIRONMENTS.map((env) => (
                <option key={env} value={env}>
                  {ENVIRONMENT_LABELS[env]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-sort" className="sr-only">
              Trier par
            </label>
            <select
              id="filter-sort"
              value={filters.sortBy}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  sortBy: e.target.value as ProjectFilters['sortBy'],
                }))
              }
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="status">Trier : Statut critique</option>
              <option value="alerts">Trier : Alertes ouvertes</option>
              <option value="lastSync">Trier : Dernière synchro</option>
              <option value="name">Trier : Nom (A–Z)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={filters.alertsOnly}
              onChange={(e) => setFilters((f) => ({ ...f, alertsOnly: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <span>Seulement les projets avec alertes</span>
          </label>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {filteredProjects.length} projet(s) affiché(s)
            </span>
            <div
              role="group"
              aria-label="Mode d’affichage"
              className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950"
            >
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-pressed={viewMode === 'cards'}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cartes</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-pressed={viewMode === 'table'}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tableau</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Liste / Grille des projets */}
      {filteredProjects.length === 0 ? (
        <EmptyState
          title="Aucun projet ne correspond aux filtres"
          description="Modifiez vos critères de recherche ou réinitialisez les filtres pour afficher tous les projets."
          actions={
            <button
              type="button"
              onClick={() =>
                setFilters({
                  search: '',
                  type: 'all',
                  status: 'all',
                  environment: 'all',
                  alertsOnly: false,
                  sortBy: 'status',
                })
              }
              className="inline-flex h-9 items-center rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Réinitialiser les filtres
            </button>
          }
        />
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {filteredProjects.map((item) => (
            <ProjectCard
              key={item.project.id}
              item={item}
              timezone={settings.timezone}
              offline={offline}
              syncing={syncingIds.has(item.project.id)}
              onSync={onSyncProject}
              onOpenDetail={onOpenProject}
            />
          ))}
        </div>
      ) : (
        <ProjectsTable
          items={filteredProjects}
          timezone={settings.timezone}
          offline={offline}
          syncingIds={syncingIds}
          onSync={onSyncProject}
          onOpenDetail={onOpenProject}
        />
      )}
    </div>
  );
}
