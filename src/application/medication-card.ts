import { toDate, type Language, type Localizer } from '../i18n';
import {
  localDate,
  type Dose,
  type MedicineSnapshot,
  type Regimen,
  type State,
  type Unit,
} from '../domain/model';
import { isFinished, listPlans, planEnd, planTimes } from './plans';
import { medicineStock } from './queries';

export interface CardOptions {
  plan: boolean;
  taken: boolean;
  home: boolean;
  days: number;
}
export interface CardMedicine {
  name: string;
  genericName: string;
  strengths: string[];
  amount: string;
}
/** What was planned. Nothing here says that a dose was taken. */
export interface CardPlan extends CardMedicine {
  /** Why the plan does not apply today: paused, or not started. */
  labels: string[];
  times: string;
  instructions: string;
  dates: string;
  /** Who gave the instructions, unless the person entered them, as the top of the card says. */
  source: string;
  upcoming: {
    plan: string;
    /** What differs from the plan above it, and the end date. */
    details: string[];
  } | null;
}
export interface CardDose extends CardMedicine {
  time: string;
}
export interface CardStock extends CardMedicine {
  warnings: string[];
}
export interface MedicationCard {
  sample: boolean;
  madeOn: string;
  plan: { detail: string; plans: CardPlan[] } | null;
  taken: {
    period: string;
    days: { date: string; doses: CardDose[] }[];
  } | null;
  home: CardStock[] | null;
}

/** Dates on the card follow the card's own language, not the device. */
const cardLocales: Record<Language, string> = {
  en: 'en-GB',
  'zh-CN': 'zh-CN',
};

