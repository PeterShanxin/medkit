import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { imagePdf } from '../src/application/image-pdf';
import {
  medicationCard,
  medicationCardText,
} from '../src/application/medication-card';
import { english, localizer } from '../src/i18n';
import { createDemo } from '../src/application/demo';
import type { Regimen, State } from '../src/domain/model';
import { fixture, medicineInput, mutate, now } from './fixtures';
import { withZone } from './zones';

const everything = {
  plan: true,
  taken: true,
  home: true,
  unverified: false,
  days: 30,
};
const daysAgo = (days: number) =>
  new Date(Date.parse(now) - days * 86_400_000).toISOString();

function addMedicine(
  state: State,
  data: Partial<typeof medicineInput>,
  batches: { quantity: number; expiresOn: string | null }[],
) {
  const medicineId = randomUUID();
  state = mutate(state, {
    type: 'medicine.save',
    id: medicineId,
    data: { ...medicineInput, ...data },
  });
  for (const batch of batches)
    state = mutate(state, {
      type: 'batch.add',
      id: randomUUID(),
      data: {
        medicineId,
        acquiredOn: null,
        location: '',
        lowStockAt: 0,
        ...batch,
      },
    });
  return { state, medicineId };
}
const takenNames = (card: ReturnType<typeof medicationCard>) =>
  card.taken!.days.flatMap((day) => day.doses.map((dose) => dose.name));

describe('medication card', () => {
  it('lists only recorded doses as taken and keeps unused stock at home', () => {
    const { state: initial, dose } = fixture();
    const { state } = addMedicine(
      mutate(initial, dose()),
      { name: 'Unused medicine' },
      [{ quantity: 6, expiresOn: '2027-01-01' }],
    );
    const card = medicationCard(state, everything, english, now);
    expect(takenNames(card)).toEqual(['Example medicine']);
    expect(card.taken!.days[0]!.doses[0]).toMatchObject({
      strengths: ['Paracetamol, 500 mg per tablet'],
      amount: '1 tablet',
      checked: true,
    });
    expect(card.home!.map((item) => [item.name, item.amount])).toEqual([
      ['Example medicine', '9 tablets'],
      ['Unused medicine', '6 tablets'],
    ]);
  });

  it('leaves out skipped, missed and corrected doses', () => {
    const { state: initial, medicineId, dose } = fixture();
    const regimenId = randomUUID();
    let state = mutate(initial, {
      type: 'regimen.add',
      id: regimenId,
      data: {
        medicineId,
        amount: 1,
        unit: 'tablet',
        instructions: 'Synthetic test instruction',
        kind: 'scheduled',
        times: ['08:00', '20:00'],
        startOn: '2026-11-01',
        endOn: null,
        source: 'user',
        episodeId: null,
      },
    });
    for (const outcome of ['skipped', 'missed'] as const) {
      const command = dose();
      state = mutate(state, {
        ...command,
        data: {
          ...command.data,
          outcome,
          regimenId,
          batchId: null,
          deductStock: false,
        },
      });
    }
    const corrected = dose();
    state = mutate(state, corrected);
    state = mutate(state, {
      type: 'dose.void',
      id: corrected.id,
      reason: 'Recorded twice',
      returnStock: true,
    });
    expect(takenNames(medicationCard(state, everything, english, now))).toEqual(
      [],
    );
    expect(
      medicationCardText(
        medicationCard(state, everything, english, now),
        english,
      ),
    ).toContain('No doses recorded in this period.');
  });

  it('applies the period by calendar day, newest first', () => {
    const { state: initial, dose } = fixture();
    let state = initial;
    for (const age of [6, 0, 7]) {
      const command = dose(age + 1);
      state = mutate(state, {
        ...command,
        data: {
          ...command.data,
          at: daysAgo(age),
          batchId: null,
          deductStock: false,
        },
      });
    }
    const amounts = (days: number) =>
      medicationCard(
        state,
        { ...everything, days },
        english,
        now,
      ).taken!.days.flatMap((day) => day.doses.map((item) => item.amount));
    expect(amounts(7)).toEqual(['1 tablet', '7 tablets']);
    expect(amounts(30)).toEqual(['1 tablet', '7 tablets', '8 tablets']);
  });

  it('shows unknown strength and expiry problems', () => {
    const { state: initial } = fixture();
    const { state } = addMedicine(
      initial,
      {
        name: 'Aged medicine',
        ingredients: [
          { name: 'Paracetamol', amount: null, unit: 'mg', per: 1 },
        ],
        labelChecked: false,
      },
      [
        { quantity: 4, expiresOn: '2020-01-01' },
        { quantity: 1, expiresOn: null },
      ],
    );
    const card = medicationCard(state, everything, english, now);
    expect(card.home![0]).toMatchObject({
      strengths: ['Paracetamol, strength not recorded'],
      checked: false,
      amount: '5 tablets',
      warnings: ['4 tablets expired', 'Expiry not recorded for 1 tablet'],
    });
  });

  it('leaves out empty and archived stock but keeps an unknown quantity', () => {
    let { state, medicineId } = fixture();
    state = mutate(state, {
      type: 'medicine.archive',
      id: medicineId,
      archived: true,
    });
    ({ state } = addMedicine(state, { name: 'Empty pack' }, [
      { quantity: 0, expiresOn: null },
    ]));
    ({ state } = addMedicine(state, { name: 'No batch' }, []));
    expect(
      medicationCard(state, everything, english, now).home!.map((item) => [
        item.name,
        item.amount,
      ]),
    ).toEqual([['No batch', 'Quantity not recorded']]);
  });

  it('includes only the chosen sections and marks sample data', () => {
    const state = createDemo(randomUUID, english, now);
    const home = medicationCard(
      state,
      { ...everything, taken: false },
      english,
      now,
    );
    expect(home.taken).toBeNull();
    const text = medicationCardText(home, english);
    expect(text).toContain('SAMPLE DATA');
    expect(text).not.toContain('TAKEN');
    expect(text).toContain('CURRENT PLAN');
    const taken = medicationCard(
      state,
      { ...everything, plan: false },
      english,
      now,
    );
    expect(taken.plan).toBeNull();
    expect(medicationCardText(taken, english)).not.toContain('CURRENT PLAN');
    expect(
      medicationCard(state, { ...everything, home: false }, english, now).home,
    ).toBeNull();
  });
});

