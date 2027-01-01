// @vitest-environment node
import { readFileSync } from 'node:fs';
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
const QUICK_START = '/zh-cn/start-here/quick-start/';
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

it('copies the whole code of a sample', async () => {
  await visit(
    QUICK_START,
    async (page) => {
      const sample = page.locator('#quick-start-cli-help');
      const code = await sample.locator('code').textContent();
      expect(code).toBeTruthy();
      await sample.locator('[data-code-copy]').click();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()), SOON).toBe(code);
    },
    { permissions: ['clipboard-read', 'clipboard-write'] }
  );
}, 60_000);

it('shows the files of the framework a reader picks', async () => {
  await visit(QUICK_START, async (page) => {
    const example = page.locator('[data-code-example]').first();
    await example.scrollIntoViewIfNeeded();
    await example.getByRole('tab', { name: 'Vue 2', exact: true }).click();
    const code = example.locator('.code:visible code:visible').last();
    await expect.poll(() => code.textContent(), SOON).toContain('../proto-ui/components/vue2');
    await example.getByRole('tab', { name: 'button.proto.ts' }).filter({ visible: true }).click();
    const source = readFileSync('packages/prototypes/shadcn/src/button/button.proto.ts', 'utf8');
    await expect.poll(async () => (await code.textContent())?.trim(), SOON).toBe(source.trim());
  });
}, 60_000);

it('folds long code, shows all of it on request, and draws both rows of tabs alike', async () => {
  await visit('/en/ui-libraries/duostrap/dialog/', async (page) => {
    const code = page.locator('.proto-previewer [data-code]').first();
    const height = () => code.evaluate((node) => node.getBoundingClientRect().height);
    const more = code.locator('[data-code-more]');
    await more.scrollIntoViewIfNeeded();
    const folded = await height();
    await more.click();
    await expect.poll(height, SOON).toBeGreaterThan(folded);
    expect(await more.getAttribute('aria-expanded')).toBe('true');
    await more.press('Enter');
    await expect.poll(height, SOON).toBe(folded);

    await page.locator('[data-code-example]').first().scrollIntoViewIfNeeded();
    const mark = (scope: string) =>
      page
        .locator(`${scope} [role="tab"][aria-selected="true"]`)
        .first()
        .evaluate((tab) => {
          const { color, borderBottomColor, fontSize } = getComputedStyle(tab);
          return { color, borderBottomColor, fontSize };
        });
    expect(await mark('[data-code-example]')).toEqual(await mark('.proto-previewer'));
  });
}, 60_000);

it('lists every generated file without JavaScript on a phone', async () => {
  await visit(
    QUICK_START,
    async (page) => {
      const files = page.locator('[data-cli-init-output]');
      const links = await files.locator('[data-code-tabs] a').all();
      expect(links.length).toBeGreaterThan(1);
      for (const link of links) {
        await link.click();
        const file = files.locator(`[id="${(await link.getAttribute('href'))!.slice(1)}"] code`);
        expect(await file.isVisible()).toBe(true);
        expect(await file.innerText()).not.toBe('');
      }
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    },
    { javaScriptEnabled: false, viewport: { width: 390, height: 844 } }
  );
}, 60_000);

it('shows the text and the chosen theme before its scripts arrive, and stays in place', async () => {
  const context = await browser.newContext({
    colorScheme: 'light',
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  try {
    await page.addInitScript(() => localStorage.setItem('starlight-theme', 'dark'));
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() === 'script') await held;
      await route.continue();
    });
    await page.goto(`${baseUrl}${QUICK_START}`, { waitUntil: 'commit' });
    const places = () =>
      page.evaluate(async () => {
        await document.fonts.ready;
        return ['h1', 'main h2'].map((name) =>
          Math.round(document.querySelector(name)!.getBoundingClientRect().top + scrollY)
        );
      });
    await page.locator('main h2').first().waitFor();
    expect(await page.locator('[data-code-tablist]').count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
    const before = await places();
    release();
    await page.locator('[data-code-tabs]').first().scrollIntoViewIfNeeded();
    await page
      .locator('[data-code-tablist]')
      .first()
      .waitFor({ state: 'attached', timeout: 45_000 });
    await page.locator('[data-site-menu-ready]').first().waitFor({ state: 'attached' });
    for (const [index, top] of (await places()).entries())
      expect(Math.abs(top - before[index]!)).toBeLessThanOrEqual(1);
  } finally {
    release();
    await context.close();
  }
}, 90_000);

