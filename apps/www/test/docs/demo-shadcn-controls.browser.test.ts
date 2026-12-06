// @vitest-environment node

import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { copySourceBindingIssues } from './copy-command-evidence';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  RUNTIMES,
  applyColorScheme,
  launchBrowser,
  openRoute,
  selectRuntime,
  startServer,
  stopServer,
} from '../helpers/browser-harness';

const TEXTAREA_ROUTE = '/en/ui-libraries/shadcn/textarea/';
const CHECKBOX_ROUTE = '/en/ui-libraries/shadcn/checkbox/';

// The current public hero owns a local Runtime toolbar. Checkbox mixed state
// lives in its separate controlled example; all five semantic cases remain.
async function selectPublicControlRuntime(
  page: Page,
  previewer: Locator,
  runtime: (typeof RUNTIMES)[number],
  readySelector: string,
  expectedCount: number
): Promise<void> {
  expect(await previewer.getAttribute('data-projection-toolbar')).toBe('true');
  await selectRuntime(page, previewer, runtime, readySelector, expectedCount);
  if (readySelector === '[role="checkbox"]') {
    const controlled = page.locator('[data-demo-id="demo-shadcn-checkbox-controlled"]');
    await selectRuntime(page, controlled, runtime, '[role="checkbox"]', 1);
  }
}

/** Semantic order: hero unchecked/checked, controlled mixed, hero disabled/card. */
function checkboxLocators(page: Page): Locator[] {
  const hero = page.locator('[data-demo-id="demo-shadcn-checkbox"] .host [role="checkbox"]');
  const mixed = page.locator(
    '[data-demo-id="demo-shadcn-checkbox-controlled"] .host [role="checkbox"]'
  );
  return [hero.nth(0), hero.nth(1), mixed, hero.nth(2), hero.nth(3)];
}

const UNCHECKED = 0;
const CHECKED = 1;
const MIXED = 2;
const DISABLED = 3;
const FOCUS_TARGET = 4;
const CHECKBOX_COUNT = 5;

/** The demo selects Rhea: these two properties, 200ms, and the generated easing. */
const TRANSITION_PROPERTY = 'color, box-shadow';
const TRANSITION_DURATION = '0.2s';
const TRANSITION_TIMING = 'cubic-bezier(0.4, 0, 0.2, 1)';

type BoxPaint = {
  background: string;
  alpha: number;
  rootFocusable: boolean;
  focusableInside: number;
  glyphs: number;
};

/**
 * Reads each Checkbox box as it is actually painted. The theme emits oklch, so
 * the colour is resolved through a canvas rather than compared as a string.
 */
async function boxPaints(page: Page): Promise<BoxPaint[]> {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D context is required to resolve painted colours.');

    const hero = [
      ...document.querySelectorAll('[data-demo-id="demo-shadcn-checkbox"] .host [role="checkbox"]'),
    ];
    const mixed = document.querySelector(
      '[data-demo-id="demo-shadcn-checkbox-controlled"] .host [role="checkbox"]'
    );
    const boxes = [hero[0], hero[1], mixed, hero[2], hero[3]];
    if (boxes.some((box) => !box)) throw new Error('Public Checkbox examples are incomplete.');
    return boxes.map((box) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = 'rgba(0,0,0,0)';
      context.fillStyle = getComputedStyle(box!).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;

      return {
        background: `${r},${g},${b}`,
        alpha: a / 255,
        // The Root is the only node the projection may put in tab order.
        rootFocusable: (box as HTMLElement).tabIndex >= 0,
        focusableInside: [...box!.querySelectorAll('*')].filter(
          (node) => (node as HTMLElement).tabIndex >= 0
        ).length,
        glyphs: box!.querySelectorAll('svg').length,
      };
    });
  });
}

/**
 * The Indicator glyph is a derived render, so it lands one turn after the Roots
 * that `selectRuntime` waits on. Measured settle after the Roots exist is 1ms in
 * Web Components, 3ms in Vue, and 10ms in React, which is why the wait is here
 * rather than in the shared readiness helper.
 */
