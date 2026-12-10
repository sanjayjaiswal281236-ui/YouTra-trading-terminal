export const DUBAI_TIMEZONE = 'Asia/Dubai';

/**
 * Safely parses any date input (Date, number in ms/seconds, or string) strictly treating
 * broker timestamps that lack an explicit timezone offset as UTC, preventing client/browser
 * local timezone drift.
 */
export function parseUtcDate(input: Date | string | number | null | undefined): Date | null {
  if (input == null || input === '') return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return null;
    const ms = input < 1e12 ? input * 1000 : input;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const trimmed = String(input).trim();
  if (!trimmed) return null;

  // Numeric string timestamp
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n <= 0) return null;
    const ms = n < 1e12 ? n * 1000 : n;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // ISO / SQL date string (e.g. "2026-12-10 10:06:08" or "2026-12-10T10:06:08")
  // If no timezone suffix (Z or +/-HH:MM) is present, treat strictly as UTC by appending 'Z'
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    let normalized = trimmed.replace(' ', 'T');
    const hasTz = /([Zz]|[+-]\d{2}(:?\d{2})?)$/.test(normalized);
    if (!hasTz) {
      normalized = `${normalized}Z`;
    }
    const d = new Date(normalized);
    if (!Number.isNaN(d.getTime())) return d;
  }

  const fallbackDate = new Date(trimmed);
  return Number.isNaN(fallbackDate.getTime()) ? null : fallbackDate;
}

/**
 * Returns a standardized UTC ISO 8601 string, or empty string if input is invalid.
 */
export function toUtcIsoString(input: Date | string | number | null | undefined): string {
  const d = parseUtcDate(input);
  return d ? d.toISOString() : '';
}

export function formatDubaiTime(
  input: Date | string | number | null | undefined = new Date(),
  options?: { includeSeconds?: boolean; hour12?: boolean; includeZone?: boolean }
): string {
  const includeSeconds = options?.includeSeconds ?? true;
  const hour12 = options?.hour12 ?? true;
  const includeZone = options?.includeZone ?? true;
  try {
    const dt = parseUtcDate(input) ?? new Date();
    if (Number.isNaN(dt.getTime())) return String(input ?? '');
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
    const dt = parseUtcDate(input);
    if (!dt || Number.isNaN(dt.getTime())) return fallback;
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
    const dt = parseUtcDate(input);
    if (!dt || Number.isNaN(dt.getTime())) return fallback;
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
