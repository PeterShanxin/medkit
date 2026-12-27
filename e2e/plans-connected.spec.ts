import { expect, test, type Page, type Route } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Express } from 'express';
import { createServerApp } from '../integrations/server/app';
import { openDatabase } from '../integrations/server/sqlite';
import { listPlans } from '../src/application/plans';
import { exportSchema } from '../src/domain/model';
import { fixture, mutate, now } from '../tests/fixtures';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });
const amount = (page: Page) =>
  page.getByLabel('Planned amount (tablet)', { exact: true });
const brief = (page: Page, text: string) =>
  page.getByText(text, { exact: true });

async function reviewChange(page: Page, tablets: string, from?: string) {
  await button(page, 'Change plan').click();
  await amount(page).fill(tablets);
  if (from)
    await page.getByLabel('Change starts on', { exact: true }).fill(from);
  await button(page, 'Review changes').click();
  await expect(
    page.getByRole('heading', { name: 'Check the change', exact: true }),
  ).toBeVisible();
}

/** One panel with the new amount, and one earlier version with the old amount. */
async function expectOneChange(page: Page, tablets: number) {
  await expect(button(page, 'Change plan')).toHaveCount(1);
  await expect(brief(page, `${tablets} tablet · 08:00`)).toBeVisible();
  await button(page, 'Earlier versions (1)').click();
  await expect(brief(page, '1 tablet · 08:00')).toHaveCount(1);
}

