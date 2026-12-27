import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });
const open = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true }).click();

async function addMedicine(page: Page, name: string, expiry = '2099-01-01') {
  await open(page, 'Cabinet');
  await button(page, 'Add medicine').first().click();
  await page.getByLabel('Medicine name', { exact: true }).fill(name);
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill('20');
  if (expiry)
    await page
      .getByLabel('Expiry date (optional)', { exact: true })
      .fill(expiry);
  await button(page, 'Add to cabinet').click();
  await expect(page.getByText(`Saved: ${name}`, { exact: true })).toBeVisible();
}
const amount = (page: Page) =>
  page.getByLabel('Amount (tablet)', { exact: true });
const stock = (page: Page, name: string) =>
  button(page, `Open ${name}`).getByText(/^[\d.]+ tablet$/);

test('a dose of any medicine leaves the stock, and one form corrects it', async ({
  page,
}) => {
  await page.goto('/');
  await addMedicine(page, 'First tablets');
  await addMedicine(page, 'Second tablets');
  await open(page, 'Today');
  await button(page, 'Record a dose').click();
  // Nothing is chosen for the person, and a missing answer is visible at once.
  await button(page, 'Confirm dose taken').click();
  await expect(page.getByText('Choose a medicine.')).toBeInViewport();
  await button(page, 'Second tablets').click();
  await button(page, 'Confirm dose taken').click();
  await expect(page.getByText('Enter the amount.')).toBeInViewport();
  await amount(page).fill('1');
  await button(page, 'Confirm dose taken').click();
  await expect(
    page.getByText('Recorded: Second tablets, 1 tablet', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/19 tablet left in the cabinet/)).toBeVisible();

  await button(page, 'Fix').click();
  await button(page, 'Save correction').click();
  await expect(
    page.getByText('Nothing has changed yet. Edit the record, then save.'),
  ).toBeInViewport();
  await amount(page).fill('0.5');
  await button(page, 'Save correction').click();
  await expect(
    page.getByText(/19\.5 tablet left in the cabinet/),
  ).toBeVisible();

  // The wrong medicine: its stock returns, and the right one gives the dose.
  await button(page, 'Fix').click();
  await button(page, 'Medicine: Second tablets').click();
  await button(page, 'First tablets').click();
  await amount(page).fill('2');
  await button(page, 'Save correction').click();
  await expect(
    page.getByText('Recorded: First tablets, 2 tablet', { exact: true }),
  ).toBeVisible();
  await open(page, 'Cabinet');
  await expect(stock(page, 'First tablets')).toHaveText('18 tablet');
  await expect(stock(page, 'Second tablets')).toHaveText('20 tablet');

  await open(page, 'History');
  await expect(button(page, 'Correct record')).toHaveCount(1);
  await button(page, 'Correct record').click();
  await button(page, 'Correction: Edit details').click();
  await button(page, 'Void record').click();
  await button(page, 'Void this record').click();
  await expect(
    page.getByText('Record voided: First tablets', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await open(page, 'Cabinet');
  await expect(stock(page, 'First tablets')).toHaveText('20 tablet');
});

test('a dose that the browser could not store never looks saved', async ({
  page,
}) => {
  await page.goto('/');
  await addMedicine(page, 'Example tablets');
  await open(page, 'Today');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('No space', 'QuotaExceededError');
    };
  });
  await button(page, 'Record a dose').click();
  await amount(page).fill('1');
  await button(page, 'Confirm dose taken').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeInViewport();
  await expect(amount(page)).toHaveValue('1');
  await expect(page.getByText(/^Recorded:/)).toHaveCount(0);
  await page.reload();
  await open(page, 'Cabinet');
  await expect(stock(page, 'Example tablets')).toHaveText('20 tablet');
});

