import { useState } from 'react';
import { message, UserError, userError } from '../../i18n';
import { isFinished, listPlans, planBrief } from '../../application/plans';
import { localDate } from '../../domain/model';
import { Choice, Copy, FormDialog, Notice } from '../components';
import { useI18n } from '../language';
import { useSaved } from '../saved';
import { useRecords, uuid } from '../store';
import { planData, PlanFields, type PlanDraft } from './PlanFields';

export function PlanForm({
  medicineId,
  onClose,
}: {
  medicineId?: string;
  onClose(): void;
}) {
  const i18n = useI18n();
  const { tr, unit } = i18n;
  const { state, run } = useRecords();
  const { showMessage } = useSaved();
  const medicines = state!.medicines.filter((item) => !item.archived);
  const [selected, setSelected] = useState(
    medicineId ?? medicines[0]?.id ?? '',
  );
  const [draft, setDraft] = useState<PlanDraft>({
    amount: '',
    kind: '',
    times: ['08:00'],
    instructions: '',
    startOn: localDate(),
    endOn: '',
    source: 'user',
    episodeId: '',
  });
  const medicine = medicines.find((item) => item.id === selected);
  const existing = listPlans(state!).find(
    ({ current }) =>
      current.medicineId === selected &&
      !isFinished(current) &&
      !(current.endOn && current.endOn < localDate()),
  );
  return (
    <FormDialog
      title={tr('forms.planTitle')}
      submitLabel={tr('forms.savePlan')}
      onClose={onClose}
      onSubmit={async (edit) => {
        if (!medicine) throw userError('error.addMedicineFirst');
        if (!draft.amount.trim())
          throw new UserError(message('forms.enterAmount'));
        if (!draft.kind) throw new UserError(message('forms.choosePlanType'));
        await run(
          [
            {
              type: 'regimen.add',
              id: uuid(),
              data: {
                ...planData(draft),
                medicineId: medicine.id,
                unit: medicine.unit,
              },
            },
          ],
          edit,
        );
        showMessage(message('shell.savedItem', { name: medicine.name }));
      }}
    >
      <Choice
        label={tr('forms.medicine')}
        value={selected}
        onChange={(value) => {
          setSelected(value);
          setDraft((current) => ({ ...current, amount: '' }));
        }}
        options={medicines.map((item) => ({
          value: item.id,
          label: item.name,
        }))}
      />
      {existing && (
        <Notice>
          {tr('forms.planExists', { plan: planBrief(existing.current, i18n) })}
        </Notice>
      )}
      <PlanFields
        draft={draft}
        change={(next) => setDraft((current) => ({ ...current, ...next }))}
        unitName={medicine ? unit(medicine.unit) : tr('forms.unitFallback')}
        startLabel={tr('forms.startDate')}
      />
      <Copy muted size={13}>
        {tr('forms.planLimit')}
      </Copy>
    </FormDialog>
  );
}
