// @vitest-environment node

import type { Browser, Page } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Locator } from 'playwright-core';
import {
  RUNTIMES,
  selectRuntime,
  launchBrowser,
  openRoute,
  startServer,
  stopServer,
} from '../helpers/browser-harness';

const SELECT_RUNTIMES = RUNTIMES;

const SELECT_ROUTE = '/en/ui-libraries/brutalist/components/select/';

// The public controlled example still starts with a real selected value before
// its popup has ever opened. The hero now demonstrates an empty placeholder.
const SELECT_DEMO_ID = 'demo-brutalist-select-input';
const AUTHORED_LABEL = 'Japan Standard Time (JST)';
const FIRST_LABEL = 'Eastern Standard Time (EST)';
const LAST_LABEL = 'New Zealand Standard Time (NZST)';
const REGISTERED_ITEM_COUNT = 12;

/** Root, trigger, value, closed content, twelve authored Items and Reset Button. */
const MOUNTED_ROOT_COUNT = 17;

/**
 * Observe the real committed runtime and its one Trigger. The authored demo's
 * full Prototype and collection counts remain assertions below, not readiness
 * conditions that could turn a missing label into an unexplained timeout.
 */
async function showRuntime(
  page: Page,
  previewer: Locator,
  runtime: (typeof RUNTIMES)[number]
): Promise<void> {
  await selectRuntime(page, previewer, runtime, '[role="combobox"]', 1);
  await page.waitForTimeout(300);
}

let browser: Browser;
let baseUrl = '';

// The existing tests intentionally inspect Adapter-specific runtime roots and
// detached views. Select the actual public engine control before observing them.
async function chooseAdapterEngine(previewer: Locator): Promise<void> {
  await previewer.scrollIntoViewIfNeeded();
  await previewer.locator('[data-preview-segments="engine"] [data-value="adapter"]').click();
  await expect
    .poll(() => previewer.page().evaluate(() => document.documentElement.dataset.previewEngine))
    .toBe('adapter');
}

async function retainObservation(page: Page, runtime: string, stage: string, observed: unknown) {
  const directory = process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  const key = `select-${runtime}-${stage}`;
  await page.screenshot({ path: join(directory, `${key}.png`) });
  await writeFile(
    join(directory, `${key}.json`),
    JSON.stringify(
      {
        testSource: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        servedPageRevision: null,
        sourceBinding:
          'The supervising release receipt binds the separately served page; this file records the test checkout.',
        runtime,
        stage,
        route: SELECT_ROUTE,
        demoId: SELECT_DEMO_ID,
        browser: browser.version(),
        observed,
        outcome: 'observation-only; the corresponding Vitest result records assertion acceptance',
        scope: 'Native public Select projection and focus; not an OS assistive-technology session.',
      },
      null,
      2
    ) + '\n'
  );
}

type ClosedSelect = {
  label: string;
  displayValue: string | null;
  registeredItems: number;
  mountedRoots: number;
  detachedHosts: number;
  everOpened: boolean;
};

async function readClosedSelect(previewer: Locator): Promise<ClosedSelect> {
  return previewer.evaluate((root) => {
    const host = root.querySelector('.host');
    if (!host) throw new Error('The Select demo must render in its preview host.');
    const boundaries = host.querySelectorAll(
      '.pui-runtime-preview-surface[data-demo-ref="__website_runtime_preview_surface__"]'
    );
    if (boundaries.length !== 1)
      throw new Error('The Select demo requires one exact runtime surface boundary.');
    const content = boundaries[0];
    if (
      Array.from(host.querySelectorAll('[data-pui-root]')).some(
        (node) => node !== content && !content.contains(node)
      )
    )
      throw new Error('An unexpected Prototype is outside the original Select slot.');
    const trigger = Array.from(content.querySelectorAll('*')).find(
      (element) => element.getAttribute('role') === 'combobox'
    );
    if (!trigger) throw new Error('The Select demo must render a trigger.');
    const value = Array.from(trigger.querySelectorAll('*')).find((element) =>
      element.hasAttribute('data-pui-root')
    );

    return {
      label: (value?.textContent ?? '').trim(),
      displayValue: value?.getAttribute('data-display-value') ?? null,
      // Items live inside the closed content; they register with the Root's
      // collection even though nothing has opened it.
      registeredItems: content.querySelectorAll('[data-collection-index]').length,
      // The compiled WC Reset button owns the role directly on its custom element.
      mountedRoots: content.querySelectorAll(
        '[data-pui-root], wc-brutalist-button[data-demo-ref="resetTimezone"][role="button"]'
      ).length,
      detachedHosts: content.querySelectorAll('[data-pui-view-detached]').length,
      everOpened: !!content.querySelector('[data-open]'),
    };
  });
}

