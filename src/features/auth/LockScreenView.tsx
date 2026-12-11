import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Loader2, ShieldCheck, UserRound } from 'lucide-react';
import type { AuthSessionState } from '../../domain/hub.ts';
import { DesktopAuthBackdrop } from '../../components/DesktopAuthBackdrop.tsx';
import { PasswordInput } from '../../components/PasswordInput.tsx';

function formatCompanyUser(authState: AuthSessionState): {
  domainUser: string;
  companyName: string;
} {
  const rawCompany = authState.companyName?.trim() || 'HUB';
  const companyToken =
    rawCompany
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '')
      .slice(0, 18)
      .toUpperCase() || 'HUB';

  const explicitUsername = authState.adminUsername?.trim();
  const displayHandle = authState.adminDisplayName?.trim();
  const rawUser =
    explicitUsername ||
    (displayHandle && !/\s/.test(displayHandle)
      ? displayHandle
      : authState.adminEmail?.split('@')[0]?.trim() || displayHandle || 'BaoulyNelson');

  return {
    domainUser: `${companyToken}\\${rawUser}`,
    companyName: rawCompany,
  };
}

export function LockScreenView({
  authState,
  dark,
  offline,
  lockReason,
  onToggleDark,
  onUnlock,
  onSwitchUser,
}: {
  authState: AuthSessionState;
  dark: boolean;
  offline: boolean;
  lockReason?: 'manual' | 'idle' | 'server' | null;
  onToggleDark: () => void;
  onUnlock: (input: { password?: string; totpCode?: string; resumeDemo?: boolean }) => Promise<void>;
  onSwitchUser: () => Promise<void>;
}) {
  const [stage, setStage] = useState<'curtain' | 'prompt'>('curtain');
  const [now, setNow] = useState(() => new Date());
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [switchingUser, setSwitchingUser] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [srAnnouncement, setSrAnnouncement] = useState(
    'Session verrouillée. Appuyez sur une touche ou cliquez pour vous réauthentifier.',
  );

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const demoResumeBtnRef = useRef<HTMLButtonElement | null>(null);

  const identity = useMemo(() => formatCompanyUser(authState), [authState]);
  const requiresSecretUnlock =
    ((authState.passwordSource === 'claimed' || authState.passwordSource === 'env') &&
      !authState.requiresSetup) ||
    Boolean(authState.pinEnabled);
  const isDemoUnconfigured = authState.mode === 'demo' && !requiresSecretUnlock;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Sur l'écran ambiant, un clic ou une touche ouvre le champ de réauthentification
  useEffect(() => {
    if (stage !== 'curtain') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Escape'].includes(e.key)) return;
      e.preventDefault();
      setStage('prompt');
      setSrAnnouncement('Champ de réauthentification affiché.');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stage]);

  // Piège de focus + Échap sur la boîte de dialogue modale
  useEffect(() => {
    if (stage !== 'prompt') return;
    const focusTimer = window.setTimeout(() => {
      if (requiresSecretUnlock) {
        passwordInputRef.current?.focus();
      } else {
        demoResumeBtnRef.current?.focus();
      }
    }, 10);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setStage('curtain');
        setPassword('');
        setTotpCode('');
        setError(null);
        setSrAnnouncement('Retour à l’écran de verrouillage.');
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [stage, requiresSecretUnlock]);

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

  async function handleUnlockSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (offline) {
      setError('Vous êtes hors ligne. Le déverrouillage exige une vérification par le serveur.');
      return;
    }

    if (requiresSecretUnlock && !password) {
      setError('Saisissez votre mot de passe ou PIN pour déverrouiller la session.');
      return;
    }

    setSubmitting(true);
    try {
      await onUnlock(
        requiresSecretUnlock
          ? { password, totpCode: authState.totpEnabled ? totpCode : undefined }
          : { resumeDemo: true },
      );
      setPassword('');
      setTotpCode('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Mot de passe, PIN ou code de vérification invalide.',
      );
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwitchUserClick() {
    setError(null);
    setSwitchingUser(true);
    try {
      await onSwitchUser();
    } finally {
      setSwitchingUser(false);
    }
  }

  return (
    <DesktopAuthBackdrop dark={dark} onToggleDark={onToggleDark} offline={offline}>
      <div className="sr-only" aria-live="polite">
        {srAnnouncement}
      </div>

      {stage === 'curtain' ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            setStage('prompt');
            setSrAnnouncement('Champ de réauthentification affiché.');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setStage('prompt');
              setSrAnnouncement('Champ de réauthentification affiché.');
            }
          }}
          aria-label="Écran de verrouillage. Cliquer pour saisir votre mot de passe."
          className="flex w-full max-w-xl cursor-pointer flex-col items-center justify-center px-6 py-12 text-center focus:outline-none"
        >
          <div className="text-7xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-8xl dark:text-white">
            {formattedTime}
          </div>
          <div className="mt-3 text-lg font-medium capitalize text-slate-700 sm:text-xl dark:text-slate-200">
            {formattedDate}
          </div>

          <div className="mt-6 text-sm font-medium text-slate-600 dark:text-[#7fb3d5]">
            {identity.companyName}
          </div>

          {lockReason === 'idle' && (
            <p className="mt-4 text-xs font-medium text-amber-700 dark:text-amber-300">
              Session verrouillée automatiquement après inactivité.
            </p>
          )}

          <p className="mt-8 text-xs text-slate-500 dark:text-white/50">
            Cliquez n’importe où ou appuyez sur une touche pour déverrouiller
          </p>
        </div>
      ) : (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Déverrouiller la session"
          className="flex w-full max-w-md flex-col items-center text-center"
        >
          {/* Avatar circulaire centré (avec photo de profil si déjà définie en session) */}
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border border-slate-300 bg-white text-slate-700 shadow-xs dark:border-white/25 dark:bg-[#1e3754] dark:text-white">
            {authState.adminAvatarDataUrl ? (
              <img
                src={authState.adminAvatarDataUrl}
                alt={identity.domainUser}
                className="h-full w-full object-cover"
              />
            ) : (
              <UserRound className="h-9 w-9 stroke-[1.75]" aria-hidden="true" />
            )}
          </div>

          <h1 className="mt-5 text-[22px] font-bold tracking-tight text-slate-900 dark:text-white">
            {identity.domainUser}
          </h1>

          <p className="mt-1 text-xs font-medium text-slate-600 dark:text-[#7fb3d5]">
            Compte administrateur local
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 w-full max-w-[380px] rounded-md border border-red-300 bg-red-50 px-3.5 py-2.5 text-left text-xs text-red-900 dark:border-red-500/40 dark:bg-red-950/75 dark:text-red-200"
            >
              {error}
            </div>
          )}

          {requiresSecretUnlock ? (
            <form onSubmit={handleUnlockSubmit} className="mt-6 w-full max-w-[380px]" noValidate>
              <div className="flex items-center gap-2">
                <label htmlFor="unlock-password" className="sr-only">
                  Mot de passe ou PIN
                </label>
                <div className="min-w-0 flex-1">
                  <PasswordInput
                    ref={passwordInputRef}
                    id="unlock-password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mot de passe ou PIN"
                    className="h-10 w-full rounded-[5px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0095ff] focus:outline-none dark:border-white/25 dark:bg-[#091f38] dark:text-white dark:placeholder:text-slate-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || switchingUser || offline}
                  aria-label="Déverrouiller la session"
                  title="Déverrouiller"
                  className="inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-[5px] bg-[#0095ff] text-white transition-colors hover:bg-[#0084e6] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {authState.totpEnabled && (
                <div className="mt-2.5">
                  <label htmlFor="unlock-totp" className="sr-only">
                    Code 2FA TOTP à 6 chiffres
                  </label>
                  <input
                    id="unlock-totp"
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
            </form>
          ) : isDemoUnconfigured ? (
            <form onSubmit={handleUnlockSubmit} className="mt-6 w-full max-w-[380px]">
              <button
                ref={demoResumeBtnRef}
                type="submit"
                disabled={submitting || switchingUser || offline}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-[5px] bg-[#0095ff] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0084e6] disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{submitting ? 'Déverrouillage…' : 'Reprendre la session démo'}</span>
              </button>
            </form>
          ) : (
            <div className="mt-6 w-full max-w-[380px] space-y-3">
              <div className="flex items-center justify-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#0095ff]" aria-hidden="true" />
                <span>Session sans mot de passe local.</span>
              </div>
              <button
                ref={demoResumeBtnRef}
                type="button"
                disabled={switchingUser}
                onClick={() => void handleSwitchUserClick()}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-[5px] bg-[#0095ff] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0084e6] disabled:opacity-50"
              >
                {switchingUser ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Se reconnecter</span>
              </button>
            </div>
          )}

          {/* Liens symétriques exacts de la maquette : Autre utilisateur / Écran de verrouillage */}
          <div className="mt-5 flex w-full max-w-[380px] items-center justify-between text-xs font-medium">
            <button
              type="button"
              disabled={submitting || switchingUser}
              onClick={() => void handleSwitchUserClick()}
              className="inline-flex min-h-[36px] items-center gap-1.5 text-[#0284c7] hover:underline disabled:opacity-50 dark:text-[#4bb4f8]"
            >
              {switchingUser && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>Autre utilisateur</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStage('curtain');
                setPassword('');
                setTotpCode('');
                setError(null);
                setSrAnnouncement('Écran de verrouillage affiché.');
              }}
              className="min-h-[36px] text-[#0284c7] hover:underline dark:text-[#4bb4f8]"
            >
              Écran de verrouillage
            </button>
          </div>
        </div>
      )}
    </DesktopAuthBackdrop>
  );
}
