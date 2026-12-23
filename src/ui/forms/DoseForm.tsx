import { useState } from 'react';
import { userError } from '../../i18n';
import { type Dose, type Regimen, localDate } from '../../domain/model';
import { Choice, Copy, Field, FormDialog, Notice, Toggle } from '../components';
import { useI18n } from '../language';
import { useRecords, uuid } from '../store';
import {
  parseNumberInput,
  formatDateTimeInput,
  parseDateTimeInput,
  tryDateTime,
} from '../format';

export function DoseForm({
  medicineId,
  plan,
  onClose,
}: {
  medicineId?: string;
  plan?: Regimen;
  onClose(): void;
}) {
  const { tr, unit, quantity } = useI18n();
  const { state, run } = useRecords();
  const medicines = state!.medicines.filter((item) => !item.archived);
  const initialId = plan?.medicineId ?? medicineId ?? medicines[0]?.id ?? '';
  const batchesFor = (id: string) =>
    state!.batches
      .filter((batch) => batch.medicineId === id && !batch.discarded)
      .sort((a, b) =>
        (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999'),
      );
  const initialBatch = batchesFor(initialId).find(
    (batch) =>
      batch.quantity > 0 && batch.expiresOn && batch.expiresOn >= localDate(),
  );
  const [selected, setSelected] = useState(initialId);
  const [batchId, setBatch] = useState(initialBatch?.id ?? '');
  const [amount, setAmount] = useState(plan?.amount.toString() ?? '');
  const [deduct, setDeduct] = useState(!!initialBatch);
  const [at, setAt] = useState(formatDateTimeInput());
  const [outcome, setOutcome] = useState<Dose['outcome']>('taken');
  const [episodeId, setEpisode] = useState(plan?.episodeId ?? '');
  const [notes, setNotes] = useState('');
  const medicine = medicines.find((item) => item.id === selected);
  const batch = state!.batches.find((item) => item.id === batchId);
  return (
    <FormDialog
      title={tr('common.recordDose')}
      submitLabel={tr(`forms.submit_${outcome}`)}
      onClose={onClose}
      onSubmit={async (edit) => {
        if (!medicine) throw userError('error.chooseMedicine');
        await run(
          [
            {
              type: 'dose.record',
              id: uuid(),
              data: {
                medicineId: medicine.id,
                batchId: batchId || null,
                regimenId: plan?.id ?? null,
                episodeId: episodeId || null,
                amount: parseNumberInput(amount),
                unit: medicine.unit,
                at: parseDateTimeInput(at),
                outcome,
                notes,
                deductStock: outcome === 'taken' && deduct,
              },
            },
          ],
          edit,
        );
      }}
    >
      {plan ? (
        <Copy size={21} weight="medium">
          {plan.medicine.name}
        </Copy>
      ) : (
        <Choice
          label={tr('forms.medicine')}
          value={selected}
          options={medicines.map((item) => ({
            value: item.id,
            label: item.name,
          }))}
          onChange={(value) => {
            setSelected(value);
            setBatch('');
            setDeduct(false);
            setAmount('');
          }}
        />
      )}
      <Field
        label={tr('forms.amountIn', {
          unit: medicine ? unit(medicine.unit) : tr('forms.unitFallback'),
        })}
        value={amount}
        onChange={setAmount}
        keyboard="decimal-pad"
        placeholder={tr('forms.amountPlaceholder')}
      />
      {plan?.kind === 'scheduled' && (
        <Choice
          label={tr('forms.doseOutcome')}
          value={outcome}
          onChange={(value) => setOutcome(value as Dose['outcome'])}
          options={(['taken', 'skipped', 'missed'] as const).map((value) => ({
            value,
            label: tr(`common.outcome_${value}`),
          }))}
        />
      )}
      <Field
        label={tr('forms.doseAt')}
        value={at}
        onChange={setAt}
        placeholder={tr('common.dateTimeFormat')}
      />
      {outcome === 'taken' && (
        <>
          <Choice
            label={tr('forms.inventoryBatch')}
            value={batchId}
            onChange={(value) => {
              setBatch(value);
              setDeduct(!!value);
            }}
            options={[
              { value: '', label: tr('forms.noBatch') },
              ...batchesFor(selected).map((item) => ({
                value: item.id,
                label: [
                  item.location || tr('forms.unspecifiedLocation'),
                  medicine
                    ? quantity(item.quantity, medicine.unit)
                    : item.quantity,
                  item.expiresOn
                    ? tr('forms.expiresOn', { date: item.expiresOn })
                    : tr('forms.expiryUnknown'),
                ].join(' · '),
              })),
            ]}
          />
          {batch?.expiresOn &&
            tryDateTime(at) &&
            batch.expiresOn < localDate(tryDateTime(at)!) && (
              <Notice>{tr('forms.expiredBatchNotice')}</Notice>
            )}
          {batchId && (
            <Toggle
              label={tr('forms.deductStock')}
              value={deduct}
              onChange={setDeduct}
            />
          )}
        </>
      )}
      <Choice
        label={tr('forms.relatedEpisode')}
        value={episodeId}
        onChange={setEpisode}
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
        value={notes}
        onChange={setNotes}
        multiline
      />
      <Copy muted size={13}>
        {outcome === 'taken'
          ? tr('forms.takenLimit')
          : tr('forms.notTakenLimit')}
      </Copy>
    </FormDialog>
  );
}

export function CorrectDoseForm({
  dose,
  onClose,
}: {
  dose: Dose;
  onClose(): void;
}) {
  const { tr, quantity } = useI18n();
  const { run } = useRecords();
  const [reason, setReason] = useState('');
  const [returnStock, setReturn] = useState(false);
  return (
    <FormDialog
      title={tr('forms.correctDoseTitle')}
      onClose={onClose}
      submitLabel={tr('forms.voidRecord')}
      destructive
      onSubmit={(edit) =>
        run([{ type: 'dose.void', id: dose.id, reason, returnStock }], edit)
      }
    >
      <Copy>
        {dose.medicine.name} · {quantity(dose.amount, dose.unit)} ·{' '}
        {tr(`records.outcome_${dose.outcome}`)}
      </Copy>
      <Notice>{tr('forms.correctionNotice')}</Notice>
      <Field
        label={tr('forms.correctionReason')}
        value={reason}
        onChange={setReason}
        multiline
      />
      {dose.deductStock && (
        <Toggle
          label={tr('forms.returnStock')}
          hint={tr('forms.returnStockHint')}
          value={returnStock}
          onChange={setReturn}
        />
      )}
    </FormDialog>
  );
}
