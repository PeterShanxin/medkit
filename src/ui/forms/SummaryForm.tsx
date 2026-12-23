import { consultationSummary } from '../../application/queries';
import { localDate } from '../../domain/model';
import { UserError, userError } from '../../i18n';
import { saveExport } from '../../storage/export-file';
import { Copy, FormDialog } from '../components';
import { useDocumentI18n, useI18n } from '../language';
import { DocumentLanguageChoice } from '../LanguageChoice';
import { useRecords } from '../store';

export function SummaryForm({
  question = '',
  onClose,
  onExported,
}: {
  question?: string;
  onClose(): void;
  onExported?(): void;
}) {
  const { state } = useRecords();
  const { tr } = useI18n();
  const i18n = useDocumentI18n();
  return (
    <FormDialog
      title={tr('common.consultationSummary')}
      submitLabel={tr('forms.exportSummary')}
      onClose={onClose}
      onSubmit={async () => {
        const heading = i18n.tr('summary.question');
        try {
          await saveExport(
            `medkit-consultation-${localDate()}.txt`,
            (question.trim() ? `${heading}\n${question.trim()}\n\n` : '') +
              consultationSummary(state!, i18n),
            'text/plain',
            tr('common.exportTitle'),
          );
        } catch (cause) {
          throw cause instanceof UserError
            ? cause
            : userError('error.exportFailed');
        }
        onExported?.();
      }}
    >
      <DocumentLanguageChoice label={tr('forms.summaryLanguage')} />
      <Copy muted size={13}>
        {tr('forms.summaryOwnWords')}
      </Copy>
    </FormDialog>
  );
}
