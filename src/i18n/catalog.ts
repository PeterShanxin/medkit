import * as en from './en';

/** English is the source catalog. Every other language must match its keys. */
export type English = typeof en;
type Namespace = keyof English;
export type MessageKey = {
  [N in Namespace]: `${N}.${keyof English[N] & string}`;
}[Namespace];

type Entry<K extends MessageKey> = K extends `${infer N}.${infer M}`
  ? N extends Namespace
    ? M extends keyof English[N]
      ? English[N][M]
      : never
    : never
  : never;
type Text<E> = E extends { one: infer One; other: infer Other }
  ? One | Other
  : E;
type Names<T> = T extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Names<Rest>
  : never;
/** A value may itself be a message, such as the name of a form field. */
export type ParamValue = string | number | { key: MessageKey };
export type Params = Record<string, ParamValue>;
/** Placeholder names of a message, read from its English text. */
export type ParamsOf<K extends MessageKey> = Record<
  Names<Text<Entry<K>>>,
  ParamValue
>;
export type ParamArgs<K extends MessageKey> = [keyof ParamsOf<K>] extends [
  never,
]
  ? []
  : [params: ParamsOf<K>];

/** English messages with a `count` may differ for one item. */
export type MessageText = string | { one: string; other: string };
export type Translation = {
  [N in Namespace]: { [M in keyof English[N]]: MessageText };
};

export const catalogs = { en } satisfies Record<string, Translation>;
export type Language = keyof typeof catalogs;
export const languages = Object.keys(catalogs) as Language[];

export function messageText(language: Language, key: MessageKey): MessageText {
  const [namespace, name] = key.split('.') as [Namespace, never];
  return (catalogs[language] as Translation)[namespace][name];
}

/** Checks a key that came from outside, such as a server response. */
export function isMessageKey(value: string): value is MessageKey {
  const [namespace = '', name = '', ...rest] = value.split('.');
  return (
    !rest.length &&
    Object.hasOwn(en, namespace) &&
    Object.hasOwn(en[namespace as Namespace], name)
  );
}

export function placeholders(text: MessageText): string[] {
  const texts = typeof text === 'string' ? [text] : [text.one, text.other];
  return [
    ...new Set(
      texts.flatMap((value) =>
        [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!),
      ),
    ),
  ].sort();
}
