import { useEffect, useState } from 'react';
import { Calendar, Clock } from 'lucide-react';
import { formatHeaderDateTime } from '../lib/dates.ts';

export function HeaderClock({ timezone }: { timezone: string }) {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const { dateLabel, timeLabel } = formatHeaderDateTime(now, timezone);

  return (
    <div
      aria-label={`Date et heure actuelles : ${dateLabel}, ${timeLabel}`}
      className="hidden items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 sm:flex dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
    >
      <span className="inline-flex items-center gap-1.5 font-medium whitespace-nowrap">
        <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        <span>{dateLabel}</span>
      </span>
      <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
      <span className="inline-flex items-center gap-1.5 font-mono font-medium tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
        <Clock className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        <span>{timeLabel}</span>
      </span>
    </div>
  );
}
