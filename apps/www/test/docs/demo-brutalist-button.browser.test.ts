// @vitest-environment node

import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  launchBrowser,
  openRoute,
  runtimeSelectTrigger,
  selectRuntime,
  startServer,
  stopServer,
  type RuntimeId,
} from '../helpers/browser-harness';

const BUTTON_ROUTE = '/en/ui-libraries/brutalist/components/button/';
const BUTTON_SELECTOR =
  '[data-projection-content] .pui-runtime-preview-surface[data-demo-ref="__website_runtime_preview_surface__"] [data-pui-root]';
const BUTTON_COUNT = 10;
const BUTTON_RUNTIMES = ['wc', 'react', 'vue', 'vue2'] as const satisfies readonly RuntimeId[];
const VIEWPORT = { width: 1440, height: 900 } as const;
const EVIDENCE_DIR = process.env.PROTO_UI_BROWSER_EVIDENCE_DIR;

type ButtonStyle = Readonly<{
  backgroundColor: string;
  backgroundImage: string;
  borderColor: string;
  borderRadius: string;
  borderStyle: string;
  borderWidth: string;
  boxShadow: string;
  color: string;
  opacity: string;
  pointerEvents: string;
  transform: string;
}>;

let browser: Browser;
let baseUrl: string;

async function styleOf(button: Locator): Promise<ButtonStyle> {
  return button.evaluate((element: HTMLElement) => {
    const style = getComputedStyle(element);
    return {
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      borderColor: style.borderTopColor,
      borderRadius: style.borderTopLeftRadius,
      borderStyle: style.borderTopStyle,
      borderWidth: style.borderTopWidth,
      boxShadow: style.boxShadow,
      color: style.color,
      opacity: style.opacity,
      pointerEvents: style.pointerEvents,
      transform: style.transform,
    };
  });
}

// State feedback precedes a real CSS transition. Observe its exact painted
// endpoint without sleeping, re-triggering input, or weakening the assertions.
async function settledStyleOf(
  button: Locator,
  settled: (style: ButtonStyle) => boolean
): Promise<ButtonStyle> {
  let last: ButtonStyle | undefined;
  await expect
    .poll(
      async () => {
        last = await styleOf(button);
        return settled(last) ? null : last;
      },
      { timeout: 2000, interval: 20 }
    )
    .toBeNull();
  if (!last) throw new Error('No Button paint was sampled.');
  return last;
}
function shadowCleared(shadow: string): boolean {
  return shadow === 'none' || /^(?:rgba?\(0, 0, 0(?:, 0)?\) 0px 0px 0px 0px(?:, )?)+$/.test(shadow);
}

function geometryOf(style: ButtonStyle) {
  return {
    borderColor: style.borderColor,
    borderRadius: style.borderRadius,
    borderStyle: style.borderStyle,
    borderWidth: style.borderWidth,
    boxShadow: style.boxShadow,
    transform: style.transform,
  };
}

async function resolvedTokenColors(
  surface: Locator,
  tokens: readonly `--pui-${string}`[]
): Promise<string[]> {
  // Lane variables live on the projected presentation scope, not :root; read
  // them from the surface and normalize through a 1x1 canvas so a hex token
  // compares cleanly with the serialized boxShadow layers.
  return surface.evaluate((element, colorTokens) => {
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
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    };
    const style = getComputedStyle(element);
    return colorTokens.map((token) => {
      const value = style.getPropertyValue(token).trim();
      if (!value) throw new Error(`Theme token ${token} is unavailable on the projected surface.`);
      return paint(value);
    });
  }, tokens);
}
async function persistFrame(locator: Locator, runtime: RuntimeId, frame: string): Promise<void> {
  if (!EVIDENCE_DIR) return;
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await locator.screenshot({ path: join(EVIDENCE_DIR, `${runtime}-${frame}.png`) });
}

async function waitForState(
  page: Page,
  index: number,
  attribute: 'data-focus-visible' | 'data-hovered' | 'data-pressed',
  present: boolean
): Promise<void> {
  await page.waitForFunction(
    ({ attributeName, buttonIndex, shouldBePresent, selector }) => {
      const button = document.querySelectorAll<HTMLElement>(selector)[buttonIndex];
      return button?.hasAttribute(attributeName) === shouldBePresent;
    },
    {
      attributeName: attribute,
      buttonIndex: index,
      selector: BUTTON_SELECTOR,
      shouldBePresent: present,
    },
    { timeout: 10_000 }
  );
}

