import { afterEach, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { RequestError, type Database } from '../integrations/server/database';
import { Records } from '../integrations/server/records';
import { openDatabase } from '../integrations/server/sqlite';
import type { ProposalInput } from '../src/application/connected/contracts';
import type { RecordEdit, RecordStore } from '../src/application/service';
import { DomainError, type Command } from '../src/domain/commands';
import type { State } from '../src/domain/model';
import { UserError } from '../src/i18n';
import { ConnectedService } from '../src/storage/connected-client';
import { fixture } from './fixtures';
import { check, type Random } from './random';

/** Raise this for a longer search, for example MEDKIT_RANDOM_RUNS=10000. */
const runs = Number(process.env.MEDKIT_RANDOM_RUNS ?? 60);

/** Numbers pick a record by position, so a step still means something after others are removed. */
type Form =
  | { kind: 'dose' | 'count'; batch: number; amount: number }
  | { kind: 'batch'; amount: number }
  | { kind: 'void'; dose: number; returnStock: boolean }
  | { kind: 'discard'; batch: number };
type Network = 'works' | 'loses the request' | 'loses the answer';
type Step =
  | { do: 'open form'; device: number; form: Form }
  | { do: 'save form'; device: number; network: Network }
  | { do: 'save both forms at once' }
  | { do: 'refresh'; device: number }
  | { do: 'assistant'; form: Form; direct: boolean }
  | { do: 'assistant retries'; request: number }
  | { do: 'owner answers'; request: number; approve: boolean }
  | { do: 'owner undoes'; request: number }
  | { do: 'wait'; minutes: number };

const amounts = [0, 100, 300, 500, 1000, 1500, 2000];

function steps(random: Random): Step[] {
  const form = (assistant = false): Form => {
    const batch = random.int(3);
    const amount = random.pick(amounts);
    switch (random.int(assistant ? 6 : 8)) {
      case 0:
        return { kind: 'batch', amount };
      case 1:
        return { kind: 'count', batch, amount };
      case 6:
        return {
          kind: 'void',
          dose: random.int(5),
          returnStock: random.chance(0.7),
        };
      case 7:
        return { kind: 'discard', batch };
      default:
        return { kind: 'dose', batch, amount };
    }
  };
  const network = () =>
    random.pick<Network>([
      'works',
      'works',
      'works',
      'loses the request',
      'loses the answer',
    ]);
  const one = (): Step => {
    const device = random.int(2);
    const request = random.int(8);
    switch (random.int(16)) {
      case 0:
      case 1:
        return { do: 'refresh', device };
      case 2:
      case 3:
      case 4:
        return { do: 'open form', device, form: form() };
      case 5:
        return { do: 'save both forms at once' };
      case 6:
      case 7:
        return {
          do: 'assistant',
          form: form(true),
          direct: random.chance(0.7),
        };
      case 8:
        return { do: 'assistant retries', request };
      case 9:
      case 10:
        return { do: 'owner answers', request, approve: random.chance(0.8) };
      case 11:
        return { do: 'owner undoes', request };
      case 12:
        return { do: 'wait', minutes: random.int(12) };
      default:
        return { do: 'save form', device, network: network() };
    }
  };
  return Array.from({ length: 6 + random.int(24) }, one);
}

/** A paper ledger in whole thousandths. It refuses what MedKit must refuse. */
class Ledger {
  version = 1;
  batches = new Map<string, { left: number; discarded: boolean }>();
  doses = new Map<
    string,
    { batch: string; took: number; voided: boolean; counted: boolean }
  >();
  allows(command: Command): boolean {
    switch (command.type) {
      case 'batch.add':
      case 'batch.discard':
        return true;
      case 'batch.adjust':
        return !this.batches.get(command.id)!.discarded;
      case 'dose.record': {
        const batch = this.batches.get(command.data.batchId!)!;
        const took = Math.round(command.data.amount * 1000);
        return took > 0 && !batch.discarded && batch.left >= took;
      }
      case 'dose.void': {
        const dose = this.doses.get(command.id)!;
        return (
          !dose.voided &&
          (!command.returnStock || !this.batches.get(dose.batch)!.discarded)
        );
      }
      default:
        throw new Error('Not used here.');
    }
  }
  write(command: Command) {
    this.version++;
    if (command.type === 'batch.add')
      this.batches.set(command.id, {
        left: Math.round(command.data.quantity * 1000),
        discarded: false,
      });
    if (command.type === 'batch.discard')
      this.batches.get(command.id)!.discarded = true;
    if (command.type === 'batch.adjust') {
      this.batches.get(command.id)!.left = Math.round(command.quantity * 1000);
      for (const dose of this.doses.values())
        if (dose.batch === command.id) dose.counted = true;
    }
    if (command.type === 'dose.record') {
      const batch = command.data.batchId!;
      const took = Math.round(command.data.amount * 1000);
      this.batches.get(batch)!.left -= took;
      this.doses.set(command.id, {
        batch,
        took,
        voided: false,
        counted: false,
      });
    }
    if (command.type === 'dose.void') {
      const dose = this.doses.get(command.id)!;
      dose.voided = true;
      if (command.returnStock) this.batches.get(dose.batch)!.left += dose.took;
    }
  }
}

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanup.splice(0)) close();
  vi.unstubAllGlobals();
});

