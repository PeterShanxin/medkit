import { expect, test, type Page } from '@playwright/test';
import { fixture } from '../tests/fixtures';

test.use({ serviceWorkers: 'block' });

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function connections(page: Page, local = true) {
  if (local) {
    await page.goto('/');
    await button(page, 'Add your first medicine').click();
    await page
      .getByLabel('Medicine name', { exact: true })
      .fill('Local tablets');
    await page.getByLabel('Ingredient 1', { exact: true }).fill('Example');
    await page.getByLabel('Strength 1', { exact: true }).fill('10');
    await page.getByLabel('Quantity (tablet)', { exact: true }).fill('5');
    await button(page, 'Add to cabinet').click();
    // The first-medicine button leaves once the medicine is saved.
    await expect(button(page, 'Add your first medicine')).toHaveCount(0);
  }
  const { state } = fixture();
  let signedIn = true;
  await page.context().route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    switch (path) {
      case '/api/session':
        if (signedIn)
          return route.fulfill({ json: { subject: state.profile.id } });
        return route.fulfill({ status: 401, json: {} });
      case '/api/records':
        return route.fulfill({ json: { state, version: 1 } });
      case '/api/logout':
        signedIn = false;
        return route.fulfill({ json: {} });
      case '/api/capabilities':
        return route.fulfill({ json: { connected: true } });
      case '/api/settings/ai-writes':
        return route.fulfill({ json: { directSave: true } });
      default:
        return route.fulfill({ json: [] });
    }
  });
  await page.goto('/connections');
  return () => signedIn;
}

async function openSignOut(page: Page) {
  await button(page, 'Sign out').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Sign out', exact: true });
  await expect(dialog).toBeVisible();
  const option = dialog.getByRole('checkbox', {
    name: 'Also delete local records on this device',
    exact: true,
  });
  await expect(option).not.toBeChecked();
  await expect(dialog.getByText('Deletion cannot be undone.')).toBeVisible();
  return { option, confirm: dialog.getByRole('button', { name: 'Sign out' }) };
}

async function expectLocalTablets(page: Page) {
  await expect(button(page, 'Connect')).toBeVisible();
  await page.goto('/cabinet');
  await expect(button(page, 'Open Local tablets')).toBeVisible();
}

test('cancel leaves the space connected and signing out keeps local records by default', async ({
  page,
}) => {
  const signedIn = await connections(page);
  const { option } = await openSignOut(page);
  await option.click();
  await button(page, 'Cancel').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(signedIn()).toBe(true);
  // The choice is not remembered.
  const { confirm } = await openSignOut(page);
  await confirm.click();
  await expectLocalTablets(page);
  expect(signedIn()).toBe(false);
});

test('opting in deletes local records in both tabs after sign-out', async ({
  page,
}) => {
  const signedIn = await connections(page);
  const other = await page.context().newPage();
  await other.goto('/');
  // The other tab shows the connected records, so it has nothing to start with.
  await expect(
    other.getByRole('link', { name: 'Cabinet', exact: true }),
  ).toBeVisible();
  await expect(button(other, 'Add your first medicine')).toHaveCount(0);
  const { option, confirm } = await openSignOut(page);
  await option.click();
  await expect(option).toBeChecked();
  await confirm.click();
  await expect(button(page, 'Connect')).toBeVisible();
  expect(signedIn()).toBe(false);
  // Without a reload.
  await expect(button(other, 'Add your first medicine')).toBeVisible();
  await page.goto('/');
  await expect(button(page, 'Add your first medicine')).toBeVisible();
});

test('a failed sign-out leaves local records intact', async ({ page }) => {
  const signedIn = await connections(page);
  await page.context().route('**/api/logout', (route) => route.abort());
  const { option, confirm } = await openSignOut(page);
  await option.click();
  await confirm.click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  expect(signedIn()).toBe(true);
  await page.context().unroute('**/api/logout');
  await button(page, 'Cancel').click();
  const again = await openSignOut(page);
  await again.confirm.click();
  await expectLocalTablets(page);
});

test('a failed deletion reports that sign-out succeeded and records remain', async ({
  page,
}) => {
  const signedIn = await connections(page);
  const { option, confirm } = await openSignOut(page);
  await option.click();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.transaction.db.name === 'medkit-personal')
        this.transaction.abort();
      return put.apply(this, args);
    };
  });
  await confirm.click();
  await expect(
    page.getByText(
      'You’re signed out. Your local records are still on this device.',
    ),
  ).toBeVisible();
  expect(signedIn()).toBe(false);
  await expectLocalTablets(page);
});

test('sign-out skips the question when only the connected space has records', async ({
  page,
}) => {
  const signedIn = await connections(page, false);
  await button(page, 'Sign out').click();
  await expect(button(page, 'Connect')).toBeVisible();
  expect(signedIn()).toBe(false);
});

test('signing out from the loading error keeps local records without asking', async ({
  page,
}) => {
  await page.route('**/api/records', (route) => route.abort());
  const signedIn = await connections(page);
  // Reopen with a selected account and no downloaded copy.
  await expect(
    page.getByText(/Your records could not be opened/),
  ).toBeVisible();
  await page.reload();
  await button(page, 'Sign out of connected space').click();
  await expectLocalTablets(page);
  expect(signedIn()).toBe(false);
});

test('unreadable local records do not prevent sign-out', async ({ page }) => {
  const signedIn = await connections(page);
  await expect(button(page, 'Sign out')).toBeVisible();
  await page.evaluate(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      if (name === 'medkit-personal') throw new Error('Unreadable');
      return open.call(this, name, version);
    };
  });
  await button(page, 'Sign out').click();
  await expect.poll(signedIn).toBe(false);
});