test('medicines that expire soon are listed first to expire, with their dates', async ({
  page,
}) => {
  const inDays = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  await page.goto('/');
  await addMedicine(page, 'Later tablets', inDays(60));
  await addMedicine(page, 'Sooner tablets', inDays(20));
  await addMedicine(page, 'Fine tablets', inDays(400));
  await button(page, 'Expires soon').click();
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveText([
    /Sooner tablets.*Expires \w+/,
    /Later tablets.*Expires \w+/,
  ]);
  await open(page, 'Today');
  await expect(page.getByText(/^Expires soon · /)).toHaveCount(2);
});

test('the keyboard does not cover the buttons of a form', async ({ page }) => {
  await page.addInitScript(() => {
    const view = Object.assign(new EventTarget(), {
      height: innerHeight,
      offsetTop: 0,
      scale: 1,
    });
    Object.defineProperty(window, 'visualViewport', { get: () => view });
  });
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/');
  await button(page, 'Add your first medicine').click();
  const name = page.getByLabel('Medicine name', { exact: true });
  const quantity = page.getByLabel('Quantity (tablet)', { exact: true });
  await quantity.focus();
  // An iPhone keeps the page as it is and reports a smaller visible part.
  const visible = 374;
  await page.evaluate((height) => {
    Object.assign(window.visualViewport!, { height, offsetTop: 40 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  }, visible);
  await expect
    .poll(async () => {
      const box = (await button(page, 'Add to cabinet').boundingBox())!;
      return box.y + box.height;
    })
    .toBeLessThanOrEqual(visible + 40);
  await expect
    .poll(async () => {
      const field = (await quantity.boundingBox())!;
      const save = (await button(page, 'Add to cabinet').boundingBox())!;
      return field.y > 40 && field.y + field.height < save.y;
    })
    .toBe(true);
  // Enter ends a word on a Chinese keyboard. It must not send the form.
  await name.fill('Half typed');
  await name.press('Enter');
  await expect(name).toHaveValue('Half typed');
  await expect(page.getByRole('dialog')).toBeVisible();
});

async function largestText(page: Page) {
  await page.addInitScript(() => {
    const read = window.getComputedStyle;
    // The setting of the browser. Only the measurement asks for it.
    window.getComputedStyle = (element, pseudo) =>
      element instanceof HTMLElement &&
      element.style.visibility === 'hidden' &&
      element.style.position === 'absolute'
        ? ({ fontSize: '40px' } as CSSStyleDeclaration)
        : read(element, pseudo);
  });
}

test('every page and form fits a phone with the largest text', async ({
  page,
}) => {
  await largestText(page);
  // The sample records of this evening have the widest times.
  await page.clock.setFixedTime(new Date(2026, 11, 24, 22, 40));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await button(page, 'Explore sample data').click();
  await expect(button(page, 'Exit demo')).toBeVisible();
  const title = page.getByText('Your cabinet', { exact: true });
  expect(
    await title.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    ),
  ).toBe(40);
  const fits = async (place: string) =>
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll('body *')]
          .filter(
            (element) =>
              element.getClientRects().length &&
              element.getBoundingClientRect().right > innerWidth + 1,
          )
          .map((element) => element.textContent),
      ),
      place,
    ).toEqual([]);
  const form = async (name: string) => {
    await button(page, name).first().click();
    await fits(name);
    await button(page, 'Cancel').click();
  };
  await fits('Today');
  await form('Record a dose');
  await open(page, 'Cabinet');
  await fits('Cabinet');
  await form('Add medicine');
  await button(page, 'Open Paracetamol').click();
  await fits('a medicine');
  await open(page, 'Plans');
  await fits('Plans');
  await form('Add plan');
  await open(page, 'History');
  await fits('History');
  await form('Correct record');
  await open(page, 'Advisor');
  await fits('Advisor');
  await open(page, 'Settings');
  await fits('Settings');
  // The smallest phone.
  await page.setViewportSize({ width: 320, height: 568 });
  for (const name of ['Today', 'Cabinet', 'Plans', 'History', 'Advisor']) {
    await open(page, name);
    await fits(`${name}, 320 px`);
  }
  await open(page, 'Today');
  await button(page, 'Record a dose').click();
  await fits('Record a dose, 320 px');
});

