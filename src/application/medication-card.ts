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
  /** Add a list of the medicines whose strength was not checked. */
  unverified: boolean;
  days: number;
}
export interface CardLabel {
  /** The medicine in the cabinet, also when an old record has another name for it. */
  id: string;
  name: string;
  genericName: string;
  strengths: string[];
  /** The user confirmed the ingredients and strength against the package. */
  checked: boolean;
}
export interface CardMedicine extends CardLabel {
  amount: string;
}
/** What was planned. Nothing here says that a dose was taken. */
export interface CardPlan extends CardMedicine {
  /** Why the plan does not apply today: paused, or not started. */
  labels: string[];
  times: string;
  instructions: string;
  dates: string;
  source: string;
  upcoming: {
    plan: string;
    /** What differs from the plan above it, and the end date. */
    details: string[];
    label: CardLabel;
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
  /** The medicines on this card whose strength was not checked, or null without any. */
  unverified: {
    summary: string;
    medicines: CardLabel[];
    listed: boolean;
  } | null;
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
  state: State,
  medicine: MedicineSnapshot,
  i18n: Localizer,
): CardLabel {
  const strength = ({ ingredients, unit }: MedicineSnapshot) =>
    JSON.stringify([ingredients, unit]);
  const inCabinet = state.medicines.find((item) => item.id === medicine.id);
  return {
    id: medicine.id,
    name: medicine.name,
    genericName:
      medicine.genericName.toLocaleLowerCase() ===
      medicine.name.toLocaleLowerCase()
        ? ''
        : medicine.genericName,
    strengths: strengthLabels(medicine, i18n),
    // An old record cannot be checked any more, but the medicine that it names can.
    checked:
      medicine.labelChecked ||
      (!!inCabinet?.labelChecked && strength(inCabinet) === strength(medicine)),
  };
}

function describePlan(state: State, version: Regimen, i18n: Localizer) {
  return {
    ...describe(state, version.medicine, i18n),
    amount: amountLabel(version.amount, version.unit, i18n),
    times: planTimes(version, i18n),
    instructions: version.instructions,
    source: i18n.tr(`plans.source_${version.source}`),
  };
}

function plannedChange(
  state: State,
  current: Regimen,
  next: Regimen,
  i18n: Localizer,
): NonNullable<CardPlan['upcoming']> {
  const { tr } = i18n;
  const before = describePlan(state, current, i18n);
  const after = describePlan(state, next, i18n);
  const strength = after.strengths.join(tr('card.strengthSeparator'));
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
      ...(before.strengths.join(tr('card.strengthSeparator')) === strength
        ? []
        : [strength]),
      ...(before.instructions === after.instructions
        ? []
        : [after.instructions]),
      ...(next.endOn
        ? [tr('card.planEnds', { date: cardDate(next.endOn, i18n) })]
        : []),
      ...(before.source === after.source ? [] : [after.source]),
      ...(current.status !== 'paused' && next.status === 'paused'
        ? [tr('card.planPaused')]
        : []),
    ],
    label: after,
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
          ...describePlan(state, version, i18n),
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
          upcoming: upcoming && plannedChange(state, version, upcoming, i18n),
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
        ...describe(state, dose.medicine, i18n),
        amount: amountLabel(dose.amount, dose.unit, i18n),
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
            ...describe(state, medicine, i18n),
            amount: tr('card.quantityNotRecorded'),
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
      if (stock.unknownExpiry)
        warnings.push(
          stock.unknownExpiry === stock.total
            ? tr('common.expiryNotRecorded')
            : tr('card.someWithoutExpiry', {
                quantity: amountLabel(stock.unknownExpiry, medicine.unit, i18n),
              }),
        );
      return [
        {
          ...describe(state, medicine, i18n),
          amount: amountLabel(stock.total, medicine.unit, i18n),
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
  const plan = options.plan ? planSection(state, now, i18n) : null;
  const taken = options.taken
    ? takenSection(state, options.days, now, i18n)
    : null;
  const home = options.home ? homeSection(state, now, i18n) : null;
  const labels: CardLabel[] = [
    ...(plan?.plans.flatMap((item) =>
      item.upcoming ? [item, item.upcoming.label] : [item],
    ) ?? []),
    ...(taken?.days.flatMap((item) => item.doses) ?? []),
    ...(home ?? []),
  ];
  return {
    sample: state.dataset === 'demo',
    madeOn: i18n.tr('card.dateAndTime', {
      date: cardDate(now, i18n),
      time: cardTime(now, i18n),
    }),
    plan,
    taken,
    home,
    unverified: unverifiedSection(labels, options.unverified, i18n),
  };
}

/** One entry for each medicine, with every strength that the card shows unchecked. */
function unverifiedSection(
  labels: CardLabel[],
  listed: boolean,
  { tr, language }: Localizer,
): MedicationCard['unverified'] {
  const byId = new Map<string, CardLabel>();
  for (const { id, name, genericName, strengths, checked } of labels) {
    if (checked) continue;
    const known = byId.get(id);
    byId.set(id, {
      id,
      name: known?.name ?? name,
      genericName: known?.genericName ?? genericName,
      strengths: [...new Set([...(known?.strengths ?? []), ...strengths])],
      checked,
    });
  }
  if (!byId.size) return null;
  const summary =
    byId.size === 1
      ? tr('card.unverifiedOne')
      : tr('card.unverifiedMany', { count: byId.size });
  return {
    summary: listed ? tr('card.unverifiedListed', { summary }) : summary,
    medicines: [...byId.values()].sort((a, b) =>
      a.name.localeCompare(b.name, cardLocales[language]),
    ),
    listed,
  };
}

/** The same content as the drawn card, for screen readers and native sharing. */
export function medicationCardText(
  card: MedicationCard,
  i18n: Localizer,
): string {
  const { tr } = i18n;
  const line = (item: CardLabel, extra: string[]) =>
    [
      item.genericName
        ? tr('card.nameWithGeneric', {
            name: item.name,
            genericName: item.genericName,
          })
        : item.name,
      item.strengths.join(tr('card.strengthSeparator')),
      ...extra,
    ].join(' · ');
  const lines = [
    tr('card.title') +
      (card.sample ? ` - ${tr('card.sample').toUpperCase()}` : ''),
    tr('card.madeOn', { time: card.madeOn }),
    tr('card.source'),
  ];
  if (card.unverified) lines.push(card.unverified.summary);
  if (card.plan) {
    lines.push('', tr('card.plan').toUpperCase(), card.plan.detail);
    // Several lines belong to one plan, so an empty line separates two plans.
    card.plan.plans.forEach((plan, index) =>
      lines.push(
        ...(index ? [''] : []),
        line(plan, [plan.amount, plan.times, ...plan.labels]),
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
      lines.push(
        day.date,
        ...day.doses.map((dose) => line(dose, [dose.amount, dose.time])),
      );
    if (!card.taken.days.length) lines.push(tr('card.noDoses'));
  }
  if (card.home) {
    lines.push('', tr('card.home').toUpperCase(), tr('card.homeDetail'));
    lines.push(
      ...card.home.map((item) => line(item, [item.amount, ...item.warnings])),
    );
    if (!card.home.length) lines.push(tr('card.noStock'));
  }
  if (card.unverified?.listed)
    lines.push(
      '',
      tr('card.unverified').toUpperCase(),
      tr('card.unverifiedDetail'),
      ...card.unverified.medicines.map((item) => line(item, [])),
    );
  return lines.join('\n');
}