beforeAll(async () => {
  baseUrl = await startServer(SELECT_ROUTE);
  browser = await launchBrowser();
}, 150_000);

afterAll(async () => {
  await browser?.close();
  await stopServer();
});

describe.sequential('Select first paint with the popup never opened', () => {
  it('shows the authored label in every runtime', async () => {
    const { context, page } = await openRoute(browser, baseUrl, SELECT_ROUTE, {
      width: 1440,
      height: 900,
    });
    const previewer = page.locator(`[data-demo-id="${SELECT_DEMO_ID}"]`);

    try {
      await chooseAdapterEngine(previewer);
      for (const runtime of SELECT_RUNTIMES) {
        await showRuntime(page, previewer, runtime);
        const closed = await readClosedSelect(previewer);
        await retainObservation(page, runtime, 'never-opened-label', closed);

        // Nothing in this case may open the popup; the defect it guards only
        // shows before the first open cycle.
        expect(closed.everOpened, `${runtime}/never-opened`).toBe(false);

        // The rendered text is the assertion that matters to a reader of the
        // page. `data-display-value` is checked alongside it because the two
        // drifted apart: the protocol resolved the label while the view kept
        // painting the raw value.
        expect(closed.label, `${runtime}/label`).toBe(AUTHORED_LABEL);
        expect(closed.displayValue, `${runtime}/display-value`).toBe(AUTHORED_LABEL);
      }
    } finally {
      await context.close();
    }
  }, 180_000);

  it('keeps the closed content mounted and marked detached in every runtime', async () => {
    const { context, page } = await openRoute(browser, baseUrl, SELECT_ROUTE, {
      width: 1440,
      height: 900,
    });
    const previewer = page.locator(`[data-demo-id="${SELECT_DEMO_ID}"]`);

    try {
      await chooseAdapterEngine(previewer);
      for (const runtime of SELECT_RUNTIMES) {
        await showRuntime(page, previewer, runtime);
        const closed = await readClosedSelect(previewer);
        await retainObservation(page, runtime, 'closed-mounted-content', closed);

        expect(closed.detachedHosts, `${runtime}/detached`).toBeGreaterThan(0);
        // Every authored option registers while the view remains closed; the
        // first rendered label must agree with that real collection.
        expect(closed.registeredItems, `${runtime}/registered`).toBe(REGISTERED_ITEM_COUNT);
        expect(closed.mountedRoots, `${runtime}/mounted-roots`).toBe(MOUNTED_ROOT_COUNT);
      }
    } finally {
      await context.close();
    }
  }, 180_000);
});