async function waitForGlyphs(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const hero = [
        ...document.querySelectorAll(
          '[data-demo-id="demo-shadcn-checkbox"] .host [role="checkbox"]'
        ),
      ];
      const mixed = document.querySelector(
        '[data-demo-id="demo-shadcn-checkbox-controlled"] .host [role="checkbox"]'
      );
      const boxes = [hero[0], hero[1], mixed, hero[2], hero[3]];
      return (
        boxes.every(Boolean) &&
        boxes.map((box) => box!.querySelectorAll('svg').length).join(',') === '0,1,1,0,1'
      );
    },
    undefined,
    { timeout: 10_000 }
  );
}

let browser: Browser;
let baseUrl = '';

type EditorStyle = {
  boxShadow: string;
  backgroundAlpha: number;
  transitionProperty: string;
  transitionDuration: string;
  transitionTimingFunction: string;
  focusProjected: boolean;
  focusVisibleProjected: boolean;
  nativeFocusVisible: boolean;
};

async function waitForStableEditorProjection(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const editor = document.querySelector<HTMLElement>(
        '[data-demo-id="demo-shadcn-textarea"] .host textarea'
      );
      if (
        !editor ||
        editor.hasAttribute('data-pui-view-pending') ||
        editor.hasAttribute('data-pui-view-revealing')
      ) {
        return false;
      }
      const tokens = editor.getAttribute('data-pui-style')?.split(/\s+/) ?? [];
      return tokens.includes('transition-[color,box-shadow]') && tokens.includes('duration-200');
    },
    undefined,
    { timeout: 20_000 }
  );
}

async function editorStyle(page: Page): Promise<EditorStyle> {
  return page.evaluate(() => {
    const editor = document.querySelector('[data-demo-id="demo-shadcn-textarea"] .host textarea');
    if (!editor) throw new Error('The shadcn Textarea demo must render a host-owned editor.');
    const style = getComputedStyle(editor);

    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D context is required to resolve painted colours.');
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = 'rgba(0,0,0,0)';
    context.fillStyle = style.backgroundColor;
    context.fillRect(0, 0, 1, 1);

    return {
      boxShadow: style.boxShadow,
      backgroundAlpha: context.getImageData(0, 0, 1, 1).data[3] / 255,
      transitionProperty: style.transitionProperty,
      transitionDuration: style.transitionDuration,
      transitionTimingFunction: style.transitionTimingFunction,
      focusProjected: editor.hasAttribute('data-focused'),
      focusVisibleProjected: editor.hasAttribute('data-focus-visible'),
      nativeFocusVisible: editor.matches(':focus-visible'),
    };
  });
}

async function focusEditorWithRealTab(page: Page): Promise<void> {
  const prepared = await page.evaluate(() => {
    const editor = document.querySelector<HTMLTextAreaElement>(
      '[data-demo-id="demo-shadcn-textarea"] .host textarea'
    );
    if (!editor) return false;
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex]')
    ).filter((element) => {
      const style = getComputedStyle(element);
      return (
        !element.hasAttribute('disabled') &&
        element.tabIndex >= 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      );
    });
    const index = candidates.indexOf(editor);
    if (index <= 0) return false;
    candidates[index - 1]!.focus();
    return document.activeElement === candidates[index - 1];
  });
  if (!prepared) throw new Error('Unable to prepare the real Tab predecessor for the Textarea.');
  await page.keyboard.press('Tab');
  const active = await page.evaluate(() => {
    const editor = document.querySelector('[data-demo-id="demo-shadcn-textarea"] .host textarea');
    return document.activeElement === editor;
  });
  if (!active) throw new Error('Real Tab traversal did not reach the Shadcn Textarea editor.');
}

/**
 * Waits until `boxShadow` reaches `expected`, and reports whether any sample
 * along the way sat between the two endpoints. Unlike a "two equal samples"
 * heuristic this cannot mistake a quantization pause or two not-yet-started
 * frames for completion, and it fails loudly instead of returning whatever
 * frame it happened to see last.
 */
