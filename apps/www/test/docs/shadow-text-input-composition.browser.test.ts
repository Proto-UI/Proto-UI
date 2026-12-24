// @vitest-environment node
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, startServer, stopServer } from '../helpers/browser-harness';
import { runShadowTextInputJourney } from '../../../../scripts/analysis/shadow-text-input-journey.mjs';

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
describe.sequential('Native editor acceptance paths', () => {
  for (const locale of ['zh-cn', 'en'])
    it(`${locale}: Light/split/mixed native editing`, async () => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1100 },
        colorScheme: 'light',
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      try {
        await page.goto(`${baseUrl}/${locale}/internal/shadow-split/#shadow-split-text-input`);
        const scene = page.locator('[data-shadow-text-input]');
        // S5 needs its twelve native editors, independently of the full Matrix gate.
        // Start all waits together so readiness retains one 60-second deadline.
        try {
          await Promise.all(
            ['light', 'split', 'mixed'].flatMap((profile) =>
              ['input', 'base', 'styled', 'tab'].map((component) =>
                scene
                  .locator(
                    `[data-s5-profile=${profile}] [data-s5-component=${component}] ${
                      component === 'input' ? 'input' : 'textarea'
                    }`
                  )
                  .waitFor({ state: 'visible', timeout: 60_000 })
              )
            )
          );
        } catch (cause) {
          const previewErrors = await scene
            .locator('pre, [data-preview-recovery]')
            .allTextContents();
          throw new Error(
            `S5 native editor readiness failed. Page errors: ${JSON.stringify(errors)}. ` +
              `Scene errors: ${JSON.stringify(previewErrors)}`,
            { cause }
          );
        }
        page.on('framenavigated', (frame) => {
          if (frame === page.mainFrame()) errors.push(`Unexpected navigation: ${frame.url()}`);
        });
        await runShadowTextInputJourney(page);
        await page.setViewportSize({ width: 320, height: 900 });
        await page.waitForTimeout(250);
        expect(
          await page.locator('[data-shadow-text-input]').evaluate((el) => el.scrollWidth > el.clientWidth)
        ).toBe(false);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    }, 150_000);
});
