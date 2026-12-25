// @vitest-environment node
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  launchBrowser,
  runtimeSelectTrigger,
  startServer,
  stopServer,
  type RuntimeId,
} from '../helpers/browser-harness';

const LIBRARIES = '/en/ui-libraries';
const LABELS = { wc: 'Web Components', react: 'React', vue: 'Vue', vue2: 'Vue 2' } as const;
// A bound for a loaded machine; these cases check what happens, not how fast.
const SOON = { timeout: 15_000 };
let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  baseUrl = await startServer(`${LIBRARIES}/base/checkbox/`);
  browser = await launchBrowser();
}, 150_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 30_000);

/** Opens the first example of a page in one runtime, as a reader who chose it before. */
async function example(
  route: string,
  runtime: RuntimeId,
  use: (page: Page, host: Locator) => Promise<void>,
  options: Parameters<Browser['newContext']>[0] = {}
) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ...options,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(
    (adapter) => localStorage.setItem('preferred-prototypes-adapter', adapter),
    runtime
  );
  try {
    await page.goto(`${baseUrl}${LIBRARIES}/${route}/`);
    const previewer = page.locator('[data-previewer-id]').first();
    await previewer.scrollIntoViewIfNeeded();
    const selected = runtimeSelectTrigger(previewer);
    await selected.waitFor();
    await expect
      .poll(async () => (await selected.textContent())?.trim(), SOON)
      .toBe(LABELS[runtime]);
    await use(page, previewer.locator('.host'));
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}
const focused = (target: Locator) =>
  expect.poll(() => target.evaluate((node) => node === document.activeElement), SOON);
const paint = (target: Locator) =>
  target.evaluate((node) => {
    const parts = [node, ...node.querySelectorAll('*'), ...(node.shadowRoot?.children ?? [])];
    return parts
      .map((part) => getComputedStyle(part))
      .map((css) => [css.boxShadow, css.outline, css.borderColor].join())
      .join('\n');
  });

it.each([
  ['base/checkbox', 'wc'],
  ['shadcn/checkbox', 'react'],
  ['brutalist/components/checkbox', 'vue'],
  ['duostrap/checkbox', 'vue2'],
  ['liquid-glass/checkbox', 'react'],
] as const)(
  '%s in %s answers a press and a key, shows its focus and fits a phone',
  async (route, runtime) => {
    await example(
      route,
      runtime,
      async (page, host) => {
        const checkbox = host.getByRole('checkbox').first();
        await checkbox.waitFor();
        const checked = () => expect.poll(() => checkbox.getAttribute('aria-checked'), SOON);
        const before = await checkbox.getAttribute('aria-checked');
        const after = before === 'true' ? 'false' : 'true';
        await checkbox.click();
        await checked().toBe(after);
        await focused(checkbox).toBe(true);

        // The browser shows the ring after a key only, so leave and come back by Tab.
        await checkbox.evaluate((node: HTMLElement) => node.blur());
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
        const resting = await paint(checkbox);
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        await focused(checkbox).toBe(true);
        await expect.poll(() => paint(checkbox), SOON).not.toBe(resting);
        await page.keyboard.press('Space');
        await checked().toBe(before);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(
          0
        );
      },
      { viewport: { width: 320, height: 720 } }
    );
  },
  90_000
);

it('chooses an option of a Select by keyboard and returns to it', async () => {
  await example('shadcn/select', 'vue2', async (page, host) => {
    const trigger = host.getByRole('combobox').first();
    await trigger.waitFor();
    const before = await trigger.textContent();
    await trigger.press('Enter');
    const listbox = page.getByRole('listbox');
    await listbox.waitFor();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect.poll(() => listbox.count(), SOON).toBe(0);
    expect(await trigger.textContent()).not.toBe(before);
    await focused(trigger).toBe(true);
  });
}, 90_000);

it('names a Popover by its title and returns focus on Escape', async () => {
  await example('brutalist/components/popover', 'react', async (page, host) => {
    const trigger = host.locator('[aria-haspopup="dialog"]').first();
    await trigger.waitFor();
    await trigger.click();
    const popup = page.getByRole('dialog');
    await popup.waitFor();
    const title = await popup.evaluate(
      (node) => document.getElementById(node.getAttribute('aria-labelledby') ?? '')?.textContent
    );
    expect(title?.trim()).toBeTruthy();
    expect(await page.getByRole('dialog', { name: title!.trim() }).count()).toBe(1);
    await page.keyboard.press('Escape');
    await expect.poll(() => popup.count(), SOON).toBe(0);
    await focused(trigger).toBe(true);
  });
}, 90_000);

it('describes a focused control with its Tooltip until Escape', async () => {
  await example('base/tooltip', 'vue', async (page, host) => {
    const trigger = host.locator('[data-pui-root][tabindex="0"]').first();
    await trigger.waitFor();
    await trigger.focus();
    const tooltip = page.getByRole('tooltip');
    await tooltip.waitFor();
    expect(await trigger.getAttribute('aria-describedby')).toBe(await tooltip.getAttribute('id'));
    await page.keyboard.press('Escape');
    await expect.poll(() => tooltip.count(), SOON).toBe(0);
    await focused(trigger).toBe(true);
  });
}, 90_000);

it('turns a Spinner, and rests it for a reader who asks for less motion', async () => {
  const turning = async (reducedMotion: 'reduce' | 'no-preference') => {
    let running = -1;
    await example(
      'brutalist/components/spinner',
      'wc',
      async (page, host) => {
        await host
          .locator('[data-projection-prototype="brutalist-spinner-root"]')
          .first()
          .waitFor();
        running = await host.evaluate(
          (node) =>
            node
              .getAnimations({ subtree: true })
              .filter((animation) => animation.playState === 'running').length
        );
      },
      { reducedMotion }
    );
    return running;
  };
  expect(await turning('no-preference')).toBeGreaterThan(0);
  expect(await turning('reduce')).toBe(0);
}, 120_000);
