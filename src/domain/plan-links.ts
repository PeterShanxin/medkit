import type { Regimen, State } from './model';

/**
 * A changed plan is a new record, so that the earlier version and its doses stay as they were.
 * The audit trail links the two. The record format stays the same, so an earlier release of the
 * app, an older backup and another client can still read the records.
 */
export interface PlanLinks {
  /** The version that a plan replaced. */
  previous: Map<string, string>;
  /** The version that replaces a plan, without a planned change that was cancelled. */
  next: Map<string, string>;
  /** Versions that were replaced before they applied for a whole day. */
  unused: Set<string>;
  /** Changes that were taken back before they started. */
  cancelled: Set<string>;
  /** The end date that a replaced version had before the change. */
  plannedEnd: Map<string, string | null>;
}

/** The trail only grows, so its length says whether the links are up to date. */
const known = new WeakMap<
  State['audit'],
  { length: number; links: PlanLinks }
>();

export function planLinks({
  audit,
  regimens,
}: Pick<State, 'audit' | 'regimens'>): PlanLinks {
  const saved = known.get(audit);
  if (saved?.length === audit.length) return saved.links;
  const links: PlanLinks = {
    previous: new Map(),
    next: new Map(),
    unused: new Set(),
    cancelled: new Set(),
    plannedEnd: new Map(),
  };
  const ids = new Set(regimens.map((plan) => plan.id));
  const linked = new Set<string>();
  audit.forEach((entry, index) => {
    if (entry.action === 'regimen.keep') {
      const change = links.next.get(entry.entityId);
      if (change) links.cancelled.add(change);
      links.next.delete(entry.entityId);
    }
    if (entry.action !== 'regimen.change') return;
    const replaced = audit[index - 1];
    if (
      replaced?.id !== entry.id ||
      !['regimen.replace', 'regimen.withdraw'].includes(replaced.action) ||
      // A damaged trail can name a missing plan, or link plans in a circle.
      !ids.has(entry.entityId) ||
      !ids.has(replaced.entityId) ||
      entry.entityId === replaced.entityId ||
      linked.has(entry.entityId)
    )
      return;
    linked.add(entry.entityId).add(replaced.entityId);
    links.previous.set(entry.entityId, replaced.entityId);
    links.next.set(replaced.entityId, entry.entityId);
    links.plannedEnd.set(replaced.entityId, replaced.reason || null);
    if (replaced.action === 'regimen.withdraw')
      links.unused.add(replaced.entityId);
  });
  known.set(audit, { length: audit.length, links });
  return links;
}

/** The end date of a plan, as if a change that starts later was not planned. */
export function plannedEnd(state: State, plan: Regimen): string | null {
  const { next, plannedEnd } = planLinks(state);
  return next.has(plan.id) ? (plannedEnd.get(plan.id) ?? null) : plan.endOn;
}

/** When any version of a plan was last updated. It shows whether a form is out of date. */
export function lastUpdate(state: State, plan: Regimen): string {
  const { previous, next } = planLinks(state);
  const version = (id: string | undefined) =>
    state.regimens.find((item) => item.id === id);
  let last = plan.updatedAt;
  for (const links of [previous, next])
    for (
      let item = version(links.get(plan.id));
      item;
      item = version(links.get(item.id))
    )
      if (Date.parse(item.updatedAt) > Date.parse(last)) last = item.updatedAt;
  return last;
}
