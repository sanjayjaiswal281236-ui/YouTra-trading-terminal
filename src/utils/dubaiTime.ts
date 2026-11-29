export const DUBAI_TIMEZONE = 'Asia/Dubai';

export function formatDubaiTime(
  input: Date | string | number = new Date(),
  options?: { includeSeconds?: boolean; hour12?: boolean; includeZone?: boolean }
): string {
  const includeSeconds = options?.includeSeconds ?? true;
  const hour12 = options?.hour12 ?? true;
  const includeZone = options?.includeZone ?? true;
  try {
    const dt = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(dt.getTime())) return String(input);
    const formatted = dt.toLocaleTimeString('en-US', {
      timeZone: DUBAI_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      ...(includeSeconds ? { second: '2-digit' } : {}),
      hour12,
    });
    return includeZone ? `${formatted} GST` : formatted;
  } catch {
    return '';
  }
}

export function formatDubaiDateTime(
  input: Date | string | number | null | undefined,
  fallback = '—'
): string {
  if (!input) return fallback;
  try {
    const dt = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(dt.getTime())) return fallback;
    const formatted = dt.toLocaleString('en-US', {
      timeZone: DUBAI_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return `${formatted} GST`;
  } catch {
    return fallback;
  }
}

export function formatDubaiAuditDateTime(
  input: Date | string | number | null | undefined,
  fallback = '—'
): string {
  if (input == null || input === '') return fallback;
  try {
    let dt: Date;
    if (input instanceof Date) {
      dt = input;
    } else if (typeof input === 'number') {
      if (!Number.isFinite(input) || input <= 0) return fallback;
      const ms = input < 1e12 ? input * 1000 : input;
      dt = new Date(ms);
    } else {
      const trimmed = String(input).trim();
      if (!trimmed) return fallback;
      if (/^\d+(\.\d+)?$/.test(trimmed)) {
        const n = Number(trimmed);
        if (!Number.isFinite(n) || n <= 0) return fallback;
        dt = new Date(n < 1e12 ? n * 1000 : n);
      } else {
        dt = new Date(trimmed);
      }
    }
    if (Number.isNaN(dt.getTime())) return fallback;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: DUBAI_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).formatToParts(dt);
    const get = (t: string) => parts.find(p => p.type === t)?.value || '';
    const day = get('day');
    const month = get('month');
    const year = get('year');
    const hour = get('hour');
    const minute = get('minute');
    const second = get('second');
    const period = get('dayPeriod').toLowerCase();
    return `${day} ${month} ${year}, ${hour}:${minute}:${second} ${period} GST`;
  } catch {
    return fallback;
  }
}

