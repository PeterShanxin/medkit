import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  catalogs,
  languages,
  messageText,
  placeholders,
  type Language,
  type MessageKey,
} from '../src/i18n/catalog';
import { findHardcodedText } from './hardcoded-text';

const root = path.resolve(import.meta.dirname, '..');
const sources = [
  'app',
  'src/ui',
  'src/application',
  'src/domain',
  'src/storage',
  'integrations/server',
  'integrations/cloudflare/worker.ts',
].flatMap((entry) =>
  /\.tsx?$/.test(entry)
    ? [entry]
    : readdirSync(path.join(root, entry), { recursive: true })
        .map((name) => path.join(entry, String(name)))
        .filter((name) => /\.tsx?$/.test(name)),
);
/** Server modules take message keys by type; the rendered page is tested with the server. */
const interfaceSources = sources.filter(
  (file) => !file.startsWith('integrations'),
);
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const keysOf = (language: Language) =>
  Object.entries(catalogs[language]).flatMap(([namespace, messages]) =>
    Object.keys(messages).map((name) => `${namespace}.${name}` as MessageKey),
  );

describe('message catalogs', () => {
  const keys = keysOf('en');

  it.each(languages)(
    '%s has every message and its placeholders',
    (language) => {
      expect(keysOf(language).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        const text = messageText(language, key);
        for (const value of typeof text === 'string'
          ? [text]
          : [text.one, text.other])
          expect(value.trim() || key.endsWith('Separator'), key).toBeTruthy();
        expect({ key, names: placeholders(text) }).toEqual({
          key,
          names: placeholders(messageText('en', key)),
        });
      }
    },
  );

  it('has no message that the code never uses', () => {
    const code =
      sources.map(read).join('\n') +
      read('src/i18n/errors.ts') +
      read('src/i18n/localizer.ts');
    // `records.outcome_${value}` uses every message that starts with records.outcome_
    const prefixes = [...code.matchAll(/`([a-z]+\.\w*)\$\{/g)].map(
      (match) => match[1]!,
    );
    expect(
      keys.filter(
        (key) =>
          !code.includes(`'${key}'`) &&
          !prefixes.some((prefix) => key.startsWith(prefix)),
      ),
    ).toEqual([]);
  });
});

describe('hard-coded text', () => {
  it('is not in the app', () => {
    expect(
      interfaceSources.flatMap((file) => findHardcodedText(file, read(file))),
    ).toEqual([]);
  });

  it.each([
    ['<Copy>Hello</Copy>', 'Hello'],
    ['<Copy>你好</Copy>', '你好'],
    ['<Copy>{ready ? "All done" : value}</Copy>', 'All done'],
    ['<Button label="Go" />', 'Go'],
    ['<Button label={`Open ${name}`} />', 'Open'],
    ['throw new Error("Enter a quantity.")', 'Enter a quantity.'],
    ['const options = [{ value: "a", label: "mild" }]', 'mild'],
  ])('is found in %s', (code, text) => {
    expect(findHardcodedText('sample.tsx', code)).toEqual([
      { file: 'sample.tsx', line: 1, text },
    ]);
  });

  it.each([
    '<Copy>{tr("today.title")}</Copy>',
    '<Copy>medkit</Copy>',
    '<View style={{ flexDirection: "row" }} />',
    'import x from "./Some File"',
    '// i18n-exempt: a programming error\nthrow new Error("Provider is missing.")',
  ])('is not reported for %s', (code) => {
    expect(findHardcodedText('sample.tsx', code)).toEqual([]);
  });
});
