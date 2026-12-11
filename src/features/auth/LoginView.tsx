import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Info, Loader2, UserRound, Wand2 } from 'lucide-react';
import type { AuthSessionState } from '../../domain/hub.ts';
import { evaluatePasswordStrength, generateStrongPassword } from '../../lib/passwordPolicy.ts';
import { DesktopAuthBackdrop } from '../../components/DesktopAuthBackdrop.tsx';
import { PasswordInput } from '../../components/PasswordInput.tsx';
import { PasswordStrengthMeter } from '../../components/PasswordStrengthMeter.tsx';

function formatTypedAccountLine(
  identifier: string,
  customUserMode: boolean,
  step: 'identifier' | 'password' | 'confirm',
): string {
  if (!customUserMode) {
    return 'HUB\\BaoulyNelson';
  }
  if (step === 'identifier') {
    return 'Autre utilisateur';
  }
  const trimmed = identifier.trim();
  if (!trimmed) {
    return 'HUB\\BaoulyNelson';
  }
  if (trimmed.includes('\\')) {
    const [dom, usr] = trimmed.split('\\');
    return `${(dom || 'HUB').toUpperCase()}\\${usr || 'BaoulyNelson'}`;
  }
  if (trimmed.includes('@')) {
    const [localPart, domainPart] = trimmed.split('@');
    const domainRoot = (domainPart ?? '').split('.')[0] ?? '';
    const companyToken =
      (domainRoot || 'HUB').replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase() || 'HUB';
    const userToken = localPart || 'BaoulyNelson';
    return `${companyToken}\\${userToken}`;
  }
  return `HUB\\${trimmed}`;
}

function NeutralLockPreview({ onWake }: { onWake: () => void }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab'].includes(e.key)) return;
      e.preventDefault();
      onWake();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onWake]);

  const formattedTime = useMemo(
    () =>
      new Intl.DateTimeFormat('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(now),
    [now],
  );

  const formattedDate = useMemo(
    () =>
      new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(now),
    [now],
  );

  return (
    <div
      onClick={onWake}
      role="button"
      tabIndex={0}
      aria-label="Revenir à l’écran de connexion"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onWake();
        }
      }}
      className="flex w-full max-w-xl cursor-pointer flex-col items-center justify-center px-6 py-12 text-center focus:outline-none"
    >
      <div className="text-7xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-8xl dark:text-white">
        {formattedTime}
      </div>
      <div className="mt-3 text-lg font-medium capitalize text-slate-700 sm:text-xl dark:text-slate-200">
        {formattedDate}
      </div>
      <div className="mt-6 text-sm font-medium text-slate-600 dark:text-[#7fb3d5]">
        HUB · Hub de contrôle Super-Admin
      </div>
      <p className="mt-8 text-xs text-slate-500 dark:text-white/50">
        Cliquez n’importe où ou appuyez sur une touche pour ouvrir la connexion
      </p>
    </div>
  );
}

