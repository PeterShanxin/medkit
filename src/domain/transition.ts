import {
  commandSchema,
  DomainError,
  type Command,
  type Mutation,
} from './commands';
import type { ErrorKey } from '../i18n';
import { validateState } from './invariants';
import { lastUpdate, planLinks, plannedEnd } from './plan-links';
import {
  dayBefore,
  earliestDate,
  idSchema,
  latestDate,
  roundQuantity,
  snapshot,
  timestampSchema,
  type Dose,
  type Regimen,
  type State,
} from './model';

function find<T extends { id: string }>(
  items: T[],
  id: string,
  missing: ErrorKey,
): T {
  const item = items.find((entry) => entry.id === id);
  if (!item) throw new DomainError(missing);
  return item;
}

function checkTime(at: string, now: string, after?: string): void {
  if (Date.parse(at) > Date.parse(now))
    throw new DomainError('error.eventInFuture');
  if (after && Date.parse(at) < Date.parse(after))
    throw new DomainError('error.eventBeforeEpisode');
}

function availableMedicine(state: State, id: string) {
  const medicine = find(state.medicines, id, 'error.medicineGone');
  if (medicine.archived) throw new DomainError('error.restoreMedicineFirst');
  return medicine;
}

function checkEpisode(state: State, id: string | null, at?: string) {
  if (!id) return;
  const episode = find(state.episodes, id, 'error.episodeGone');
  if (at && Date.parse(at) < Date.parse(episode.onsetAt))
    throw new DomainError('error.eventPredatesEpisode');
  if (
    at &&
    episode.resolvedAt &&
    Date.parse(at) > Date.parse(episode.resolvedAt)
  )
    throw new DomainError('error.eventAfterRecovery');
}

/**
 * Sums such as 0.1 + 0.2 arrive with a tiny error, which could refuse the last dose of a
 * batch. An amount that rounds to zero would record a dose without a stock change.
 */
function exactAmount(value: number): number {
  const amount = roundQuantity(value);
  if (!amount) throw new DomainError('error.amountPositive');
  return amount;
}

function recordDose(
  state: State,
  command: Extract<Command, { type: 'dose.record' }>,
  now: string,
  corrected?: Dose,
) {
  const data = {
    ...command.data,
    amount: exactAmount(command.data.amount),
  };
  const medicine = availableMedicine(state, data.medicineId);
  // The person took the formulation of that day, also when they correct the record today.
  const original =
    corrected?.medicineId === medicine.id && corrected.unit === medicine.unit
      ? corrected
      : undefined;
  checkTime(data.at, now);
  checkEpisode(state, data.episodeId, data.at);
  if (data.unit !== medicine.unit)
    throw new DomainError('error.doseUnitMismatch');
  if (data.regimenId) {
    const plan = find(state.regimens, data.regimenId, 'error.planGone');
    if (plan.medicineId !== medicine.id)
      throw new DomainError('error.planOtherMedicine');
    if (plan.unit !== data.unit) throw new DomainError('error.planOtherUnit');
    if (
      original?.regimenId !== plan.id &&
      JSON.stringify(plan.medicine.ingredients) !==
        JSON.stringify(medicine.ingredients)
    )
      throw new DomainError('error.planFormulationChanged');
    if (data.outcome !== 'taken' && plan.kind !== 'scheduled')
      throw new DomainError('error.outcomeNeedsSchedule');
  }
  if (data.outcome !== 'taken' && (!data.regimenId || data.deductStock))
    throw new DomainError('error.outcomeNeedsPlan');
  if (data.batchId) {
    const batch = find(state.batches, data.batchId, 'error.batchGone');
    if (batch.medicineId !== medicine.id)
      throw new DomainError('error.batchOtherMedicine');
    if (data.deductStock) {
      if (batch.discarded) throw new DomainError('error.batchDiscarded');
      const left = roundQuantity(batch.quantity - data.amount);
      if (left < 0) throw new DomainError('error.batchInsufficient');
      batch.quantity = left;
    }
  } else if (data.deductStock) throw new DomainError('error.chooseBatch');
  state.doses.push({
    ...data,
    id: command.id,
    medicine: original?.medicine ?? snapshot(medicine),
    recordedAt: now,
    voidedAt: null,
    correctionReason: '',
    stockReturned: false,
  });
}

