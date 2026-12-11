import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import type { AuthSessionState } from '../../domain/hub.ts';
import { formatDateTime } from '../../lib/dates.ts';
import { evaluatePasswordStrength, generateStrongPassword } from '../../lib/passwordPolicy.ts';
import { PasswordInput } from '../../components/PasswordInput.tsx';
import { PasswordStrengthMeter } from '../../components/PasswordStrengthMeter.tsx';

export function PasswordManagementPanel({
  authState,
  mode,
  timezone,
  offline,
  onChangePassword,
  onUpdatePin,
  onRegenerateRecoveryCodes,
}: {
  authState: AuthSessionState;
  mode: 'demo' | 'live';
  timezone: string;
  offline: boolean;
  onChangePassword: (input: { currentPassword?: string; newPassword: string }) => Promise<void>;
  onUpdatePin?: (input: { currentPassword?: string; pin: string | null }) => Promise<void>;
  onRegenerateRecoveryCodes: (
    currentPassword?: string,
  ) => Promise<{ codes: string[]; remaining: number }>;
}) {
  const passwordSource = authState.passwordSource ?? (authState.requiresSetup ? 'unconfigured' : 'claimed');
  const isEnvManaged = mode === 'live' && passwordSource === 'env';
  const requiresCurrentPassword =
    mode === 'live' ? passwordSource === 'claimed' : Boolean(authState.passwordUpdatedAt);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);
  const [copiedGenerated, setCopiedGenerated] = useState(false);

  const [recoveryPwd, setRecoveryPwd] = useState('');
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [generatedCodes, setGeneratedCodes] = useState<string[] | null>(null);
  const [copiedAllCodes, setCopiedAllCodes] = useState(false);

  const [envPreviewPassword, setEnvPreviewPassword] = useState('');

  const [pinValue, setPinValue] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinCurrentPwd, setPinCurrentPwd] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSuccess, setPinSuccess] = useState<string | null>(null);

  async function handleCopyText(text: string, onSuccess: () => void) {
    try {
      await navigator.clipboard.writeText(text);
      onSuccess();
    } catch {
      // Presse-papiers indisponible dans certains navigateurs
    }
  }

  function handleGenerateNewPassword() {
    const generated = generateStrongPassword(16);
    setNewPassword(generated);
    setConfirmPassword(generated);
    setPwdError(null);
    setPwdSuccess(null);
  }

  async function handleSubmitPassword(e: FormEvent) {
    e.preventDefault();
    setPwdError(null);
    setPwdSuccess(null);

    if (newPassword !== confirmPassword) {
      setPwdError('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }

    const check = evaluatePasswordStrength(newPassword, authState.adminEmail);
    if (!check.valid) {
      setPwdError(check.errorMessage ?? 'Le mot de passe ne respecte pas les critères de sécurité.');
      return;
    }

    setSavingPwd(true);
    try {
      await onChangePassword({
        currentPassword: requiresCurrentPassword ? currentPassword : undefined,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwdSuccess(
        passwordSource === 'unconfigured'
          ? 'Mot de passe local enregistré avec succès.'
          : 'Mot de passe mis à jour. Toutes vos autres sessions ont été révoquées.',
      );
    } catch (err) {
      setPwdError(
        err instanceof Error ? err.message : 'Impossible de mettre à jour le mot de passe.',
      );
    } finally {
      setSavingPwd(false);
    }
  }

  async function handleSubmitPin(e: FormEvent) {
    e.preventDefault();
    if (!onUpdatePin) return;
    setPinError(null);
    setPinSuccess(null);

    if (!/^\d{4,8}$/.test(pinValue.trim())) {
      setPinError('Le code PIN doit contenir entre 4 et 8 chiffres.');
      return;
    }
    if (pinValue.trim() !== pinConfirm.trim()) {
      setPinError('Les deux codes PIN ne correspondent pas.');
      return;
    }

    setSavingPin(true);
    try {
      await onUpdatePin({
        currentPassword: requiresCurrentPassword ? pinCurrentPwd : undefined,
        pin: pinValue.trim(),
      });
      setPinValue('');
      setPinConfirm('');
      setPinCurrentPwd('');
      setPinSuccess('Code PIN enregistré. Vous pouvez désormais vous connecter ou déverrouiller par PIN.');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Impossible d’enregistrer le code PIN.');
    } finally {
      setSavingPin(false);
    }
  }

  async function handleDisablePin() {
    if (!onUpdatePin) return;
    setPinError(null);
    setPinSuccess(null);
    setSavingPin(true);
    try {
      await onUpdatePin({
        currentPassword: requiresCurrentPassword ? pinCurrentPwd : undefined,
        pin: null,
      });
      setPinCurrentPwd('');
      setPinSuccess('Code PIN rapide désactivé.');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Impossible de désactiver le code PIN.');
    } finally {
      setSavingPin(false);
    }
  }

  async function handleRegenerateCodes(e: FormEvent) {
    e.preventDefault();
    setRecoveryError(null);
    setGeneratingCodes(true);
    try {
      const res = await onRegenerateRecoveryCodes(
        requiresCurrentPassword ? recoveryPwd : undefined,
      );
      setGeneratedCodes(res.codes);
      setRecoveryPwd('');
      setCopiedAllCodes(false);
    } catch (err) {
      setRecoveryError(
        err instanceof Error ? err.message : 'Impossible de générer les codes de secours.',
      );
    } finally {
      setGeneratingCodes(false);
    }
  }

  function handleDownloadCodes() {
    if (!generatedCodes) return;
    const content = [
      'Hub de contrôle Super-Admin — Codes de secours à usage unique',
      `Compte : ${authState.adminEmail ?? 'Super-Admin'}`,
      `Généré le : ${formatDateTime(new Date().toISOString(), timezone)}`,
      '',
      'Conservez cette liste hors ligne en lieu sûr. Chaque code ne fonctionne qu’une seule fois :',
      ...generatedCodes.map((code, i) => `${i + 1}. ${code}`),
      '',
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'hub-superadmin-codes-secours.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const remainingCodes = authState.recoveryCodesRemaining ?? 0;

  return (
    <div className="space-y-6">
      {/* Synthèse sécurité du compte */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-blue-600 dark:border-slate-800 dark:bg-slate-800 dark:text-blue-400">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sécurité & Cycle de vie du mot de passe
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Compte actif : <span className="font-mono">{authState.adminEmail}</span>
                {mode === 'demo' && ' (simulation en mémoire)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-xs">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Source</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {isEnvManaged
                  ? 'Variable serveur (ENV)'
                  : passwordSource === 'unconfigured'
                    ? 'Google OAuth uniquement'
                    : 'Mot de passe local'}
              </div>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Dernière modification</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {authState.passwordUpdatedAt
                  ? formatDateTime(authState.passwordUpdatedAt, timezone)
                  : 'Non définie'}
              </div>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">2FA (TOTP)</div>
              <div
                className={`font-semibold ${
                  authState.totpEnabled
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {authState.totpEnabled ? 'Activée' : 'Non configurée'}
              </div>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Codes de secours</div>
              <div
                className={`font-mono font-semibold tabular-nums ${
                  remainingCodes > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {remainingCodes} / 8 restants
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Modification / définition du mot de passe */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {passwordSource === 'unconfigured' && mode === 'live'
                ? 'Définir un mot de passe local de secours'
                : 'Changer le mot de passe Super-Admin'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {isEnvManaged
                ? 'Votre instance utilise actuellement la variable serveur HUB_ADMIN_PASSWORD_HASH.'
                : 'Applique une politique de complexité stricte et révoque automatiquement les sessions ouvertes ailleurs.'}
            </p>
          </div>
        </div>

        {isEnvManaged ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                Le mot de passe est verrouillé par la variable d’environnement serveur{' '}
                <code className="font-mono font-semibold">HUB_ADMIN_PASSWORD_HASH</code>. Pour le modifier
                directement depuis l’interface web, retirez cette variable ou mettez à jour son empreinte
                sur votre serveur.
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Générateur de mot de passe fort (pour rotation serveur)
                </span>
                <button
                  type="button"
                  onClick={() => setEnvPreviewPassword(generateStrongPassword(18))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Générer un mot de passe</span>
                </button>
              </div>
              {envPreviewPassword && (
                <div className="mt-3">
                  <PasswordInput
                    id="env-pwd-preview"
                    readOnly
                    value={envPreviewPassword}
                    className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                  <PasswordStrengthMeter password={envPreviewPassword} email={authState.adminEmail} />
                </div>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitPassword} className="mt-5 space-y-4">
            {pwdError && (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
              >
                {pwdError}
              </div>
            )}

            {pwdSuccess && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{pwdSuccess}</span>
              </div>
            )}

            {requiresCurrentPassword && (
              <div>
                <label
                  htmlFor="pwd-current"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Mot de passe actuel *
                </label>
                <PasswordInput
                  id="pwd-current"
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="pwd-new"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Nouveau mot de passe *
                  </label>
                  <div className="flex items-center gap-2">
                    {newPassword && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(newPassword, () => {
                            setCopiedGenerated(true);
                            window.setTimeout(() => setCopiedGenerated(false), 2000);
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>{copiedGenerated ? 'Copié !' : 'Copier'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleGenerateNewPassword}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      <Wand2 className="h-3 w-3" aria-hidden="true" />
                      <span>Générer un mot de passe fort</span>
                    </button>
                  </div>
                </div>
                <PasswordInput
                  id="pwd-new"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                <PasswordStrengthMeter password={newPassword} email={authState.adminEmail} />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="pwd-confirm"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Confirmer le nouveau mot de passe *
                </label>
                <PasswordInput
                  id="pwd-confirm"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                {confirmPassword && confirmPassword !== newPassword && (
                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    La confirmation ne correspond pas encore au nouveau mot de passe.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                La validation met fin automatiquement aux autres sessions ouvertes sur d’autres appareils.
              </p>
              <button
                type="submit"
                disabled={offline || savingPwd}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <span>
                  {savingPwd
                    ? 'Mise à jour…'
                    : passwordSource === 'unconfigured' && mode === 'live'
                      ? 'Enregistrer le mot de passe'
                      : 'Mettre à jour le mot de passe'}
                </span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Code PIN rapide (4 à 8 chiffres) */}
      {!isEnvManaged && onUpdatePin && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Code PIN rapide (connexion et déverrouillage)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Définissez un code PIN numérique (4 à 8 chiffres) utilisable directement dans le champ « Mot de passe ou PIN ».
              </p>
            </div>
            <span
              className={`inline-flex shrink-0 items-center rounded-md border px-2.5 py-1 text-xs font-medium ${
                authState.pinEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {authState.pinEnabled ? 'PIN activé' : 'Non configuré'}
            </span>
          </div>

          <form onSubmit={handleSubmitPin} className="mt-5 space-y-4">
            {pinError && (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
              >
                {pinError}
              </div>
            )}

            {pinSuccess && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{pinSuccess}</span>
              </div>
            )}

            {passwordSource === 'unconfigured' && mode === 'live' ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Définissez d’abord un mot de passe local ci-dessus pour activer un code PIN.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="pin-new"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Nouveau code PIN (4 à 8 chiffres)
                    </label>
                    <PasswordInput
                      id="pin-new"
                      inputMode="numeric"
                      pattern="[0-9]{4,8}"
                      maxLength={8}
                      required
                      value={pinValue}
                      onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••"
                      className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm tracking-widest dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="pin-confirm"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Confirmer le PIN
                    </label>
                    <PasswordInput
                      id="pin-confirm"
                      inputMode="numeric"
                      pattern="[0-9]{4,8}"
                      maxLength={8}
                      required
                      value={pinConfirm}
                      onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••"
                      className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm tracking-widest dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>

                  {requiresCurrentPassword && (
                    <div>
                      <label
                        htmlFor="pin-current-pwd"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Mot de passe actuel *
                      </label>
                      <PasswordInput
                        id="pin-current-pwd"
                        required
                        autoComplete="current-password"
                        value={pinCurrentPwd}
                        onChange={(e) => setPinCurrentPwd(e.target.value)}
                        className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {authState.pinEnabled && (
                    <button
                      type="button"
                      disabled={offline || savingPin}
                      onClick={() => void handleDisablePin()}
                      className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Désactiver le PIN
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={offline || savingPin}
                    className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    <span>{savingPin ? 'Enregistrement…' : 'Enregistrer le code PIN'}</span>
                  </button>
                </div>
              </>
            )}
          </form>
        </section>
      )}

      {/* Codes de secours à usage unique */}
      {!isEnvManaged && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Codes de secours à usage unique
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Permettent de réinitialiser votre mot de passe depuis l’écran de connexion (« Mot de passe oublié ? ») sans serveur de messagerie.
              </p>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-medium tabular-nums ${
                remainingCodes > 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-300'
              }`}
            >
              {remainingCodes} / 8 disponibles
            </span>
          </div>

          {remainingCodes === 0 && !generatedCodes && (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Aucun code de secours actif. Générez un jeu de 8 codes dès maintenant et conservez-le dans
                un gestionnaire de mots de passe sécurisé.
              </span>
            </div>
          )}

          {recoveryError && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
            >
              {recoveryError}
            </div>
          )}

          {generatedCodes ? (
            <div className="mt-5 space-y-4 rounded-lg border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
              <div className="flex items-start gap-2 text-xs font-medium text-blue-950 dark:text-blue-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>
                  Copiez ou téléchargez ces 8 codes immédiatement. Pour votre sécurité, ils sont chiffrés sur
                  le serveur et ne seront plus jamais affichés après fermeture.
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {generatedCodes.map((code, index) => (
                  <div
                    key={code}
                    className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-semibold tracking-wider text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <span className="text-[10px] text-slate-400">{index + 1}.</span>
                    <span>{code}</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(generatedCodes.join('\n'), () => {
                        setCopiedAllCodes(true);
                        window.setTimeout(() => setCopiedAllCodes(false), 2500);
                      })
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{copiedAllCodes ? 'Codes copiés !' : 'Copier tout'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadCodes}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Télécharger (.txt)</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setGeneratedCodes(null)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>J’ai enregistré mes codes</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleRegenerateCodes} className="mt-5 space-y-4">
              {passwordSource === 'unconfigured' && mode === 'live' ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Définissez d’abord un mot de passe local ci-dessus pour activer les codes de secours.
                </p>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  {requiresCurrentPassword && (
                    <div className="flex-1">
                      <label
                        htmlFor="recovery-pwd-confirm"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Confirmez avec votre mot de passe actuel *
                      </label>
                      <PasswordInput
                        id="recovery-pwd-confirm"
                        required
                        autoComplete="current-password"
                        value={recoveryPwd}
                        onChange={(e) => setRecoveryPwd(e.target.value)}
                        className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={offline || generatingCodes}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    <RefreshCw className={`h-4 w-4 ${generatingCodes ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>
                      {generatingCodes
                        ? 'Génération…'
                        : remainingCodes > 0
                          ? 'Régénérer 8 nouveaux codes'
                          : 'Générer 8 codes de secours'}
                    </span>
                  </button>
                </div>
              )}
            </form>
          )}
        </section>
      )}
    </div>
  );
}
