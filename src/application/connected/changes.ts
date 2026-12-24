import type { Command } from '../../domain/commands';
import { roundQuantity, type State, type Unit } from '../../domain/model';
import { catalogs, type English } from '../../i18n/catalog';
import { english, languages, localizer, type Localizer } from '../../i18n';
import type { Change, Description, OwnerReview } from './contracts';

type MedicineChange = Extract<Change, { kind: 'add_medicine' }>['medicine'];
/** An assistant's reading of the package classification, kept as an unverified note. */
export function classificationReading(
  medicine: Pick<MedicineChange, 'classification' | 'classificationSource'>,
  { tr }: Localizer,
) {
  if (medicine.classification === 'unknown') return '';
  const classification = tr(`review.classification_${medicine.classification}`);
  const source = medicine.classificationSource;
  return source
    ? tr('review.classificationReadFrom', { classification, source })
    : tr('review.classificationRead', { classification });
}

/** Shortens text without leaving half of a character that takes two code units. */
const shorten = (text: string, length: number) =>
  text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');

/** The text to store when an assistant adds a medicine. The classification reading always fits. */
function medicineText(medicine: MedicineChange) {
  const label = {
    classification: medicine.classification,
    classificationSource: shorten(medicine.classificationSource, 500),
  };
  const reading = classificationReading(label, english);
  const room = 4000 - (reading ? reading.length + 1 : 0);
  const notes = shorten(medicine.notes, room);
  return { label, notes, stored: [notes, reading].filter(Boolean).join('\n') };
}

/**
 * Records keep the sentences that MedKit adds itself in English, for every client.
 * This shows them in the reader's language and leaves the person's own text alone.
 */
export function showAppNotes(text: string, i18n: Localizer): string {
  if (i18n.language === 'en') return text;
  const readings = (['otc', 'prescription'] as const).map((classification) => {
    const reading = (classificationSource: string, language: Localizer) =>
      classificationReading({ classification, classificationSource }, language);
    return { reading, start: reading('', english) };
  });
  return text
    .split('\n')
    .map((line) => {
      if (line === english.tr('review.undoReason'))
        return i18n.tr('review.undoReason');
      const match = readings.find(({ start }) => line.startsWith(start));
      if (!match) return line;
      const source = line.slice(match.start.length).replace(/^: /, '');
      return match.reading(source, i18n);
    })
    .join('\n');
}

export function changeCommands(change: Change, id: () => string): Command[] {
  switch (change.kind) {
    case 'add_medicine': {
      const medicineId = id();
      // Extracted labels remain unverified even when a model claims verification.
      // The assistant's classification reading is kept in notes for the owner to confirm.
      return [
        {
          type: 'medicine.save',
          id: medicineId,
          data: {
            ...change.medicine,
            notes: medicineText(change.medicine).stored,
            labelChecked: false,
            classification: 'unknown',
            classificationSource: '',
          },
        },
        { type: 'batch.add', id: id(), data: { ...change.batch, medicineId } },
      ];
    }
    case 'add_batch':
      return [{ type: 'batch.add', id: id(), data: change.batch }];
    case 'record_dose':
      return [{ type: 'dose.record', id: id(), data: change.dose }];
    case 'start_episode': {
      const episodeId = id();
      return [
        { type: 'episode.add', id: episodeId, data: change.episode },
        ...change.symptoms.map((data): Command => ({
          type: 'observation.add',
          id: id(),
          data: { ...data, episodeId },
        })),
      ];
    }
    case 'record_symptom':
      return [{ type: 'observation.add', id: id(), data: change.observation }];
    case 'resolve_episode':
      return [{ type: 'episode.resolve', id: change.episodeId, at: change.at }];
    case 'adjust_stock':
      return [
        {
          type: 'batch.adjust',
          id: change.batchId,
          quantity: change.quantity,
          reason: change.reason,
        },
      ];
    case 'void_dose':
      return [
        {
          type: 'dose.void',
          id: change.doseId,
          reason: change.reason,
          returnStock: change.returnStock,
        },
      ];
  }
}

type Label = Exclude<keyof English['review'], `title_${string}`>;

