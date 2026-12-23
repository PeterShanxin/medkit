import { useState } from 'react';
import { Linking, View } from 'react-native';
import { ArrowUpRight, ClipboardList, ShieldCheck } from 'lucide-react-native';
import { router } from 'expo-router';
import { assessRecords } from '../../application/advisor';
import {
  consultationSummary,
  medicationContext,
} from '../../application/queries';
import { localDate } from '../../domain/model';
import { saveExport } from '../../storage/export-file';
import {
  Button,
  Copy,
  Field,
  Notice,
  Panel,
  SectionTitle,
  Toggle,
} from '../components';
import { PageHeading } from '../Shell';
import { message, type Message } from '../../i18n';
import { useI18n } from '../language';
import { useRecords } from '../store';
import { useTheme } from '../theme';

export function AdvisorScreen() {
  const { state } = useRecords();
  const t = useTheme();
  const i18n = useI18n();
  const { tr, say } = i18n;
  const [question, setQuestion] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  if (!state) return null;
  const assessment = assessRecords(state, i18n, undefined, urgent);
  const context = medicationContext(state, i18n);
  return (
    <>
      <PageHeading
        title={tr('advisor.title')}
        description={tr('advisor.description')}
      />
      <Panel style={{ backgroundColor: t.soft, marginBottom: 26 }}>
        <View
          style={{
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
            marginBottom: 18,
          }}
        >
          <ShieldCheck size={21} color={t.accent} />
          <Copy weight="medium">{tr('advisor.before')}</Copy>
        </View>
        <Field
          label={tr('advisor.question')}
          value={question}
          onChange={(value) => {
            setQuestion(value);
            setReviewed(false);
          }}
          placeholder={tr('advisor.questionExample')}
          hint={tr('advisor.questionHint')}
          multiline
        />
        <View style={{ marginTop: 16 }}>
          <Toggle
            label={tr('advisor.urgent')}
            hint={tr('advisor.urgentHint')}
            value={urgent}
            onChange={setUrgent}
          />
        </View>
        {urgent && (
          <View style={{ marginTop: 16 }}>
            <Notice danger>{tr('advisor.urgentNotice')}</Notice>
          </View>
        )}
        <View style={{ marginTop: 18 }}>
          <Button
            label={tr('advisor.review')}
            icon={ClipboardList}
            onPress={() => setReviewed(true)}
          />
        </View>
      </Panel>
      {reviewed && (
        <View style={{ marginBottom: 25, gap: 12 }}>
          <Copy size={25} weight="display">
            {assessment.headline}
          </Copy>
          <Notice>{tr('advisor.notDetermined')}</Notice>
          <Copy muted size={13}>
            {tr('advisor.counts', {
              plans: context.activePlans.length,
              doses: context.recentDoses.filter(
                (dose) => !dose.voidedAt && dose.outcome === 'taken',
              ).length,
              episodes: context.activeEpisodes.length,
            })}
          </Copy>
        </View>
      )}
      <SectionTitle title={tr('advisor.toReview')}>
        <Copy size={12} muted>
          {tr('advisor.findingCount', { number: assessment.findings.length })}
        </Copy>
      </SectionTitle>
      {assessment.findings.length ? (
        <View>
          {assessment.findings.map((finding, index) => (
            <View
              key={`${finding.code}-${index}`}
              style={{
                paddingVertical: 21,
                borderTopWidth: 1,
                borderColor: t.line,
                flexDirection: 'row',
                gap: 16,
              }}
            >
              <View
                style={{
                  width: 27,
                  height: 27,
                  borderRadius: 9,
                  backgroundColor:
                    finding.level === 'attention' ? t.warningBg : t.soft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Copy
                  size={14}
                  weight="bold"
                  style={{
                    color: finding.level === 'attention' ? t.warning : t.accent,
                  }}
                >
                  {finding.level === 'attention' ? '!' : '?'}
                </Copy>
              </View>
              <View style={{ flex: 1 }}>
                <Copy weight="medium">{finding.title}</Copy>
                <Copy muted size={13} style={{ marginTop: 6, maxWidth: 720 }}>
                  {finding.detail}
                </Copy>
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Notice>{tr('advisor.noFindings')}</Notice>
      )}
      <View style={{ marginTop: 28, gap: 12 }}>
        <SectionTitle title={tr('advisor.prepare')} />
        <Copy muted size={14} style={{ maxWidth: 640 }}>
          {tr('advisor.prepareDetail')}
        </Copy>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Button
            label={tr('advisor.exportSummary')}
            kind="secondary"
            onPress={() =>
              void saveExport(
                `medkit-consultation-${localDate()}.txt`,
                (question.trim()
                  ? `${tr('summary.question')}\n${question.trim()}\n\n`
                  : '') + consultationSummary(state, i18n),
                'text/plain',
                tr('common.exportTitle'),
              ).catch(() => setError(message('advisor.exportFailed')))
            }
          />
          <Button
            label={tr('advisor.updateContext')}
            kind="quiet"
            onPress={() => router.push('/settings')}
          />
        </View>
        {error && <Notice danger>{say(error)}</Notice>}
      </View>
      <View style={{ marginTop: 32, gap: 10 }}>
        <Copy size={12} muted>
          {assessment.limitations.join(tr('common.sentenceSeparator'))}
        </Copy>
        <Button
          label={tr('advisor.healthHub')}
          kind="quiet"
          small
          icon={ArrowUpRight}
          onPress={() =>
            void Linking.openURL(
              'https://www.healthhub.sg/medication-devices-and-treatment/medications',
            ).catch(() => setError(message('advisor.healthHubFailed')))
          }
        />
      </View>
    </>
  );
}
