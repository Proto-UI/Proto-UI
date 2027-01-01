// @vitest-environment node
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser, selectRuntime, startServer, stopServer } from '../helpers/browser-harness';

const route = '/en/ui-libraries/liquid-glass/context-menu/';
let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  baseUrl = await startServer(route);
  browser = await launchBrowser();
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await stopServer();
});

it('compiles only the explicitly opaque Glass context menu; right click, select and Escape work on the authored page', async () => {
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  try {
    page.setDefaultTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/^https?:/, (request) =>
      new URL(request.request().url()).origin === new URL(baseUrl).origin
        ? request.continue()
        : request.abort()
    );
    await page.goto(baseUrl + route, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const demo = page.locator('[data-demo-id="demo-liquid-glass-context-menu-opaque"]').first();
    await demo.scrollIntoViewIfNeeded();
    const rootSelector = 'wc-compiled-liquid-glass-context-menu-root';
    try {
      await selectRuntime(page, demo, 'wc', rootSelector, 1);
    } catch (error) {
      const observed = await demo.evaluate((previewer) => ({
        engines: [...previewer.querySelectorAll('[role=tab]')].map((el) => [
          el.textContent?.trim(),
          el.getAttribute('aria-selected'),
        ]),
        tags: [...(previewer.querySelector('.host')?.querySelectorAll('*') ?? [])]
          .map((el) => el.tagName)
          .filter((tag) => tag.startsWith('WC-')),
        message: previewer.querySelector('.host')?.textContent?.slice(0, 400),
      }));
      throw new Error(
        'Context Menu preview did not commit the expected renderer: ' +
          JSON.stringify({ observed, errors }),
        { cause: error }
      );
    }
    const compiled = demo.locator('.host ' + rootSelector);
    const trigger = compiled.getByText('Opaque surface', { exact: true });
    await trigger.waitFor();
    expect(await demo.getByText('Auto (Liquid Glass)', { exact: true }).count()).toBeGreaterThan(0);
    expect(await compiled.getByText('Auto (Liquid Glass)', { exact: true }).count()).toBe(0);
    const visibleMenu = page.getByRole('menu');
    // Keep the full preview visible before opening; element screenshots otherwise
    // scroll after the viewport-positioned popup has already opened.
    await demo.evaluate((element) =>
      element.scrollIntoView({ block: 'center', behavior: 'instant' })
    );
    async function openAt(x: number, y: number) {
      const box = await trigger.boundingBox();
      if (!box) throw new Error('The menu trigger is not visible');
      const point = { x: box.x + x, y: box.y + y };
      await page.mouse.click(point.x, point.y, { button: 'right' });
      await visibleMenu.waitFor();
      await expect
        .poll(
          async () => {
            const rect = await visibleMenu.boundingBox();
            if (!rect) return Number.POSITIVE_INFINITY;
            return Math.max(
              rect.x - point.x,
              point.x - (rect.x + rect.width),
              rect.y - point.y,
              point.y - (rect.y + rect.height),
              0
            );
          },
          { timeout: 5_000, message: 'The Context Menu must stay next to the actual pointer' }
        )
        .toBeLessThan(20);
    }
    await openAt(12, 12);
    const copy = page.getByRole('menuitem', { name: 'Copy', exact: true });
    await copy.click();
    await visibleMenu.waitFor({ state: 'hidden' });
    await openAt(30, 28);
    await page.getByRole('menuitem', { name: 'Paste', exact: true }).waitFor();
    if (process.env.PROTO_UI_GLASS_CONTEXT_SCREENSHOT) {
      await demo.screenshot({ path: process.env.PROTO_UI_GLASS_CONTEXT_SCREENSHOT });
    }
    await page.keyboard.press('Escape');
    await visibleMenu.waitFor({ state: 'hidden' });
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 240_000);