export function LoginView({
  authState,
  dark,
  offline,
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
  offline: boolean;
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
  const [customUserMode, setCustomUserMode] = useState(false);
  const [step, setStep] = useState<'identifier' | 'password' | 'confirm'>('password');
  const [lockCurtainPreview, setLockCurtainPreview] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [srAnnouncement, setSrAnnouncement] = useState('');

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const confirmInputRef = useRef<HTMLInputElement | null>(null);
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

  useEffect(() => {
    if (lockCurtainPreview || recoveryMode) return;
    if (step === 'identifier') emailInputRef.current?.focus();
    else if (step === 'password') passwordInputRef.current?.focus();
    else if (step === 'confirm') confirmInputRef.current?.focus();
  }, [step, lockCurtainPreview, recoveryMode]);

  const isSetup = authState.requiresSetup;
  const isEnvManaged = authState.passwordSource === 'env';
  const anyLoading = submitting || googleSubmitting;

  const accountTitle = recoveryMode
    ? 'HUB\\Récupération'
    : formatTypedAccountLine(email, customUserMode, step);

  const subtitleText = recoveryMode
    ? 'Réinitialisation par code de secours'
    : customUserMode && step === 'identifier'
      ? 'Saisissez un nom d’utilisateur ou une adresse e-mail'
      : isSetup && step === 'password'
        ? customUserMode
          ? 'Première configuration : définissez le mot de passe'
          : 'Première configuration · HUB\\elconquistadorbaoulyn'
        : isSetup && step === 'confirm'
          ? 'Première configuration : confirmez le mot de passe'
          : customUserMode
            ? 'Compte administrateur local'
            : 'Compte administrateur local · HUB\\elconquistadorbaoulyn';

  function handleGeneratePassword() {
    const strong = generateStrongPassword(16);
    setPassword(strong);
    setConfirmPassword(strong);
    setError(null);
  }

  function handleSwitchUserReset() {
    setRecoveryMode(false);
    setCustomUserMode(true);
    setStep('identifier');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setTotpCode('');
    setRecoveryCode('');
    setError(null);
    setSrAnnouncement('Saisie réinitialisée pour un autre utilisateur.');
  }

  function handleUseDefaultAccount() {
    setRecoveryMode(false);
    setCustomUserMode(false);
    setStep('password');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setTotpCode('');
    setError(null);
    setSrAnnouncement('Retour au compte par défaut HUB\\BaoulyNelson.');
  }

  function openRecoveryMode() {
    setRecoveryMode(true);
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setSrAnnouncement('Mode de réinitialisation par code de secours ouvert.');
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

    if (offline) {
      setError('Vous êtes hors ligne. Impossible de joindre le serveur d’authentification.');
      return;
    }

    if (recoveryMode) {
      if (password !== confirmPassword) {
        setError('Les deux mots de passe ne correspondent pas.');
        return;
      }
      const strength = evaluatePasswordStrength(password, email);
      if (!strength.valid) {
        setError(strength.errorMessage ?? 'Le mot de passe ne respecte pas les critères de sécurité.');
        return;
      }
      setSubmitting(true);
      try {
        await onResetPassword({ email, recoveryCode, newPassword: password });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Échec de la réinitialisation.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (step === 'identifier') {
      const cleaned = email.trim();
      if (!cleaned || cleaned.length < 2) {
        setError('Veuillez saisir un nom d’utilisateur ou une adresse e-mail.');
        return;
      }
      setStep('password');
      setSrAnnouncement('Identifiant validé. Saisissez votre mot de passe ou code PIN.');
      return;
    }

    const effectiveSetupEmail = customUserMode
      ? email.trim()
      : 'elconquistadorbaoulyn@hub.local';
    const effectiveLoginIdentifier = customUserMode ? email.trim() : 'BaoulyNelson';

    if (isSetup && step === 'password') {
      const strength = evaluatePasswordStrength(password, effectiveSetupEmail);
      if (!strength.valid) {
        setError(strength.errorMessage ?? 'Le mot de passe ne respecte pas les critères de sécurité.');
        return;
      }
      setStep('confirm');
      setSrAnnouncement('Confirmez votre nouveau mot de passe.');
      return;
    }

    if (isSetup && step === 'confirm') {
      if (password !== confirmPassword) {
        setError('Les deux mots de passe ne correspondent pas.');
        return;
      }
      setSubmitting(true);
      try {
        await onSetup(effectiveSetupEmail, password);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Échec de l’initialisation.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError('Veuillez saisir votre mot de passe ou PIN.');
      return;
    }

    setSubmitting(true);
    try {
      await onLogin(
        effectiveLoginIdentifier,
        password,
        authState.totpEnabled ? totpCode : undefined,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’authentification.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoClick() {
    if (offline) {
      setError('Vous êtes hors ligne. Le démarrage de session nécessite le serveur local.');
      return;
    }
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
    if (offline) {
      setError('Vous êtes hors ligne. Impossible de contacter Google Cloud OAuth.');
      return;
    }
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

  const footerNode =
    !lockCurtainPreview && !recoveryMode ? (
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11px] text-slate-500 dark:text-white/45">
        {customUserMode && (
          <button
            type="button"
            onClick={handleUseDefaultAccount}
            className="transition-colors hover:text-slate-900 hover:underline dark:hover:text-white/90"
          >
            HUB\BaoulyNelson
          </button>
        )}

        <button
          type="button"
          onClick={openRecoveryMode}
          className="transition-colors hover:text-slate-900 hover:underline dark:hover:text-white/90"
        >
          Mot de passe oublié ?
        </button>

        {authState.googleAuthEnabled && (
          <button
            type="button"
            onClick={handleGoogleClick}
            disabled={anyLoading || offline}
            className="inline-flex items-center gap-1.5 transition-colors hover:text-slate-900 hover:underline disabled:opacity-50 dark:hover:text-white/90"
          >
            {googleSubmitting && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            <span>{googleSubmitting ? 'Connexion Google…' : 'Continuer avec Google'}</span>
          </button>
        )}

        {authState.demoLoginAllowed && (
          <button
            type="button"
            onClick={handleDemoClick}
            disabled={anyLoading || offline}
            className="inline-flex items-center gap-1.5 transition-colors hover:text-slate-900 hover:underline disabled:opacity-50 dark:hover:text-white/90"
          >
            {submitting && !googleSubmitting && (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            )}
            <span>Mode démonstration</span>
          </button>
        )}
      </div>
    ) : undefined;

  return (
    <DesktopAuthBackdrop dark={dark} onToggleDark={onToggleDark} offline={offline} footer={footerNode}>
      <div className="sr-only" aria-live="polite">
        {srAnnouncement}
      </div>

      {lockCurtainPreview ? (
        <NeutralLockPreview
          onWake={() => {
            setLockCurtainPreview(false);
            setSrAnnouncement('Écran de connexion affiché.');
          }}
        />
      ) : (
        <section
          aria-labelledby="session-login-title"
          className="flex w-full max-w-md flex-col items-center text-center"
        >
          {/* Avatar circulaire centré identique à la maquette */}
          <div className="flex h-20 w-20 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-xs dark:border-white/25 dark:bg-[#1e3754] dark:text-white">
            <UserRound className="h-9 w-9 stroke-[1.75]" aria-hidden="true" />
          </div>

          <h1
            id="session-login-title"
            className="mt-5 text-[22px] font-bold tracking-tight text-slate-900 dark:text-white"
          >
            {accountTitle}
          </h1>

          <p className="mt-1 text-xs font-medium text-slate-600 dark:text-[#7fb3d5]">
            {subtitleText}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 w-full max-w-[380px] rounded-md border border-red-300 bg-red-50 px-3.5 py-2.5 text-left text-xs text-red-900 dark:border-red-500/40 dark:bg-red-950/75 dark:text-red-200"
            >
              {error}
            </div>
          )}

          {recoveryMode ? (
            isSetup || isEnvManaged ? (
              <div className="mt-6 w-full max-w-[380px] space-y-4 rounded-xl border border-slate-200 bg-white/90 p-5 text-left dark:border-white/15 dark:bg-[#091f38]">
                <div className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0095ff]" aria-hidden="true" />
                  <div>
                    {isSetup ? (
                      <>
                        Aucun mot de passe local n’existe encore. Terminez l’initialisation puis
                        générez vos codes de secours depuis <strong>Paramètres</strong>.
                      </>
                    ) : (
                      <>
                        Le mot de passe serveur est géré via{' '}
                        <code className="font-mono font-semibold">HUB_ADMIN_PASSWORD_HASH</code>.
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeRecoveryMode}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#0095ff] px-4 text-xs font-semibold text-white hover:bg-[#0084e6]"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Retour à la connexion</span>
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="mt-6 w-full max-w-[380px] space-y-3 text-left"
                noValidate
              >
                <input
                  ref={emailInputRef}
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Adresse e-mail"
                  className="h-10 w-full rounded-[5px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white"
                />
                <input
                  id="auth-recovery-code"
                  type="text"
                  required
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  placeholder="Code de secours (XXXX-XXXX-XXXX)"
                  className="h-10 w-full rounded-[5px] border border-slate-300 bg-white px-3.5 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white"
                />
                <PasswordInput
                  ref={passwordInputRef}
                  id="auth-password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nouveau mot de passe"
                  className="h-10 w-full rounded-[5px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white"
                />
                <PasswordInput
                  id="auth-password-confirm"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirmer le mot de passe"
                  className="h-10 w-full rounded-[5px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white"
                />
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={closeRecoveryMode}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0284c7] hover:underline dark:text-[#4bb4f8]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retour</span>
                  </button>
                  <button
                    type="submit"
                    disabled={anyLoading || offline}
                    className="inline-flex h-10 items-center gap-2 rounded-[5px] bg-[#0095ff] px-4 text-xs font-semibold text-white hover:bg-[#0084e6] disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>Réinitialiser</span>
                  </button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 w-full max-w-[380px]" noValidate>
              {step === 'identifier' ? (
                <div className="flex items-center gap-2">
                  <label htmlFor="auth-email" className="sr-only">
                    Nom d’utilisateur ou e-mail
                  </label>
                  <input
                    ref={emailInputRef}
                    id="auth-email"
                    type="text"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Nom d’utilisateur ou e-mail"
                    className="h-10 min-w-0 flex-1 rounded-[5px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white dark:placeholder:text-slate-400"
                  />
                  <button
                    type="submit"
                    disabled={anyLoading || offline}
                    aria-label="Continuer"
                    title="Continuer"
                    className="inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-[5px] bg-[#0095ff] text-white transition-colors hover:bg-[#0084e6] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ) : step === 'password' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <label htmlFor="auth-password" className="sr-only">
                      {isSetup ? 'Mot de passe' : 'Mot de passe ou PIN'}
                    </label>
                    <div className="min-w-0 flex-1">
                      <PasswordInput
                        ref={passwordInputRef}
                        id="auth-password"
                        required
                        autoComplete={isSetup ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isSetup ? 'Définir le mot de passe' : 'Mot de passe ou PIN'}
                        className="h-10 w-full rounded-[5px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white dark:placeholder:text-slate-400"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={anyLoading || offline}
                      aria-label={isSetup ? 'Continuer' : 'Se connecter'}
                      title={isSetup ? 'Continuer' : 'Se connecter'}
                      className="inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-[5px] bg-[#0095ff] text-white transition-colors hover:bg-[#0084e6] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {isSetup && (
                    <div className="space-y-1.5 text-left">
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={handleGeneratePassword}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0284c7] hover:underline dark:text-[#4bb4f8]"
                        >
                          <Wand2 className="h-3 w-3" aria-hidden="true" />
                          <span>Générer un mot de passe fort</span>
                        </button>
                      </div>
                      <PasswordStrengthMeter
                        password={password}
                        email={customUserMode ? email : 'elconquistadorbaoulyn@hub.local'}
                      />
                    </div>
                  )}

                  {!isSetup && authState.totpEnabled && (
                    <div>
                      <label htmlFor="auth-totp" className="sr-only">
                        Code 2FA TOTP à 6 chiffres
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
                        placeholder="Code 2FA (6 chiffres)"
                        className="h-10 w-full rounded-[5px] border border-slate-300 bg-white px-3.5 font-mono text-sm tracking-widest text-slate-900 tabular-nums focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <label htmlFor="auth-password-confirm" className="sr-only">
                    Confirmer le mot de passe
                  </label>
                  <div className="min-w-0 flex-1">
                    <PasswordInput
                      ref={confirmInputRef}
                      id="auth-password-confirm"
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirmer le mot de passe"
                      className="h-10 w-full rounded-[5px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white dark:placeholder:text-slate-400"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={anyLoading || offline}
                    aria-label="Enregistrer et ouvrir le Hub"
                    title="Valider"
                    className="inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-[5px] bg-[#0095ff] text-white transition-colors hover:bg-[#0084e6] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}

              {/* Liens symétriques exacts de la maquette : Autre utilisateur / Écran de verrouillage */}
              <div className="mt-5 flex items-center justify-between text-xs font-medium">
                <button
                  type="button"
                  onClick={handleSwitchUserReset}
                  className="min-h-[36px] text-[#0284c7] hover:underline dark:text-[#4bb4f8]"
                >
                  Autre utilisateur
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLockCurtainPreview(true);
                    setSrAnnouncement('Écran de verrouillage affiché.');
                  }}
                  className="min-h-[36px] text-[#0284c7] hover:underline dark:text-[#4bb4f8]"
                >
                  Écran de verrouillage
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </DesktopAuthBackdrop>
  );
}
