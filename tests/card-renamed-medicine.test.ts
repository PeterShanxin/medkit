import { randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { drawCard } from '../src/ui/card/draw.web';
import {
  medicationCard,
  medicationCardText,
} from '../src/application/medication-card';
import { comparePlans, planOf } from '../src/application/plans';
import { localDate } from '../src/domain/model';
import { localizer } from '../src/i18n';
import { fixture, medicineInput, mutate, now } from './fixtures';

vi.mock('../src/ui/theme', () => ({
  fonts: {},
  canvasFont: () => '14px sans-serif',
}));
afterEach(() => vi.unstubAllGlobals());

// PDF pages contain images. Read the lines drawn onto the image before JPEG encoding.
async function drawnLines(...args: Parameters<typeof drawCard>) {
  const lines: string[] = [];
  const context = {
    measureText: (text: string) => ({ width: text.length * 12 }),
    fillText: (text: string) => lines.push(text),
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    stroke: vi.fn(),
  };
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => context,
      toDataURL: () => 'data:image/jpeg;base64,AA==',
    }),
  });
  await drawCard(...args);
  return lines.join('').replace(/\s/g, '');
}

it.each(['en', 'zh-CN'] as const)(
  'names the medicine shown in the review of a future change on the %s card',
  async (language) => {
    const i18n = localizer(language);
    const name =
      language === 'en'
        ? 'Example long label '.repeat(9).trim()
        : '示例新药品名称'.repeat(25);
    const genericName =
      language === 'en'
        ? 'Example generic name '.repeat(9).trim()
        : '示例通用名称'.repeat(28);
    const { state, medicineId } = fixture();
    const id = randomUUID();
    const data = {
      medicineId,
      amount: 1,
      unit: 'tablet' as const,
      kind: 'scheduled' as const,
      times: ['08:00'],
      instructions: 'With water',
      startOn: '2026-11-01',
      endOn: null,
      source: 'user' as const,
      episodeId: null,
    };
    const initial = mutate(state, { type: 'regimen.add', id, data });
    const renamed = mutate(initial, {
      type: 'medicine.save',
      id: medicineId,
      data: { ...medicineInput, name, genericName },
    });
    const { current, seen } = planOf(renamed, id, localDate(now))!;
    const next = { ...data, amount: 2, startOn: '2026-11-20' };
    const review = comparePlans(
      renamed,
      current,
      { ...next, medicine: renamed.medicines[0]! },
      i18n,
    );
    expect(review.find((row) => row.field === 'medicine')).toMatchObject({
      changed: true,
      after: name,
    });
    const saved = mutate(renamed, {
      type: 'regimen.change',
      id: randomUUID(),
      replaces: id,
      seen,
      started: true,
      data: next,
    });
    const options = { plan: true, taken: false, home: false, days: 30 };
    const card = medicationCard(saved, options, i18n, now);
    expect(card.plan!.plans[0]!.upcoming).not.toBeNull();
    const label = i18n.tr('card.nameWithGeneric', { name, genericName });
    expect.soft(medicationCardText(card, i18n)).toContain(label);
    expect(await drawnLines(card, i18n)).toContain(label.replace(/\s/g, ''));
    expect(card.plan!.plans[0]!.upcoming!.details).toContain(label);
  },
);
