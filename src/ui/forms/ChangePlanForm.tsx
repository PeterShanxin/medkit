import { useState } from 'react';
import { View } from 'react-native';
import { message, UserError, userError } from '../../i18n';
import {
  comparePlans,
  planBrief,
  planOf,
  type Plan,
  type PlanRow,
} from '../../application/plans';
import { localDate, regimenFields, type State } from '../../domain/model';
import { plannedEnd } from '../../domain/plan-links';
import { Copy, FormDialog, Notice } from '../components';
import { useI18n } from '../language';
import { useSaved } from '../saved';
import { useRecords, uuid } from '../store';
import { useTheme } from '../theme';
import { planData, PlanFields, type PlanDraft } from './PlanFields';

/** Midnight can pass while a form is open, and then another version applies. */
function checkVersion(state: State, plan: Plan) {
  const now = planOf(state, plan.current.id);
  if (
    now?.current.id !== plan.current.id ||
    now.upcoming?.id !== plan.upcoming?.id
  )
    throw userError('error.planChanged');
}

export function ChangePlanForm({
  plan,
  onClose,
}: {
  plan: Plan;
  onClose(): void;
}) {
  const i18n = useI18n();
  const { tr, unit, date } = i18n;
  const { state, run } = useRecords();
  const { showMessage } = useSaved();
  // The person decides about the plan of this moment. Saving refuses a later one.
  const [{ current, upcoming, started, before }] = useState(() => ({
    ...plan,
    started: plan.current.startOn <= localDate(),
    before: { ...plan.current, endOn: plannedEnd(state!, plan.current) },
  }));
  const [id] = useState(uuid);
  const [initial] = useState<PlanDraft>(() => {
    const base = upcoming ?? before;
    return {
      amount: base.amount.toString(),
      kind: base.kind,
      times: base.times.length ? base.times : ['08:00'],
      instructions: base.instructions,
      startOn: upcoming || !started ? base.startOn : localDate(),
      endOn: base.endOn ?? '',
      source: base.source,
      episodeId: base.episodeId ?? '',
    };
  });
  const [draft, setDraft] = useState(initial);
  const [reviewing, setReviewing] = useState(false);
  const medicine = state!.medicines.find(
    (item) => item.id === current.medicineId,
  )!;
  const data = {
    ...planData(draft),
    medicineId: medicine.id,
    unit: medicine.unit,
  };
  const rows = (): PlanRow[] =>
    comparePlans(state!, before, { ...data, medicine }, i18n).filter(
      ({ field }) => field !== 'start' || !started,
    );
  const check = () => {
    if (!draft.amount.trim()) throw new UserError(message('forms.enterAmount'));
    regimenFields.parse(data);
    if (data.startOn < localDate()) throw userError('error.changeInPast');
    checkVersion(state!, { ...plan, current, upcoming });
    if (
      !rows().some((row) => row.changed) ||
      (upcoming && JSON.stringify(draft) === JSON.stringify(initial))
    )
      throw new UserError(message('forms.planSame'));
  };
  return (
    <FormDialog
      title={tr(
        reviewing ? 'forms.reviewChangeTitle' : 'forms.changePlanTitle',
      )}
      submitLabel={tr(reviewing ? 'forms.saveChange' : 'forms.reviewChange')}
      onClose={onClose}
      onBack={reviewing ? () => setReviewing(false) : undefined}
      onSubmit={async (edit) => {
        check();
        if (!reviewing) {
          setReviewing(true);
          return 'next';
        }
        await run(
          [
            {
              type: 'regimen.change',
              id,
              replaces: current.id,
              seen: current.updatedAt,
              started,
              data,
            },
          ],
          edit,
        );
        showMessage(
          message('forms.changeSaved', {
            medicine: medicine.name,
            date: date(data.startOn),
          }),
        );
      }}
    >
      {reviewing ? (
        <ChangeReview
          name={medicine.name}
          startOn={data.startOn}
          rows={rows()}
          linked={!!data.episodeId}
          paused={current.status === 'paused'}
          replaces={upcoming?.startOn}
        />
      ) : (
        <>
          <View style={{ gap: 4 }}>
            <Copy size={21} weight="medium">
              {medicine.name}
            </Copy>
            <Copy muted size={13}>
              {tr('forms.currentPlan', { plan: planBrief(current, i18n) })}
            </Copy>
          </View>
          <PlanFields
            draft={draft}
            change={(next) => setDraft((value) => ({ ...value, ...next }))}
            unitName={unit(medicine.unit)}
            startLabel={tr(started ? 'forms.changeFrom' : 'forms.startDate')}
            startHint={started ? tr('forms.changeFromHint') : undefined}
          />
        </>
      )}
    </FormDialog>
  );
}

