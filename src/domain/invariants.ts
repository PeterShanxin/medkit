import { DomainError } from './commands';
import { type State, stateSchema } from './model';

export function validateState(value: unknown): State {
  const state = stateSchema.parse(value);
  const lists = [
    state.medicines,
    state.batches,
    state.regimens,
    state.doses,
    state.episodes,
    state.observations,
    state.consultations,
  ];
  const allIds = lists.flatMap((list) => list.map((item) => item.id));
  if (new Set(allIds).size !== allIds.length)
    throw new DomainError('error.duplicateIds');
  const byId = <T extends { id: string }>(items: T[]) =>
    new Map(items.map((item) => [item.id, item]));
  const medicineIds = new Set(state.medicines.map((item) => item.id));
  const episodes = byId(state.episodes);
  const batches = byId(state.batches);
  const plans = byId(state.regimens);
  for (const item of [...state.batches, ...state.regimens, ...state.doses]) {
    if (!medicineIds.has(item.medicineId))
      throw new DomainError('error.medicineReference');
  }
  for (const item of [
    ...state.regimens,
    ...state.doses,
    ...state.observations,
    ...state.consultations,
  ]) {
    if (item.episodeId && !episodes.has(item.episodeId))
      throw new DomainError('error.episodeReference');
  }
  for (const dose of state.doses) {
    const plan = dose.regimenId ? plans.get(dose.regimenId) : undefined;
    if (
      dose.medicine.id !== dose.medicineId ||
      Date.parse(dose.at) > Date.parse(dose.recordedAt)
    )
      throw new DomainError('error.doseHistory');
    if (
      (dose.voidedAt === null &&
        (dose.stockReturned || dose.correctionReason !== '')) ||
      (dose.voidedAt !== null &&
        (!dose.correctionReason ||
          Date.parse(dose.voidedAt) < Date.parse(dose.recordedAt))) ||
      (dose.stockReturned && !dose.deductStock)
    )
      throw new DomainError('error.doseCorrection');
    if (
      dose.batchId &&
      batches.get(dose.batchId)?.medicineId !== dose.medicineId
    )
      throw new DomainError('error.doseBatch');
    if (dose.regimenId && plan?.medicineId !== dose.medicineId)
      throw new DomainError('error.dosePlan');
    if (dose.unit !== dose.medicine.unit)
      throw new DomainError('error.doseUnit');
    if (dose.deductStock && (dose.outcome !== 'taken' || !dose.batchId))
      throw new DomainError('error.doseStock');
    if (dose.outcome !== 'taken' && plan?.kind !== 'scheduled')
      throw new DomainError('error.doseSchedule');
  }
  for (const plan of state.regimens) {
    if (
      plan.medicine.id !== plan.medicineId ||
      plan.unit !== plan.medicine.unit
    )
      throw new DomainError('error.planHistory');
  }
  for (const episode of state.episodes) {
    if (
      Date.parse(episode.onsetAt) > Date.parse(episode.createdAt) ||
      (episode.resolvedAt &&
        Date.parse(episode.resolvedAt) < Date.parse(episode.onsetAt))
    )
      throw new DomainError('error.episodeDates');
  }
  for (const event of [
    ...state.observations,
    ...state.consultations,
    ...state.doses,
  ]) {
    const episode = event.episodeId ? episodes.get(event.episodeId) : undefined;
    if (
      episode &&
      (Date.parse(event.at) < Date.parse(episode.onsetAt) ||
        (episode.resolvedAt &&
          Date.parse(event.at) > Date.parse(episode.resolvedAt)))
    )
      throw new DomainError('error.eventOutsideEpisode');
  }
  return state;
}
