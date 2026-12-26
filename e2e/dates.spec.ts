import { expect, test, type Page } from '@playwright/test';

async function addMedicine(page: Page, expiry: string, quantity = '20') {
  await page
    .getByRole('button', { name: 'Add your first medicine', exact: true })
    .click();
  await page
    .getByLabel('Medicine name', { exact: true })
    .fill('Example tablets');
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill(quantity);
  await page.getByLabel('Expiry date (optional)', { exact: true }).fill(expiry);
  await page
    .getByRole('button', { name: 'Add to cabinet', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Add to cabinet', exact: true }),
  ).toBeHidden();
}
const openMedicine = async (page: Page) => {
  await page.getByRole('link', { name: 'Cabinet', exact: true }).click();
  await page
    .getByRole('button', { name: 'Open Example tablets', exact: true })
    .click();
};

test('backdated dose does not automatically select a later acquisition', async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  await page.clock.setFixedTime(new Date(2026, 11, 26, 10));
  await page.goto('/');
  await addMedicine(page, '2027-06-30', '10');
  await openMedicine(page);
  await button('Edit batch 1').click();
  await page.getByLabel('Acquisition date (optional)').fill('2026-12-01');
  await button('Save batch').click();
  await expect(button('Save batch')).toBeHidden();
  await button('Add batch').click();
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill('10');
  await page.getByLabel('Expiry date (optional)').fill('2027-01-31');
  await expect(page.getByLabel('Acquisition date (optional)')).toHaveValue(
    '2026-12-26',
  );
  await button('Add batch').last().click();
  await expect(button('Edit batch 2')).toBeVisible();

  await button('Record a dose').click();
  await page.getByLabel('Amount (tablet)', { exact: true }).fill('1');
  await page.getByLabel('When (local time)').fill('2026-12-25T20:00');
  await button('Confirm dose taken').click();
  await expect(button('Confirm dose taken')).toBeHidden();
  await page.reload();
  await expect(page.getByText(/^(9|10) tablet$/)).toHaveText([
    '9 tablet',
    '10 tablet',
  ]);
});

test('a correction keeps the chosen batch after switching back from void', async ({
  page,
}) => {
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: true });
  await page.clock.setFixedTime(new Date(2026, 11, 26, 10));
  await page.goto('/');
  await addMedicine(page, '2027-01-31', '10');
  await openMedicine(page);
  await button('Add batch').click();
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill('10');
  await page.getByLabel('Acquisition date (optional)').fill('2026-12-01');
  await page.getByLabel('Storage location').fill('Travel case');
  await button('Add batch').last().click();
  await expect(button('Edit batch 2')).toBeVisible();
  await button('Record a dose').click();
  await page.getByLabel('Amount (tablet)', { exact: true }).fill('1');
  await button('Confirm dose taken').click();
  await button('Fix').click();
  await button(/^Inventory batch:/).click();
  await button(/^Travel case/).click();
  await button('Correction: Edit details').click();
  await button('Void record').click();
  await button('Correction: Void record').click();
  await button('Edit details').click();
  await page.getByLabel('When (local time)').fill('2026-12-25T20:00');
  await button('Save correction').click();
  await expect(button('Save correction')).toBeHidden();
  await page.reload();
  await expect(page.getByText(/^(9|10) tablet$/)).toHaveText([
    '10 tablet',
    '9 tablet',
  ]);
});

test('a backdated dose keeps a later stock count intact', async ({ page }) => {
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  await page.clock.setFixedTime(new Date(2026, 11, 25, 20));
  await page.goto('/');
  await addMedicine(page, '2026-12-25', '10');
  await openMedicine(page);
  await button('Adjust batch 1').click();
  await page.getByLabel('Actual quantity (tablet)').fill('9');
  await page.getByLabel('Reason', { exact: true }).fill('Counted again');
  await button('Update stock').click();
  await expect(button('Update stock')).toBeHidden();

  await page.clock.setFixedTime(new Date(2026, 11, 26, 10));
  await button('Record a dose').click();
  await page.getByLabel('Amount (tablet)', { exact: true }).fill('1');
  const at = page.getByLabel('When (local time)');
  const deduct = page.getByRole('checkbox', { name: /^Deduct this amount/ });
  await at.fill('2026-12-25T21:00');
  await expect(deduct).toBeChecked();
  await at.fill('2026-12-25T19:00');
  await button('Confirm dose taken').click();
  await expect(button('Confirm dose taken')).toBeHidden();
  await page.reload();
  await expect(page.getByText(/^[89] tablet$/).last()).toHaveText('9 tablet');
});

