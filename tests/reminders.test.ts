import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { dosesToday, expiringSoon } from '../src/application/queries';
import { localDate } from '../src/domain/model';
import { transition } from '../src/domain/transition';
import { fixture, mutate, now } from './fixtures';

const today = localDate(now);

describe('batches that expire soon', () => {
  const withBatch = (expiresOn: string | null, quantity = 4) => {
    const { state, medicineId } = fixture();
    const id = randomUUID();
    return {
      id,
      medicineId,
      state: mutate(state, {
        type: 'batch.add',
        id,
        data: {
          medicineId,
          quantity,
          expiresOn,
          acquiredOn: null,
          location: '',
          lowStockAt: 1,
        },
      }),
    };
  };
  const found = (expiresOn: string | null, quantity?: number) => {
    const { state, id } = withBatch(expiresOn, quantity);
    return expiringSoon(state, today).some((batch) => batch.id === id);
  };

  it('are within 90 days, from today on', () => {
    expect(today).toBe('2026-11-09');
    expect(found('2026-11-08')).toBe(false);
    expect(found('2026-11-09')).toBe(true);
    expect(found('2027-02-07')).toBe(true);
    expect(found('2027-02-08')).toBe(false);
    expect(found(null)).toBe(false);
    expect(found('2026-12-01', 0)).toBe(false);
  });

  it('start with the first to expire and leave out what is not in use', () => {
    const { state, id, medicineId } = withBatch('2026-11-20');
    expect(expiringSoon(state, today).map((batch) => batch.expiresOn)).toEqual([
      '2026-11-20',
      '2027-01-01',
    ]);
    expect(
      expiringSoon(mutate(state, { type: 'batch.discard', id }), today),
    ).toHaveLength(1);
    expect(
      expiringSoon(
        mutate(state, {
          type: 'medicine.archive',
          id: medicineId,
          archived: true,
        }),
        today,
      ),
    ).toEqual([]);
  });
});

describe('correcting a dose', () => {
  it('replaces the record and settles the stock in one change', () => {
    const { state: initial, dose, batchId } = fixture();
    const wrong = dose(4);
    const state = mutate(initial, wrong);
    const right = { ...dose(1.5), id: randomUUID() };
    const corrected = transition(
      state,
      {
        operationId: randomUUID(),
        commands: [
          {
            type: 'dose.void',
            id: wrong.id,
            reason: 'Some details are wrong',
            returnStock: true,
          },
          right,
        ],
      },
      now,
    );
    const quantity = (records: typeof state) =>
      records.batches.find((batch) => batch.id === batchId)!.quantity;
    expect(quantity(state)).toBe(6);
    expect(quantity(corrected)).toBe(8.5);
    expect(corrected.doses.filter((item) => !item.voidedAt)).toHaveLength(1);

    // A refused new dose leaves the old record as it was.
    expect(() =>
      transition(
        state,
        {
          operationId: randomUUID(),
          commands: [
            {
              type: 'dose.void',
              id: wrong.id,
              reason: 'Some details are wrong',
              returnStock: true,
            },
            { ...dose(11), id: randomUUID() },
          ],
        },
        now,
      ),
    ).toThrow();
    expect(state.doses[0]!.voidedAt).toBeNull();
  });
});

it('finds the doses of a plan that are recorded for today', () => {
  const { state: initial, dose, medicineId } = fixture();
  const plan = randomUUID();
  let state = mutate(initial, {
    type: 'regimen.add',
    id: plan,
    data: {
      medicineId,
      amount: 1,
      unit: 'tablet',
      instructions: 'Synthetic instruction',
      kind: 'scheduled',
      times: ['08:00'],
      startOn: '2026-11-01',
      endOn: null,
      source: 'user',
      episodeId: null,
    },
  });
  const record = (at: string) => {
    const command = dose(1);
    command.data = { ...command.data, regimenId: plan, at };
    state = mutate(state, command);
    return command.id;
  };
  const hours = (count: number) =>
    new Date(Date.parse(now) - count * 3_600_000).toISOString();
  record(hours(40));
  const second = record(hours(0));
  expect(dosesToday(state, plan, today).map((item) => item.id)).toEqual([
    second,
  ]);
  state = mutate(state, {
    type: 'dose.void',
    id: second,
    reason: 'Wrong',
    returnStock: true,
  });
  expect(dosesToday(state, plan, today)).toEqual([]);
});