it('scrolls the page over a short code sample, and the list of contents on its own', async () => {
  await visit(
    QUICK_START,
    async (page) => {
      await page.locator('[data-site-menu-ready]').first().waitFor({ state: 'attached' });
      const y = () => page.evaluate(() => scrollY);
      const sample = page.locator('#quick-start-cli-help pre').first();
      await sample.scrollIntoViewIfNeeded();
      await sample.hover();
      const start = await y();
      await page.mouse.wheel(0, 200);
      await expect.poll(y, SOON).toBeGreaterThan(start + 100);

      await page.goto(`${baseUrl}/zh-cn/build/contracts-and-tests/`);
      await page.locator('.right-sidebar a[data-site-link-enhanced]').first().waitFor();
      const contents = page.locator('.right-sidebar-container');
      const scrolled = () => contents.evaluate((node) => node.scrollTop);
      await contents.hover();
      const rest = await y();
      const listed = await scrolled();
      await page.mouse.wheel(0, 40);
      await expect.poll(scrolled, SOON).toBeGreaterThan(listed);
      expect(await y()).toBe(rest);
    },
    { viewport: { width: 1920, height: 360 } }
  );
}, 60_000);

it('keeps a navigation group open after a reload when the reader opened it', async () => {
  await visit(DOCS, async (page) => {
    const ready = () =>
      page.locator('[data-site-sidebar-policy-epoch]').first().waitFor({ state: 'attached' });
    await ready();
    const id = await page
      .locator('details[data-site-sidebar-managed="true"]:not([open]):visible')
      .first()
      .getAttribute('data-site-sidebar-group');
    const group = page.locator(`details[data-site-sidebar-group=${JSON.stringify(id)}]`);
    await group.locator(':scope > summary').press('Enter');
    expect(await group.getAttribute('open')).not.toBeNull();
    await page.reload();
    await ready();
    expect(await group.getAttribute('open')).not.toBeNull();
  });
}, 60_000);

it('fits the homepage and a long page on a small phone with text at double size', async () => {
  await visit(
    HOME,
    async (page) => {
      for (const route of [HOME, QUICK_START]) {
        await page.goto(`${baseUrl}${route}`);
        if (route === HOME) await homeReady(page, 'wc');
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        await expect.poll(() => overflow(page), { ...SOON, message: route }).toBeLessThanOrEqual(0);
      }
    },
    { viewport: { width: 320, height: 640 } }
  );
}, 90_000);

it('lets a reader select a heading by dragging, but not the label of an action', async () => {
  await visit(HOME, async (page) => {
    await homeReady(page, 'wc');
    const drag = async (selector: string) => {
      await page.evaluate(() => getSelection()!.removeAllRanges());
      const box = (await page.locator(selector).first().boundingBox())!;
      await page.mouse.move(box.x + 4, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
      return page.evaluate(() => getSelection()!.toString().trim());
    };
    expect(await drag('h1')).not.toBe('');
    expect(await drag('#homepage-hero-actions a[data-site-link-enhanced]')).toBe('');
  });
}, 60_000);

it('changes the language by keyboard, stays on the page and fades to it', async () => {
  await visit(DOCS, async (page) => {
    await page.addInitScript(() =>
      addEventListener('pagereveal', (event) => {
        document.documentElement.dataset.faded = String(
          !!(event as PageRevealEvent).viewTransition
        );
      })
    );
    const root = page.locator('[data-docs-site-header] [data-language-select-root]');
    await expect
      .poll(() => root.getAttribute('data-language-select-initialized'), SOON)
      .toBe('true');
    const select = root.locator('[role="combobox"]');
    if (!(await select.isVisible()))
      await page.locator('[data-docs-site-header] [data-site-menu-button]').press('Enter');
    await select.press('ArrowDown');
    const focused = () => page.locator('[role="option"]:focus').textContent();
    await expect.poll(focused, SOON).toContain('简体中文');
    await page.keyboard.press('Home');
    await expect.poll(focused, SOON).toContain('English');
    await page.keyboard.press('Enter');
    await page.waitForURL(`${baseUrl}${DOCS.replace('zh-cn', 'en')}`);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
    expect(await page.evaluate(() => document.documentElement.dataset.faded)).toBe('true');
    await page.goto(`${baseUrl}/`);
    await page.waitForURL(`${baseUrl}/en/`);
  });
}, 60_000);
