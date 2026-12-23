import {
  localDate,
  type Dose,
  type MedicineSnapshot,
  type State,
  type Unit,
} from '../domain/model';
import { medicineStock } from './queries';

export interface CardOptions {
  taken: boolean;
  home: boolean;
  days: number;
}
export interface CardMedicine {
  name: string;
  genericName: string;
  strengths: string[];
  /** The user confirmed the ingredients and strength against the package. */
  checked: boolean;
  amount: string;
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
  taken: {
    period: string;
    days: { date: string; doses: CardDose[] }[];
  } | null;
  home: CardStock[] | null;
}

export const cardText = {
  title: 'Medication card',
  source:
    'From records the user entered in MedKit. Not a verified prescription list.',
  unverified:
    'Unverified: the strength was not checked against the medicine package.',
  taken: 'Taken',
  noDoses: 'No doses recorded in this period. The records may be incomplete.',
  home: 'At home',
  homeDetail: 'Medicines in the cabinet. This does not mean they were taken.',
  noStock: 'No medicines recorded at home.',
  sample: 'Sample data',
};

// The card is written in English, so its dates do not follow the device language.
function cardDate(value: string | Date): string {
  const date =
    typeof value === 'string' && value.length === 10
      ? new Date(`${value}T12:00:00`)
      : new Date(value);
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
function cardTime(value: string): string {
  return new Date(value).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function amountLabel(amount: number, unit: Unit): string {
  if (unit === 'mL' || amount === 1) return `${amount} ${unit}`;
  return `${amount} ${unit}s`;
}

function strengthLabels(medicine: MedicineSnapshot): string[] {
  if (!medicine.ingredients.length) return ['Ingredients not recorded'];
  return medicine.ingredients.map((item) => {
    const strength =
      item.amount === null
        ? 'strength not recorded'
        : item.unit === '%'
          ? `${item.amount}%`
          : `${item.amount} ${item.unit} per ${item.per === 1 ? '' : `${item.per} `}${medicine.unit}`;
    const repeatsName =
      medicine.ingredients.length === 1 &&
      item.name.toLocaleLowerCase() === medicine.name.toLocaleLowerCase();
    return repeatsName
      ? strength.charAt(0).toLocaleUpperCase() + strength.slice(1)
      : `${item.name}, ${strength}`;
  });
}

function describe(medicine: MedicineSnapshot, amount: string): CardMedicine {
  return {
    name: medicine.name,
    genericName:
      medicine.genericName.toLocaleLowerCase() ===
      medicine.name.toLocaleLowerCase()
        ? ''
        : medicine.genericName,
    strengths: strengthLabels(medicine),
    checked: medicine.labelChecked,
    amount,
  };
}

function takenSection(
  state: State,
  days: number,
  now: string,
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
    period: `${cardDate(from)} to ${cardDate(now)}`,
    days: [...byDate].map(([date, doses]) => ({
      date: cardDate(date),
      doses: doses.map((dose) => ({
        ...describe(dose.medicine, amountLabel(dose.amount, dose.unit)),
        time: cardTime(dose.at),
      })),
    })),
  };
}

function homeSection(state: State, now: string): CardStock[] {
  return state.medicines
    .filter((medicine) => !medicine.archived)
    .flatMap((medicine) => {
      const hasBatch = state.batches.some(
        (batch) => batch.medicineId === medicine.id,
      );
      if (!hasBatch)
        return [
          { ...describe(medicine, 'Quantity not recorded'), warnings: [] },
        ];
      const stock = medicineStock(state, medicine.id, localDate(now));
      if (stock.total === 0) return [];
      const warnings: string[] = [];
      if (stock.expired)
        warnings.push(
          stock.expired === stock.total
            ? 'Expired'
            : `${amountLabel(stock.expired, medicine.unit)} expired`,
        );
      if (stock.unknownExpiry)
        warnings.push(
          stock.unknownExpiry === stock.total
            ? 'Expiry not recorded'
            : `Expiry not recorded for ${amountLabel(stock.unknownExpiry, medicine.unit)}`,
        );
      return [
        {
          ...describe(medicine, amountLabel(stock.total, medicine.unit)),
          warnings,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function medicationCard(
  state: State,
  options: CardOptions,
  now = new Date().toISOString(),
): MedicationCard {
  return {
    sample: state.dataset === 'demo',
    madeOn: `${cardDate(now)}, ${cardTime(now)}`,
    taken: options.taken ? takenSection(state, options.days, now) : null,
    home: options.home ? homeSection(state, now) : null,
  };
}

export function hasUnverified(card: MedicationCard): boolean {
  return [
    ...(card.taken?.days.flatMap((day) => day.doses) ?? []),
    ...(card.home ?? []),
  ].some((medicine) => !medicine.checked);
}

/** The same content as the drawn card, for screen readers and native sharing. */
export function medicationCardText(card: MedicationCard): string {
  const line = (item: CardMedicine, extra: string[]) =>
    [
      item.name + (item.genericName ? ` (${item.genericName})` : ''),
      item.strengths.join('; ') + (item.checked ? '' : ' (unverified)'),
      item.amount,
      ...extra,
    ].join(' · ');
  const lines = [
    cardText.title + (card.sample ? ` - ${cardText.sample.toUpperCase()}` : ''),
    `Made ${card.madeOn}`,
    cardText.source,
  ];
  if (hasUnverified(card)) lines.push(cardText.unverified);
  if (card.taken) {
    lines.push('', cardText.taken.toUpperCase(), card.taken.period);
    for (const day of card.taken.days)
      lines.push(day.date, ...day.doses.map((dose) => line(dose, [dose.time])));
    if (!card.taken.days.length) lines.push(cardText.noDoses);
  }
  if (card.home) {
    lines.push('', cardText.home.toUpperCase(), cardText.homeDetail);
    lines.push(...card.home.map((item) => line(item, item.warnings)));
    if (!card.home.length) lines.push(cardText.noStock);
  }
  return lines.join('\n');
}
