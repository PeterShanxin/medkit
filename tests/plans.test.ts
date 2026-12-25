import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import {
  dosesToday,
  activeMedications,
  healthTimeline,
  plannedChanges,
} from '../src/application/queries';
import {
  listPlans,
  planOf,
  checkPlan,
  statusCommand,
  versionOn,
} from '../src/application/plans';
import { assessRecords } from '../src/application/advisor';
import { MedkitService } from '../src/application/service';
import type { Command } from '../src/domain/commands';
import { validateState } from '../src/domain/invariants';
import { exportSchema, localDate, type State } from '../src/domain/model';
import { transition } from '../src/domain/transition';
import { english } from '../src/i18n';
import { openIndexedDb } from '../src/storage/indexeddb';
import { fixture, medicineInput, mutate, now } from './fixtures';
import { useZone } from './zones';

const statusCommands = (...plan: Parameters<typeof statusCommand>) => [
  statusCommand(...plan),
];

type Change = Extract<Command, { type: 'regimen.change' }>;
type Data = Change['data'];

/** Noon in UTC, so a test does not depend on the time zone unless it says so. */
const on = (date: string, time = '12:00') => `${date}T${time}:00.000Z`;
const today = '2026-11-09';
const row = (state: State, id: string) =>
  state.regimens.find((plan) => plan.id === id)!;

/** One tablet at 08:00 from 1 November, seen on 9 November. */
function planned(data: Partial<Data> = {}) {
  const f = fixture();
  const id = randomUUID();
  const base: Data = {
    medicineId: f.medicineId,
    amount: 1,
    unit: 'tablet',
    instructions: 'After breakfast',
    kind: 'scheduled',
    times: ['08:00'],
    startOn: '2026-11-01',
    endOn: null,
    source: 'user',
    episodeId: null,
    ...data,
  };
  const state = mutate(
    f.state,
    { type: 'regimen.add', id, data: base },
    on('2026-11-01', '00:00'),
  );
  /** What the form sends for the plan that the person sees. */
  const change = (
    from: State,
    replaces: string,
    changes: Partial<Data>,
    date = today,
  ): Change => {
    const plan = row(from, replaces);
    return {
      type: 'regimen.change',
      id: randomUUID(),
      replaces,
      seen: plan.updatedAt,
      started: plan.startOn <= date,
      data: { ...base, startOn: date, endOn: null, ...changes },
    };
  };
  const dose = (planId: string, at: string) => {
    const command = f.dose();
    Object.assign(command.data, { regimenId: planId, at });
    return command;
  };
  return { ...f, state, id, base, change, dose };
}
const keep = (state: State, id: string): Command => ({
  type: 'regimen.keep',
  id,
  seen: row(state, id).updatedAt,
});
const apply = (state: State, commands: Command[], at = on(today)) =>
  transition(state, { operationId: randomUUID(), commands }, at);

