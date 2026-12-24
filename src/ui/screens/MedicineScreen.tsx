import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { ArrowLeft, Edit3, Plus } from 'lucide-react-native';
import { healthTimeline, medicineStock } from '../../application/queries';
import {
  type Batch,
  type Dose,
  type Unit,
  localDate,
} from '../../domain/model';
import {
  Button,
  Copy,
  Empty,
  Field,
  FormDialog,
  Notice,
  Panel,
  SectionTitle,
} from '../components';
import { BatchForm, MedicineForm } from '../forms/MedicineForm';
import { CorrectDoseForm, DoseForm } from '../forms/DoseForm';
import { PlanForm } from '../forms/PlanForm';
import { userError } from '../../i18n';
import { showAppNotes } from '../../application/connected/changes';
import { parseNumberInput } from '../format';
import { useI18n } from '../language';
import { PageHeading } from '../Shell';
import { useRecords } from '../store';
import { useTheme } from '../theme';
import { Timeline } from '../Timeline';

export function MedicineScreen({ id }: { id: string }) {
  const { state, run } = useRecords();
  const t = useTheme();
  const i18n = useI18n();
  const { tr, date, list, unit, quantity } = i18n;
  const [dialog, setDialog] = useState<
    'edit' | 'batch' | 'dose' | 'plan' | 'archive' | null
  >(null);
  const [editBatch, setEditBatch] = useState<Batch | null>(null);
  const [adjust, setAdjust] = useState<Batch | null>(null);
  const [discard, setDiscard] = useState<Batch | null>(null);
  const [correction, setCorrection] = useState<Dose | null>(null);
  const medicine = state?.medicines.find((item) => item.id === id);
  if (!medicine || !state)
    return (
      <Empty
        title={tr('medicine.notFound')}
        detail={tr('medicine.notFoundDetail')}
        action={
          <Button
            label={tr('medicine.backToCabinet')}
            onPress={() => router.replace('/cabinet')}
          />
        }
      />
    );
  const stock = medicineStock(state, id);
  const batches = state.batches.filter((item) => item.medicineId === id);
  const doses = state.doses.filter((item) => item.medicineId === id);
  const history = healthTimeline(state, i18n).filter((entry) =>
    doses.some((dose) => dose.id === entry.doseId),
  );
  return (
    <>
      <View style={{ marginBottom: 18 }}>
        <Button
          label={tr('shell.cabinet')}
          icon={ArrowLeft}
          kind="quiet"
          small
          onPress={() => router.push('/cabinet')}
        />
      </View>
      <PageHeading
        title={medicine.name}
        description={medicine.genericName || medicine.form}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button
            label={tr('medicine.edit')}
            icon={Edit3}
            kind="secondary"
            onPress={() => setDialog('edit')}
          />
          {!medicine.archived && (
            <Button
              label={tr('common.recordDose')}
              icon={Plus}
              onPress={() => setDialog('dose')}
            />
          )}
        </View>
      </PageHeading>
      {medicine.archived && (
        <View style={{ marginBottom: 20 }}>
          <Notice>{tr('medicine.archivedNotice')}</Notice>
        </View>
      )}
      <View
        style={{
          flexDirection: t.compact ? 'column' : 'row',
          gap: 24,
          marginBottom: 30,
        }}
      >
        <Panel style={{ flex: t.compact ? undefined : 1 }}>
          <SectionTitle title={tr('medicine.formulation')} />
          {medicine.ingredients.length ? (
            medicine.ingredients.map((item, index) => (
              <View
                key={index}
                style={{
                  paddingVertical: 10,
                  borderBottomWidth: 1,
                  borderColor: t.line,
                }}
              >
                <Copy weight="medium">{item.name}</Copy>
                <Copy muted size={13}>
                  {item.amount
                    ? tr('medicine.strength', {
                        amount: item.amount,
                        unit: item.unit,
                        per: quantity(item.per, medicine.unit),
                      })
                    : tr('medicine.strengthUnknown', {
                        per: quantity(item.per, medicine.unit),
                      })}
                </Copy>
              </View>
            ))
          ) : (
            <Copy muted>{tr('medicine.noIngredients')}</Copy>
          )}
          <Copy size={12} muted style={{ marginTop: 16 }}>
            {medicine.labelChecked
              ? tr('medicine.labelChecked')
              : tr('medicine.labelNotChecked')}
          </Copy>
          <Copy size={12} muted style={{ marginTop: 9 }}>
            {medicine.classification === 'unknown'
              ? tr('medicine.classificationUnknown')
              : `${tr(`medicine.classification_${medicine.classification}`)} · ${medicine.classificationSource}`}
          </Copy>
          {!!medicine.notes && (
            <Copy size={13} style={{ marginTop: 18 }}>
              {showAppNotes(medicine.notes, i18n)}
            </Copy>
          )}
          {!!medicine.aliases.length && (
            <Copy size={12} muted style={{ marginTop: 12 }}>
              {tr('medicine.alsoKnownAs', { names: list(medicine.aliases) })}
            </Copy>
          )}
        </Panel>
        <Panel
          style={{ flex: t.compact ? undefined : 1, backgroundColor: t.soft }}
        >
          <SectionTitle title={tr('medicine.onHand')} />
          <Copy weight="display" size={48}>
            {stock.total}
            <Copy size={16} muted>
              {' '}
              {unit(medicine.unit)}
            </Copy>
          </Copy>
          <Copy size={13} muted style={{ marginTop: 6 }}>
            {tr('medicine.withinExpiry', { amount: stock.available })}
            {stock.expired > 0
              ? ` · ${tr('medicine.expiredAmount', { amount: stock.expired })}`
              : ''}
            {stock.unknownExpiry > 0
              ? ` · ${tr('medicine.unknownExpiryAmount', { amount: stock.unknownExpiry })}`
              : ''}
          </Copy>
          <View style={{ marginTop: 24 }}>
            <Button
              label={tr('medicine.addPlan')}
              kind="secondary"
              disabled={medicine.archived}
              onPress={() => setDialog('plan')}
            />
          </View>
        </Panel>
      </View>
      <SectionTitle title={tr('medicine.batches')}>
        <Button
          label={tr('medicine.addBatch')}
          icon={Plus}
          kind="secondary"
          small
          disabled={medicine.archived}
          onPress={() => setDialog('batch')}
        />
      </SectionTitle>
      {batches.length ? (
        batches.map((batch, index) => (
          <View
            key={batch.id}
            style={{
              borderTopWidth: 1,
              borderColor: t.line,
              paddingVertical: 20,
              gap: 13,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                gap: 16,
              }}
            >
              <View style={{ flex: 1 }}>
                <Copy weight="medium">
                  {batch.location ||
                    tr('medicine.batch', { number: index + 1 })}
                </Copy>
                <Copy size={13} muted style={{ marginTop: 4 }}>
                  {batch.expiresOn
                    ? tr('medicine.expiry', { date: date(batch.expiresOn) })
                    : tr('common.expiryNotRecorded')}
                  {batch.acquiredOn
                    ? ` · ${tr('medicine.acquired', { date: date(batch.acquiredOn) })}`
                    : ''}
                </Copy>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Copy weight="medium">
                  {quantity(batch.quantity, medicine.unit)}
                </Copy>
                <Copy
                  size={12}
                  style={{
                    color: batch.discarded
                      ? t.muted
                      : batch.expiresOn && batch.expiresOn < localDate()
                        ? t.danger
                        : t.muted,
                  }}
                >
                  {batch.discarded
                    ? tr('common.discarded')
                    : batch.expiresOn && batch.expiresOn < localDate()
                      ? tr('common.expired')
                      : batch.quantity <= batch.lowStockAt
                        ? tr('common.lowStock')
                        : tr('common.inCabinet')}
                </Copy>
              </View>
            </View>
            {!batch.discarded && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Button
                  label={tr('medicine.editBatch', { number: index + 1 })}
                  kind="quiet"
                  small
                  onPress={() => setEditBatch(batch)}
                />
                <Button
                  label={tr('medicine.adjustBatch', { number: index + 1 })}
                  kind="quiet"
                  small
                  onPress={() => setAdjust(batch)}
                />
                <Button
                  label={tr('medicine.discardBatch', { number: index + 1 })}
                  kind="quiet"
                  small
                  onPress={() => setDiscard(batch)}
                />
              </View>
            )}
          </View>
        ))
      ) : (
        <Empty
          title={tr('medicine.noBatches')}
          detail={tr('medicine.noBatchesDetail')}
        />
      )}
      <View style={{ marginTop: 30 }}>
        <SectionTitle title={tr('medicine.doseHistory')} />
        {history.length ? (
          <Timeline entries={history} doses={doses} onCorrect={setCorrection} />
        ) : (
          <Copy muted>{tr('medicine.noDoses')}</Copy>
        )}
      </View>
      <View style={{ marginTop: 30 }}>
        <Button
          label={
            medicine.archived
              ? tr('medicine.restoreTitle')
              : tr('medicine.archiveTitle')
          }
          kind="quiet"
          onPress={() => setDialog('archive')}
        />
      </View>
      {dialog === 'edit' && (
        <MedicineForm medicine={medicine} onClose={() => setDialog(null)} />
      )}
      {dialog === 'batch' && (
        <BatchForm medicine={medicine} onClose={() => setDialog(null)} />
      )}
      {dialog === 'dose' && (
        <DoseForm medicineId={medicine.id} onClose={() => setDialog(null)} />
      )}
      {dialog === 'plan' && (
        <PlanForm medicineId={medicine.id} onClose={() => setDialog(null)} />
      )}
      {dialog === 'archive' && (
        <FormDialog
          title={
            medicine.archived
              ? tr('medicine.restoreTitle')
              : tr('medicine.archiveTitle')
          }
          onClose={() => setDialog(null)}
          submitLabel={
            medicine.archived ? tr('medicine.restore') : tr('medicine.archive')
          }
          onSubmit={(edit) =>
            run(
              [{ type: 'medicine.archive', id, archived: !medicine.archived }],
              edit,
            )
          }
        >
          <Copy>
            {medicine.archived
              ? tr('medicine.restoreDetail')
              : tr('medicine.archiveDetail')}
          </Copy>
        </FormDialog>
      )}
      {editBatch && (
        <BatchForm
          medicine={medicine}
          batch={editBatch}
          onClose={() => setEditBatch(null)}
        />
      )}
      {adjust && (
        <AdjustStockForm
          batch={adjust}
          unit={medicine.unit}
          onClose={() => setAdjust(null)}
        />
      )}
      {discard && (
        <FormDialog
          title={tr('medicine.discardTitle')}
          submitLabel={tr('medicine.discardConfirm')}
          destructive
          onClose={() => setDiscard(null)}
          onSubmit={(edit) =>
            run([{ type: 'batch.discard', id: discard.id }], edit)
          }
        >
          <Copy>{tr('medicine.discardDetail')}</Copy>
        </FormDialog>
      )}
      {correction && (
        <CorrectDoseForm
          dose={correction}
          onClose={() => setCorrection(null)}
        />
      )}
    </>
  );
}

function AdjustStockForm({
  batch,
  unit,
  onClose,
}: {
  batch: Batch;
  unit: Unit;
  onClose(): void;
}) {
  const { run } = useRecords();
  const i18n = useI18n();
  const { tr } = i18n;
  const [quantity, setQuantity] = useState(batch.quantity.toString());
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      title={tr('medicine.adjustTitle')}
      onClose={onClose}
      submitLabel={tr('medicine.adjustConfirm')}
      onSubmit={async (edit) => {
        if (!quantity.trim()) throw userError('error.enterQuantity');
        await run(
          [
            {
              type: 'batch.adjust',
              id: batch.id,
              quantity: parseNumberInput(quantity),
              reason,
            },
          ],
          edit,
        );
      }}
    >
      <Field
        label={tr('medicine.actualQuantity', { unit: i18n.unit(unit) })}
        value={quantity}
        onChange={setQuantity}
        keyboard="decimal-pad"
      />
      <Field
        label={tr('medicine.reason')}
        value={reason}
        onChange={setReason}
        placeholder={tr('medicine.reasonExample')}
      />
      <Copy muted size={13}>
        {tr('medicine.adjustDetail')}
      </Copy>
    </FormDialog>
  );
}
