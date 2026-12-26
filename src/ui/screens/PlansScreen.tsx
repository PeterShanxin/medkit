import { useState } from 'react';
import { View } from 'react-native';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react-native';
import { router } from 'expo-router';
import { message } from '../../i18n';
import {
  checkPlan,
  isFinished,
  listPlans,
  openVersion,
  planBrief,
  planEnd,
  statusCommand,
  type Plan,
} from '../../application/plans';
import { type Regimen, localDate } from '../../domain/model';
import { Button, Copy, Empty, FormDialog, Panel } from '../components';
import { CancelChangeForm, ChangePlanForm } from '../forms/ChangePlanForm';
import { DoseForm } from '../forms/DoseForm';
import { PlanForm } from '../forms/PlanForm';
import { useI18n } from '../language';
import { RecordedToday } from '../RecordedToday';
import { PageHeading } from '../Shell';
import { useSaved } from '../saved';
import { useRecords } from '../store';
import { useTheme } from '../theme';

export function PlansScreen() {
  const { state, run } = useRecords();
  const { tr, date } = useI18n();
  const { showMessage } = useSaved();
  const [adding, setAdding] = useState(false);
  const [dose, setDose] = useState<Regimen | null>(null);
  const [change, setChange] = useState<{
    plan: Plan;
    status: Regimen['status'];
  } | null>(null);
  const [changing, setChanging] = useState<Plan | null>(null);
  const [cancelling, setCancelling] = useState<Plan | null>(null);
  if (!state) return null;
  const hasMedicine = state.medicines.some((medicine) => !medicine.archived);
  return (
    <>
      <PageHeading
        title={tr('plans.title')}
        description={tr('plans.description')}
      >
        <Button
          label={tr('plans.add')}
          icon={Plus}
          onPress={() =>
            hasMedicine ? setAdding(true) : router.push('/cabinet')
          }
        />
      </PageHeading>
      {state.regimens.length ? (
        <View style={{ gap: 18 }}>
          {listPlans(state)
            .reverse()
            .map((plan) => (
              <PlanPanel
                key={plan.current.id}
                plan={plan}
                onRecord={() => setDose(plan.current)}
                onChange={() => setChanging(plan)}
                onCancelChange={() => setCancelling(plan)}
                onStatus={(status) => setChange({ plan, status })}
              />
            ))}
        </View>
      ) : (
        <Empty
          title={tr('plans.empty')}
          detail={
            hasMedicine ? tr('plans.emptyDetail') : tr('plans.needsMedicine')
          }
          action={
            <Button
              label={
                hasMedicine ? tr('plans.createFirst') : tr('plans.openCabinet')
              }
              icon={Plus}
              onPress={() =>
                hasMedicine ? setAdding(true) : router.push('/cabinet')
              }
            />
          }
        />
      )}
      {adding && <PlanForm onClose={() => setAdding(false)} />}
      {dose && <DoseForm plan={dose} onClose={() => setDose(null)} />}
      {changing && (
        <ChangePlanForm plan={changing} onClose={() => setChanging(null)} />
      )}
      {cancelling && (
        <CancelChangeForm
          plan={cancelling}
          onClose={() => setCancelling(null)}
        />
      )}
      {change && (
        <FormDialog
          title={tr('plans.updateStatus')}
          onClose={() => setChange(null)}
          submitLabel={tr('plans.confirmStatus')}
          onSubmit={async (edit, retry) => {
            if (!retry) checkPlan(state, change.plan);
            await run([statusCommand(change.plan, change.status)], edit);
            showMessage(
              message('plans.statusSaved', {
                medicine: change.plan.current.medicine.name,
                status: { key: `plans.status_${change.status}` },
              }),
            );
          }}
        >
          <Copy>
            {tr(`plans.mark_${change.status}`, {
              medicine: change.plan.current.medicine.name,
            })}
          </Copy>
          {change.plan.upcoming && (
            <Copy>
              {tr('plans.alsoPlannedChange', {
                date: date(change.plan.upcoming.startOn),
              })}
            </Copy>
          )}
          <Copy muted>{tr('plans.statusLimit')}</Copy>
        </FormDialog>
      )}
    </>
  );
}

