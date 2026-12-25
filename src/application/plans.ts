import type { Command } from '../domain/commands';
import {
  dayBefore,
  localDate,
  roundQuantity,
  type Dose,
  type MedicineSnapshot,
  type Regimen,
  type State,
} from '../domain/model';
import { lastUpdate, planLinks } from '../domain/plan-links';
import { userError, type Localizer } from '../i18n';

/** What a person sees as one plan: the version of today, a planned change, and earlier versions. */
export interface Plan {
  /** The version of today, or the first one when the plan has not started. */
  current: Regimen;
  /** A change that starts on a later date. */
  upcoming: Regimen | null;
  /** Versions that no longer apply, the last one first. */
  earlier: Regimen[];
  /** The first day of the plan, without a break up to the current version. */
  since: string;
  /** When any version was last updated. A command names it, so that an old form is refused. */
  seen: string;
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
  const later = list[index + 1];
  const earlier = list.slice(0, index);
  const since = earlier.reduceRight(
    (date, plan) => (plan.endOn === dayBefore(date) ? plan.startOn : date),
    current.startOn,
  );
  return {
    current,
    upcoming: later && !isFinished(later) ? later : null,
    earlier: earlier.reverse(),
    since,
    seen: lastUpdate(state, current),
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

/** Midnight can pass while a form is open, and then another version applies. */
export function checkPlan(state: State, opened: Plan) {
  const plan = planOf(state, opened.current.id);
  if (
    plan?.current.id !== opened.current.id ||
    plan.upcoming?.id !== opened.upcoming?.id
  )
    throw userError('error.planChanged');
}

/** The version whose dates include this one. A dose belongs to the plan of its own day. */
export function versionOn(state: State, planId: string, date: string) {
  return versions(state, planId).find(
    (plan) => plan.startOn <= date && (!plan.endOn || plan.endOn >= date),
  );
}

/** Only a plan for the formulation of today can be linked to a dose. */
export function canLink(state: State, plan: Regimen): boolean {
  const medicine = state.medicines.find((item) => item.id === plan.medicineId);
  return (
    JSON.stringify(plan.medicine.ingredients) ===
    JSON.stringify(medicine?.ingredients)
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

/** The end of a plan. The day before a planned change is not one. */
export function planEnd({
  current,
  upcoming,
}: Pick<Plan, 'current' | 'upcoming'>): string | null {
  return upcoming && current.endOn === dayBefore(upcoming.startOn)
    ? null
    : current.endOn;
}

/** An earlier release can finish the current version alone. Its planned change is still open. */
export const openVersion = ({
  current,
  upcoming,
}: Pick<Plan, 'current' | 'upcoming'>): Regimen | null =>
  isFinished(current) ? upcoming : current;

/** One decision covers the whole plan, also a planned change. */
export const statusCommand = (
  { current, upcoming, seen }: Pick<Plan, 'current' | 'upcoming' | 'seen'>,
  status: Regimen['status'],
): Command => ({
  type: 'regimen.status',
  id: (openVersion({ current, upcoming }) ?? current).id,
  status,
  seen,
});

type Planned = Pick<Regimen, 'kind' | 'times'>;
/** When a plan is due: its times, or as needed. */
export function planTimes(plan: Planned, { tr, list }: Localizer): string {
  return plan.kind === 'as-needed'
    ? tr('common.asNeeded')
    : list([...plan.times].sort());
}

export type PlanInput = Pick<
  Regimen,
  | 'amount'
  | 'unit'
  | 'kind'
  | 'times'
  | 'instructions'
  | 'startOn'
  | 'endOn'
  | 'source'
  | 'episodeId'
> & { medicine: Pick<MedicineSnapshot, 'name' | 'ingredients' | 'unit'> };

export interface PlanRow {
  field:
    | 'medicine'
    | 'ingredients'
    | 'amount'
    | 'times'
    | 'instructions'
    | 'start'
    | 'end'
    | 'source'
    | 'episode';
  label: string;
  before: string;
  after: string;
  changed: boolean;
}

/** Every part of a plan before and after a change, in the words of the screen. */
export function comparePlans(
  state: State,
  before: PlanInput,
  after: PlanInput,
  i18n: Localizer,
): PlanRow[] {
  const { tr } = i18n;
  const describe = (plan: PlanInput): Record<PlanRow['field'], string> => ({
    medicine: plan.medicine.name,
    ingredients:
      plan.medicine.ingredients
        .map(({ name, amount, unit, per }) => {
          const facts = {
            ingredient: name,
            strengthUnit: unit,
            per,
            unit: i18n.unit(plan.medicine.unit),
          };
          return amount === null
            ? tr('review.ingredientUnknown', facts)
            : tr('review.ingredient', { ...facts, amount });
        })
        .join(tr('review.ingredientSeparator')) || tr('common.notRecorded'),
    amount: i18n.quantity(roundQuantity(plan.amount), plan.unit),
    times: planTimes(plan, i18n),
    instructions: plan.instructions.trim(),
    start: i18n.date(plan.startOn),
    end: plan.endOn ? i18n.date(plan.endOn) : tr('plans.noEndDate'),
    source: tr(`plans.source_${plan.source}`),
    episode:
      state.episodes.find((item) => item.id === plan.episodeId)?.title ??
      tr('forms.noEpisode'),
  });
  const old = describe(before);
  const next = describe(after);
  return (Object.keys(old) as PlanRow['field'][]).map((field) => ({
    field,
    label: tr(`plans.field_${field}`),
    before: old[field],
    after: next[field],
    changed: old[field] !== next[field],
  }));
}

/** One line, such as "1 tablet · 08:00, 20:00". */
export const planBrief = (
  plan: Planned & Pick<Regimen, 'amount' | 'unit'>,
  i18n: Localizer,
) => `${i18n.quantity(plan.amount, plan.unit)} · ${planTimes(plan, i18n)}`;