function ChangeReview({
  name,
  startOn,
  rows,
  linked,
  paused,
  replaces,
}: {
  name: string;
  startOn: string;
  rows: PlanRow[];
  linked: boolean;
  paused: boolean;
  replaces?: string;
}) {
  const t = useTheme();
  const { tr, date } = useI18n();
  const day = date(startOn);
  const changed = rows.filter((row) => row.changed);
  const same = rows.filter((row) => !row.changed);
  const kept = same.find((row) => row.field === 'instructions');
  const doseChanged = changed.some(({ field }) =>
    ['amount', 'times'].includes(field),
  );
  return (
    <>
      <View style={{ gap: 4 }}>
        <Copy weight="medium">{name}</Copy>
        <Copy size={21} weight="medium" style={{ color: t.accent }}>
          {tr(
            startOn === localDate()
              ? 'forms.appliesToday'
              : 'forms.appliesFrom',
            { date: day },
          )}
        </Copy>
      </View>
      <View>
        {changed.map((row) => (
          <View
            key={row.field}
            style={{
              borderTopWidth: 1,
              borderColor: t.line,
              paddingVertical: 14,
              gap: 8,
            }}
          >
            <Copy size={13} muted>
              {row.label}
            </Copy>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              {(['before', 'after'] as const).map((side) => (
                <View key={side} style={{ flex: 1, gap: 2 }}>
                  <Copy size={12} muted>
                    {tr(`forms.side_${side}`)}
                  </Copy>
                  <Copy
                    size={side === 'after' ? 17 : 15}
                    weight={side === 'after' ? 'bold' : 'regular'}
                    muted={side === 'before'}
                  >
                    {row[side]}
                  </Copy>
                </View>
              ))}
            </View>
          </View>
        ))}
        <View
          style={{
            borderTopWidth: 1,
            borderColor: t.line,
            paddingTop: 14,
            gap: 6,
          }}
        >
          <Copy size={13} weight="medium">
            {tr('forms.unchanged')}
          </Copy>
          {same
            .filter(({ field }) => !['medicine', 'ingredients'].includes(field))
            .filter(({ field }) => field !== 'episode' || linked)
            .map((row) => (
              <View key={row.field} style={{ flexDirection: 'row', gap: 16 }}>
                <Copy size={13} muted style={{ flex: 1 }}>
                  {row.label}
                </Copy>
                <Copy size={13} style={{ flex: 2 }}>
                  {row.after}
                </Copy>
              </View>
            ))}
        </View>
      </View>
      {kept && doseChanged && (
        <Notice>
          {tr('forms.instructionsUnchanged', { instructions: kept.after })}
        </Notice>
      )}
      {replaces && (
        <Notice>{tr('forms.replacesChange', { date: date(replaces) })}</Notice>
      )}
      {paused && <Notice>{tr('forms.staysPaused')}</Notice>}
      <Copy muted size={13}>
        {tr('forms.changeLimit', { date: day })}
      </Copy>
    </>
  );
}

/** Takes back a change that has not started. */
export function CancelChangeForm({
  plan,
  onClose,
}: {
  plan: Plan;
  onClose(): void;
}) {
  const i18n = useI18n();
  const { tr, date } = i18n;
  const { state, run } = useRecords();
  const [opened] = useState(plan);
  const { current, upcoming } = opened;
  return (
    <FormDialog
      title={tr('plans.cancelChangeTitle')}
      submitLabel={tr('plans.keepPlan')}
      onClose={onClose}
      onSubmit={async (edit) => {
        checkVersion(state!, opened);
        await run(
          [{ type: 'regimen.keep', id: current.id, seen: current.updatedAt }],
          edit,
        );
      }}
    >
      <Copy weight="medium">{current.medicine.name}</Copy>
      <Copy>
        {tr('plans.cancelChangeDetail', {
          date: date(upcoming!.startOn),
          plan: planBrief(current, i18n),
        })}
      </Copy>
    </FormDialog>
  );
}
