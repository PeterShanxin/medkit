import { useState } from 'react';
import { Link } from 'expo-router';
import { Platform, View } from 'react-native';
import { Plus, Trash2 } from 'lucide-react-native';
import { message, userError } from '../../i18n';
import {
  type Batch,
  type Medicine,
  type Unit,
  localDate,
} from '../../domain/model';
import { type Command } from '../../domain/commands';
import {
  Button,
  Choice,
  Copy,
  Field,
  FormDialog,
  Toggle,
  TwoColumns,
} from '../components';
import {
  editList,
  parseAcquiredOn,
  parseNumberInput,
  plainInput,
} from '../format';
import { DateField } from '../fields/DateField';
import { useI18n } from '../language';
import { useSaved } from '../saved';
import { useRecords, uuid } from '../store';

const units: Unit[] = [
  'tablet',
  'capsule',
  'mL',
  'sachet',
  'puff',
  'drop',
  'application',
];

const strengthUnits = ['mg', 'mcg', 'g', 'IU', '%'] as const;

export function MedicineForm({
  medicine,
  onClose,
}: {
  medicine?: Medicine;
  onClose(): void;
}) {
  const { tr, list, unit: unitName } = useI18n();
  const { run } = useRecords();
  const { showMessage } = useSaved();
  const [name, setName] = useState(medicine?.name ?? '');
  const [genericName, setGeneric] = useState(medicine?.genericName ?? '');
  const [form, setForm] = useState(
    medicine?.form ?? tr('forms.formFor_tablet'),
  );
  const [unit, setUnit] = useState<Unit>(medicine?.unit ?? 'tablet');
  const [ingredients, setIngredients] = useState(
    medicine?.ingredients.map((item) => ({
      ...item,
      amount: item.amount?.toString() ?? '',
      per: item.per.toString(),
    })) ?? [{ name: '', amount: '', unit: 'mg' as const, per: '1' }],
  );
  const [checked, setChecked] = useState(medicine?.labelChecked ?? false);
  const [quantity, setQuantity] = useState('');
  const [expiry, setExpiry] = useState('');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState(medicine?.notes ?? '');
  const [savedAliases] = useState(() => list(medicine?.aliases ?? []));
  const [aliases, setAliases] = useState(savedAliases);
  const [classification, setClassification] = useState(
    medicine?.classification ?? 'unknown',
  );
  const [classificationSource, setClassificationSource] = useState(
    medicine?.classificationSource ?? '',
  );
  const [advanced, setAdvanced] = useState(false);
  // A strength is nearly always for one tablet. The question looks like the pack size.
  const [askedPer, setAskedPer] = useState(() =>
    ingredients.some((item) => item.per !== '1'),
  );
  const asksPer = askedPer || unit === 'mL' || advanced;

  return (
    <FormDialog
      title={medicine ? tr('forms.editMedicine') : tr('common.addMedicine')}
      onClose={onClose}
      submitLabel={
        medicine ? tr('forms.saveMedicine') : tr('forms.addToCabinet')
      }
      onSubmit={async (edit) => {
        const id = medicine?.id ?? uuid();
        const commands: Command[] = [
          {
            type: 'medicine.save',
            id,
            data: {
              name,
              genericName,
              form,
              unit,
              notes,
              labelChecked: checked,
              aliases: editList(aliases, savedAliases, medicine?.aliases ?? []),
              classification,
              classificationSource,
              ingredients: ingredients
                .filter((item) => item.name.trim() || item.amount)
                .map((item) => ({
                  ...item,
                  amount:
                    item.amount === '' ? null : parseNumberInput(item.amount),
                  per: parseNumberInput(item.per),
                })),
            },
          },
        ];
        if (!medicine)
          commands.push({
            type: 'batch.add',
            id: uuid(),
            data: {
              medicineId: id,
              quantity: parseNumberInput(quantity),
              expiresOn: plainInput(expiry) || null,
              acquiredOn: null,
              location,
              lowStockAt: 5,
            },
          });
        if (!medicine && !quantity.trim())
          throw userError('error.enterPackQuantity');
        await run(commands, edit);
        showMessage(message('shell.savedItem', { name: name.trim() }));
      }}
    >
      {!medicine && Platform.OS === 'web' && (
        <View style={{ gap: 6 }}>
          <Copy muted size={13}>
            {tr('forms.assistantIntro')}
          </Copy>
          <Link href="/integrations" onPress={onClose}>
            <Copy size={13}>{tr('forms.assistantLink')}</Copy>
          </Link>
        </View>
      )}
      <Field
        label={tr('forms.medicineName')}
        value={name}
        onChange={setName}
        placeholder={tr('forms.medicineNamePlaceholder')}
      />
      <Field
        label={tr('forms.genericName')}
        value={genericName}
        onChange={setGeneric}
        placeholder={tr('forms.genericNamePlaceholder')}
      />
      <TwoColumns>
        <Field
          label={tr('forms.form')}
          value={form}
          onChange={setForm}
          placeholder={tr('forms.formPlaceholder')}
        />
        <Choice
          label={tr('forms.stockUnit')}
          value={unit}
          onChange={(value) => {
            setChecked(false);
            // A form that nobody typed follows the unit.
            if (form === tr(`forms.formFor_${unit}`))
              setForm(tr(`forms.formFor_${value as Unit}`));
            setUnit(value as Unit);
          }}
          options={units.map((value) => ({ value, label: unitName(value) }))}
        />
      </TwoColumns>
      <View style={{ gap: 14 }}>
        <Copy weight="medium">{tr('forms.activeIngredients')}</Copy>
        {ingredients.map((ingredient, index) => (
          <View key={index} style={{ gap: 10 }}>
            <Field
              label={tr('forms.ingredientNumber', { number: index + 1 })}
              value={ingredient.name}
              onChange={(value) => {
                setChecked(false);
                setIngredients(
                  ingredients.map((item, i) =>
                    i === index ? { ...item, name: value } : item,
                  ),
                );
              }}
              placeholder={tr('forms.ingredientPlaceholder')}
            />
            <TwoColumns>
              <Field
                label={tr('forms.strengthNumber', { number: index + 1 })}
                value={ingredient.amount}
                keyboard="decimal-pad"
                onChange={(value) => {
                  setChecked(false);
                  setIngredients(
                    ingredients.map((item, i) =>
                      i === index ? { ...item, amount: value } : item,
                    ),
                  );
                }}
                placeholder={tr('forms.strengthUnknown')}
              />
              <Choice
                label={tr('forms.strengthUnitNumber', { number: index + 1 })}
                value={ingredient.unit}
                onChange={(value) => {
                  setChecked(false);
                  setIngredients(
                    ingredients.map((item, i) =>
                      i === index
                        ? { ...item, unit: value as typeof item.unit }
                        : item,
                    ),
                  );
                }}
                options={strengthUnits.map((value) => ({
                  value,
                  label: tr(`forms.strengthUnit_${value}`),
                }))}
              />
              {asksPer && (
                <Field
                  label={tr('forms.perUnit', { unit: unitName(unit) })}
                  value={ingredient.per}
                  keyboard="decimal-pad"
                  onChange={(value) => {
                    setChecked(false);
                    setAskedPer(true);
                    setIngredients(
                      ingredients.map((item, i) =>
                        i === index ? { ...item, per: value } : item,
                      ),
                    );
                  }}
                />
              )}
            </TwoColumns>
            {ingredients.length > 1 && (
              <Button
                label={tr('forms.removeIngredient', { number: index + 1 })}
                icon={Trash2}
                kind="quiet"
                onPress={() => {
                  setChecked(false);
                  setIngredients(ingredients.filter((_, i) => i !== index));
                }}
              />
            )}
          </View>
        ))}
        <Button
          label={tr('forms.addIngredient')}
          icon={Plus}
          kind="quiet"
          onPress={() =>
            setIngredients([
              ...ingredients,
              { name: '', amount: '', unit: 'mg', per: '1' },
            ])
          }
        />
        <Toggle
          label={tr('forms.labelChecked')}
          value={checked}
          onChange={setChecked}
          hint={tr('forms.labelCheckedHint')}
        />
      </View>
      {!medicine && (
        <>
          <TwoColumns>
            <Field
              label={tr('forms.quantityIn', { unit: unitName(unit) })}
              value={quantity}
              onChange={setQuantity}
              keyboard="decimal-pad"
            />
            <DateField
              label={tr('forms.expiryDateOptional')}
              value={expiry}
              onChange={setExpiry}
            />
          </TwoColumns>
          <Field
            label={tr('forms.locationOptional')}
            value={location}
            onChange={setLocation}
            placeholder={tr('forms.locationPlaceholder')}
          />
        </>
      )}
      <Button
        label={advanced ? tr('forms.fewerDetails') : tr('forms.moreDetails')}
        kind="quiet"
        onPress={() => setAdvanced(!advanced)}
      />
      {advanced && (
        <>
          <Field
            label={tr('forms.otherNames')}
            value={aliases}
            onChange={setAliases}
          />
          <Choice
            label={tr('forms.classification')}
            value={classification}
            onChange={(value) =>
              setClassification(value as typeof classification)
            }
            options={[
              { value: 'unknown', label: tr('forms.classificationUnknown') },
              { value: 'otc', label: tr('forms.classificationOtc') },
              {
                value: 'prescription',
                label: tr('forms.classificationPrescription'),
              },
            ]}
          />
          {classification !== 'unknown' && (
            <Field
              label={tr('forms.classificationSource')}
              value={classificationSource}
              onChange={setClassificationSource}
              placeholder={tr('forms.classificationSourcePlaceholder')}
            />
          )}
          <Field
            label={tr('forms.notes')}
            value={notes}
            onChange={setNotes}
            multiline
          />
        </>
      )}
    </FormDialog>
  );
}

