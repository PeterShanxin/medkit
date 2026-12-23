import { type Localizer } from '../i18n';
import { emptyState, localDate, type State } from '../domain/model';
import { transition } from '../domain/transition';
import { type Command } from '../domain/commands';

export function createDemo(
  uuid: () => string,
  { tr }: Localizer,
  now = new Date().toISOString(),
): State {
  let state = emptyState(uuid(), 'demo');
  const ago = (days: number, hours = 0) =>
    new Date(
      Date.parse(now) - days * 86_400_000 - hours * 3_600_000,
    ).toISOString();
  const later = (days: number) =>
    localDate(new Date(Date.parse(now) + days * 86_400_000));
  const apply = (command: Command, at = now) => {
    state = transition(state, { operationId: uuid(), commands: [command] }, at);
  };
  const paracetamol = uuid();
  const cetirizine = uuid();
  const saline = uuid();
  const old = uuid();
  const batch = uuid();
  const episode = uuid();
  const oldEpisode = uuid();
  const plan = uuid();
  for (const medicine of [
    {
      id: paracetamol,
      name: tr('demo.paracetamol'),
      genericName: tr('demo.paracetamolGeneric'),
      ingredient: tr('demo.paracetamolIngredient'),
      amount: 500,
      form: tr('demo.tablet'),
      unit: 'tablet' as const,
    },
    {
      id: cetirizine,
      name: tr('demo.cetirizine'),
      genericName: tr('demo.cetirizineGeneric'),
      ingredient: tr('demo.cetirizineIngredient'),
      amount: 10,
      form: tr('demo.tablet'),
      unit: 'tablet' as const,
    },
    {
      id: saline,
      name: tr('demo.saline'),
      genericName: tr('demo.salineGeneric'),
      ingredient: tr('demo.salineIngredient'),
      amount: 0.9,
      form: tr('demo.nasalSpray'),
      unit: 'mL' as const,
    },
    {
      id: old,
      name: tr('demo.ibuprofen'),
      genericName: tr('demo.ibuprofenGeneric'),
      ingredient: tr('demo.ibuprofenIngredient'),
      amount: 200,
      form: tr('demo.tablet'),
      unit: 'tablet' as const,
    },
  ])
    apply(
      {
        type: 'medicine.save',
        id: medicine.id,
        data: {
          name: medicine.name,
          genericName: medicine.genericName,
          aliases: [],
          form: medicine.form,
          unit: medicine.unit,
          ingredients: [
            {
              name: medicine.ingredient,
              amount: medicine.amount,
              unit: medicine.id === saline ? '%' : 'mg',
              per: 1,
            },
          ],
          labelChecked: false,
          classification: 'unknown',
          classificationSource: '',
          notes: tr('demo.medicineNotes'),
        },
      },
      ago(30),
    );
  for (const data of [
    {
      id: batch,
      medicineId: paracetamol,
      quantity: 21,
      expiresOn: later(280),
      location: tr('demo.bedroomDrawer'),
    },
    {
      id: uuid(),
      medicineId: paracetamol,
      quantity: 10,
      expiresOn: later(540),
      location: tr('demo.travelPouch'),
    },
    {
      id: uuid(),
      medicineId: cetirizine,
      quantity: 4,
      expiresOn: later(180),
      location: tr('demo.bedroomDrawer'),
    },
    {
      id: uuid(),
      medicineId: saline,
      quantity: 30,
      expiresOn: later(100),
      location: tr('demo.bathroomShelf'),
    },
    {
      id: uuid(),
      medicineId: old,
      quantity: 8,
      expiresOn: later(-15),
      location: tr('demo.bedroomDrawer'),
    },
  ])
    apply({
      type: 'batch.add',
      id: data.id,
      data: {
        medicineId: data.medicineId,
        quantity: data.quantity,
        expiresOn: data.expiresOn,
        location: data.location,
        acquiredOn: null,
        lowStockAt: 5,
      },
    });
  apply(
    {
      type: 'episode.add',
      id: oldEpisode,
      data: {
        title: tr('demo.oldEpisode'),
        onsetAt: ago(25),
        notes: tr('demo.oldEpisodeNotes'),
      },
    },
    ago(25),
  );
  apply(
    {
      type: 'observation.add',
      id: uuid(),
      data: {
        episodeId: oldEpisode,
        symptom: tr('demo.headache'),
        severity: 'mild',
        at: ago(25),
        notes: '',
      },
    },
    ago(25),
  );
  apply({ type: 'episode.resolve', id: oldEpisode, at: ago(24) }, ago(24));
  apply(
    {
      type: 'episode.add',
      id: episode,
      data: {
        title: tr('demo.episode'),
        onsetAt: ago(2),
        notes: tr('demo.episodeNotes'),
      },
    },
    ago(2),
  );
  apply(
    {
      type: 'observation.add',
      id: uuid(),
      data: {
        episodeId: episode,
        symptom: tr('demo.soreThroat'),
        severity: 'moderate',
        at: ago(2),
        notes: '',
      },
    },
    ago(2),
  );
  apply({
    type: 'observation.add',
    id: uuid(),
    data: {
      episodeId: episode,
      symptom: tr('demo.soreThroat'),
      severity: 'mild',
      at: ago(0, 3),
      notes: tr('demo.better'),
    },
  });
  apply({
    type: 'regimen.add',
    id: plan,
    data: {
      medicineId: paracetamol,
      amount: 1,
      unit: 'tablet',
      instructions: tr('demo.instructions'),
      kind: 'as-needed',
      times: [],
      startOn: localDate(ago(2)),
      endOn: null,
      source: 'user',
      episodeId: episode,
    },
  });
  apply({
    type: 'dose.record',
    id: uuid(),
    data: {
      medicineId: paracetamol,
      batchId: batch,
      regimenId: plan,
      episodeId: episode,
      amount: 1,
      unit: 'tablet',
      at: ago(0, 4),
      outcome: 'taken',
      notes: tr('demo.doseNotes'),
      deductStock: true,
    },
  });
  return state;
}
