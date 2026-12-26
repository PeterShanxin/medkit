import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { showAppNotes } from '../src/application/connected/changes';
import {
  medicationCard,
  medicationCardText,
} from '../src/application/medication-card';
import {
  consultationSummary,
  healthTimeline,
} from '../src/application/queries';
import { assessRecords } from '../src/application/advisor';
import { createDemo } from '../src/application/demo';
import {
  english,
  errorMessage,
  formErrorMessage,
  localizer,
  matchLanguage,
  rule,
  userError,
} from '../src/i18n';
import { catalogs } from '../src/i18n/catalog';
import { emptyState, medicineFields } from '../src/domain/model';
import {
  editList,
  parseDateTimeInput,
  parseNumberInput,
  splitList,
} from '../src/ui/format';
import { fixture, medicineInput, mutate, now } from './fixtures';

const chinese = localizer('zh-CN');
let count = 0;
const id = () => `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}`;

describe('choosing a language', () => {
  it.each([
    [['zh-SG', 'en'], 'zh-CN'],
    [['zh-Hant-HK'], 'zh-CN'],
    [['fr-FR', 'en-GB', 'zh-CN'], 'en'],
    [['fr-FR'], undefined],
    [[], undefined],
  ])('%j gives %s', (tags, language) => {
    expect(matchLanguage(tags)).toBe(language);
  });
});

describe('messages', () => {
  it('leaves braces in a name as the person typed them', () => {
    expect(chinese.tr('cabinet.open', { medicine: '{medicine} $& A' })).toBe(
      '打开“{medicine} $& A”',
    );
  });

  it('names the field that failed a check in a form, in the chosen language', () => {
    const problem = medicineFields.safeParse({
      ...medicineInput,
      name: '',
    }).error;
    expect(chinese.say(formErrorMessage(problem, 'error.notSaved'))).toBe(
      '请填写药品名称。',
    );
    const custom = z
      .string()
      .refine(() => false, rule('error.decimals'))
      .safeParse('').error;
    expect(custom!.issues[0]!.message).toBe(english.tr('error.decimals'));
    expect(chinese.say(formErrorMessage(custom, 'error.notSaved'))).toBe(
      '最多保留三位小数。',
    );
  });

  it('does not describe an unreadable server answer as a form mistake', () => {
    const problem = z.object({ title: z.string() }).safeParse({}).error;
    expect(errorMessage(problem, 'error.refreshFailed')).toEqual({
      key: 'error.refreshFailed',
    });
    expect(
      chinese.say(
        errorMessage(userError('error.sessionEnded'), 'error.refreshFailed'),
      ),
    ).toBe('这次在线连接已结束。');
  });
});

describe('typed values', () => {
  it('accepts what a Chinese keyboard enters', () => {
    expect(splitList('必理痛、Panadol，扑热息痛, ')).toEqual([
      '必理痛',
      'Panadol',
      '扑热息痛',
    ]);
    expect(parseNumberInput('１．５')).toBe(1.5);
    expect(parseNumberInput('10⁶')).toBeNaN();
    expect(parseDateTimeInput('2026-01-02　09：30')).toBe(
      parseDateTimeInput('2026-01-02 09:30'),
    );
  });

  it('does not split a saved entry that the person left alone', () => {
    const saved = ['青霉素，皮试阳性'];
    expect(editList(saved[0]!, saved[0]!, saved)).toBe(saved);
    expect(editList(`${saved[0]}、花生`, saved[0]!, saved)).toEqual([
      '青霉素',
      '皮试阳性',
      '花生',
    ]);
  });
});

