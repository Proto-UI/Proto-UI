// @vitest-environment node

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyColorScheme,
  launchBrowser,
  openRoute,
  selectRuntime,
  startServer,
  stopServer,
} from '../helpers/browser-harness';

const ROUTE = '/en/ui-libraries/base/image/';
const RUNTIMES = ['wc', 'react', 'vue', 'vue2'] as const;
let browser: Browser;
let baseUrl = '';

async function selectImageRuntime(
  page: Page,
  previewer: Locator,
  runtime: (typeof RUNTIMES)[number]
): Promise<void> {
  const pageErrors: string[] = [];
  const onPageError = (error: Error) => pageErrors.push(error.message);
  page.on('pageerror', onPageError);
  try {
    // Preserve the shared helper's native control journey, exact count,
    // renderer identity predicate and 20-second deadline.
    await selectRuntime(page, previewer, runtime, 'img', 5);
  } catch (error) {
    // Collect only after failure so observation cannot turn an initial-mount
    // race into a passing selection by inserting an extra pre-click await.
    try {
      const facts = await previewer.evaluate((root) => {
        const host = root.querySelector<HTMLElement>('.host');
        const select = root.querySelector<HTMLElement>('[data-adapter-select-root]');
        const scope = root.querySelector<HTMLElement>('[data-projection-scope]');
        const roots = Array.from(host?.querySelectorAll<HTMLElement>('[data-pui-root]') ?? []);
        return {
          inited: (root as HTMLElement).dataset.inited,
          demoId: (root as HTMLElement).dataset.demoId,
          projectionMode: (root as HTMLElement).dataset.projectionMode,
          selectedValue: select?.dataset.value,
          projectionRuntime: scope?.dataset.projectionRuntime,
          projectionState: scope?.dataset.projectionState,
          hostImages: host?.querySelectorAll('img').length,
          hostVue3: host?.hasAttribute('data-v-app'),
          roots: roots.slice(0, 12).map((element) => ({
            tag: element.tagName,
            vue2: Boolean((element as HTMLElement & { __vue__?: unknown }).__vue__),
            vue3: element.closest('[data-v-app]') != null,
          })),
          previewError: host?.querySelector('pre')?.textContent?.slice(0, 2000),
          theme: document.documentElement.dataset.theme,
          viewport: { width: innerWidth, height: innerHeight },
        };
      });
      console.error(
        'Base Image runtime readiness failure',
        JSON.stringify({ runtime, facts, pageErrors })
      );
      const directory = process.env.PROTO_UI_IMAGE_SCREENSHOT_DIR;
      if (directory) {
        await mkdir(directory, { recursive: true });
        await previewer.screenshot({
          path: path.join(
            directory,
            `${runtime}-${facts.theme}-${facts.viewport.width}-readiness-failed.png`
          ),
          timeout: 2_000,
        });
      }
    } catch (diagnosticError) {
      console.error('Base Image readiness diagnostic unavailable', diagnosticError);
    }
    throw error;
  } finally {
    page.off('pageerror', onPageError);
  }
}

function physicalImage(previewer: Locator, ref: string): Locator {
  return previewer.locator(`img[data-demo-ref="${ref}"], [data-demo-ref="${ref}"] img`);
}

async function state(previewer: Locator, expected: string): Promise<void> {
  await expect
    .poll(() => previewer.locator('[data-demo-ref="status"]').textContent())
    .toBe(expected);
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
}

beforeAll(async () => {
  baseUrl = await startServer(ROUTE);
  browser = await launchBrowser();
}, 150_000);

afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