test.describe('connected', () => {
  // A page with a service worker hides its requests from the routes of a test.
  test.use({ serviceWorkers: 'block' });

  /** A connected space with one plan of one tablet at 08:00 that started in the past. */
  async function connectedSpace() {
    const db = openDatabase(':memory:');
    const received: string[] = [];
    let app: Express;
    const listener = createServer((request, response) => {
      if (request.method === 'POST' && request.url === '/api/records')
        received.push(request.url);
      app(request, response);
    });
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
    const account = await services.identity.provision();
    const { state, medicineId } = fixture();
    await services.records.import(account.subject, {
      format: 'medkit',
      exportedAt: now,
      state: mutate(state, {
        type: 'regimen.add',
        id: randomUUID(),
        data: {
          medicineId,
          amount: 1,
          unit: 'tablet',
          instructions: 'Synthetic instruction',
          kind: 'scheduled',
          times: ['08:00'],
          startOn: '2026-11-09',
          endOn: null,
          source: 'user',
          episodeId: null,
        },
      }),
    });
    return {
      records: base + '/api/records',
      received,
      saved: async () => (await db.records(account.subject)).state,
      async open(page: Page) {
        await page.goto(base + '/connections');
        await page.getByLabel('Access key', { exact: true }).fill(account.key);
        await button(page, 'Connect').click();
        await expect(brief(page, 'Connected space')).toBeVisible();
        await page.goto(base + '/plans');
        await expect(brief(page, '1 tablet · 08:00')).toBeVisible();
      },
      async close() {
        listener.closeAllConnections();
        await new Promise<void>((resolve) => listener.close(() => resolve()));
        db.close();
      },
    };
  }

  /** Loses the first change in the given way, and passes later ones on. */
  async function loseFirst(
    page: Page,
    url: string,
    lose: (route: Route) => Promise<void>,
  ) {
    const sent: (string | null)[] = [];
    await page.route(url, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      sent.push(route.request().postData());
      if (sent.length === 1) await lose(route);
      else await route.continue();
    });
    return sent;
  }

  async function expectLocked(page: Page) {
    await expect(page.getByText(/Save status is unknown/)).toBeVisible();
    await expect(button(page, 'Back')).toBeDisabled();
    // The answers of the attempt that may be saved stay in view, and out of reach.
    await expect(
      page.locator('[inert]').getByText('2 tablet', { exact: true }),
    ).toBeVisible();
    await expect(button(page, 'Save change')).toBeEnabled();
  }

  test('a change whose response is lost is saved once', async ({ page }) => {
    const space = await connectedSpace();
    try {
      await space.open(page);
      const sent = await loseFirst(page, space.records, async (route) => {
        expect((await route.fetch()).ok()).toBe(true);
        await route.abort('failed');
      });
      await reviewChange(page, '2');
      await button(page, 'Save change').click();
      await expectLocked(page);
      expect((await space.saved()).regimens).toHaveLength(2);

      // The screen behind the form learns about the new version before the person tries again.
      const refreshed = page.waitForResponse(
        (response) =>
          response.url() === space.records &&
          response.request().method() === 'GET',
      );
      await page.evaluate(() => {
        const channel = new BroadcastChannel('medkit-personal');
        channel.postMessage('changed');
        channel.close();
      });
      await refreshed;
      await expect(brief(page, '2 tablet · 08:00')).toBeAttached();
      await expectLocked(page);

      await button(page, 'Save change').click();
      await expect(button(page, 'Save change')).toBeHidden();
      await expect(page.getByText(/^Plan change saved: /)).toBeVisible();
      expect(sent).toHaveLength(2);
      expect(sent[1]).toBe(sent[0]);
      expect(space.received).toHaveLength(2);
      await expectOneChange(page, 2);
      await page.reload();
      await expectOneChange(page, 2);
      const state = await space.saved();
      expect(state.regimens).toHaveLength(2);
      expect(listPlans(state)).toHaveLength(1);
    } finally {
      await space.close();
    }
  });

  test('a retry after midnight still sends the change that may be saved', async ({
    page,
  }) => {
    const space = await connectedSpace();
    try {
      await space.open(page);
      const sent = await loseFirst(page, space.records, async (route) => {
        expect((await route.fetch()).ok()).toBe(true);
        await route.abort('failed');
      });
      await reviewChange(page, '2');
      await button(page, 'Save change').click();
      await expectLocked(page);
      const midnight = new Date();
      midnight.setHours(24, 5, 0, 0);
      await page.clock.setFixedTime(midnight);
      await button(page, 'Save change').click();
      // An unlocked form would accept new answers, but only the first ones can be sent.
      await expect(
        page.getByText(/A change can start today or later/),
      ).toHaveCount(0);
      await expect(button(page, 'Save change')).toBeHidden();
      expect(sent).toHaveLength(2);
      expect(sent[1]).toBe(sent[0]);
      expect((await space.saved()).regimens).toHaveLength(2);
    } finally {
      await space.close();
    }
  });

  test('a change that never reached the server is saved by the retry', async ({
    page,
  }) => {
    const space = await connectedSpace();
    try {
      await space.open(page);
      const before = await space.saved();
      const sent = await loseFirst(page, space.records, (route) =>
        route.abort('connectionrefused'),
      );
      await reviewChange(page, '2');
      await button(page, 'Save change').click();
      await expectLocked(page);
      await expect(page.getByText(/^Plan change saved: /)).toHaveCount(0);
      expect(space.received).toHaveLength(0);
      expect(await space.saved()).toEqual(before);

      await button(page, 'Save change').click();
      await expect(button(page, 'Save change')).toBeHidden();
      await expect(page.getByText(/^Plan change saved: /)).toBeVisible();
      expect(sent[1]).toBe(sent[0]);
      expect(space.received).toHaveLength(1);
      await expectOneChange(page, 2);
      expect((await space.saved()).regimens).toHaveLength(2);
    } finally {
      await space.close();
    }
  });

  test('a second device cannot save a change to an outdated plan', async ({
    page,
    browser,
  }) => {
    const space = await connectedSpace();
    const otherContext = await browser.newContext();
    try {
      const other = await otherContext.newPage();
      await space.open(page);
      await space.open(other);
      // The other device has not refreshed yet, however long this test takes.
      const { state, version } = await other.evaluate(async (url) => {
        const response = await fetch(url);
        return response.json();
      }, space.records);
      await other.route(space.records, (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({ json: { state, version } })
          : route.continue(),
      );
      await reviewChange(other, '5');
      await reviewChange(page, '2');
      await button(page, 'Save change').click();
      await expect(button(page, 'Save change')).toBeHidden();

      await button(other, 'Save change').click();
      await expect(
        other.getByText(
          'Records changed. Refresh and review the change again.',
        ),
      ).toBeVisible();
      await expect(other.getByText(/^Plan change saved: /)).toHaveCount(0);
      // Nothing was saved, so this is not the locked form of an unknown result.
      await expect(button(other, 'Back')).toBeEnabled();
      expect((await space.saved()).regimens.map((plan) => plan.amount)).toEqual(
        [1, 2],
      );

      await other.unroute(space.records);
      await button(other, 'Close dialog').click();
      await other.reload();
      await expect(brief(other, '2 tablet · 08:00')).toBeVisible();
      await reviewChange(other, '3');
      await button(other, 'Save change').click();
      await expect(button(other, 'Save change')).toBeHidden();
      await expect(brief(other, '3 tablet · 08:00')).toBeVisible();
      await expect(button(other, 'Change plan')).toHaveCount(1);
      const [plan, ...rest] = listPlans(await space.saved());
      expect(rest).toEqual([]);
      expect(plan!.current.amount).toBe(3);
      // The version of the same day never applied for a whole day.
      expect(plan!.earlier.map((version) => version.amount)).toEqual([1]);
    } finally {
      await otherContext.close();
      await space.close();
    }
  });
});

