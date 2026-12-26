import { type RefObject, useRef, useState } from 'react';
import { View } from 'react-native';
import { message, UserError, userError } from '../../i18n';
import {
  type Dose,
  type Regimen,
  type State,
  localDate,
} from '../../domain/model';
import {
  countedAfter,
  firstRecord,
  stockEdited,
} from '../../application/corrections';
import { canLink, planBrief, versionOn } from '../../application/plans';
import {
  Button,
  Choice,
  Copy,
  Field,
  FormDialog,
  Notice,
  Toggle,
} from '../components';
import { DateField } from '../fields/DateField';
import { useI18n } from '../language';
import { useSaved } from '../saved';
import { useRecords, uuid } from '../store';
import {
  parseNumberInput,
  formatDateTimeInput,
  parseDateTimeInput,
  tryDateTime,
} from '../format';

/** The batches to choose from. The one that expires first comes first. */
const batchesOf = (
  state: State,
  medicineId: string,
  original?: string | null,
) =>
  state.batches
    .filter(
      (batch) =>
        batch.medicineId === medicineId &&
        (!batch.discarded || batch.id === original),
    )
    .sort((a, b) =>
      (a.expiresOn ?? '9999-12-31').localeCompare(b.expiresOn ?? '9999-12-31'),
    );

interface Draft {
  medicineId: string;
  batchId: string;
  amount: string;
  deduct: boolean;
  at: string;
  outcome: Dose['outcome'];
  episodeId: string;
  notes: string;
}
type Change = (change: Partial<Draft>) => void;
type Stock = Pick<Draft, 'batchId' | 'deduct'>;
interface StockChoice {
  batchChosen?: boolean;
  /** A manual yes applies to that batch. A manual no leaves stock alone. */
  deductFrom?: string | null;
}

/** Prefer the earliest expiry among batches available on the dose day. */
function usualStock(
  state: State,
  medicineId: string,
  day: string | null,
): Stock {
  const batch =
    day &&
    batchesOf(state, medicineId).find(
      (item) =>
        item.quantity > 0 &&
        (!item.acquiredOn || item.acquiredOn <= day) &&
        (!item.expiresOn || item.expiresOn >= day),
    );
  return { batchId: batch ? batch.id : '', deduct: !!batch };
}

