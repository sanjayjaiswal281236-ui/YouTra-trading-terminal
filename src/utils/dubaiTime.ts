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