describe('a changed plan', () => {
  it('ends the day before the change and keeps what it said', () => {
    const f = planned();
    let state = mutate(f.state, f.dose(f.id, on(today, '08:00')), on(today));
    const before = structuredClone(state);
    const change = f.change(state, f.id, {
      amount: 2,
      times: ['08:00', '20:00'],
      instructions: 'With water',
    });
    state = mutate(state, change, on(today, '13:00'));

    expect(row(state, f.id)).toEqual({
      ...row(before, f.id),
      endOn: '2026-11-08',
      updatedAt: on(today, '13:00'),
    });
    expect(row(state, change.id)).toMatchObject({
      ...change.data,
      status: 'active',
    });
    for (const list of ['medicines', 'batches', 'doses'] as const)
      expect(state[list]).toEqual(before[list]);
    expect(planOf(state, f.id, today)).toMatchObject({
      current: row(state, change.id),
      upcoming: null,
      earlier: [row(state, f.id)],
      since: '2026-11-01',
    });
    expect(listPlans(state, today)).toHaveLength(1);
    expect(activeMedications(state, today).map((plan) => plan.id)).toEqual([
      change.id,
    ]);
  });

  it('keeps the medicine label of each version', () => {
    const f = planned();
    let state = mutate(f.state, {
      type: 'medicine.save',
      id: f.medicineId,
      data: {
        ...medicineInput,
        ingredients: [{ name: 'Paracetamol', amount: 650, unit: 'mg', per: 1 }],
      },
    });
    const change = f.change(state, f.id, { amount: 2 });
    state = mutate(state, change, on(today));
    expect(row(state, f.id).medicine).toEqual(row(f.state, f.id).medicine);
    expect(row(state, change.id).medicine.ingredients[0]!.amount).toBe(650);
  });

  it('replaces a version of the same day, without an extra entry for that day', () => {
    const f = planned();
    const first = f.change(f.state, f.id, { amount: 2 });
    let state = mutate(f.state, first, on(today));
    const second = f.change(state, first.id, { amount: 3 });
    state = mutate(state, second, on(today, '12:05'));
    expect(row(state, first.id)).toMatchObject({
      status: 'discontinued',
      amount: 2,
    });
    expect(versionOn(state, f.id, today)!.id).toBe(second.id);
    expect(versionOn(state, f.id, '2026-11-08')!.id).toBe(f.id);
    expect(planOf(state, f.id, today)!.earlier.map((plan) => plan.id)).toEqual([
      f.id,
    ]);
  });

  it('replaces a plan that has not started', () => {
    const f = planned({ startOn: '2026-11-20' });
    const change = f.change(f.state, f.id, { startOn: '2026-11-25' });
    const state = mutate(f.state, change, on(today));
    expect(row(state, f.id).status).toBe('discontinued');
    expect(versionOn(state, f.id, '2026-11-20')).toBeUndefined();
    expect(planOf(state, f.id, today)).toMatchObject({
      current: { id: change.id },
      upcoming: null,
      earlier: [],
      since: '2026-11-25',
    });
  });

  it('shows since when it applies without a break', () => {
    const f = planned({ endOn: '2026-11-05' });
    const change = f.change(f.state, f.id, {});
    const state = mutate(f.state, change, on(today));
    expect(row(state, f.id).endOn).toBe('2026-11-05');
    expect(planOf(state, f.id, today)!.since).toBe(today);
    expect(versionOn(state, f.id, '2026-11-07')).toBeUndefined();
  });

  it('is in the history once for each version', () => {
    const f = planned();
    const change = f.change(f.state, f.id, {
      amount: 2,
      startOn: '2026-11-15',
    });
    let state = mutate(f.state, change, on(today));
    const detail = () =>
      healthTimeline(state, english).find((entry) => entry.id === change.id)!
        .detail;
    expect(detail()).toContain('Plan changed from');
    expect(detail()).toContain('2 tablet · 08:00');
    expect(detail()).not.toContain('cancelled');
    state = mutate(state, keep(state, f.id), on(today, '12:01'));
    expect(detail()).toContain('cancelled');
  });
});

describe('a change that MedKit refuses', () => {
  const f = planned();
  const refused = (command: Command, text: string, state = f.state) => {
    const before = structuredClone(state);
    expect(() => mutate(state, command, on(today))).toThrow(text);
    expect(state).toEqual(before);
  };
  it('starts on a date that has ended everywhere', () => {
    // At 11:59 UTC it is still 8 November on Baker Island.
    const change = f.change(f.state, f.id, { startOn: '2026-11-08' });
    expect(() => mutate(f.state, change, on(today, '11:59'))).not.toThrow();
    refused(change, 'today or later');
  });
  it.each(['completed', 'discontinued'] as const)(
    'is for a %s plan',
    (status) => {
      const state = apply(
        f.state,
        statusCommands(planOf(f.state, f.id, today)!, status),
      );
      refused(f.change(state, f.id, {}), 'finished plan', state);
      refused(keep(state, f.id), 'finished plan', state);
    },
  );
  it('has another medicine or unit', () => {
    const other = randomUUID();
    const state = mutate(f.state, {
      type: 'medicine.save',
      id: other,
      data: medicineInput,
    });
    refused(
      f.change(state, f.id, { medicineId: other }),
      'for a different medicine',
      state,
    );
    refused(f.change(f.state, f.id, { unit: 'mL' }), 'unit must match');
  });
  it('has no real amount, no times, or an end before its start', () => {
    for (const data of [
      { amount: 0 },
      { times: [] },
      { endOn: '2026-11-08' },
    ] satisfies Partial<Data>[])
      expect(() =>
        mutate(f.state, f.change(f.state, f.id, data), on(today)),
      ).toThrow();
  });
  it('is for a plan that does not exist', () => {
    refused(
      { ...f.change(f.state, f.id, {}), replaces: randomUUID() },
      'Plan no longer exists',
    );
  });
});

