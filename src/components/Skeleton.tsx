export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Chargement des indicateurs">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-28 animate-pulse rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-4 h-7 w-16 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-3 h-3 w-24 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <div className="h-5 w-36 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-5 w-20 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4">
              <div className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