beforeAll(async () => {
  baseUrl = await startServer(BUTTON_ROUTE);
  browser = await launchBrowser();
}, 150_000);

afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

describe.sequential('Brutalist Button browser regressions', () => {
  for (const runtime of BUTTON_RUNTIMES) {
    it(`preserves visual and interaction projections in ${runtime}`, async () => {
      const { context, page, previewer } = await openRoute(
        browser,
        baseUrl,
        BUTTON_ROUTE,
        VIEWPORT
      );

      try {
        await selectRuntime(page, previewer, runtime, BUTTON_SELECTOR, BUTTON_COUNT);

        const buttons = previewer.locator(BUTTON_SELECTOR);
        await expect(buttons.count()).resolves.toBe(BUTTON_COUNT);
        const solid = buttons.nth(0);
        const disabledSolid = buttons.nth(8);
        const interactionFrame = previewer.locator('.host');

        expect(
          await buttons.evaluateAll((elements) =>
            elements.map((element) => getComputedStyle(element).backgroundImage)
          ),
          `${runtime}/flat-fills`
        ).toEqual(Array(BUTTON_COUNT).fill('none'));

        // Selecting the runtime can leave the pointer over the first button;
        // park it at the origin so "resting" is measured without hover state.
        await page.mouse.move(0, 0);
        await waitForState(page, 0, 'data-hovered', false);
        const resting = await settledStyleOf(
          solid,
          (style) =>
            style.transform === 'none' &&
            /(?:^|, )rgb\(0, 0, 0\) 4px 4px 0px 0px$/.test(style.boxShadow)
        );
        expect(resting, `${runtime}/rest`).toMatchObject({
          borderColor: 'rgb(0, 0, 0)',
          borderRadius: '5px',
          borderStyle: 'solid',
          borderWidth: '2px',
          transform: 'none',
        });
        expect(resting.boxShadow, `${runtime}/rest-hard-shadow`).toMatch(
          /(?:^|, )rgb\(0, 0, 0\) 4px 4px 0px 0px$/
        );
        await persistFrame(interactionFrame, runtime, 'rest');

        await solid.hover();
        await waitForState(page, 0, 'data-hovered', true);
        const hovered = await settledStyleOf(
          solid,
          (style) =>
            style.transform === 'matrix(1, 0, 0, 1, 4, 4)' && shadowCleared(style.boxShadow)
        );
        expect(
          hovered.boxShadow === 'none' ||
            /^(?:rgba?\(0, 0, 0(?:, 0)?\) 0px 0px 0px 0px(?:, )?)+$/.test(hovered.boxShadow)
        ).toBe(true);
        expect(hovered.boxShadow, `${runtime}/hover-shadow-delta`).not.toBe(resting.boxShadow);
        expect(hovered.transform, `${runtime}/hover-transform`).toBe('matrix(1, 0, 0, 1, 4, 4)');
        expect(hovered.transform, `${runtime}/hover-transform-delta`).not.toBe(resting.transform);
        await persistFrame(interactionFrame, runtime, 'hover');

        const bounds = await solid.boundingBox();
        expect(bounds, `${runtime}/button-bounds`).not.toBeNull();
        await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
        await page.mouse.down();
        await waitForState(page, 0, 'data-pressed', true);
        const pressed = await settledStyleOf(
          solid,
          (style) => style.transform === hovered.transform && style.boxShadow === hovered.boxShadow
        );
        expect(
          pressed.boxShadow === 'none' ||
            /^(?:rgba?\(0, 0, 0(?:, 0)?\) 0px 0px 0px 0px(?:, )?)+$/.test(pressed.boxShadow),
          `${runtime}/pressed-shadow-cleared`
        ).toBe(true);
        expect(pressed.boxShadow, `${runtime}/pressed-shadow-delta`).toBe(hovered.boxShadow);
        expect(pressed.transform, `${runtime}/pressed-transform`).toBe('matrix(1, 0, 0, 1, 4, 4)');
        expect(pressed.transform, `${runtime}/pressed-transform-delta`).toBe(hovered.transform);
        await persistFrame(interactionFrame, runtime, 'pressed');

        await page.mouse.up();
        await waitForState(page, 0, 'data-pressed', false);
        const settled = await settledStyleOf(
          solid,
          (style) => style.transform === hovered.transform && style.boxShadow === hovered.boxShadow
        );
        expect(settled.boxShadow, `${runtime}/settled-shadow`).toBe(hovered.boxShadow);
        expect(settled.transform, `${runtime}/settled-transform`).toBe(hovered.transform);
        await persistFrame(interactionFrame, runtime, 'settled');

        await page.mouse.move(0, 0);
        await waitForState(page, 0, 'data-hovered', false);
        await runtimeSelectTrigger(previewer).focus();
        await page.keyboard.press('Tab');
        await waitForState(page, 0, 'data-focus-visible', true);
        const [ringOffsetColor, ringColor] = await resolvedTokenColors(solid, [
          '--pui-background',
          '--pui-ring',
        ]);
        if (!ringOffsetColor || !ringColor) {
          throw new Error('Expected resolved focus ring and ring-offset colors.');
        }
        expect(ringOffsetColor, `${runtime}/ring-offset-visible`).not.toMatch(
          /^(?:transparent|rgba\([^)]*, 0\))$/
        );
        expect(ringColor, `${runtime}/ring-visible`).not.toMatch(
          /^(?:transparent|rgba\([^)]*, 0\))$/
        );
        const focused = await settledStyleOf(
          solid,
          (style) =>
            style.transform === 'none' &&
            style.boxShadow.includes(`${ringOffsetColor} 0px 0px 0px 2px`) &&
            style.boxShadow.includes(`${ringColor} 0px 0px 0px 4px`)
        );
        expect(focused.boxShadow, `${runtime}/ring-offset`).toContain(
          `${ringOffsetColor} 0px 0px 0px 2px`
        );
        expect(focused.boxShadow, `${runtime}/ring`).toContain(`${ringColor} 0px 0px 0px 4px`);
        await persistFrame(interactionFrame, runtime, 'focus-visible');

        expect(await disabledSolid.getAttribute('data-disabled'), `${runtime}/disabled`).not.toBe(
          null
        );
        const disabled = await styleOf(disabledSolid);
        expect(disabled.opacity, `${runtime}/disabled-opacity`).toBe('0.5');
        expect(disabled.pointerEvents, `${runtime}/disabled-pointer-events`).toBe('none');
        expect(disabled.backgroundColor, `${runtime}/disabled-background`).toBe(
          resting.backgroundColor
        );
        expect(disabled.color, `${runtime}/disabled-foreground`).toBe(resting.color);
        expect(geometryOf(disabled), `${runtime}/disabled-geometry`).toEqual(geometryOf(resting));
      } finally {
        await context.close();
      }
    }, 90_000);
  }
});

