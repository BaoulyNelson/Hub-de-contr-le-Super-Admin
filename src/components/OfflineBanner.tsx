import { WifiOff } from 'lucide-react';

export function OfflineBanner({ offline }: { offline: boolean }) {
  if (!offline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex shrink-0 items-center justify-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-900 dark:border-red-900/70 dark:bg-red-950/70 dark:text-red-200"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        Vous êtes hors ligne — affichage en lecture seule des dernières données en cache, actions de synchronisation désactivées.
      </span>
    </div>
  );
}
