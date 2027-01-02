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

it('edits the checked style of the official Duostrap vertical WC example without replacing its state', async () => {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 960 },
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(80_000);
  page.setDefaultNavigationTimeout(120_000);
  const errors: string[] = [];
  const consoleErrors: string[] = [];
  const requested: string[] = [];
  const blockedExternal: string[] = [];
  const origin = new URL(baseUrl).origin;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await context.route(/^https?:/, (request) => {
    const url = new URL(request.request().url());
    if (url.origin !== origin) {
      blockedExternal.push(url.origin);
      return request.abort();
    }
    requested.push(decodeURIComponent(url.pathname));
    return request.continue();
  });
  try {
    expect((await page.goto(baseUrl + route, { waitUntil: 'domcontentloaded' }))?.ok()).toBe(true);
    const demo = page.locator('[data-demo-id="demo-duostrap-resizable-vertical"]').first();
    await choosePreviewRuntime(page, demo, 'wc');
    const engine = demo.locator('[data-preview-segments="engine"]');
    await engine.locator('[data-value="compiler"]').click();
    const root = demo.locator('[data-panel="preview"] wc-duostrap-resizable-root').first();
    const controls = demo.locator('[data-checked-style-slot]');
    const separator = root.getByRole('separator');
    await controls.waitFor({ timeout: 120_000 });
    await expect
      .poll(() => separator.getAttribute('aria-valuenow'), { timeout: 30_000 })
      .toBe('25');
    expect(await demo.locator('[data-preview-engine-note]').textContent()).toBe('');
    expect(
      requested.some((url) => url.includes('checked-style-duostrap-resizable-root.generated'))
    ).toBe(false);
    const nodes = await root.evaluateHandle((element) => ({
      root: element,
      panels: [...element.querySelectorAll('wc-duostrap-resizable-panel')],
      handle: element.querySelector('wc-duostrap-resizable-handle'),
      separator: element.querySelector('[role="separator"]'),
      labels: [...element.querySelectorAll('span')].filter((node) =>
        ['Header', 'Content'].includes(node.textContent ?? '')
      ),
    }));
    const selected = controls.locator('select');
    const apply = controls.getByRole('button', { name: 'Compile & apply', exact: true });
    const reset = controls.getByRole('button', { name: 'Reset', exact: true });
    const status = controls.getByRole('status');
    const observe = () =>
      nodes.evaluate(({ root, panels, handle, separator, labels }) => {
        const current = document.querySelector(
          '[data-demo-id="demo-duostrap-resizable-vertical"] [data-panel="preview"] wc-duostrap-resizable-root'
        );
        const same = (a: (Element | null)[], b: (Element | null)[]) =>
          a.length === b.length && a.every((node, index) => node === b[index]);
        return {
          sameRoot: root === current,
          samePanels: same(panels, [
            ...(current?.querySelectorAll('wc-duostrap-resizable-panel') ?? []),
          ]),
          sameHandle: handle === current?.querySelector('wc-duostrap-resizable-handle'),
          sameSeparator: separator === current?.querySelector('[role="separator"]'),
          sameLabels: same(
            labels,
            [...(current?.querySelectorAll('span') ?? [])].filter((node) =>
              ['Header', 'Content'].includes(node.textContent ?? '')
            )
          ),
          focused: document.activeElement === separator,
          value: separator?.getAttribute('aria-valuenow'),
          orientation: separator?.getAttribute('aria-orientation'),
          authoredOrientation: (root as HTMLElement & { orientation?: string }).orientation,
          authoredDefaultSizes: (root as HTMLElement & { defaultSizes?: number[] }).defaultSizes,
          style: (root.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean).sort(),
          panelStyles: panels.map((node) => node.getAttribute('data-pui-style')),
          handleStyle: handle?.getAttribute('data-pui-style'),
          checkedToken: (root as HTMLElement & { puiCheckedStyleToken?: string })
            .puiCheckedStyleToken,
          font: getComputedStyle(root).fontFamily,
          panelFonts: panels.map((node) => getComputedStyle(node).fontFamily),
          panelSizes: panels.map((node) =>
            (node as HTMLElement).style.getPropertyValue('--pui-size')
          ),
          labels: labels.map((node) => node.textContent),
        };
      });
    const expectIdentity = (state: Awaited<ReturnType<typeof observe>>, focused = true) => {
      expect(
        state.sameRoot &&
          state.samePanels &&
          state.sameHandle &&
          state.sameSeparator &&
          state.sameLabels
      ).toBe(true);
      expect(state.focused).toBe(focused);
      expect(state.authoredOrientation).toBe('vertical');
      expect(state.authoredDefaultSizes).toEqual([25, 75]);
      expect(state.labels).toEqual(['Header', 'Content']);
    };
    const waitValue = async (value: number) =>
      expect
        .poll(() => separator.getAttribute('aria-valuenow'), { timeout: 20_000 })
        .toBe(String(value));
    const shot = async (name: string) => {
      if (process.env.DUOSTRAP_VERTICAL_PROOF_DIR)
        await demo.locator('[data-panel="preview"]').screenshot({
          path: process.env.DUOSTRAP_VERTICAL_PROOF_DIR + '/' + name + '.png',
        });
    };
    await separator.focus();
    await separator.press('ArrowDown');
    await waitValue(26);
    const before = await observe();
    expectIdentity(before);
    expect(before.style).toContain('font-sans');
    expect(before.style).not.toContain('font-mono');
    // Duostrap sets --pui-font-sans to its own Helvetica theme on the website.
    expect(before.font).toMatch(/Helvetica Neue/);
    await shot('vertical-before-26');
    await selected.selectOption('font-mono');
    // A real click moves focus to its own button. The compiler publication
    // must not steal that focus or replace the existing Resizable instance.
    await apply.click();
    expect(await apply.evaluate((button) => document.activeElement === button)).toBe(true);
    await expect
      .poll(
        async () => {
          const value = await status.textContent();
          return value?.startsWith('Not applied:') || value?.startsWith('Compiled & applied:')
            ? value
            : null;
        },
        { timeout: 90_000 }
      )
      .not.toBeNull();
    expect(await status.textContent()).toContain('Compiled & applied: font-mono');
    const mono = await observe();
    expectIdentity(mono, false);
    expect(await apply.evaluate((button) => document.activeElement === button)).toBe(true);
    expect(mono.value).toBe('26');
    expect(mono.checkedToken).toBe('font-mono');
    expect(mono.font).not.toBe(before.font);
    expect(mono.font).toMatch(/mono|menlo|consolas|courier/i);
    expect(mono.panelFonts.every((font) => font === mono.font)).toBe(true);
    expect(mono.style).toEqual(
      before.style.map((token) => (token === 'font-sans' ? 'font-mono' : token)).sort()
    );
    expect(mono.panelStyles).toEqual(before.panelStyles);
    expect(mono.handleStyle).toEqual(before.handleStyle);
    expect(mono.panelSizes).toEqual(before.panelSizes);
    expect(
      requested.some((url) => url.includes('checked-style-duostrap-resizable-root.generated'))
    ).toBe(true);
    await separator.focus();
    await separator.press('ArrowDown');
    await waitValue(27);
    const changed = await observe();
    expectIdentity(changed);
    expect(changed.panelSizes).not.toEqual(before.panelSizes);
    await shot('vertical-mono-27');

    // A tampered HTML selection must still pass the checked editor, not a
    // separate unchecked string-to-style path.
    const priorCode = await controls.locator('details pre').first().textContent();
    await selected.evaluate((element) => {
      const select = element as HTMLSelectElement;
      select.append(new Option('unapproved', 'unapproved'));
      select.value = 'unapproved';
    });
    await apply.click();
    await expect.poll(() => status.textContent(), { timeout: 30_000 }).toContain('Not applied:');
    expect(await controls.locator('details pre').first().textContent()).toBe(priorCode);
    const rejected = await observe();
    expect(rejected).toEqual({ ...changed, focused: false });
    expect(await apply.evaluate((button) => document.activeElement === button)).toBe(true);
    await reset.click();
    await expect
      .poll(() => status.textContent(), { timeout: 60_000 })
      .toContain('Compiled & applied: font-sans');
    const restored = await observe();
    expectIdentity(restored, false);
    expect(await reset.evaluate((button) => document.activeElement === button)).toBe(true);
    expect(restored.value).toBe('27');
    expect(restored.checkedToken).toBe('font-sans');
    expect(restored.style).toEqual(before.style);
    expect(restored.font).toBe(before.font);
    expect(restored.panelSizes).toEqual(changed.panelSizes);
    await shot('vertical-reset-27');

    const retiredApply = await apply.elementHandle();
    await engine.locator('[data-value="adapter"]').click();
    await expect.poll(() => root.count(), { timeout: 30_000 }).toBe(0);
    await expect.poll(() => controls.count()).toBe(0);
    expect(await nodes.evaluate(({ root }) => root.isConnected)).toBe(false);
    await engine.locator('[data-value="compiler"]').click();
    await controls.waitFor({ timeout: 90_000 });
    await waitValue(25);
    await retiredApply?.evaluate((button) => (button as HTMLButtonElement).click());
    expect(await nodes.evaluate(({ root }) => root.isConnected)).toBe(false);
    expect(await status.textContent()).toContain('Choose an allowed style');
    expect(await separator.getAttribute('aria-valuenow')).toBe('25');
    expect(errors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(blockedExternal).toEqual([]);
  } finally {
    await context.close();
  }
}, 180_000);
