import { useState } from 'react';
import { View } from 'react-native';
import { Plus } from 'lucide-react-native';
import { router } from 'expo-router';
import { type Regimen, localDate } from '../../domain/model';
import { Button, Copy, Empty, FormDialog, Panel } from '../components';
import { DoseForm } from '../forms/DoseForm';
import { PlanForm } from '../forms/PlanForm';
import { useI18n } from '../language';
import { RecordedToday } from '../RecordedToday';
import { PageHeading } from '../Shell';
import { useRecords } from '../store';
import { useTheme } from '../theme';

export function PlansScreen() {
  const { state, run } = useRecords();
  const t = useTheme();
  const { tr, list, quantity } = useI18n();
  const [adding, setAdding] = useState(false);
  const [dose, setDose] = useState<Regimen | null>(null);
  const [change, setChange] = useState<{
    plan: Regimen;
    status: Regimen['status'];
  } | null>(null);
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
          {[...state.regimens].reverse().map((plan) => (
            <Panel key={plan.id}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  gap: 20,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Copy size={23} weight="medium">
                    {plan.medicine.name}
                  </Copy>
                  <Copy muted size={13} style={{ marginTop: 6 }}>
                    {quantity(plan.amount, plan.unit)} ·{' '}
                    {plan.kind === 'as-needed'
                      ? tr('common.asNeeded')
                      : list(plan.times)}
                  </Copy>
                  <RecordedToday plan={plan} />
                </View>
                <Copy size={12} weight="medium" style={{ color: t.accent }}>
                  {plan.status === 'active' &&
                  plan.endOn &&
                  plan.endOn < localDate()
                    ? tr('plans.endPassed')
                    : plan.status === 'active' && plan.startOn > localDate()
                      ? tr('plans.startsLater')
                      : tr(`plans.status_${plan.status}`)}
                </Copy>
              </View>
              <Copy size={14} style={{ marginTop: 20 }}>
                {plan.instructions}
              </Copy>
              <Copy size={12} muted style={{ marginTop: 10 }}>
                {plan.endOn
                  ? tr('plans.dates', { start: plan.startOn, end: plan.endOn })
                  : `${plan.startOn} · ${tr('plans.noEndDate')}`}{' '}
                · {tr(`plans.source_${plan.source}`)}
              </Copy>
              {['active', 'paused'].includes(plan.status) && (
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginTop: 20,
                  }}
                >
                  <Button
                    label={tr('plans.recordDose')}
                    kind="secondary"
                    small
                    onPress={() => setDose(plan)}
                  />
                  <Button
                    label={
                      plan.status === 'active'
                        ? tr('plans.pause')
                        : tr('plans.resume')
                    }
                    kind="quiet"
                    small
                    onPress={() =>
                      setChange({
                        plan,
                        status: plan.status === 'active' ? 'paused' : 'active',
                      })
                    }
                  />
                  <Button
                    label={tr('plans.complete')}
                    kind="quiet"
                    small
                    onPress={() => setChange({ plan, status: 'completed' })}
                  />
                  <Button
                    label={tr('plans.discontinue')}
                    kind="quiet"
                    small
                    onPress={() => setChange({ plan, status: 'discontinued' })}
                  />
                </View>
              )}
            </Panel>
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
      {change && (
        <FormDialog
          title={tr('plans.updateStatus')}
          onClose={() => setChange(null)}
          submitLabel={tr('plans.confirmStatus')}
          onSubmit={(edit) =>
            run(
              [
                {
                  type: 'regimen.status',
                  id: change.plan.id,
                  status: change.status,
                },
              ],
              edit,
            )
          }
        >
          <Copy>
            {tr(`plans.mark_${change.status}`, {
              medicine: change.plan.medicine.name,
            })}
          </Copy>
          <Copy muted>{tr('plans.statusLimit')}</Copy>
        </FormDialog>
      )}
    </>
  );
}
