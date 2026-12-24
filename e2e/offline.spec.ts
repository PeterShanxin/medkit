import { expect, test, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

/** Passes requests on to the preview server, or fails in the ways a phone network does. */
async function network(target: string) {
  const state = { mode: 'good' as 'good' | 'silent' | 'broken', version: 1 };
  const server: Server = createServer(async (request, response) => {
    if (state.mode === 'silent') return;
    if (state.mode === 'broken') {
      response.writeHead(503).end('Unavailable');
      return;
    }
    const answer = await fetch(target + request.url);
    let body: string | Buffer = Buffer.from(await answer.arrayBuffer());
    // Another version has another page and another set of saved files.
    if (state.version > 1 && request.url === '/sw.js')
      body = body
        .toString()
        .replace(/medkit-shell-\w+/, `medkit-shell-v${state.version}`);
    if (state.version > 1 && answer.headers.get('content-type') === 'text/html')
      body = body
        .toString()
        .replace(
          '<title>',
          `<meta name="version" content="${state.version}"><title>`,
        );
    response.writeHead(answer.status, {
      'Content-Type': answer.headers.get('content-type') ?? 'text/plain',
      'Cache-Control': 'no-cache',
    });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return {
    state,
    url: `http://127.0.0.1:${port}/`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function start(page: Page, url: string) {
  await page.goto(url);
  await button(page, 'Add your first medicine').click();
  await page
    .getByLabel('Medicine name', { exact: true })
    .fill('Example tablets');
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill('20');
  await button(page, 'Add to cabinet').click();
  await expect(page.getByText('Saved: Example tablets')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
}
async function recordDose(page: Page, left: number) {
  await button(page, 'Record a dose').click();
  await page.getByLabel('Amount (tablet)', { exact: true }).fill('1');
  await button(page, 'Confirm dose taken').click();
  await expect(
    page.getByText(new RegExp(`${left} tablet left in the cabinet`)),
  ).toBeVisible();
}

for (const mode of ['silent', 'broken'] as const)
  test(`the app opens and records a dose on a ${mode} network`, async ({
    page,
  }) => {
    const { state, url, close } = await network('http://127.0.0.1:4175');
    try {
      await start(page, url);
      state.mode = mode;
      await page.goto(url);
      await recordDose(page, 19);
      state.mode = 'good';
      await page.goto(url);
      await recordDose(page, 18);
    } finally {
      close();
    }
  });

test('a new version keeps the records and also opens offline', async ({
  page,
}) => {
  const { state, url, close } = await network('http://127.0.0.1:4175');
  try {
    await start(page, url);
    state.version = 2;
    await page.goto(url);
    await expect(page.locator('meta[name=version]')).toHaveAttribute(
      'content',
      '2',
    );
    await recordDose(page, 19);
    // The new files replace the old ones after every page of the old version has closed.
    await expect
      .poll(() =>
        page.evaluate(
          async () => !!(await navigator.serviceWorker.ready).waiting,
        ),
      )
      .toBe(true);
    await page.goto('about:blank');
    await page.goto(url);
    await expect
      .poll(() => page.evaluate(() => caches.keys()))
      .toEqual(['medkit-shell-v2']);
    state.mode = 'broken';
    await page.goto(url);
    await recordDose(page, 18);
  } finally {
    close();
  }
});