/** Describes a change for the owner. MCP clients always receive the English version. */
export function describeChange(
  change: Change,
  state: State,
  i18n: Localizer,
): Description {
  const { tr, say, list } = i18n;
  // The owner sees the amount that MedKit saves.
  const quantity = (amount: number, unit: Unit) =>
    i18n.quantity(roundQuantity(amount), unit);
  const details: Description['details'] = [];
  const add = (label: Label, value: string | number | null | undefined) =>
    details.push({
      label: say({ key: `review.${label}` }),
      value: String(value ?? tr('common.notRecorded')),
    });
  const describe = (title: keyof English['review'] & `title_${string}`) => ({
    title: tr(`review.${title}`),
    details,
  });
  const none = tr('review.none');
  const notRecorded = tr('common.notRecorded');
  const medicine = (id: string) => state.medicines.find((m) => m.id === id);
  const batch = (id: string) => state.batches.find((b) => b.id === id);
  const ingredients = (m: Pick<MedicineChange, 'ingredients' | 'unit'>) =>
    m.ingredients
      .map((i) => {
        const facts = {
          ingredient: i.name,
          strengthUnit: i.unit,
          per: i.per,
          unit: i18n.unit(m.unit),
        };
        return i.amount === null
          ? tr('review.ingredientUnknown', facts)
          : tr('review.ingredient', { ...facts, amount: i.amount });
      })
      .join(tr('review.ingredientSeparator')) || notRecorded;
  const stockFromTo = (before: number, after: number, unit: Unit) =>
    tr('review.stockFromTo', {
      before: roundQuantity(before),
      after: quantity(after, unit),
    });
  const medicineDetails = (id: string) => {
    const m = medicine(id);
    add('medicine', m?.name);
    add('ingredients', m && ingredients(m));
  };
  const batchDetails = (id: string) => {
    const b = batch(id);
    add('location', b?.location || notRecorded);
    add('expiry', b?.expiresOn);
    if (b?.acquiredOn) add('acquired', b.acquiredOn);
  };
  const symptom = (
    s: Omit<State['observations'][number], 'id' | 'episodeId'>,
  ) => {
    add('symptom', s.symptom);
    add('severity', tr(`records.severity_${s.severity}`));
    add('observedAt', s.at);
    add('notes', s.notes || none);
  };
  switch (change.kind) {
    case 'add_medicine': {
      const m = change.medicine;
      add('medicine', m.name);
      add('genericName', m.genericName || notRecorded);
      add('otherNames', list(m.aliases) || none);
      add('ingredients', ingredients(m));
      add('form', m.form);
      add('quantity', quantity(change.batch.quantity, m.unit));
      add('expiry', change.batch.expiresOn);
      add('acquired', change.batch.acquiredOn);
      add('location', change.batch.location || notRecorded);
      add('lowStockAt', roundQuantity(change.batch.lowStockAt));
      const { label, notes } = medicineText(m);
      add('notes', notes || none);
      const reading = classificationReading(label, i18n);
      if (reading) add('classification', reading);
      add(
        'verification',
        tr(reading ? 'review.verificationRead' : 'review.verificationNone'),
      );
      return describe('title_add_medicine');
    }
    case 'add_batch': {
      const m = medicine(change.batch.medicineId);
      medicineDetails(change.batch.medicineId);
      add(
        'quantity',
        m ? quantity(change.batch.quantity, m.unit) : change.batch.quantity,
      );
      add('expiry', change.batch.expiresOn);
      add('acquired', change.batch.acquiredOn);
      add('location', change.batch.location || notRecorded);
      add('lowStockAt', roundQuantity(change.batch.lowStockAt));
      return describe('title_add_batch');
    }
    case 'record_dose': {
      const d = change.dose;
      medicineDetails(d.medicineId);
      add('amount', quantity(d.amount, d.unit));
      add('eventTime', d.at);
      add('outcome', tr(`records.outcome_${d.outcome}`));
      if (d.batchId) batchDetails(d.batchId);
      const before = d.batchId ? (batch(d.batchId)?.quantity ?? 0) : 0;
      add(
        'stockChange',
        d.deductStock
          ? stockFromTo(before, roundQuantity(before - d.amount), d.unit)
          : tr('review.noDeduction'),
      );
      add(
        'episode',
        state.episodes.find((e) => e.id === d.episodeId)?.title ??
          tr('review.notLinked'),
      );
      add(
        'plan',
        state.regimens.find((r) => r.id === d.regimenId)?.instructions ??
          tr('review.notLinked'),
      );
      add('notes', d.notes || none);
      return describe(`title_dose_${d.outcome}`);
    }
    case 'start_episode':
      add('episode', change.episode.title);
      add('startedAt', change.episode.onsetAt);
      add('notes', change.episode.notes || none);
      change.symptoms.forEach(symptom);
      return describe('title_start_episode');
    case 'record_symptom':
      add(
        'episode',
        state.episodes.find((e) => e.id === change.observation.episodeId)
          ?.title,
      );
      symptom(change.observation);
      return describe('title_record_symptom');
    case 'resolve_episode':
      add(
        'episode',
        state.episodes.find((e) => e.id === change.episodeId)?.title,
      );
      add('recoveredAt', change.at);
      add('medicationPlans', tr('review.plansStay'));
      return describe('title_resolve_episode');
    case 'adjust_stock': {
      const b = batch(change.batchId)!;
      medicineDetails(b.medicineId);
      batchDetails(b.id);
      add(
        'stockChange',
        stockFromTo(b.quantity, change.quantity, medicine(b.medicineId)!.unit),
      );
      add('reason', change.reason);
      return describe('title_adjust_stock');
    }
    case 'void_dose': {
      const d = state.doses.find((d) => d.id === change.doseId)!;
      const amount = quantity(d.amount, d.unit);
      add('medicine', d.medicine.name);
      add(
        'originalDose',
        tr('review.doseAt', { quantity: amount, time: d.at }),
      );
      add('reason', change.reason);
      add(
        'stockChange',
        change.returnStock
          ? tr('review.returnStock', { quantity: amount })
          : tr('review.keepStock'),
      );
      add('history', tr('review.historyStays'));
      return describe('title_void_dose');
    }
  }
}