for (const [place, size, large] of [
  ['the smallest phone with the largest text', [320, 568], true],
  ['a phone on its side', [844, 390], false],
  ['a phone on its side with the largest text', [844, 390], true],
] as const)
  test(`an error leaves room for the answers on ${place}`, async ({ page }) => {
    if (large) await largestText(page);
    await page.setViewportSize({ width: size[0], height: size[1] });
    await page.goto('/');
    await button(page, 'Explore sample data').click();
    await button(page, 'Record a dose').click();
    await button(page, 'Confirm dose taken').click();
    const error = page.getByText('Choose a medicine.');
    await expect(error).toBeInViewport();
    const top = (await page
      .getByRole('button', { name: 'Close dialog' })
      .boundingBox())!;
    const save = (await button(page, 'Confirm dose taken').boundingBox())!;
    expect(save.y - (top.y + top.height)).toBeGreaterThan(150);
    expect(save.y + save.height).toBeLessThanOrEqual(size[1]);
    expect(save.x + save.width).toBeLessThanOrEqual(size[0]);
    await button(page, 'Paracetamol').click();
    await expect(error).toHaveCount(0);
    await amount(page).fill('1');
    await button(page, 'Confirm dose taken').click();
    await expect(page.getByText(/^Recorded: Paracetamol/)).toBeVisible();
  });

test('a correction leaves a batch alone that was counted later', async ({
  page,
}) => {
  await page.goto('/');
  await addMedicine(page, 'Counted tablets');
  await addMedicine(page, 'Other tablets');
  await open(page, 'Today');
  const record = async () => {
    await button(page, 'Record a dose').click();
    await button(page, 'Counted tablets').click();
    await amount(page).fill('2');
    await button(page, 'Confirm dose taken').click();
  };
  await record();
  await expect(page.getByText(/18 tablet left in the cabinet/)).toBeVisible();

  // Another medicine and back again: nothing has changed.
  await button(page, 'Fix').click();
  await button(page, 'Medicine: Counted tablets').click();
  await button(page, 'Other tablets').click();
  await button(page, 'Medicine: Other tablets').click();
  await button(page, 'Counted tablets').click();
  await button(page, 'Save correction').click();
  await expect(
    page.getByText('Nothing has changed yet. Edit the record, then save.'),
  ).toBeVisible();
  // The same with a dose that left the stock alone on purpose.
  await button(page, 'Medicine: Counted tablets').click();
  await button(page, 'Counted tablets').click();
  await button(page, /^Inventory batch/).click();
  await button(page, 'No batch / 2 tablet returned to stock').click();
  await button(page, 'Save correction').click();
  await expect(page.getByText(/20 tablet left in the cabinet/)).toBeVisible();
  await button(page, 'Fix').click();
  await button(page, 'Medicine: Counted tablets').click();
  await button(page, 'Other tablets').click();
  await button(page, 'Medicine: Other tablets').click();
  await button(page, 'Counted tablets').click();
  await button(page, 'Save correction').click();
  await expect(
    page.getByText('Nothing has changed yet. Edit the record, then save.'),
  ).toBeVisible();
  await button(page, 'Inventory batch: No batch / stock unchanged').click();
  await button(page, /20 tablet/).click();
  await button(page, 'Save correction').click();
  await expect(page.getByText(/18 tablet left in the cabinet/)).toBeVisible();

  await open(page, 'Cabinet');
  await button(page, 'Open Counted tablets').click();
  await button(page, 'Adjust batch 1').click();
  await page.getByLabel('Actual quantity (tablet)', { exact: true }).fill('15');
  await page.getByLabel('Reason', { exact: true }).fill('Counted again');
  await button(page, 'Update stock').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await open(page, 'History');
  await button(page, 'Correct record').click();
  await expect(
    page.getByText(/was entered after the dose was recorded/),
  ).toBeVisible();
  await amount(page).fill('1');
  await button(page, 'Save correction').click();
  await expect(
    page.getByText(/stock not deducted · 15 tablet left in the cabinet/),
  ).toBeVisible();
});

