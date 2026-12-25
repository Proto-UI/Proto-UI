// @vitest-environment node
/** Prototype styles are complete without the site, and give way to the styles of the page they are in. */
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  renderProtoShadowStyleTokenCss,
  renderProtoStyleTokenCss,
} from '../../../../packages/cli/src/services/proto-style-css';
import { launchBrowser, RUNTIMES, startServer, stopServer } from '../helpers/browser-harness';

const ALONE = '/en/test/style-isolation/';
const SITE = '/en/ui-libraries/shadcn/select/';
let browser: Browser;
let baseUrl = '';
let page: Page;

beforeAll(async () => {
  baseUrl = await startServer(ALONE);
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
}, 150_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

/** Computed values of the control with this ref, read from the element that carries the styles. */
const look = (ref: string, names: string[]) =>
  page.locator(`[data-demo-ref="${ref}"]`).evaluate((node, names) => {
    const styled = node.matches('textarea, button') ? node : node.querySelector('textarea');
    const css = getComputedStyle(styled ?? node);
    return names.map((name) => css.getPropertyValue(name)).join(' | ');
  }, names);

it('sizes styled parts by their border box, and leaves other elements alone', async () => {
  const tokens = ['w-[40px]', 'p-[10px]', 'border-2', 'box-content'];
  await page.setContent('<main></main>');
  const widths = await page.evaluate(
    ([documentCss, shadowCss]) => {
      const parts = `<div data-pui-style="w-[40px] p-[10px] border-2"></div>
        <div data-pui-style="w-[40px] p-[10px] border-2 box-content"></div>
        <div style="width:40px;padding:10px;border:2px solid"></div>`;
      const main = document.querySelector('main')!;
      main.innerHTML = `<style>${documentCss}</style>${parts}<section></section>`;
      const shadow = main.querySelector('section')!.attachShadow({ mode: 'open' });
      shadow.innerHTML = `<style>${shadowCss}</style>${parts}`;
      return [main, shadow].map((root) =>
        [...root.querySelectorAll(':scope > div, :host > div')].map(
          (node) => node.getBoundingClientRect().width
        )
      );
    },
    [renderProtoStyleTokenCss(tokens), renderProtoShadowStyleTokenCss(tokens)]
  );
  expect(widths).toEqual([
    [40, 64, 64],
    [40, 64, 64],
  ]);
});

it.each([
  ['light', 'rgb(19, 31, 43)', 'rgb(57, 81, 105)'],
  ['dark', 'rgb(221, 229, 237)', 'rgb(117, 139, 161)'],
])(
  'looks right in a plain %s page with the colors and rules of that page',
  async (theme, foreground, input) => {
    await page.goto(`${baseUrl}${ALONE}?theme=${theme}`);
    await page.waitForFunction(() => document.documentElement.dataset.styleIsolationReady, null, {
      timeout: 90_000,
    });
    expect(await page.evaluate(() => document.documentElement.dataset.styleIsolationError)).toBe(
      undefined
    );
    await page.waitForTimeout(400);
    const box = ['box-sizing', 'margin-top', 'padding-top', 'border-top-width', 'opacity'];
    const paint = ['color', 'border-top-color'];
    const native = [...box, 'background-color', 'color'];
    const own = 'content-box | 4px | 5px | 3px | 0.75 | rgb(23, 45, 67) | rgb(210, 220, 230)';
    for (const runtime of RUNTIMES) {
      // The page's base rules lose, its theme values win.
      expect(await look(`textarea-editable-${runtime}`, box), runtime).toBe(
        'border-box | 0px | 8px | 1px | 1'
      );
      expect(await look(`textarea-editable-${runtime}`, paint), runtime).toBe(
        `${foreground} | ${input}`
      );
      expect(Number(await look(`textarea-disabled-${runtime}`, ['opacity'])), runtime).toBeLessThan(
        1
      );
      // The page's own rules in a later layer win over the prototype.
      expect(await look(`textarea-override-${runtime}`, native), runtime).toBe(own);
      expect(await look(`textarea-utility-layer-${runtime}`, native), runtime).toBe(own);
      // A popup at the end of the page is painted as well.
      const popup = page.getByText(`Standalone hover content ${runtime}`, { exact: true });
      expect(
        await popup.evaluate((node) => {
          const part = node.closest('[data-pui-style]') ?? node;
          return getComputedStyle(part).backgroundColor;
        }),
        runtime
      ).toBe(
        await page
          .locator('[data-token-probe="popover"]')
          .evaluate((node) => getComputedStyle(node).backgroundColor)
      );
    }
    // A browser button of its own document shows what an untouched button looks like.
    const untouched = page.frameLocator('[data-unstyled-baseline]');
    await untouched.locator('html').evaluate((node, theme) => {
      node.style.colorScheme = theme;
    }, theme);
    const button = ['font', 'color', 'margin', 'padding', 'border', 'background-color'];
    const css = (node: Element, names: string[]) =>
      names.map((name) => getComputedStyle(node).getPropertyValue(name));
    expect(await page.locator('[data-unstyled-control]').evaluate(css, button)).toEqual(
      await untouched.locator('[data-baseline-control]').evaluate(css, button)
    );
  },
  150_000
);

it('paints focus and an open Hover Card in a plain page, and takes both away again', async () => {
  await page.goto(`${baseUrl}${ALONE}?theme=light`);
  await page.waitForFunction(() => document.documentElement.dataset.styleIsolationReady, null, {
    timeout: 90_000,
  });
  const ring = () => look('textarea-editable-react', ['border-top-color', 'box-shadow']);
  const settled = () => page.waitForTimeout(400);
  await settled();
  const resting = await ring();
  const field = page.locator('[data-demo-ref="textarea-editable-react"]');
  await field.focus();
  await settled();
  const [border, shadow] = (await ring()).split(' | ');
  expect(border).not.toBe(resting.split(' | ')[0]);
  expect(shadow).not.toBe(resting.split(' | ')[1]);
  await field.blur();
  await settled();
  expect(await ring()).toBe(resting);

  const trigger = page.locator('[data-demo-ref="hover-trigger-react"]');
  const card = page.getByText('Standalone hover content react', { exact: true });
  const shown = async () =>
    (await card.isVisible()) &&
    (await card.evaluate((node) => {
      const part = node.closest('[data-pui-style]') ?? node;
      return getComputedStyle(part).opacity === '1' && getComputedStyle(part).boxShadow !== 'none';
    }));
  await trigger.hover();
  await expect.poll(shown).toBe(true);
  await page.mouse.move(1400, 5);
  await expect.poll(() => card.isVisible()).toBe(false);
  await trigger.hover();
  await expect.poll(shown).toBe(true);
}, 120_000);

it('lets the layers of a documentation page override a prototype in every runtime', async () => {
  await page.goto(`${baseUrl}${SITE}`);
  await page.waitForLoadState('networkidle');
  const paddings = await page.evaluate(async (runtimes) => {
    // Vitest rewrites import() for Node; this one has to run in the browser.
    const load = new Function('url', 'return import(url)') as (url: string) => Promise<any>;
    const previewer = '/src/components/PrototypePreviewer';
    const { renderDemo } = await load(`${previewer}/demo-renderer.ts`);
    const { loadPrototypes } = await load(`${previewer}/prototype-modules.ts`);
    await loadPrototypes(['shadcn-textarea-root']);
    const style = document.createElement('style');
    style.textContent = `@layer utilities { .t-utilities { padding: 5px 7px } }
      @layer components { .t-components { padding: 24px 32px } }`;
    document.head.append(style);
    const found: Record<string, string[]> = {};
    for (const runtime of runtimes) {
      const host = document.createElement('div');
      document.querySelector('main')!.append(host);
      const children = ['', 't-components', 't-utilities'].map((className) => ({
        kind: 'proto',
        prototypeId: 'shadcn-textarea-root',
        className,
        props: { ariaLabel: 'Text' },
      }));
      await renderDemo({ host, runtime, demo: { type: 'demo', root: { kind: 'box', children } } });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      found[runtime] = [...host.querySelectorAll('textarea')].map(
        (node) => getComputedStyle(node).padding
      );
    }
    return found;
  }, RUNTIMES);
  for (const runtime of RUNTIMES) {
    expect(paddings[runtime], runtime).toEqual(['8px 12px', '24px 32px', '5px 7px']);
  }
}, 90_000);
