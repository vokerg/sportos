const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP_IN_TEXT = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z\b|[+-]\d{2}:\d{2}\b)/g;
const DATE_IN_TEXT = /\b\d{4}-\d{2}-\d{2}\b/g;
const DATE_PARTS = { day: '2-digit', month: '2-digit', year: 'numeric' } as const;
const LOCAL_DATE = new Intl.DateTimeFormat('en-GB', DATE_PARTS);
function dateParts(date: Date, zone?: string): string {
  const format = zone ? new Intl.DateTimeFormat('en-GB', {...DATE_PARTS, timeZone: zone}) : LOCAL_DATE;
  const parts = format.formatToParts(date);
  return ['day', 'month', 'year'].map(kind =>
    (parts.find(part => part.type === kind)?.value ?? '').padStart(kind === 'year' ? 4 : 2, '0')).join('-');
}
/** Calendar dates retain their day regardless of the viewer's time zone. */
export function formatDate(value: string | null | undefined, fallback = 'Not available'): string {
  if (!value?.trim()) return fallback;
  const day = value.trim(), parsed = new Date(day);
  if (!Number.isFinite(parsed.valueOf())) return value;
  return ISO_DATE.test(day)
    ? parsed.toISOString().slice(0, 10) === day ? day.split('-').reverse().join('-') : value
    : dateParts(parsed);
}
export function formatDateTime(value: string | null | undefined, fallback = 'Not available', zone?: string): string {
  if (!value?.trim()) return fallback;
  if (ISO_DATE.test(value.trim())) return formatDate(value, fallback);
  const instant = new Date(value);
  if (!Number.isFinite(instant.valueOf())) return value;
  try {
    return `${dateParts(instant, zone)}, ${instant.toLocaleTimeString(undefined, {timeStyle:'medium',timeZone:zone})}`;
  } catch { return value; }
}
export function formatTime(value: string | null | undefined): string {
  if (!value?.trim()) return '';
  const instant = new Date(value);
  return Number.isFinite(instant.valueOf()) ? instant.toLocaleTimeString(undefined, {timeStyle:'medium'}) : '';
}
export function formatDateText(value: string): string {
  return value.replace(TIMESTAMP_IN_TEXT, item => formatDateTime(item)).replace(DATE_IN_TEXT, item => formatDate(item));
}