const chinese = localizer('zh-CN');

/** Adds a plan for a new medicine without stock. */
function addPlan(
  state: State,
  name: string,
  data: Partial<Regimen> = {},
  medicine: Partial<typeof medicineInput> = {},
) {
  const added = addMedicine(state, { ...medicine, name }, []);
  const planId = randomUUID();
  return {
    planId,
    medicineId: added.medicineId,
    state: mutate(added.state, {
      type: 'regimen.add',
      id: planId,
      data: {
        medicineId: added.medicineId,
        amount: 1,
        unit: 'tablet',
        instructions: 'With water',
        kind: 'scheduled',
        times: ['20:00', '08:00'],
        startOn: '2026-11-01',
        endOn: null,
        source: 'user',
        episodeId: null,
        ...data,
      },
    }),
  };
}
function changePlan(
  state: State,
  planId: string,
  data: Partial<Regimen>,
  at = now,
) {
  const plan = state.regimens.find((item) => item.id === planId)!;
  return mutate(
    state,
    {
      type: 'regimen.change',
      id: randomUUID(),
      replaces: planId,
      seen: plan.updatedAt,
      started: true,
      data: {
        medicineId: plan.medicineId,
        amount: plan.amount,
        unit: plan.unit,
        instructions: plan.instructions,
        kind: plan.kind,
        times: plan.times,
        startOn: plan.startOn,
        endOn: plan.endOn,
        source: plan.source,
        episodeId: plan.episodeId,
        ...data,
      },
    },
    at,
  );
}
const setStatus = (state: State, id: string, status: Regimen['status']) =>
  mutate(state, { type: 'regimen.status', id, status });
const planCard = (state: State, at = now, i18n = english) =>
  medicationCard(state, everything, i18n, at).plan!;

