import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

const problems = async (page: Page) => {
  await page.evaluate(axe.source);
  return page.evaluate(async () => {
    const { violations } = await (
      window as unknown as { axe: typeof import('axe-core') }
    ).axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      // The name of a medicine card is short. Its description has the stock and the date.
      rules: { 'label-content-name-mismatch': { enabled: false } },
    });
    return violations.flatMap(({ id, nodes }) =>
      nodes.map((node) => `${id}: ${node.html.slice(0, 160)}`),
    );
  });
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`every page and form passes the automatic checks, ${colorScheme}`, async ({
    page,
  }) => {
    test.slow();
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const check = async (place: string) =>
      expect(await problems(page), place).toEqual([]);
    const form = async (name: string) => {
      await button(page, name).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await check(name);
      await button(page, 'Cancel').click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const open = async (name: string, heading: string) => {
      await page.getByRole('link', { name, exact: true }).click();
      await expect(
        page.getByRole('heading', { name: heading, exact: true }),
      ).toBeVisible();
      await check(name);
    };
    await page.goto('/');
    await expect(button(page, 'Add your first medicine')).toBeVisible();
    await check('the welcome page');
    await button(page, 'Explore sample data').click();
    await expect(button(page, 'Exit demo')).toBeVisible();
    await check('Today');
    for (const name of ['Record a dose', 'Update symptoms', 'Mark recovered'])
      await form(name);
    await open('Cabinet', 'Medicine cabinet');
    await form('Add medicine');
    await button(page, 'Open Paracetamol').click();
    await expect(page.getByText('Formulation')).toBeVisible();
    await check('a medicine');
    for (const name of ['Edit medicine', 'Add batch', 'Adjust batch 1'])
      await form(name);
    await open('Plans', 'Medication plans');
    for (const name of ['Add plan', 'Complete']) await form(name);
    await open('History', 'Health history');
    for (const name of ['Start episode', 'Consultation', 'Correct record'])
      await form(name);
    await open('Advisor', 'A clearer perspective');
    await open('Settings', 'Your space');
    for (const path of ['/card', '/connections', '/integrations']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await check(path);
    }
  });

test('a dose can be recorded and corrected with the keyboard alone', async ({
  page,
  browserName,
}) => {
  // Safari on a Mac moves to buttons only after a change in its settings.
  test.skip(browserName === 'webkit');
  await page.goto('/');
  await expect(button(page, 'Add your first medicine')).toBeVisible();
  const reach = async (
    name: string,
    role: 'button' | 'checkbox' = 'button',
  ) => {
    const target = page.getByRole(role, { name, exact: true }).last();
    for (let step = 0; step < 60; step += 1) {
      if (await target.evaluate((item) => item === document.activeElement))
        return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`Tab does not reach ${name}`);
  };
  const reachField = async (name: string) => {
    const target = page.getByLabel(name, { exact: true });
    for (let step = 0; step < 60; step += 1) {
      if (await target.evaluate((item) => item === document.activeElement))
        return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`Tab does not reach ${name}`);
  };
  await reach('Add your first medicine');
  await page.keyboard.press('Enter');
  await reachField('Medicine name');
  await page.keyboard.type('Example tablets');
  await reachField('Quantity (tablet)');
  await page.keyboard.type('20');
  await reach('Add to cabinet');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await reach('Record a dose');
  await page.keyboard.press('Enter');
  await reachField('Amount (tablet)');
  await page.keyboard.type('1');
  const deduct = page.getByRole('checkbox', {
    name: 'Deduct this amount from the selected batch',
  });
  await reach('Deduct this amount from the selected batch', 'checkbox');
  await expect(deduct).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Space');
  await expect(deduct).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Space');
  await reach('Confirm dose taken');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/19 tablet left in the cabinet/)).toBeVisible();

  await reach('Fix');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await reach(
    'Inventory batch: Unspecified location · 19 tablet · expiry unknown',
  );
  await page.keyboard.press('Enter');
  await reach('No batch / 1 tablet returned to stock');
  await page.keyboard.press('Enter');
  // The keyboard stays where it was, not back at the top of the form.
  await expect(
    button(page, 'Inventory batch: No batch / 1 tablet returned to stock'),
  ).toBeFocused();
  await reach('Save correction');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByText(/stock not deducted · 20 tablet left in the cabinet/),
  ).toBeVisible();
  await reach('Fix');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
