import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { DomainError, type Command } from '../src/domain/commands';
import { emptyState, type State } from '../src/domain/model';
import { medicineStock } from '../src/application/queries';
import { transition } from '../src/domain/transition';
import { medicineInput } from './fixtures';
import { check, runs, type Random } from './random';
import { withZone, zones } from './zones';

/** Numbers pick a record by position, so a step still means something after others are removed. */
type Step =
  | { do: 'medicine'; strength: number }
  | { do: 'edit'; medicine: number; strength: number; otherUnit: boolean }
  | { do: 'archive'; medicine: number; archived: boolean }
  | { do: 'batch'; medicine: number; amount: number; days: number }
  | { do: 'count'; batch: number; amount: number }
  | { do: 'details'; batch: number; days: number }
  | { do: 'discard'; batch: number }
  | { do: 'plan'; medicine: number; scheduled: boolean; amount: number }
  | { do: 'plan status'; plan: number; status: PlanStatus }
  | {
      do: 'dose';
      medicine: number;
      batch: number | null;
      plan: number | null;
      amount: number;
      outcome: 'taken' | 'skipped' | 'missed';
      deduct: boolean;
      minutes: number;
    }
  | { do: 'void'; dose: number; returnStock: boolean }
  | { do: 'two doses at once'; batch: number; amounts: [number, number] }
  | { do: 'repeat'; change: number }
  | { do: 'wait'; minutes: number };
type PlanStatus = 'active' | 'paused' | 'completed' | 'discontinued';

/** Whole thousandths, and the same amount as a sum of two parts with its rounding error. */
const amounts = [0, 1, 100, 250, 300, 333, 500, 700, 1000, 1500, 2000, 10_000];
const asSum = (thousandths: number) => {
  const part = Math.floor(thousandths / 3);
  return part / 1000 + (thousandths - part) / 1000;
};

function steps(random: Random): Step[] {
  const list: Step[] = [
    { do: 'medicine', strength: 500 },
    { do: 'batch', medicine: 0, amount: random.pick(amounts), days: 0 },
  ];
  const one = (): Step => {
    const any = random.int(6);
    const amount = random.pick(amounts);
    switch (random.int(20)) {
      case 0:
        return { do: 'medicine', strength: random.pick([250, 500]) };
      case 1:
        return {
          do: 'edit',
          medicine: any,
          strength: random.pick([250, 500]),
          otherUnit: random.chance(0.3),
        };
      case 2:
        return { do: 'archive', medicine: any, archived: random.chance(0.4) };
      case 3:
      case 4:
        return { do: 'batch', medicine: any, amount, days: random.int(4) - 2 };
      case 5:
        return { do: 'count', batch: any, amount };
      case 6:
        return { do: 'details', batch: any, days: random.int(4) - 2 };
      case 7:
        return { do: 'discard', batch: any };
      case 8:
        return {
          do: 'plan',
          medicine: any,
          scheduled: random.chance(0.6),
          amount,
        };
      case 9:
        return {
          do: 'plan status',
          plan: any,
          status: random.pick([
            'active',
            'paused',
            'completed',
            'discontinued',
          ]),
        };
      case 10:
        return {
          do: 'two doses at once',
          batch: any,
          amounts: [amount, random.pick(amounts)],
        };
      case 11:
      case 12:
        return { do: 'repeat', change: random.int(30) };
      case 13:
        return { do: 'wait', minutes: random.int(3000) };
      case 14:
      case 15:
        return { do: 'void', dose: any, returnStock: random.chance(0.7) };
      default:
        return {
          do: 'dose',
          medicine: any,
          batch: random.chance(0.85) ? random.int(6) : null,
          plan: random.chance(0.3) ? random.int(4) : null,
          amount,
          outcome: random.chance(0.85)
            ? 'taken'
            : random.pick(['skipped', 'missed']),
          deduct: random.chance(0.85),
          minutes: random.int(400) - 5,
        };
    }
  };
  for (let count = 5 + random.int(30); count > 0; count--) list.push(one());
  return list;
}

