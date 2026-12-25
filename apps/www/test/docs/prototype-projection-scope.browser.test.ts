// @vitest-environment node
/** One switch of library or runtime on the homepage changes every part of the example together. */
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  applyColorScheme,
  launchBrowser,
  startServer,
  stopServer,
} from '../helpers/browser-harness';

const HOME = '/zh-cn/';
const SOON = { timeout: 15_000 };
let browser: Browser;
let baseUrl = '';

beforeAll(async () => {
  baseUrl = await startServer(HOME);
  browser = await launchBrowser();
}, 150_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

const EXAMPLE =
  '[data-home-demo-host] [data-projection-generation-state="active"] [data-projection-scope]';
const COLORS = ['background', 'foreground', 'border', 'popover'].map((name) => `--pui-${name}`);
const colors = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluate(
      (node, names) => names.map((name) => getComputedStyle(node).getPropertyValue(name).trim()),
      COLORS
    );

/** Waits for the example and returns the generation shared by all its parts, popups included. */
async function ready(page: Page, runtime: string, family: string) {
  const scope = page.locator(EXAMPLE);
  const wanted = `${runtime} ${family} ready`;
  const state = () =>
    scope.evaluate((node: HTMLElement) =>
      [node.dataset.projectionRuntime, node.dataset.projectionFamily, node.dataset.projectionState]
        .join(' ')
        .trim()
    );
  await expect.poll(state, { timeout: 45_000 }).toBe(wanted);
  const generations = () =>
    scope.evaluate((node: HTMLElement) => {
      const owner = node.dataset.projectionScope!;
      const parts = document.querySelectorAll<HTMLElement>(
        `[data-projection-owner=${JSON.stringify(owner)}][data-projection-generation]`
      );
      const found = [...parts].map(({ dataset }) =>
        [dataset.projectionRuntime, dataset.projectionFamily, dataset.projectionGeneration].join(
          ' '
        )
      );
      return { parts: found.length, kinds: [...new Set(found)] };
    });
  const current = `${runtime} ${family} ${await scope.getAttribute('data-projection-generation')}`;
  await expect.poll(async () => (await generations()).kinds, SOON).toEqual([current]);
  expect((await generations()).parts).toBeGreaterThan(20);
  return current;
}

it('switches everything at once while a Select is open, and takes its popup away', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${baseUrl}${HOME}`);
    await ready(page, 'wc', 'shadcn');
    await applyColorScheme(page, 'dark');
    const website = await colors(page, 'body');

    /** Opens the Select of the example, then switches as the site controls do. */
    const switchWithOpenSelect = async (control: 'family' | 'runtime', value: string) => {
      const trigger = page.locator(`${EXAMPLE} [data-home-settings] [role="combobox"]`);
      await trigger.click();
      const id = await trigger.getAttribute('aria-controls');
      const popup = page.locator(`[id=${JSON.stringify(id)}]`);
      await popup.waitFor();
      expect(await colors(page, `[id=${JSON.stringify(id)}]`)).toEqual(await colors(page, EXAMPLE));
      // The old popup must be out of use in the same task, not only when the next example is ready.
      const usable = await popup.evaluate(
        (node: HTMLElement, { control, value }) => {
          if (control === 'family') {
            document
              .querySelector('[data-demo-ref="__pui_projection__family_root"]')!
              .dispatchEvent(new CustomEvent('valueChange', { detail: { value } }));
          } else {
            document.dispatchEvent(
              new CustomEvent('proto-adapter:change', { detail: { adapter: value } })
            );
          }
          return (
            node.isConnected && !(node.inert && getComputedStyle(node).visibility === 'hidden')
          );
        },
        { control, value }
      );
      expect(usable).toBe(false);
      return popup;
    };

    const first = await switchWithOpenSelect('family', 'brutalist');
    await ready(page, 'wc', 'brutalist');
    await expect.poll(() => first.count(), SOON).toBe(0);
    const second = await switchWithOpenSelect('runtime', 'react');
    await ready(page, 'react', 'brutalist');
    await expect.poll(() => second.count(), SOON).toBe(0);
    expect(await colors(page, 'body')).toEqual(website);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}, 120_000);

it('gives the focus back to the control that switched the example', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(`${baseUrl}${HOME}`);
    await ready(page, 'wc', 'shadcn');
    const control = (name: string) =>
      page.locator(
        `[data-homepage-runtime] [data-projection-generation-state="active"] [data-projection-control="${name}"] [role="combobox"]`
      );
    for (const [name, option, runtime, family] of [
      ['family', 'Brutalist', 'wc', 'brutalist'],
      ['runtime', 'Vue 2', 'vue2', 'brutalist'],
    ] as const) {
      await control(name).click();
      await page.getByRole('option', { name: option, exact: true }).click();
      await ready(page, runtime, family);
      await expect
        .poll(() => control(name).evaluate((node) => node === document.activeElement), SOON)
        .toBe(true);
    }
  } finally {
    await context.close();
  }
}, 120_000);
