// @vitest-environment node
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser, startServer, stopServer } from '../helpers/browser-harness';

const route = '/en/ui-libraries/liquid-glass/number-field/';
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

it('edits and steps one compiled Number Field on its public documentation page', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  try {
    const origin = new URL(baseUrl).origin;
    await page.route(/^https?:/, (request) =>
      new URL(request.request().url()).origin === origin ? request.continue() : request.abort()
    );
    await page.goto(baseUrl + route, { waitUntil: 'domcontentloaded', timeout: 180_000 });
    const demo = page.locator('[data-demo-id="demo-liquid-glass-number-field"]').first();
    await demo.scrollIntoViewIfNeeded();
    const compiled = (part: string) => demo.locator('wc-liquid-glass-number-field-' + part);
    const input = compiled('input').locator('input:not([type=hidden])');
    await input.waitFor({ timeout: 120_000 });
    for (const part of ['root', 'label', 'input', 'increment', 'decrement']) {
      expect(await compiled(part).count(), part).toBe(1);
    }
    // A Compiler toggle alone is not evidence: an Adapter fallback has a distinct tag.
    const expectValue = async (value: number) => {
      await page.waitForFunction(
        (expected) => {
          const owner = document.querySelector<
            HTMLElement & { value: number; getValue: () => number }
          >('[data-demo-id="demo-liquid-glass-number-field"] wc-liquid-glass-number-field-root');
          const editor = owner?.querySelector<HTMLInputElement>(
            'wc-liquid-glass-number-field-input input:not([type=hidden])'
          );
          return (
            owner?.value === expected &&
            owner.getValue() === expected &&
            editor?.value === String(expected)
          );
        },
        value,
        { timeout: 20_000 }
      );
    };
    await expectValue(12);
    await input.fill('47');
    await input.press('Enter');
    await input.blur();
    await expectValue(47);
    await compiled('increment').click();
    await expectValue(48);
    await compiled('decrement').click();
    await expectValue(47);
    if (process.env.PROTO_UI_NUMBER_FIELD_SCREENSHOT)
      await page.screenshot({ path: process.env.PROTO_UI_NUMBER_FIELD_SCREENSHOT });
  } finally {
    await page.close();
  }
}, 240_000);