describe.sequential('React Select retained native entry focus', () => {
  it('observes selected entry and native End/Home without committing selection', async () => {
    const { context, page } = await openRoute(browser, baseUrl, SELECT_ROUTE, {
      width: 1440,
      height: 900,
    });
    const previewer = page.locator(`[data-demo-id="${SELECT_DEMO_ID}"]`);

    try {
      await chooseAdapterEngine(previewer);
      await showRuntime(page, previewer, 'react');
      const trigger = previewer.locator('.host [role="combobox"]');
      await trigger.click();
      const controlledId = await trigger.getAttribute('aria-controls');
      if (!controlledId) throw new Error('The open Select must identify its option surface.');
      const content = page.locator(`[id=${JSON.stringify(controlledId)}]`);
      const selected = content.getByRole('option', { name: AUTHORED_LABEL, exact: true });
      const first = content.getByRole('option', { name: FIRST_LABEL, exact: true });
      const last = content.getByRole('option', { name: LAST_LABEL, exact: true });
      const readFocus = (option: Locator) =>
        option.evaluate((element) => ({
          nativeFocused: element.ownerDocument.activeElement === element,
          observedFocused: element.hasAttribute('data-focused'),
        }));

      // Only the component requests entry focus. Reading both DOM focus and
      // the public fact projection catches focus applied behind a closed gate.
      await expect
        .poll(() => readFocus(selected), { message: 'react/selected-entry' })
        .toEqual({
          nativeFocused: true,
          observedFocused: true,
        });
      await retainObservation(page, 'react', 'selected-entry', {
        focus: {
          selected: await readFocus(selected),
          first: await readFocus(first),
          last: await readFocus(last),
        },
        selected: {
          selected: await selected.getAttribute('aria-selected'),
          first: await first.getAttribute('aria-selected'),
          last: await last.getAttribute('aria-selected'),
        },
      });
      // Use page input: locator.press() would focus the option first and mask
      // a missing native entry event by injecting the fact navigation needs.
      await page.keyboard.press('End');
      await expect
        .poll(() => readFocus(last), { message: 'react/End' })
        .toEqual({
          nativeFocused: true,
          observedFocused: true,
        });
      await retainObservation(page, 'react', 'native-End', {
        focus: {
          selected: await readFocus(selected),
          first: await readFocus(first),
          last: await readFocus(last),
        },
        selected: {
          selected: await selected.getAttribute('aria-selected'),
          first: await first.getAttribute('aria-selected'),
          last: await last.getAttribute('aria-selected'),
        },
      });
      // Home must move from a non-first member; an ignored Home cannot pass.
      await page.keyboard.press('Home');
      await expect
        .poll(() => readFocus(first), { message: 'react/Home' })
        .toEqual({
          nativeFocused: true,
          observedFocused: true,
        });
      await retainObservation(page, 'react', 'native-Home', {
        focus: {
          selected: await readFocus(selected),
          first: await readFocus(first),
          last: await readFocus(last),
        },
        selected: {
          selected: await selected.getAttribute('aria-selected'),
          first: await first.getAttribute('aria-selected'),
          last: await last.getAttribute('aria-selected'),
        },
      });
      expect(await selected.getAttribute('aria-selected')).toBe('true');
      expect(await first.getAttribute('aria-selected')).toBe('false');
      expect(await last.getAttribute('aria-selected')).toBe('false');
    } finally {
      await context.close();
    }
  }, 180_000);
});

