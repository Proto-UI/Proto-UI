// @vitest-environment node

import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Browser, Locator } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  COLOR_SCHEMES,
  RUNTIMES,
  applyColorScheme,
  launchBrowser,
  selectRuntime,
  startServer,
  stopServer,
} from '../helpers/browser-harness';

const ROUTE = '/zh-cn/ui-libraries/brutalist/components/checkbox/';
const NARROW_WIDTH = 320;
const GEOMETRY_EPSILON = 0.5;
const MIN_NON_TEXT_CONTRAST = 3;
const EVIDENCE_DIRECTORY = resolve(
  process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR ?? resolve(process.cwd(), '.codex'),
  'brutalist-checkbox-browser-evidence'
);
const requestedRuntime = process.env.PROTO_UI_BRUTALIST_CHECKBOX_BROWSER_RUNTIME;
const TEST_RUNTIMES = requestedRuntime
  ? RUNTIMES.filter((runtime) => runtime === requestedRuntime)
  : RUNTIMES;

if (requestedRuntime && TEST_RUNTIMES.length === 0) {
  throw new Error(
    `PROTO_UI_BRUTALIST_CHECKBOX_BROWSER_RUNTIME must be one of ${RUNTIMES.join(', ')}; received ${requestedRuntime}.`
  );
}

type ElementGeometry = { x: number; y: number; width: number; height: number };

type SurfaceVariables = {
  background: string;
  color: string;
  border: string;
};

type SurfacePaint = {
  background: string;
  color: string;
  border: string;
  borderWidth: string;
  borderRadius: string;
  boxShadow: string;
  variables: {
    background: string;
    color: string;
    border: string;
  };
};

const RESTING_SURFACE = {
  background: 'transparent',
  color: '--pui-foreground',
  border: '--pui-border',
} as const;

const CHECKED_SURFACE = {
  background: '--pui-main',
  color: '--pui-main-foreground',
  border: '--pui-border',
} as const;

async function surfacePaint(locator: Locator, variables: SurfaceVariables): Promise<SurfacePaint> {
  return locator.evaluate((element, expectedVariables) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D context is required to resolve painted colours.');

    const paint = (color: string): string => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = '#000';
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data).join(',');
    };

    const style = getComputedStyle(element);
    // Lane variables live on the projected presentation scope, not :root; the
    // surface's own computed style is the consumer-owned theme boundary.
    return {
      background: paint(style.backgroundColor),
      color: paint(style.color),
      border: paint(style.borderTopColor),
      borderWidth: style.borderTopWidth,
      borderRadius: style.borderTopLeftRadius,
      boxShadow: style.boxShadow,
      variables: {
        background: paint(
          expectedVariables.background.startsWith('--')
            ? style.getPropertyValue(expectedVariables.background).trim()
            : expectedVariables.background
        ),
        color: paint(style.getPropertyValue(expectedVariables.color).trim()),
        border: paint(style.getPropertyValue(expectedVariables.border).trim()),
      },
    };
  }, variables);
}

