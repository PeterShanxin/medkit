import { dateSchema, localDate } from '../domain/model';
import { userError } from '../i18n';

/** Splits a typed list. Chinese keyboards enter ， and 、 instead of a comma. */
export function splitList(value: string): string[] {
  return value
    .split(/[,，、]/)
    .map((item) => item.trim())
    .filter(Boolean);
}
/** Keeps saved entries as they are when the person did not change the text. */
export function editList(text: string, shown: string, saved: string[]) {
  return text === shown ? saved : splitList(text);
}
/** Chinese keyboards can enter full-width digits, colons and spaces. */
export function plainInput(value: string): string {
  return value
    .replace(/[\uFF01-\uFF5E]/g, (character) =>
      String.fromCharCode(character.charCodeAt(0) - 0xfee0),
    )
    .replaceAll('\u3000', ' ')
    .trim();
}
export const parseNumberInput = (value: string) => Number(plainInput(value));

export function formatDateTimeInput(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function parseDateTimeInput(typed: string): string {
  const value = plainInput(typed);
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value))
    throw userError('error.dateTimeFormat');
  const date = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(date.getTime()) || formatDateTimeInput(date) !== value)
    throw userError('error.dateTimeInvalid');
  return latestReading(date, value).toISOString();
}
/** A clock that goes back shows some times twice. This takes the last one that has passed. */
function latestReading(first: Date, value: string): Date {
  const day = 24 * 60 * 60_000;
  const offset = (time: number) => new Date(time).getTimezoneOffset();
  const back = offset(first.getTime() + day) - offset(first.getTime() - day);
  if (back <= 0) return first;
  const second = new Date(first.getTime() + back * 60_000);
  return formatDateTimeInput(second) === value && second.getTime() <= Date.now()
    ? second
    : first;
}
/**
 * The person's own date decides. A server cannot know it and only refuses a date that has
 * not begun anywhere. A saved date stays valid after a flight to an earlier time zone.
 */
export function parseAcquiredOn(typed: string, saved?: string | null) {
  const value = plainInput(typed) || null;
  if (
    value &&
    value !== saved &&
    dateSchema.safeParse(value).success &&
    value > localDate()
  )
    throw userError('error.acquiredInFuture');
  return value;
}
export function tryDateTime(value: string): string | null {
  try {
    return parseDateTimeInput(value);
  } catch {
    return null;
  }
}
