// @vitest-environment node
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser, selectRuntime, startServer, stopServer } from '../helpers/browser-harness';

const route = '/en/ui-libraries/liquid-glass/select/';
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

it('uses namespaced compiled Glass Select and keeps the authored label through close and reopen', async () => {
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  try {
    // Cold, on-demand docs may hydrate after the static preview is visible.
    page.setDefaultTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/^https?:/, (request) =>
      new URL(request.request().url()).origin === new URL(baseUrl).origin
        ? request.continue()
        : request.abort()
    );
    await page.goto(baseUrl + route, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const demo = page.locator('[data-demo-id="demo-liquid-glass-select"]').first();
    await demo.scrollIntoViewIfNeeded({ timeout: 120_000 });
    await selectRuntime(page, demo, 'wc', '[role="combobox"]', 1);
    const root = demo.locator('.host wc-compiled-liquid-glass-select-root');
    const control = root.getByRole('combobox', { name: 'Produce selector' });
    await control.waitFor();
    expect((await control.innerText()).trim()).toBe('Apple');
    expect(await control.getAttribute('aria-expanded')).toBe('false');
    await control.click();
    const banana = page.getByRole('option', { name: 'Banana', exact: true });
    await banana.click();
    await expect.poll(async () => (await control.innerText()).trim()).toBe('Banana');
    await expect.poll(() => control.getAttribute('aria-expanded')).toBe('false');
    // Wait for the real exit instead of assuming that aria=false has finished the leave animation.
    await banana.waitFor({ state: 'hidden' });
    await control.click();
    await banana.waitFor();
    expect(await banana.getAttribute('aria-selected')).toBe('true');
    expect(
      await page.getByRole('option', { name: 'Apple', exact: true }).getAttribute('aria-selected')
    ).toBe('false');
    expect(errors).toEqual([]);
    if (process.env.PROTO_UI_GLASS_SELECT_SCREENSHOT)
      await demo.screenshot({ path: process.env.PROTO_UI_GLASS_SELECT_SCREENSHOT });
  } finally {
    await page.close();
  }
}, 240_000);
