import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileWarning,
  PauseCircle,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import type { ProjectStatus } from '../domain/hub.ts';
import { STATUS_LABELS } from '../lib/format.ts';

type StatusStyle = {
  classes: string;
  Icon: typeof CheckCircle2;
};

const STATUS_STYLES: Record<ProjectStatus, StatusStyle> = {
  online: {
    classes:
      'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/60 dark:text-emerald-300',
    Icon: CheckCircle2,
  },
  degraded: {
    classes:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/60 dark:text-amber-300',
    Icon: AlertTriangle,
  },
  offline: {
    classes:
      'border-red-200 bg-red-50 text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300',
    Icon: WifiOff,
  },
  auth_error: {
    classes:
      'border-red-200 bg-red-50 text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300',
    Icon: ShieldAlert,
  },
  schema_error: {
    classes:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/60 dark:text-amber-300',
    Icon: FileWarning,
  },
  disabled: {
    classes:
      'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    Icon: PauseCircle,
  },
  never_synced: {
    classes:
      'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    Icon: Clock,
  },
};

export function StatusPill({ status }: { status: ProjectStatus }) {
  const { classes, Icon } = STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${classes}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{STATUS_LABELS[status]}</span>
    </span>
  );
}
