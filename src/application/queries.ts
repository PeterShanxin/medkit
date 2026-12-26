import { type Localizer } from '../i18n';
import {
  localDate,
  roundQuantity,
  type Medicine,
  type State,
} from '../domain/model';
import { planLinks } from '../domain/plan-links';
import { showAppNotes } from './connected/changes';
import { isDoseOf, listPlans, planOf, planTimes } from './plans';

export function medicineStock(
  state: State,
  medicineId: string,
  today = localDate(),
) {
  const batches = state.batches.filter(
    (batch) => batch.medicineId === medicineId && !batch.discarded,
  );
  return {
    available: roundQuantity(
      batches
        .filter((batch) => batch.expiresOn && batch.expiresOn >= today)
        .reduce((sum, batch) => sum + batch.quantity, 0),
    ),
    unknownExpiry: roundQuantity(
      batches
        .filter((batch) => !batch.expiresOn)
        .reduce((sum, batch) => sum + batch.quantity, 0),
    ),
    expired: roundQuantity(
      batches
        .filter((batch) => batch.expiresOn && batch.expiresOn < today)
        .reduce((sum, batch) => sum + batch.quantity, 0),
    ),
    total: roundQuantity(
      batches.reduce((sum, batch) => sum + batch.quantity, 0),
    ),
  };
}

export function searchMedicines(
  state: State,
  query = '',
  includeArchived = false,
): Medicine[] {
  const term = query.trim().toLocaleLowerCase();
  return state.medicines.filter(
    (medicine) =>
      (includeArchived || !medicine.archived) &&
      [
        medicine.name,
        medicine.genericName,
        ...medicine.aliases,
        ...medicine.ingredients.map((item) => item.name),
      ].some((value) => value.toLocaleLowerCase().includes(term)),
  );
}

export function cabinetRecords(state: State, query = '', today = localDate()) {
  return searchMedicines(state, query).map((medicine) => ({
    ...medicine,
    inventory: medicineStock(state, medicine.id, today),
    batches: state.batches.filter(
      (batch) => batch.medicineId === medicine.id && !batch.discarded,
    ),
  }));
}

export function inventoryAlerts(
  state: State,
  i18n: Localizer,
  today = localDate(),
) {
  const { tr, quantity } = i18n;
  return state.batches
    .filter(
      (batch) =>
        !batch.discarded &&
        !state.medicines.find((medicine) => medicine.id === batch.medicineId)
          ?.archived,
    )
    .flatMap((batch) => {
      const medicine = state.medicines.find(
        (item) => item.id === batch.medicineId,
      )!;
      const base = {
        batchId: batch.id,
        medicineId: medicine.id,
        medicineName: medicine.name,
        quantity: batch.quantity,
        unit: medicine.unit,
      };
      const alerts: (typeof base & {
        kind: 'expired' | 'low-stock' | 'unknown-expiry';
        detail: string;
      })[] = [];
      if (batch.quantity > 0 && batch.expiresOn && batch.expiresOn < today)
        alerts.push({
          ...base,
          kind: 'expired',
          detail: tr('records.expiredOn', { date: batch.expiresOn }),
        });
      else if (batch.quantity > 0 && !batch.expiresOn)
        alerts.push({
          ...base,
          kind: 'unknown-expiry',
          detail: tr('records.expiryNotRecorded'),
        });
      if (batch.quantity <= batch.lowStockAt)
        alerts.push({
          ...base,
          kind: 'low-stock',
          detail: tr('records.remaining', {
            quantity: quantity(batch.quantity, medicine.unit),
          }),
        });
      return alerts;
    });
}

const soon = 90;