// T-IMAGE-VIEW-0001-CASE-PUBLIC-BROWSER
describe.sequential('Base Image public consumer browser evidence', () => {
  for (const runtime of RUNTIMES) {
    for (const scheme of ['light', 'dark'] as const) {
      for (const width of [1280, 390]) {
        it(`${runtime} projects fit, a11y, and resource transitions in ${scheme} at ${width}px`, async () => {
          const { context, page, previewer } = await openRoute(browser, baseUrl, ROUTE, {
            width,
            height: 900,
          });
          let release: (() => void) | undefined;
          try {
            await applyColorScheme(page, scheme);
            await selectImageRuntime(page, previewer, runtime);
            await state(previewer, 'idle');
            expect(await previewer.locator('.host img').count()).toBe(5);

            // P-BASE-IMAGE-DECLARATION/ALT-TEXT/FIT and D-IMAGE-VIEW-PROJECTION-0001-E.
            // Frame dimensions are authored by this demo, not Base Image defaults.
            const widths: number[] = [];
            for (const fit of ['contain', 'cover', 'fill']) {
              const image = physicalImage(previewer, `fit-${fit}`);
              expect(await image.count()).toBe(1);
              await expect
                .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
                .toBe(640);
              const facts = await image.evaluate((el) => {
                const image = el as HTMLImageElement;
                const rect = image.getBoundingClientRect();
                return {
                  fit: getComputedStyle(image).objectFit,
                  position: getComputedStyle(image).objectPosition,
                  height: rect.height,
                  width: rect.width,
                  alt: image.alt,
                  tabIndex: image.tabIndex,
                };
              });
              expect(facts).toMatchObject({
                fit,
                position: '50% 50%',
                height: 112,
                alt: `Mountains and a sun (${fit})`,
                tabIndex: -1,
              });
              expect(facts.width).toBeGreaterThan(0);
              widths.push(facts.width);
            }
            expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
            expect(await physicalImage(previewer, 'decorative').getAttribute('alt')).toBe('');
            expect(await previewer.locator('.host').getByRole('img').count()).toBe(4);

            const image = physicalImage(previewer, 'resource');
            const log = previewer.locator('[data-demo-ref="transitions"]');
            const load = previewer.getByRole('button', { name: 'Load landscape', exact: true });
            await load.press('Enter');
            await state(previewer, 'loaded');
            expect(await image.getAttribute('src')).toBe(
              '/images/base-image/landscape.svg?resource'
            );
            expect(await image.getAttribute('alt')).toBe('Selected illustration');
            expect(await log.textContent()).toBe('loading → loaded');
            expect(
              await previewer
                .getByRole('img', { name: 'Selected illustration', exact: true })
                .count()
            ).toBe(1);

            // Equal source synchronization cannot restart a settled request (C-IMAGE-VIEW-0001-E).
            await load.click();
            await settle(page);
            expect(await log.textContent()).toBe('loading → loaded');

            // Hold a real response, never substitute Image state or native decode.
            const pending = new Promise<void>((resolve) => {
              release = resolve;
            });
            await page.route('**/images/base-image/portrait.svg?resource', async (route) => {
              await pending;
              await route.continue();
            });
            await previewer.getByRole('button', { name: 'Replace source', exact: true }).click();
            await state(previewer, 'loading');
            expect(await image.getAttribute('src')).toBe(
              '/images/base-image/portrait.svg?resource'
            );
            expect(await log.textContent()).toBe('loading → loaded → loading');
            // Replacement clears the old visual (C-IMAGE-VIEW-0001-G).
            expect(await image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(0);
            release!();
            await state(previewer, 'loaded');
            expect(
              await image.evaluate((el) => [
                (el as HTMLImageElement).naturalWidth,
                (el as HTMLImageElement).naturalHeight,
              ])
            ).toEqual([320, 480]);
            expect(await log.textContent()).toBe('loading → loaded → loading → loaded');

            const screenshotDir = process.env.PROTO_UI_IMAGE_SCREENSHOT_DIR;
            if (screenshotDir) {
              await mkdir(screenshotDir, { recursive: true });
              await previewer.screenshot({
                path: path.join(screenshotDir, `${runtime}-${scheme}-${width}.png`),
                style: 'astro-dev-toolbar { visibility: hidden; }',
              });
            }
            // P-BASE-IMAGE-STATUS / C-IMAGE-VIEW-0001-F: failure and clear use the canonical surface.
            await previewer.getByRole('button', { name: 'Broken source', exact: true }).click();
            await state(previewer, 'error');
            expect(await image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(0);
            expect(await image.getAttribute('alt')).toBe('Selected illustration');
            expect(await log.textContent()).toBe(
              'loading → loaded → loading → loaded → loading → error'
            );
            await previewer
              .getByRole('button', { name: 'Clear source', exact: true })
              .press('Space');
            await state(previewer, 'idle');
            expect(await image.getAttribute('src')).toBeNull();
            expect(await log.textContent()).toBe(
              'loading → loaded → loading → loaded → loading → error → idle'
            );
            expect(await previewer.locator('.host img').count()).toBe(5);
            expect(
              await page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth
              )
            ).toBeLessThanOrEqual(0);
          } finally {
            release?.();
            await context.close();
          }
        }, 60_000);
      }
    }
  }

  it('keeps the Chinese page on the same four-adapter public demo', async () => {
    const { context, page, previewer } = await openRoute(
      browser,
      baseUrl,
      '/zh-cn/ui-libraries/base/image/',
      { width: 390, height: 900 }
    );
    try {
      await selectImageRuntime(page, previewer, 'vue2');
      // The shared documentation skeleton names the public props section API.
      // Keep its concrete field inventory bound to the same real Image demo.
      expect(await page.getByRole('heading', { name: 'API', exact: true }).count()).toBe(1);
      expect(await page.getByRole('columnheader', { name: '属性', exact: true }).count()).toBe(1);
      expect(
        await page.locator('.api-props-table tbody .api-props-table__name code').allTextContents()
      ).toEqual(['source', 'a11yMode', 'alternativeText', 'fit']);
      expect(await previewer.getAttribute('data-demo-id')).toBe('demo-base-image');
      expect(await physicalImage(previewer, 'fit-cover').getAttribute('alt')).toBe(
        'Mountains and a sun (cover)'
      );
    } finally {
      await context.close();
    }
  }, 60_000);
});