const finished = (plan: Regimen) =>
  ['completed', 'discontinued'].includes(plan.status);

/** The plan to update, unless it changed after the person saw it. */
function openPlan(state: State, id: string, seen?: string): Regimen {
  const plan = find(state.regimens, id, 'error.planGone');
  if (seen !== undefined && lastUpdate(state, plan) !== seen)
    throw new DomainError('error.planChanged');
  if (finished(plan)) throw new DomainError('error.planFinished');
  return plan;
}

function nextVersion(state: State, plan: Regimen): Regimen | undefined {
  const next = planLinks(state).next.get(plan.id);
  return next ? find(state.regimens, next, 'error.planGone') : undefined;
}

/** Whether a version that applied comes before this one. */
function followsVersion(state: State, plan: Regimen): boolean {
  const { previous, unused } = planLinks(state);
  let id = previous.get(plan.id);
  while (id && unused.has(id)) id = previous.get(id);
  return id !== undefined;
}

/** Takes back a planned change, which must not have started, and gives the plan its own end date. */
function dropPlannedChange(state: State, plan: Regimen, now: string) {
  const next = nextVersion(state, plan);
  if (!next) return;
  if (next.startOn <= earliestDate(now) || nextVersion(state, next))
    throw new DomainError('error.planChanged');
  plan.endOn = plannedEnd(state, plan);
  if (finished(next)) return;
  next.status = 'discontinued';
  next.updatedAt = now;
}

/**
 * A decision covers every version that can still apply somewhere, so a stopped plan does not
 * come back with a planned change or in another time zone.
 */
function setPlanStatus(
  state: State,
  command: Extract<Command, { type: 'regimen.status' }>,
  now: string,
  operationId: string,
) {
  const { status, seen } = command;
  const plan = openPlan(state, command.id, seen);
  if (status === 'active') availableMedicine(state, plan.medicineId);
  const { previous, next } = planLinks(state);
  const linked = (id: string | undefined) =>
    state.regimens.find((item) => item.id === id);
  const earlier: Regimen[] = [];
  for (
    let version = linked(previous.get(plan.id)), after = plan;
    version && next.get(version.id) === after.id;
    after = version, version = linked(previous.get(version.id))
  )
    if (
      !finished(version) &&
      version.endOn &&
      version.endOn >= earliestDate(now)
    )
      earlier.push(version);
  const later: Regimen[] = [];
  for (
    let version = linked(next.get(plan.id));
    version;
    version = linked(next.get(version.id))
  )
    if (version.startOn > earliestDate(now)) later.push(version);
    // A form that stayed open until the change had started is about the version before it.
    else if (seen !== undefined && !finished(version))
      throw new DomainError('error.planChanged');
  // An earlier release shows each version as a plan of its own. While only a part of the world
  // has the date of the change, it cannot say which of them the person means.
  const edge = [...(earlier.length ? [plan] : []), ...later].some(
    (version) => version.startOn <= latestDate(now),
  );
  if (seen === undefined && edge) throw new DomainError('error.planReload');
  const set = (version: Regimen, value: Regimen['status']) => {
    if (finished(version)) return;
    version.status = value;
    version.updatedAt = now;
  };
  const cancelChange = (version: Regimen) => {
    version.endOn = plannedEnd(state, version);
    version.updatedAt = now;
    state.audit.push({
      id: operationId,
      at: now,
      action: 'regimen.keep',
      entityId: version.id,
    });
  };
  const finishes = status === 'completed' || status === 'discontinued';
  if (earlier[0] && plan.startOn > latestDate(now)) {
    // This is only the planned change. The plan itself goes on.
    [plan, ...later].forEach((version) =>
      set(version, finishes ? 'discontinued' : status),
    );
    if (finishes) cancelChange(earlier[0]);
    return;
  }
  [...earlier, plan].forEach((version) => set(version, status));
  later.forEach((version) => set(version, finishes ? 'discontinued' : status));
  if (finishes && later.length) cancelChange(plan);
}

/**
 * Only dates to come change: the earlier version keeps its amount, times and instructions, and
 * every dose stays with the version that it was recorded for.
 */
