import { useState, type FormEvent } from 'react';
import { CheckCircle2, PlugZap, XCircle } from 'lucide-react';
import type {
  ConnectionTestResult,
  HubProject,
  ProjectInput,
  ProjectUpdateInput,
} from '../../domain/hub.ts';
import {
  PROJECT_ENVIRONMENTS,
  PROJECT_TYPES,
  type ProjectEnvironment,
  type ProjectType,
} from '../../domain/telemetry.ts';
import { ENVIRONMENT_LABELS, formatLatency, PROJECT_TYPE_LABELS } from '../../lib/format.ts';
import { PasswordInput } from '../../components/PasswordInput.tsx';

export function ProjectForm({
  initialProject,
  offline,
  onSubmit,
  onTestConnection,
  onCancel,
}: {
  initialProject?: HubProject | null;
  offline: boolean;
  onSubmit: (data: ProjectInput | ProjectUpdateInput) => Promise<void>;
  onTestConnection: (
    id: string | null,
    draft: { baseUrl: string; telemetryPath: string; token?: string },
  ) => Promise<ConnectionTestResult>;
  onCancel: () => void;
}) {
  const isEditing = Boolean(initialProject);

  const [name, setName] = useState(initialProject?.name ?? '');
  const [code, setCode] = useState(initialProject?.code ?? '');
  const [type, setType] = useState<ProjectType>(initialProject?.type ?? 'generic_saas');
  const [environment, setEnvironment] = useState<ProjectEnvironment>(
    initialProject?.environment ?? 'production',
  );
  const [baseUrl, setBaseUrl] = useState(initialProject?.baseUrl ?? '');
  const [telemetryPath, setTelemetryPath] = useState(
    initialProject?.telemetryPath ?? '/api/superadmin/telemetry/summary/',
  );
  const [adminConsoleUrl, setAdminConsoleUrl] = useState(initialProject?.adminConsoleUrl ?? '');
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState(
    initialProject?.syncIntervalMinutes !== null && initialProject?.syncIntervalMinutes !== undefined
      ? String(initialProject.syncIntervalMinutes)
      : '',
  );
  const [enabled, setEnabled] = useState(initialProject?.enabled ?? true);
  const [token, setToken] = useState('');

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  function validateClientUrls(): string | null {
    try {
      const u = new URL(baseUrl.trim());
      if (u.protocol !== 'https:') return 'L’URL de base doit obligatoirement utiliser HTTPS.';
    } catch {
      return 'URL de base invalide.';
    }
    if (adminConsoleUrl.trim()) {
      try {
        const c = new URL(adminConsoleUrl.trim());
        if (c.protocol !== 'https:') {
          return 'L’URL de la console d’administration doit utiliser HTTPS.';
        }
      } catch {
        return 'URL de la console d’administration invalide.';
      }
    }
    return null;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const urlError = validateClientUrls();
    if (urlError) {
      setError(urlError);
      return;
    }
    if (!isEditing && token.trim().length < 8) {
      setError('Un jeton de télémétrie (8 caractères minimum) est requis pour créer le projet.');
      return;
    }

    const parsedInterval = syncIntervalMinutes.trim() ? Number.parseInt(syncIntervalMinutes.trim(), 10) : null;
    if (parsedInterval !== null && (Number.isNaN(parsedInterval) || parsedInterval < 1)) {
      setError('L’intervalle personnalisé doit être un entier supérieur ou égal à 1 minute.');
      return;
    }

    setSaving(true);
    try {
      const payload: ProjectInput | ProjectUpdateInput = {
        name: name.trim(),
        code: code.trim().toLowerCase(),
        type,
        environment,
        baseUrl: baseUrl.trim().replace(/\/+$/, ''),
        telemetryPath: telemetryPath.trim() || '/api/superadmin/telemetry/summary/',
        adminConsoleUrl: adminConsoleUrl.trim() || null,
        enabled,
        syncIntervalMinutes: parsedInterval,
        ...(token.trim() ? { token: token.trim() } : {}),
      };
      await onSubmit(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement du projet.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setError(null);
    setTestResult(null);
    const urlError = validateClientUrls();
    if (urlError) {
      setError(urlError);
      return;
    }
    if (!isEditing && !token.trim()) {
      setError('Saisissez un jeton pour tester la connexion avant création.');
      return;
    }
    setTesting(true);
    try {
      const res = await onTestConnection(initialProject?.id ?? null, {
        baseUrl: baseUrl.trim().replace(/\/+$/, ''),
        telemetryPath: telemetryPath.trim() || '/api/superadmin/telemetry/summary/',
        ...(token.trim() ? { token: token.trim() } : {}),
      });
      setTestResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du test de connexion.');
    } finally {
      setTesting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="proj-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Nom du projet
          </label>
          <input
            id="proj-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="ClairLivre"
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="proj-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Code technique
          </label>
          <input
            id="proj-code"
            type="text"
            required
            pattern="[a-zA-Z0-9_-]+"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="clairlivre"
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="proj-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Type de plateforme
          </label>
          <select
            id="proj-type"
            value={type}
            onChange={(e) => setType(e.target.value as ProjectType)}
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {PROJECT_TYPES.map((t) => (
              <option key={t} value={t}>
                {PROJECT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="proj-env" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Environnement
          </label>
          <select
            id="proj-env"
            value={environment}
            onChange={(e) => setEnvironment(e.target.value as ProjectEnvironment)}
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {PROJECT_ENVIRONMENTS.map((env) => (
              <option key={env} value={env}>
                {ENVIRONMENT_LABELS[env]}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="proj-base-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            URL de base (HTTPS obligatoire)
          </label>
          <input
            id="proj-base-url"
            type="url"
            required
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://app.domaine.ht"
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="proj-telemetry-path" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Chemin de l’endpoint de télémétrie
          </label>
          <input
            id="proj-telemetry-path"
            type="text"
            required
            value={telemetryPath}
            onChange={(e) => setTelemetryPath(e.target.value)}
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="proj-interval" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Intervalle propre (min, optionnel)
          </label>
          <input
            id="proj-interval"
            type="number"
            min={1}
            max={1440}
            value={syncIntervalMinutes}
            onChange={(e) => setSyncIntervalMinutes(e.target.value)}
            placeholder="Défaut global"
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="proj-console-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            URL de la console d’administration (optionnel, HTTPS)
          </label>
          <input
            id="proj-console-url"
            type="url"
            value={adminConsoleUrl}
            onChange={(e) => setAdminConsoleUrl(e.target.value)}
            placeholder="https://app.domaine.ht/admin/"
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="proj-token" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Jeton de télémétrie (écriture seule)
          </label>
          <PasswordInput
            id="proj-token"
            autoComplete="new-password"
            required={!isEditing}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={
              isEditing && initialProject?.tokenConfigured
                ? `Jeton configuré (••••${initialProject.tokenLast4 ?? '****'}) — laisser vide pour conserver`
                : 'Collez le jeton généré pour ce projet'
            }
            className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Chiffré côté serveur (AES-256-GCM) et jamais renvoyé au navigateur.
          </p>
        </div>

        <div className="sm:col-span-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <span>Projet activé (inclus dans les synchronisations et KPIs globaux)</span>
          </label>
        </div>
      </div>

      {testResult && (
        <div
          role="status"
          className={`rounded-md border p-3 text-xs ${
            testResult.schemaValid
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200'
          }`}
        >
          <div className="font-semibold">{testResult.message}</div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <span className="inline-flex items-center gap-1">
              {testResult.reachable ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              )}
              Joignable
            </span>
            <span className="inline-flex items-center gap-1">
              {testResult.authenticated ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              )}
              Authentifié
            </span>
            <span className="inline-flex items-center gap-1">
              {testResult.schemaValid ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              )}
              Schéma valide
            </span>
            <span className="font-mono tabular-nums">
              {formatLatency(testResult.latencyMs)}
              {testResult.appVersion ? ` · v${testResult.appVersion}` : ''}
            </span>
          </div>
          {testResult.issues.length > 0 && (
            <ul className="mt-2 list-disc pl-4">
              {testResult.issues.slice(0, 4).map((iss, idx) => (
                <li key={idx}>{iss}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
        <button
          type="button"
          onClick={handleTest}
          disabled={offline || testing || saving}
          className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <PlugZap className="h-4 w-4" aria-hidden="true" />
          <span>{testing ? 'Test en cours…' : 'Tester la connexion'}</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="inline-flex h-10 items-center rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 items-center rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? 'Enregistrement…' : isEditing ? 'Enregistrer' : 'Connecter le projet'}
          </button>
        </div>
      </div>
    </form>
  );
}
