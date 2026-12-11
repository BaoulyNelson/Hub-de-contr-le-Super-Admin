import type { ReactNode } from 'react';

type KpiCardProps = {
  label: string;
  value: string;
  helper?: string;
  emphasis?: 'default' | 'warning' | 'danger';
  footer?: ReactNode;
};

export function KpiCard({ label, value, helper, emphasis = 'default', footer }: KpiCardProps) {
  const valueTone =
    emphasis === 'danger'
      ? 'text-red-700 dark:text-red-400'
      : emphasis === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-900 dark:text-slate-50';

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</div>
      <div className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${valueTone}`}>
        {value}
      </div>
      {helper && (
        <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{helper}</div>
      )}
      {footer && <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800">{footer}</div>}
    </div>
  );
}
