import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });
const morning = new Date(2026, 11, 26, 9, 0);

/** One medicine with a daily plan of one tablet, on the Plans page. */
async function addPlan(
  page: Page,
  {
    strength,
    time,
    start = '2026-12-01',
  }: {
    strength?: string;
    time?: string;
    start?: string;
  } = {},
) {
  await page.goto('/');
  await button(page, 'Add your first medicine').click();
  await page
    .getByLabel('Medicine name', { exact: true })
    .fill('Example tablets');
  await page.getByLabel('Ingredient 1', { exact: true }).fill('Example');
  if (strength)
    await page.getByLabel('Strength 1', { exact: true }).fill(strength);
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill('20');
  await button(page, 'Add to cabinet').click();
  await expect(button(page, 'Add to cabinet')).toBeHidden();
  await page.getByRole('link', { name: 'Plans', exact: true }).click();
  await button(page, 'Add plan').click();
  await page.getByLabel('Planned amount (tablet)', { exact: true }).fill('1');
  await button(page, 'Scheduled').click();
  if (time) await page.getByLabel('Time 1', { exact: true }).fill(time);
  await page
    .getByLabel('Instructions', { exact: true })
    .fill('Synthetic instruction');
  await page.getByLabel('Start date', { exact: true }).fill(start);
  await button(page, 'Save plan').click();
  await expect(button(page, 'Change plan')).toBeVisible();
}

async function reviewChange(
  page: Page,
  { amount, from }: { amount: string; from?: string },
) {
  await button(page, 'Change plan').click();
  await page
    .getByLabel('Planned amount (tablet)', { exact: true })
    .fill(amount);
  if (from)
    await page.getByLabel('Change starts on', { exact: true }).fill(from);
  await button(page, 'Review changes').click();
  await expect(
    page.getByRole('heading', { name: 'Check the change', exact: true }),
  ).toBeVisible();
}

const save = async (page: Page) => {
  await button(page, 'Save change').click();
  await expect(button(page, 'Save change')).toBeHidden();
};
const cardText = async (page: Page) => {
  await page.goto('/card');
  const card = page.getByRole('img', { name: /^Medication card/ });
  await expect(card).toBeVisible();
  return (await card.getAttribute('aria-label'))!;
};
const inDialog = (page: Page) => page.getByRole('dialog');

test('planned time preserves the selected dose day', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 26, 10));
  await addPlan(page);
  await button(page, 'Record dose').click();
  const at = page.getByLabel('When (local time)', { exact: true });
  await at.fill('2026-12-25T10:00');
  await button(page, 'Planned time: 08:00').click();
  await expect(at).toHaveValue('2026-12-25T08:00');
  await button(page, 'Confirm dose taken').click();
  await expect(inDialog(page)).toBeHidden();
  await expect(page.getByText(/^Recorded today: /)).toBeHidden();
});

test('a correction keeps an explicit deduction when the batch returns', async ({
  page,
}) => {
  await page.clock.setFixedTime(morning);
  await addPlan(page);
  await button(page, 'Record dose').click();
  await button(page, 'Dose outcome: Taken').click();
  await button(page, 'Missed').click();
  await button(page, 'Record missed dose').click();
  await expect(inDialog(page)).toBeHidden();
  await page.getByRole('link', { name: 'Cabinet', exact: true }).click();
  await button(page, 'Open Example tablets').click();
  await button(page, 'Edit batch 1').click();
  await page.getByLabel('Acquisition date (optional)').fill('2026-12-26');
  await button(page, 'Save batch').click();
  await expect(inDialog(page)).toBeHidden();
  await button(page, 'Adjust batch 1').click();
  await page.getByLabel('Actual quantity (tablet)').fill('7');
  await page.getByLabel('Reason', { exact: true }).fill('Counted again');
  await button(page, 'Update stock').click();
  await expect(inDialog(page)).toBeHidden();

  await button(page, 'Correct record').click();
  await button(page, 'Dose outcome: Missed').click();
  await button(page, 'Taken').click();
  const deduct = page.getByRole('checkbox', { name: /^Deduct this amount/ });
  await expect(deduct).not.toBeChecked();
  await deduct.click();
  await expect(deduct).toBeChecked();
  const at = page.getByLabel('When (local time)');
  await at.fill('2026-12-25T09:00');
  await expect(deduct).toBeHidden();
  await at.fill('2026-12-26T09:00');
  await button(page, 'Save correction').click();
  await expect(inDialog(page)).toBeHidden();
  await page.reload();
  await expect(page.getByText(/^[67] tablet$/).last()).toHaveText('6 tablet');
});

