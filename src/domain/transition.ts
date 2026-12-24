import {
  commandSchema,
  DomainError,
  type Command,
  type Mutation,
} from './commands';
import type { ErrorKey } from '../i18n';
import { validateState } from './invariants';
import {
  idSchema,
  latestDate,
  roundQuantity,
  snapshot,
  timestampSchema,
  type Dose,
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

function apply(
  state: State,
  command: Command,
  now: string,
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
            ['active', 'paused'].includes(plan.status),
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
    case 'regimen.status': {
      const plan = find(state.regimens, command.id, 'error.planGone');
      if (['completed', 'discontinued'].includes(plan.status))
        throw new DomainError('error.planFinished');
      if (command.status === 'active')
        availableMedicine(state, plan.medicineId);
      plan.status = command.status;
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
    apply(state, command, now, previous);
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