function DoseFields({
  draft,
  change,
  choice,
  plan,
  fixedMedicine,
  plannedTimes = [],
  stockOf,
  deducts = (batchId) => !!batchId,
  originalBatchId,
  noBatch,
  deductHint,
}: {
  draft: Draft;
  change: Change;
  /** Keep manual choices with the form, even while the correction fields are hidden. */
  choice: RefObject<StockChoice>;
  plan?: Regimen;
  fixedMedicine?: boolean;
  plannedTimes?: string[];
  stockOf(medicineId: string, day: string | null): Stock;
  deducts?(batchId: string): boolean;
  /** Stays in the list, also after it was discarded. */
  originalBatchId?: string | null;
  noBatch?: string;
  deductHint?: string;
}) {
  const { tr, unit, quantity } = useI18n();
  const { state } = useRecords();
  const medicines = state!.medicines.filter(
    (item) => !item.archived || item.id === draft.medicineId,
  );
  const medicine = medicines.find((item) => item.id === draft.medicineId);
  const batches = batchesOf(state!, draft.medicineId, originalBatchId);
  const batch = batches.find((item) => item.id === draft.batchId);
  const at = tryDateTime(draft.at);
  const day = at && localDate(at);
  const changeTime = (at: string) => {
    const time = tryDateTime(at);
    const { batchChosen, deductFrom } = choice.current;
    if (!time || batchChosen) return change({ at });
    const stock = stockOf(draft.medicineId, localDate(time));
    if (deductFrom !== undefined) stock.deduct = stock.batchId === deductFrom;
    change({ at, ...stock });
  };
  return (
    <>
      {fixedMedicine ? (
        <Copy size={21} weight="medium">
          {medicine?.name}
        </Copy>
      ) : (
        <Choice
          label={tr('forms.medicine')}
          value={draft.medicineId}
          startOpen={!draft.medicineId}
          options={medicines.map((item) => ({
            value: item.id,
            label: item.name,
          }))}
          onChange={(medicineId) => {
            if (medicineId === draft.medicineId) return;
            choice.current = {};
            change({
              medicineId,
              ...stockOf(medicineId, day),
              // The same number of tablets can be right. Tablets instead of mL cannot.
              amount:
                medicines.find((item) => item.id === medicineId)?.unit ===
                medicine?.unit
                  ? draft.amount
                  : '',
            });
          }}
        />
      )}
      <Field
        label={tr('forms.amountIn', {
          unit: medicine ? unit(medicine.unit) : tr('forms.unitFallback'),
        })}
        value={draft.amount}
        onChange={(amount) => change({ amount })}
        keyboard="decimal-pad"
        placeholder={tr('forms.amountPlaceholder')}
      />
      {(plan?.kind === 'scheduled' || draft.outcome !== 'taken') && (
        <Choice
          label={tr('forms.doseOutcome')}
          value={draft.outcome}
          onChange={(value) => change({ outcome: value as Dose['outcome'] })}
          options={(['taken', 'skipped', 'missed'] as const).map((value) => ({
            value,
            label: tr(`common.outcome_${value}`),
          }))}
        />
      )}
      <DateField
        label={tr('forms.doseAt')}
        kind="datetime-local"
        value={draft.at}
        onChange={changeTime}
      />
      {!!plannedTimes.length && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {plannedTimes.map((planned) => (
            <Button
              key={planned}
              label={tr('forms.plannedTime', { time: planned.slice(-5) })}
              kind="secondary"
              small
              onPress={() => changeTime(planned)}
            />
          ))}
        </View>
      )}
      {draft.outcome === 'taken' && (
        <>
          <Choice
            label={tr('forms.inventoryBatch')}
            value={draft.batchId}
            onChange={(batchId) => {
              choice.current.batchChosen = true;
              if (batchId !== draft.batchId)
                change({ batchId, deduct: deducts(batchId) });
            }}
            options={[
              { value: '', label: noBatch ?? tr('forms.noBatch') },
              ...batches.map((item) => ({
                value: item.id,
                label: [
                  item.location || tr('forms.unspecifiedLocation'),
                  medicine
                    ? quantity(item.quantity, medicine.unit)
                    : item.quantity,
                  item.expiresOn
                    ? tr('forms.expiresOn', { date: item.expiresOn })
                    : tr('forms.expiryUnknown'),
                  ...(item.acquiredOn
                    ? [tr('medicine.acquired', { date: item.acquiredOn })]
                    : []),
                  ...(item.discarded ? [tr('common.discarded')] : []),
                ].join(' · '),
              })),
            ]}
          />
          {batch?.acquiredOn && day && batch.acquiredOn > day && (
            <Notice>{tr('forms.laterBatchNotice')}</Notice>
          )}
          {batch?.expiresOn && day && batch.expiresOn < day && (
            <Notice>{tr('forms.expiredBatchNotice')}</Notice>
          )}
          {batch && !batch.discarded && (
            <Toggle
              label={tr('forms.deductStock')}
              hint={deductHint}
              value={draft.deduct}
              onChange={(deduct) => {
                choice.current.deductFrom = deduct ? draft.batchId : null;
                change({ deduct });
              }}
            />
          )}
        </>
      )}
      <Choice
        label={tr('forms.relatedEpisode')}
        value={draft.episodeId}
        onChange={(episodeId) => change({ episodeId })}
        options={[
          { value: '', label: tr('forms.noEpisode') },
          ...state!.episodes.map((episode) => ({
            value: episode.id,
            label: episode.resolvedAt
              ? tr('forms.resolvedEpisode', { title: episode.title })
              : episode.title,
          })),
        ]}
      />
      <Field
        label={tr('forms.doseNotes')}
        value={draft.notes}
        onChange={(notes) => change({ notes })}
        multiline
      />
    </>
  );
}

function recordCommand(
  state: State,
  draft: Draft,
  { id, at, plan }: { id: string; at?: string; plan?: Regimen },
) {
  const medicine = state.medicines.find((item) => item.id === draft.medicineId);
  if (!medicine) throw userError('error.chooseMedicine');
  if (!draft.amount.trim()) throw new UserError(message('forms.enterAmount'));
  const taken = draft.outcome === 'taken';
  return {
    type: 'dose.record' as const,
    id,
    data: {
      medicineId: medicine.id,
      batchId: (taken && draft.batchId) || null,
      regimenId: plan?.id ?? null,
      episodeId: draft.episodeId || null,
      amount: parseNumberInput(draft.amount),
      unit: medicine.unit,
      at: at ?? parseDateTimeInput(draft.at),
      outcome: draft.outcome,
      notes: draft.notes,
      deductStock: taken && !!draft.batchId && draft.deduct,
    },
  };
}

/** A planned time can be missing when the clocks move forward. */
function passedTimes(plan: Regimen | undefined, at: string | null): string[] {
  const day = at && localDate(at);
  if (
    !day ||
    plan?.kind !== 'scheduled' ||
    plan.status !== 'active' ||
    day < plan.startOn ||
    (plan.endOn && day > plan.endOn)
  )
    return [];
  const now = Date.now();
  return plan.times
    .map((time) => `${day} ${time}`)
    .filter((planned) => {
      const time = tryDateTime(planned);
      return time && Date.parse(time) < now;
    });
}

