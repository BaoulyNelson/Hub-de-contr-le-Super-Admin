import type { ReactNode } from 'react';
import { Moon, Sun, WifiOff } from 'lucide-react';

export function DesktopAuthBackdrop({
  dark,
  onToggleDark,
  offline,
  children,
  footer,
}: {
  dark: boolean;
  onToggleDark: () => void;
  offline: boolean;
  companyLabel?: string;
  hideTopBarBrand?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative flex min-h-dvh w-full flex-col overflow-hidden bg-[#eef3f9] text-slate-900 dark:bg-[#0b2542] dark:text-white">
      {/* Bandeau hors ligne propre */}
      {offline && (
        <div
          role="status"
          aria-live="polite"
          className="relative z-20 flex shrink-0 items-center justify-center gap-2 border-b border-red-200 bg-red-50/95 px-4 py-2 text-xs font-medium text-red-900 dark:border-red-900/70 dark:bg-red-950/90 dark:text-red-200"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Vous êtes hors ligne — la vérification côté serveur est temporairement indisponible.
          </span>
        </div>
      )}

      {/* Bascule thème clair/sombre discrète en haut à droite */}
      <div
        className="fixed top-4 right-4 z-20"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onToggleDark}
          aria-label={dark ? 'Activer le mode clair' : 'Activer le mode sombre'}
          title={dark ? 'Mode clair' : 'Mode sombre'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-white/45 dark:hover:bg-white/10 dark:hover:text-white"
        >
          {dark ? (
            <Sun className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Scène centrale plein écran */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6">
        {children}
      </main>

      {/* Actions secondaires discrètes tout en bas */}
      {footer && (
        <footer className="relative z-10 shrink-0 px-4 pb-5 text-center">{footer}</footer>
      )}
    </div>
  );
}
