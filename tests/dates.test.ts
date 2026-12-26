import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activeMedications,
  inventoryAlerts,
  medicineStock,
} from '../src/application/queries';
import { medicationCard } from '../src/application/medication-card';
import { dateSchema, localDate, type State } from '../src/domain/model';
import { english } from '../src/i18n';
import {
  formatDateTimeInput,
  parseAcquiredOn,
  parseDateTimeInput,
} from '../src/ui/format';
import { fixture, mutate } from './fixtures';
import { useZone, withZone, zones } from './zones';

/** 24 December, 07:30 in Singapore. It is still 23 December in UTC. */
const earlyMorning = '2026-12-23T23:30:00.000Z';
const hour = 60 * 60_000;

function addBatch(acquiredOn: string | null, at: string) {
  const f = fixture();
  const id = randomUUID();
  const state = mutate(
    f.state,
    {
      type: 'batch.add',
      id,
      data: {
        medicineId: f.medicineId,
        quantity: 8,
        expiresOn: null,
        acquiredOn,
        location: '',
        lowStockAt: 0,
      },
    },
    at,
  );
  return { state, id };
}
function withPlan(state: State, startOn: string, endOn: string | null) {
  return mutate(state, {
    type: 'regimen.add',
    id: randomUUID(),
    data: {
      medicineId: state.medicines[0]!.id,
      amount: 1,
      unit: 'tablet',
      instructions: 'Synthetic plan',
      kind: 'as-needed',
      times: [],
      startOn,
      endOn,
      source: 'user',
      episodeId: null,
    },
  });
}
afterEach(() => vi.useRealTimers());
const setClock = (at: string) =>
  vi.useFakeTimers({ now: Date.parse(at), toFake: ['Date'] });

describe('a server in UTC', () => {
  withZone('UTC');
  it('saves a batch acquired today, at every hour in every time zone', () => {
    for (const zone of zones) {
      const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: zone });
      for (let hours = 0; hours < 48; hours++) {
        const at = Date.parse(earlyMorning) + hours * hour;
        const today = calendar.format(at);
        expect(
          addBatch(today, new Date(at).toISOString()).state.batches.at(-1)!
            .acquiredOn,
        ).toBe(today);
      }
    }
  });
  it('refuses a date that has not begun anywhere', () => {
    expect(() => addBatch('2026-12-25', earlyMorning)).toThrow(
      'acquisition date cannot be in the future',
    );
    // 25 December begins on Kiritimati at 10:00 UTC.
    const before = '2026-12-24T09:59:59.999Z';
    expect(() => addBatch('2026-12-25', before)).toThrow('future');
    addBatch('2026-12-25', '2026-12-24T10:00:00.000Z');
  });
  it('applies the same rule to a changed batch', () => {
    const { state, id } = addBatch(null, earlyMorning);
    const edit = (acquiredOn: string) =>
      mutate(
        state,
        {
          type: 'batch.update',
          id,
          data: { acquiredOn, expiresOn: null, location: '', lowStockAt: 0 },
        },
        earlyMorning,
      );
    expect(edit('2026-12-24').batches.at(-1)!.acquiredOn).toBe('2026-12-24');
    expect(() => edit('2026-12-25')).toThrow('future');
  });
});

