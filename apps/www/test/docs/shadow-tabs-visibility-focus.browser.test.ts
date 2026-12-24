// @vitest-environment node
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, startServer, stopServer } from '../helpers/browser-harness';
import { runShadowTabsJourney, runShadowTabsSizeControl } from '../../../../scripts/analysis/shadow-tabs-journey.mjs';

let browser: Browser;
let baseUrl: string;
beforeAll(async () => {
  baseUrl = await startServer('/zh-cn/internal/shadow-split/');
  browser = await launchBrowser();
}, 150_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

describe.sequential('Complete Tabs and settings native acceptance paths', () => {
  for (const locale of ['zh-cn', 'en'])
    it(`${locale}: rejects matched wrong Switch geometry and restores the source recipe`, async () => {
      const context = await browser.newContext({
        colorScheme: 'light',
        viewport: { width: 1440, height: 1000 },
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto(`${baseUrl}/${locale}/internal/shadow-split/#shadow-split-tabs`);
        const control = await runShadowTabsSizeControl(page);
        console.log('S3 source-geometry calibration', JSON.stringify({ locale, ...control }));
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    }, 60_000);

  for (const locale of ['zh-cn', 'en'])
    for (const keepMounted of [false, true])
      it(`${locale}: Light/split/mixed with keepMounted=${keepMounted}`, async () => {
        const context = await browser.newContext({
          colorScheme: 'light',
          viewport: { width: 1440, height: 1000 },
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.goto(`${baseUrl}/${locale}/internal/shadow-split/#shadow-split-tabs`);
          // Matrix cells are lazy and are not this Tabs acceptance. The old
          // whole-page host predicate waited 60s for fixed-family projections
          // that are outside the section. The journey's ready flag is the gate.
          await page.waitForSelector('[data-shadow-tabs][data-ready="true"]', { timeout: 30_000 });
          page.on('framenavigated', (frame) => {
            if (frame === page.mainFrame())
              errors.push(`Unexpected navigation during S3: ${frame.url()}`);
          });
          await runShadowTabsJourney(page, { keepMounted });
          await page.setViewportSize({ width: 320, height: 900 });
          await page.waitForTimeout(300);
          expect(
            await page.locator('[data-shadow-tabs]').evaluate((el) => el.scrollWidth > el.clientWidth)
          ).toBe(false);
          expect(errors).toEqual([]);
        } finally {
          await context.close();
        }
      }, 150_000);
});