function changePlan(
  state: State,
  command: Extract<Command, { type: 'regimen.change' }>,
  now: string,
  operationId: string,
) {
  const { data, started } = command;
  const plan = openPlan(state, command.replaces, command.seen);
  if (data.medicineId !== plan.medicineId)
    throw new DomainError('error.planOtherMedicine');
  const medicine = availableMedicine(state, plan.medicineId);
  if (medicine.unit !== data.unit)
    throw new DomainError('error.planUnitMismatch');
  checkEpisode(state, data.episodeId);
  if (data.startOn < earliestDate(now))
    throw new DomainError('error.changeInPast');
  // No device can have a date outside these limits.
  if (
    started ? plan.startOn > latestDate(now) : plan.startOn <= earliestDate(now)
  )
    throw new DomainError('error.planChanged');
  dropPlannedChange(state, plan, now);
  const end = plan.endOn;
  const lastDay = dayBefore(data.startOn);
  const used = started && plan.startOn <= lastDay;
  // The earlier version ends the day before this one, so another start leaves a gap or an overlap.
  if (!used && data.startOn !== plan.startOn && followsVersion(state, plan))
    throw new DomainError('error.planChanged');
  state.regimens.push({
    ...data,
    amount: exactAmount(data.amount),
    id: command.id,
    medicine: snapshot(medicine),
    status: plan.status,
    createdAt: now,
    updatedAt: now,
  });
  state.audit.push({
    id: operationId,
    at: now,
    action: used ? 'regimen.replace' : 'regimen.withdraw',
    entityId: plan.id,
    ...(end && { reason: end }),
  });
  if (!used) plan.status = 'discontinued';
  else if (!end || end > lastDay) plan.endOn = lastDay;
  plan.updatedAt = now;
}

