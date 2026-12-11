import { useState, type FormEvent } from 'react';
import { KeyRound, Pencil, Plus, Power, PlugZap, Trash2, X } from 'lucide-react';
import type {
  ConnectionTestResult,
  HubProject,
  ProjectInput,
  ProjectUpdateInput,
} from '../../domain/hub.ts';
import { formatDateTime } from '../../lib/dates.ts';
import { ENVIRONMENT_LABELS, PROJECT_TYPE_LABELS } from '../../lib/format.ts';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PasswordInput } from '../../components/PasswordInput.tsx';
import { StatusPill } from '../../components/StatusPill.tsx';
import { ProjectForm } from './ProjectForm.tsx';

export function ProjectsAdminView({
  projects,
  timezone,
  offline,
  onCreate,
  onUpdate,
  onDelete,
  onRotateToken,
  onTestConnection,
  onOpenDetail,
}: {
  projects: HubProject[];
  timezone: string;
  offline: boolean;
  onCreate: (input: ProjectInput) => Promise<void>;
  onUpdate: (id: string, input: ProjectUpdateInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRotateToken: (id: string, newToken: string) => Promise<void>;
  onTestConnection: (
    id: string | null,
    draft?: { baseUrl: string; telemetryPath: string; token?: string },
  ) => Promise<ConnectionTestResult>;
  onOpenDetail: (id: string) => void;
}) {
  const [formMode, setFormMode] = useState<'closed' | 'create' | { edit: HubProject }>('closed');
  const [deleteTarget, setDeleteTarget] = useState<HubProject | null>(null);
  const [rotateTarget, setRotateTarget] = useState<HubProject | null>(null);
  const [newToken, setNewToken] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ projectId: string; result: ConnectionTestResult } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function handleToggleEnabled(project: HubProject) {
    setActionError(null);
    setBusyId(project.id);
    try {
      await onUpdate(project.id, { enabled: !project.enabled });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erreur lors du changement d’état.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleQuickTest(project: HubProject) {
    setActionError(null);
    setBusyId(project.id);
    try {
      const result = await onTestConnection(project.id);
      setFeedback({ projectId: project.id, result });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Échec du test de connexion.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRotateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!rotateTarget) return;
    setActionError(null);
    setBusyId(rotateTarget.id);
    try {
      await onRotateToken(rotateTarget.id, newToken.trim());
      setRotateTarget(null);
      setNewToken('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Échec de la rotation du jeton.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setActionError(null);
    setBusyId(deleteTarget.id);
    try {
      await onDelete(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Échec de la suppression.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
            Projets connectés
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Gérez les endpoints de télémétrie HTTPS, les intervalles de collecte et la rotation des jetons.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setFormMode('create')}
          disabled={offline}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Ajouter un projet</span>
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
        >
          {actionError}
        </div>
      )}

      {formMode !== 'closed' && (
        <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {formMode === 'create'
                ? 'Connecter un nouveau projet'
                : `Modifier ${formMode.edit.name}`}
            </h3>
            <button
              type="button"
              onClick={() => setFormMode('closed')}
              aria-label="Fermer le formulaire"
              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <ProjectForm
            initialProject={formMode === 'create' ? null : formMode.edit}
            offline={offline}
            onCancel={() => setFormMode('closed')}
            onTestConnection={(id, draft) => onTestConnection(id, draft)}
            onSubmit={async (data) => {
              if (formMode === 'create') {
                await onCreate(data as ProjectInput);
              } else {
                await onUpdate(formMode.edit.id, data as ProjectUpdateInput);
              }
              setFormMode('closed');
            }}
          />
        </div>
      )}

      {projects.length === 0 ? (
        <EmptyState
          title="Aucun projet configuré"
          description="Ajoutez un premier projet Django ou SaaS exposant /api/superadmin/telemetry/summary/ en HTTPS."
          actions={
            <button
              type="button"
              onClick={() => setFormMode('create')}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Ajouter un projet</span>
            </button>
          }
        />
      ) : (
        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {projects.map((project) => {
            const busy = busyId === project.id;
            const testInfo = feedback?.projectId === project.id ? feedback.result : null;

            return (
              <div key={project.id} className="p-5">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(project.id)}
                        className="text-base font-semibold text-slate-900 hover:text-blue-600 hover:underline dark:text-slate-50 dark:hover:text-blue-400"
                      >
                        {project.name}
                      </button>
                      <StatusPill status={project.status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{project.code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{PROJECT_TYPE_LABELS[project.type]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ENVIRONMENT_LABELS[project.environment]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        {project.tokenConfigured
                          ? `Jeton configuré (••••${project.tokenLast4 ?? '****'})`
                          : 'Aucun jeton'}
                      </span>
                    </div>
                    <div className="truncate font-mono text-xs text-slate-600 dark:text-slate-300">
                      {project.baseUrl}
                      {project.telemetryPath}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Dernière synchro réussie : {formatDateTime(project.lastSyncSuccessAt, timezone)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleQuickTest(project)}
                      disabled={offline || busy}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tester</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRotateTarget(project);
                        setNewToken('');
                      }}
                      disabled={offline || busy}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pivoter jeton</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormMode({ edit: project })}
                      disabled={offline || busy}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Modifier</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(project)}
                      disabled={offline || busy}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Power className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{project.enabled ? 'Désactiver' : 'Activer'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(project)}
                      disabled={offline || busy}
                      aria-label={`Supprimer ${project.name}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Supprimer</span>
                    </button>
                  </div>
                </div>

                {testInfo && (
                  <div
                    role="status"
                    className={`mt-3 rounded-md border px-3 py-2 text-xs ${
                      testInfo.schemaValid
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-200'
                        : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200'
                    }`}
                  >
                    {testInfo.message} (Joignable : {testInfo.reachable ? 'oui' : 'non'} · Authentifié :{' '}
                    {testInfo.authenticated ? 'oui' : 'non'} · Schéma :{' '}
                    {testInfo.schemaValid ? 'valide' : 'invalide'} · Latence : {testInfo.latencyMs} ms)
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modale de rotation de jeton */}
      {rotateTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rotate-token-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleRotateSubmit}
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 id="rotate-token-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Rotation du jeton — {rotateTarget.name}
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
              Saisissez le nouveau jeton après avoir ajouté son hash SHA-256 côté projet (sans coupure via virgule dans TELEMETRY_TOKEN_SHA256).
            </p>
            <div className="mt-4">
              <label htmlFor="rotate-token-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nouveau jeton (écriture seule)
              </label>
              <PasswordInput
                id="rotate-token-input"
                required
                minLength={8}
                autoFocus
                value={newToken}
                onChange={(e) => setNewToken(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRotateTarget(null)}
                className="h-9 rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={busyId === rotateTarget.id || newToken.trim().length < 8}
                className="h-9 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Enregistrer le nouveau jeton
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Supprimer ${deleteTarget?.name ?? ''} ?`}
        description="Cette action supprime définitivement le projet, son jeton chiffré, son historique d’instantanés et ses journaux de synchronisation."
        confirmLabel="Supprimer définitivement"
        danger
        requiredText={deleteTarget?.name}
        loading={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
