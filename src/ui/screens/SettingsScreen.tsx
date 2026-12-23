import { useState } from 'react';
import { Link, router } from 'expo-router';
import { View } from 'react-native';
import { Download, Plus } from 'lucide-react-native';
import { localDate, type State } from '../../domain/model';
import { errorMessage, message, UserError, type Message } from '../../i18n';
import { saveExport } from '../../storage/export-file';
import {
  Button,
  Choice,
  Copy,
  Field,
  FormDialog,
  Notice,
  Panel,
  SectionTitle,
} from '../components';
import { ProfileForm } from '../forms/ProfileForm';
import { SummaryForm } from '../forms/SummaryForm';
import { AppLanguageChoice } from '../LanguageChoice';
import { useI18n } from '../language';
import { PageHeading } from '../Shell';
import { useRecords } from '../store';
import { InvitationsPanel } from './InvitationsPanel';

export function SettingsScreen() {
  const { state, run, mode, setMode, erase, exportRecords, connected } =
    useRecords();
  const i18n = useI18n();
  const { tr, say, list } = i18n;
  const [profile, setProfile] = useState(false);
  const [exportingSummary, setExportingSummary] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [notice, setNotice] = useState<Message | null>(null);
  const [error, setError] = useState<Message | null>(null);
  if (!state) return null;
  const exportAll = async () => {
    try {
      setError(null);
      await saveExport(
        `medkit-records-${localDate()}.json`,
        await exportRecords(),
        'application/json',
        tr('common.exportTitle'),
      );
      setNotice(message('settings.exported'));
    } catch (cause) {
      setError(errorMessage(cause, 'error.exportFailed'));
    }
  };
  return (
    <>
      <PageHeading
        title={tr('settings.title')}
        description={tr('settings.description')}
      />
      <View style={{ gap: 24, maxWidth: 800 }}>
        {error && <Notice danger>{say(error)}</Notice>}
        {notice && <Notice>{say(notice)}</Notice>}
        <InvitationsPanel key={connected ? state.profile.id : 'local'} />
        <Panel>
          <SectionTitle title={tr('settings.safetyContext')}>
            <Button
              label={tr('settings.editContext')}
              icon={Plus}
              kind="quiet"
              small
              onPress={() => setProfile(true)}
            />
          </SectionTitle>
          <Copy size={14}>
            {tr('common.labelValue', {
              label: { key: 'common.allergies' },
              value:
                state.profile.allergyStatus === 'unknown'
                  ? { key: 'common.notRecorded' }
                  : state.profile.allergyStatus === 'none-known'
                    ? { key: 'common.noneKnown' }
                    : list(state.profile.allergies),
            })}
          </Copy>
          <Copy muted size={13} style={{ marginTop: 10 }}>
            {state.profile.riskStatus === 'unknown'
              ? tr('settings.riskNotRecorded')
              : state.profile.riskNotes}
          </Copy>
        </Panel>
        <Panel>
          <SectionTitle title={tr('settings.languageAndAppearance')} />
          <View style={{ gap: 18 }}>
            <AppLanguageChoice />
            <Choice
              label={tr('settings.theme')}
              value={state.preferences.theme}
              onChange={(theme) =>
                void run([
                  {
                    type: 'preferences.save',
                    id: state.profile.id,
                    theme: theme as State['preferences']['theme'],
                  },
                ]).catch(() => setError(message('settings.preferenceFailed')))
              }
              options={[
                { value: 'system', label: tr('settings.followDevice') },
                { value: 'light', label: tr('settings.themeLight') },
                { value: 'dark', label: tr('settings.themeDark') },
              ]}
            />
          </View>
        </Panel>
        <Panel>
          <SectionTitle title={tr('settings.records')} />
          <Copy muted size={14}>
            {connected
              ? tr('settings.storageConnected')
              : tr('settings.storageLocal')}
          </Copy>
          <Copy muted size={13} style={{ marginTop: 12 }}>
            {tr('settings.storageLimits')}
          </Copy>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 10,
              marginTop: 20,
            }}
          >
            <Button
              label={tr('settings.exportAll')}
              icon={Download}
              kind="secondary"
              onPress={() => void exportAll()}
            />
            <Button
              label={tr('common.consultationSummary')}
              kind="quiet"
              onPress={() => setExportingSummary(true)}
            />
            <Button
              label={tr('common.medicationCard')}
              kind="quiet"
              onPress={() => router.push('/card')}
            />
          </View>
        </Panel>
        <Panel>
          <SectionTitle title={tr('settings.aiAccess')} />
          <Copy muted size={14}>
            {connected
              ? tr('settings.aiAccessConnected')
              : tr('settings.aiAccessLocal')}
          </Copy>
          <Link href="/connections" style={{ marginTop: 16 }}>
            <Copy>{tr('settings.manageConnections')}</Copy>
          </Link>
          <Link href="/integrations" style={{ marginTop: 16 }}>
            <Copy>{tr('settings.useWithAssistant')}</Copy>
          </Link>
          <Copy muted size={13} style={{ marginTop: 12 }}>
            {tr('settings.sharedCopies')}
          </Copy>
        </Panel>
        <Panel>
          <SectionTitle title={tr('settings.sampleCabinet')} />
          <Copy muted size={14}>
            {tr('settings.sampleDetail')}
          </Copy>
          <View style={{ marginTop: 16 }}>
            <Button
              label={
                mode === 'demo'
                  ? tr('settings.returnToRecords')
                  : tr('common.exploreSample')
              }
              kind="secondary"
              onPress={() => setMode(mode === 'demo' ? 'personal' : 'demo')}
            />
          </View>
        </Panel>
        {mode === 'personal' && (
          <View style={{ gap: 12, paddingVertical: 16 }}>
            <Copy size={18} weight="medium">
              {connected
                ? tr('settings.deleteConnected')
                : tr('settings.deleteLocal')}
            </Copy>
            <Copy muted size={13}>
              {connected
                ? tr('settings.deleteConnectedDetail')
                : tr('settings.deleteLocalDetail')}
            </Copy>
            <Button
              label={tr('settings.deleteAll')}
              kind="danger"
              onPress={() => {
                setConfirm('');
                setDeleting(true);
              }}
            />
          </View>
        )}
      </View>
      {exportingSummary && (
        <SummaryForm
          onClose={() => setExportingSummary(false)}
          onExported={() => setNotice(message('settings.exported'))}
        />
      )}
      {profile && <ProfileForm onClose={() => setProfile(false)} />}
      {deleting && (
        <FormDialog
          title={
            connected
              ? tr('settings.deleteConnectedQuestion')
              : tr('settings.deleteLocalQuestion')
          }
          destructive
          submitLabel={tr('settings.deletePermanently')}
          onClose={() => setDeleting(false)}
          onSubmit={async () => {
            if (confirm.trim() !== tr('settings.deleteWord'))
              throw new UserError(
                message('settings.typeDelete', {
                  word: { key: 'settings.deleteWord' },
                }),
              );
            await erase();
            setNotice(
              connected
                ? message('settings.deletedConnected')
                : message('settings.deletedLocal'),
            );
          }}
        >
          <Notice danger>{tr('settings.deleteWarning')}</Notice>
          <Field
            label={tr('settings.typeDeleteLabel', {
              word: { key: 'settings.deleteWord' },
            })}
            value={confirm}
            onChange={setConfirm}
          />
        </FormDialog>
      )}
    </>
  );
}
