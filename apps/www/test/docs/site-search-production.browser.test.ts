// @vitest-environment node
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RUNTIMES } from '../helpers/browser-harness';

// Runs against the built site, so the results come from the generated Pagefind index.
const ROUTE = '/zh-cn/ui-libraries/shadcn/button/';
// A bound for a loaded machine; these cases check what happens, not how fast.
const SOON = { timeout: 15_000 };
let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  const { PROTO_UI_SEARCH_PRODUCTION_BASE_URL: url, PROTO_UI_SEARCH_PRODUCTION_CDP: endpoint } =
    process.env;
  if (!url || !endpoint)
    throw new Error('Run this suite with apps/www/scripts/run-search-production-evidence.mjs');
  baseUrl = url;
  browser = await chromium.connectOverCDP(endpoint);
}, 90_000);
afterAll(() => browser?.close());

async function visit(
  use: (page: Page) => Promise<void>,
  options: Parameters<Browser['newContext']>[0] & { runtime?: string } = {}
) {
  const { runtime = 'wc', ...contextOptions } = options;
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    ...contextOptions,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(
    (adapter) => localStorage.setItem('preferred-prototypes-adapter', adapter),
    runtime
  );
  try {
    await use(page);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}

const opener = (page: Page) =>
  page.locator('site-search [data-projection-generation-state="active"] [data-open-modal]');
const dialog = (page: Page) => page.getByRole('dialog');
const editor = (page: Page) => dialog(page).getByRole('combobox');
const results = (page: Page) => dialog(page).getByRole('option');
const focused = (page: Page) =>
  editor(page).evaluate((node) => node === document.activeElement || node.matches(':focus'));

async function open(page: Page) {
  await page.goto(`${baseUrl}${ROUTE}`);
  await expect.poll(() => opener(page).getAttribute('aria-disabled'), SOON).toBe('false');
  await opener(page).press('Enter');
}
async function openReady(page: Page) {
  await open(page);
  await editor(page).waitFor();
  await expect.poll(() => focused(page), SOON).toBe(true);
}
async function resultUrls(page: Page) {
  return (await results(page).locator('[data-search-result-url]').allTextContents()).map((url) =>
    url.trim()
  );
}

it.each(RUNTIMES)(
  'finds and opens a documentation page by keyboard in %s',
  async (runtime) => {
    await visit(
      async (page) => {
        await openReady(page);
        await page.keyboard.press('Escape');
        await expect.poll(() => dialog(page).isVisible(), SOON).toBe(false);
        await expect
          .poll(() => opener(page).evaluate((node) => node === document.activeElement), SOON)
          .toBe(true);

        await opener(page).press('Enter');
        await editor(page).waitFor();
        await editor(page).fill('Dialog');
        await expect
          .poll(async () => (await resultUrls(page)).some((url) => url.includes('/dialog/')), SOON)
          .toBe(true);
        await page.keyboard.press('End');
        const selected = dialog(page).locator('[role="option"][aria-selected="true"]');
        await expect.poll(() => selected.count(), SOON).toBe(1);
        const target = new URL(
          (await selected.locator('[data-search-result-url]').textContent())!.trim(),
          baseUrl
        );
        expect(target.origin).toBe(baseUrl);
        await page.keyboard.press('Enter');
        await page.waitForURL(target.href);
        expect(await page.locator('h1').count()).toBe(1);
      },
      { runtime }
    );
  },
  90_000
);

it('offers a focused Retry when the index does not load, and recovers', async () => {
  await visit(async (page) => {
    let blocked = true;
    await page.route('**/pagefind/pagefind.js', (route) =>
      blocked && route.request().method() === 'HEAD'
        ? route.fulfill({ status: 503, body: '' })
        : route.continue()
    );
    await open(page);
    const retry = dialog(page).getByRole('button', { name: '重试' });
    await expect
      .poll(() => retry.evaluate((node) => node === document.activeElement), SOON)
      .toBe(true);
    blocked = false;
    await page.keyboard.press('Enter');
    await expect.poll(() => retry.count(), SOON).toBe(0);
    await editor(page).fill('Button');
    await expect.poll(() => results(page).count(), SOON).toBeGreaterThan(0);
  });
}, 90_000);

it('does not search or navigate while an input method is composing', async () => {
  await visit(async (page) => {
    await openReady(page);
    const input = await page.context().newCDPSession(page);
    await input.send('Input.insertText', { text: 'Button' });
    await expect.poll(async () => (await resultUrls(page)).length, SOON).toBeGreaterThan(0);
    await input.send('Input.imeSetComposition', {
      text: '中',
      selectionStart: 1,
      selectionEnd: 1,
      replacementStart: 0,
      replacementEnd: 6,
    });
    await expect.poll(() => editor(page).inputValue(), SOON).toBe('中');
    await expect.poll(() => results(page).count(), SOON).toBe(0);
    await page.keyboard.press('ArrowDown');
    expect(new URL(page.url()).pathname).toBe(ROUTE);
    await input.send('Input.insertText', { text: 'Button' });
    await expect.poll(() => results(page).count(), SOON).toBeGreaterThan(0);
    expect(await editor(page).inputValue()).toBe('Button');
    expect(await focused(page)).toBe(true);
  });
}, 90_000);

it('keeps the selected result and Close in view in a short window with large text', async () => {
  await visit(
    async (page) => {
      await openReady(page);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await editor(page).fill('Button');
      await expect.poll(() => results(page).count(), SOON).toBeGreaterThan(3);
      const inView = (index: number) =>
        results(page)
          .nth(index)
          .evaluate((row) => {
            const list = row.closest('[role="listbox"]')!.getBoundingClientRect();
            const box = row.getBoundingClientRect();
            return Math.min(box.bottom, list.bottom) - Math.max(box.top, list.top) > 20;
          });
      const last = (await results(page).count()) - 1;
      expect(await inView(last)).toBe(false);
      await page.keyboard.press('End');
      await expect.poll(() => inView(last), SOON).toBe(true);
      expect(await focused(page)).toBe(true);
      await page.keyboard.press('Home');
      await expect.poll(() => inView(0), SOON).toBe(true);
      await dialog(page).getByRole('button', { name: '取消' }).click();
      await expect.poll(() => dialog(page).isVisible(), SOON).toBe(false);
    },
    { viewport: { width: 320, height: 390 } }
  );
}, 90_000);

it('links to the documentation without JavaScript', async () => {
  await visit(
    async (page) => {
      await page.goto(`${baseUrl}${ROUTE}`);
      const link = page.locator('site-search noscript a');
      expect(await link.isVisible()).toBe(true);
      await link.click();
      expect(await page.locator('h1').count()).toBe(1);
      expect(new URL(page.url()).origin).toBe(baseUrl);
    },
    { javaScriptEnabled: false }
  );
}, 90_000);