function cardDate(value: string | Date, { language }: Localizer): string {
  return toDate(value).toLocaleDateString(cardLocales[language], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
function cardTime(value: string, { language }: Localizer): string {
  return new Date(value).toLocaleTimeString(cardLocales[language], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function amountLabel(amount: number, unit: Unit, i18n: Localizer): string {
  return amount === 1
    ? i18n.quantity(amount, unit)
    : i18n.tr(`card.units_${unit}`, { amount });
}

function strengthLabels(medicine: MedicineSnapshot, i18n: Localizer): string[] {
  const { tr } = i18n;
  if (!medicine.ingredients.length)
    return [tr('common.ingredientsNotRecorded')];
  return medicine.ingredients.map((item) => {
    const repeatsName =
      medicine.ingredients.length === 1 &&
      item.name.toLocaleLowerCase() === medicine.name.toLocaleLowerCase();
    if (item.amount === null)
      return repeatsName
        ? tr('card.strengthNotRecorded')
        : tr('card.ingredientWithoutStrength', { ingredient: item.name });
    const measure = { amount: item.amount, strengthUnit: item.unit };
    const unit = i18n.unit(medicine.unit);
    const strength =
      item.unit === '%'
        ? `${item.amount}%`
        : item.per === 1
          ? tr('card.strengthPerUnit', { ...measure, unit })
          : tr('card.strengthPerUnits', { ...measure, per: item.per, unit });
    return repeatsName
      ? strength
      : tr('card.ingredientStrength', { ingredient: item.name, strength });
  });
}

function describe(
  medicine: MedicineSnapshot,
  amount: string,
  i18n: Localizer,
): CardMedicine {
  return {
    name: medicine.name,
    genericName:
      medicine.genericName.toLocaleLowerCase() ===
      medicine.name.toLocaleLowerCase()
        ? ''
        : medicine.genericName,
    strengths: strengthLabels(medicine, i18n),
    amount,
  };
}

function describePlan(version: Regimen, i18n: Localizer) {
  return {
    ...describe(
      version.medicine,
      amountLabel(version.amount, version.unit, i18n),
      i18n,
    ),
    times: planTimes(version, i18n),
    instructions: version.instructions,
    source:
      version.source === 'user'
        ? ''
        : i18n.tr(`plans.source_${version.source}`),
  };
}

function medicineName({ name, genericName }: CardMedicine, { tr }: Localizer) {
  return genericName ? tr('card.nameWithGeneric', { name, genericName }) : name;
}

function plannedChange(
  current: Regimen,
  next: Regimen,
  i18n: Localizer,
): NonNullable<CardPlan['upcoming']> {
  const { tr } = i18n;
  const before = describePlan(current, i18n);
  const after = describePlan(next, i18n);
  const separator = tr('card.strengthSeparator');
  const strengths = after.strengths.join(separator);
  const from = {
    date: cardDate(next.startOn, i18n),
    amount: after.amount,
  };
  return {
    plan:
      next.kind === 'as-needed'
        ? tr('card.planFromAsNeeded', from)
        : tr('card.planFrom', { ...from, times: after.times }),
    details: [
      ...(before.name === after.name && before.genericName === after.genericName
        ? []
        : [medicineName(after, i18n)]),
      ...(before.strengths.join(separator) === strengths ? [] : [strengths]),
      ...(before.instructions === after.instructions
        ? []
        : [after.instructions]),
      ...(next.endOn
        ? [tr('card.planEnds', { date: cardDate(next.endOn, i18n) })]
        : []),
      ...(current.source === next.source
        ? []
        : [tr(`plans.source_${next.source}`)]),
      ...(current.status !== 'paused' && next.status === 'paused'
        ? [tr('card.planPaused')]
        : []),
    ],
  };
}

function planSection(
  state: State,
  now: string,
  i18n: Localizer,
): NonNullable<MedicationCard['plan']> {
  const { tr } = i18n;
  const today = localDate(now);
  const plans = listPlans(state, today)
    .flatMap(({ current, upcoming, since }) => {
      if (!isFinished(current) && !(current.endOn && current.endOn < today))
        return [{ version: current, upcoming, since }];
      // The plan ended, and its change starts later: until then only the change is ahead.
      return upcoming
        ? [{ version: upcoming, upcoming: null, since: upcoming.startOn }]
        : [];
    })
    .map(({ version, upcoming, since }) => {
      const started = version.startOn <= today;
      const paused = version.status === 'paused';
      const date = (value: string) => ({ date: cardDate(value, i18n) });
      const end = planEnd({ current: version, upcoming });
      return {
        order: started ? Number(paused) : 2,
        plan: {
          ...describePlan(version, i18n),
          labels: [
            ...(paused ? [tr('card.planPaused')] : []),
            ...(started ? [] : [tr('card.planStarts', date(since))]),
          ],
          dates: [
            ...(started ? [tr('card.planSince', date(version.startOn))] : []),
            ...(end
              ? [tr(started ? 'card.planUntil' : 'card.planEnds', date(end))]
              : []),
            ...(started && version.startOn !== since
              ? [tr('card.planBegan', date(since))]
              : []),
          ].join(tr('card.planSeparator')),
          upcoming: upcoming && plannedChange(version, upcoming, i18n),
        },
      };
    })
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.plan.name.localeCompare(b.plan.name, cardLocales[i18n.language]),
    )
    .map(({ plan }) => plan);
  return {
    detail: tr('card.planDetail', { date: cardDate(now, i18n) }),
    plans,
  };
}

function takenSection(
  state: State,
  days: number,
  now: string,
  i18n: Localizer,
): NonNullable<MedicationCard['taken']> {
  const first = new Date(now);
  first.setDate(first.getDate() - (days - 1));
  const from = localDate(first);
  const byDate = new Map<string, Dose[]>();
  for (const dose of [...state.doses].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  )) {
    const date = localDate(dose.at);
    if (dose.outcome !== 'taken' || dose.voidedAt || date < from) continue;
    byDate.set(date, [...(byDate.get(date) ?? []), dose]);
  }
  return {
    period: i18n.tr('card.period', {
      from: cardDate(from, i18n),
      to: cardDate(now, i18n),
    }),
    days: [...byDate].map(([date, doses]) => ({
      date: cardDate(date, i18n),
      doses: doses.map((dose) => ({
        ...describe(
          dose.medicine,
          amountLabel(dose.amount, dose.unit, i18n),
          i18n,
        ),
        time: cardTime(dose.at, i18n),
      })),
    })),
  };
}

function homeSection(state: State, now: string, i18n: Localizer): CardStock[] {
  const { tr } = i18n;
  return state.medicines
    .filter((medicine) => !medicine.archived)
    .flatMap((medicine) => {
      const hasBatch = state.batches.some(
        (batch) => batch.medicineId === medicine.id,
      );
      if (!hasBatch)
        return [
          {
            ...describe(medicine, '', i18n),
            warnings: [],
          },
        ];
      const stock = medicineStock(state, medicine.id, localDate(now));
      if (stock.total === 0) return [];
      const warnings: string[] = [];
      if (stock.expired)
        warnings.push(
          stock.expired === stock.total
            ? tr('common.expired')
            : tr('card.someExpired', {
                quantity: amountLabel(stock.expired, medicine.unit, i18n),
              }),
        );
      return [
        {
          ...describe(
            medicine,
            amountLabel(stock.total, medicine.unit, i18n),
            i18n,
          ),
          warnings,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name, cardLocales[i18n.language]));
}

export function medicationCard(
  state: State,
  options: CardOptions,
  i18n: Localizer,
  now = new Date().toISOString(),
): MedicationCard {
  return {
    sample: state.dataset === 'demo',
    madeOn: i18n.tr('card.dateAndTime', {
      date: cardDate(now, i18n),
      time: cardTime(now, i18n),
    }),
    plan: options.plan ? planSection(state, now, i18n) : null,
    taken: options.taken ? takenSection(state, options.days, now, i18n) : null,
    home: options.home ? homeSection(state, now, i18n) : null,
  };
}

/** The same content as the drawn card, for screen readers and native sharing. */
export function medicationCardText(
  card: MedicationCard,
  i18n: Localizer,
): string {
  const { tr } = i18n;
  const line = (item: CardMedicine, extra: string[]) =>
    [
      medicineName(item, i18n),
      item.strengths.join(tr('card.strengthSeparator')),
      item.amount,
      ...extra,
    ]
      .filter(Boolean)
      .join(' · ');
  const lines = [
    tr('card.title') +
      (card.sample ? ` - ${tr('card.sample').toUpperCase()}` : ''),
    tr('card.madeOn', { time: card.madeOn }),
  ];
  if (card.plan) {
    lines.push('', tr('card.plan').toUpperCase(), card.plan.detail);
    // Several lines belong to one plan, so an empty line separates two plans.
    card.plan.plans.forEach((plan, index) =>
      lines.push(
        ...(index ? [''] : []),
        line(plan, [plan.times, ...plan.labels]),
        plan.instructions,
        [plan.dates, plan.source].filter(Boolean).join(' · '),
        ...(plan.upcoming
          ? [plan.upcoming.plan, ...plan.upcoming.details]
          : []),
      ),
    );
    if (!card.plan.plans.length) lines.push(tr('card.noPlans'));
  }
  if (card.taken) {
    lines.push('', tr('card.taken').toUpperCase(), card.taken.period);
    for (const day of card.taken.days)
      lines.push(day.date, ...day.doses.map((dose) => line(dose, [dose.time])));
    if (!card.taken.days.length) lines.push(tr('card.noDoses'));
  }
  if (card.home) {
    lines.push('', tr('card.home').toUpperCase());
    lines.push(...card.home.map((item) => line(item, item.warnings)));
    if (!card.home.length) lines.push(tr('card.noStock'));
  }
  return lines.join('\n');
}
