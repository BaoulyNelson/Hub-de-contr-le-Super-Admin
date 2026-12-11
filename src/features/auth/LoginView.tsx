import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Info, KeyRound, Lock, ShieldCheck, Wand2 } from 'lucide-react';
import type { AuthSessionState } from '../../domain/hub.ts';
import { evaluatePasswordStrength, generateStrongPassword } from '../../lib/passwordPolicy.ts';
import { PasswordInput } from '../../components/PasswordInput.tsx';
import { PasswordStrengthMeter } from '../../components/PasswordStrengthMeter.tsx';
import { ThemeToggle } from '../../components/ThemeToggle.tsx';

export function LoginView({
  authState,
  dark,
  onToggleDark,
  onLogin,
  onSetup,
  onResetPassword,
  onDemoLogin,
  getGoogleAuthUrl,
  onGoogleAuthSuccess,
}: {
  authState: AuthSessionState;
  dark: boolean;
  onToggleDark: () => void;
  onLogin: (email: string, password: string, totpCode?: string) => Promise<void>;
  onSetup: (email: string, password: string) => Promise<void>;
  onResetPassword: (input: {
    email: string;
    recoveryCode: string;
    newPassword: string;
  }) => Promise<void>;
  onDemoLogin: () => Promise<void>;
  getGoogleAuthUrl: () => Promise<{ url: string }>;
  onGoogleAuthSuccess: () => Promise<boolean>;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      const data = event.data as { type?: string; error?: string } | null;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        void onGoogleAuthSuccess()
          .then((authenticated) => {
            if (!authenticated) {
              setError('La session Google n’a pas pu être confirmée. Réessayez.');
            }
          })
          .catch((err) => {
            setError(err instanceof Error ? err.message : 'Échec de l’authentification Google.');
          })
          .finally(() => {
            setGoogleSubmitting(false);
          });
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setError(
          typeof data.error === 'string' && data.error.trim()
            ? data.error
            : 'Échec de l’authentification Google.',
        );
        setGoogleSubmitting(false);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      stopPolling();
      window.removeEventListener('message', handleMessage);
    };
  }, [onGoogleAuthSuccess, stopPolling]);

  const isSetup = authState.requiresSetup;
  const isEnvManaged = authState.passwordSource === 'env';
  const anyLoading = submitting || googleSubmitting;

  function handleGeneratePassword() {
    const strong = generateStrongPassword(16);
    setPassword(strong);
    setConfirmPassword(strong);
    setError(null);
  }

  function openRecoveryMode() {
    setRecoveryMode(true);
    setError(null);
    setPassword('');
    setConfirmPassword('');
  }

  function closeRecoveryMode() {
    setRecoveryMode(false);
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setRecoveryCode('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (recoveryMode || isSetup) {
      if (password !== confirmPassword) {
        setError('Les deux mots de passe ne correspondent pas.');
        return;
      }
      const strength = evaluatePasswordStrength(password, email);
      if (!strength.valid) {
        setError(strength.errorMessage ?? 'Le mot de passe ne respecte pas les critères de sécurité.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (recoveryMode) {
        await onResetPassword({
          email,
          recoveryCode,
          newPassword: password,
        });
      } else if (isSetup) {
        await onSetup(email, password);
      } else {
        await onLogin(email, password, authState.totpEnabled ? totpCode : undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’authentification.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoClick() {
    setError(null);
    setSubmitting(true);
    try {
      await onDemoLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’ouvrir la session démo.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleClick() {
    if (!authState.googleAuthEnabled) return;
    setError(null);
    setGoogleSubmitting(true);
    stopPolling();
    try {
      const { url } = await getGoogleAuthUrl();
      const popup = window.open(
        url,
        'google_oauth_popup',
        'width=540,height=660,menubar=no,toolbar=no,location=no,status=no',
      );
      if (!popup || popup.closed) {
        setError(
          'La fenêtre de connexion Google a été bloquée par votre navigateur. Autorisez les popups puis réessayez.',
        );
        setGoogleSubmitting(false);
        return;
      }
      popupRef.current = popup;
      pollTimerRef.current = window.setInterval(() => {
        if (!popupRef.current || popupRef.current.closed) {
          stopPolling();
          popupRef.current = null;
          void onGoogleAuthSuccess()
            .catch(() => false)
            .finally(() => {
              setGoogleSubmitting(false);
            });
        }
      }, 500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de se connecter avec Google.');
      setGoogleSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-dvh w-full grid-cols-1 bg-white text-slate-900 lg:grid-cols-2 dark:bg-slate-900 dark:text-slate-100">
      {/* Moitié gauche (50%) : Identité visuelle et architecture de supervision */}
      <aside className="relative flex flex-col justify-between overflow-hidden bg-slate-950 p-8 text-slate-100 sm:p-12 lg:min-h-dvh lg:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(148, 163, 184, 0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.14) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-blue-600/20 blur-3xl"
        />

        {/* En-tête marque */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-blue-400">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-white">
              Hub de contrôle Super-Admin
            </div>
            <div className="text-xs text-slate-400">
              {authState.mode === 'demo'
                ? 'Environnement de démonstration'
                : 'Console de supervision multi-projets'}
            </div>
          </div>
        </div>

        {/* Bloc éditorial central */}
        <div className="relative z-10 my-10 max-w-lg lg:my-0">
          <h1 className="text-balance text-2xl font-semibold tracking-tight text-white sm:text-3xl lg:text-4xl lg:leading-[1.18]">
            Pilotez l’ensemble de vos plateformes depuis un poste central sécurisé.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300 sm:text-base">
            Centralisez la disponibilité de vos services, les abonnements, les alertes critiques et
            l’audit d’accès sans compromettre l’isolation de chaque application.
          </p>

          <div className="mt-8 space-y-4 border-t border-slate-800/90 pt-6">
            <div>
              <h2 className="text-xs font-semibold text-white">
                01. Supervision consolidée multi-devises
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Suivez séparément vos revenus HTG, USD et EUR, la latence serveur et les comptes
                actifs sur 24h à 90 jours.
              </p>
            </div>
            <div className="border-t border-slate-800/70 pt-4">
              <h2 className="text-xs font-semibold text-white">
                02. Authentification et gestion des accès renforcées
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Connexion par mot de passe fort, 2FA, Google Cloud OAuth et codes de secours à usage
                unique avec révocation de session.
              </p>
            </div>
            <div className="border-t border-slate-800/70 pt-4">
              <h2 className="text-xs font-semibold text-white">
                03. Chiffrement et journalisation continue
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Les jetons d’API restent chiffrés côté serveur et chaque action sensible est tracée
                dans le journal d’audit.
              </p>
            </div>
          </div>
        </div>

        {/* Pied de colonne gauche */}
        <div className="relative z-10 hidden items-center justify-between border-t border-slate-800/80 pt-5 text-xs text-slate-400 lg:flex">
          <span>Console d’administration centralisée</span>
          <span>Accès réservé aux opérateurs autorisés</span>
        </div>
      </aside>

      {/* Moitié droite (50%) : Zone de connexion / initialisation / récupération */}
      <main className="flex flex-col justify-between bg-white px-6 py-6 sm:px-10 sm:py-8 lg:min-h-dvh lg:px-14 lg:py-10 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {recoveryMode
              ? 'Récupération de compte'
              : isSetup
                ? 'Première configuration'
                : 'Espace d’authentification'}
          </div>
          <ThemeToggle dark={dark} onToggle={onToggleDark} />
        </div>

        <div className="mx-auto my-auto w-full max-w-md py-6">
          {recoveryMode ? (
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                Mot de passe oublié
              </h2>
              <button
                type="button"
                onClick={closeRecoveryMode}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retour à la connexion</span>
              </button>
            </div>
          ) : (
            <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              {isSetup ? 'Initialiser le compte Super-Admin' : 'Connexion Super-Admin'}
            </h2>
          )}

          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {recoveryMode
              ? isSetup
                ? 'Aucun mot de passe local n’a encore été enregistré sur cette instance.'
                : isEnvManaged
                  ? 'Le mot de passe de ce serveur est géré via variable d’environnement.'
                  : 'Saisissez votre adresse e-mail Super-Admin et l’un de vos codes de secours à usage unique pour définir un nouveau mot de passe.'
              : isSetup
                ? 'Aucun mot de passe administrateur n’est encore configuré. Définissez les identifiants principaux pour verrouiller l’accès au Hub.'
                : 'L’accès aux données consolidées et aux projets connectés exige une session super-administrateur valide.'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {recoveryMode && (isSetup || isEnvManaged) ? (
            <div className="mt-5 space-y-4">
              <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-xs leading-relaxed text-blue-950 dark:border-blue-900/70 dark:bg-blue-950/40 dark:text-blue-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <div>
                  {isSetup ? (
                    <>
                      Aucun mot de passe local n’existe encore pour ce compte. Retournez à
                      l’écran précédent pour créer votre premier mot de passe Super-Admin, puis
                      générez vos 8 codes de secours depuis <strong>Mon profil</strong> ou{' '}
                      <strong>Paramètres</strong>.
                    </>
                  ) : (
                    <>
                      L’accès par mot de passe est actuellement verrouillé par la variable serveur{' '}
                      <code className="font-mono font-semibold">HUB_ADMIN_PASSWORD_HASH</code>.
                      Mettez à jour cette variable dans la configuration de votre hébergement pour
                      définir un nouveau mot de passe.
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={closeRecoveryMode}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Revenir à l’écran précédent</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Adresse e-mail
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="superadmin@domaine.ht"
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {recoveryMode && (
                <div>
                  <label htmlFor="auth-recovery-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Code de secours à usage unique
                  </label>
                  <input
                    id="auth-recovery-code"
                    type="text"
                    required
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX"
                    className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm tracking-wider uppercase text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {recoveryMode
                      ? 'Nouveau mot de passe'
                      : isSetup
                        ? 'Mot de passe (10 caractères min.)'
                        : 'Mot de passe'}
                  </label>

                  <div className="flex items-center gap-2.5">
                    {(isSetup || recoveryMode) && (
                      <button
                        type="button"
                        onClick={handleGeneratePassword}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
                      >
                        <Wand2 className="h-3 w-3" aria-hidden="true" />
                        <span>Générer</span>
                      </button>
                    )}

                    {!recoveryMode && (
                      <button
                        type="button"
                        onClick={openRecoveryMode}
                        className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        Mot de passe oublié ?
                      </button>
                    )}
                  </div>
                </div>

                <PasswordInput
                  id="auth-password"
                  required
                  minLength={isSetup || recoveryMode ? 10 : 1}
                  autoComplete={isSetup || recoveryMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />

                {(isSetup || recoveryMode) && (
                  <PasswordStrengthMeter password={password} email={email} />
                )}
              </div>

              {(isSetup || recoveryMode) && (
                <div>
                  <label htmlFor="auth-password-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Confirmer le mot de passe
                  </label>
                  <PasswordInput
                    id="auth-password-confirm"
                    required
                    minLength={10}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              )}

              {!isSetup && !recoveryMode && authState.totpEnabled && (
                <div>
                  <label htmlFor="auth-totp" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Code 2FA (TOTP à 6 chiffres)
                  </label>
                  <input
                    id="auth-totp"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="000000"
                    className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm tracking-widest text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={anyLoading}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {recoveryMode ? (
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Lock className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {submitting
                    ? 'Vérification…'
                    : recoveryMode
                      ? 'Réinitialiser et se connecter'
                      : isSetup
                        ? 'Enregistrer et ouvrir le Hub'
                        : 'Se connecter'}
                </span>
              </button>
            </form>
          )}

          {!recoveryMode && (
            <div className="mt-5">
              <div className="relative my-4 flex items-center">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="mx-3 shrink-0 text-[11px] font-medium text-slate-400 uppercase dark:text-slate-500">
                  ou
                </span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGoogleClick}
                disabled={anyLoading || !authState.googleAuthEnabled}
                className="inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.58-5.17 3.58-8.97Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96h-4v3.14C3.515 21.3 7.565 24 12.255 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.535 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62h-4a11.98 11.98 0 0 0 0 10.76l4-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0 7.565 0 3.515 2.7 1.535 6.62l4 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>{googleSubmitting ? 'Connexion Google…' : 'Continuer avec Google'}</span>
              </button>

              {!authState.googleAuthEnabled && (
                <p className="mt-2 text-center text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  Configurez <code className="font-mono">GOOGLE_CLIENT_ID</code> et{' '}
                  <code className="font-mono">GOOGLE_CLIENT_SECRET</code> dans les variables
                  d’environnement pour activer Google Cloud OAuth.
                </p>
              )}
            </div>
          )}

          {!recoveryMode && authState.demoLoginAllowed && (
            <div className="mt-5 border-t border-slate-100 pt-5 dark:border-slate-800">
              <button
                type="button"
                onClick={handleDemoClick}
                disabled={anyLoading}
                className="inline-flex h-10 w-full items-center justify-center rounded-md border border-slate-300 bg-slate-50 px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                Ouvrir le mode démonstration (données fictives)
              </button>
              <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">
                Aucun serveur externe contacté. 5 projets préconfigurés avec 90 jours d’historique.
              </p>
            </div>
          )}
        </div>

        <div className="text-center text-[11px] text-slate-400 lg:text-right dark:text-slate-500">
          Hub de contrôle Super-Admin · Session chiffrée HttpOnly
        </div>
      </main>
    </div>
  );
}
