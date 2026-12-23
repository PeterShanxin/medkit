import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Express } from 'express';
import { createServerApp } from '../integrations/server/app';
import { openDatabase } from '../integrations/server/sqlite';
import { maxBackupBytes } from '../src/application/backup';
import { createDemo } from '../src/application/demo';
import type { State } from '../src/domain/model';
import { localizer, type Language } from '../src/i18n';
import { medicineInput, mutate } from '../tests/fixtures';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const text = (page: Page, value: string | RegExp) => page.getByText(value);

/** Synthetic records of a person, and an older backup of them. */
function synthetic(language: Language = 'en') {
  const day = 86_400_000;
  const now = Date.now();
  const at = (days: number) => new Date(now - days * day).toISOString();
  const older: State = {
    ...createDemo(randomUUID, localizer(language), at(9)),
    dataset: 'personal',
  };
  const batch = older.batches[0]!;
  const dose = (days: number): Parameters<typeof mutate>[1] => ({
    type: 'dose.record',
    id: randomUUID(),
    data: {
      medicineId: batch.medicineId,
      batchId: batch.id,
      regimenId: null,
      episodeId: null,
      amount: 1,
      unit: 'tablet',
      at: at(days),
      outcome: 'taken',
      notes: '',
      deductStock: true,
    },
  });
  let newer = mutate(older, dose(3), at(3));
  newer = mutate(newer, dose(2), at(2));
  newer = mutate(
    newer,
    {
      type: 'medicine.save',
      id: randomUUID(),
      data: {
        ...medicineInput,
        name: language === 'en' ? 'Loratadine' : '氯雷他定',
        aliases: [],
      },
    },
    at(1),
  );
  newer = mutate(
    newer,
    {
      type: 'profile.save',
      id: newer.profile.id,
      data: {
        allergyStatus: 'recorded',
        allergies: [language === 'en' ? 'Penicillin' : '青霉素'],
        riskStatus: 'unknown',
        riskNotes: '',
      },
    },
    at(1),
  );
  return {
    older: { format: 'medkit', exportedAt: at(8), state: older },
    newer: { format: 'medkit', exportedAt: at(0), state: newer },
  };
}

async function choose(
  page: Page,
  content: string | object,
  name = 'Restore from backup',
) {
  const chooser = page.waitForEvent('filechooser');
  await button(page, name).click();
  await (
    await chooser
  ).setFiles({
    name: 'medkit-records.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      typeof content === 'string' ? content : JSON.stringify(content, null, 2),
    ),
  });
}
async function download(page: Page, action: () => Promise<void>) {
  const waiting = page.waitForEvent('download');
  await action();
  const file = await waiting;
  return {
    name: file.suggestedFilename(),
    content: JSON.parse(await readFile((await file.path())!, 'utf8')),
  };
}
const exportAll = (page: Page) =>
  download(page, () => button(page, 'Export all records').click());
/** Fills an empty device. */
async function fill(page: Page, backup: object) {
  await page.goto('/settings');
  await choose(page, backup);
  await button(page, 'Restore records').click();
  await expect(text(page, /^Your records are now the ones/)).toBeVisible();
}
const fits = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('body *')].every(
      (element) => element.getBoundingClientRect().right <= innerWidth + 1,
    ),
  );

test('a backup brings back every record after the browser data is gone', async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { newer } = synthetic();
  await fill(page, newer);
  const exported = await exportAll(page);
  expect(exported.name).toMatch(/^medkit-records-\d{4}-\d{2}-\d{2}\.json$/);
  expect(exported.content.state).toEqual(newer.state);
  await expect(text(page, /^Last export: /)).toBeVisible();

  const context = await browser.newContext({
    viewport: page.viewportSize(),
    baseURL: new URL(page.url()).origin,
  });
  const phone = await context.newPage();
  await phone.goto('/settings');
  await expect(
    text(phone, 'These records have not been exported yet.'),
  ).toBeVisible();
  await choose(phone, exported.content);
  await expect(
    text(phone, /^There are no records on this device yet/),
  ).toBeVisible();
  await button(phone, 'Restore records').click();
  await expect(text(phone, /^Your records are now the ones/)).toBeVisible();
  await phone.reload();
  expect((await exportAll(phone)).content.state).toEqual(newer.state);
  await phone.getByRole('link', { name: 'Cabinet', exact: true }).click();
  await expect(button(phone, 'Open Loratadine')).toBeVisible();
  await context.close();
  expect(errors).toEqual([]);
});

