import { Pressable } from '../interaction';
import { useState } from 'react';
import { Link, router } from 'expo-router';
import { View } from 'react-native';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CirclePlus,
  Pill,
  Plus,
  Sprout,
} from 'lucide-react-native';
import {
  activeMedications,
  expiringSoon,
  healthTimeline,
  inventoryAlerts,
  plannedChanges,
  recentDoses,
} from '../../application/queries';
import { planBrief } from '../../application/plans';
import { type Episode, type Regimen } from '../../domain/model';
import { Button, Copy, Empty, Panel, SectionTitle } from '../components';
import { DoseForm } from '../forms/DoseForm';
import {
  EpisodeForm,
  ObservationForm,
  ResolveForm,
} from '../forms/EpisodeForm';
import { MedicineForm } from '../forms/MedicineForm';
import { InstallTip } from '../InstallTip';
import { RecordedToday } from '../RecordedToday';
import { useI18n } from '../language';
import { PageHeading } from '../Shell';
import { useRecords } from '../store';
import { useTheme } from '../theme';
import { Timeline } from '../Timeline';

const urgency = ['expired', 'expires-soon', 'low-stock', 'unknown-expiry'];

export function TodayScreen() {
  const { state, setMode, mode } = useRecords();
  const t = useTheme();
  const i18n = useI18n();
  const { language, tr, list, quantity, date } = i18n;
  const [dialog, setDialog] = useState<'dose' | 'episode' | 'medicine' | null>(
    null,
  );
  const [observe, setObserve] = useState<Episode | null>(null);
  const [resolve, setResolve] = useState<Episode | null>(null);
  const [dosePlan, setDosePlan] = useState<Regimen | null>(null);
  if (!state) return null;
  const episodes = state.episodes.filter((episode) => !episode.resolvedAt);
  let latest: (typeof state.observations)[number] | undefined;
  for (const item of state.observations) {
    if (
      item.episodeId === episodes[0]?.id &&
      (!latest || Date.parse(item.at) >= Date.parse(latest.at))
    )
      latest = item;
  }
  const plans = activeMedications(state);
  const changes = plannedChanges(state);
  const alerts = [
    ...inventoryAlerts(state, i18n),
    ...expiringSoon(state).map((batch) => ({
      batchId: batch.id,
      medicineId: batch.medicineId,
      medicineName: state.medicines.find(
        (medicine) => medicine.id === batch.medicineId,
      )!.name,
      kind: 'expires-soon' as const,
      detail: `${tr('common.expiresSoon')} · ${tr('cabinet.expiresOn', { date: date(batch.expiresOn) })}`,
    })),
  ].sort((a, b) => urgency.indexOf(a.kind) - urgency.indexOf(b.kind));
  const shownAlerts = alerts.length > 4 ? alerts.slice(0, 3) : alerts;
  const entries = healthTimeline(state, i18n).slice(0, 4);
  const cabinet = state.medicines.filter((medicine) => !medicine.archived);
  const isNew = !cabinet.length && !state.episodes.length;
  return (
    <>
      <PageHeading title={tr('shell.today')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Button
            label={tr('common.recordDose')}
            icon={Plus}
            onPress={() => setDialog(cabinet.length ? 'dose' : 'medicine')}
          />
          {(!!cabinet.length || !!state.doses.length) && (
            <Button
              label={tr('common.medicationCard')}
              kind="secondary"
              onPress={() => router.push('/card')}
            />
          )}
        </View>
      </PageHeading>
      <InstallTip />
      <View
        style={{
          flexDirection: t.width > 1200 ? 'row' : 'column',
          gap: 24,
          marginBottom: 34,
        }}
      >
        <Panel
          style={{
            flex: t.width > 1200 ? 1.7 : undefined,
            backgroundColor: t.soft,
            padding: t.compact ? 25 : 34,
            minHeight: 245,
          }}
        >
          {episodes.length ? (
            <>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 22,
                }}
              >
                <Copy
                  size={language === 'en' ? 10 : 12}
                  weight="bold"
                  style={{ letterSpacing: language === 'en' ? 1.7 : 0 }}
                >
                  {tr('today.lookingAfterYou')}
                </Copy>
                <Sprout size={24} color={t.accent} strokeWidth={1.4} />
              </View>
              <Copy
                size={t.compact ? 29 : 35}
                weight="display"
                style={{ maxWidth: 420, lineHeight: t.compact ? 38 : 45 }}
              >
                {episodes[0]!.title}
              </Copy>
              <Copy muted size={13} style={{ marginTop: 12, marginBottom: 23 }}>
                {latest
                  ? `${latest.symptom} · ${tr(`records.severity_${latest.severity}`)}`
                  : tr('today.noSymptoms')}
              </Copy>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button
                  label={tr('common.updateSymptoms')}
                  kind="primary"
                  small
                  onPress={() => setObserve(episodes[0]!)}
                />
                <Button
                  label={tr('common.markRecovered')}
                  icon={Check}
                  kind="quiet"
                  small
                  onPress={() => setResolve(episodes[0]!)}
                />
              </View>
              {episodes.length > 1 && (
                <Button
                  label={tr('today.viewActiveEpisodes', {
                    count: episodes.length,
                  })}
                  kind="quiet"
                  onPress={() => router.push('/history')}
                />
              )}
            </>
          ) : (
            <>
              <Sprout size={30} color={t.accent} strokeWidth={1.3} />
              <Copy
                size={t.compact ? 30 : 38}
                weight="display"
                style={{ lineHeight: t.compact ? 39 : 48, marginTop: 20 }}
              >
                {isNew ? tr('today.welcomeHeadline') : tr('today.calmHeadline')}
              </Copy>
              <Copy muted size={14} style={{ marginTop: 14, marginBottom: 20 }}>
                {isNew
                  ? tr('today.welcomeDetail')
                  : tr('today.noActiveEpisodes')}
              </Copy>
              <Button
                label={
                  isNew
                    ? tr('today.addFirstMedicine')
                    : tr('today.startEpisode')
                }
                icon={Plus}
                kind="primary"
                onPress={() => setDialog(isNew ? 'medicine' : 'episode')}
              />
            </>
          )}
        </Panel>
        <Panel
          style={{
            flex: t.width > 1200 ? 1 : undefined,
            minWidth: t.compact ? undefined : 250,
          }}
        >
          <SectionTitle title={tr('today.yourCabinet')}>
            <Link href="/cabinet" asChild>
              <Pressable
                accessibilityLabel={tr('today.openCabinet')}
                style={{ padding: 10 }}
              >
                <ArrowUpRight size={19} color={t.muted} />
              </Pressable>
            </Link>
          </SectionTitle>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'baseline',
              gap: 9,
              marginBottom: 20,
            }}
          >
            <Copy size={48} weight="display" style={{ lineHeight: 55 }}>
              {cabinet.length}
            </Copy>
            <Copy muted size={14}>
              {cabinet.length === 1
                ? tr('today.medicine')
                : tr('today.medicines')}
            </Copy>
          </View>
          {alerts.length ? (
            shownAlerts.map((alert) => (
              <Pressable
                key={`${alert.batchId}-${alert.kind}`}
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/medicine/[id]',
                    params: { id: alert.medicineId },
                  })
                }
                style={{
                  borderTopWidth: 1,
                  borderColor: t.line,
                  paddingVertical: 11,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Copy size={13} weight="medium">
                    {alert.medicineName}
                  </Copy>
                  <Copy
                    size={12}
                    style={{
                      color: alert.kind === 'expired' ? t.danger : t.warning,
                    }}
                  >
                    {alert.detail}
                  </Copy>
                </View>
                <ArrowRight size={15} color={t.muted} />
              </Pressable>
            ))
          ) : (
            <Copy muted size={13}>
              {cabinet.length ? tr('today.noAlerts') : tr('today.emptyCabinet')}
            </Copy>
          )}
          {alerts.length > shownAlerts.length && (
            <Button
              label={tr('today.moreAlerts', { count: alerts.length })}
              kind="quiet"
              small
              onPress={() => router.push('/cabinet')}
            />
          )}
          {isNew && mode === 'personal' && (
            <View style={{ marginTop: 17 }}>
              <Button
                label={tr('common.exploreSample')}
                icon={ArrowRight}
                kind="quiet"
                onPress={() => setMode('demo')}
              />
            </View>
          )}
        </Panel>
      </View>
      <View
        style={{ flexDirection: t.width > 1200 ? 'row' : 'column', gap: 34 }}
      >
        <View style={t.width > 1200 && { flex: 1.15 }}>
          <SectionTitle title={tr('plans.title')}>
            <Button
              label={tr('today.viewAll')}
              kind="quiet"
              small
              onPress={() => router.push('/plans')}
            />
          </SectionTitle>
          {plans.length ? (
            plans.map((plan) => (
              <View
                key={plan.id}
                style={{
                  paddingVertical: 20,
                  borderTopWidth: 1,
                  borderColor: t.line,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 14,
                }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 14,
                    backgroundColor: t.soft,
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Pill size={23} color={t.accent} strokeWidth={1.3} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Copy weight="medium">{plan.medicine.name}</Copy>
                  <Copy size={12} muted>
                    {quantity(plan.amount, plan.unit)} ·{' '}
                    {plan.kind === 'as-needed'
                      ? tr('common.asNeeded')
                      : list(plan.times)}
                  </Copy>
                  {changes
                    .filter((item) => item.plan.id === plan.id)
                    .map(({ change }) => (
                      <Copy key={change.id} size={12} muted>
                        {tr('today.plannedChange', {
                          date: date(change.startOn),
                          plan: planBrief(change, i18n),
                        })}
                      </Copy>
                    ))}
                  <RecordedToday plan={plan} />
                </View>
                <Button
                  label={tr('today.record')}
                  small
                  kind="secondary"
                  onPress={() => setDosePlan(plan)}
                />
              </View>
            ))
          ) : (
            <Empty
              title={tr('today.noPlans')}
              detail={tr('today.noPlansDetail')}
              action={
                <Button
                  label={tr('today.addPlan')}
                  icon={Plus}
                  kind="quiet"
                  onPress={() => router.push('/plans')}
                />
              }
            />
          )}
          {!!recentDoses(state).length && (
            <Copy size={12} muted style={{ marginTop: 14 }}>
              {tr('today.confirmedDosesOnly')}
            </Copy>
          )}
        </View>
        <View style={t.width > 1200 && { flex: 1 }}>
          <SectionTitle title={tr('today.recent')}>
            <Button
              label={tr('shell.history')}
              kind="quiet"
              small
              onPress={() => router.push('/history')}
            />
          </SectionTitle>
          {entries.length ? (
            <Timeline entries={entries} doses={state.doses} />
          ) : (
            <Empty
              title={tr('today.noHistory')}
              detail={tr('today.noHistoryDetail')}
              action={
                <Button
                  label={tr('today.startEpisode')}
                  kind="quiet"
                  icon={CirclePlus}
                  onPress={() => setDialog('episode')}
                />
              }
            />
          )}
        </View>
      </View>
      {dialog === 'dose' && <DoseForm onClose={() => setDialog(null)} />}
      {dialog === 'medicine' && (
        <MedicineForm onClose={() => setDialog(null)} />
      )}
      {dialog === 'episode' && <EpisodeForm onClose={() => setDialog(null)} />}
      {observe && (
        <ObservationForm episode={observe} onClose={() => setObserve(null)} />
      )}
      {resolve && (
        <ResolveForm episode={resolve} onClose={() => setResolve(null)} />
      )}
      {dosePlan && (
        <DoseForm plan={dosePlan} onClose={() => setDosePlan(null)} />
      )}
    </>
  );
}
