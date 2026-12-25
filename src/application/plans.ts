import type { Command } from '../domain/commands';
import {
  dayBefore,
  localDate,
  type Dose,
  type Regimen,
  type State,
} from '../domain/model';
import { planLinks } from '../domain/plan-links';
import type { Localizer } from '../i18n';

/** What a person sees as one plan: the version of today, a planned change, and earlier versions. */
export interface Plan {
  /** The version of today, or the first one when the plan has not started. */
  current: Regimen;
  /** A change that starts on a later date. */
  upcoming: Regimen | null;
  /** Every open version after this one. After a flight to the west there can be two. */
  later: Regimen[];
  /** Versions that no longer apply, the last one first. */
  earlier: Regimen[];
  /** The first day of the plan, without a break up to the current version. */
  since: string;
}

export const isFinished = (plan: Regimen) =>
  ['completed', 'discontinued'].includes(plan.status);

/** The first version of the plan that this version belongs to. */
function origin(state: State, planId: string): string {
  const { previous } = planLinks(state);
  let id = planId;
  while (previous.has(id)) id = previous.get(id)!;
  return id;
}

/** The versions that applied or will apply, in order, without a replaced or cancelled change. */
function versions(state: State, planId: string): Regimen[] {
  const { next, unused } = planLinks(state);
  const list: Regimen[] = [];
  for (
    let id: string | undefined = origin(state, planId);
    id;
    id = next.get(id)
  ) {
    const plan = state.regimens.find((item) => item.id === id);
    if (plan && !unused.has(id)) list.push(plan);
  }
  return list;
}

function describePlan(state: State, planId: string, today: string): Plan {
  const list = versions(state, planId);
  const started = list.findLastIndex((plan) => plan.startOn <= today);
  const index = Math.max(started, 0);
  const current = list[index]!;
  const later = list.slice(index + 1).filter((plan) => !isFinished(plan));
  const earlier = list.slice(0, index);
  const since = earlier.reduceRight(
    (date, plan) => (plan.endOn === dayBefore(date) ? plan.startOn : date),
    current.startOn,
  );
  return {
    current,
    upcoming: later[0] ?? null,
    later,
    earlier: earlier.reverse(),
    since,
  };
}

/** Every plan once, however often it changed. The oldest plan comes first. */
export function listPlans(state: State, today = localDate()): Plan[] {
  const { previous } = planLinks(state);
  return state.regimens
    .filter((plan) => !previous.has(plan.id))
    .map((plan) => describePlan(state, plan.id, today));
}

export function planOf(
  state: State,
  planId: string,
  today = localDate(),
): Plan | undefined {
  return state.regimens.some((plan) => plan.id === planId)
    ? describePlan(state, planId, today)
    : undefined;
}

/** The version whose dates include this one. A dose belongs to the plan of its own day. */
export function versionOn(state: State, planId: string, date: string) {
  return versions(state, planId).find(
    (plan) => plan.startOn <= date && (!plan.endOn || plan.endOn >= date),
  );
}

/** Whether a dose was recorded for any version of this plan. */
export function isDoseOf(state: State, planId: string, dose: Dose): boolean {
  return (
    dose.regimenId === planId ||
    (!!dose.regimenId &&
      origin(state, dose.regimenId) === origin(state, planId))
  );
}

/** A decision about a plan also covers its planned change, so a stopped plan stays stopped. */
export function statusCommands(
  plan: Pick<Plan, 'current' | 'later'>,
  status: Regimen['status'],
): Command[] {
  return [plan.current, ...plan.later]
    .filter((version) => !isFinished(version))
    .map((version): Command => ({
      type: 'regimen.status',
      id: version.id,
      status,
      seen: version.updatedAt,
    }));
}

type Planned = Pick<Regimen, 'kind' | 'times'>;
/** When a plan is due: its times, or as needed. */
export function planTimes(plan: Planned, { tr, list }: Localizer): string {
  return plan.kind === 'as-needed'
    ? tr('common.asNeeded')
    : list([...plan.times].sort());
}
