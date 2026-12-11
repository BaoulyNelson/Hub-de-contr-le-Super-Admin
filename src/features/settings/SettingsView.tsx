import { useEffect, useState, type FormEvent } from 'react';
import { Building2, Check, KeyRound, Save, SlidersHorizontal } from 'lucide-react';
import type { AuthSessionState, HubSettings } from '../../domain/hub.ts';
import { PasswordManagementPanel } from '../auth/PasswordManagementPanel.tsx';
import { PlatformConfigView } from '../platform/PlatformConfigView.tsx';

const TIMEZONES = [
  'America/Port-au-Prince',
  'America/New_York',
  'America/Toronto',
  'Europe/Paris',
  'UTC',
];

type SettingsTab = 'general' | 'platform' | 'security';

export function SettingsView({
  settings,
  authState,
  currentMode,
  liveReady,
  offline,
  onSaveSettings,
  onSwitchProviderMode,
  onChangePassword,
  onUpdatePin,
  onRegenerateRecoveryCodes,
}: {
  settings: HubSettings;
  authState: AuthSessionState;
  currentMode: 'demo' | 'live';
  liveReady: boolean;
  offline: boolean;
  onSaveSettings: (next: HubSettings) => Promise<void>;
  onSwitchProviderMode: (mode: 'demo' | 'live') => void;
  onChangePassword: (input: { currentPassword?: string; newPassword: string }) => Promise<void>;
  onUpdatePin?: (input: { currentPassword?: string; pin: string | null }) => Promise<void>;
  onRegenerateRecoveryCodes: (
    currentPassword?: string,
  ) => Promise<{ codes: string[]; remaining: number }>;
}) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [form, setForm] = useState<HubSettings>(structuredClone(settings));
  const [htgRate, setHtgRate] = useState(String(settings.indicativeRatesPerBase.HTG ?? 132));
  const [eurRate, setEurRate] = useState(String(settings.indicativeRatesPerBase.EUR ?? 0.92));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(structuredClone(settings));
    setHtgRate(String(settings.indicativeRatesPerBase.HTG ?? 132));
    setEurRate(String(settings.indicativeRatesPerBase.EUR ?? 0.92));
  }, [settings]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);

    const parsedHtg = Number.parseFloat(htgRate);
    const parsedEur = Number.parseFloat(eurRate);
    if (!Number.isFinite(parsedHtg) || parsedHtg <= 0 || !Number.isFinite(parsedEur) || parsedEur <= 0) {
      setError('Les taux de change indicatifs doivent être des nombres strictement positifs.');
      return;
    }

    setSaving(true);
    try {
      const next: HubSettings = {
        ...form,
        globalSyncIntervalMinutes: Math.max(1, form.globalSyncIntervalMinutes),
        idleTimeoutMinutes: Math.max(1, Math.min(240, form.idleTimeoutMinutes ?? 10)),
        retentionDays: Math.max(7, Math.min(365, form.retentionDays)),
        indicativeRatesPerBase: {
          HTG: parsedHtg,
          EUR: parsedEur,
        },
      };
      await onSaveSettings(next);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde des paramètres.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
          Paramètres du Hub
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Configurez la synchronisation, les seuils d’alerte, la source de données ainsi que l’identité de votre plateforme.
        </p>
      </div>

      {/* Onglets de la page Paramètres */}
      <div
        role="tablist"
        aria-label="Sections des paramètres"
        className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'general'}
          onClick={() => setActiveTab('general')}
          className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
            activeTab === 'general'
              ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
              : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Synchronisation & Seuils</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'platform'}
          onClick={() => setActiveTab('platform')}
          className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
            activeTab === 'platform'
              ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
              : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Identité & Configuration de la plateforme</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'security'}
          onClick={() => setActiveTab('security')}
          className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
            activeTab === 'security'
              ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
              : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Sécurité & Mots de passe</span>
        </button>
      </div>

      {activeTab === 'platform' ? (
        <PlatformConfigView
          settings={settings}
          offline={offline}
          onSaveSettings={onSaveSettings}
          embedded
        />
      ) : activeTab === 'security' ? (
        <PasswordManagementPanel
          authState={authState}
          mode={currentMode}
          timezone={settings.timezone}
          offline={offline}
          onChangePassword={onChangePassword}
          onUpdatePin={onUpdatePin}
          onRegenerateRecoveryCodes={onRegenerateRecoveryCodes}
        />
      ) : (
        <>
          {/* Mode Démo / Réel */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Source de données active ({currentMode === 'demo' ? 'Mode Démonstration' : 'Mode Réel'})
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {liveReady
                    ? 'Le collecteur serveur est configuré avec une clé de chiffrement AES-256-GCM.'
                    : 'En attente de HUB_ENCRYPTION_KEY et HUB_MODE=live pour collecter des endpoints réels.'}
                </p>
              </div>
              <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => onSwitchProviderMode('demo')}
                  className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    currentMode === 'demo'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Mode démo
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchProviderMode('live')}
                  className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    currentMode === 'live'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Mode réel (API Hub)
                </button>
              </div>
            </div>
          </section>

          <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Collecte et affichage
          </h3>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="set-interval" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Intervalle global (min, min. 1)
              </label>
              <input
                id="set-interval"
                type="number"
                min={1}
                max={1440}
                value={form.globalSyncIntervalMinutes}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    globalSyncIntervalMinutes: Number.parseInt(e.target.value, 10) || 1,
                  }))
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="set-idle-timeout" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Verrouillage auto (min, défaut 10)
              </label>
              <input
                id="set-idle-timeout"
                type="number"
                min={1}
                max={240}
                value={form.idleTimeoutMinutes ?? 10}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    idleTimeoutMinutes: Number.parseInt(e.target.value, 10) || 10,
                  }))
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="set-timezone" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Fuseau horaire d’affichage
              </label>
              <select
                id="set-timezone"
                value={form.timezone}
                onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="set-retention" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Rétention historique (jours)
              </label>
              <input
                id="set-retention"
                type="number"
                min={7}
                max={365}
                value={form.retentionDays}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    retentionDays: Number.parseInt(e.target.value, 10) || 90,
                  }))
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Seuils d’alerte
          </h3>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="thr-offline" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Hors ligne depuis (minutes)
              </label>
              <input
                id="thr-offline"
                type="number"
                min={1}
                value={form.thresholds.offlineMinutes}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    thresholds: {
                      ...f.thresholds,
                      offlineMinutes: Number.parseInt(e.target.value, 10) || 1,
                    },
                  }))
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="thr-latency" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Latence élevée (ms)
              </label>
              <input
                id="thr-latency"
                type="number"
                min={50}
                value={form.thresholds.highLatencyMs}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    thresholds: {
                      ...f.thresholds,
                      highLatencyMs: Number.parseInt(e.target.value, 10) || 1000,
                    },
                  }))
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="thr-payments" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Paiements en attente max
              </label>
              <input
                id="thr-payments"
                type="number"
                min={0}
                value={form.thresholds.pendingPaymentsMax}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    thresholds: {
                      ...f.thresholds,
                      pendingPaymentsMax: Number.parseInt(e.target.value, 10) || 0,
                    },
                  }))
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="thr-mfa" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Seuil minimal adoption 2FA (%)
              </label>
              <input
                id="thr-mfa"
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={form.thresholds.minMfaAdoptionPct}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    thresholds: {
                      ...f.thresholds,
                      minMfaAdoptionPct: Number.parseFloat(e.target.value) || 0,
                    },
                  }))
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="thr-trials" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Essais expirant sous 7 j (seuil)
              </label>
              <input
                id="thr-trials"
                type="number"
                min={0}
                value={form.thresholds.trialsExpiringWarnCount}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    thresholds: {
                      ...f.thresholds,
                      trialsExpiringWarnCount: Number.parseInt(e.target.value, 10) || 0,
                    },
                  }))
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Taux de change indicatifs (estimation uniquement)
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Les montants officiels sont toujours affichés séparément par devise. Ces taux servent uniquement à calculer l’estimation indicative en USD.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fx-htg" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                1 USD en HTG
              </label>
              <input
                id="fx-htg"
                type="number"
                step="0.01"
                min="0.01"
                value={htgRate}
                onChange={(e) => setHtgRate(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="fx-eur" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                1 USD en EUR
              </label>
              <input
                id="fx-eur"
                type="number"
                step="0.001"
                min="0.01"
                value={eurRate}
                onChange={(e) => setEurRate(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
        </section>

        <div className="flex items-center justify-end gap-3">
          {saved && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="h-4 w-4" aria-hidden="true" />
              Paramètres enregistrés
            </span>
          )}
          <button
            type="submit"
            disabled={offline || saving}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? 'Enregistrement…' : 'Enregistrer les paramètres'}</span>
          </button>
        </div>
          </form>
        </>
      )}
    </div>
  );
}
