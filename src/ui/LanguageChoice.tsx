import { languages, type Language } from '../i18n';
import { Choice } from './components';
import { useI18n, useLanguageSettings } from './language';

function LanguageOptions({
  label,
  automatic,
  value,
  onChange,
}: {
  label: string;
  /** The option that follows another setting. */
  automatic: string;
  value: Language | null;
  onChange(language: Language | null): void;
}) {
  const { tr } = useI18n();
  return (
    <Choice
      label={label}
      value={value ?? ''}
      options={[
        { value: '', label: automatic },
        ...languages.map((language) => ({
          value: language,
          label: tr(`common.language_${language}`),
        })),
      ]}
      onChange={(next) =>
        onChange(languages.find((language) => language === next) ?? null)
      }
    />
  );
}

export function AppLanguageChoice() {
  const { tr } = useI18n();
  const { chosen, choose } = useLanguageSettings();
  return (
    <LanguageOptions
      label={tr('settings.language')}
      automatic={tr('settings.followDevice')}
      value={chosen}
      onChange={choose}
    />
  );
}

/** The card and the summary share one choice, because both go to the same reader. */
export function DocumentLanguageChoice({ label }: { label: string }) {
  const { tr } = useI18n();
  const { documentChosen, chooseForDocuments } = useLanguageSettings();
  return (
    <LanguageOptions
      label={label}
      automatic={tr('common.sameAsApp')}
      value={documentChosen}
      onChange={chooseForDocuments}
    />
  );
}
