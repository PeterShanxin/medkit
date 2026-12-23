import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { imagePdf } from '../src/application/image-pdf';
import {
  medicationCard,
  medicationCardText,
} from '../src/application/medication-card';
import { english } from '../src/i18n';
import { createDemo } from '../src/application/demo';
import type { State } from '../src/domain/model';
import { fixture, medicineInput, mutate, now } from './fixtures';

const everything = { taken: true, home: true, days: 30 };
const daysAgo = (days: number) =>
  new Date(Date.parse(now) - days * 86_400_000).toISOString();

function addMedicine(
  state: State,
  data: Partial<typeof medicineInput>,
  batches: { quantity: number; expiresOn: string | null }[],
) {
  const medicineId = randomUUID();
  state = mutate(state, {
    type: 'medicine.save',
    id: medicineId,
    data: { ...medicineInput, ...data },
  });
  for (const batch of batches)
    state = mutate(state, {
      type: 'batch.add',
      id: randomUUID(),
      data: {
        medicineId,
        acquiredOn: null,
        location: '',
        lowStockAt: 0,
        ...batch,
      },
    });
  return { state, medicineId };
}
const takenNames = (card: ReturnType<typeof medicationCard>) =>
  card.taken!.days.flatMap((day) => day.doses.map((dose) => dose.name));

describe('medication card', () => {
  it('lists only recorded doses as taken and keeps unused stock at home', () => {
    const { state: initial, dose } = fixture();
    const { state } = addMedicine(
      mutate(initial, dose()),
      { name: 'Unused medicine' },
      [{ quantity: 6, expiresOn: '2027-01-01' }],
    );
    const card = medicationCard(state, everything, english, now);
    expect(takenNames(card)).toEqual(['Example medicine']);
    expect(card.taken!.days[0]!.doses[0]).toMatchObject({
      strengths: ['Paracetamol, 500 mg per tablet'],
      amount: '1 tablet',
      checked: true,
    });
    expect(card.home!.map((item) => [item.name, item.amount])).toEqual([
      ['Example medicine', '9 tablets'],
      ['Unused medicine', '6 tablets'],
    ]);
  });

  it('leaves out skipped, missed and corrected doses', () => {
    const { state: initial, medicineId, dose } = fixture();
    const regimenId = randomUUID();
    let state = mutate(initial, {
      type: 'regimen.add',
      id: regimenId,
      data: {
        medicineId,
        amount: 1,
        unit: 'tablet',
        instructions: 'Synthetic test instruction',
        kind: 'scheduled',
        times: ['08:00', '20:00'],
        startOn: '2026-11-01',
        endOn: null,
        source: 'user',
        episodeId: null,
      },
    });
    for (const outcome of ['skipped', 'missed'] as const) {
      const command = dose();
      state = mutate(state, {
        ...command,
        data: {
          ...command.data,
          outcome,
          regimenId,
          batchId: null,
          deductStock: false,
        },
      });
    }
    const corrected = dose();
    state = mutate(state, corrected);
    state = mutate(state, {
      type: 'dose.void',
      id: corrected.id,
      reason: 'Recorded twice',
      returnStock: true,
    });
    expect(takenNames(medicationCard(state, everything, english, now))).toEqual(
      [],
    );
    expect(
      medicationCardText(
        medicationCard(state, everything, english, now),
        english,
      ),
    ).toContain('No doses recorded in this period.');
  });

  it('applies the period by calendar day, newest first', () => {
    const { state: initial, dose } = fixture();
    let state = initial;
    for (const age of [6, 0, 7]) {
      const command = dose(age + 1);
      state = mutate(state, {
        ...command,
        data: {
          ...command.data,
          at: daysAgo(age),
          batchId: null,
          deductStock: false,
        },
      });
    }
    const amounts = (days: number) =>
      medicationCard(
        state,
        { ...everything, days },
        english,
        now,
      ).taken!.days.flatMap((day) => day.doses.map((item) => item.amount));
    expect(amounts(7)).toEqual(['1 tablet', '7 tablets']);
    expect(amounts(30)).toEqual(['1 tablet', '7 tablets', '8 tablets']);
  });

  it('marks unknown strength, unchecked labels and expiry problems', () => {
    const { state: initial } = fixture();
    const { state } = addMedicine(
      initial,
      {
        name: 'Aged medicine',
        ingredients: [
          { name: 'Paracetamol', amount: null, unit: 'mg', per: 1 },
        ],
        labelChecked: false,
      },
      [
        { quantity: 4, expiresOn: '2020-01-01' },
        { quantity: 1, expiresOn: null },
      ],
    );
    const card = medicationCard(state, everything, english, now);
    expect(card.home![0]).toMatchObject({
      strengths: ['Paracetamol, strength not recorded'],
      checked: false,
      amount: '5 tablets',
      warnings: ['4 tablets expired', 'Expiry not recorded for 1 tablet'],
    });
    expect(medicationCardText(card, english)).toContain('Unverified:');
  });

  it('leaves out empty and archived stock but keeps an unknown quantity', () => {
    let { state, medicineId } = fixture();
    state = mutate(state, {
      type: 'medicine.archive',
      id: medicineId,
      archived: true,
    });
    ({ state } = addMedicine(state, { name: 'Empty pack' }, [
      { quantity: 0, expiresOn: null },
    ]));
    ({ state } = addMedicine(state, { name: 'No batch' }, []));
    expect(
      medicationCard(state, everything, english, now).home!.map((item) => [
        item.name,
        item.amount,
      ]),
    ).toEqual([['No batch', 'Quantity not recorded']]);
  });

  it('includes only the chosen sections and marks sample data', () => {
    const state = createDemo(randomUUID, english, now);
    const home = medicationCard(
      state,
      { ...everything, taken: false },
      english,
      now,
    );
    expect(home.taken).toBeNull();
    const text = medicationCardText(home, english);
    expect(text).toContain('SAMPLE DATA');
    expect(text).not.toContain('TAKEN');
    expect(
      medicationCard(state, { ...everything, home: false }, english, now).home,
    ).toBeNull();
  });
});

describe('image PDF', () => {
  it('writes an offset table that points at every object', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0x0a, 0xff, 0xd9]);
    const page = { jpeg, pixelWidth: 3, pixelHeight: 6, width: 1, height: 2 };
    const file = Buffer.from(imagePdf([page, page], '用药卡 (A)')).toString(
      'latin1',
    );
    const start = Number(/startxref\n(\d+)\n%%EOF/.exec(file)![1]);
    expect(file.slice(start, start + 4)).toBe('xref');
    const offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)];
    expect(offsets).toHaveLength(9);
    offsets.forEach((match, index) =>
      expect(file.slice(Number(match[1]))).toMatch(
        new RegExp(`^${index + 1} 0 obj`),
      ),
    );
    expect(file).toContain('/Count 2');
    expect(file).toContain('/Title <feff7528836f53610020002800410029>');
  });
});
