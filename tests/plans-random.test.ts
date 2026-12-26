import { afterAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  planOf,
  isFinished,
  statusCommand,
  versionOn,
  type Plan,
} from '../src/application/plans';
import { activeMedications, dosesToday } from '../src/application/queries';
import { DomainError, type Command } from '../src/domain/commands';
import { validateState } from '../src/domain/invariants';
import { exportSchema, type Regimen, type State } from '../src/domain/model';
import { transition } from '../src/domain/transition';
import { fixture } from './fixtures';
import { check, runs, type Random } from './random';
import { useZone, zones } from './zones';

const statusCommands = (plan: Plan, status: Status) =>
  isFinished(plan.current) ? [] : [statusCommand(plan, status)];

type Status = Regimen['status'];
type Said = { amount: number; times: string[] };
type Step =
  /** `from` counts days from today, and `lasts` counts days from the start. */
  | ({ do: 'change'; from: number; lasts: number | null } & Said)
  | { do: 'cancel the change' }
  | { do: 'status'; status: Status }
  | { do: 'dose'; hours: number }
  | { do: 'wait'; hours: number }
  | { do: 'fly'; zone: (typeof zones)[number] }
  | { do: 'old tab'; tab: number; press: 'change' | 'cancel' | Status }
  | { do: 'repeat'; operation: number }
  | { do: 'back up and restore' };

const statuses = ['active', 'paused', 'completed', 'discontinued'] as const;
const times = [['08:00'], ['08:00', '20:00'], ['12:30']];

function steps(random: Random): Step[] {
  const change = (): Step => ({
    do: 'change',
    from: random.pick([-3, 0, 0, 0, 1, 1, 2, 5, 12]),
    lasts: random.chance(0.6) ? null : random.int(9),
    amount: 1 + random.int(6),
    times: random.pick(times),
  });
  const one = (): Step => {
    switch (random.int(18)) {
      case 0:
      case 1:
      case 2:
      case 3:
      case 4:
        return change();
      case 5:
      case 6:
        return { do: 'cancel the change' };
      case 7:
      case 8:
        return {
          do: 'status',
          // A finished plan ends the run early, so most runs only pause.
          status: random.pick(
            random.chance(0.8) ? ['active', 'paused'] : statuses,
          ),
        };
      case 9:
        return { do: 'dose', hours: random.int(30) };
      case 10:
      case 11:
        return {
          do: 'old tab',
          tab: random.int(12),
          press: random.pick(['change', 'cancel', ...statuses]),
        };
      case 12:
        return { do: 'repeat', operation: random.int(12) };
      case 13:
        return { do: 'back up and restore' };
      case 14:
        return { do: 'fly', zone: random.pick(zones) };
      default:
        return {
          do: 'wait',
          hours: random.chance(0.7) ? random.int(30) : random.int(200),
        };
    }
  };
  return [
    { do: 'fly', zone: random.pick(zones) },
    ...Array.from({ length: 5 + random.int(25) }, one),
  ];
}

/** Days are numbers here: MedKit's own date functions must not check themselves. */
const firstDay = Date.UTC(2026, 9, 20) / 86_400_000;
const dateOf = (day: number) =>
  new Date((firstDay + day) * 86_400_000).toISOString().slice(0, 10);
const calendars = new Map<string, Intl.DateTimeFormat>(
  [...zones, 'Etc/GMT+12'].map((timeZone) => [
    timeZone,
    new Intl.DateTimeFormat('en-CA', { timeZone }),
  ]),
);
const dayIn = (zone: string, at: number) =>
  Date.parse(calendars.get(zone)!.format(at)) / 86_400_000 - firstDay;

interface Version extends Said {
  id: string;
  status: Status;
  /** It took the place of a version that never applied. */
  instead: boolean;
  /** The last day that was planned for it, without a later change. */
  last: number;
}
type Calendar = (Version | undefined)[];
const lastDay = 400;