for (const language of ['en', 'zh-CN'] as const)
  test(`a restore shows what changes, keeps a copy and can be undone (${language})`, async ({
    page,
  }, testInfo) => {
    const { tr } = localizer(language);
    const { older, newer } = synthetic(language);
    const shot = (name: string) =>
      page.screenshot({
        path: testInfo.outputPath(`backup-${name}-${language}.png`),
      });
    const panel = () =>
      button(page, tr('backup.exportAll')).evaluate((element) =>
        element.scrollIntoView({ block: 'center' }),
      );
    await page.addInitScript((value) => {
      localStorage.setItem('medkit-language', value);
    }, language);
    await page.goto('/settings');
    await choose(page, newer, tr('backup.restore'));
    await expect(button(page, tr('backup.fill'))).toBeVisible();
    await shot('1-new-device');
    await button(page, tr('backup.fill')).click();
    await expect(button(page, tr('backup.undo'))).toBeVisible();

    await choose(page, older, tr('backup.restore'));
    const removed = text(page, new RegExp(tr('backup.removedNotice')));
    await expect(removed).toContainText(
      language === 'en' ? 'Loratadine' : '氯雷他定',
    );
    expect(await fits(page)).toBe(true);
    await shot('2-compare');
    await text(
      page,
      tr('backup.replaceDetail', { days: 30 }),
    ).scrollIntoViewIfNeeded();
    await shot('3-compare-end');

    // Nothing changes until the person confirms.
    await button(page, tr('common.cancel')).click();
    const before = await download(page, () =>
      button(page, tr('backup.exportAll')).click(),
    );
    expect(before.content.state).toEqual(newer.state);

    await choose(page, older, tr('backup.restore'));
    const copy = await download(page, () =>
      button(page, tr('backup.replace')).click(),
    );
    expect(copy.name).toMatch(/^medkit-records-replaced-/);
    expect(copy.content.state).toEqual(newer.state);
    await expect(removed).toBeHidden();
    await panel();
    await shot('4-restored');
    const restored = await download(page, () =>
      button(page, tr('backup.exportAll')).click(),
    );
    expect(restored.content.state).toEqual(older.state);

    await page.reload();
    await button(page, tr('backup.undo')).click();
    await expect(text(page, tr('backup.undoQuestion'))).toBeVisible();
    await shot('5-undo');
    await button(page, tr('backup.undo')).last().click();
    await expect(text(page, tr('backup.undone'))).toBeVisible();
    await panel();
    await shot('6-undone');
    await page.reload();
    await expect(button(page, tr('backup.exportAll'))).toBeVisible();
    await expect(button(page, tr('backup.undo'))).toHaveCount(0);
    const undone = await download(page, () =>
      button(page, tr('backup.exportAll')).click(),
    );
    expect(undone.content.state).toEqual(newer.state);
  });

test('a file that cannot be used changes nothing and says why', async ({
  page,
}, testInfo) => {
  const { newer } = synthetic();
  await fill(page, newer);
  const json = JSON.stringify(newer);
  for (const [content, answer] of [
    ['Synthetic consultation summary', /^This is not a MedKit backup/],
    [json.slice(0, -40), /^This backup is damaged or incomplete/],
    [
      json.replace('"schemaVersion":1', '"schemaVersion":2'),
      /^This backup comes from a newer version/,
    ],
    [
      json.replace('"dataset":"personal"', '"dataset":"demo"'),
      /^This file holds sample data/,
    ],
    [' '.repeat(maxBackupBytes + 1), /^This file is too large/],
    [json, /^This backup matches your current records/],
  ] as const) {
    await choose(page, content);
    await expect(text(page, answer)).toBeVisible();
    await expect(button(page, 'Cancel')).toHaveCount(0);
  }
  await choose(page, json.slice(0, -40));
  await expect(text(page, /^This backup is damaged/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('backup-damaged.png') });
  expect((await exportAll(page)).content.state).toEqual(newer.state);
});

