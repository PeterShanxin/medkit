import {
  languages,
  messageText,
  placeholders,
  type Language,
  type MessageKey,
  type ParamArgs,
  type Params,
} from './catalog';
import type { Unit } from '../domain/model';

/** A message kept in state, so it follows a later language change. */
export type Message =
  | { key: MessageKey; params?: Params }
  /** Text without a translation, such as an error from an older server. */
  | { text: string };

export function message<K extends MessageKey>(
  key: K,
  ...[params]: ParamArgs<K>
): Message {
  return { key, ...(params && { params }) };
}

export interface Localizer {
  language: Language;
  /** Undefined follows the device, when the device uses the same language. */
  locale: string | undefined;
  tr<K extends MessageKey>(key: K, ...params: ParamArgs<K>): string;
  /** Several messages become one text, sentence after sentence. */
  say(message: Message | Message[]): string;
  unit(unit: Unit): string;
  quantity(amount: number, unit: Unit): string;
  list(items: string[]): string;
  date(value: string | Date): string;
  time(value: string | Date): string;
  dateTime(value: string | Date, options?: Intl.DateTimeFormatOptions): string;
  format(value: Date, options: Intl.DateTimeFormatOptions): string;
}

function render(
  language: Language,
  key: MessageKey,
  params: Params = {},
): string {
  const entry = messageText(language, key);
  const text =
    typeof entry === 'string'
      ? entry
      : params.count === 1
        ? entry.one
        : entry.other;
  // One pass over the message, so braces inside a person's own text stay as typed.
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    if (!Object.hasOwn(params, name)) return placeholder;
    const value = params[name]!;
    return typeof value === 'object'
      ? render(language, value.key)
      : String(value);
  });
}

/** A date without a time means that day everywhere, so it is read as local noon. */
const toDate = (value: string | Date) =>
  typeof value === 'string' && value.length === 10
    ? new Date(`${value}T12:00:00`)
    : new Date(value);

function deviceLocale(): string | undefined {
  const device = Intl.DateTimeFormat().resolvedOptions().locale;
  return device.toLowerCase().startsWith('en') ? undefined : 'en-GB';
}

function createLocalizer(language: Language): Localizer {
  const locale = deviceLocale();
  const tr = (key: MessageKey, params?: Params) =>
    render(language, key, params);
  const unit = (value: Unit) => tr(`common.unit_${value}`);
  return {
    language,
    locale,
    tr: tr as Localizer['tr'],
    say: (value) =>
      (Array.isArray(value) ? value : [value])
        .map((item) => ('text' in item ? item.text : tr(item.key, item.params)))
        .join(tr('common.sentenceSeparator')),
    unit,
    quantity: (amount, value) =>
      tr('common.quantity', { amount, unit: unit(value) }),
    list: (items) => items.join(tr('common.listSeparator')),
    date: (value) =>
      toDate(value).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    time: (value) =>
      toDate(value).toLocaleTimeString(locale, {
        hour: 'numeric',
        minute: '2-digit',
      }),
    dateTime: (value, options) => toDate(value).toLocaleString(locale, options),
    format: (value, options) => value.toLocaleDateString(locale, options),
  };
}

const localizers = new Map<Language, Localizer>();
export function localizer(language: Language): Localizer {
  const existing = localizers.get(language);
  if (existing) return existing;
  const created = createLocalizer(language);
  localizers.set(language, created);
  return created;
}

/** Picks the first supported language from tags such as `zh-SG` or `en-GB`. */
export function matchLanguage(tags: readonly string[]): Language | undefined {
  for (const tag of tags) {
    const primary = tag.toLowerCase().split('-')[0];
    const match = languages.find((item) => item.split('-')[0] === primary);
    if (match) return match;
  }
  return undefined;
}

/** The language of MCP output, logs and stored records. */
export const english = localizer('en');

/** True when a message from outside has every value its text needs. */
export function hasParams(key: MessageKey, params: Params = {}): boolean {
  return placeholders(messageText('en', key)).every((name) =>
    Object.hasOwn(params, name),
  );
}