export function DoseForm({
  medicineId,
  plan,
  onClose,
}: {
  medicineId?: string;
  plan?: Regimen;
  onClose(): void;
}) {
  const i18n = useI18n();
  const { tr } = i18n;
  const { state, run } = useRecords();
  const { showDose } = useSaved();
  const [id] = useState(uuid);
  const choice = useRef<StockChoice>({});
  const [draft, setDraft] = useState<Draft>(() => {
    const medicines = state!.medicines.filter((item) => !item.archived);
    // With several medicines, the person chooses. A preselected one is easy to overlook.
    const initial =
      plan?.medicineId ??
      medicineId ??
      (medicines.length === 1 ? medicines[0]!.id : '');
    const now = new Date();
    return {
      medicineId: initial,
      ...usualStock(state!, initial, localDate(now)),
      amount: plan?.amount.toString() ?? '',
      at: formatDateTimeInput(now),
      outcome: 'taken',
      episodeId: plan?.episodeId ?? '',
      notes: '',
    };
  });
  // During a repeated hour the same clock reading can mean a different time at save.
  const [resolvedAt, setResolvedAt] = useState(() => tryDateTime(draft.at));
  // After midnight, a person can record a dose of the day before a change.
  const [version, setVersion] = useState(plan);
  const [amountTyped, setAmountTyped] = useState(false);
  const change: Change = (next) => {
    if (next.amount !== undefined) setAmountTyped(true);
    // A half-typed date says nothing about the day.
    const time = next.at === undefined ? undefined : tryDateTime(next.at);
    if (time !== undefined) setResolvedAt(time);
    const planned =
      time && plan
        ? (versionOn(state!, plan.id, localDate(time)) ?? plan)
        : version;
    setVersion(planned);
    setDraft((current) => ({
      ...current,
      ...(planned &&
        planned.id !== version?.id &&
        !amountTyped && { amount: planned.amount.toString() }),
      ...next,
    }));
  };
  return (
    <FormDialog
      title={tr('common.recordDose')}
      submitLabel={tr(`forms.submit_${draft.outcome}`)}
      onClose={onClose}
      onSubmit={async (edit) => {
        await run(
          [
            recordCommand(state!, draft, {
              id,
              plan: version,
              at: resolvedAt ?? undefined,
            }),
          ],
          edit,
        );
        showDose(id);
      }}
    >
      <DoseFields
        draft={draft}
        change={change}
        choice={choice}
        plan={version}
        fixedMedicine={!!plan}
        stockOf={(medicineId, day) => usualStock(state!, medicineId, day)}
        plannedTimes={passedTimes(version, resolvedAt)}
      />
      {version && version.id !== plan?.id && (
        <Notice>
          {tr('forms.planThatDay', { plan: planBrief(version, i18n) })}
        </Notice>
      )}
      <Copy muted size={13}>
        {draft.outcome === 'taken'
          ? tr('forms.takenLimit')
          : tr('forms.notTakenLimit')}
      </Copy>
    </FormDialog>
  );
}

/** Whether a correction gives back what the dose took from its batch. */
function stockOfDose(state: State, dose: Dose) {
  const batch = state.batches.find((item) => item.id === dose.batchId);
  // A batch that was counted later already has the right stock.
  const counted =
    !!batch && !batch.discarded && countedAfter(state, dose.id, batch.id);
  return {
    batch,
    counted,
    returns: dose.deductStock && !!batch && !batch.discarded && !counted,
  };
}

/** The plan of the dose. A dose that moves to another day belongs to the plan of that day. */
function planForDay(state: State, dose: Dose, at: string) {
  const plan = state.regimens.find((item) => item.id === dose.regimenId);
  const time = tryDateTime(at);
  if (!plan || !time || localDate(time) === localDate(dose.at)) return plan;
  const version = versionOn(state, plan.id, localDate(time));
  // The old link stays valid.
  return version &&
    canLink(state, version) &&
    (dose.outcome === 'taken' || version.kind === 'scheduled')
    ? version
    : plan;
}