test('a failed write keeps the old records', async ({ page }) => {
  const { older, newer } = synthetic();
  await fill(page, newer);
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    let first = true;
    IDBObjectStore.prototype.put = function (value: unknown, key) {
      // The export notes its date first. The restore fails after it wrote the records.
      if (key === 'backup' && !first)
        throw new DOMException('Synthetic failure', 'QuotaExceededError');
      if (key === 'backup') first = false;
      return put.call(this, value, key);
    };
  });
  await choose(page, older);
  await button(page, 'Replace my records').click();
  await expect(text(page, /was not saved/)).toBeVisible();
  await page.reload();
  expect((await exportAll(page)).content.state).toEqual(newer.state);
});

test('a change in another tab stops the restore and updates the comparison', async ({
  page,
  context,
}) => {
  const { older, newer } = synthetic();
  await fill(page, newer);
  await choose(page, older);
  const removed = text(page, /^Some records on this device are not/);
  await expect(removed).toBeVisible();

  const other = await context.newPage();
  await other.goto('/cabinet');
  await button(other, 'Add medicine').click();
  await other
    .getByLabel('Medicine name', { exact: true })
    .fill('Added in another tab');
  await other.getByLabel('Ingredient 1', { exact: true }).fill('Example');
  await other.getByLabel('Quantity (tablet)', { exact: true }).fill('6');
  await button(other, 'Add to cabinet').click();
  await expect(button(other, 'Open Added in another tab')).toBeVisible();

  await expect(removed).not.toContainText('Added in another tab');
  await button(page, 'Replace my records').click();
  await expect(text(page, /so nothing was replaced/)).toBeVisible();
  await expect(removed).toContainText('Added in another tab');
  await button(page, 'Replace my records').click();
  await expect(text(page, /^Your records are now the ones/)).toBeVisible();
  await expect(button(other, 'Open Added in another tab')).toHaveCount(0);
});

test('a backup can be restored offline, and deletion also removes the way back', async ({
  page,
  context,
}) => {
  const { older, newer } = synthetic();
  await fill(page, newer);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await choose(page, older);
  await button(page, 'Replace my records').click();
  await expect(text(page, /^Your records are now the ones/)).toBeVisible();
  await button(page, 'Delete all my records').click();
  await page
    .getByLabel('Type DELETE to confirm', { exact: true })
    .fill('DELETE');
  await button(page, 'Permanently delete').click();
  await expect(
    text(page, 'Your local records have been deleted.'),
  ).toBeVisible();
  await expect(button(page, 'Undo restore')).toHaveCount(0);
  await expect(
    text(page, 'These records have not been exported yet.'),
  ).toBeVisible();
});

test('a connected space takes a backup only before it is used', async ({
  page,
}, testInfo) => {
  const { newer } = synthetic();
  const db = openDatabase(':memory:');
  let app: Express;
  const listener = createServer((req, res) => app(req, res));
  await new Promise<void>((resolve) =>
    listener.listen(0, '127.0.0.1', resolve),
  );
  const base = `http://127.0.0.1:${(listener.address() as { port: number }).port}`;
  const services = createServerApp({
    db,
    baseUrl: base,
    webRoot: 'dist',
    clients: [],
  });
  app = services.app;
  try {
    const account = await services.identity.provision();
    await page.goto(base + '/connections');
    await page.getByLabel('Access key', { exact: true }).fill(account.key);
    await button(page, 'Connect').click();
    await expect(
      page.getByText('Connected space', { exact: true }),
    ).toBeVisible();
    await page.goto(base + '/settings');
    await choose(page, newer);
    await expect(text(page, /^This connected space is empty/)).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('backup-connected-empty.png'),
    });
    await button(page, 'Restore records').click();
    await expect(text(page, /^Your records are now the ones/)).toBeVisible();
    await expect(button(page, 'Undo restore')).toHaveCount(0);
    const { state } = await db.records(account.subject);
    expect(state.doses).toEqual(newer.state.doses);

    await button(page, 'Restore from backup').click();
    await expect(
      text(page, /only go into a connected space that was never used/),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('backup-connected-used.png'),
    });
  } finally {
    await page.close();
    await new Promise<void>((resolve) => listener.close(() => resolve()));
    db.close();
  }
});
