import { randomUUID } from 'node:crypto';
import { createElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { localizer } from '../src/i18n';
import { parseDateTimeInput } from '../src/ui/format';
import { TodayScreen } from '../src/ui/screens/TodayScreen';
import { fixture, mutate } from './fixtures';
import { withZone } from './zones';

withZone('Asia/Shanghai');

// Render the actual Today screen with plain HTML in place of native views.
const container = vi.hoisted(
  () =>
    ({ children }: { children: ReactNode }) =>
      children,
);
vi.mock('react-native', () => ({ View: container }));
vi.mock('expo-router', () => ({ Link: container, router: {} }));
vi.mock('lucide-react-native', () => ({
  ArrowRight: 'i',
  ArrowUpRight: 'i',
  Check: 'i',
  CirclePlus: 'i',
  Pill: 'i',
  Plus: 'i',
  Sprout: 'i',
}));
vi.mock('../src/ui/interaction', () => ({ Pressable: container }));
vi.mock('../src/ui/components', () => ({
  Button: () => null,
  Copy: container,
  Empty: container,
  Panel: container,
  SectionTitle: container,
}));
vi.mock('../src/ui/Shell', () => ({ PageHeading: container }));
vi.mock('../src/ui/InstallTip', () => ({ InstallTip: () => null }));
vi.mock('../src/ui/Timeline', () => ({ Timeline: () => null }));
vi.mock('../src/ui/RecordedToday', () => ({ RecordedToday: () => null }));
vi.mock('../src/ui/forms/DoseForm', () => ({}));
vi.mock('../src/ui/forms/EpisodeForm', () => ({}));
vi.mock('../src/ui/forms/MedicineForm', () => ({}));
vi.mock('../src/ui/theme', () => ({
  useTheme: () => ({ width: 390, compact: true }),
}));
vi.mock('../src/ui/language', () => ({ useI18n: () => localizer('zh-CN') }));
const records = vi.hoisted(() => vi.fn());
vi.mock('../src/ui/store', () => ({ useRecords: records }));

it('shows the latest symptom on Today after an earlier observation is added', () => {
  const episodeId = randomUUID();
  const onsetAt = parseDateTimeInput('2026-11-09 08:00');
  let state = mutate(fixture().state, {
    type: 'episode.add',
    id: episodeId,
    data: { title: 'Test episode', onsetAt, notes: '' },
  });
  for (const [time, severity] of [
    ['08:00', 'mild'],
    ['14:00', 'severe'],
    ['14:00', 'mild'],
    ['10:00', 'severe'],
  ] as const) {
    state = mutate(state, {
      type: 'observation.add',
      id: randomUUID(),
      data: {
        episodeId,
        at: parseDateTimeInput('2026-11-09 ' + time),
        symptom: '头痛',
        severity,
        notes: '',
      },
    });
  }
  records.mockReturnValue({ state, mode: 'personal' });
  const { renderToStaticMarkup } = require('react-dom/server');
  const html: string = renderToStaticMarkup(createElement(TodayScreen));
  expect(html.match(/头痛 · (轻度|重度)/)?.[0]).toBe('头痛 · 轻度');
});
