import type { Regimen } from '../../domain/model';
import { Choice, Copy, Field } from '../components';
import { plainInput, parseNumberInput } from '../format';
import { DateField } from '../fields/DateField';
import { TimesField } from '../fields/TimesField';
import { useI18n } from '../language';
import { useRecords } from '../store';

/** What a person typed, before it is checked. */
export interface PlanDraft {
  amount: string;
  kind: '' | Regimen['kind'];
  times: string[];
  instructions: string;
  startOn: string;
  endOn: string;
  source: Regimen['source'];
  episodeId: string;
}

export const planData = (draft: PlanDraft) => ({
  amount: parseNumberInput(draft.amount),
  instructions: draft.instructions,
  kind: draft.kind as Regimen['kind'],
  times: draft.kind === 'scheduled' ? draft.times.map(plainInput) : [],
  startOn: plainInput(draft.startOn),
  endOn: plainInput(draft.endOn) || null,
  source: draft.source,
  episodeId: draft.episodeId || null,
});

export function PlanFields({
  draft,
  change,
  unitName,
  startLabel,
  startHint,
  startFirst = false,
}: {
  draft: PlanDraft;
  change(next: Partial<PlanDraft>): void;
  unitName: string;
  startLabel: string;
  startHint?: string;
  startFirst?: boolean;
}) {
  const { tr } = useI18n();
  const { state } = useRecords();
  const start = (
    <>
      <DateField
        label={startLabel}
        value={draft.startOn}
        onChange={(startOn) => change({ startOn })}
      />
      {startHint && (
        <Copy size={12} muted style={{ marginTop: -10 }}>
          {startHint}
        </Copy>
      )}
    </>
  );
  return (
    <>
      {startFirst && start}
      <Field
        label={tr('forms.plannedAmountIn', { unit: unitName })}
        value={draft.amount}
        onChange={(amount) => change({ amount })}
        keyboard="decimal-pad"
      />
      <Choice
        label={tr('forms.planType')}
        value={draft.kind}
        startOpen={!draft.kind}
        onChange={(kind) => change({ kind: kind as PlanDraft['kind'] })}
        options={[
          { value: 'as-needed', label: tr('common.asNeeded') },
          { value: 'scheduled', label: tr('common.scheduled') },
        ]}
      />
      {draft.kind === 'scheduled' && (
        <TimesField
          times={draft.times}
          onChange={(times) => change({ times })}
        />
      )}
      <Field
        label={tr('forms.instructions')}
        value={draft.instructions}
        onChange={(instructions) => change({ instructions })}
        placeholder={tr('forms.instructionsPlaceholder')}
        multiline
      />
      {!startFirst && start}
      <DateField
        label={tr('forms.endDateOptional')}
        value={draft.endOn}
        onChange={(endOn) => change({ endOn })}
      />
      <Choice
        label={tr('forms.instructionSource')}
        value={draft.source}
        onChange={(source) => change({ source: source as PlanDraft['source'] })}
        options={[
          { value: 'user', label: tr('forms.userEntered') },
          { value: 'clinician', label: tr('forms.clinicianProvided') },
        ]}
      />
      <Choice
        label={tr('forms.relatedEpisode')}
        value={draft.episodeId}
        onChange={(episodeId) => change({ episodeId })}
        options={[
          { value: '', label: tr('forms.noEpisode') },
          ...state!.episodes
            .filter(
              (episode) =>
                !episode.resolvedAt || episode.id === draft.episodeId,
            )
            .map((episode) => ({ value: episode.id, label: episode.title })),
        ]}
      />
    </>
  );
}