/** A paper calendar: for each day, what to take. It holds no dates of a plan. */
class Ledger {
  days: Calendar = [];
  operations = 0;
  constructor(id: string, said: Said, from: number, last: number | null) {
    this.write({ id, ...said, status: 'active' }, from, last, []);
  }
  private write(
    version: Omit<Version, 'instead' | 'last'>,
    from: number,
    last: number | null,
    base: Calendar,
    instead = false,
  ) {
    const added = {
      ...version,
      instead,
      last: last ?? lastDay,
    };
    this.days = Array.from({ length: lastDay }, (_, day) =>
      day < from ? base[day] : day <= (last ?? lastDay) ? added : undefined,
    );
  }
  /** The version of the last day with one, or the first version before the plan starts. */
  current(today: number): Version {
    return (
      this.days.slice(0, today + 1).findLast((version) => version) ??
      this.days.find((version) => version)!
    );
  }
  later(today: number): Version[] {
    const current = this.current(today);
    const all = [...new Set(this.days.filter((version) => !!version))];
    return all.slice(all.indexOf(current) + 1);
  }
  /** The calendar without a planned change: the current version goes on until its own last day. */
  private withoutLater(today: number): Calendar {
    const current = this.current(today);
    const [next] = this.later(today);
    if (!next) return this.days;
    const start = this.days.indexOf(current);
    const change = this.days.indexOf(next);
    return this.days.map((version, day) =>
      day < change
        ? version
        : day >= start && day <= current.last
          ? current
          : undefined,
    );
  }
  upcoming(today: number): Version | undefined {
    const [next] = this.later(today);
    return next && !this.finished(next) ? next : undefined;
  }
  since(today: number): number {
    let day = this.days.indexOf(this.current(today));
    while (this.days[day - 1]) day--;
    return day;
  }
  finished = ({ status }: Version) =>
    status === 'completed' || status === 'discontinued';
  /**
   * A flight to the west can bring back the day before a change. The person can then take the
   * change back, unless they did something else with the new version in the meantime.
   */
  private canTakeBack(today: number) {
    const [next, ...more] = this.later(today);
    return !next || (!more.length && !next.instead);
  }
  change(
    today: number,
    from: number,
    version: Said & { id: string },
    last: number | null,
  ) {
    const current = this.current(today);
    if (from < today || this.finished(current) || !this.canTakeBack(today))
      return null;
    return () => {
      this.operations++;
      const base = this.withoutLater(today);
      const start = base.indexOf(current);
      const unused = start > today || start >= from;
      this.write(
        { ...version, status: current.status },
        from,
        last,
        unused
          ? base.map((item) => (item === current ? undefined : item))
          : base,
        unused && base.some((item) => item && item !== current),
      );
    };
  }
  cancel(today: number) {
    const current = this.current(today);
    if (
      this.finished(current) ||
      !this.later(today).length ||
      !this.canTakeBack(today)
    )
      return null;
    return () => {
      this.operations++;
      this.days = this.withoutLater(today);
    };
  }
  /** `still` is the earliest day that has not ended somewhere. */
  status(today: number, status: Status, still: number) {
    this.operations++;
    const current = this.current(today);
    const finishes = status === 'completed' || status === 'discontinued';
    // A change that did not start is not a part of a finished plan.
    if (finishes) this.days = this.withoutLater(today);
    for (const version of new Set(
      this.days.filter(
        (item) =>
          item &&
          (this.days.indexOf(item) >= this.days.indexOf(current) ||
            this.days.lastIndexOf(item) >= still),
      ),
    ))
      if (!this.finished(version!)) Object.assign(version!, { status });
  }
}

/** What a version said about its days. Its end date and status can change later. */
const said = (plan: Regimen | undefined) => {
  if (!plan) return null;
  const { endOn, status, updatedAt, ...rest } = plan;
  return JSON.stringify(rest);
};