describe('a planned change', () => {
  it('leaves today as it is and applies from its date', () => {
    const f = planned();
    const change = f.change(f.state, f.id, {
      amount: 2,
      startOn: '2026-11-15',
    });
    const state = mutate(f.state, change, on(today));
    expect(planOf(state, f.id, '2026-11-14')).toMatchObject({
      current: { id: f.id, endOn: '2026-11-14' },
      upcoming: { id: change.id },
    });
    expect(planOf(state, f.id, '2026-11-15')).toMatchObject({
      current: { id: change.id },
      upcoming: null,
    });
    expect(plannedChanges(state, '2026-11-14')).toHaveLength(1);
    expect(plannedChanges(state, '2026-11-15')).toHaveLength(0);
  });

  it.each([null, '2026-12-24'])(
    'can be cancelled, and the end date %s comes back',
    (endOn) => {
      const f = planned({ endOn });
      const change = f.change(f.state, f.id, { startOn: '2026-11-15' });
      let state = mutate(f.state, change, on(today));
      expect(row(state, f.id).endOn).toBe('2026-11-14');
      state = mutate(state, keep(state, f.id), on(today, '12:01'));
      expect(row(state, f.id)).toMatchObject({ endOn, status: 'active' });
      expect(row(state, change.id).status).toBe('discontinued');
      expect(planOf(state, f.id, today)!.upcoming).toBeNull();
      expect(versionOn(state, f.id, '2026-11-20')!.id).toBe(f.id);
      expect(() =>
        mutate(state, keep(state, f.id), on(today, '12:02')),
      ).toThrow('changed after you opened it');
    },
  );

  it.each([
    ['earlier', '2026-11-12', '2026-11-11'],
    ['later', '2026-11-20', '2026-11-19'],
  ])('can be replaced by one that starts %s', (_when, startOn, lastDay) => {
    const f = planned({ endOn: '2026-12-24' });
    const first = f.change(f.state, f.id, { amount: 2, startOn: '2026-11-15' });
    let state = mutate(f.state, first, on(today));
    const second = f.change(state, f.id, { amount: 3, startOn });
    state = mutate(state, second, on(today, '12:01'));
    expect(row(state, f.id).endOn).toBe(lastDay);
    expect(versionOn(state, f.id, lastDay)!.id).toBe(f.id);
    expect(versionOn(state, f.id, startOn)!.id).toBe(second.id);
    expect(row(state, first.id).status).toBe('discontinued');
    state = mutate(state, keep(state, f.id), on(today, '12:02'));
    expect(row(state, f.id).endOn).toBe('2026-12-24');
  });

  it('cannot be cancelled after it started everywhere', () => {
    const f = planned();
    const change = f.change(f.state, f.id, { startOn: '2026-11-15' });
    const state = mutate(f.state, change, on(today));
    const cancel = keep(state, f.id);
    expect(() =>
      mutate(state, cancel, on('2026-11-15', '11:59')),
    ).not.toThrow();
    expect(() => mutate(state, cancel, on('2026-11-15'))).toThrow(
      'changed after you opened it',
    );
  });

  it.each(['2026-11-12', '2026-11-20'])(
    'never leaves two versions or none for a day when it is changed itself to start on %s',
    (startOn) => {
      const f = planned();
      const first = f.change(f.state, f.id, { startOn: '2026-11-15' });
      let state = mutate(f.state, first, on(today));
      try {
        state = mutate(
          state,
          f.change(state, first.id, { startOn }),
          on(today),
        );
      } catch {
        // To refuse this is right too. The form changes the version of today.
      }
      for (let day = 10; day < 25; day++)
        expect(
          activeMedications(state, `2026-11-${day}`),
          `${day}`,
        ).toHaveLength(1);
    },
  );
});

