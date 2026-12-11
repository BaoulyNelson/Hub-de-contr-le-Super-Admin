import { useEffect } from 'react';
import { LogOut, ShieldCheck, X } from 'lucide-react';
import { formatDateTime } from '../lib/dates.ts';

export function LogoutConfirmModal({
  open,
  adminEmail,
  adminUsername,
  adminName,
  mode,
  expiresAt,
  timezone,
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  adminEmail: string | null;
  adminUsername?: string | null;
  adminName?: string | null;
  mode: 'demo' | 'live';
  expiresAt: string | null;
  timezone: string;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-modal-title"
      aria-describedby="logout-modal-desc"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-400">
              <LogOut className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="logout-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-50"
              >
                Fermer la session Super-Admin ?
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Déconnexion sécurisée de la console
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Fermer la fenêtre de déconnexion"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p
          id="logout-modal-desc"
          className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300"
        >
          Votre cookie de session sera invalidé sur cet appareil. Les synchronisations planifiées côté serveur et vos paramètres restent conservés.
        </p>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Compte connecté</span>
            <span className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              {adminName || adminUsername || adminEmail || 'Super-Administrateur'}
            </span>
          </div>
          {adminUsername && (
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Nom d’utilisateur</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">{adminUsername}</span>
            </div>
          )}
          {adminEmail && (
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Adresse e-mail</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">{adminEmail}</span>
            </div>
          )}
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Environnement</span>
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {mode === 'demo' ? 'Mode démonstration' : 'Mode réel'}
            </span>
          </div>
          {expiresAt && (
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Expiration prévue</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {formatDateTime(expiresAt, timezone)}
              </span>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Rester connecté
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{loading ? 'Déconnexion…' : 'Se déconnecter'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
