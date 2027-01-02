// @vitest-environment node
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  choosePreviewRuntime,
  launchBrowser,
  RUNTIMES,
  startServer,
  stopServer,
} from './helpers/browser-harness';

const route = '/en/ui-libraries/duostrap/resizable/';
let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  baseUrl = await startServer(route);
  browser = await launchBrowser();
}, 240_000);
afterAll(async () => {
  try {
    await browser?.close();
  } finally {
    await stopServer();
  }
});

it('official Resizable demo resizes from the keyboard with the four compiled Web hosts', async () => {
  const page = await browser.newPage();
  try {
    const response = await page.goto(baseUrl + route, { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBe(true);
    const demo = page.locator('[data-demo-id="demo-duostrap-resizable-handle"]').first();
    await demo.scrollIntoViewIfNeeded();
    const handle = demo.locator('[data-panel="preview"] [role="separator"][aria-valuenow]').first();
    for (const runtime of RUNTIMES) {
      await choosePreviewRuntime(page, demo, runtime);
      await expect
        .poll(
          () =>
            demo.evaluate(
              (
                e: HTMLElement & {
                  __previewer__?: { getCurrentRuntime(): string };
                }
              ) => e.__previewer__?.getCurrentRuntime()
            ),
          { timeout: 30_000 }
        )
        .toBe(runtime);
      await handle.waitFor();
      expect(await demo.locator('[data-preview-engine-note]').textContent()).toBe('');
      if (runtime === 'wc') {
        expect(
          await handle.evaluate(
            (e) =>
              !!e.closest('wc-duostrap-resizable-handle') ||
              (e.getRootNode() as ShadowRoot).host?.localName === 'wc-duostrap-resizable-handle'
          )
        ).toBe(true);
      }
      const before = Number(await handle.getAttribute('aria-valuenow'));
      await handle.focus();
      await handle.press('ArrowRight');
      await expect
        .poll(async () => Number(await handle.getAttribute('aria-valuenow')))
        .toBeGreaterThan(before);
    }
  } finally {
    await page.close();
  }
}, 180_000);
