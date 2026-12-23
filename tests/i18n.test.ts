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
/** Other server modules answer programs, and take the text for people as message keys. */
const interfaceSources = sources.filter(
  (file) =>
    !file.startsWith('integrations') || file.endsWith('server/consent.ts'),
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
        expect(text.trim() || key.endsWith('Separator'), key).toBeTruthy();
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
    const prefixes = [...code.matchAll(/`([a-z]+\.\w+)\$\{/g)].map(
      (match) => match[1]!,
    );
    // A change description adds the namespace itself: add('medicine', …)
    const descriptions = read('src/application/connected/changes.ts');
    const inDescription = (key: string) => {
      const [namespace, name = ''] = key.split('.');
      return (
        namespace === 'review' &&
        (descriptions.includes(`'${name}'`) ||
          (name.startsWith('title_dose_') &&
            descriptions.includes('`title_dose_$')))
      );
    };
    expect(
      keys.filter(
        (key) =>
          !code.includes(`'${key}'`) &&
          !inDescription(key) &&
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

  it.each<[string, string, number?]>([
    ['<Copy>Hello</Copy>', 'Hello'],
    ['<Copy>你好</Copy>', '你好'],
    ['<Copy>{ready ? "All done" : value}</Copy>', 'All done'],
    ['<Button label="Go" />', 'Go'],
    ['<Button label={`Open ${name}`} />', 'Open'],
    ['<Copy>{`${count} days`}</Copy>', 'days'],
    ['<Copy>{count + " left"}</Copy>', 'left'],
    ['<Copy>{late ? "overdue" : value}</Copy>', 'overdue'],
    ['<Copy>{"OK"}</Copy>', 'OK'],
    ['<Button label={name ?? "none"} />', 'none'],
    ['<Button accessibilityLabel={open && "close"} />', 'close'],
    ['<img alt="card" />', 'card'],
    ['<p aria-label="card" />', 'card'],
    ['const page = `<p class="note">Connect ${name}</p>`', 'Connect'],
    ['throw new Error("failed")', 'failed'],
    ['throw new Error("Enter a quantity.")', 'Enter a quantity.'],
    ['setNotice({ text: "saved" })', 'saved'],
    ['const text = "DELETE all your records"', 'DELETE all your records'],
    [
      '// i18n-exempt: too wide\nfunction show() { return "Your records" }',
      'Your records',
      2,
    ],
    ['const options = [{ value: "a", label: "mild" }]', 'mild'],
  ])('is found in %s', (code, text, line = 1) => {
    expect(findHardcodedText('sample.tsx', code)).toEqual([
      { file: 'sample.tsx', line, text },
    ]);
  });

  it.each([
    '<Copy>{tr("today.title")}</Copy>',
    '<Copy>medkit</Copy>',
    'const page = `<p>medkit</p><h1 class="title">${title}</h1>`',
    '<Copy>{status === "open" ? value : null}</Copy>',
    'db.prepare("DELETE FROM entries WHERE namespace = ?")',
    '<View style={{ flexDirection: "row" }} />',
    'import x from "./Some File"',
    '// i18n-exempt: a programming error\nthrow new Error("Provider is missing.")',
  ])('is not reported for %s', (code) => {
    expect(findHardcodedText('sample.tsx', code)).toEqual([]);
  });
});
