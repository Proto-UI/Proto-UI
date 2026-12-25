// @vitest-environment node
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  RUNTIMES,
  launchBrowser,
  selectRuntime,
  startServer,
  stopServer,
} from '../helpers/browser-harness';
import { revealHeaderPreferences } from './site-header-browser';

const DOCS = '/zh-cn/ui-libraries/shadcn/button/';
const DIALOG = '/zh-cn/ui-libraries/shadcn/dialog/';
const HOME = '/en/';
const LABELS = { wc: 'Web Components', react: 'React', vue: 'Vue', vue2: 'Vue 2' } as const;
// A bound for a loaded machine; these cases check what happens, not how fast.
const SOON = { timeout: 15_000 };
let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  baseUrl = await startServer([HOME, DOCS]);
  browser = await launchBrowser();
}, 240_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 30_000);

async function visit(
  route: string,
  use: (page: Page) => Promise<void>,
  options: Parameters<Browser['newContext']>[0] = {}
) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ...options,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    expect((await page.goto(`${baseUrl}${route}`))?.ok()).toBe(true);
    await use(page);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

async function homeReady(page: Page, runtime: string) {
  await page.waitForFunction(
    (runtime) => {
      const header = document.querySelector<HTMLElement>('[data-homepage-runtime]');
      const demo = document.querySelector<HTMLElement>('[data-home-showcase]');
      return (
        header?.dataset.runtimeState === 'ready' &&
        header.dataset.runtime === runtime &&
        demo?.dataset.runnerState === 'ready' &&
        demo.dataset.runnerRuntime === runtime
      );
    },
    runtime,
    { timeout: 45_000 }
  );
}
async function chooseOnHomepage(page: Page, control: 'runtime' | 'family', name: string) {
  await revealHeaderPreferences(page);
  const trigger = page.locator(
    `[data-homepage-runtime] [data-projection-generation-state="active"] [data-projection-control="${control}"] [role="combobox"]`
  );
  await trigger.click();
  await page.getByRole('option', { name, exact: true }).click();
}

it('shows a working component in every runtime of a documentation page', async () => {
  await visit(DIALOG, async (page) => {
    const previewer = page.locator('[data-previewer-id]').first();
    for (const runtime of RUNTIMES) {
      const trigger = '[aria-haspopup="dialog"]';
      await selectRuntime(page, previewer, runtime, trigger, 1);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await previewer.locator(trigger).press('Enter');
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    }
  });
}, 120_000);

it('keeps documentation readable and connected without JavaScript', async () => {
  await visit(
    DOCS,
    async (page) => {
      expect(await page.locator('main').innerText()).toContain('@proto.ui/prototypes-shadcn');
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await page.locator('[data-site-header-fallback-summary]').click();
      const social = page
        .locator('[data-site-header-settings]')
        .getByRole('link', { name: 'GitHub' });
      expect(await social.getAttribute('href')).toBe('https://github.com/Proto-UI/Proto-UI');
      await page.locator('[data-site-header-navigation] a').first().click();
      await page.waitForURL('**/start-here/what-you-saw/');
      expect(await page.locator('h1').count()).toBe(1);
    },
    { javaScriptEnabled: false, viewport: { width: 390, height: 844 } }
  );
}, 60_000);

it('keeps links native: Space does nothing, a modified click opens a tab, Enter follows', async () => {
  await visit(DOCS, async (page) => {
    await page.waitForSelector('[data-site-menu-ready]', { state: 'attached' });
    const link = page.locator('[data-site-header-desktop-navigation] a').first();
    const target = new URL((await link.getAttribute('href'))!, baseUrl).href;
    await link.focus();
    await page.keyboard.press('Space');
    expect(page.url()).toBe(`${baseUrl}${DOCS}`);
    const [opened] = await Promise.all([
      page.context().waitForEvent('page'),
      link.click({ modifiers: ['ControlOrMeta'] }),
    ]);
    await opened.waitForURL(target);
    expect(page.url()).toBe(`${baseUrl}${DOCS}`);
    await link.press('Enter');
    await page.waitForURL(target);
  });
}, 60_000);