/** The same description in every other language, for the owner's screen only. */
export function translateChange(
  change: Change,
  state: State,
): Record<string, Description> {
  return Object.fromEntries(
    languages
      .filter((language) => language !== 'en')
      .map((language) => [
        language,
        describeChange(change, state, localizer(language)),
      ]),
  );
}

/** Reviews saved before translations existed keep English values; known names are translated. */
export function reviewDescription(
  review: OwnerReview,
  i18n: Localizer,
): Description {
  if (i18n.language === 'en') return review;
  const translated = review.translations?.[i18n.language];
  if (translated) return translated;
  const names = Object.entries(catalogs.en.review) as [
    keyof English['review'],
    string,
  ][];
  const translate = (text: string) => {
    const key = names.find(([, value]) => value === text)?.[0];
    return key ? i18n.say({ key: `review.${key}` }) : text;
  };
  return {
    title: translate(review.title),
    details: review.details.map(({ label, value }) => ({
      label: translate(label),
      value,
    })),
  };
}

// Compensating commands for a directly saved change. The original record stays in history;
// undo archives, discards or voids it instead of rewriting the past.
export function undoCommands(
  change: Change,
  commands: Command[],
  before: State,
): { commands: Command[]; needsUnchangedRecords: boolean } | null {
  const reason = english.tr('review.undoReason');
  switch (change.kind) {
    case 'add_medicine':
      return {
        commands: [
          { type: 'batch.discard', id: commands[1]!.id },
          { type: 'medicine.archive', id: commands[0]!.id, archived: true },
        ],
        needsUnchangedRecords: false,
      };
    case 'add_batch':
      return {
        commands: [{ type: 'batch.discard', id: commands[0]!.id }],
        needsUnchangedRecords: false,
      };
    case 'record_dose':
      return {
        commands: [
          {
            type: 'dose.void',
            id: commands[0]!.id,
            reason,
            returnStock: change.dose.deductStock,
          },
        ],
        needsUnchangedRecords: false,
      };
    case 'adjust_stock': {
      const previous = before.batches.find((b) => b.id === change.batchId);
      if (!previous) return null;
      // Restoring an absolute quantity is only correct if nothing else moved the stock since.
      return {
        commands: [
          {
            type: 'batch.adjust',
            id: change.batchId,
            quantity: previous.quantity,
            reason,
          },
        ],
        needsUnchangedRecords: true,
      };
    }
    default:
      return null;
  }
}
