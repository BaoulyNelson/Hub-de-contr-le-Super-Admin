export function formatDateTime(iso: string | null | undefined, timezone: string): string {
  if (!iso) return 'Jamais';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Date invalide';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      timeZone: timezone || 'America/Port-au-Prince',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }
}

export function formatShortDate(iso: string, timezone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      timeZone: timezone || 'America/Port-au-Prince',
      day: '2-digit',
      month: 'short',
    }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatRelativeTime(iso: string | null | undefined, nowMs: number = Date.now()): string {
  if (!iso) return 'Jamais';
  const target = Date.parse(iso);
  if (Number.isNaN(target)) return 'Inconnu';
  const diffSec = Math.round((target - nowMs) / 1000);
  const absSec = Math.abs(diffSec);

  const rtf = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' });
  if (absSec < 60) return 'à l’instant';
  const diffMin = Math.round(diffSec / 60);
  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute');
  const diffHours = Math.round(diffMin / 60);
  if (Math.abs(diffHours) < 24) return rtf.format(diffHours, 'hour');
  const diffDays = Math.round(diffHours / 24);
  return rtf.format(diffDays, 'day');
}

export function formatHeaderDateTime(
  date: Date,
  timezone: string,
): { dateLabel: string; timeLabel: string } {
  const tz = timezone || 'America/Port-au-Prince';
  const formatWithTz = (zone: string) => {
    const parts = new Intl.DateTimeFormat('fr-FR', {
      timeZone: zone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).formatToParts(date);

    const weekdayRaw = (parts.find((p) => p.type === 'weekday')?.value ?? '').trim().toLowerCase();
    const weekday = weekdayRaw.endsWith('.') ? weekdayRaw : weekdayRaw ? `${weekdayRaw}.` : '';
    const day = (parts.find((p) => p.type === 'day')?.value ?? '').trim();
    const monthRaw = (parts.find((p) => p.type === 'month')?.value ?? '').replace(/\.$/, '').trim();
    const month = monthRaw ? monthRaw.charAt(0).toUpperCase() + monthRaw.slice(1) : '';

    const timeLabel = new Intl.DateTimeFormat('fr-FR', {
      timeZone: zone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);

    return {
      dateLabel: [weekday, day, month].filter(Boolean).join(' '),
      timeLabel,
    };
  };

  try {
    return formatWithTz(tz);
  } catch {
    return formatWithTz('UTC');
  }
}
