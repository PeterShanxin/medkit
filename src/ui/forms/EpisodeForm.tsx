import { useState } from 'react';
import { type Episode } from '../../domain/model';
import { userError } from '../../i18n';
import { Choice, Copy, Field, FormDialog } from '../components';
import { formatDateTimeInput, parseDateTimeInput } from '../format';
import { DateField } from '../fields/DateField';
import { useI18n } from '../language';
import { useRecords, uuid } from '../store';

export function EpisodeForm({ onClose }: { onClose(): void }) {
  const { tr } = useI18n();
  const { run } = useRecords();
  const [title, setTitle] = useState('');
  const [symptom, setSymptom] = useState('');
  const [severity, setSeverity] = useState('mild');
  const [onset, setOnset] = useState(formatDateTimeInput());
  const [notes, setNotes] = useState('');
  return (
    <FormDialog
      title={tr('forms.episodeTitle')}
      submitLabel={tr('forms.startEpisode')}
      onClose={onClose}
      onSubmit={async (edit) => {
        const id = uuid();
        const at = parseDateTimeInput(onset);
        await run(
          [
            { type: 'episode.add', id, data: { title, onsetAt: at, notes } },
            {
              type: 'observation.add',
              id: uuid(),
              data: {
                episodeId: id,
                symptom,
                severity: severity as 'mild' | 'moderate' | 'severe',
                at,
                notes: '',
              },
            },
          ],
          edit,
        );
      }}
    >
      <Field
        label={tr('forms.episodeName')}
        value={title}
        onChange={setTitle}
        placeholder={tr('forms.episodeNamePlaceholder')}
      />
      <Field
        label={tr('forms.symptom')}
        value={symptom}
        onChange={setSymptom}
        placeholder={tr('forms.symptomPlaceholder')}
      />
      <Severity value={severity} onChange={setSeverity} />
      <DateField
        label={tr('forms.startedAt')}
        kind="datetime-local"
        value={onset}
        onChange={setOnset}
      />
      <Field
        label={tr('forms.notesOptional')}
        value={notes}
        onChange={setNotes}
        multiline
      />
      <Copy muted size={13}>
        {tr('forms.symptomLimit')}
      </Copy>
    </FormDialog>
  );
}

function Severity({
  value,
  onChange,
}: {
  value: string;
  onChange(value: string): void;
}) {
  const { tr } = useI18n();
  return (
    <Choice
      label={tr('forms.severity')}
      value={value}
      onChange={onChange}
      options={(['mild', 'moderate', 'severe'] as const).map((item) => ({
        value: item,
        label: tr(`common.severity_${item}`),
      }))}
    />
  );
}

export function ObservationForm({
  episode,
  onClose,
}: {
  episode: Episode;
  onClose(): void;
}) {
  const { tr } = useI18n();
  const { run } = useRecords();
  const [symptom, setSymptom] = useState('');
  const [severity, setSeverity] = useState('mild');
  const [at, setAt] = useState(formatDateTimeInput());
  const [notes, setNotes] = useState('');
  return (
    <FormDialog
      title={tr('common.updateSymptoms')}
      submitLabel={tr('forms.recordObservation')}
      onClose={onClose}
      onSubmit={(edit) =>
        run(
          [
            {
              type: 'observation.add',
              id: uuid(),
              data: {
                episodeId: episode.id,
                symptom,
                severity: severity as 'mild' | 'moderate' | 'severe',
                at: parseDateTimeInput(at),
                notes,
              },
            },
          ],
          edit,
        )
      }
    >
      <Copy weight="medium">{episode.title}</Copy>
      <Field
        label={tr('forms.symptom')}
        value={symptom}
        onChange={setSymptom}
      />
      <Severity value={severity} onChange={setSeverity} />
      <DateField
        label={tr('forms.observedAt')}
        kind="datetime-local"
        value={at}
        onChange={setAt}
      />
      <Field
        label={tr('forms.progressNotes')}
        value={notes}
        onChange={setNotes}
        multiline
      />
    </FormDialog>
  );
}

export function ConsultationForm({
  episode,
  onClose,
}: {
  episode: Episode;
  onClose(): void;
}) {
  const { tr } = useI18n();
  const { run } = useRecords();
  const [at, setAt] = useState(formatDateTimeInput());
  const [notes, setNotes] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [source, setSource] = useState('user-reported');
  return (
    <FormDialog
      title={tr('forms.consultationTitle')}
      onClose={onClose}
      onSubmit={async (edit) => {
        if (!notes.trim()) throw userError('error.consultationNotes');
        await run(
          [
            {
              type: 'consultation.add',
              id: uuid(),
              data: {
                episodeId: episode.id,
                at: parseDateTimeInput(at),
                notes,
                diagnosis,
                diagnosisSource: source as
                  'user-reported' | 'clinician-confirmed',
              },
            },
          ],
          edit,
        );
      }}
    >
      <Copy>{episode.title}</Copy>
      <DateField
        label={tr('forms.consultationAt')}
        kind="datetime-local"
        value={at}
        onChange={setAt}
      />
      <Field
        label={tr('forms.consultationNotes')}
        value={notes}
        onChange={setNotes}
        multiline
      />
      <Field
        label={tr('forms.diagnosis')}
        value={diagnosis}
        onChange={setDiagnosis}
      />
      {diagnosis && (
        <Choice
          label={tr('forms.diagnosisSource')}
          value={source}
          onChange={setSource}
          options={[
            { value: 'user-reported', label: tr('forms.userReported') },
            {
              value: 'clinician-confirmed',
              label: tr('forms.clinicianConfirmed'),
            },
          ]}
        />
      )}
    </FormDialog>
  );
}

export function ResolveForm({
  episode,
  onClose,
}: {
  episode: Episode;
  onClose(): void;
}) {
  const { tr } = useI18n();
  const { run } = useRecords();
  const [at, setAt] = useState(formatDateTimeInput());
  return (
    <FormDialog
      title={tr('common.markRecovered')}
      onClose={onClose}
      submitLabel={tr('common.markRecovered')}
      onSubmit={(edit) =>
        run(
          [
            {
              type: 'episode.resolve',
              id: episode.id,
              at: parseDateTimeInput(at),
            },
          ],
          edit,
        )
      }
    >
      <Copy>{episode.title}</Copy>
      <DateField
        label={tr('forms.recoveryAt')}
        kind="datetime-local"
        value={at}
        onChange={setAt}
      />
      <Copy muted>{tr('forms.recoveryLimit')}</Copy>
    </FormDialog>
  );
}
