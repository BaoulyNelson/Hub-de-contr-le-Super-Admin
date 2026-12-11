import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { AuditLogEntry } from '../../domain/hub.ts';
import { formatDateTime } from '../../lib/dates.ts';
import { AUDIT_ACTION_LABELS } from '../../lib/format.ts';

export function AuditLogView({
  logs,
  timezone,
}: {
  logs: AuditLogEntry[];
  timezone: string;
}) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.actor.toLowerCase().includes(q) ||
        (l.targetLabel ?? '').toLowerCase().includes(q) ||
        AUDIT_ACTION_LABELS[l.action].toLowerCase().includes(q),
    );
  }, [logs, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
            Journal d’audit
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Traçabilité des connexions, actions sur les projets, rotations de jetons et changements de paramètres (sans aucun secret).
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <label htmlFor="audit-search" className="sr-only">
            Filtrer le journal d’audit
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="audit-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer les entrées…"
            className="h-10 w-full rounded-md border border-slate-300 bg-white pr-3 pl-9 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
              <th className="px-4 py-3">Date / Heure</th>
              <th className="px-4 py-3">Opérateur</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Cible</th>
              <th className="px-4 py-3">Détail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  Aucune entrée d’audit correspondante.
                </td>
              </tr>
            ) : (
              filtered.map((entry) => (
                <tr key={entry.id} className="h-10 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {formatDateTime(entry.timestamp, timezone)}
                  </td>
                  <td className="px-4 py-2 font-mono text-slate-700 dark:text-slate-200">
                    {entry.actor}
                  </td>
                  <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                    {AUDIT_ACTION_LABELS[entry.action]}
                  </td>
                  <td className="px-4 py-2 text-slate-600 dark:text-slate-300">
                    {entry.targetLabel ?? '—'}
                  </td>
                  <td className="px-4 py-2 text-slate-700 dark:text-slate-300">
                    {entry.summary}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