test.describe('on this device', () => {
  async function addPlan(page: Page) {
    await page.clock.setFixedTime(new Date(2026, 11, 26, 9, 0));
    await page.goto('/');
    await button(page, 'Add your first medicine').click();
    await page
      .getByLabel('Medicine name', { exact: true })
      .fill('Example tablets');
    await page.getByLabel('Quantity (tablet)', { exact: true }).fill('20');
    await button(page, 'Add to cabinet').click();
    await expect(button(page, 'Add to cabinet')).toBeHidden();
    await page.getByRole('link', { name: 'Plans', exact: true }).click();
    await button(page, 'Add plan').click();
    await amount(page).fill('1');
    await button(page, 'Scheduled').click();
    await page
      .getByLabel('Instructions', { exact: true })
      .fill('Synthetic instruction');
    await page.getByLabel('Start date', { exact: true }).fill('2026-12-01');
    await button(page, 'Save plan').click();
    await expect(button(page, 'Change plan')).toBeVisible();
  }

  async function exportRecords(page: Page) {
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    const downloaded = page.waitForEvent('download');
    await button(page, 'Export all records').click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe('medkit-records-2026-12-26.json');
    const content = await readFile((await file.path())!, 'utf8');
    await page.getByRole('link', { name: 'Plans', exact: true }).click();
    return JSON.parse(content);
  }

  test('a planned change can be saved and cancelled offline', async ({
    page,
    context,
  }) => {
    await addPlan(page);
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
      .toBe(true);
    await context.setOffline(true);
    const planned = brief(page, 'From Dec 28, 2026');
    await reviewChange(page, '2', '2026-12-28');
    await button(page, 'Save change').click();
    await expect(page.getByText(/^Plan change saved: /)).toBeVisible();
    await page.reload();
    await expect(planned).toBeVisible();
    await expect(brief(page, '1 tablet · 08:00')).toBeVisible();
    await expect(brief(page, '2 tablet · 08:00')).toBeVisible();

    await button(page, 'Cancel change').click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Cancel change', exact: true })
      .click();
    await expect(planned).toBeHidden();
    // The second date is after the day on which the cancelled change would have started.
    for (const day of [26, 29]) {
      await page.clock.setFixedTime(new Date(2026, 11, day, 9, 0));
      await page.reload();
      await expect(brief(page, '1 tablet · 08:00')).toBeVisible();
      await expect(button(page, 'Change plan')).toHaveCount(1);
      await expect(page.getByText(/^Since Dec 1, 2026 · /)).toContainText(
        'no end date',
      );
      await expect(planned).toHaveCount(0);
      await expect(page.getByText(/2 tablet/)).toHaveCount(0);
      await expect(button(page, /^Earlier versions/)).toHaveCount(0);
    }
  });

  test('a backup holds both versions of a changed plan', async ({ page }) => {
    await addPlan(page);
    const before = await exportRecords(page);
    await page.clock.setFixedTime(new Date(2026, 11, 26, 9, 5));
    await reviewChange(page, '2');
    await button(page, 'Save change').click();
    await expect(button(page, 'Save change')).toBeHidden();
    const after = await exportRecords(page);

    expect(after.format).toBe('medkit');
    expect(after.state.schemaVersion).toBe(1);
    expect(before.state.regimens).toHaveLength(1);
    expect(after.state.regimens).toHaveLength(2);
    const [original] = before.state.regimens;
    const [earlier, changed] = after.state.regimens;
    expect(original.endOn).toBeNull();
    expect(earlier).toEqual({
      ...original,
      endOn: '2026-12-25',
      // The time of the last edit, which tells another device that the plan changed.
      updatedAt: changed.createdAt,
    });
    expect(changed).toMatchObject({
      amount: 2,
      times: ['08:00'],
      instructions: 'Synthetic instruction',
      startOn: '2026-12-26',
      endOn: null,
      status: 'active',
    });

    // Another space reads the backup as one plan with an earlier version.
    const db = openDatabase(':memory:');
    try {
      const services = createServerApp({
        db,
        baseUrl: 'http://127.0.0.1',
        webRoot: 'dist',
        clients: [],
      });
      const { subject } = await services.identity.provision();
      await services.records.import(subject, exportSchema.parse(after));
      const { state } = await db.records(subject);
      expect(state.regimens).toEqual(after.state.regimens);
      const plans = listPlans(state, '2026-12-26');
      expect(plans).toHaveLength(1);
      expect(plans[0]!.current.id).toBe(changed.id);
      expect(plans[0]!.earlier.map((plan) => plan.id)).toEqual([earlier.id]);
    } finally {
      db.close();
    }
  });
});