export function CorrectDoseForm({
  dose,
  onClose,
}: {
  dose: Dose;
  onClose(): void;
}) {
  const { tr, quantity, dateTime } = useI18n();
  const { state, run } = useRecords();
  const { showDose, showMessage } = useSaved();
  const [id] = useState(uuid);
  // The dose left the package when it was first recorded, not when it was corrected.
  const countedLater = (batchId: string) =>
    countedAfter(state!, firstRecord(state!, dose.id), batchId);
  const stockNow = (medicineId: string, day: string | null): Stock => {
    const { batchId } = usualStock(state!, medicineId, day);
    return { batchId, deduct: !!batchId && !countedLater(batchId) };
  };
  // The answers rest on the stock of this moment. Saving checks that it is still the same.
  const [opened] = useState(state!);
  const [{ counted, returns, initial }] = useState(() => {
    const { batch, counted, returns } = stockOfDose(state!, dose);
    const draft: Draft = {
      medicineId: dose.medicineId,
      ...(dose.outcome === 'taken'
        ? { batchId: batch?.id ?? '', deduct: returns }
        : stockNow(dose.medicineId, localDate(dose.at))),
      amount: dose.amount.toString(),
      at: formatDateTimeInput(new Date(dose.at)),
      outcome: dose.outcome,
      episodeId: dose.episodeId ?? '',
      notes: dose.notes,
    };
    return { counted, returns, initial: draft };
  });
  const [draft, setDraft] = useState(initial);
  const choice = useRef<StockChoice>({});
  const [remove, setRemove] = useState(false);
  const [reason, setReason] = useState('');
  const [returnStock, setReturn] = useState(returns);
  const deducts = (batchId: string) =>
    batchId === initial.batchId
      ? initial.deduct
      : !!batchId && !countedLater(batchId);
  const stockOf = (medicineId: string, day: string | null): Stock =>
    dose.outcome === 'taken' && medicineId === initial.medicineId
      ? { batchId: initial.batchId, deduct: initial.deduct }
      : stockNow(medicineId, day);
  const plan =
    draft.medicineId === dose.medicineId
      ? planForDay(state!, dose, draft.at)
      : undefined;
  const taken = quantity(dose.amount, dose.unit);
  return (
    <FormDialog
      title={tr('forms.correctDoseTitle')}
      onClose={onClose}
      submitLabel={
        remove ? tr('forms.voidRecord') : tr('forms.submitCorrection')
      }
      destructive={remove}
      onSubmit={async (edit) => {
        if (
          [dose.batchId, draft.batchId].some(
            (batchId) => batchId && stockEdited(opened, state!, batchId),
          )
        )
          throw new UserError(message('forms.stockChanged'));
        const undo = {
          type: 'dose.void' as const,
          id: dose.id,
          reason:
            reason.trim() ||
            tr(remove ? 'forms.defaultReasonRemoved' : 'forms.defaultReason'),
          returnStock: remove ? returnStock : returns,
        };
        if (remove) {
          await run([undo], edit);
          showMessage(
            message('forms.recordVoided', { medicine: dose.medicine.name }),
          );
          return;
        }
        if (JSON.stringify(draft) === JSON.stringify(initial))
          throw new UserError(message('forms.nothingChanged'));
        const command = recordCommand(state!, draft, {
          id,
          plan,
          // The field shows minutes only. An unchanged time keeps its seconds.
          at: draft.at === initial.at ? dose.at : undefined,
        });
        await run([undo, command], edit);
        showDose(id);
      }}
    >
      <View style={{ gap: 4 }}>
        <Copy weight="medium">{dose.medicine.name}</Copy>
        <Copy muted size={13}>
          {[
            taken,
            tr(`records.outcome_${dose.outcome}`),
            dateTime(dose.at, { dateStyle: 'medium', timeStyle: 'short' }),
          ].join(' · ')}
        </Copy>
      </View>
      <Choice
        label={tr('forms.whatIsWrong')}
        value={remove ? 'remove' : 'edit'}
        onChange={(value) => setRemove(value === 'remove')}
        options={[
          { value: 'edit', label: tr('forms.reasonEdited') },
          { value: 'remove', label: tr('forms.reasonRemoved') },
        ]}
      />
      {remove ? (
        dose.deductStock &&
        (returns || counted) && (
          <Toggle
            label={tr('forms.returnStock')}
            hint={tr(counted ? 'forms.countedHint' : 'forms.returnStockHint')}
            value={returnStock}
            onChange={setReturn}
          />
        )
      ) : (
        <DoseFields
          draft={draft}
          change={(next) => setDraft((current) => ({ ...current, ...next }))}
          choice={choice}
          plan={plan}
          // A medicine that was not taken always belongs to its plan.
          fixedMedicine={draft.outcome !== 'taken'}
          stockOf={stockOf}
          deducts={deducts}
          originalBatchId={dose.batchId}
          noBatch={
            returns ? tr('forms.noBatchReturns', { amount: taken }) : undefined
          }
          deductHint={
            draft.batchId &&
            !deducts(draft.batchId) &&
            countedLater(draft.batchId)
              ? tr('forms.countedHint')
              : returns && !draft.deduct
                ? tr('forms.notDeductedReturns', { amount: taken })
                : undefined
          }
        />
      )}
      <Field
        label={tr('forms.correctionReason')}
        value={reason}
        onChange={setReason}
      />
      <Copy muted size={13}>
        {remove ? tr('forms.voidNotice') : tr('forms.correctionNotice')}
      </Copy>
    </FormDialog>
  );
}
