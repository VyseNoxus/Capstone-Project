/**
 * YYYY-MM-DD for a date in the browser's local timezone.
 *
 * Do not use `date.toISOString().split('T')[0]` for calendar cells: toISOString converts to UTC,
 * so east of UTC (e.g. Singapore, UTC+8) local midnight becomes the previous day.
 */
export const toLocalDateKey = (date: Date): string => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

/** The date part of an API date value ("2026-12-04" or "2026-12-04T00:00:00.000Z"). */
export const apiDateKey = (value?: string | null): string => (value || '').split('T')[0];