describe.each(zones)('a device in %s', (zone) => {
  withZone(zone);
  it("goes by the person's own date for a new acquisition date", () => {
    for (let hours = 0; hours < 24; hours++) {
      const at = Date.parse(earlyMorning) + hours * hour;
      setClock(new Date(at).toISOString());
      const today = localDate();
      const tomorrow = localDate(new Date(at + 24 * hour));
      expect(parseAcquiredOn(today)).toBe(today);
      expect(() => parseAcquiredOn(tomorrow)).toThrow('future');
      expect(parseAcquiredOn('')).toBeNull();
    }
  });
  it('counts a medicine and a plan until the end of their last day', () => {
    const f = fixture();
    const state = withPlan(f.state, '2026-12-30', '2027-01-01');
    const at = (text: string) => localDate(new Date(text));
    const cases = [
      ['2026-12-29T23:59:59', 0, 10],
      ['2026-12-30T00:00:00', 1, 10],
      ['2027-01-01T23:59:59', 1, 10],
      ['2027-01-02T00:00:00', 0, 0],
    ] as const;
    for (const [time, plans, available] of cases) {
      expect(activeMedications(state, at(time))).toHaveLength(plans);
      expect(medicineStock(state, f.medicineId, at(time)).available).toBe(
        available,
      );
      expect(
        inventoryAlerts(state, english, at(time)).some(
          (alert) => alert.kind === 'expired',
        ),
      ).toBe(!available);
    }
  });
  it('shows a saved date as that same day', () => {
    for (const date of ['2026-12-24', '2026-11-01', '2027-03-14', '2028-02-29'])
      expect(localDate(new Date(`${date}T12:00:00`))).toBe(date);
    expect(english.date('2028-02-29')).toMatch(/29/);
  });
  it('covers whole days on the medication card, also over 29 February', () => {
    const f = fixture();
    const noon = new Date('2028-03-02T12:00:00').toISOString();
    let state = f.state;
    for (const time of ['2028-02-28T23:59:00', '2028-02-29T00:00:00']) {
      const dose = f.dose(1);
      dose.data.at = new Date(time).toISOString();
      state = mutate(state, dose, noon);
    }
    const card = medicationCard(
      state,
      { plan: true, taken: true, home: false, unverified: false, days: 3 },
      english,
      noon,
    );
    expect(card.taken!.days.map((day) => day.date)).toEqual(['29 Feb 2028']);
  });
  it('reads a typed time back as the same time', () => {
    setClock('2028-03-02T12:00:00.000Z');
    for (const typed of ['2026-12-24 07:30', '2028-02-29 23:59'])
      expect(formatDateTimeInput(new Date(parseDateTimeInput(typed)))).toBe(
        typed,
      );
    expect(() => parseDateTimeInput('2027-02-29 08:00')).toThrow('valid');
  });
});

describe('travel and daylight saving time', () => {
  withZone('America/Los_Angeles');
  it('keeps an acquisition date that was saved before a flight', () => {
    useZone('Asia/Singapore');
    setClock(earlyMorning);
    const saved = parseAcquiredOn(localDate());
    expect(saved).toBe('2026-12-24');
    useZone('America/Los_Angeles');
    expect(localDate()).toBe('2026-12-23');
    // The person edits only the location of this batch.
    expect(parseAcquiredOn('2026-12-24', saved)).toBe('2026-12-24');
    expect(() => parseAcquiredOn('2026-12-24', null)).toThrow('future');
  });
  it('records a dose now when the clock shows this time again', () => {
    useZone('America/Los_Angeles');
    // Clocks went back at 09:00 UTC, so 01:30 comes twice.
    const first = '2026-11-01T08:30:00.000Z';
    const second = '2026-11-01T09:30:00.000Z';
    for (const now of [first, second]) {
      setClock(now);
      expect(formatDateTimeInput()).toBe('2026-11-01 01:30');
      expect(parseDateTimeInput(formatDateTimeInput())).toBe(now);
    }
    // Times around the change have one meaning.
    expect(parseDateTimeInput('2026-11-01 00:30')).toBe(
      '2026-11-01T07:30:00.000Z',
    );
    expect(parseDateTimeInput('2026-11-01 02:30')).toBe(
      '2026-11-01T10:30:00.000Z',
    );
  });
  it('refuses a time that the clock skipped', () => {
    useZone('America/Los_Angeles');
    setClock('2027-03-14T20:00:00.000Z');
    expect(() => parseDateTimeInput('2027-03-14 02:30')).toThrow('valid');
    expect(parseDateTimeInput('2027-03-14 03:00')).toBe(
      '2027-03-14T10:00:00.000Z',
    );
  });
  it('handles a change of half an hour', () => {
    useZone('Australia/Lord_Howe');
    setClock('2027-04-03T15:15:00.000Z');
    expect(formatDateTimeInput()).toBe('2027-04-04 01:45');
    expect(parseDateTimeInput('2027-04-04 01:45')).toBe(
      '2027-04-03T15:15:00.000Z',
    );
  });
});

it('accepts 29 February only in a leap year', () => {
  expect(dateSchema.safeParse('2028-02-29').success).toBe(true);
  for (const date of ['2027-02-29', '2100-02-29', '2028-02-30'])
    expect(dateSchema.safeParse(date).success).toBe(false);
});
