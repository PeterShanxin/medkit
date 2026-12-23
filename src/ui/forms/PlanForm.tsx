import { useState } from 'react';
import { userError } from '../../i18n';
import { localDate } from '../../domain/model';
import { Choice, Copy, Field, FormDialog } from '../components';
import { parseNumberInput, plainInput, splitList } from '../format';
import { useI18n } from '../language';
import { useRecords, uuid } from '../store';

export function PlanForm({
  medicineId,
  onClose,
}: {
  medicineId?: string;
  onClose(): void;
}) {
  const { tr, unit } = useI18n();
  const { state, run } = useRecords();
  const medicines = state!.medicines.filter((item) => !item.archived);
  const [selected, setSelected] = useState(
    medicineId ?? medicines[0]?.id ?? '',
  );
  const [amount, setAmount] = useState('');
  const [instructions, setInstructions] = useState('');
  const [kind, setKind] = useState('as-needed');
  const [times, setTimes] = useState('08:00');
  const [startOn, setStart] = useState(localDate());
  const [endOn, setEnd] = useState('');
  const [source, setSource] = useState('user');
  const [episodeId, setEpisode] = useState('');
  const medicine = medicines.find((item) => item.id === selected);
  return (
    <FormDialog
      title={tr('forms.planTitle')}
      submitLabel={tr('forms.savePlan')}
      onClose={onClose}
      onSubmit={async (edit) => {
        if (!medicine) throw userError('error.addMedicineFirst');
        await run(
          [
            {
              type: 'regimen.add',
              id: uuid(),
              data: {
                medicineId: medicine.id,
                amount: parseNumberInput(amount),
                unit: medicine.unit,
                instructions,
                kind: kind as 'scheduled' | 'as-needed',
                times: kind === 'scheduled' ? splitList(plainInput(times)) : [],
                startOn: plainInput(startOn),
                endOn: plainInput(endOn) || null,
                source: source as 'user' | 'clinician',
                episodeId: episodeId || null,
              },
            },
          ],
          edit,
        );
      }}
    >
      <Choice
        label={tr('forms.medicine')}
        value={selected}
        onChange={(value) => {
          setSelected(value);
          setAmount('');
        }}
        options={medicines.map((item) => ({
          value: item.id,
          label: item.name,
        }))}
      />
      <Field
        label={tr('forms.plannedAmountIn', {
          unit: medicine ? unit(medicine.unit) : tr('forms.unitFallback'),
        })}
        value={amount}
        onChange={setAmount}
        keyboard="decimal-pad"
      />
      <Field
        label={tr('forms.instructions')}
        value={instructions}
        onChange={setInstructions}
        placeholder={tr('forms.instructionsPlaceholder')}
        multiline
      />
      <Choice
        label={tr('forms.planType')}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'as-needed', label: tr('common.asNeeded') },
          { value: 'scheduled', label: tr('common.scheduled') },
        ]}
      />
      {kind === 'scheduled' && (
        <Field
          label={tr('forms.times')}
          value={times}
          onChange={setTimes}
          placeholder={tr('forms.timesPlaceholder')}
          hint={tr('forms.timesHint')}
        />
      )}
      <Field
        label={tr('forms.startDate')}
        value={startOn}
        onChange={setStart}
        placeholder={tr('common.dateFormat')}
      />
      <Field
        label={tr('forms.endDateOptional')}
        value={endOn}
        onChange={setEnd}
        placeholder={tr('common.dateFormat')}
      />
      <Choice
        label={tr('forms.instructionSource')}
        value={source}
        onChange={setSource}
        options={[
          { value: 'user', label: tr('forms.userEntered') },
          { value: 'clinician', label: tr('forms.clinicianProvided') },
        ]}
      />
      <Choice
        label={tr('forms.relatedEpisode')}
        value={episodeId}
        onChange={setEpisode}
        options={[
          { value: '', label: tr('forms.noEpisode') },
          ...state!.episodes
            .filter((episode) => !episode.resolvedAt)
            .map((episode) => ({ value: episode.id, label: episode.title })),
        ]}
      />
      <Copy muted size={13}>
        {tr('forms.planLimit')}
      </Copy>
    </FormDialog>
  );
}
