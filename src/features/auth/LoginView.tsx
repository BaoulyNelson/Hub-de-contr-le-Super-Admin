import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import type { AuthSessionState } from '../../domain/hub.ts';
import { PasswordInput } from '../../components/PasswordInput.tsx';
import { ThemeToggle } from '../../components/ThemeToggle.tsx';

export function LoginView({
  authState,
  dark,
  onToggleDark,
  onLogin,
  onSetup,
  onDemoLogin,
  getGoogleAuthUrl,
  onGoogleAuthSuccess,
}: {
  authState: AuthSessionState;
  dark: boolean;
  onToggleDark: () => void;
  onLogin: (email: string, password: string, totpCode?: string) => Promise<void>;
  onSetup: (email: string, password: string) => Promise<void>;
  onDemoLogin: () => Promise<void>;
  getGoogleAuthUrl: () => Promise<{ url: string }>;
  onGoogleAuthSuccess: () => Promise<boolean>;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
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
  const anyLoading = submitting || googleSubmitting;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (isSetup && password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setSubmitting(true);
    try {
      if (isSetup) {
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
    <div className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto flex max-w-md justify-end">
        <ThemeToggle dark={dark} onToggle={onToggleDark} />
      </div>

      <main className="mx-auto mt-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-blue-600 dark:border-slate-800 dark:bg-slate-800 dark:text-blue-400">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              Hub de contrôle Super-Admin
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {authState.mode === 'demo' ? 'Environnement de démonstration' : 'Console de supervision multi-projets'}
            </p>
          </div>
        </div>

        <div className="mt-6 border-t border-slate-100 pt-6 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {isSetup ? 'Initialiser le compte Super-Admin' : 'Connexion Super-Admin'}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {isSetup
              ? 'Aucun mot de passe administrateur n’est encore configuré. Définissez les identifiants principaux pour verrouiller l’accès au Hub.'
              : 'L’accès aux données consolidées et aux projets connectés exige une session super-administrateur valide.'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
            >
              {error}
            </div>
          )}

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

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Mot de passe {isSetup ? '(10 caractères minimum)' : ''}
              </label>
              <PasswordInput
                id="auth-password"
                required
                minLength={isSetup ? 10 : 1}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {isSetup && (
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

            {!isSetup && authState.totpEnabled && (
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
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Vérification…'
                  : isSetup
                    ? 'Enregistrer et ouvrir le Hub'
                    : 'Se connecter'}
              </span>
            </button>
          </form>

          <div className="mt-4">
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

          {authState.demoLoginAllowed && (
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
      </main>
    </div>
  );
}