function apply(
  state: State,
  command: Command,
  now: string,
  operationId: string,
  previous?: Command,
) {
  switch (command.type) {
    case 'medicine.save': {
      const existing = state.medicines.find((item) => item.id === command.id);
      if (existing) {
        if (
          existing.unit !== command.data.unit &&
          (state.batches.some((batch) => batch.medicineId === existing.id) ||
            state.regimens.some((plan) => plan.medicineId === existing.id))
        )
          throw new DomainError('error.unitInUse');
        Object.assign(existing, command.data);
      } else
        state.medicines.push({
          ...command.data,
          id: command.id,
          archived: false,
          createdAt: now,
        });
      return;
    }
    case 'medicine.archive': {
      const medicine = find(state.medicines, command.id, 'error.medicineGone');
      if (
        command.archived &&
        state.regimens.some(
          (plan) =>
            plan.medicineId === medicine.id &&
            !finished(plan) &&
            // An earlier version that has ended has nothing left to finish.
            !(nextVersion(state, plan) && plan.endOn! < latestDate(now)),
        )
      )
        throw new DomainError('error.finishPlansFirst');
      medicine.archived = command.archived;
      return;
    }
    case 'batch.add':
      availableMedicine(state, command.data.medicineId);
      if (command.data.acquiredOn && command.data.acquiredOn > latestDate(now))
        throw new DomainError('error.acquiredInFuture');
      state.batches.push({
        ...command.data,
        quantity: roundQuantity(command.data.quantity),
        lowStockAt: roundQuantity(command.data.lowStockAt),
        id: command.id,
        discarded: false,
        createdAt: now,
      });
      return;
    case 'batch.update': {
      const batch = find(state.batches, command.id, 'error.batchGone');
      if (batch.discarded) throw new DomainError('error.editDiscardedBatch');
      if (command.data.acquiredOn && command.data.acquiredOn > latestDate(now))
        throw new DomainError('error.acquiredInFuture');
      Object.assign(batch, command.data, {
        lowStockAt: roundQuantity(command.data.lowStockAt),
      });
      return;
    }
    case 'batch.adjust': {
      const batch = find(state.batches, command.id, 'error.batchGone');
      if (batch.discarded) throw new DomainError('error.adjustDiscardedBatch');
      batch.quantity = roundQuantity(command.quantity);
      return;
    }
    case 'batch.discard':
      find(state.batches, command.id, 'error.batchGone').discarded = true;
      return;
    case 'regimen.add': {
      const medicine = availableMedicine(state, command.data.medicineId);
      if (medicine.unit !== command.data.unit)
        throw new DomainError('error.planUnitMismatch');
      checkEpisode(state, command.data.episodeId);
      state.regimens.push({
        ...command.data,
        amount: exactAmount(command.data.amount),
        id: command.id,
        medicine: snapshot(medicine),
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });
      return;
    }
    case 'regimen.status':
      setPlanStatus(state, command, now, operationId);
      return;
    case 'regimen.change':
      changePlan(state, command, now, operationId);
      return;
    case 'regimen.keep': {
      const plan = openPlan(state, command.id, command.seen);
      if (!nextVersion(state, plan)) throw new DomainError('error.planChanged');
      dropPlannedChange(state, plan, now);
      plan.updatedAt = now;
      return;
    }
    case 'dose.record':
      recordDose(
        state,
        command,
        now,
        previous?.type === 'dose.void'
          ? state.doses.find((dose) => dose.id === previous.id)
          : undefined,
      );
      return;
    case 'dose.void': {
      const dose = find(state.doses, command.id, 'error.doseGone');
      if (dose.voidedAt) throw new DomainError('error.doseAlreadyCorrected');
      if (command.returnStock) {
        if (!dose.deductStock || !dose.batchId)
          throw new DomainError('error.doseDidNotReduceStock');
        const batch = find(state.batches, dose.batchId, 'error.batchGone');
        if (batch.discarded) throw new DomainError('error.returnToDiscarded');
        batch.quantity = roundQuantity(batch.quantity + dose.amount);
      }
      dose.voidedAt = now;
      dose.correctionReason = command.reason;
      dose.stockReturned = command.returnStock;
      return;
    }
    case 'episode.add':
      checkTime(command.data.onsetAt, now);
      state.episodes.push({
        ...command.data,
        id: command.id,
        createdAt: now,
        resolvedAt: null,
      });
      return;
    case 'episode.resolve': {
      const episode = find(state.episodes, command.id, 'error.episodeGone');
      if (episode.resolvedAt) throw new DomainError('error.episodeResolved');
      checkTime(command.at, now, episode.onsetAt);
      const relatedTimes = [
        ...state.observations,
        ...state.consultations,
        ...state.doses,
      ]
        .filter((item) => item.episodeId === episode.id)
        .map((item) => Date.parse(item.at));
      if (relatedTimes.some((at) => at > Date.parse(command.at)))
        throw new DomainError('error.recoveryBeforeEvent');
      episode.resolvedAt = command.at;
      return;
    }
    case 'observation.add':
    case 'consultation.add':
      checkTime(command.data.at, now);
      checkEpisode(state, command.data.episodeId, command.data.at);
      if (command.type === 'observation.add')
        state.observations.push({ id: command.id, ...command.data });
      else state.consultations.push({ id: command.id, ...command.data });
      return;
    case 'profile.save':
      if (command.id !== state.profile.id)
        throw new DomainError('error.profileMismatch');
      state.profile = { ...command.data, id: command.id };
      return;
    case 'preferences.save':
      if (command.id !== state.profile.id)
        throw new DomainError('error.profileMismatch');
      state.preferences.theme = command.theme;
  }
}

export function transition(
  current: State,
  mutation: Mutation,
  now: string,
): State {
  idSchema.parse(mutation.operationId);
  timestampSchema.parse(now);
  if (current.appliedCommands.includes(mutation.operationId)) return current;
  if (mutation.commands.length < 1 || mutation.commands.length > 20)
    throw new DomainError('error.changeCount');
  const state = JSON.parse(JSON.stringify(current)) as State;
  let previous: Command | undefined;
  for (const raw of mutation.commands) {
    const command = commandSchema.parse(raw);
    const before =
      command.type === 'batch.adjust'
        ? find(state.batches, command.id, 'error.batchGone').quantity
        : undefined;
    apply(state, command, now, mutation.operationId, previous);
    previous = command;
    state.audit.push({
      id: mutation.operationId,
      at: now,
      action: command.type,
      entityId: command.id,
      ...(command.type === 'batch.adjust'
        ? {
            reason: command.reason,
            quantityBefore: before,
            quantityAfter: roundQuantity(command.quantity),
          }
        : {}),
    });
  }
  state.revision++;
  state.appliedCommands.push(mutation.operationId);
  return validateState(state);
}