test('a batch with no acquisition date is available through its expiry day', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 26, 10));
  await page.goto('/');
  await addMedicine(page, '2026-12-25');
  await openMedicine(page);
  await page.getByRole('button', { name: 'Record a dose' }).click();
  const at = page.getByLabel('When (local time)');
  const batch = page.getByRole('button', { name: /^Inventory batch:/ });
  await expect(batch).toContainText('No batch');
  await at.fill('2026-12-25T23:59');
  await expect(batch).toContainText('expires 2026-12-25');
  await at.fill('2026-12-26T00:00');
  await expect(batch).toContainText('No batch');
});

test.describe('in Singapore', () => {
  test.use({ timezoneId: 'Asia/Singapore' });
  test('a page left open over midnight shows the new day', async ({ page }) => {
    // 23 December, 23:58.
    await page.clock.install({ time: new Date('2026-12-23T15:58:00Z') });
    await page.goto('/');
    await addMedicine(page, '2026-12-23');
    await openMedicine(page);
    await expect(page.getByText('In cabinet', { exact: true })).toBeVisible();
    await expect(page.getByText('Expired', { exact: true })).toBeHidden();
    await page.clock.fastForward('03:00');
    await expect(page.getByText('Expired', { exact: true })).toBeVisible();
    await expect(page.getByText('In cabinet', { exact: true })).toBeHidden();
  });
  test('typed text stays when the day changes, and tomorrow is refused', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-12-23T15:58:00Z') });
    await page.goto('/');
    await addMedicine(page, '2099-01-01');
    await openMedicine(page);
    await page.getByRole('button', { name: 'Add batch', exact: true }).click();
    const quantity = page.getByLabel('Quantity (tablet)', { exact: true });
    const acquired = page.getByLabel('Acquisition date (optional)', {
      exact: true,
    });
    const save = page
      .getByRole('button', { name: 'Add batch', exact: true })
      .last();
    await expect(acquired).toHaveValue('2026-12-23');
    await quantity.fill('5');
    await acquired.fill('2026-12-24');
    await save.click();
    await expect(
      page.getByText('The acquisition date cannot be in the future.'),
    ).toBeVisible();
    await page.clock.fastForward('03:00');
    await expect(quantity).toHaveValue('5');
    await expect(acquired).toHaveValue('2026-12-24');
    await save.click();
    await expect(
      page.getByRole('button', { name: 'Adjust batch 2' }),
    ).toBeVisible();
  });
});

test('a flight to another time zone changes the date of an open page', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can move an open page.');
  const device = await page.context().newCDPSession(page);
  const land = (timezoneId: string) =>
    device.send('Emulation.setTimezoneOverride', { timezoneId });
  await land('Asia/Singapore');
  await page.clock.install({ time: new Date('2026-12-23T23:30:00Z') });
  await page.goto('/');
  await addMedicine(page, '2026-12-23');
  await openMedicine(page);
  await expect(page.getByText('Expired', { exact: true })).toBeVisible();
  const add = page.getByRole('button', { name: 'Add batch', exact: true });
  await add.click();
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill('3');
  await add.last().click();
  await expect(
    page.getByRole('button', { name: 'Adjust batch 2' }),
  ).toBeVisible();
  await land('America/Los_Angeles');
  await page.clock.fastForward('01:00');
  await expect(page.getByText('Expired', { exact: true })).toBeHidden();
  // The second batch was acquired on 24 December, which is tomorrow here.
  await page.getByRole('button', { name: 'Edit batch 2', exact: true }).click();
  await expect(
    page.getByLabel('Acquisition date (optional)', { exact: true }),
  ).toHaveValue('2026-12-24');
  await page
    .getByLabel('Storage location', { exact: true })
    .fill('Travel case');
  await page.getByRole('button', { name: 'Save batch', exact: true }).click();
  await expect(page.getByText('Travel case', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Record a dose' }).click();
  const batch = page.getByRole('button', { name: /^Inventory batch:/ });
  await expect(batch).toContainText('20 tablet');
  await batch.click();
  await page.getByRole('button', { name: /^Travel case/ }).click();
  await page.getByLabel('When (local time)').fill('2026-12-22T10:00');
  await expect(batch).toContainText('Travel case');
  await expect(
    page.getByText(
      'This batch was acquired after the dose. Check the batch or date.',
    ),
  ).toBeVisible();
});
