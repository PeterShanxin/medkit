import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const open = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true }).click();

test.describe('on a Chinese device', () => {
  test.use({ locale: 'zh-CN', timezoneId: 'Asia/Singapore' });

  test('the app starts in Chinese, and a chosen language applies at once and stays', async ({
    page,
  }) => {
    await page.goto('/settings');
    await expect(
      page.getByRole('heading', { name: '设置', exact: true }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');

    await button(page, '语言：跟随系统').click();
    await button(page, 'English').click();
    await expect(
      page.getByRole('heading', { name: 'Your space', exact: true }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.reload();
    await expect(button(page, 'Language: English')).toBeVisible();

    await button(page, 'Language: English').click();
    await button(page, 'Use device setting').click();
    await expect(button(page, '语言：跟随系统')).toBeVisible();
    await page.reload();
    await expect(button(page, '语言：跟随系统')).toBeVisible();
  });

  test('every page and form is in Chinese and fits the screen', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // Product names, units and what the sample user entered in English.
    const allowed =
      /MedKit|ChatGPT|Claude|GitHub|HealthHub|claude\.ai|OAuth|MCP|API key|Customize|Connectors?|Add custom|Connect\b|client(?: ID| secret)?|callback|Paracetamol|Ibuprofen|Cetirizine|Sodium chloride|English|PDF/gi;
    const check = async (place: string) => {
      const problems = await page.evaluate(() => {
        const visible = [...document.querySelectorAll('body *')].filter(
          (element) => element.getClientRects().length,
        );
        return {
          texts: visible.flatMap((element) => [
            ...[...element.childNodes]
              .filter((node) => node.nodeType === Node.TEXT_NODE)
              .map((node) => node.textContent ?? ''),
            element.getAttribute('aria-label') ?? '',
            element.getAttribute('placeholder') ?? '',
          ]),
          wide: visible
            .filter(
              (element) =>
                element.getBoundingClientRect().right > window.innerWidth + 1,
            )
            .map((element) => element.textContent),
        };
      });
      expect(
        problems.texts.filter((text) =>
          /[A-Za-z]{3,}/.test(text.replace(allowed, '')),
        ),
        `English on ${place}`,
      ).toEqual([]);
      expect(problems.wide, `too wide on ${place}`).toEqual([]);
    };
    const dialog = async (name: string) => {
      await button(page, name).first().click();
      await expect(button(page, '取消')).toBeVisible();
      await check(name);
      await button(page, '取消').click();
    };

    await page.goto('/');
    await expect(button(page, '看看示例数据')).toBeVisible();
    await check('the welcome page');
    await button(page, '看看示例数据').click();
    await expect(button(page, '退出示例')).toBeVisible();
    await check('今天');
    await dialog('记录用药');
    await dialog('更新症状');
    await dialog('标记已恢复');

    await button(page, '用药卡').click();
    await expect(button(page, '保存为 PDF')).toBeEnabled();
    await check('用药卡');

    await open(page, '药箱');
    await check('药箱');
    await button(page, '添加药品').click();
    await button(page, '填写更多信息').click();
    await check('添加药品');
    await button(page, '加入药箱').click();
    await expect(
      page.getByText('请填写数量；如果药盒空了，请填 0。'),
    ).toBeVisible();
    await button(page, '取消').click();
    await button(page, '打开“对乙酰氨基酚”').click();
    await expect(page.getByText('成分与含量')).toBeVisible();
    await check('a medicine');
    for (const name of ['编辑药品', '添加批次', '调整批次 1', '归档药品'])
      await dialog(name);

    await open(page, '计划');
    await check('计划');
    await dialog('添加计划');
    await dialog('完成计划');

    await open(page, '历史');
    await check('历史');
    for (const name of ['新建病程', '记录就诊', '更正记录']) await dialog(name);

    await open(page, '自查');
    await button(page, '检查我的记录').click();
    await check('自查');

    await open(page, '设置');
    await check('设置');
    await dialog('编辑信息');
    for (const [path, heading] of [
      ['/connections', '连接'],
      ['/integrations', '应用与授权'],
    ] as const) {
      await page.goto(path);
      await expect(
        page.getByRole('heading', { name: heading, exact: true }).first(),
      ).toBeVisible();
      await check(heading);
    }
    expect(errors).toEqual([]);
  });

  test('records typed with a Chinese keyboard are saved as meant', async ({
    page,
  }) => {
    await page.goto('/');
    await button(page, '添加第一种药品').click();
    await page.getByLabel('药品名称', { exact: true }).fill('Panadol 必理痛');
    await page.getByLabel('成分 1', { exact: true }).fill('对乙酰氨基酚');
    await page.getByLabel('含量 1', { exact: true }).fill('５００');
    await page.getByLabel('数量（片）', { exact: true }).fill('２０');
    await page
      .getByLabel('有效期至（选填）', { exact: true })
      .fill('2099－01－01');
    await button(page, '加入药箱').click();
    await open(page, '药箱');
    await button(page, '打开“Panadol 必理痛”').click();
    await expect(
      page.getByText('500 mg / 1 片', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('20 片', { exact: true }).last()).toBeVisible();
    await button(page, '记录用药').first().click();
    await page.getByLabel('用量（片）', { exact: true }).fill('１');
    await page
      .getByLabel('时间（本地时间）', { exact: true })
      .fill('2026-01-02　09：30');
    await button(page, '确认已用药').click();
    await expect(page.getByText('19 片', { exact: true }).last()).toBeVisible();
    await expect(page.getByText('2026年1月2日').first()).toBeVisible();
  });
});

test('the card and the summary can use another language than the app', async ({
  page,
}) => {
  await page.goto('/');
  await button(page, 'Explore sample data').click();
  await button(page, 'Medication card').click();
  const card = page.getByRole('img', { name: /TAKEN|实际用药/ });
  await expect(card).toHaveAttribute('aria-label', /TAKEN/);
  await button(page, 'Card language: Same as the app').click();
  await button(page, '简体中文').click();
  await expect(card).toHaveAttribute(
    'aria-label',
    /实际用药[\s\S]*Paracetamol[\s\S]*500 mg\/片[\s\S]*家中药品/,
  );
  await expect(button(page, 'Save as PDF')).toBeEnabled();

  // The choice is shared with the summary and stays after a reload.
  await page.goto('/settings');
  await button(page, 'Consultation summary').click();
  await expect(button(page, 'Summary language: 简体中文')).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await button(page, 'Export').click();
  const summary = await readFile((await (await downloaded).path())!, 'utf8');
  expect(summary).toContain('MedKit 就诊摘要');
  expect(summary).toContain('过敏：未记录');
  await expect(
    page.getByRole('heading', { name: 'Your space', exact: true }),
  ).toBeVisible();
});

test('changing the language keeps the page, an open form and the records', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await button(page, 'Add your first medicine').click();
  await page.getByLabel('Medicine name', { exact: true }).fill('Half typed');

  const other = await context.newPage();
  await other.goto('/settings');
  await button(other, 'Language: Use device setting').click();
  await button(other, '简体中文').click();

  await expect(page.getByLabel('药品名称', { exact: true })).toHaveValue(
    'Half typed',
  );
  await button(page, '取消').click();

  await button(page, '看看示例数据').click();
  await open(page, '设置');
  await button(page, '语言：简体中文').click();
  await button(page, 'English').click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(button(page, 'Return to my records')).toBeVisible();
  await open(page, 'Cabinet');
  await expect(button(page, 'Open Paracetamol')).toBeVisible();

  // The sample changes with the language, so a form for the old one asks to be reopened.
  await button(page, 'Add medicine').click();
  await page.getByLabel('Medicine name', { exact: true }).fill('Half typed');
  await page.getByLabel('Quantity (tablet)', { exact: true }).fill('3');
  await button(other, 'Language: English').click();
  await button(other, '简体中文').click();
  await button(page, '加入药箱').click();
  await expect(page.getByText(/重新打开这个表单/)).toBeVisible();
  await button(page, '取消').click();
  await expect(button(page, '打开“对乙酰氨基酚”')).toBeVisible();
});
