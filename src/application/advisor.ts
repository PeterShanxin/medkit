import { type Localizer } from '../i18n';
import { localDate, type MedicineSnapshot, type State } from '../domain/model';
import { listPlans } from './plans';
import { inventoryAlerts, medicineStock } from './queries';

export interface Finding {
  code: string;
  level: 'attention' | 'unknown' | 'information';
  title: string;
  detail: string;
  medicineIds: string[];
}

// These are naming aliases, not interaction or dose rules.
export function ingredientKey(name: string): string {
  const key = name
    .normalize('NFKC')
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ');
  // i18n-exempt: ingredient names to match
  return ['acetaminophen', '对乙酰氨基酚', '扑热息痛'].includes(key)
    ? 'paracetamol'
    : key;
}

interface SharedIngredient {
  name: string;
  ids: Set<string>;
  medicines: Set<string>;
}

function sharedIngredients(medicines: MedicineSnapshot[]): SharedIngredient[] {
  const groups = new Map<string, SharedIngredient>();
  for (const medicine of medicines)
    for (const ingredient of medicine.ingredients) {
      const key = ingredientKey(ingredient.name);
      const group = groups.get(key) ?? {
        name: ingredient.name,
        ids: new Set<string>(),
        medicines: new Set<string>(),
      };
      group.ids.add(medicine.id);
      group.medicines.add(medicine.name);
      groups.set(key, group);
    }
  return [...groups.values()].filter((group) => group.ids.size > 1);
}

export function duplicateIngredients(
  medicines: MedicineSnapshot[],
  { tr }: Localizer,
): Finding[] {
  return sharedIngredients(medicines).map((group) => ({
    code: 'duplicate-ingredient',
    level: 'attention',
    title: tr('advisor.sharedIngredient', { ingredient: group.name }),
    detail: tr('advisor.sharedIngredientDetail', {
      medicines: [...group.medicines].join(tr('advisor.and')),
    }),
    medicineIds: [...group.ids],
  }));
}

export interface Assessment {
  outcome: 'abstain' | 'seek-help';
  headline: string;
  findings: Finding[];
  limitations: string[];
  checkedAt: string;
}

export function assessRecords(
  state: State,
  i18n: Localizer,
  now = new Date().toISOString(),
  urgentSymptoms = false,
): Assessment {
  const { tr } = i18n;
  const medicines = state.medicines.filter((medicine) => !medicine.archived);
  const available = medicines.filter(
    (medicine) => medicineStock(state, medicine.id, localDate(now)).total > 0,
  );
  const findings: Finding[] = duplicateIngredients(available, i18n);
  for (const alert of inventoryAlerts(state, i18n, localDate(now))) {
    findings.push({
      code: alert.kind,
      level: alert.kind === 'expired' ? 'attention' : 'unknown',
      title: tr('advisor.stockFinding', {
        medicine: alert.medicineName,
        detail: alert.detail,
      }),
      detail:
        alert.kind === 'expired'
          ? tr('advisor.expiredDetail')
          : tr('advisor.batchDetail'),
      medicineIds: [alert.medicineId],
    });
  }
  for (const medicine of available) {
    if (
      !medicine.labelChecked ||
      medicine.ingredients.length === 0 ||
      medicine.ingredients.some((item) => item.amount === null)
    )
      findings.push({
        code: 'unverified-label',
        level: 'unknown',
        title: tr('advisor.checkMedicine', { medicine: medicine.name }),
        detail: tr('advisor.checkMedicineDetail'),
        medicineIds: [medicine.id],
      });
  }
  if (state.profile.allergyStatus === 'unknown')
    findings.push({
      code: 'unknown-allergies',
      level: 'unknown',
      title: tr('advisor.allergiesMissing'),
      detail: tr('advisor.allergiesMissingDetail'),
      medicineIds: [],
    });
  if (state.profile.allergyStatus === 'recorded')
    findings.push({
      code: 'allergies-not-screened',
      level: 'attention',
      title: tr('advisor.allergiesReview'),
      detail: tr('advisor.allergiesReviewDetail'),
      medicineIds: [],
    });
  if (state.profile.riskStatus === 'unknown')
    findings.push({
      code: 'unknown-context',
      level: 'unknown',
      title: tr('advisor.contextMissing'),
      detail: tr('advisor.contextMissingDetail'),
      medicineIds: [],
    });
  // An earlier version of a changed plan keeps the formulation of its time.
  const plans = listPlans(state, localDate(now)).flatMap(
    ({ current, upcoming }) => (upcoming ? [upcoming] : [current]),
  );
  for (const plan of plans.filter((item) => item.status === 'active')) {
    const medicine = state.medicines.find(
      (item) => item.id === plan.medicineId,
    );
    if (
      medicine &&
      JSON.stringify(plan.medicine.ingredients) !==
        JSON.stringify(medicine.ingredients)
    )
      findings.push({
        code: 'changed-plan-formulation',
        level: 'attention',
        title: tr('advisor.reviewPlan', { medicine: medicine.name }),
        detail: tr('advisor.reviewPlanDetail'),
        medicineIds: [medicine.id],
      });
  }
  const recent = state.doses.filter(
    (dose) =>
      !dose.voidedAt &&
      dose.outcome === 'taken' &&
      Date.parse(dose.at) <= Date.parse(now) &&
      Date.parse(dose.at) >= Date.parse(now) - 24 * 60 * 60 * 1000,
  );
  for (const group of sharedIngredients(recent.map((dose) => dose.medicine)))
    findings.push({
      code: 'recent-overlap',
      level: 'attention',
      title: tr('advisor.recentOverlap', { ingredient: group.name }),
      detail: tr('advisor.recentOverlapDetail'),
      medicineIds: [...group.ids],
    });
  return {
    outcome: urgentSymptoms ? 'seek-help' : 'abstain',
    headline: urgentSymptoms
      ? tr('advisor.urgentHeadline')
      : tr('advisor.headline'),
    findings,
    limitations: [
      tr('advisor.limitSuitable'),
      tr('advisor.limitScreening'),
      tr('advisor.limitFindings'),
    ],
    checkedAt: now,
  };
}
