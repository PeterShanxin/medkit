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
  return date.toISOString();
}
export function tryDateTime(value: string): string | null {
  try {
    return parseDateTimeInput(value);
  } catch {
    return null;
  }
}
