import { useState } from 'react';
import { type ProfileInput } from '../../domain/model';
import { Choice, Copy, Field, FormDialog } from '../components';
import { editList } from '../format';
import { useI18n } from '../language';
import { useRecords } from '../store';

export function ProfileForm({ onClose }: { onClose(): void }) {
  const { tr, list } = useI18n();
  const { state, run } = useRecords();
  const profile = state!.profile;
  const [allergyStatus, setStatus] = useState<ProfileInput['allergyStatus']>(
    profile.allergyStatus,
  );
  const [savedAllergies] = useState(() => list(profile.allergies));
  const [allergies, setAllergies] = useState(savedAllergies);
  const [riskNotes, setNotes] = useState(profile.riskNotes);
  return (
    <FormDialog
      title={tr('forms.profileTitle')}
      onClose={onClose}
      submitLabel={tr('forms.saveProfile')}
      onSubmit={(edit) =>
        run(
          [
            {
              type: 'profile.save',
              id: profile.id,
              data: {
                allergyStatus,
                allergies:
                  allergyStatus === 'recorded'
                    ? editList(allergies, savedAllergies, profile.allergies)
                    : [],
                riskStatus: riskNotes.trim() ? 'recorded' : 'unknown',
                riskNotes,
              },
            },
          ],
          edit,
        )
      }
    >
      <Choice
        label={tr('common.allergies')}
        value={allergyStatus}
        onChange={(value) => setStatus(value as ProfileInput['allergyStatus'])}
        options={[
          { value: 'unknown', label: tr('forms.allergiesUnknown') },
          { value: 'none-known', label: tr('forms.allergiesNoneKnown') },
          { value: 'recorded', label: tr('forms.allergiesRecorded') },
        ]}
      />
      {allergyStatus === 'recorded' && (
        <Field
          label={tr('forms.knownAllergies')}
          value={allergies}
          onChange={setAllergies}
        />
      )}
      <Field
        label={tr('forms.otherContext')}
        value={riskNotes}
        onChange={setNotes}
        multiline
        hint={tr('forms.otherContextHint')}
      />
      <Copy muted size={13}>
        {tr('forms.profileLimit')}
      </Copy>
    </FormDialog>
  );
}