describe('a second tab', () => {
  it('cannot change, keep, or finish a plan that is out of date', () => {
    const f = planned();
    const stale = planOf(f.state, f.id, today)!;
    const change = f.change(f.state, f.id, { startOn: '2026-11-15' });
    const state = mutate(f.state, change, on(today));
    for (const commands of [
      [f.change(f.state, f.id, { amount: 3 })],
      [keep(f.state, f.id)],
      statusCommands(stale, 'completed'),
      // Nothing of a mixed change may stay.
      [f.dose(f.id, on(today)), ...statusCommands(stale, 'paused')],
    ]) {
      const before = structuredClone(state);
      expect(() => apply(state, commands, on(today, '12:05'))).toThrow(
        'changed after you opened it',
      );
      expect(state).toEqual(before);
    }
  });

  /** The change starts on 9 November, and the first tab shows the plan of the evening before. */
  function overnight() {
    const f = planned();
    const second = f.change(
      f.state,
      f.id,
      { amount: 2, startOn: today },
      '2026-11-08',
    );
    const state = mutate(f.state, second, on('2026-11-08', '10:00'));
    return {
      f,
      second,
      state,
      // 9 November, 08:30 in Singapore.
      morning: on(today, '00:30'),
      late: [
        ['change', f.change(state, f.id, { amount: 9 })],
        ['cancel', keep(state, f.id)],
      ] as const,
    };
  }
  it('cannot undo a change that was changed again after it started', () => {
    const { f, second, state, morning, late } = overnight();
    const third = f.change(state, second.id, {
      amount: 3,
      startOn: '2026-11-20',
    });
    const newer = mutate(state, third, on(today, '00:10'));
    for (const [name, command] of late)
      expect(() => mutate(newer, command, morning), name).toThrow(
        'changed after you opened it',
      );
  });
  it.each(['paused', 'completed', 'discontinued'] as const)(
    'cannot restart a plan that was %s after the change started',
    (status) => {
      const { f, state, morning, late } = overnight();
      const newer = apply(
        state,
        statusCommands(planOf(state, f.id, today)!, status),
        on(today, '00:10'),
      );
      for (const [name, command] of late)
        expect(() => mutate(newer, command, morning), name).toThrow(
          'changed after you opened it',
        );
    },
  );

  it('repeats an operation without a second version', () => {
    const f = planned();
    const save = {
      operationId: randomUUID(),
      commands: [f.change(f.state, f.id, { startOn: '2026-11-15' })],
    };
    const state = transition(f.state, save, on(today));
    expect(transition(state, save, on(today, '12:01'))).toBe(state);
    const cancel = {
      operationId: randomUUID(),
      commands: [keep(state, f.id)],
    };
    const kept = transition(state, cancel, on(today, '12:02'));
    expect(transition(kept, cancel, on(today, '12:03'))).toBe(kept);
    expect(transition(kept, save, on(today, '12:04'))).toBe(kept);
  });

  it('saves one of two changes that are sent at the same time', async () => {
    const f = planned();
    const factory = new IDBFactory();
    const tabs = await Promise.all(
      [0, 1].map(
        async () =>
          new MedkitService(
            await openIndexedDb('plans', factory),
            () => f.state,
            () => on(today),
          ),
      ),
    );
    await tabs[0]!.load();
    const saves = await Promise.allSettled(
      tabs.map((tab, index) =>
        tab.execute({
          operationId: randomUUID(),
          commands: [f.change(f.state, f.id, { amount: index + 2 })],
        }),
      ),
    );
    expect(saves.map((save) => save.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const saved = await tabs[1]!.load();
    expect(saved.regimens).toHaveLength(2);
    expect(activeMedications(saved, today)).toHaveLength(1);
    for (const tab of tabs) tab.close();
  });
});

describe('a paused or finished plan', () => {
  const statuses = (state: State) => state.regimens.map((plan) => plan.status);
  it.each(['paused', 'completed', 'discontinued'] as const)(
    'is %s together with its planned change',
    (status) => {
      const f = planned();
      const change = f.change(f.state, f.id, { startOn: '2026-11-15' });
      let state = mutate(f.state, change, on(today));
      state = apply(state, statusCommands(planOf(state, f.id, today)!, status));
      const paused = status === 'paused';
      expect(statuses(state)).toEqual([
        status,
        paused ? 'paused' : 'discontinued',
      ]);
      for (const day of [today, '2026-11-20'])
        expect(activeMedications(state, day)).toEqual([]);
      // A change that never started is not a part of a finished plan.
      const later = planOf(state, f.id, '2026-11-20')!;
      expect(later.current.id).toBe(paused ? change.id : f.id);
      expect(later.earlier).toHaveLength(paused ? 1 : 0);
    },
  );
  it('stays paused after a change, and then resumes', () => {
    const f = planned();
    let state = apply(
      f.state,
      statusCommands(planOf(f.state, f.id, today)!, 'paused'),
    );
    const change = f.change(state, f.id, { startOn: '2026-11-15' });
    state = mutate(state, change, on(today, '12:01'));
    expect(statuses(state)).toEqual(['paused', 'paused']);
    state = apply(
      state,
      statusCommands(planOf(state, f.id, today)!, 'active'),
      on(today, '12:02'),
    );
    expect(activeMedications(state, today)[0]!.id).toBe(f.id);
    expect(activeMedications(state, '2026-11-15')[0]!.id).toBe(change.id);
  });
  it('is finished with every later version after a flight across the date line', () => {
    const f = planned();
    const second = f.change(f.state, f.id, { amount: 2 });
    let state = mutate(f.state, second, on(today, '01:00'));
    const third = f.change(state, second.id, {
      amount: 3,
      startOn: '2026-11-20',
    });
    state = mutate(state, third, on(today, '01:01'));
    // It is 8 November again in Los Angeles.
    state = apply(
      state,
      statusCommands(planOf(state, f.id, '2026-11-08')!, 'completed'),
      on(today, '05:00'),
    );
    expect(activeMedications(state, '2026-11-25')).toEqual([]);
  });
  it('lets the medicine be archived only when no version is open', () => {
    const f = planned();
    const archive: Command = {
      type: 'medicine.archive',
      id: f.medicineId,
      archived: true,
    };
    const second = f.change(f.state, f.id, { amount: 2 });
    let state = mutate(f.state, second, on(today));
    const third = f.change(state, second.id, { startOn: '2026-11-15' });
    state = mutate(state, third, on(today, '12:01'));
    const refuse = () =>
      expect(() => mutate(state, archive, on(today, '12:09'))).toThrow(
        'before archiving',
      );
    refuse();
    state = apply(
      state,
      statusCommands(planOf(state, f.id, today)!, 'completed'),
      on(today, '12:02'),
    );
    state = mutate(state, archive, on(today, '12:09'));
    expect(state.medicines[0]!.archived).toBe(true);
  });
  it('is finished also where the day before the change has not ended', () => {
    const f = planned();
    const second = f.change(f.state, f.id, { amount: 2 });
    let state = mutate(f.state, second, on(today, '01:00'));
    state = apply(
      state,
      statusCommands(planOf(state, f.id, today)!, 'discontinued'),
      on(today, '02:00'),
    );
    // An assistant without a time zone still has 8 November.
    expect(activeMedications(state, '2026-11-08')).toEqual([]);
  });

  /** An earlier release shows every version as a plan of its own and sends no `seen`. */
  const press = (id: string, status: 'paused' | 'discontinued'): Command[] => [
    { type: 'regimen.status', id, status },
  ];
  it('stops its planned change also from an earlier release', () => {
    const f = planned();
    const change = f.change(f.state, f.id, { startOn: '2026-11-15' });
    const state = apply(
      mutate(f.state, change, on(today)),
      press(f.id, 'discontinued'),
    );
    expect(activeMedications(state, '2026-11-20')).toEqual([]);
  });
  it('goes on when an earlier release stops only the planned change', () => {
    const f = planned();
    const change = f.change(f.state, f.id, { startOn: '2026-11-15' });
    const state = apply(
      mutate(f.state, change, on(today)),
      press(change.id, 'discontinued'),
    );
    expect(activeMedications(state, '2026-11-20')[0]!.id).toBe(f.id);
    expect(planOf(state, f.id, today)!.upcoming).toBeNull();
    // It can be changed again.
    mutate(state, f.change(state, f.id, { amount: 3 }), on(today, '12:05'));
  });
  it('asks an earlier release to reload while the date of the change is unclear', () => {
    const f = planned();
    const change = f.change(f.state, f.id, { amount: 2 });
    const state = mutate(f.state, change, on(today, '01:00'));
    for (const id of [f.id, change.id])
      expect(() =>
        apply(state, press(id, 'discontinued'), on(today, '02:00')),
      ).toThrow('Reload MedKit');
  });
  it('is not stopped by a form that stayed open until the change had started', () => {
    const f = planned();
    const change = f.change(f.state, f.id, { startOn: '2026-11-15' });
    const state = mutate(f.state, change, on(today));
    const opened = planOf(state, f.id, '2026-11-14')!;
    // Stopping only the version before the change would leave the new one active.
    for (const status of ['paused', 'discontinued'] as const)
      expect(() =>
        apply(state, statusCommands(opened, status), on('2026-11-15', '12:30')),
      ).toThrow('changed after you opened it');
    expect(() => checkPlan(state, opened)).toThrow(
      'changed after you opened it',
    );
    const now = planOf(state, f.id, '2026-11-15')!;
    const stopped = apply(
      state,
      statusCommands(now, 'discontinued'),
      on('2026-11-15', '12:30'),
    );
    expect(activeMedications(stopped, '2026-11-15')).toEqual([]);
  });
  it('can still be stopped after an earlier release stopped only a part of it', () => {
    const f = planned();
    const change = f.change(f.state, f.id, { startOn: '2026-11-15' });
    const state = structuredClone(mutate(f.state, change, on(today)));
    row(state, f.id).status = 'discontinued';
    const plan = planOf(state, f.id, today)!;
    expect(plan.upcoming!.id).toBe(change.id);
    const stopped = apply(state, statusCommands(plan, 'discontinued'));
    expect(activeMedications(stopped, '2026-11-20')).toEqual([]);
    expect(planOf(stopped, f.id, today)!.upcoming).toBeNull();
  });
  it('is changed only by a form that knows whether it has started', () => {
    const f = planned();
    const change = f.change(f.state, f.id, { startOn: '2026-11-20' });
    expect(() =>
      mutate(f.state, { ...change, started: false }, on(today)),
    ).toThrow('changed after you opened it');
    const later = planned({ startOn: '2026-11-15' });
    const early = later.change(later.state, later.id, {
      startOn: '2026-11-20',
    });
    expect(() =>
      mutate(later.state, { ...early, started: true }, on(today)),
    ).toThrow('changed after you opened it');
  });
  it('says in the history whether a change was cancelled or replaced', () => {
    const f = planned();
    const first = f.change(f.state, f.id, { startOn: '2026-11-15' });
    let state = mutate(f.state, first, on(today));
    const plan = planOf(state, f.id, today)!;
    state = mutate(
      state,
      { type: 'regimen.keep', id: f.id, seen: plan.seen },
      on(today, '12:01'),
    );
    const second = f.change(state, f.id, { startOn: '2026-11-16' });
    state = mutate(state, second, on(today, '12:02'));
    const third = f.change(state, f.id, { startOn: '2026-11-17' });
    state = mutate(state, third, on(today, '12:03'));
    const detail = (id: string) =>
      healthTimeline(state, english).find((entry) => entry.id === id)!.detail;
    expect(detail(first.id)).toContain('Change cancelled');
    expect(detail(second.id)).toContain('Replaced by a later change');
    expect(detail(third.id)).not.toMatch(/cancelled|replaced/i);
    state = apply(
      state,
      statusCommands(planOf(state, f.id, today)!, 'discontinued'),
      on(today, '12:04'),
    );
    // Without this, the last entry would still read as the plan of today.
    expect(healthTimeline(state, english)[0]).toMatchObject({
      at: on(today, '12:04'),
      detail: 'Plan discontinued',
    });
    expect(
      healthTimeline(state, english).filter(({ detail }) =>
        detail.includes('Plan discontinued'),
      ),
    ).toHaveLength(1);
  });
  it('is checked with its planned change after the label of the medicine changed', () => {
    const f = planned();
    const relabel: Command = {
      type: 'medicine.save',
      id: f.medicineId,
      data: {
        ...medicineInput,
        ingredients: [{ name: 'Paracetamol', amount: 650, unit: 'mg', per: 1 }],
      },
    };
    const found = (state: State) =>
      assessRecords(state, english, on(today, '13:00')).findings.filter(
        ({ code }) => code === 'changed-plan-formulation',
      ).length;
    // The version of today is still for the old label.
    let state = mutate(f.state, relabel, on(today));
    const change = f.change(state, f.id, { startOn: '2026-11-15' });
    state = mutate(state, change, on(today, '12:01'));
    expect(found(state)).toBe(1);
    // A change from today is for the new one.
    const fixed = f.change(f.state, f.id, { startOn: today });
    expect(
      found(mutate(mutate(f.state, relabel, on(today)), fixed, on(today))),
    ).toBe(0);
    expect(
      found(
        apply(
          state,
          statusCommands(planOf(state, f.id, today)!, 'completed'),
          on(today, '12:02'),
        ),
      ),
    ).toBe(0);
  });
  it('cannot be changed while the medicine is in the archive', () => {
    const f = planned();
    const state = structuredClone(f.state);
    state.medicines[0]!.archived = true;
    expect(() => mutate(state, f.change(state, f.id, {}), on(today))).toThrow(
      'Restore this medicine',
    );
  });
});

describe('a backup', () => {
  const restore = (state: State): State =>
    validateState(
      exportSchema.parse(
        JSON.parse(
          JSON.stringify({ format: 'medkit', exportedAt: now, state }),
        ),
      ).state,
    );
  it('keeps the versions, and the plan can change again', () => {
    const f = planned({ endOn: '2026-12-24' });
    const second = f.change(f.state, f.id, { amount: 2 });
    let state = mutate(f.state, second, on(today));
    const third = f.change(state, second.id, { startOn: '2026-11-15' });
    state = mutate(state, third, on(today, '12:01'));
    const restored = restore(state);
    expect(restored).toEqual(state);
    expect(restored.schemaVersion).toBe(1);
    expect(listPlans(restored, today)).toEqual(listPlans(state, today));
    const next = mutate(
      restored,
      keep(restored, second.id),
      on(today, '12:02'),
    );
    expect(planOf(next, f.id, today)).toMatchObject({
      current: { id: second.id, endOn: null },
      upcoming: null,
      earlier: [{ id: f.id }],
    });
    expect(
      mutate(next, f.change(next, second.id, {}), on(today, '12:03')).regimens,
    ).toHaveLength(4);
  });
  it('from before plans could change still works', () => {
    const f = planned();
    const old = restore(f.state);
    expect(old.audit.some((entry) => entry.action === 'regimen.change')).toBe(
      false,
    );
    expect(planOf(old, f.id, today)).toMatchObject({
      current: row(old, f.id),
      upcoming: null,
      earlier: [],
      since: '2026-11-01',
    });
    // That release sent no `seen`.
    const paused = mutate(
      old,
      { type: 'regimen.status', id: f.id, status: 'paused' },
      on(today),
    );
    expect(row(paused, f.id).status).toBe('paused');
    const change = f.change(old, f.id, { amount: 2 });
    expect(versionOn(mutate(old, change, on(today)), f.id, today)!.id).toBe(
      change.id,
    );
  });
});

describe('a damaged audit trail', () => {
  /** Turns an endless loop into a failure, because a time limit cannot stop one. */
  function limited<T>(read: () => T): T {
    const { get } = Map.prototype;
    let left = 10_000;
    Map.prototype.get = function (key) {
      if (!left--) throw new Error('This loop does not end.');
      return get.call(this, key);
    };
    try {
      return read();
    } finally {
      Map.prototype.get = get;
    }
  }
  const missing = randomUUID();
  type Link = [action: string, plan: 'a' | 'b' | 'missing'];
  it.each<[string, Link[]]>([
    [
      'a missing earlier version',
      [
        ['replace', 'missing'],
        ['change', 'b'],
      ],
    ],
    [
      'a missing later version',
      [
        ['replace', 'a'],
        ['change', 'missing'],
      ],
    ],
    [
      'a missing later version of a withdrawn one',
      [
        ['withdraw', 'a'],
        ['change', 'missing'],
      ],
    ],
    [
      'the wrong order',
      [
        ['change', 'b'],
        ['replace', 'a'],
      ],
    ],
    [
      'one half of a link',
      [
        ['change', 'b'],
        ['withdraw', 'a'],
      ],
    ],
    [
      'a cancelled change that nobody planned',
      [
        ['keep', 'a'],
        ['keep', 'missing'],
      ],
    ],
    [
      'a plan that replaces itself',
      [
        ['replace', 'a'],
        ['change', 'a'],
      ],
    ],
    [
      'two plans that replace each other',
      [
        ['replace', 'a'],
        ['change', 'b'],
        ['replace', 'b'],
        ['change', 'a'],
      ],
    ],
  ])('with %s still shows every open plan once', (_name, links) => {
    const f = planned();
    const b = randomUUID();
    const state = mutate(f.state, { type: 'regimen.add', id: b, data: f.base });
    const ids = { a: f.id, b, missing };
    const operation = randomUUID();
    state.audit = [
      ...state.audit,
      ...links.map(([action, plan]) => ({
        id: operation,
        at: now,
        action: `regimen.${action}`,
        entityId: ids[plan],
      })),
    ];
    const restored = validateState(state);
    limited(() => {
      const plans = listPlans(restored, today);
      const shown = plans.flatMap((plan) => [
        plan.current.id,
        ...(plan.upcoming ? [plan.upcoming.id] : []),
        ...plan.earlier.map((item) => item.id),
      ]);
      expect(shown.sort()).toEqual([f.id, b].sort());
      for (const id of [f.id, b]) {
        expect(planOf(restored, id, today)?.current).toBeDefined();
        versionOn(restored, id, today);
        dosesToday(restored, id, today);
      }
      plannedChanges(restored, today);
      healthTimeline(restored, english);
    });
  });
});

describe('the day of a dose', () => {
  const before = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
  it('counts the dose of this morning for the plan that was changed at noon', () => {
    useZone('Asia/Singapore');
    const f = planned({ startOn: today });
    // The plan starts today, so the change leaves no day to the first version.
    let state = mutate(f.state, f.dose(f.id, on(today, '00:10')), on(today));
    const change = f.change(state, f.id, { amount: 2 });
    state = mutate(state, change, on(today, '12:05'));
    const morning = state.doses[0]!;
    expect(dosesToday(state, change.id, today)).toEqual([morning]);
    const evening = f.dose(change.id, on(today, '13:00'));
    state = mutate(state, evening, on(today, '13:00'));
    for (const id of [f.id, change.id])
      expect(dosesToday(state, id, today).map((dose) => dose.id)).toEqual([
        morning.id,
        evening.id,
      ]);
    expect(dosesToday(state, change.id, '2026-11-10')).toEqual([]);
    state = mutate(
      state,
      { type: 'dose.void', id: morning.id, reason: 'Wrong', returnStock: true },
      on(today, '14:00'),
    );
    expect(dosesToday(state, change.id, today)).toHaveLength(1);
    expect(state.doses[0]!.regimenId).toBe(f.id);
  });
  it('does not count the dose of another plan of the same medicine', () => {
    useZone('UTC');
    const f = planned();
    const other = randomUUID();
    let state = mutate(f.state, {
      type: 'regimen.add',
      id: other,
      data: f.base,
    });
    state = mutate(state, f.dose(other, on(today, '08:00')), on(today));
    state = mutate(state, f.change(state, f.id, {}), on(today));
    expect(dosesToday(state, f.id, today)).toEqual([]);
    expect(dosesToday(state, other, today)).toHaveLength(1);
  });
  // The new version starts on 9 March, or in the second case on 2 November.
  it.each([
    [
      'Asia/Singapore',
      '2026-03-09',
      on('2026-03-08', '15:59'),
      on('2026-03-08', '16:00'),
    ],
    [
      'America/Los_Angeles',
      '2026-03-09',
      on('2026-03-09', '06:59'),
      on('2026-03-09', '07:00'),
    ],
    [
      'America/Los_Angeles',
      '2026-11-02',
      on('2026-11-02', '07:59'),
      on('2026-11-02', '08:00'),
    ],
    [
      'Asia/Kathmandu',
      '2026-03-09',
      on('2026-03-08', '18:14'),
      on('2026-03-08', '18:15'),
    ],
    [
      'Pacific/Kiritimati',
      '2026-03-09',
      on('2026-03-08', '09:59'),
      on('2026-03-08', '10:00'),
    ],
  ])(
    'in %s uses the version of that day around midnight before %s',
    (zone, startOn, lastMinute, midnight) => {
      useZone(zone);
      const f = planned({ startOn: '2026-01-01' });
      const change = f.change(f.state, f.id, { startOn }, '2026-03-01');
      const state = mutate(f.state, change, on('2026-03-01'));
      expect(versionOn(state, f.id, localDate(lastMinute))!.id).toBe(f.id);
      expect(versionOn(state, f.id, localDate(midnight))!.id).toBe(change.id);
      expect(versionOn(state, change.id, '2025-12-31')).toBeUndefined();
    },
  );
});