describe('current plan on the medication card', () => {
  const { state: empty } = fixture();

  it('shows amount, times, instructions, dates and source', () => {
    const { state, medicineId } = addPlan(empty, 'Planned', {
      endOn: '2026-11-30',
      source: 'clinician',
    });
    const card = medicationCard(state, everything, english, now);
    expect(card.plan).toEqual({
      detail:
        'As of 9 Nov 2026. What was planned, not a record of doses taken.',
      plans: [
        {
          id: medicineId,
          name: 'Planned',
          genericName: 'Example generic',
          strengths: ['Paracetamol, 500 mg per tablet'],
          checked: true,
          amount: '1 tablet',
          labels: [],
          times: '08:00, 20:00',
          instructions: 'With water',
          dates: 'Since 1 Nov 2026, until 30 Nov 2026',
          source: 'Clinician provided',
          upcoming: null,
        },
      ],
    });
    expect(medicationCardText(card, english)).toContain(
      [
        'CURRENT PLAN',
        'As of 9 Nov 2026. What was planned, not a record of doses taken.',
        'Planned (Example generic) · Paracetamol, 500 mg per tablet · 1 tablet · 08:00, 20:00',
        'With water',
        'Since 1 Nov 2026, until 30 Nov 2026 · Clinician provided',
      ].join('\n'),
    );
  });

  it('never shows a plan as taken, or a dose as planned', () => {
    const { state: planned } = addPlan(empty, 'Only planned');
    const { state: stocked, dose } = fixture();
    const card = medicationCard(planned, everything, english, now);
    expect(takenNames(card)).toEqual([]);
    const taken = medicationCard(
      mutate(stocked, dose()),
      everything,
      english,
      now,
    );
    expect(takenNames(taken)).toEqual(['Example medicine']);
    expect(taken.plan!.plans).toEqual([]);
    expect(medicationCardText(taken, english)).toContain(
      'No current plan recorded. The records may be incomplete.',
    );
    expect(medicationCardText(taken, chinese)).toContain(
      '未记录当前计划。记录可能不完整。',
    );
  });

  it('leaves out finished and ended plans, and keeps the last day', () => {
    let { state, planId } = addPlan(empty, 'Completed');
    state = setStatus(state, planId, 'completed');
    ({ state, planId } = addPlan(state, 'Discontinued'));
    state = setStatus(state, planId, 'discontinued');
    ({ state } = addPlan(state, 'Ended', { endOn: '2026-11-08' }));
    ({ state } = addPlan(state, 'Last day', { endOn: '2026-11-09' }));
    expect(planCard(state).plans.map((plan) => plan.name)).toEqual([
      'Last day',
    ]);
  });

  it('labels paused plans and plans that have not started, after those in use', () => {
    let { state, planId } = addPlan(empty, 'A paused');
    state = setStatus(state, planId, 'paused');
    ({ state } = addPlan(state, 'A later', {
      startOn: '2026-11-20',
      endOn: '2026-11-30',
    }));
    ({ state } = addPlan(state, 'Z in use'));
    ({ state } = addPlan(state, 'B in use', { kind: 'as-needed', times: [] }));
    expect(
      planCard(state).plans.map(({ name, labels, times, dates }) => ({
        name,
        labels,
        times,
        dates,
      })),
    ).toEqual([
      {
        name: 'B in use',
        labels: [],
        times: 'As needed',
        dates: 'Since 1 Nov 2026',
      },
      {
        name: 'Z in use',
        labels: [],
        times: '08:00, 20:00',
        dates: 'Since 1 Nov 2026',
      },
      {
        name: 'A paused',
        labels: ['Paused'],
        times: '08:00, 20:00',
        dates: 'Since 1 Nov 2026',
      },
      {
        name: 'A later',
        labels: ['Starts 20 Nov 2026'],
        times: '08:00, 20:00',
        dates: 'Until 30 Nov 2026',
      },
    ]);
    const text = medicationCardText(
      medicationCard(state, everything, chinese, now),
      chinese,
    );
    expect(text).toContain('当前计划\n截至2026年11月9日的用药计划');
    expect(text).toContain('1 片 · 08:00、20:00 · 已暂停');
    expect(text).toContain('1 片 · 08:00、20:00 · 2026年11月20日开始');
  });

  it('announces a planned change without showing the day before it as an end', () => {
    const { state: initial, planId } = addPlan(empty, 'Changing');
    const state = changePlan(initial, planId, {
      amount: 2,
      times: ['09:00'],
      instructions: 'After food',
      source: 'clinician',
      startOn: '2026-11-20',
      endOn: '2026-12-01',
    });
    const [plan, ...others] = planCard(state).plans;
    expect(others).toEqual([]);
    expect(plan).toMatchObject({
      amount: '1 tablet',
      dates: 'Since 1 Nov 2026',
      upcoming: {
        plan: 'From 20 Nov 2026: 2 tablets, 09:00',
        details: ['After food', 'Until 1 Dec 2026', 'Clinician provided'],
      },
    });
    const text = medicationCardText(
      medicationCard(state, everything, chinese, now),
      chinese,
    );
    expect(text).toContain('自2026年11月1日起 · 本人填写');
    expect(text).toContain(
      '2026年11月20日起：2 片，09:00\nAfter food\n2026年12月1日结束\n医生提供',
    );
    expect(text).not.toContain('11月19日');
  });

  it('shows the end of a plan that ends before its change starts', () => {
    const { state: initial, planId } = addPlan(empty, 'With a gap', {
      endOn: '2026-11-12',
    });
    const state = changePlan(initial, planId, {
      kind: 'as-needed',
      times: [],
      startOn: '2026-11-20',
      endOn: null,
    });
    expect(planCard(state).plans).toMatchObject([
      {
        dates: 'Since 1 Nov 2026, until 12 Nov 2026',
        upcoming: {
          plan: 'From 20 Nov 2026: 1 tablet, as needed',
          details: [],
        },
      },
    ]);
    expect(planCard(state, '2026-11-15T12:00:00.000Z').plans).toMatchObject([
      { labels: ['Starts 20 Nov 2026'], times: 'As needed', upcoming: null },
    ]);
  });

  describe.each(['Asia/Singapore', 'America/Los_Angeles'])(
    'when a change starts tomorrow in %s',
    (zone) => {
      withZone(zone);

      it('follows the date of the person', () => {
        const { state: initial, planId } = addPlan(empty, 'Changing');
        const noon = new Date(2026, 10, 9, 12).toISOString();
        const state = changePlan(
          initial,
          planId,
          { amount: 2, startOn: '2026-11-10' },
          noon,
        );
        expect(
          planCard(state, new Date(2026, 10, 9, 23, 59).toISOString()),
        ).toMatchObject({
          detail: expect.stringContaining('As of 9 Nov 2026.'),
          plans: [
            {
              amount: '1 tablet',
              dates: 'Since 1 Nov 2026',
              upcoming: {
                plan: 'From 10 Nov 2026: 2 tablets, 08:00, 20:00',
              },
            },
          ],
        });
        expect(
          planCard(state, new Date(2026, 10, 10, 0, 0).toISOString()),
        ).toMatchObject({
          detail: expect.stringContaining('As of 10 Nov 2026.'),
          plans: [
            {
              amount: '2 tablets',
              dates: 'Since 10 Nov 2026, plan started 1 Nov 2026',
              upcoming: null,
            },
          ],
        });
      });
    },
  );
});