async function runTransition(
  page: Page,
  from: string,
  expected: string,
  label: string
): Promise<{ sawIntermediate: boolean }> {
  let sawIntermediate = false;
  let last = '';
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const current = (await editorStyle(page)).boxShadow;
    if (current !== from && current !== expected) sawIntermediate = true;
    if (current === expected && attempt > 0) return { sawIntermediate };
    last = current;
    await page.waitForTimeout(15);
  }
  throw new Error(`${label}: box-shadow never settled to the expected value.\nlast: ${last}`);
}

beforeAll(async () => {
  baseUrl = await startServer(TEXTAREA_ROUTE);
  browser = await launchBrowser();
}, 150_000);

// Two more cases mean two more contexts to close, and teardown outgrew the
// default 10s hook budget.
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

describe.sequential('shadcn control documentation browser regressions', () => {
  it('paints empty ghost Select text with the interaction foreground', async () => {
    // T-SHADCN-SELECT-TRIGGER-0001-CASE-GHOST
    // Bounded WC public-props coverage; the Header suite covers selected controls
    // across runtimes. No CSS or inherited interaction state is injected here.
    const { context, page, previewer } = await openRoute(
      browser,
      baseUrl,
      '/en/ui-libraries/shadcn/select/',
      { width: 1280, height: 900 }
    );
    try {
      await selectRuntime(page, previewer, 'wc', '[role="combobox"]', 1);
      const trigger = previewer.locator('[role="combobox"][data-placeholder]');
      await trigger.waitFor({ state: 'visible' });
      expect(await trigger.count()).toBe(1);
      const setAppearance = async (appearance?: 'ghost') => {
        await trigger.evaluate((element, next) => {
          const control = element as HTMLElement & {
            setProps(props: Record<string, unknown>): void;
          };
          // The ghost appearance belongs to the New York compatibility profile.
          control.setProps(
            next
              ? { styleProfile: 'new-york-v4', appearance: next }
              : { styleProfile: 'new-york-v4' }
          );
        }, appearance);
      };
      const paint = async () =>
        trigger.evaluate((element) => {
          const value =
            element.querySelector('[data-pui-proto="shadcn-select-value"]') ??
            element.querySelector('wc-shadcn-select-value');
          if (!value) throw new Error('Actual public Select Value must be present.');
          const probe = document.createElement('span');
          element.appendChild(probe);
          const resolve = (token: string) => {
            if (!getComputedStyle(element).getPropertyValue(token).trim()) {
              throw new Error(`Missing public theme token: ${token}`);
            }
            probe.style.color = `var(${token})`;
            return getComputedStyle(probe).color;
          };
          const muted = resolve('--pui-muted-foreground');
          const accent = resolve('--pui-accent-foreground');
          probe.remove();
          return {
            trigger: getComputedStyle(element).color,
            value: getComputedStyle(value).color,
            muted,
            accent,
            hovered: element.hasAttribute('data-hovered'),
            pressed: element.hasAttribute('data-pressed'),
          };
        });
      const capture = async (state: string) => {
        const directory = process.env.PROTO_UI_GHOST_SELECT_EVIDENCE_DIR;
        if (!directory) return;
        const subject = process.env.PROTO_UI_HEADER_SELECT_SUBJECT_SHA;
        if (!subject || !/^[a-f0-9]{40}$/.test(subject)) {
          throw new Error('Ghost Select evidence requires its exact subject SHA.');
        }
        await mkdir(directory, { recursive: true });
        await trigger.screenshot({ path: path.join(directory, `ghost-select-${state}.png`) });
        await writeFile(
          path.join(directory, `ghost-select-${state}.json`),
          JSON.stringify(
            { subject, runtime: 'wc', viewport: page.viewportSize(), state, paint: await paint() },
            null,
            2
          )
        );
      };
      for (const theme of ['light', 'dark'] as const) {
        await applyColorScheme(page, theme);
        await page.mouse.move(0, 0);
        await setAppearance('ghost');
        await expect
          .poll(async () => {
            const p = await paint();
            expect(p.muted).not.toBe(p.accent);
            return p.trigger === p.muted && p.value === p.muted;
          })
          .toBe(true);
        await capture(`${theme}-rest`);
        await trigger.hover();
        await expect
          .poll(async () => {
            const p = await paint();
            return p.hovered && p.trigger === p.accent && p.value === p.accent;
          })
          .toBe(true);
        await capture(`${theme}-hover`);
        await page.mouse.down();
        await expect
          .poll(async () => {
            const p = await paint();
            return p.pressed && p.trigger === p.accent && p.value === p.accent;
          })
          .toBe(true);
        await capture(`${theme}-pressed`);
        await setAppearance();
        await expect
          .poll(async () => {
            const p = await paint();
            return p.pressed && p.trigger === p.muted && p.value === p.muted;
          })
          .toBe(true);
        await capture(`${theme}-restored-default-pressed`);
        await setAppearance('ghost');
        await expect
          .poll(async () => {
            const p = await paint();
            return p.pressed && p.trigger === p.accent && p.value === p.accent;
          })
          .toBe(true);
        await page.mouse.up();
        await page.keyboard.press('Escape');
        await page.mouse.move(0, 0);
        await expect
          .poll(async () => {
            const p = await paint();
            return !p.pressed && !p.hovered && p.trigger === p.muted && p.value === p.muted;
          })
          .toBe(true);
      }
    } finally {
      await page.mouse.up();
      await context.close();
    }
  }, 60_000);

  it('transitions only colour and box-shadow at the upstream duration and easing', async () => {
    const { context, page, previewer } = await openRoute(browser, baseUrl, TEXTAREA_ROUTE, {
      width: 1440,
      height: 900,
    });

    try {
      await previewer.scrollIntoViewIfNeeded();
      for (const runtime of RUNTIMES) {
        await selectPublicControlRuntime(page, previewer, runtime, 'textarea', 1);
        const mountScope = await previewer.evaluate((root) => ({
          previewerRoots: root.querySelectorAll('[data-pui-root]').length,
          demoRoots:
            root
              .querySelector(
                '.pui-runtime-preview-surface[data-demo-ref="__website_runtime_preview_surface__"]'
              )
              ?.querySelectorAll('[data-pui-root]').length ?? 0,
          runtimeControlRoots:
            root
              .querySelector('[data-projection-control="runtime"]')
              ?.querySelectorAll('[data-pui-root]').length ?? 0,
        }));
        expect(mountScope.previewerRoots).toBeGreaterThan(mountScope.demoRoots);
        expect(mountScope.runtimeControlRoots).toBeGreaterThan(0);
        await waitForStableEditorProjection(page);
        await applyColorScheme(page, 'light');
        await page.waitForFunction(
          (root) => !root?.querySelector('[data-pui-view-revealing]'),
          await previewer.elementHandle(),
          { timeout: 10_000 }
        );
        await page.waitForFunction(
          () => {
            const editor = document.querySelector(
              '[data-demo-id="demo-shadcn-textarea"] .host textarea'
            );
            return editor && getComputedStyle(editor).transitionProperty !== 'none';
          },
          undefined,
          { timeout: 10_000 }
        );

        const resting = await editorStyle(page);
        // The property set is the whole point: `all` would also animate the
        // background, which upstream never transitions.
        expect(resting.transitionProperty, `${runtime}/property`).toBe(TRANSITION_PROPERTY);
        expect(resting.transitionDuration, `${runtime}/duration`).toBe(TRANSITION_DURATION);
        expect(resting.transitionTimingFunction, `${runtime}/timing`).toBe(TRANSITION_TIMING);
      }
    } finally {
      await context.close();
    }
  }, 180_000);

  it('animates the focus ring in and out wherever focus reaches the projection', async () => {
    const { context, page, previewer } = await openRoute(browser, baseUrl, TEXTAREA_ROUTE, {
      width: 1440,
      height: 900,
    });

    try {
      await previewer.scrollIntoViewIfNeeded();
      for (const runtime of RUNTIMES) {
        await selectPublicControlRuntime(page, previewer, runtime, 'textarea', 1);
        await waitForStableEditorProjection(page);
        await applyColorScheme(page, 'light');

        const resting = await editorStyle(page);

        // Real click path: portable focusVisible must equal the physical host
        // result. Ring expectations are derived from that measurement.
        await previewer.locator('textarea').first().click();
        await page.waitForTimeout(400);
        const pointer = await editorStyle(page);
        expect(pointer.focusProjected, `${runtime}/pointer-focused`).toBe(true);
        expect(pointer.focusVisibleProjected, `${runtime}/pointer-equality`).toBe(
          pointer.nativeFocusVisible
        );
        if (pointer.nativeFocusVisible) {
          expect(pointer.boxShadow, `${runtime}/pointer-ring`).not.toBe(resting.boxShadow);
        } else {
          expect(pointer.boxShadow, `${runtime}/pointer-no-ring`).toBe(resting.boxShadow);
        }

        await page.mouse.click(5, 5);
        if (pointer.nativeFocusVisible) {
          const pointerLeaving = await runTransition(
            page,
            pointer.boxShadow,
            resting.boxShadow,
            `${runtime}/pointer-blur`
          );
          expect(pointerLeaving.sawIntermediate, `${runtime}/pointer-blur-animated`).toBe(true);
        }

        // Real keyboard path: Tab traversal must reach the editor, and the
        // projected state must again equal the current native target result.
        await focusEditorWithRealTab(page);
        const keyboard = await editorStyle(page);
        expect(keyboard.focusProjected, `${runtime}/keyboard-focused`).toBe(true);
        expect(keyboard.focusVisibleProjected, `${runtime}/keyboard-equality`).toBe(
          keyboard.nativeFocusVisible
        );
        if (keyboard.nativeFocusVisible) {
          expect(keyboard.boxShadow, `${runtime}/keyboard-ring`).not.toBe(resting.boxShadow);
        } else {
          expect(keyboard.boxShadow, `${runtime}/keyboard-no-ring`).toBe(resting.boxShadow);
        }

        await page.mouse.click(5, 5);
        await page.waitForTimeout(400);
        const keyboardBlurred = await editorStyle(page);
        expect(keyboardBlurred.focusProjected, `${runtime}/keyboard-blurred-focused`).toBe(false);
        expect(keyboardBlurred.focusVisibleProjected, `${runtime}/keyboard-blurred-visible`).toBe(
          false
        );
        expect(keyboardBlurred.boxShadow, `${runtime}/keyboard-blurred-ring`).toBe(
          resting.boxShadow
        );
      }
    } finally {
      await context.close();
    }
  }, 180_000);

  it('repaints the Textarea colorScheme surface across light-dark-light in all runtimes', async () => {
    const { context, page, previewer } = await openRoute(browser, baseUrl, TEXTAREA_ROUTE, {
      width: 1440,
      height: 900,
    });

    try {
      await previewer.scrollIntoViewIfNeeded();
      for (const runtime of RUNTIMES) {
        await selectPublicControlRuntime(page, previewer, runtime, 'textarea', 1);
        await waitForStableEditorProjection(page);

        // The background is outside the transition set, so each read is the
        // settled value and no animation-aware waiting is needed here.
        // Rhea's bg-input/50 mixes opaque light input and 15%-alpha dark input
        // at 50%. Allow one alpha step for the canvas's 8-bit quantization.
        await applyColorScheme(page, 'light');
        expect(
          Math.abs((await editorStyle(page)).backgroundAlpha - 0.5),
          `${runtime}/light-before`
        ).toBeLessThanOrEqual(1 / 255);

        await applyColorScheme(page, 'dark');
        expect(
          Math.abs((await editorStyle(page)).backgroundAlpha - 0.075),
          `${runtime}/dark`
        ).toBeLessThanOrEqual(1 / 255);

        await applyColorScheme(page, 'light');
        expect(
          Math.abs((await editorStyle(page)).backgroundAlpha - 0.5),
          `${runtime}/light-after`
        ).toBeLessThanOrEqual(1 / 255);
      }
    } finally {
      await context.close();
    }
  }, 180_000);
  it('paints the dark tint on the unfilled box only, in all runtimes', async () => {
    const { context, page, previewer } = await openRoute(browser, baseUrl, CHECKBOX_ROUTE, {
      width: 1440,
      height: 900,
    });

    try {
      await previewer.scrollIntoViewIfNeeded();
      for (const runtime of RUNTIMES) {
        await selectPublicControlRuntime(page, previewer, runtime, '[role="checkbox"]', 4);

        await applyColorScheme(page, 'light');
        const light = await boxPaints(page);
        // The Rhea resting box keeps the upstream translucent input fill.
        expect(light[UNCHECKED].alpha, `${runtime}/light-resting`).toBeCloseTo(0.9, 2);
        expect(light[CHECKED].alpha, `${runtime}/light-checked`).toBeGreaterThan(0);
        expect(light[MIXED].background, `${runtime}/light-mixed`).toBe(light[CHECKED].background);
        expect(light[FOCUS_TARGET].background, `${runtime}/light-card-checked`).toBe(
          light[CHECKED].background
        );

        await applyColorScheme(page, 'dark');
        const dark = await boxPaints(page);
        // The tint is what the guard keeps, so it has to be visible somewhere.
        expect(dark[UNCHECKED].alpha, `${runtime}/dark-resting`).toBeGreaterThan(0);
        // And it must not reach either filled box. Both carry the fill and the
        // tint as tokens, so only the resolved paint separates them.
        expect(dark[CHECKED].background, `${runtime}/dark-checked`).not.toBe(
          dark[UNCHECKED].background
        );
        expect(dark[MIXED].background, `${runtime}/dark-mixed`).toBe(dark[CHECKED].background);
        expect(dark[MIXED].alpha, `${runtime}/dark-mixed-alpha`).toBe(dark[CHECKED].alpha);
        expect(dark[FOCUS_TARGET].background, `${runtime}/dark-card-checked`).toBe(
          dark[CHECKED].background
        );
        expect(dark[FOCUS_TARGET].alpha, `${runtime}/dark-card-checked-alpha`).toBe(
          dark[CHECKED].alpha
        );

        await applyColorScheme(page, 'light');
        expect((await boxPaints(page))[UNCHECKED].alpha, `${runtime}/light-after`).toBeCloseTo(
          0.9,
          2
        );
      }
    } finally {
      await context.close();
    }
  }, 180_000);

  it('gives each Checkbox one focusable control and keeps the glyph unnamed', async () => {
    const source = {
      exactSHA: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      dirty: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()),
      expectedSHA: process.env.CANDIDATE_SHA ?? process.env.PROTO_UI_EXPECTED_REVISION ?? null,
      eventSHA: process.env.GITHUB_SHA ?? null,
    };
    expect(copySourceBindingIssues(source, Boolean(process.env.CI))).toEqual([]);
    const commit = source.exactSHA;
    const evidence = path.join(
      process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR || tmpdir(),
      'shadcn-checkbox-composition'
    );
    await mkdir(evidence, { recursive: true });
    const { context, page, previewer } = await openRoute(browser, baseUrl, CHECKBOX_ROUTE, {
      width: 1440,
      height: 900,
    });

    try {
      await previewer.scrollIntoViewIfNeeded();
      for (const runtime of RUNTIMES) {
        await selectPublicControlRuntime(page, previewer, runtime, '[role="checkbox"]', 4);
        await waitForGlyphs(page);

        const paints = await boxPaints(page);
        expect(paints, `${runtime}/count`).toHaveLength(CHECKBOX_COUNT);
        for (const [index, paint] of paints.entries()) {
          // The Indicator is presentational, so it must never join tab order.
          expect(paint.focusableInside, `${runtime}/inside-${index}`).toBe(0);
        }
        for (const index of [UNCHECKED, CHECKED, MIXED, FOCUS_TARGET]) {
          expect(paints[index].rootFocusable, `${runtime}/root-focusable-${index}`).toBe(true);
        }
        // Base takes a disabled checkbox out of tab order, and the projection
        // must not hand it back.
        expect(paints[DISABLED].rootFocusable, `${runtime}/disabled-focusable`).toBe(false);
        expect(paints[CHECKED].glyphs, `${runtime}/checked-glyph`).toBe(1);
        expect(paints[MIXED].glyphs, `${runtime}/mixed-glyph`).toBe(1);
        expect(paints[UNCHECKED].glyphs, `${runtime}/unchecked-glyph`).toBe(0);
        expect(paints[FOCUS_TARGET].glyphs, `${runtime}/card-checked-glyph`).toBe(1);
        expect(paints[DISABLED].glyphs, `${runtime}/disabled-glyph`).toBe(0);

        // The glyph hides its own root, so the checkbox is the only node the
        // accessibility tree reports for each instance.
        const boxes = checkboxLocators(page);
        for (let index = 0; index < CHECKBOX_COUNT; index += 1) {
          const snapshot = await boxes[index]!.ariaSnapshot();
          expect(snapshot.match(/^\s*- /gm) ?? [], `${runtime}/aria-${index}`).toHaveLength(1);
          expect(snapshot, `${runtime}/aria-role-${index}`).toContain('checkbox');
        }
        const controls = checkboxLocators(page);
        const first = controls[0]!;
        const labelId = await first.getAttribute('aria-labelledby');
        expect(labelId?.trim().split(/\s+/)).toHaveLength(1);
        const label = page.locator(`[id="${labelId}"]`);
        expect(await label.textContent()).toBe('Accept terms and conditions');
        expect(await label.evaluate((el) => (el as HTMLElement).tabIndex)).toBe(-1);
        expect(await label.evaluate((el) => getComputedStyle(el).userSelect)).toBe('none');
        await label.click();
        await expect.poll(() => first.getAttribute('aria-checked')).toBe('true');
        expect(await controls[1]!.getAttribute('aria-checked')).toBe('true');
        await label.click();
        await expect.poll(() => first.getAttribute('aria-checked')).toBe('false');
        const mixed = controls[2]!;
        const mixedLabel = await mixed.getAttribute('aria-labelledby');
        await page.locator(`[id="${mixedLabel}"]`).click();
        await expect.poll(() => mixed.getAttribute('aria-checked')).toBe('true');
        const disabled = controls[3]!;
        expect(await disabled.getAttribute('aria-checked')).toBe('false');
        expect(await disabled.getAttribute('aria-disabled')).toBe('true');
        await page.locator(`[id="${await disabled.getAttribute('aria-labelledby')}"]`).click();
        expect(await disabled.getAttribute('aria-checked')).toBe('false');
        expect(await disabled.getAttribute('aria-disabled')).toBe('true');
        await first.focus();
        await page.keyboard.press('Space');
        await expect.poll(() => first.getAttribute('aria-checked')).toBe('true');
        expect(
          await first.evaluate(
            (el) => el === (el.getRootNode() as Document | ShadowRoot).activeElement
          )
        ).toBe(true);
        await previewer.screenshot({ path: path.join(evidence, `${commit}-${runtime}.png`) });
      }
      await writeFile(
        path.join(evidence, `${commit}.json`),
        JSON.stringify(
          {
            commit,
            route: CHECKBOX_ROUTE,
            publicDemos: ['demo-shadcn-checkbox', 'demo-shadcn-checkbox-controlled'],
            runtimes: RUNTIMES,
            browser: browser.version(),
          },
          null,
          2
        )
      );
    } finally {
      await context.close();
    }
  }, 180_000);
});