/** Batches in use that expire within three months. The first to expire comes first. */
export function expiringSoon(state: State, today = localDate()) {
  const limit = new Date(`${today}T12:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + soon);
  const last = limit.toISOString().slice(0, 10);
  const inUse = new Set(
    state.medicines.filter((item) => !item.archived).map((item) => item.id),
  );
  return state.batches
    .filter(
      (batch): batch is typeof batch & { expiresOn: string } =>
        !batch.discarded &&
        batch.quantity > 0 &&
        inUse.has(batch.medicineId) &&
        !!batch.expiresOn &&
        batch.expiresOn >= today &&
        batch.expiresOn <= last,
    )
    .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
}

/**
 * Doses of a plan that are recorded for today, the first one first. One that was recorded
 * before the plan changed today counts too, so that it is not taken again.
 */
export function dosesToday(state: State, planId: string, today = localDate()) {
  return state.doses
    .filter(
      (dose) =>
        isDoseOf(state, planId, dose) &&
        !dose.voidedAt &&
        localDate(dose.at) === today,
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export function activeMedications(state: State, today = localDate()) {
  return state.regimens.filter(
    (plan) =>
      plan.status === 'active' &&
      plan.startOn <= today &&
      (!plan.endOn || plan.endOn >= today),
  );
}

/** Changes of current plans that start later. Without them, a plan seems to end. */
export function plannedChanges(state: State, today = localDate()) {
  return activeMedications(state, today).flatMap((plan) => {
    const change = planOf(state, plan.id, today)?.upcoming;
    return change ? [{ plan, change }] : [];
  });
}

export function recentDoses(state: State, limit = 30) {
  return [...state.doses]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit);
}

/** Joins independent facts and leaves out the empty ones. */
const facts = (...parts: (string | null | false)[]) =>
  parts.filter(Boolean).join(' · ');

function diagnosis(
  item: State['consultations'][number],
  { tr }: Localizer,
): string {
  return (
    item.diagnosis &&
    tr(`records.diagnosis_${item.diagnosisSource}`, {
      diagnosis: item.diagnosis,
    })
  );
}

export interface TimelineEntry {
  id: string;
  kind:
    | 'episode'
    | 'recovery'
    | 'symptom'
    | 'consultation'
    | 'dose'
    | 'correction'
    | 'plan';
  at: string;
  title: string;
  detail: string;
  episodeId: string | null;
  doseId?: string;
}

export function healthTimeline(
  state: State,
  i18n: Localizer,
  episodeId?: string,
): TimelineEntry[] {
  const { tr, quantity } = i18n;
  const entries: TimelineEntry[] = [];
  for (const episode of state.episodes) {
    entries.push({
      id: episode.id,
      kind: 'episode',
      at: episode.onsetAt,
      title: episode.title,
      detail: tr('records.episodeStarted'),
      episodeId: episode.id,
    });
    if (episode.resolvedAt)
      entries.push({
        id: `${episode.id}-resolved`,
        kind: 'recovery',
        at: episode.resolvedAt,
        title: episode.title,
        detail: tr('records.markedRecovered'),
        episodeId: episode.id,
      });
  }
  for (const observation of state.observations)
    entries.push({
      id: observation.id,
      kind: 'symptom',
      at: observation.at,
      title: observation.symptom,
      detail: facts(
        tr(`records.severity_${observation.severity}`),
        observation.notes,
      ),
      episodeId: observation.episodeId,
    });
  for (const consultation of state.consultations)
    entries.push({
      id: consultation.id,
      kind: 'consultation',
      at: consultation.at,
      title: tr('records.consultation'),
      detail: facts(consultation.notes, diagnosis(consultation, i18n)),
      episodeId: consultation.episodeId,
    });
  for (const dose of state.doses) {
    entries.push({
      id: dose.id,
      kind: 'dose',
      at: dose.at,
      title: dose.medicine.name,
      detail: facts(
        quantity(dose.amount, dose.unit),
        tr(`records.outcome_${dose.outcome}`),
        dose.voidedAt && tr('records.corrected'),
        dose.notes,
      ),
      episodeId: dose.episodeId,
      doseId: dose.id,
    });
    if (dose.voidedAt)
      entries.push({
        id: `${dose.id}-correction`,
        kind: 'correction',
        at: dose.voidedAt,
        title: tr('records.correctionTitle', { medicine: dose.medicine.name }),
        detail: facts(
          showAppNotes(dose.correctionReason, i18n),
          tr(
            dose.stockReturned
              ? 'records.stockReturned'
              : 'records.stockUnchanged',
          ),
        ),
        episodeId: dose.episodeId,
      });
  }
  const { previous, next, cancelled } = planLinks(state);
  for (const plan of state.regimens) {
    const replaced = previous.get(plan.id);
    entries.push({
      id: plan.id,
      kind: 'plan',
      at: plan.createdAt,
      title: plan.medicine.name,
      detail: replaced
        ? facts(
            cancelled.has(plan.id)
              ? tr('records.planChangeCancelled')
              : next.get(replaced) !== plan.id &&
                  tr('records.planChangeReplaced'),
            tr('records.planChanged', { date: i18n.date(plan.startOn) }),
            quantity(plan.amount, plan.unit),
            planTimes(plan, i18n),
            plan.instructions,
          )
        : facts(tr('records.planRecorded'), plan.instructions),
      episodeId: plan.episodeId,
    });
  }
  for (const { current } of listPlans(state))
    if (current.status === 'completed' || current.status === 'discontinued')
      entries.push({
        id: `${current.id}-finished`,
        kind: 'plan',
        at: current.updatedAt,
        title: current.medicine.name,
        detail: tr(`records.planFinished_${current.status}`),
        episodeId: current.episodeId,
      });
  return entries
    .filter((entry) => !episodeId || entry.episodeId === episodeId)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function plannedChangeNotes(
  state: State,
  i18n: Localizer,
  today = localDate(),
): string[] {
  return plannedChanges(state, today).map(({ plan, change }) =>
    i18n.tr('records.plannedChange', {
      plan: plan.id,
      date: change.startOn,
      amount: i18n.quantity(change.amount, change.unit),
      times: planTimes(change, i18n),
    }),
  );
}

export function medicationContext(
  state: State,
  i18n: Localizer,
  now = new Date().toISOString(),
  today = localDate(now),
) {
  const cutoff = Date.parse(now) - 7 * 24 * 60 * 60 * 1000;
  return {
    asOf: now,
    dataset: state.dataset,
    safetyContext: state.profile,
    activePlans: activeMedications(state, today),
    recentDoses: recentDoses(state, state.doses.length).filter(
      (dose) => Date.parse(dose.at) >= cutoff,
    ),
    activeEpisodes: state.episodes.filter((episode) => !episode.resolvedAt),
    alerts: inventoryAlerts(state, i18n, today),
    limitations: [
      i18n.tr('records.limitIncomplete'),
      i18n.tr('records.limitPlan'),
      i18n.tr('records.limitSafety'),
      ...plannedChangeNotes(state, i18n, today),
    ],
  };
}

/** Each entry of the summary takes one line. */
const oneLine = (text: string) =>
  text
    .split(/[\n\r\v\f\u0085\u2028\u2029]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' / ');

export function consultationSummary(
  state: State,
  i18n: Localizer,
  now = new Date().toISOString(),
): string {
  const { tr, quantity, list, dateTime } = i18n;
  const context = medicationContext(state, i18n, now);
  const allergies =
    state.profile.allergyStatus === 'recorded'
      ? list(state.profile.allergies)
      : state.profile.allergyStatus === 'none-known'
        ? tr('common.noneKnown')
        : tr('common.notRecorded');
  return [
    tr(state.dataset === 'demo' ? 'summary.sampleTitle' : 'summary.title'),
    tr('summary.prepared', { time: dateTime(now) }),
    tr('summary.allergies', { allergies }),
    tr('summary.context', {
      context:
        state.profile.riskStatus === 'recorded'
          ? state.profile.riskNotes
          : tr('common.notRecorded'),
    }),
    '',
    tr('summary.plans'),
    ...context.activePlans.map((plan) =>
      facts(
        plan.medicine.name,
        quantity(plan.amount, plan.unit),
        planTimes(plan, i18n),
        plan.instructions,
        tr(`summary.source_${plan.source}`),
      ),
    ),
    ...(context.activePlans.length ? [] : [tr('summary.none')]),
    '',
    tr('summary.doses'),
    ...context.recentDoses.map((dose) =>
      facts(
        dateTime(dose.at),
        dose.medicine.name,
        quantity(dose.amount, dose.unit),
        tr(`records.outcome_${dose.outcome}`),
        dose.voidedAt && tr('summary.voided'),
        dose.notes,
      ),
    ),
    ...(context.recentDoses.length ? [] : [tr('summary.none')]),
    '',
    tr('summary.episodes'),
    ...state.episodes.map((episode) =>
      facts(
        episode.title,
        localDate(episode.onsetAt),
        episode.resolvedAt
          ? tr('summary.recovered', { date: localDate(episode.resolvedAt) })
          : tr('summary.active'),
        episode.notes,
      ),
    ),
    ...state.observations.map((item) =>
      facts(
        dateTime(item.at),
        item.symptom,
        tr(`records.severity_${item.severity}`),
        item.notes,
      ),
    ),
    ...state.consultations.map((item) =>
      facts(
        dateTime(item.at),
        tr('summary.consultation', { notes: item.notes }),
        diagnosis(item, i18n),
      ),
    ),
    '',
    tr('summary.limits'),
  ]
    .map(oneLine)
    .join('\n');
}