describe('Chinese records', () => {
  const { state: initial, dose } = fixture();
  const taken = dose(2);
  let state = mutate(initial, taken);

  it('keeps a plan apart from what was taken in the summary', () => {
    const planned = mutate(initial, {
      type: 'regimen.add',
      id: id(),
      data: {
        medicineId: initial.medicines[0]!.id,
        amount: 1,
        unit: 'tablet',
        instructions: 'Synthetic instructions',
        kind: 'as-needed',
        times: [],
        startOn: '2026-11-01',
        endOn: null,
        source: 'clinician',
        episodeId: null,
      },
    });
    const text = consultationSummary(planned, chinese, now);
    const [plans, doses] = text.split('最近 7 天的用药记录');
    expect(plans).toContain('进行中的计划（只是用药说明，不代表已经用药）');
    expect(plans).toContain('医生提供');
    expect(text).toContain('过敏：未记录');
    expect(doses).not.toContain('Synthetic instructions');
    expect(doses).not.toContain('已用药');
    expect(consultationSummary(state, chinese, now)).toMatch(
      /最近 7 天的用药记录[\s\S]*2 片[\s\S]*已用药/,
    );
  });

  it('shows a corrected dose as voided everywhere', () => {
    const voided = mutate(state, {
      type: 'dose.void',
      id: taken.id,
      reason: 'Wrong day',
      returnStock: true,
    });
    const entry = healthTimeline(voided, chinese).find(
      (item) => item.kind === 'dose',
    )!;
    expect(entry.detail).toBe('2 片 · 已用药 · 已作废');
    expect(consultationSummary(voided, chinese, now)).toContain('已作废');
    const card = medicationCard(
      voided,
      { plan: true, taken: true, home: true, unverified: false, days: 30 },
      chinese,
      now,
    );
    expect(card.taken!.days).toEqual([]);
  });

  it('writes the card in its own language and keeps typed names', () => {
    const card = medicationCard(
      state,
      { plan: true, taken: true, home: true, unverified: false, days: 30 },
      chinese,
      now,
    );
    const text = medicationCardText(card, chinese);
    expect(text).toMatch(/实际用药[\s\S]*2 片[\s\S]*家中药品[\s\S]*8 片/);
    expect(text).toContain('Example medicine');
    expect(text).toContain('500 mg/片');
    expect(text).not.toMatch(/taken|tablet|strength|recorded/i);
  });

  it('has no advice or verdict in place of a missing check', () => {
    const findings = assessRecords(emptyState(id()), chinese, now);
    expect(JSON.stringify(findings)).toContain('还没有记录过敏情况');
    expect(JSON.stringify(findings)).toContain(
      '没有列出问题，不代表药品安全。',
    );
  });

  it('translates only the sentences that MedKit added to a note', () => {
    const note = [
      'Bought in Singapore',
      english.tr('review.classificationReadFrom', {
        classification: 'OTC',
        source: 'GSL mark',
      }),
    ].join('\n');
    expect(showAppNotes(note, english)).toBe(note);
    expect(showAppNotes(note, chinese)).toBe(
      'Bought in Singapore\nAI 助手从标签上读到的是非处方药（未核对）：GSL mark',
    );
  });

  it('writes the sample cabinet in Chinese with the same records', () => {
    const [en, zh] = [english, chinese].map((i18n) => {
      count = 1000;
      return createDemo(id, i18n, now);
    });
    const shape = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(shape)
        : value && typeof value === 'object'
          ? Object.fromEntries(
              Object.entries(value).map(([key, item]) => [key, shape(item)]),
            )
          : typeof value === 'string' && !/^[\d-]{8}/.test(value)
            ? 'text'
            : value;
    expect(shape(zh)).toEqual(shape(en));
    expect(zh!.medicines[0]!.name).toBe('对乙酰氨基酚');
  });
});

describe('Chinese wording', () => {
  const messages = Object.entries(catalogs['zh-CN']).flatMap(
    ([namespace, group]) =>
      Object.entries(group).map(
        ([name, text]) => [`${namespace}.${name}`, text] as const,
      ),
  );
  const matching = (pattern: RegExp) =>
    messages.filter(([, text]) => pattern.test(text)).map(([key]) => key);

  it('follows the glossary', () => {
    expect(matching(/您|大模型|LLM|服用|剂量|痊愈|治愈/)).toEqual([]);
  });

  it('uses Chinese punctuation and spaces around Latin words', () => {
    const han = '\\p{Script=Han}';
    expect(matching(new RegExp(`${han}[,;:!?()]|[,;!?()]${han}`, 'u'))).toEqual(
      [],
    );
    expect(matching(new RegExp(`${han}[A-Za-z]|[A-Za-z]${han}`, 'u'))).toEqual(
      [],
    );
  });
});