describe.sequential('Compiled Select retains the full authored collection', () => {
  it('admits all four Web hosts and retains controlled first paint, selection and focus', async () => {
    const { context, page } = await openRoute(browser, baseUrl, SELECT_ROUTE, {
      width: 1440,
      height: 900,
    });
    const previewer = page.locator(`[data-demo-id="${SELECT_DEMO_ID}"]`);
    const trigger = previewer.locator('.host [role="combobox"]');
    const geometry: Array<{
      runtime: string;
      height: number;
      maxHeight: string;
      overflowY: string;
      scrollHeight: number;
      clientHeight: number;
      panelBackground: string;
      panelTheme: string;
      selectionBackground: string;
      selectionTheme: string;
      ownerMaxHeight?: string;
    }> = [];
    try {
      await previewer.scrollIntoViewIfNeeded();
      for (const runtime of SELECT_RUNTIMES) {
        await showRuntime(page, previewer, runtime);
        // Compiler is the default engine in this independent browser context.
        await expect
          .poll(() => previewer.locator('[data-preview-engine-note]').textContent())
          .toBe('');
        await expect.poll(() => trigger.innerText()).toBe(AUTHORED_LABEL);
        expect(await trigger.getAttribute('aria-expanded')).toBe('false');
        if (runtime === 'wc') {
          expect(await previewer.locator('.host wc-compiled-brutalist-select-root').count()).toBe(
            1
          );
          expect(await previewer.locator('.host wc-compiled-brutalist-select-item').count()).toBe(
            REGISTERED_ITEM_COUNT
          );
        }
        const controlledId = await trigger.getAttribute('aria-controls');
        if (!controlledId)
          throw new Error('Select root must identify the retained option surface.');
        const content = page.locator(`[id=${JSON.stringify(controlledId)}]`);
        const items = content.locator('[role="option"]');
        await expect.poll(() => items.count()).toBe(REGISTERED_ITEM_COUNT);
        expect(
          await items.evaluateAll((nodes) =>
            nodes.every(
              (node) =>
                node.getClientRects().length === 0 && !!node.closest('[aria-hidden="true"][inert]')
            )
          )
        ).toBe(true);
        const first = items.filter({ hasText: FIRST_LABEL }).first();
        const before = await first.elementHandle();
        await trigger.click();
        await first.waitFor({ state: 'visible' });
        expect(await first.evaluate((element, saved) => element === saved, before)).toBe(true);
        await first.click();
        await expect.poll(() => trigger.innerText()).toBe(FIRST_LABEL);
        await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
        await first.waitFor({ state: 'hidden' });
        await trigger.click();
        await first.waitFor({ state: 'visible' });
        expect(await first.getAttribute('aria-selected')).toBe('true');
        expect(await first.evaluate((element, saved) => element === saved, before)).toBe(true);
        // Observe the settled visible panel itself, not the outer custom owner.
        await expect
          .poll(() =>
            content.evaluate((element) => {
              const style = element.ownerDocument.defaultView!.getComputedStyle(element);
              return {
                opacity: style.opacity,
                running: element
                  .getAnimations()
                  .some((animation) => animation.playState === 'running'),
              };
            })
          )
          .toEqual({ opacity: '1', running: false });
        const panelGeometry = await content.evaluate((node) => {
          const element = node as HTMLElement;
          const style = element.ownerDocument.defaultView!.getComputedStyle(element);
          return {
            height: element.getBoundingClientRect().height,
            maxHeight: style.maxHeight,
            overflowY: style.overflowY,
            scrollHeight: element.scrollHeight,
            clientHeight: element.clientHeight,
            panelBackground: style.backgroundColor,
            panelTheme: style.getPropertyValue('--pui-secondary-background').trim(),
          };
        });
        await expect
          .poll(() => first.evaluate((element) => element.ownerDocument.activeElement === element))
          .toBe(true);
        const selectedAppearance = await first.evaluate((element) => {
          const style = element.ownerDocument.defaultView!.getComputedStyle(element);
          return {
            selectionBackground: style.backgroundColor,
            selectionTheme: style.getPropertyValue('--pui-main').trim(),
          };
        });
        const ownerMaxHeight =
          runtime === 'wc'
            ? await previewer
                .locator('.host wc-compiled-brutalist-select-content')
                .first()
                .evaluate((element) => (element as HTMLElement).style.maxHeight)
            : undefined;
        geometry.push({ runtime, ...panelGeometry, ...selectedAppearance, ownerMaxHeight });
        await retainObservation(page, runtime, 'compiled-retained-selected', {
          selectedLabel: await trigger.innerText(),
          retained: true,
          count: await items.count(),
          ...panelGeometry,
          ...selectedAppearance,
          ownerMaxHeight,
        });
        await page.keyboard.press('Escape');
        await first.waitFor({ state: 'hidden' });
        await expect
          .poll(() =>
            trigger.evaluate((element) => element.ownerDocument.activeElement === element)
          )
          .toBe(true);
        await previewer
          .locator('.host')
          .getByRole('button', { name: 'Reset', exact: true })
          .click();
        await expect.poll(() => trigger.innerText()).toBe(AUTHORED_LABEL);
        await before?.dispose();
      }
      console.log('Settled Select panel geometry:', JSON.stringify(geometry));
      expect(geometry).toHaveLength(4);
      // This exact public light/dark theme is authored by the website and must
      // cross the real portal through the existing surfaceStyle channel.
      const expectedTheme = geometry.find((panel) => panel.runtime === 'react')!;
      for (const panel of geometry) {
        expect(panel.height, `${panel.runtime}/visible bounds`).toBeLessThanOrEqual(201);
        expect(panel.maxHeight, `${panel.runtime}/authored max height`).toBe('200px');
        expect(panel.overflowY, `${panel.runtime}/scrollable panel`).toBe('auto');
        expect(panel.scrollHeight, `${panel.runtime}/retained scrollable options`).toBeGreaterThan(
          panel.clientHeight
        );
        expect(panel.panelTheme, `${panel.runtime}/owned background variable`).not.toBe('');
        expect(panel.selectionTheme, `${panel.runtime}/inherited active option variable`).not.toBe(
          ''
        );
        expect(panel.panelBackground, `${panel.runtime}/visible panel paint`).not.toBe(
          'rgba(0, 0, 0, 0)'
        );
        expect(panel.selectionBackground, `${panel.runtime}/actual active option paint`).not.toBe(
          'rgba(0, 0, 0, 0)'
        );
        expect(
          [
            panel.panelBackground,
            panel.panelTheme,
            panel.selectionBackground,
            panel.selectionTheme,
          ],
          `${panel.runtime}/same owned theme`
        ).toEqual([
          expectedTheme.panelBackground,
          expectedTheme.panelTheme,
          expectedTheme.selectionBackground,
          expectedTheme.selectionTheme,
        ]);
      }
    } finally {
      await context.close();
    }
  }, 180_000);
});