function PlanPanel({
  plan,
  onRecord,
  onChange,
  onCancelChange,
  onStatus,
}: {
  plan: Plan;
  onRecord(): void;
  onChange(): void;
  onCancelChange(): void;
  onStatus(status: Regimen['status']): void;
}) {
  const t = useTheme();
  const i18n = useI18n();
  const { tr, date } = i18n;
  const [showEarlier, setShowEarlier] = useState(false);
  const { current, upcoming, earlier, since } = plan;
  const today = localDate();
  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const;
  const open = !isFinished(current);
  const end = planEnd(plan);
  const stoppedOn = open ? null : localDate(current.updatedAt);
  const status = openVersion(plan)?.status;
  return (
    <Panel>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          gap: 20,
        }}
      >
        <View style={{ flex: 1 }}>
          <Copy size={23} weight="medium">
            {current.medicine.name}
          </Copy>
          <Copy muted size={13} style={{ marginTop: 6 }}>
            {planBrief(current, i18n)}
          </Copy>
          <RecordedToday plan={current} />
        </View>
        <Copy size={12} weight="medium" style={{ color: t.accent }}>
          {current.status === 'active' && current.endOn && current.endOn < today
            ? tr('plans.endPassed')
            : current.status === 'active' && current.startOn > today
              ? tr('plans.startsLater')
              : tr(`plans.status_${current.status}`)}
        </Copy>
      </View>
      <Copy size={14} style={{ marginTop: 20 }}>
        {current.instructions}
      </Copy>
      <Copy size={12} muted style={{ marginTop: 10 }}>
        {[
          end && (!stoppedOn || end < stoppedOn)
            ? tr('plans.dates', {
                start: date(current.startOn),
                end: date(end),
              })
            : tr(current.startOn > today ? 'plans.startsOn' : 'plans.since', {
                date: date(current.startOn),
              }),
          ...(current.startOn === since
            ? []
            : [tr('plans.beganOn', { date: date(since) })]),
          ...(stoppedOn && !(end && end < stoppedOn)
            ? [tr('plans.endedOn', { date: date(stoppedOn) })]
            : []),
          ...(open && !end && !upcoming ? [tr('plans.noEndDate')] : []),
          tr(`plans.source_${current.source}`),
        ].join(' · ')}
      </Copy>
      {upcoming && (
        <View
          style={{
            backgroundColor: t.soft,
            borderRadius: 14,
            padding: 16,
            marginTop: 18,
            gap: 6,
          }}
        >
          <Copy size={13} weight="medium" style={{ color: t.accent }}>
            {tr('plans.plannedChange', { date: date(upcoming.startOn) })}
          </Copy>
          <Copy weight="medium">{planBrief(upcoming, i18n)}</Copy>
          {upcoming.instructions !== current.instructions && (
            <Copy size={14}>{upcoming.instructions}</Copy>
          )}
          {upcoming.endOn && (
            <Copy size={12} muted>
              {tr('plans.dates', {
                start: date(upcoming.startOn),
                end: date(upcoming.endOn),
              })}
            </Copy>
          )}
          {open && (
            <View style={{ ...row, marginTop: 6, marginLeft: -10 }}>
              <Button
                label={tr('plans.editChange')}
                kind="quiet"
                small
                onPress={onChange}
              />
              <Button
                label={tr('plans.cancelChange')}
                kind="quiet"
                small
                onPress={onCancelChange}
              />
            </View>
          )}
        </View>
      )}
      {status && (
        <>
          <View style={{ ...row, marginTop: 20 }}>
            <Button
              label={tr('plans.recordDose')}
              kind="secondary"
              small
              onPress={onRecord}
            />
            {open && !upcoming && (
              <Button
                label={tr('plans.change')}
                kind="secondary"
                small
                onPress={onChange}
              />
            )}
          </View>
          <View
            style={{
              ...row,
              borderTopWidth: 1,
              borderColor: t.line,
              marginTop: 16,
              paddingTop: 10,
            }}
          >
            <Button
              label={
                status === 'active' ? tr('plans.pause') : tr('plans.resume')
              }
              kind="quiet"
              small
              onPress={() =>
                onStatus(status === 'active' ? 'paused' : 'active')
              }
            />
            <Button
              label={tr('plans.complete')}
              kind="quiet"
              small
              onPress={() => onStatus('completed')}
            />
            <Button
              label={tr('plans.discontinue')}
              kind="quiet"
              small
              onPress={() => onStatus('discontinued')}
            />
          </View>
        </>
      )}
      {!!earlier.length && (
        <View style={{ borderTopWidth: 1, borderColor: t.line, marginTop: 10 }}>
          <View style={{ ...row, marginTop: 10 }}>
            <Button
              label={tr('plans.earlier', { count: earlier.length })}
              icon={showEarlier ? ChevronUp : ChevronDown}
              kind="quiet"
              small
              onPress={() => setShowEarlier(!showEarlier)}
            />
          </View>
          {showEarlier &&
            earlier.map((version) => (
              <View key={version.id} style={{ marginTop: 12, gap: 3 }}>
                <Copy size={12} muted>
                  {tr('plans.dates', {
                    start: date(version.startOn),
                    end: date(version.endOn!),
                  })}
                </Copy>
                <Copy size={14} weight="medium">
                  {planBrief(version, i18n)}
                </Copy>
                <Copy size={13}>{version.instructions}</Copy>
              </View>
            ))}
        </View>
      )}
    </Panel>
  );
}
