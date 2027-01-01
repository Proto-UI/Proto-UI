// @vitest-environment node
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  choosePreviewRuntime,
  launchBrowser,
  RUNTIMES,
  startServer,
  stopServer,
  waitForPreviewRuntime,
} from '../helpers/browser-harness';

const page = (name: string) => `/en/ui-libraries/liquid-glass/${name}/`;
let browser: Browser;
let base = '';
beforeAll(async () => {
  base = await startServer(page('dropdown-menu'));
  browser = await launchBrowser();
}, 240_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
});

/**
 * The stage, and everything that the open demo put on it, from the corner of the previewer. The
 * article above it may still wrap its text anew, which moves the whole previewer.
 */
const measure = (target: Page) =>
  target.evaluate(() => {
    const preview = document.querySelector('.proto-previewer')!;
    const origin = preview.getBoundingClientRect();
    const box = (node: Element) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x: x - origin.x, y: y - origin.y, width, height };
    };
    const stage = preview.querySelector('[data-material-scene]')!;
    const panels = [...stage.querySelectorAll('[data-material-overlay-mount] [data-pui-root]')];
    return {
      stage: box(stage),
      frame: box(preview.querySelector('.host')!),
      panels: panels.map(box).filter(({ width }) => width),
      glass: panels.some((node) => (node as HTMLElement).dataset.materialReason === 'rendered'),
      outside: [...document.querySelectorAll('[role="menu"]')].filter(
        (menu) => !stage.contains(menu)
      ).length,
    };
  });

it.each(RUNTIMES)(
  '%s: a menu opens on a stage that keeps its size',
  async (runtime) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const target = await context.newPage();
      await target.goto(base + page('dropdown-menu'), { waitUntil: 'domcontentloaded' });
      const loading = await target
        .locator('.proto-previewer .host')
        .first()
        .evaluate((node) => node.getBoundingClientRect().height);
      const preview = target.locator('[data-previewer-id]').first();
      await choosePreviewRuntime(target, preview, runtime);
      await waitForPreviewRuntime(target, runtime, '[aria-haspopup="menu"]', 1);
      const rest = await measure(target);
      expect(rest.frame.height).toBe(loading);

      const trigger = preview.locator('[aria-haspopup="menu"]');
      await trigger.click();
      await expect.poll(async () => (await measure(target)).glass, { timeout: 20_000 }).toBe(true);
      const open = await measure(target);
      expect(open.stage).toEqual(rest.stage);
      expect(open.outside).toBe(0);
      for (const panel of open.panels) {
        expect(panel.x).toBeGreaterThanOrEqual(open.stage.x);
        expect(panel.y).toBeGreaterThanOrEqual(open.stage.y);
        expect(panel.x + panel.width).toBeLessThanOrEqual(open.stage.x + open.stage.width);
        expect(panel.y + panel.height).toBeLessThanOrEqual(open.stage.y + open.stage.height);
      }

      await target.keyboard.press('ArrowDown');
      expect(await target.evaluate(() => document.activeElement?.getAttribute('role'))).toBe(
        'menuitem'
      );
      await target.keyboard.press('Escape');
      await expect
        .poll(() => trigger.evaluate((node) => node === document.activeElement))
        .toBe(true);
    } finally {
      await context.close();
    }
  },
  120_000
);

it('a sheet stands 8 px inside the bottom of the stage and not of the window', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const target = await context.newPage();
    await target.goto(base + page('drawer'), { waitUntil: 'domcontentloaded' });
    const trigger = target.locator('.proto-previewer [aria-haspopup="dialog"]').first();
    await trigger.click({ timeout: 60_000 });
    await expect.poll(async () => (await measure(target)).panels.length).toBeGreaterThan(1);
    await expect
      .poll(async () => {
        const { stage, panels } = await measure(target);
        const sheet = panels.find(({ height }) => height < stage.height)!;
        return [sheet.width - stage.width, sheet.y + sheet.height - stage.y - stage.height];
      })
      .toEqual([-16, -8]);
  } finally {
    await context.close();
  }
}, 120_000);