describe('medicines with an unchecked strength', () => {
  const { state: empty } = fixture();
  const unchecked = { labelChecked: false };
  const summaryOf = (state: State, options = everything) =>
    medicationCard(state, options, english, now).unverified;
  const saveMedicine = (
    state: State,
    id: string,
    data: Partial<typeof medicineInput>,
  ) =>
    mutate(state, {
      type: 'medicine.save',
      id,
      data: { ...medicineInput, ...data },
    });

  it('counts them once at the top, and lists them only when asked', () => {
    let { state } = addPlan(empty, 'Zinc', {}, unchecked);
    ({ state } = addPlan(state, 'Aspirin', {}, unchecked));
    ({ state } = addPlan(state, 'Checked'));
    const card = medicationCard(state, everything, english, now);
    // Each one is in the plan and at home.
    const summary =
      'The strengths of 2 medicines were not checked against the package.';
    expect(card.unverified).toMatchObject({ summary, listed: false });
    const short = medicationCardText(card, english);
    expect(short.match(/checked/g)).toHaveLength(1);
    expect(short).not.toMatch(/unverified/i);

    const listed = { ...everything, unverified: true };
    const text = medicationCardText(
      medicationCard(state, listed, english, now),
      english,
    );
    expect(text).toContain(`${summary} Listed at the end.`);
    expect(text.split('UNVERIFIED STRENGTHS\n')[1]).toBe(
      [
        'Compare the strengths on this card with the packages.',
        'Aspirin (Example generic) · Paracetamol, 500 mg per tablet',
        'Zinc (Example generic) · Paracetamol, 500 mg per tablet',
      ].join('\n'),
    );
    const translated = medicationCardText(
      medicationCard(state, listed, chinese, now),
      chinese,
    );
    expect(translated).toContain('有 2 种药的含量未与药盒核对。名单附后。');
    expect(translated).toContain(
      '含量未核对的药\n请对照药盒，核对卡上的含量。',
    );
  });

  it('says nothing when every strength on the card was checked', () => {
    let { state } = addPlan(empty, 'Checked');
    expect(summaryOf(state, { ...everything, unverified: true })).toBeNull();
    // A medicine that the chosen sections leave out does not count.
    ({ state } = addPlan(state, 'Unchecked', {}, unchecked));
    expect(summaryOf(state)?.summary).toBe(
      'The strength of 1 medicine was not checked against the package.',
    );
    expect(
      summaryOf(state, { ...everything, plan: false, home: false }),
    ).toBeNull();
  });

  it('counts a strength that only a planned change brings', () => {
    const onlyPlan = { ...everything, taken: false, home: false };
    const { state: checked, planId, medicineId } = addPlan(empty, 'New pack');
    expect(summaryOf(checked, onlyPlan)).toBeNull();
    // The strength of the new label, or the old one that is no longer checked.
    for (const amount of [250, 500]) {
      const strength = `Paracetamol, ${amount} mg per tablet`;
      const state = changePlan(
        saveMedicine(checked, medicineId, {
          ...unchecked,
          name: 'New pack',
          ingredients: [{ name: 'Paracetamol', amount, unit: 'mg', per: 1 }],
        }),
        planId,
        { amount: 2, startOn: '2026-11-20' },
      );
      const card = medicationCard(state, onlyPlan, english, now);
      expect(card.plan!.plans).toMatchObject([
        {
          strengths: ['Paracetamol, 500 mg per tablet'],
          upcoming: { details: amount === 500 ? [] : [strength] },
        },
      ]);
      expect(card.unverified!.medicines).toMatchObject([
        { name: 'New pack', strengths: [strength] },
      ]);
    }
  });

  it('follows a later check of the same strength, but not of another one', () => {
    const { state: initial, medicineId, dose } = fixture();
    const name = 'Example medicine';
    const recorded = mutate(
      saveMedicine(initial, medicineId, { ...unchecked, name }),
      dose(),
    );
    const taken = { ...everything, plan: false, home: false };
    expect(summaryOf(recorded, taken)?.medicines).toHaveLength(1);
    // The dose keeps the label of its day, and nobody can check that one again.
    expect(
      summaryOf(saveMedicine(recorded, medicineId, { name }), taken),
    ).toBeNull();
    const other = saveMedicine(recorded, medicineId, {
      name,
      ingredients: [{ name: 'Paracetamol', amount: 250, unit: 'mg', per: 1 }],
    });
    expect(summaryOf(other)?.medicines).toMatchObject([
      { strengths: ['Paracetamol, 500 mg per tablet'] },
    ]);
    // One medicine with two unchecked strengths stays one entry.
    const both = saveMedicine(recorded, medicineId, {
      ...unchecked,
      name,
      ingredients: [{ name: 'Paracetamol', amount: 250, unit: 'mg', per: 1 }],
    });
    expect(summaryOf(both)?.medicines).toMatchObject([
      {
        strengths: [
          'Paracetamol, 500 mg per tablet',
          'Paracetamol, 250 mg per tablet',
        ],
      },
    ]);
  });
});

describe('image PDF', () => {
  it('writes an offset table that points at every object', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0x0a, 0xff, 0xd9]);
    const page = { jpeg, pixelWidth: 3, pixelHeight: 6, width: 1, height: 2 };
    const file = Buffer.from(imagePdf([page, page], '用药卡 (A)')).toString(
      'latin1',
    );
    const start = Number(/startxref\n(\d+)\n%%EOF/.exec(file)![1]);
    expect(file.slice(start, start + 4)).toBe('xref');
    const offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)];
    expect(offsets).toHaveLength(9);
    offsets.forEach((match, index) =>
      expect(file.slice(Number(match[1]))).toMatch(
        new RegExp(`^${index + 1} 0 obj`),
      ),
    );
    expect(file).toContain('/Count 2');
    expect(file).toContain('/Title <feff7528836f53610020002800410029>');
  });
});