/** What a careful person would write in a paper ledger, in whole thousandths. */
interface Ledger {
  medicines: {
    id: string;
    strength: number;
    unit: 'tablet' | 'mL';
    archived: boolean;
  }[];
  batches: {
    id: string;
    medicine: number;
    left: number;
    discarded: boolean;
  }[];
  plans: {
    id: string;
    medicine: number;
    strength: number;
    scheduled: boolean;
    amount: number;
    status: PlanStatus;
  }[];
  doses: { id: string; batch: number | null; took: number; voided: boolean }[];
}

const kiritimati = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Pacific/Kiritimati',
});
/** A date that is `days` away from the latest date on Earth. */
function dateFrom(now: number, days: number) {
  return kiritimati.format(now + days * 86_400_000);
}
const inPast = (state: State) => ({
  medicines: state.regimens.map((plan) => [plan.id, plan.medicine]),
  audit: state.audit,
  doses: state.doses.map(
    ({ voidedAt, correctionReason, stockReturned, ...dose }) => dose,
  ),
  corrections: state.doses
    .filter((dose) => dose.voidedAt)
    .map(({ id, voidedAt, correctionReason, stockReturned }) => ({
      id,
      voidedAt,
      correctionReason,
      stockReturned,
    })),
});

function runSteps(start: string, list: Step[]) {
  let now = Date.parse(start);
  let state = emptyState(randomUUID());
  const ledger: Ledger = { medicines: [], batches: [], plans: [], doses: [] };
  const sent: { operationId: string; commands: Command[] }[] = [];
  const at = <T>(items: T[], position: number) =>
    items.length ? position % items.length : -1;

  /** Returns the command, and what the ledger expects: null means that MedKit must refuse. */
  function plan(
    step: Step,
  ): { commands: Command[]; write: (() => void) | null } | undefined {
    const id = randomUUID();
    const { medicines, batches, plans, doses } = ledger;
    const details = (strength: number, unit: 'tablet' | 'mL') => ({
      ...medicineInput,
      unit,
      ingredients: [
        {
          name: 'Paracetamol',
          amount: strength,
          unit: 'mg' as const,
          per: 1,
        },
      ],
    });
    const allow = (command: Command, allowed: boolean, write: () => void) => ({
      commands: [command],
      write: allowed ? write : null,
    });
    switch (step.do) {
      case 'medicine':
        return allow(
          {
            type: 'medicine.save',
            id,
            data: details(step.strength, 'tablet'),
          },
          true,
          () =>
            medicines.push({
              id,
              strength: step.strength,
              unit: 'tablet',
              archived: false,
            }),
        );
      case 'edit': {
        const index = at(medicines, step.medicine);
        const medicine = medicines[index];
        if (!medicine) return;
        const unit = step.otherUnit
          ? medicine.unit === 'tablet'
            ? 'mL'
            : 'tablet'
          : medicine.unit;
        const used =
          batches.some((batch) => batch.medicine === index) ||
          plans.some((item) => item.medicine === index);
        return allow(
          {
            type: 'medicine.save',
            id: medicine.id,
            data: details(step.strength, unit),
          },
          unit === medicine.unit || !used,
          () => Object.assign(medicine, { unit, strength: step.strength }),
        );
      }
      case 'archive': {
        const index = at(medicines, step.medicine);
        const medicine = medicines[index];
        if (!medicine) return;
        const open = plans.some(
          (item) =>
            item.medicine === index &&
            (item.status === 'active' || item.status === 'paused'),
        );
        return allow(
          {
            type: 'medicine.archive',
            id: medicine.id,
            archived: step.archived,
          },
          !step.archived || !open,
          () => (medicine.archived = step.archived),
        );
      }
      case 'batch': {
        const index = at(medicines, step.medicine);
        const medicine = medicines[index];
        if (!medicine) return;
        return allow(
          {
            type: 'batch.add',
            id,
            data: {
              medicineId: medicine.id,
              quantity: asSum(step.amount),
              expiresOn: dateFrom(now, step.days),
              acquiredOn: dateFrom(now, step.days),
              location: '',
              lowStockAt: 0,
            },
          },
          !medicine.archived && step.days <= 0,
          () =>
            batches.push({
              id,
              medicine: index,
              left: step.amount,
              discarded: false,
            }),
        );
      }
      case 'count': {
        const batch = batches[at(batches, step.batch)];
        if (!batch) return;
        return allow(
          {
            type: 'batch.adjust',
            id: batch.id,
            quantity: asSum(step.amount),
            reason: 'Counted',
          },
          !batch.discarded,
          () => (batch.left = step.amount),
        );
      }
      case 'details': {
        const batch = batches[at(batches, step.batch)];
        if (!batch) return;
        return allow(
          {
            type: 'batch.update',
            id: batch.id,
            data: {
              expiresOn: null,
              acquiredOn: dateFrom(now, step.days),
              location: 'Shelf',
              lowStockAt: 1,
            },
          },
          !batch.discarded && step.days <= 0,
          () => {},
        );
      }
      case 'discard': {
        const batch = batches[at(batches, step.batch)];
        if (!batch) return;
        return allow(
          { type: 'batch.discard', id: batch.id },
          true,
          () => (batch.discarded = true),
        );
      }
      case 'plan': {
        const index = at(medicines, step.medicine);
        const medicine = medicines[index];
        if (!medicine) return;
        return allow(
          {
            type: 'regimen.add',
            id,
            data: {
              medicineId: medicine.id,
              amount: asSum(step.amount),
              unit: medicine.unit,
              instructions: 'Synthetic plan',
              kind: step.scheduled ? 'scheduled' : 'as-needed',
              times: step.scheduled ? ['08:00'] : [],
              startOn: dateFrom(now, 0),
              endOn: null,
              source: 'user',
              episodeId: null,
            },
          },
          !medicine.archived && step.amount > 0,
          () =>
            plans.push({
              id,
              amount: step.amount,
              medicine: index,
              strength: medicine.strength,
              scheduled: step.scheduled,
              status: 'active',
            }),
        );
      }
      case 'plan status': {
        const item = plans[at(plans, step.plan)];
        if (!item) return;
        return allow(
          { type: 'regimen.status', id: item.id, status: step.status },
          (item.status === 'active' || item.status === 'paused') &&
            (step.status !== 'active' || !medicines[item.medicine]!.archived),
          () => (item.status = step.status),
        );
      }
      case 'dose': {
        const index = at(medicines, step.medicine);
        const medicine = medicines[index];
        if (!medicine) return;
        const batchIndex = step.batch === null ? -1 : at(batches, step.batch);
        const batch = batches[batchIndex];
        const item =
          step.plan === null ? undefined : plans[at(plans, step.plan)];
        const allowed =
          !medicine.archived &&
          step.amount > 0 &&
          step.minutes >= 0 &&
          (!item ||
            (item.medicine === index && item.strength === medicine.strength)) &&
          (step.outcome === 'taken' || (!!item?.scheduled && !step.deduct)) &&
          (!batch || batch.medicine === index) &&
          (!step.deduct ||
            (!!batch && !batch.discarded && batch.left >= step.amount));
        return allow(
          {
            type: 'dose.record',
            id,
            data: {
              medicineId: medicine.id,
              batchId: batch?.id ?? null,
              regimenId: item?.id ?? null,
              episodeId: null,
              amount: asSum(step.amount),
              unit: medicine.unit,
              at: new Date(now - step.minutes * 60_000).toISOString(),
              outcome: step.outcome,
              notes: '',
              deductStock: step.deduct,
            },
          },
          allowed,
          () => {
            if (step.deduct) batch!.left -= step.amount;
            doses.push({
              id,
              batch: step.deduct ? batchIndex : null,
              took: step.amount,
              voided: false,
            });
          },
        );
      }
      case 'void': {
        const dose = doses[at(doses, step.dose)];
        if (!dose) return;
        const batch = dose.batch === null ? undefined : batches[dose.batch];
        return allow(
          {
            type: 'dose.void',
            id: dose.id,
            reason: 'Wrong entry',
            returnStock: step.returnStock,
          },
          !dose.voided && (!step.returnStock || (!!batch && !batch.discarded)),
          () => {
            dose.voided = true;
            if (step.returnStock) batch!.left += dose.took;
          },
        );
      }
      case 'two doses at once': {
        const batchIndex = at(batches, step.batch);
        const batch = batches[batchIndex];
        if (!batch) return;
        const medicine = medicines[batch.medicine]!;
        const total = step.amounts[0] + step.amounts[1];
        const ids = [randomUUID(), randomUUID()];
        return {
          commands: step.amounts.map((amount, index) => ({
            type: 'dose.record',
            id: ids[index]!,
            data: {
              medicineId: medicine.id,
              batchId: batch.id,
              regimenId: null,
              episodeId: null,
              amount: asSum(amount),
              unit: medicine.unit,
              at: new Date(now).toISOString(),
              outcome: 'taken',
              notes: '',
              deductStock: true,
            },
          })),
          write:
            step.amounts.every((amount) => amount > 0) &&
            !medicine.archived &&
            !batch.discarded &&
            batch.left >= total
              ? () => {
                  batch.left -= total;
                  step.amounts.forEach((took, index) =>
                    doses.push({
                      id: ids[index]!,
                      batch: batchIndex,
                      took,
                      voided: false,
                    }),
                  );
                }
              : null,
        };
      }
      default:
        return;
    }
  }

  for (const step of list) {
    if (step.do === 'wait') {
      now += step.minutes * 60_000;
      continue;
    }
    const clock = new Date(now).toISOString();
    const before = structuredClone(state);
    if (step.do === 'repeat') {
      const again = sent[at(sent, step.change)];
      if (!again) continue;
      expect(transition(state, again, clock)).toBe(state);
      continue;
    }
    const planned = plan(step);
    if (!planned) continue;
    const mutation = {
      operationId: randomUUID(),
      commands: planned.commands,
    };
    let next = state;
    let refused: unknown;
    try {
      next = transition(state, mutation, clock);
    } catch (error) {
      refused = error;
    }
    if (!isDeepStrictEqual(state, before))
      throw new Error('A change edited the records that it started from.');
    if (planned.write) {
      if (refused) throw refused;
      planned.write();
      sent.push(mutation);
    } else {
      if (!refused) throw new Error('MedKit saved a change it must refuse.');
      if (
        !(refused instanceof DomainError) &&
        (refused as Error).name !== 'ZodError'
      )
        throw refused;
    }
    // Earlier entries stay as they were, in the same order.
    const old = inPast(state);
    const kept = inPast(next);
    for (const key of ['medicines', 'audit', 'doses', 'corrections'] as const)
      for (const entry of old[key])
        if (!kept[key].some((item) => isDeepStrictEqual(item, entry)))
          throw new Error(`An earlier entry in ${key} changed.`);
    state = next;
    expect(
      state.batches.map(({ id, quantity, discarded }) => [
        id,
        quantity,
        discarded,
      ]),
    ).toEqual(
      ledger.batches.map(({ id, left, discarded }) => [
        id,
        left / 1000,
        discarded,
      ]),
    );
    expect(state.regimens.map((item) => [item.id, item.amount])).toEqual(
      ledger.plans.map((item) => [item.id, item.amount / 1000]),
    );
    expect(state.doses.map((dose) => [dose.id, dose.amount])).toEqual(
      ledger.doses.map((dose) => [dose.id, dose.took / 1000]),
    );
    for (const [index, medicine] of ledger.medicines.entries()) {
      const stock = medicineStock(state, medicine.id, clock.slice(0, 10));
      const total = ledger.batches
        .filter((batch) => batch.medicine === index && !batch.discarded)
        .reduce((sum, batch) => sum + batch.left, 0);
      expect(stock.total).toBe(total / 1000);
      expect(
        Math.round(
          (stock.available + stock.expired + stock.unknownExpiry) * 1000,
        ),
      ).toBe(total);
    }
  }
}

describe.each(zones)('random records on a device in %s', (zone) => {
  withZone(zone);
  it('keep every stock count and every earlier entry right', async () => {
    await check(
      { runs, seed: 1 + zones.indexOf(zone) * 1_000_000, steps },
      (list) => runSteps('2028-02-28T15:30:00.000Z', list),
    );
  });
});