test('a paused plan offers no shortcuts, even for an earlier day', async ({
  page,
}) => {
  await page.clock.setFixedTime(morning);
  await addPlan(page);
  await button(page, 'Pause').click();
  await button(page, 'Confirm status').click();
  await expect(button(page, 'Resume')).toBeVisible();
  await button(page, 'Record dose').click();
  const shortcut = button(page, /^Planned time:/);
  await expect(shortcut).toBeHidden();
  await page.getByLabel('When (local time)').fill('2026-12-25T10:00');
  await expect(shortcut).toBeHidden();
});

test.describe('when the clocks change in New York', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('a shortcut keeps the first 01:30 when saved after the second', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-11-01T06:29:00Z'));
    await addPlan(page, { time: '01:30', start: '2026-10-01' });
    await button(page, 'Record dose').click();
    const shortcut = button(page, 'Planned time: 01:30');
    await expect(shortcut).toBeVisible();
    await shortcut.click();
    await expect(page.getByLabel('When (local time)')).toHaveValue(
      '2026-11-01T01:30',
    );
    await page.clock.setFixedTime(new Date('2026-11-01T06:31:00Z'));
    await button(page, 'Confirm dose taken').click();
    await expect(inDialog(page)).toBeHidden();

    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    const download = page.waitForEvent('download');
    await button(page, 'Export all records').click();
    const file = await download;
    const content = await readFile(await file.path(), 'utf8');
    expect(JSON.parse(content).state.doses[0].at).toBe(
      '2026-11-01T05:30:00.000Z',
    );
  });

  test('shortcuts follow the schedule and skip missing local times', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-26T15:00:00Z'));
    await addPlan(page);
    await button(page, 'Change plan').click();
    await page.getByLabel('Time 1', { exact: true }).fill('02:30');
    await button(page, 'Review changes').click();
    await save(page);

    await page.clock.setFixedTime(new Date('2027-03-15T04:05:00Z'));
    await button(page, 'Record dose').click();
    const at = page.getByLabel('When (local time)', { exact: true });
    const shortcut = button(page, 'Planned time: 02:30');
    await expect(shortcut).toBeHidden();
    await at.fill('2027-03-13T12:00');
    await expect(shortcut).toBeVisible();
    await at.fill('2027-03-14T12:00');
    await expect(shortcut).toBeHidden();
    await at.fill('2026-12-25T12:00');
    await expect(button(page, 'Planned time: 08:00')).toBeVisible();
    await expect(shortcut).toBeHidden();
    await at.clear();
    await expect(button(page, /^Planned time:/)).toBeHidden();
  });
});

test('backdating across a formulation change requires review', async ({
  page,
}) => {
  await page.clock.setFixedTime(morning);
  await addPlan(page, { strength: '500' });
  await page.getByRole('link', { name: 'Cabinet', exact: true }).click();
  await button(page, 'Open Example tablets').click();
  await button(page, 'Edit medicine').click();
  const medicine = page.url();
  await page.getByLabel('Strength 1', { exact: true }).fill('650');
  await button(page, 'Save medicine').click();
  await expect(button(page, 'Save medicine')).toBeHidden();
  await page.getByRole('link', { name: 'Plans', exact: true }).click();
  await reviewChange(page, { amount: '2' });
  await save(page);

  await button(page, 'Record dose').click();
  await page
    .getByLabel('When (local time)', { exact: true })
    .fill('2026-12-25T20:00');
  await expect(page.getByLabel('Amount (tablet)', { exact: true })).toHaveValue(
    '1',
  );
  await button(page, 'Confirm dose taken').click();
  await expect
    .soft(
      page.getByText(/^The formulation changed after this plan was created/),
    )
    .toBeVisible();
  await page.goto(medicine);
  await expect
    .soft(page.getByText('20 tablet', { exact: true }).last())
    .toBeVisible();
  await expect(
    page.getByText('No actual doses recorded for this medicine.'),
  ).toBeVisible();
});