describe.sequential('Brutalist Button consumer reflow', () => {
  for (const runtime of BUTTON_RUNTIMES) {
    it(`wraps all labels at 320px and 200% text without reducing targets in ${runtime}`, async () => {
      const { context, page, previewer } = await openRoute(
        browser,
        baseUrl,
        BUTTON_ROUTE,
        VIEWPORT
      );
      try {
        await selectRuntime(page, previewer, runtime, BUTTON_SELECTOR, BUTTON_COUNT);
        await page.mouse.move(0, 0);
        const buttons = previewer.locator(BUTTON_SELECTOR);
        const waitForSettledLayout = async () => {
          // Observe layout before checking native transitions so viewport and
          // root-font changes are sampled at their authored endpoint.
          await expect
            .poll(
              () =>
                buttons.evaluateAll((elements) => {
                  for (const element of elements) element.getBoundingClientRect();
                  return {
                    count: elements.length,
                    hasActiveAnimation: elements.some((element) =>
                      element
                        .getAnimations()
                        .some((animation) => animation.pending || animation.playState === 'running')
                    ),
                  };
                }),
              { timeout: 2000, interval: 20 }
            )
            .toEqual({ count: BUTTON_COUNT, hasActiveAnimation: false });
        };
        const dimensions = () =>
          buttons.evaluateAll((elements) =>
            elements.map((element) => {
              const rect = element.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            })
          );
        await page.evaluate(() => document.fonts.ready);
        await waitForSettledLayout();
        const desktop = await dimensions();
        const initialRootFont = await page.evaluate(
          () => getComputedStyle(document.documentElement).fontSize
        );
        const evidenceRoot = process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR ?? EVIDENCE_DIR;
        await page.setViewportSize({ width: 320, height: 1000 });
        for (const fontScale of [1, 2]) {
          await page.evaluate(
            (size) => {
              document.documentElement.style.fontSize = size;
            },
            `${parseFloat(initialRootFont) * fontScale}px`
          );
          await page.evaluate(() => document.fonts.ready);
          await waitForSettledLayout();
          const facts = await buttons.evaluateAll((elements) =>
            elements.map((element) => {
              const button = element as HTMLElement;
              const rect = button.getBoundingClientRect();
              const style = getComputedStyle(button);
              const canvas = button.closest<HTMLElement>('.pui-runtime-preview-surface')!;
              const frame = canvas.getBoundingClientRect();
              const frameStyle = getComputedStyle(canvas);
              const range = document.createRange();
              range.selectNodeContents(button);
              return {
                text: button.textContent?.trim(),
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
                height: rect.height,
                clientWidth: button.clientWidth,
                scrollWidth: button.scrollWidth,
                whiteSpace: style.whiteSpace,
                overflowX: style.overflowX,
                overflowY: style.overflowY,
                contentLeft:
                  frame.left +
                  parseFloat(frameStyle.borderLeftWidth) +
                  parseFloat(frameStyle.paddingLeft),
                contentRight:
                  frame.right -
                  parseFloat(frameStyle.borderRightWidth) -
                  parseFloat(frameStyle.paddingRight),
                textRects: Array.from(range.getClientRects(), (line) => ({
                  left: line.left,
                  right: line.right,
                  top: line.top,
                  bottom: line.bottom,
                })),
              };
            })
          );
          if (evidenceRoot) {
            const directory = join(evidenceRoot, 'brutalist-button-reflow');
            await mkdir(directory, { recursive: true });
            const name = `${runtime}-320-font-${fontScale * 100}`;
            await previewer.locator('.host').screenshot({ path: join(directory, `${name}.png`) });
            await writeFile(
              join(directory, `${name}.json`),
              JSON.stringify(
                {
                  schemaVersion: 1,
                  source: {
                    sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
                    dirty: !!execFileSync(
                      'git',
                      ['status', '--porcelain', '--untracked-files=all'],
                      { encoding: 'utf8' }
                    ).trim(),
                  },
                  capturedAt: new Date().toISOString(),
                  screenshot: `${name}.png`,
                  viewport: page.viewportSize(),
                  runtime,
                  fontScale,
                  facts,
                },
                null,
                2
              )
            );
          }
          expect(facts).toHaveLength(BUTTON_COUNT);
          expect(facts.at(-1)?.text).toBe('Disabled surface');
          for (const [index, fact] of facts.entries()) {
            const label = `${runtime}/${fontScale * 100}%/${fact.text}`;
            // Browser subpixel rounding is separate from the unchanged strict
            // page scrollWidth assertion below.
            expect(fact.left, label).toBeGreaterThanOrEqual(fact.contentLeft - 0.5);
            expect(fact.right, label).toBeLessThanOrEqual(fact.contentRight + 0.5);
            expect(fact.height, label).toBeGreaterThanOrEqual(
              desktop[index]!.height * fontScale - 0.5
            );
            expect(fact.scrollWidth, label).toBeLessThanOrEqual(fact.clientWidth);
            expect(['hidden', 'clip'].includes(fact.overflowX), label).toBe(false);
            expect(['hidden', 'clip'].includes(fact.overflowY), label).toBe(false);
            for (const line of fact.textRects) {
              expect(line.left, label).toBeGreaterThanOrEqual(fact.left - 0.5);
              expect(line.right, label).toBeLessThanOrEqual(fact.right + 0.5);
              expect(line.top, label).toBeGreaterThanOrEqual(fact.top - 0.5);
              expect(line.bottom, label).toBeLessThanOrEqual(fact.bottom + 0.5);
            }
          }
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth
            )
          ).toBeLessThanOrEqual(0);
        }
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('font-size');
        });
        await page.setViewportSize(VIEWPORT);
        await page.evaluate(() => document.fonts.ready);
        await waitForSettledLayout();
        const restored = await dimensions();
        expect(restored).toEqual(desktop);
      } finally {
        await context.close();
      }
    }, 90_000);
  }
});