test('a correction does not save after another tab counted the new batch', async ({
  page,
}) => {
  await page.goto('/');
  await addMedicine(page, 'First tablets');
  await addMedicine(page, 'Second tablets');
  await open(page, 'Today');
  await button(page, 'Record a dose').click();
  await button(page, 'First tablets').click();
  await amount(page).fill('1');
  await button(page, 'Confirm dose taken').click();
  await button(page, 'Fix').click();
  await button(page, 'Medicine: First tablets').click();
  await button(page, 'Second tablets').click();

  const other = await page.context().newPage();
  await other.goto('/cabinet');
  await button(other, 'Open Second tablets').click();
  await button(other, 'Adjust batch 1').click();
  await other.getByLabel('Actual quantity (tablet)', { exact: true }).fill('5');
  await other.getByLabel('Reason', { exact: true }).fill('Counted');
  await button(other, 'Update stock').click();
  await expect(
    other.getByText('5 tablet', { exact: true }).first(),
  ).toBeVisible();

  await page.bringToFront();
  await button(page, 'Save correction').click();
  await expect(
    page.getByText(/^The stock of this batch has just changed/),
  ).toBeVisible();
  await button(page, 'Cancel').click();
  await open(page, 'Cabinet');
  await expect(stock(page, 'Second tablets')).toHaveText('5 tablet');
});

test('a missed dose that was taken after all leaves the stock', async ({
  page,
}) => {
  await page.goto('/');
  await addMedicine(page, 'Planned tablets');
  await open(page, 'Plans');
  await button(page, 'Add plan').first().click();
  await page.getByLabel('Planned amount (tablet)', { exact: true }).fill('1');
  await button(page, 'Scheduled').click();
  await page.getByLabel('Time 1', { exact: true }).fill('00:00');
  await page
    .getByLabel('Instructions', { exact: true })
    .fill('One tablet a day');
  await button(page, 'Save plan').click();
  await open(page, 'Today');
  await button(page, 'Record').click();
  await button(page, 'Dose outcome: Taken').click();
  await button(page, 'Missed').click();
  await button(page, 'Record missed dose').click();
  await expect(page.getByText(/20 tablet left in the cabinet/)).toBeVisible();
  await button(page, 'Fix').click();
  // A missed dose always belongs to its plan, so its medicine is no question.
  await expect(button(page, 'Medicine: Planned tablets')).toHaveCount(0);
  await button(page, 'Dose outcome: Missed').click();
  await button(page, 'Taken').click();
  await button(page, 'Save correction').click();
  await expect(
    page.getByText('Recorded: Planned tablets, 1 tablet', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/19 tablet left in the cabinet/)).toBeVisible();
});

test('a page opens at its top, and the way back finds the place in the list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/');
  await button(page, 'Explore sample data').click();
  await open(page, 'Cabinet');
  await button(page, 'Open Cetirizine').scrollIntoViewIfNeeded();
  const position = () =>
    page
      .getByRole('main')
      .evaluate((main) =>
        Math.max(
          ...[...main.querySelectorAll('*')].map((item) => item.scrollTop),
        ),
      );
  await expect.poll(position).toBeGreaterThan(100);
  await button(page, 'Open Cetirizine').click();
  await expect(
    page.getByRole('heading', { name: 'Cetirizine', exact: true }),
  ).toBeInViewport();
  await button(page, 'Cabinet').click();
  await expect(page).toHaveURL(/\/cabinet$/);
  await expect.poll(position).toBeGreaterThan(100);
  await open(page, 'Plans');
  await expect.poll(position).toBe(0);
});