function runSteps(list: Step[]) {
  const f = fixture();
  let now = Date.parse('2026-10-24T09:20:00.000Z');
  let zone: string = 'UTC';
  useZone(zone);
  let state = f.state;
  const planId = randomUUID();
  const sent: { operationId: string; commands: Command[] }[] = [];
  const tabs: { plan: Plan; operations: number }[] = [];
  const doses: { id: string; at: number }[] = [];
  const data = (
    from: number,
    last: number | null,
    { amount, times }: Said,
  ) => ({
    medicineId: f.medicineId,
    amount,
    unit: 'tablet' as const,
    instructions: `Take ${amount}`,
    kind: 'scheduled' as const,
    times,
    startOn: dateOf(from),
    endOn: last === null ? null : dateOf(last),
    source: 'user' as const,
    episodeId: null,
  });
  /** Sends the commands, and compares the answer with what the ledger expects. */
  const send = (commands: Command[], write: (() => void) | null) => {
    now += 1000;
    const mutation = { operationId: randomUUID(), commands };
    const before = JSON.stringify(state);
    let next: State | undefined;
    let refused: unknown;
    try {
      next = transition(state, mutation, new Date(now).toISOString());
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      refused = error;
    }
    if (JSON.stringify(state) !== before)
      throw new Error('A change edited the records that it started from.');
    if (!write) {
      if (next) throw new Error('MedKit saved a change it must refuse.');
      return;
    }
    if (!next) throw refused;
    write();
    sent.push(mutation);
    state = next;
  };
  const start = dayIn(zone, now) + 2;
  const first = { amount: 1, times: ['08:00'] };
  const ledger = new Ledger(planId, first, start, start + 30);
  send(
    [{ type: 'regimen.add', id: planId, data: data(start, start + 30, first) }],
    () => {},
  );
  const changeCommand = (
    plan: Plan,
    today: number,
    from: number,
    last: number | null,
    content: Said,
  ): Extract<Command, { type: 'regimen.change' }> => ({
    type: 'regimen.change',
    id: randomUUID(),
    replaces: plan.current.id,
    seen: plan.seen,
    started: plan.current.startOn <= dateOf(today),
    data: data(from, last, content),
  });
  const cancelCommand = (plan: Plan): Command => ({
    type: 'regimen.keep',
    id: plan.current.id,
    seen: plan.seen,
  });

  for (const step of list) {
    if (step.do === 'wait') now += step.hours * 3_600_000;
    if (step.do === 'fly') useZone((zone = step.zone));
    const today = dayIn(zone, now);
    const plan = planOf(state, planId, dateOf(today))!;
    const before = state;
    switch (step.do) {
      case 'change': {
        const from = today + step.from;
        const last = step.lasts === null ? null : from + step.lasts;
        const command = changeCommand(plan, today, from, last, step);
        send(
          [command],
          ledger.change(today, from, { ...step, id: command.id }, last),
        );
        break;
      }
      case 'cancel the change':
        send([cancelCommand(plan)], ledger.cancel(today));
        break;
      case 'status': {
        const commands = statusCommands(plan, step.status);
        expect(commands.length > 0).toBe(
          !ledger.finished(ledger.current(today)),
        );
        if (commands.length)
          send(commands, () =>
            ledger.status(today, step.status, dayIn('Etc/GMT+12', now)),
          );
        break;
      }
      case 'dose': {
        const command = f.dose(0.1);
        const at = now - step.hours * 3_600_000;
        Object.assign(command.data, {
          regimenId: ledger.current(today).id,
          at: new Date(at).toISOString(),
          deductStock: false,
        });
        send([command], () => doses.push({ id: command.id, at }));
        break;
      }
      case 'old tab': {
        const tab = tabs[step.tab % (tabs.length || 1)];
        // Without a later operation, the tab is not out of date.
        if (!tab || tab.operations === ledger.operations) break;
        const commands =
          step.press === 'change'
            ? [changeCommand(tab.plan, today, today, null, first)]
            : step.press === 'cancel'
              ? [cancelCommand(tab.plan)]
              : statusCommands(tab.plan, step.press);
        if (commands.length) send(commands, null);
        break;
      }
      case 'repeat': {
        const again = sent[step.operation % sent.length]!;
        expect(transition(state, again, new Date(now).toISOString())).toBe(
          state,
        );
        break;
      }
      case 'back up and restore': {
        const file = JSON.stringify({
          format: 'medkit',
          exportedAt: new Date(now).toISOString(),
          state,
        });
        state = validateState(exportSchema.parse(JSON.parse(file)).state);
        expect(state).toEqual(before);
      }
    }

    // Nothing that already happened may change.
    if (!isDeepStrictEqual(state.batches, before.batches))
      throw new Error('A stock count changed.');
    if (
      JSON.stringify(state.doses.slice(0, before.doses.length)) !==
      JSON.stringify(before.doses)
    )
      throw new Error('A stored dose changed.');
    for (let day = 0; day < today; day++)
      if (
        said(versionOn(state, planId, dateOf(day))) !==
        said(versionOn(before, planId, dateOf(day)))
      )
        throw new Error(`The plan of ${dateOf(day)} changed afterwards.`);

    // Every day has the version of the calendar, or none.
    for (let day = 0; day < today + 40; day++) {
      const wanted = ledger.days[day];
      const found = versionOn(state, planId, dateOf(day));
      expect(
        found && [found.id, found.amount, found.times, found.status],
        dateOf(day),
      ).toEqual(
        wanted && [wanted.id, wanted.amount, wanted.times, wanted.status],
      );
      expect(
        activeMedications(state, dateOf(day)).map((item) => item.id),
        `active on ${dateOf(day)}`,
      ).toEqual(wanted?.status === 'active' ? [wanted.id] : []);
    }
    const shown = planOf(state, planId, dateOf(today))!;
    expect(shown.current.id).toBe(ledger.current(today).id);
    expect(shown.upcoming?.id).toBe(ledger.upcoming(today)?.id);
    expect(shown.since).toBe(dateOf(ledger.since(today)));
    expect(
      dosesToday(state, shown.current.id, dateOf(today)).map((dose) => dose.id),
    ).toEqual(
      doses
        .filter((dose) => dayIn(zone, dose.at) === today)
        .sort((a, b) => a.at - b.at)
        .map((dose) => dose.id),
    );
    tabs.push({ plan: shown, operations: ledger.operations });
  }
}

const timeZone = process.env.TZ;
afterAll(() => {
  if (timeZone === undefined) delete process.env.TZ;
  else process.env.TZ = timeZone;
});
it('random changes of a plan match a paper calendar', async () => {
  await check({ runs: runs * 2, seed: 1, steps }, runSteps);
});