interface Device {
  client: ConnectedService;
  shown: State;
  version: number;
  form?: {
    edit: RecordEdit;
    command: Command;
    version: number;
    applied: boolean;
    uncertain: boolean;
  };
}

async function runSteps(db: Database, list: Step[]) {
  const f = fixture();
  const subject = randomUUID();
  let time = Date.parse('2026-12-23T23:30:00.000Z');
  const records = new Records(db, () => new Date(time).toISOString());
  const owned: State = {
    ...f.state,
    profile: { ...f.state.profile, id: subject },
  };
  await db.save(subject, owned, 1);
  const ledger = new Ledger();
  ledger.batches.set(f.batchId, { left: 10_000, discarded: false });

  let network: Network = 'works';
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'GET') return Response.json(await db.records(subject));
    if (network === 'loses the request') throw new TypeError('Offline');
    let answer: Response;
    try {
      answer = Response.json(
        await records.execute(subject, JSON.parse(init.body as string)),
      );
    } catch (error) {
      if (!(error instanceof UserError) && (error as Error).name !== 'ZodError')
        throw error;
      answer = Response.json(
        { error: (error as Error).message },
        { status: error instanceof RequestError ? error.status : 400 },
      );
    }
    if (network === 'loses the answer') throw new TypeError('Offline');
    return answer;
  });

  const device = async (): Promise<Device> => {
    let cached: State | null = null;
    const cache = {
      read: async () => cached,
      transact: async (update: (current: State | null) => State) =>
        (cached = update(cached)),
      clear: async () => {},
      close: () => {},
    } as Partial<RecordStore> as RecordStore;
    const client = new ConnectedService(cache, subject);
    return { client, shown: await client.load(), version: 1 };
  };
  const devices = [await device(), await device()];
  const requests: {
    input: ProposalInput;
    direct: boolean;
    id: string;
    recordId: string;
    status: string;
    version: number;
    expires: number;
    countBefore: number;
  }[] = [];
  const grant = { id: randomUUID(), clientName: 'Test', directWrite: true };

  /** Fills a form with the records that a device shows, which may be out of date. */
  const fill = (form: Form, shown: State): Command | undefined => {
    const id = randomUUID();
    if (form.kind === 'batch')
      return {
        type: 'batch.add',
        id,
        data: {
          medicineId: f.medicineId,
          quantity: form.amount / 1000,
          expiresOn: null,
          acquiredOn: null,
          location: '',
          lowStockAt: 0,
        },
      };
    if (form.kind === 'void') {
      const dose = shown.doses[form.dose % (shown.doses.length || 1)];
      return (
        dose && {
          type: 'dose.void',
          id: dose.id,
          reason: 'Wrong entry',
          returnStock: form.returnStock,
        }
      );
    }
    const batch = shown.batches[form.batch % shown.batches.length]!;
    if (form.kind === 'discard') return { type: 'batch.discard', id: batch.id };
    if (form.kind === 'count')
      return {
        type: 'batch.adjust',
        id: batch.id,
        quantity: form.amount / 1000,
        reason: 'Counted',
      };
    const dose = f.dose(form.amount / 1000);
    return { ...dose, id, data: { ...dose.data, batchId: batch.id } };
  };
  /** A form gives a new record a new ID each time that the person saves it. */
  const resubmitted = (command: Command): Command =>
    command.type === 'dose.record' || command.type === 'batch.add'
      ? { ...command, id: randomUUID() }
      : command;
  /** What the server must do with a form: save it once, or refuse it. */
  const accepts = (form: NonNullable<Device['form']>): boolean => {
    if (form.applied) return true;
    if (form.version !== ledger.version || !ledger.allows(form.command))
      return false;
    ledger.write(form.command);
    return (form.applied = true);
  };
  const finish = async (
    target: Device,
    accepted: boolean,
    saving: Promise<State>,
  ) => {
    const form = target.form!;
    const saved = await saving.catch((error: unknown) => {
      if (!(error instanceof UserError)) throw error;
      return null;
    });
    if (saved) {
      if (!accepted) throw new Error('A device reported a save by mistake.');
      target.shown = saved;
      target.version = ledger.version;
      target.form = undefined;
    } else if (accepted && network === 'works')
      throw new Error('A saved form was reported as refused.');
    else if (network !== 'works') form.uncertain = true;
    else target.form = undefined;
  };

  for (const step of list) {
    network = 'works';
    if (step.do === 'wait') time += step.minutes * 60_000;
    if (step.do === 'refresh') {
      const target = devices[step.device]!;
      target.shown = await target.client.load();
      target.version = ledger.version;
    }
    if (step.do === 'open form') {
      const target = devices[step.device]!;
      const command = fill(step.form, target.shown);
      if (command)
        target.form = {
          edit: target.client.beginEdit(randomUUID(), target.shown),
          command,
          version: target.version,
          applied: false,
          uncertain: false,
        };
    }
    if (step.do === 'save form') {
      const target = devices[step.device]!;
      if (!target.form) continue;
      network = step.network;
      const accepted =
        network === 'loses the request' ? false : accepts(target.form);
      await finish(
        target,
        accepted,
        target.form.edit.execute([
          target.form.uncertain
            ? resubmitted(target.form.command)
            : target.form.command,
        ]),
      );
    }
    if (step.do === 'save both forms at once') {
      const [a, b] = devices as [Device, Device];
      if (!a.form || !b.form || a.form.uncertain || b.form.uncertain) continue;
      // Either request can come first, so only their number and the counts are known.
      const forms = [a.form, b.form];
      const saves = await Promise.allSettled(
        forms.map((form) => form.edit.execute([form.command])),
      );
      saves.forEach((save, index) => {
        if (save.status === 'fulfilled' && !accepts(forms[index]!))
          throw new Error('Two devices changed the same version.');
      });
      if (
        saves.every((save) => save.status === 'rejected') &&
        forms.some(
          (form) =>
            form.version === ledger.version && ledger.allows(form.command),
        )
      )
        throw new Error('Two devices blocked each other.');
      for (const target of [a, b]) {
        target.form = undefined;
        target.shown = await target.client.load();
        target.version = ledger.version;
      }
    }
    if (step.do === 'assistant') {
      const command = fill(step.form, (await db.records(subject)).state)!;
      const input: ProposalInput = {
        requestId: `request-${requests.length}`,
        userStatement: 'Synthetic statement',
        change:
          command.type === 'batch.add'
            ? { kind: 'add_batch', batch: command.data }
            : command.type === 'batch.adjust'
              ? {
                  kind: 'adjust_stock',
                  batchId: command.id,
                  quantity: command.quantity,
                  reason: command.reason,
                }
              : {
                  kind: 'record_dose',
                  dose: (command as Extract<Command, { type: 'dose.record' }>)
                    .data,
                },
      };
      const allowed = ledger.allows(command);
      const countBefore =
        command.type === 'batch.adjust'
          ? ledger.batches.get(command.id)!.left
          : 0;
      const review = await (
        step.direct
          ? records.save(subject, grant, input)
          : records.propose(subject, grant.id, grant.clientName, input)
      ).catch((error: unknown) => {
        if (
          !(error instanceof DomainError) &&
          (error as Error).name !== 'ZodError'
        )
          throw error;
        return null;
      });
      if (!!review !== allowed)
        throw new Error('The assistant got the wrong answer.');
      if (!review) continue;
      // The server chooses the ID of a new record.
      const stored = (await records.list(subject)).find(
        (item) => item.id === review.id,
      )!;
      expect(stored.status).toBe(step.direct ? 'applied' : 'pending');
      let recordId = command.id;
      if (step.direct) {
        const { state } = await db.records(subject);
        if (command.type === 'batch.add') recordId = state.batches.at(-1)!.id;
        if (command.type === 'dose.record') recordId = state.doses.at(-1)!.id;
        ledger.write({ ...command, id: recordId });
      }
      requests.push({
        input,
        direct: step.direct,
        id: review.id,
        recordId,
        status: review.status,
        version: ledger.version,
        expires: time + 10 * 60_000,
        countBefore,
      });
    }
    if ('request' in step && requests.length) {
      const request = requests[step.request % requests.length]!;
      const { change } = request.input;
      if (step.do === 'assistant retries') {
        const review = await (request.direct
          ? records.save(subject, grant, request.input)
          : records.propose(
              subject,
              grant.id,
              grant.clientName,
              request.input,
            ));
        expect(review.id).toBe(request.id);
      }
      if (step.do === 'owner answers' && !request.direct) {
        const before = await db.records(subject);
        const inTime =
          request.version === ledger.version && time < request.expires;
        const wanted = step.approve ? 'applied' : 'rejected';
        const expected =
          request.status === wanted ||
          (request.status === 'pending' && (!step.approve || inTime));
        const review = await records
          .decide(subject, request.id, step.approve, () => {})
          .catch((error: unknown) => {
            if (!(error instanceof RequestError)) throw error;
            return null;
          });
        if (!!review !== expected)
          throw new Error('The owner got the wrong answer.');
        if (review && request.status === 'pending') {
          request.status = wanted;
          if (step.approve) {
            const { state } = await db.records(subject);
            if (change.kind === 'add_batch')
              ledger.write({
                type: 'batch.add',
                id: state.batches.at(-1)!.id,
                data: change.batch,
              });
            if (change.kind === 'record_dose')
              ledger.write({
                type: 'dose.record',
                id: state.doses.at(-1)!.id,
                data: change.dose,
              });
            if (change.kind === 'adjust_stock')
              ledger.write({
                type: 'batch.adjust',
                id: change.batchId,
                quantity: change.quantity,
                reason: change.reason,
              });
          }
        } else expect((await db.records(subject)).version).toBe(before.version);
      }
      if (step.do === 'owner undoes') {
        const dose = ledger.doses.get(request.recordId);
        // Stock that someone counted after the dose has its own rule and tests.
        if (change.kind === 'record_dose' && dose?.counted) continue;
        const undo: Command =
          change.kind === 'add_batch'
            ? { type: 'batch.discard', id: request.recordId }
            : change.kind === 'adjust_stock'
              ? {
                  type: 'batch.adjust',
                  id: request.recordId,
                  quantity: request.countBefore / 1000,
                  reason: 'Undo',
                }
              : {
                  type: 'dose.void',
                  id: request.recordId,
                  reason: 'Undo',
                  returnStock:
                    !!dose && !ledger.batches.get(dose.batch)!.discarded,
                };
        const expected =
          request.direct &&
          (request.status === 'undone' ||
            ((change.kind !== 'adjust_stock' ||
              request.version === ledger.version) &&
              ledger.allows(undo)));
        const review = await records
          .undo(subject, request.id)
          .catch((error: unknown) => {
            if (!(error instanceof UserError)) throw error;
            return null;
          });
        if (!!review !== expected)
          throw new Error('The undo got the wrong answer.');
        if (review && request.status !== 'undone') {
          request.status = 'undone';
          ledger.write(undo);
        }
      }
    }
    const { state, version } = await db.records(subject);
    expect(version).toBe(ledger.version);
    expect(
      state.batches.map((batch) => [batch.id, batch.quantity, batch.discarded]),
    ).toEqual(
      [...ledger.batches].map(([id, { left, discarded }]) => [
        id,
        left / 1000,
        discarded,
      ]),
    );
    expect(
      state.doses.map((dose) => [dose.id, dose.amount, !!dose.voidedAt]),
    ).toEqual(
      [...ledger.doses].map(([id, { took, voided }]) => [
        id,
        took / 1000,
        voided,
      ]),
    );
  }
}

it('two devices, lost answers, and an assistant never count a change twice', async () => {
  const db = openDatabase(':memory:');
  cleanup.push(() => db.close());
  await check({ runs: runs * 2, seed: 1, steps }, (list) => runSteps(db, list));
});