export function BatchForm({
  medicine,
  batch,
  onClose,
}: {
  medicine: Medicine;
  batch?: Batch;
  onClose(): void;
}) {
  const { tr, unit: unitName } = useI18n();
  const { run } = useRecords();
  const { showMessage } = useSaved();
  const [quantity, setQuantity] = useState('');
  const [expiry, setExpiry] = useState(batch?.expiresOn ?? '');
  const [acquired, setAcquired] = useState(
    batch ? (batch.acquiredOn ?? '') : localDate(),
  );
  const [location, setLocation] = useState(batch?.location ?? '');
  const [low, setLow] = useState(batch?.lowStockAt.toString() ?? '5');
  return (
    <FormDialog
      title={batch ? tr('forms.editBatchTitle') : tr('forms.addBatchTitle')}
      onClose={onClose}
      submitLabel={batch ? tr('forms.saveBatch') : tr('forms.addBatch')}
      onSubmit={async (edit) => {
        if (!batch && !quantity.trim()) throw userError('error.enterQuantity');
        if (!low.trim()) throw userError('error.enterThreshold');
        const data = {
          expiresOn: plainInput(expiry) || null,
          acquiredOn: parseAcquiredOn(acquired, batch?.acquiredOn),
          location,
          lowStockAt: parseNumberInput(low),
        };
        await run(
          [
            batch
              ? { type: 'batch.update', id: batch.id, data }
              : {
                  type: 'batch.add',
                  id: uuid(),
                  data: {
                    ...data,
                    medicineId: medicine.id,
                    quantity: parseNumberInput(quantity),
                  },
                },
          ],
          edit,
        );
        showMessage(message('shell.savedItem', { name: medicine.name }));
      }}
    >
      <Copy size={20} weight="medium">
        {medicine.name}
      </Copy>
      {!batch && (
        <Field
          label={tr('forms.quantityIn', { unit: unitName(medicine.unit) })}
          value={quantity}
          onChange={setQuantity}
          keyboard="decimal-pad"
        />
      )}
      <DateField
        label={tr('forms.expiryDateOptional')}
        value={expiry}
        onChange={setExpiry}
      />
      <DateField
        label={tr('forms.acquiredOnOptional')}
        value={acquired}
        onChange={setAcquired}
      />
      <Field
        label={tr('forms.location')}
        value={location}
        onChange={setLocation}
      />
      <Field
        label={tr('forms.lowStockIn', { unit: unitName(medicine.unit) })}
        value={low}
        onChange={setLow}
        keyboard="decimal-pad"
      />
    </FormDialog>
  );
}
