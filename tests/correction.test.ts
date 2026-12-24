import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Command } from '../src/domain/commands';
import type { State } from '../src/domain/model';
import { transition } from '../src/domain/transition';
import {
  countedAfter,
  firstRecord,
  stockEdited,
} from '../src/application/corrections';
import { english } from '../src/i18n';
import { fixture, medicineInput, mutate } from './fixtures';

const later = '2026-11-10T08:00:00.000Z';

/** Voids a dose and records it again, in one change, as the correction form does. */
const correct = (state: State, id: string, commands: Command[]) =>
  transition(
    state,
    {
      operationId: randomUUID(),
      commands: [
        {
          type: 'dose.void',
          id,
          reason: 'Details corrected',
          returnStock: true,
        },
        ...commands,
      ],
    },
    later,
  );

describe('a corrected dose', () => {
  const planned = () => {
    const base = fixture();
    const planId = randomUUID();
    let state = mutate(base.state, {
      type: 'regimen.add',
      id: planId,
      data: {
        medicineId: base.medicineId,
        episodeId: null,
        amount: 1,
        unit: 'tablet',
        kind: 'scheduled',
        times: ['08:00'],
        startOn: '2026-11-01',
        endOn: null,
        instructions: 'One in the morning',
        source: 'user',
      },
    });
    const dose = base.dose(2);
    dose.data.regimenId = planId;
    state = mutate(state, dose);
    const again = base.dose(1);
    again.data.regimenId = planId;
    return { ...base, state, dose, again };
  };
  const reformulated = (state: State, id: string) =>
    mutate(state, {
      type: 'medicine.save',
      id,
      data: {
        ...medicineInput,
        ingredients: [{ name: 'Paracetamol', amount: 650, unit: 'mg', per: 1 }],
      },
    });
  const strengths = (state: State) =>
    state.doses.map((dose) => dose.medicine.ingredients[0]!.amount);

  it('keeps its plan and the formulation of its day after the label changed', () => {
    const { state, medicineId, dose, again } = planned();
    const result = correct(reformulated(state, medicineId), dose.id, [again]);
    expect(strengths(result)).toEqual([500, 500]);
    expect(result.doses[1]).toMatchObject({
      amount: 1,
      regimenId: dose.data.regimenId,
    });
    expect(result.batches[0]!.quantity).toBe(9);
  });

  it('is the only one: a new dose uses the label of today', () => {
    const { state, medicineId, again } = planned();
    const changed = reformulated(state, medicineId);
    expect(() => mutate(changed, again, later)).toThrow(/formulation/i);
    again.data.regimenId = null;
    expect(strengths(mutate(changed, again, later))).toEqual([500, 650]);
  });

  it('of another medicine uses the label of that medicine', () => {
    const { state, dose } = planned();
    const otherId = randomUUID();
    const withOther = mutate(state, {
      type: 'medicine.save',
      id: otherId,
      data: { ...medicineInput, name: 'Other medicine' },
    });
    const other = fixture().dose(1);
    Object.assign(other.data, {
      medicineId: otherId,
      batchId: null,
      deductStock: false,
    });
    const result = correct(withOther, dose.id, [other]);
    expect(result.doses[1]!.medicine.name).toBe('Other medicine');
    expect(result.batches[0]!.quantity).toBe(10);
  });
});

describe('a batch whose quantity was entered after the dose', () => {
  const adjust = (
    id: string,
    quantity: number,
    reason = 'Counted',
  ): Command => ({
    type: 'batch.adjust',
    id,
    quantity,
    reason,
  });
  const undoReason = english.tr('review.undoReason');

  it('is found also after a correction', () => {
    const { state, batchId, dose } = fixture();
    const first = dose(2);
    let next = mutate(state, first);
    expect(countedAfter(next, first.id, batchId)).toBe(false);
    next = mutate(next, adjust(batchId, 5));
    expect(countedAfter(next, first.id, batchId)).toBe(true);
    const second = dose(1);
    const third = dose(3);
    next = correct(next, first.id, [second]);
    next = correct(next, second.id, [third]);
    expect(countedAfter(next, third.id, batchId)).toBe(false);
    expect(firstRecord(next, third.id)).toBe(first.id);
    expect(firstRecord(next, first.id)).toBe(first.id);
  });

  it('is not one with an adjustment that was undone', () => {
    const { state, batchId, dose } = fixture();
    const first = dose(2);
    let next = mutate(state, first);
    next = mutate(next, adjust(batchId, 5));
    next = mutate(next, adjust(batchId, 8, undoReason));
    expect(countedAfter(next, first.id, batchId)).toBe(false);
    next = mutate(next, adjust(batchId, 7));
    expect(countedAfter(next, first.id, batchId)).toBe(true);
  });

  it('is noticed while a form is open, and a dose is not', () => {
    const { state, batchId, dose } = fixture();
    const taken = mutate(state, dose(1));
    expect(stockEdited(state, taken, batchId)).toBe(false);
    const counted = mutate(taken, adjust(batchId, 5));
    expect(stockEdited(state, counted, batchId)).toBe(true);
    expect(stockEdited(counted, counted, batchId)).toBe(false);
  });

  it('can be a new batch', () => {
    const { state, medicineId, dose } = fixture();
    const first = dose(2);
    const id = randomUUID();
    const next = mutate(mutate(state, first), {
      type: 'batch.add',
      id,
      data: {
        medicineId,
        quantity: 18,
        expiresOn: null,
        acquiredOn: null,
        location: '',
        lowStockAt: 1,
      },
    });
    expect(countedAfter(next, first.id, id)).toBe(true);
  });
});
