import { userError } from '../i18n';

/** Splits a typed list. Chinese keyboards enter ， and 、 instead of a comma. */
export function splitList(value: string): string[] {
  return value
    .split(/[,，、]/)
    .map((item) => item.trim())
    .filter(Boolean);
}
export function formatDateTimeInput(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function parseDateTimeInput(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value))
    throw userError('error.dateTimeFormat');
  const date = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(date.getTime()) || formatDateTimeInput(date) !== value)
    throw userError('error.dateTimeInvalid');
  return date.toISOString();
}
export function tryDateTime(value: string): string | null {
  try {
    return parseDateTimeInput(value);
  } catch {
    return null;
  }
}