it('opens the page contents by keyboard on a phone and returns focus', async () => {
  await visit(
    DOCS,
    async (page) => {
      const contents = page.locator(
        '[data-site-contents-command] [data-projection-generation-state="active"] [data-site-contents-button]'
      );
      // The panel borrows the page's own navigation and must give it back.
      const nav = await page.locator('nav.docs-sidebar').elementHandle();
      const home = await nav!.evaluateHandle((node) => ({
        parent: node.parentNode,
        next: node.nextSibling,
      }));
      await contents.press('Enter');
      const pane = page.locator('#starlight__sidebar');
      await pane.waitFor();
      expect(await nav!.evaluate((node, home) => node.parentNode === home.parent, home)).toBe(
        false
      );
      await page.keyboard.press('Escape');
      await pane.waitFor({ state: 'hidden' });
      await expect
        .poll(
          () =>
            nav!.evaluate(
              (node, home) => ({
                home: node.parentNode === home.parent && node.nextSibling === home.next,
                borrowed: node.hasAttribute('data-site-contents-popover-tree'),
                count: document.querySelectorAll('nav.docs-sidebar').length,
              }),
              home
            ),
          SOON
        )
        .toEqual({ home: true, borrowed: false, count: 1 });
      expect(await contents.evaluate((node) => document.activeElement === node)).toBe(true);
      await contents.press('Enter');
      await pane.locator('a[href$="/shadcn/dialog/"]').click();
      await page.waitForURL('**/shadcn/dialog/');
    },
    { viewport: { width: 390, height: 844 } }
  );
}, 60_000);

it('runs the homepage settings task by keyboard in every runtime', async () => {
  await visit('/zh-cn/', async (page) => {
    await homeReady(page, 'wc');
    for (const runtime of RUNTIMES) {
      await chooseOnHomepage(page, 'runtime', LABELS[runtime]);
      await homeReady(page, runtime);
      const task = page.locator('[data-home-settings]');
      const save = task.getByRole('button', { name: '保存到本页', exact: true });
      const summary = task.getByRole('switch', { name: '每周摘要', exact: true });
      expect(await save.getAttribute('aria-disabled')).toBe('true');
      await summary.press('Space');
      await expect.poll(() => summary.getAttribute('aria-checked'), SOON).toBe('true');
      await task.getByRole('textbox', { name: '附加说明', exact: true }).fill(runtime);
      await expect.poll(() => save.getAttribute('aria-disabled'), SOON).toBe('false');
      await save.press('Enter');
      await expect.poll(() => task.getAttribute('data-dirty'), SOON).toBe('false');
    }
  });
}, 120_000);

it('keeps the homepage example when a runtime does not load, and retries it', async () => {
  await visit(HOME, async (page) => {
    await homeReady(page, 'wc');
    const note = page
      .locator('[data-home-demo-host]')
      .getByRole('textbox', { name: 'Additional note', exact: true });
    await note.fill('Keep me');
    let failed = false;
    await page.route('**/runtimes/react-runtime.ts*', async (route) => {
      if (failed) return route.continue();
      failed = true;
      await route.abort('failed');
    });
    await chooseOnHomepage(page, 'runtime', LABELS.react);
    const retry = page
      .locator('[data-runtime-loading-mask]')
      .getByRole('button', { name: 'Retry', exact: true });
    await retry.waitFor();
    expect(await note.inputValue()).toBe('Keep me');
    await retry.press('Enter');
    await homeReady(page, 'react');
    await retry.waitFor({ state: 'hidden' });
  });
}, 120_000);

it('changes library and theme on a phone and keeps the theme on the next page', async () => {
  await visit(
    HOME,
    async (page) => {
      await homeReady(page, 'wc');
      await chooseOnHomepage(page, 'family', 'Brutalist');
      await expect
        .poll(
          () => page.locator('[data-home-showcase]').getAttribute('data-projection-family'),
          SOON
        )
        .toBe('brutalist');
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
      const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
      const before = await theme();
      await page.getByRole('button', { name: 'Toggle theme' }).click();
      await expect.poll(theme, SOON).not.toBe(before);
      const after = await theme();
      await page.goto(`${baseUrl}${DOCS}`);
      expect(await theme()).toBe(after);
    },
    { viewport: { width: 390, height: 844 } }
  );
}, 60_000);
