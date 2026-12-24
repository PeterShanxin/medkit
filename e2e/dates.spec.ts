import { expect, test, type Page } from '@playwright/test';

async function addMedicine(page: Page, expiry: string) {
  await page
    .getByRole('button', { name: 'Add your first medicine', exact: true })
    .click();
  await page
    .getByLabel('Medicine name', { exact: true })
    .fill('Example tablets');
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill('20');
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
});