test('a change from today keeps the dose of this morning and the earlier plan', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.setFixedTime(morning);
  await addPlan(page);
  await button(page, 'Record dose').click();
  await button(page, 'Confirm dose taken').click();
  await expect(page.getByText(/^Recorded today: /)).toBeVisible();

  await button(page, 'Change plan').click();
  await button(page, 'Review changes').click();
  await expect(page.getByText(/The plan has not changed/)).toBeVisible();
  // Instructions such as "with breakfast" may not fit another time.
  await page.getByLabel('Time 1', { exact: true }).fill('20:00');
  await button(page, 'Review changes').click();
  await expect(
    inDialog(page).getByText(/instructions stay the same/),
  ).toBeVisible();
  await button(page, 'Back').click();
  await page.getByLabel('Time 1', { exact: true }).fill('08:00');
  await page.getByLabel('Planned amount (tablet)', { exact: true }).fill('2');
  await button(page, 'Add another time').click();
  await page.getByLabel('Time 2', { exact: true }).fill('20:00');
  await button(page, 'Review changes').click();
  const dialog = inDialog(page);
  await expect(dialog.getByText('From today, Dec 26, 2026')).toBeVisible();
  await expect(dialog.getByText('1 tablet', { exact: true })).toBeVisible();
  await expect(dialog.getByText('2 tablet', { exact: true })).toBeVisible();
  await expect(dialog.getByText('08:00, 20:00', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/instructions stay the same/)).toBeVisible();
  // Going back keeps the answers.
  await button(page, 'Back').click();
  await expect(page.getByLabel('Time 2', { exact: true })).toHaveValue('20:00');
  await button(page, 'Review changes').click();
  await save(page);

  await expect(page.getByText(/^Plan change saved: /)).toBeVisible();
  await expect(page.getByText('2 tablet · 08:00, 20:00')).toBeVisible();
  // Without this, the dose of this morning would be recorded twice.
  await expect(
    page.getByText('Recorded today: 9:00 AM (1 tablet)'),
  ).toBeVisible();
  await button(page, 'Earlier versions (1)').click();
  await expect(page.getByText('Dec 1, 2026 to Dec 25, 2026')).toBeVisible();
  await expect(page.getByText('1 tablet · 08:00')).toBeVisible();

  const [plan, taken] = (await cardText(page)).split('\nTAKEN');
  expect(plan).toContain('CURRENT PLAN');
  expect(plan).toContain('As of 26 Dec 2026\n');
  expect(plan).toMatch(/2 tablets · 08:00, 20:00/);
  expect(plan).toContain('Since 26 Dec 2026, plan started 1 Dec 2026');
  expect(taken).toMatch(/1 tablet · 09:00/);
  expect(taken).not.toContain('2 tablets');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test('a planned change can be edited, starts at midnight, and can be cancelled', async ({
  page,
}) => {
  await page.clock.setFixedTime(morning);
  await addPlan(page);
  await reviewChange(page, { amount: '2', from: '2026-12-28' });
  await save(page);
  await expect(
    page.getByText('From Dec 28, 2026', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('1 tablet · 08:00', { exact: true }),
  ).toBeVisible();
  // The day before the change is not the end of the plan.
  await expect(page.getByText(/Dec 27, 2026/)).toBeHidden();

  await button(page, 'Cancel change').click();
  await inDialog(page)
    .getByRole('button', { name: 'Cancel change', exact: true })
    .click();
  await expect(
    page.getByText('Example tablets: change from Dec 28, 2026 cancelled'),
  ).toBeVisible();
  await expect(
    page.getByText('From Dec 28, 2026', { exact: true }),
  ).toBeHidden();

  await reviewChange(page, { amount: '2', from: '2026-12-28' });
  await save(page);
  await button(page, 'Edit change').click();
  await page.getByLabel('Planned amount (tablet)', { exact: true }).fill('3');
  await page.getByLabel('Change starts on', { exact: true }).fill('2026-12-27');
  await button(page, 'Review changes').click();
  await expect(
    page.getByText(
      'This replaces the change planned from Dec 28, 2026: 2 tablet · 08:00.',
    ),
  ).toBeVisible();
  await save(page);
  expect(await cardText(page)).toContain('From 27 Dec 2026: 3 tablets, 08:00');

  await page.clock.setFixedTime(new Date(2026, 11, 27, 0, 5));
  await page.goto('/plans');
  await expect(
    page.getByText('3 tablet · 08:00', { exact: true }),
  ).toBeVisible();
  // A dose of the evening before belongs to the plan of that day.
  await button(page, 'Record dose').click();
  await expect(page.getByLabel('Amount (tablet)', { exact: true })).toHaveValue(
    '3',
  );
  await page
    .getByLabel('When (local time)', { exact: true })
    .fill('2026-12-26T23:50');
  await expect(
    page.getByText('Plan on that day: 1 tablet · 08:00'),
  ).toBeVisible();
  await expect(page.getByLabel('Amount (tablet)', { exact: true })).toHaveValue(
    '1',
  );
  await button(page, 'Confirm dose taken').click();
  await expect(button(page, 'Confirm dose taken')).toBeHidden();
  await expect(page.getByText(/^Recorded today: /)).toBeHidden();
});

test('a second tab cannot overwrite a changed or stopped plan', async ({
  page,
  context,
}) => {
  await addPlan(page);
  const other = await context.newPage();
  await other.goto('/plans');
  await reviewChange(other, { amount: '5' });
  await reviewChange(page, { amount: '2' });
  await save(page);
  await button(other, 'Save change').click();
  await expect(
    other.getByText(/This plan changed after you opened it/),
  ).toBeVisible();
  await button(other, 'Close dialog').click();
  await expect(
    other.getByText('2 tablet · 08:00', { exact: true }),
  ).toBeVisible();

  await reviewChange(other, { amount: '4' });
  await button(page, 'Discontinue').click();
  await button(page, 'Confirm status').click();
  await expect(page.getByText('discontinued', { exact: true })).toBeVisible();
  await button(other, 'Save change').click();
  await expect(
    other.getByText(/A finished plan stays in history|This plan changed/),
  ).toBeVisible();
  await button(other, 'Close dialog').click();
  await expect(other.getByText('4 tablet · 08:00')).toBeHidden();
  await expect(button(other, 'Change plan')).toBeHidden();
});

test('stopping a plan also stops its planned change', async ({ page }) => {
  await page.clock.setFixedTime(morning);
  await addPlan(page);
  await reviewChange(page, { amount: '2', from: '2026-12-28' });
  await save(page);
  await button(page, 'Discontinue').click();
  await expect(
    page.getByText('This also applies to the change from Dec 28, 2026.'),
  ).toBeVisible();
  await button(page, 'Confirm status').click();
  await expect(
    page.getByText('Example tablets: plan discontinued'),
  ).toBeVisible();
  await page.clock.setFixedTime(new Date(2026, 11, 29, 9, 0));
  await page.goto('/');
  await expect(page.getByText('2 tablet · 08:00')).toBeHidden();
  expect(await cardText(page)).toContain('No current plan recorded.');
});

test('a review that stays open over midnight does not save a date that has passed', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 26, 23, 58));
  await addPlan(page);
  await reviewChange(page, { amount: '2' });
  await page.clock.setFixedTime(new Date(2026, 11, 27, 0, 1));
  await button(page, 'Save change').click();
  await expect(
    page.getByText(/A change can start today or later/),
  ).toBeVisible();
  await button(page, 'Back').click();
  await page.getByLabel('Change starts on', { exact: true }).fill('2026-12-27');
  await button(page, 'Review changes').click();
  await save(page);
  await expect(
    page.getByText('2 tablet · 08:00', { exact: true }),
  ).toBeVisible();
});

test('a double tap neither skips the check of a change nor loses the answers', async ({
  page,
}) => {
  await addPlan(page);
  await button(page, 'Change plan').click();
  await page.getByLabel('Planned amount (tablet)', { exact: true }).fill('2');
  await button(page, 'Review changes').dblclick();
  await expect(
    page.getByRole('heading', { name: 'Check the change', exact: true }),
  ).toBeVisible();
  // The second tap lands where Save change appears, so wait for what it would do.
  await page.waitForTimeout(300);
  await expect(button(page, 'Save change')).toBeVisible();
  await expect(button(page, 'Back')).toBeEnabled();
  await button(page, 'Back').dblclick();
  await expect(
    page.getByLabel('Planned amount (tablet)', { exact: true }),
  ).toHaveValue('2');
});
