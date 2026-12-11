import { useEffect, useRef } from 'react';
import { Clock, Lock, ShieldAlert } from 'lucide-react';

export function IdleWarningModal({
  open,
  secondsLeft,
  onStayConnected,
  onLockNow,
}: {
  open: boolean;
  secondsLeft: number;
  onStayConnected: () => void;
  onLockNow: () => void;
}) {
  const stayBtnRef = useRef<HTMLButtonElement | null>(null);
  const lockBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    stayBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onStayConnected();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = [stayBtnRef.current, lockBtnRef.current].filter(
          (el): el is HTMLButtonElement => Boolean(el),
        );
        if (focusables.length === 0) return;
        const idx = focusables.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        const nextIdx = e.shiftKey
          ? (idx <= 0 ? focusables.length - 1 : idx - 1)
          : (idx + 1) % focusables.length;
        focusables[nextIdx].focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      prevFocus?.focus?.();
    };
  }, [open, onStayConnected]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      role="presentation"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-warn-title"
        aria-describedby="idle-warn-desc"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-2xl backdrop-blur-xl dark:border-slate-700/80 dark:bg-slate-900/95"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id="idle-warn-title" className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Verrouillage automatique imminent
            </h2>
            <p id="idle-warn-desc" className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Aucune activité n’a été détectée récemment. Votre session sera verrouillée côté
              serveur dans{' '}
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-700 tabular-nums dark:text-amber-300">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {secondsLeft}s
              </span>
              .
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            ref={lockBtnRef}
            type="button"
            onClick={onLockNow}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Verrouiller maintenant</span>
          </button>

          <button
            ref={stayBtnRef}
            type="button"
            onClick={onStayConnected}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700"
          >
            Rester connecté
          </button>
        </div>
      </div>
    </div>
  );
}