async function geometry(locator: Locator, label: string): Promise<ElementGeometry> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${label}: expected visible rendered geometry.`);
  return box;
}

function expectStableGeometry(
  before: ElementGeometry,
  after: ElementGeometry,
  label: string
): void {
  for (const property of ['x', 'y', 'width', 'height'] as const) {
    expect(
      Math.abs(after[property] - before[property]),
      `${label}/${property}`
    ).toBeLessThanOrEqual(GEOMETRY_EPSILON);
  }
}

async function expectGlyphGeometry(control: Locator, label: string): Promise<void> {
  const root = await geometry(control, `${label}/root`);
  const svg = control.locator('svg');
  expect(await svg.count(), `${label}/glyph-count`).toBe(1);
  expect(await svg.getAttribute('aria-hidden'), `${label}/glyph-hidden`).toBe('true');
  expectStableGeometry(
    {
      x: root.x + (root.width - 16) / 2,
      y: root.y + (root.height - 16) / 2,
      width: 16,
      height: 16,
    },
    await geometry(svg, `${label}/svg`),
    `${label}/centered-glyph`
  );
}

async function foregroundBackgroundContrast(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const paint = (value: string): [number, number, number] => {
      const channels = value
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number);
      if (!channels || channels.length !== 3) throw new Error(`Unsupported CSS color: ${value}`);
      return channels as [number, number, number];
    };
    const luminance = ([red, green, blue]: [number, number, number]): number => {
      const linear = [red, green, blue].map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    const style = getComputedStyle(element);
    const foreground = luminance(paint(style.color));
    const background = luminance(paint(style.backgroundColor));
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });
}

function evidencePath(
  runtime: (typeof RUNTIMES)[number],
  colorScheme: (typeof COLOR_SCHEMES)[number],
  frame: string
): string {
  return join(EVIDENCE_DIRECTORY, `${runtime}-${colorScheme}-${frame}.png`);
}

let browser: Browser;
let baseUrl = '';

beforeAll(async () => {
  await mkdir(EVIDENCE_DIRECTORY, { recursive: true });
  baseUrl = await startServer(ROUTE);
  browser = await launchBrowser();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

describe.sequential('Brutalist Checkbox browser acceptance', () => {
  it('renders state, contrast, focus, and one accessible control in every public runtime', async () => {
    const context = await browser.newContext({ viewport: { width: NARROW_WIDTH, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${baseUrl}${ROUTE}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const previewer = page.locator('[data-previewer-id]').first();
    await previewer.waitFor({ state: 'visible', timeout: 120_000 });

    try {
      await previewer.scrollIntoViewIfNeeded();
      for (const runtime of TEST_RUNTIMES) {
        await selectRuntime(page, previewer, runtime, '[role="checkbox"]', 5);
        await page.waitForFunction(
          () =>
            [
              ...(document
                .querySelector('[data-previewer-id]')
                ?.querySelectorAll('[role="checkbox"]') ?? []),
            ]
              .map((checkbox) => checkbox.querySelectorAll('svg path').length)
              .join(',') === '0,1,1,1,1',
          undefined,
          { timeout: 10_000 }
        );

        const checkboxes = previewer.locator('[role="checkbox"]');
        const facts = await checkboxes.evaluateAll((roots) =>
          roots.map((root) => {
            const indicator = root.querySelector<HTMLElement>(':scope > [data-pui-root]');
            return {
              checked: root.getAttribute('aria-checked'),
              disabled: root.getAttribute('aria-disabled'),
              tabIndex: (root as HTMLElement).tabIndex,
              indicatorRole: indicator?.getAttribute('role') ?? null,
              indicatorAriaChecked: indicator?.getAttribute('aria-checked') ?? null,
              nestedTabStops: [...root.querySelectorAll<HTMLElement>('*')].filter(
                (element) => element.tabIndex >= 0
              ).length,
              glyphCount: indicator?.querySelectorAll('svg path').length ?? 0,
              glyphHidden: indicator?.querySelector('svg')?.getAttribute('aria-hidden') ?? null,
              glyphPath: indicator?.querySelector('svg path')?.getAttribute('d') ?? null,
            };
          })
        );

        expect(
          facts.map((fact) => fact.checked),
          `${runtime}/aria-checked`
        ).toEqual(['false', 'true', 'mixed', 'true', 'true']);
        expect(
          facts.map((fact) => fact.disabled),
          `${runtime}/aria-disabled`
        ).toEqual(['false', 'false', 'false', 'true', 'false']);
        expect(
          facts.map((fact) => fact.tabIndex),
          `${runtime}/tab-order`
        ).toEqual([0, 0, 0, -1, 0]);
        for (const [index, fact] of facts.entries()) {
          expect(fact.indicatorRole, `${runtime}/indicator-role-${index}`).toBeNull();
          expect(
            fact.indicatorAriaChecked,
            `${runtime}/indicator-aria-checked-${index}`
          ).toBeNull();
          expect(fact.nestedTabStops, `${runtime}/nested-tab-stops-${index}`).toBe(0);
          if (fact.glyphCount > 0) {
            expect(fact.glyphHidden, `${runtime}/glyph-hidden-${index}`).toBe('true');
          }
        }
        expect(
          facts.map((fact) => fact.glyphCount),
          `${runtime}/glyph-count`
        ).toEqual([0, 1, 1, 1, 1]);
        expect(facts[2].glyphPath, `${runtime}/mixed-glyph`).toBe('M5 12h14');

        const checkbox = checkboxes.first();
        const row = checkbox.locator('xpath=..');
        const mixedCheckbox = checkboxes.nth(2);
        const mixedRow = mixedCheckbox.locator('xpath=..');
        await row.scrollIntoViewIfNeeded();

        for (const colorScheme of COLOR_SCHEMES) {
          const label = `${runtime}/${colorScheme}`;
          await applyColorScheme(page, colorScheme);
          if ((await checkbox.getAttribute('aria-checked')) !== 'false') await checkbox.click();

          const surfaces = [
            ['resting', checkboxes.first(), RESTING_SURFACE],
            ['checked', checkboxes.nth(1), CHECKED_SURFACE],
          ] as const;
          for (const [state, surface, variables] of surfaces) {
            const paint = await surfacePaint(surface, variables);
            expect(paint.background, `${label}/${state}/background`).toBe(
              paint.variables.background
            );
            expect(paint.color, `${label}/${state}/color`).toBe(paint.variables.color);
            expect(paint.border, `${label}/${state}/border`).toBe(paint.variables.border);
            expect(paint.borderWidth, `${label}/${state}/border-width`).toBe('2px');
            expect(paint.borderRadius, `${label}/${state}/border-radius`).toBe('0px');
            expect(paint.boxShadow, `${label}/${state}/flat-surface`).toBe('none');

            const box = await geometry(surface, `${label}/${state}/geometry`);
            expect(Math.abs(box.width - 20), `${label}/${state}/width`).toBeLessThanOrEqual(
              GEOMETRY_EPSILON
            );
            expect(Math.abs(box.height - 20), `${label}/${state}/height`).toBeLessThanOrEqual(
              GEOMETRY_EPSILON
            );
          }

          expect(
            await foregroundBackgroundContrast(mixedCheckbox),
            `${label}/mixed-contrast`
          ).toBeGreaterThanOrEqual(MIN_NON_TEXT_CONTRAST);
          await expectGlyphGeometry(mixedCheckbox, `${label}/mixed`);
          await mixedRow.screenshot({
            path: evidencePath(runtime, colorScheme, 'mixed'),
            animations: 'disabled',
            caret: 'hide',
            scale: 'css',
          });

          await page.keyboard.press('Tab');
          await checkbox.focus();
          await page.waitForFunction(
            () =>
              document
                .querySelector('[data-previewer-id] [role="checkbox"]')
                ?.hasAttribute('data-focus-visible') === true,
            undefined,
            { timeout: 10_000 }
          );
          expect(
            await checkbox.evaluate((element) => getComputedStyle(element).boxShadow),
            `${label}/focus-ring`
          ).not.toBe('none');
          await checkbox.evaluate((element) => (element as HTMLElement).blur());

          const beforeGeometry = await geometry(checkbox, `${label}/before`);
          const beforeShadow = await checkbox.evaluate(
            (element) => getComputedStyle(element).boxShadow
          );
          const target = await geometry(checkbox, `${label}/pointer-target`);
          await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
          await page.mouse.down();
          try {
            await page.waitForFunction(
              () =>
                document
                  .querySelector('[data-previewer-id] [role="checkbox"]')
                  ?.hasAttribute('data-pressed') === true,
              undefined,
              { timeout: 10_000 }
            );
            expectStableGeometry(
              beforeGeometry,
              await geometry(checkbox, `${label}/pressed`),
              `${label}/pressed`
            );
            expect(
              await checkbox.evaluate((element) => getComputedStyle(element).boxShadow),
              `${label}/press preserves shadow`
            ).toBe(beforeShadow);
            await row.screenshot({
              path: evidencePath(runtime, colorScheme, 'pressed'),
              animations: 'disabled',
              caret: 'hide',
              scale: 'css',
            });
          } finally {
            await page.mouse.up();
          }

          await page.waitForFunction(
            () =>
              document
                .querySelector('[data-previewer-id] [role="checkbox"]')
                ?.getAttribute('aria-checked') === 'true',
            undefined,
            { timeout: 10_000 }
          );
          expectStableGeometry(
            beforeGeometry,
            await geometry(checkbox, `${label}/settled`),
            `${label}/settled`
          );
          expect(
            await foregroundBackgroundContrast(checkbox),
            `${label}/checked-contrast`
          ).toBeGreaterThanOrEqual(MIN_NON_TEXT_CONTRAST);
          expect(
            await checkbox.locator('svg path').getAttribute('d'),
            `${label}/checked-glyph`
          ).toBe('m20 6-11 11-5-5');
          await expectGlyphGeometry(checkbox, `${label}/checked`);
          await row.screenshot({
            path: evidencePath(runtime, colorScheme, 'checked'),
            animations: 'disabled',
            caret: 'hide',
            scale: 'css',
          });

          await checkbox.focus();
          await page.keyboard.press('Enter');
          expect(await checkbox.getAttribute('aria-checked'), `${label}/enter`).toBe('true');
          expect(await checkbox.locator('svg path').getAttribute('d'), `${label}/enter-glyph`).toBe(
            'm20 6-11 11-5-5'
          );
          await page.keyboard.press('Space');
          await expect.poll(() => checkbox.getAttribute('aria-checked')).toBe('false');
          await expect.poll(() => checkbox.locator('svg path').count()).toBe(0);
          expect(
            await checkbox.evaluate((element) => document.activeElement === element),
            `${label}/space-focus`
          ).toBe(true);
          expectStableGeometry(
            beforeGeometry,
            await geometry(checkbox, `${label}/space`),
            `${label}/space`
          );
          // The next scheme starts by measuring the unfocused control.
          await checkbox.blur();
          await expect.poll(() => checkbox.getAttribute('data-focus-visible')).toBeNull();

          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth
            ),
            `${label}/document-overflow`
          ).toBe(0);
        }
      }
    } finally {
      await context.close();
    }
  }, 240_000);

  it('renders mixed dash precedence when both defaultChecked and defaultIndeterminate are true across all public runtimes', async () => {
    const context = await browser.newContext({ viewport: { width: NARROW_WIDTH, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${baseUrl}${ROUTE}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const previewer = page.locator('[data-previewer-id]').first();
    await previewer.waitFor({ state: 'visible', timeout: 120_000 });
    await previewer.scrollIntoViewIfNeeded();
    await previewer
      .locator('[role="checkbox"]')
      .first()
      .waitFor({ state: 'visible', timeout: 30_000 });

    try {
      for (const runtime of TEST_RUNTIMES) {
        const result = await page.evaluate(async (targetRuntime) => {
          const { renderDemo } = await new Function('url', 'return import(url)')(
            '/src/components/PrototypePreviewer/demo-renderer.ts'
          );
          const host = document.createElement('div');
          host.dataset.mixedPrecedenceHost = targetRuntime;
          document.body.appendChild(host);
          const rendered = await renderDemo({
            runtime: targetRuntime,
            host,
            demo: {
              type: 'demo',
              root: {
                kind: 'proto',
                prototypeId: 'brutalist-checkbox-root',
                props: { defaultChecked: true, defaultIndeterminate: true },
                children: [
                  { kind: 'proto', prototypeId: 'brutalist-checkbox-indicator' },
                  { kind: 'box', className: 'sr-only', children: ['Mixed precedence'] },
                ],
              },
            },
          });
          try {
            const deadline = Date.now() + 10_000;
            let root: HTMLElement | null = null;
            let indicator: HTMLElement | null = null;
            while (Date.now() < deadline) {
              root = host.querySelector<HTMLElement>('[role="checkbox"]');
              indicator = root?.querySelector<HTMLElement>(':scope > [data-pui-root]') ?? null;
              if (root && indicator && indicator.querySelectorAll('svg path').length > 0) break;
              await new Promise((resolve) => setTimeout(resolve, 25));
            }
            return {
              checked: root?.hasAttribute('data-checked') ?? false,
              indeterminate: root?.hasAttribute('data-indeterminate') ?? false,
              ariaChecked: root?.getAttribute('aria-checked') ?? null,
              glyphPaths: [...(indicator?.querySelectorAll('svg path') ?? [])].map(
                (path) => path.getAttribute('d') ?? ''
              ),
            };
          } finally {
            await rendered.destroy();
            host.remove();
          }
        }, runtime);

        expect(result.checked, `${runtime}/both-defaults-checked`).toBe(true);
        expect(result.indeterminate, `${runtime}/both-defaults-indeterminate`).toBe(true);
        expect(result.ariaChecked, `${runtime}/both-defaults-aria-checked`).toBe('mixed');
        expect(result.glyphPaths, `${runtime}/mixed-precedence`).toEqual(['M5 12h14']);
      }
    } finally {
      await context.close();
    }
  }, 120_000);
});
