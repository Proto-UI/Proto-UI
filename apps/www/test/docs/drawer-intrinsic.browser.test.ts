// @vitest-environment node
/** The size and gestures of a Drawer, measured on the examples a reader opens. */
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser, startServer, stopServer, type RuntimeId } from '../helpers/browser-harness';

const LIBRARIES = '/en/ui-libraries';
const SOON = { timeout: 15_000 };
let browser: Browser;
let baseUrl = '';

beforeAll(async () => {
  baseUrl = await startServer(`${LIBRARIES}/shadcn/drawer/`);
  browser = await launchBrowser();
}, 150_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

/** Opens one example of a Drawer page by keyboard and hands over its panel. */
async function opened(
  [route, id]: readonly [string, string],
  runtime: RuntimeId,
  viewport: { width: number; height: number },
  use: (page: Page, panel: Locator, trigger: Locator) => Promise<void>
) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(
    (adapter) => localStorage.setItem('preferred-prototypes-adapter', adapter),
    runtime
  );
  try {
    await page.goto(`${baseUrl}${LIBRARIES}/${route}/drawer/`);
    const example = page.locator(`[data-demo-id="${id}"]`);
    await example.scrollIntoViewIfNeeded();
    const trigger = example.locator('[aria-haspopup="dialog"]');
    await trigger.waitFor({ timeout: 45_000 });
    // An example is inert until the page shows it, and a key pressed before that goes nowhere.
    await expect
      .poll(() => trigger.evaluate((node) => node.closest('[inert]') === null), SOON)
      .toBe(true);
    await trigger.press('Enter');
    const panel = page.getByRole('dialog');
    await panel.waitFor();
    await use(page, panel, trigger);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}
/** The panel once it no longer moves. */
async function settled(page: Page, panel: Locator) {
  await panel.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)));
  await page.waitForTimeout(200);
  return (await panel.boundingBox())!;
}

it('is as high as short content, and keeps long content and its Close in the window', async () => {
  const phone = { width: 390, height: 500 };
  await opened(
    ['shadcn', 'demo-shadcn-drawer'],
    'vue',
    { width: 390, height: 900 },
    async (page, panel) => {
      const box = await settled(page, panel);
      expect(box.height).toBeLessThan(700);
      expect(await panel.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThan(2);
      expect(Math.abs(box.y + box.height - 900)).toBeLessThan(2);
    }
  );
  await opened(
    ['shadcn', 'demo-shadcn-drawer-scroll'],
    'wc',
    phone,
    async (page, panel, trigger) => {
      const box = await settled(page, panel);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.height).toBeLessThanOrEqual(421);
      const last = panel.getByText('Theme profiles', { exact: true });
      const below = (await last.boundingBox())!.y;
      await last.scrollIntoViewIfNeeded();
      expect((await last.boundingBox())!.y).toBeLessThan(below - 50);
      const close = panel.getByRole('button', { name: 'Close', exact: true });
      const button = (await close.boundingBox())!;
      expect(button.y + button.height).toBeLessThanOrEqual(phone.height);
      await close.click();
      await panel.waitFor({ state: 'hidden' });
      await expect
        .poll(() => trigger.evaluate((node) => node === document.activeElement), SOON)
        .toBe(true);
    }
  );
}, 120_000);

it.each([
  [['base', 'demo-base-drawer-snap'], 'react'],
  [['shadcn', 'demo-shadcn-drawer-snap'], 'vue2'],
  [['brutalist/components', 'demo-brutalist-drawer-snap'], 'wc'],
  [['duostrap', 'demo-duostrap-drawer-snap'], 'vue'],
  [['liquid-glass', 'demo-liquid-glass-drawer-snap'], 'react'],
] as const)(
  'changes the size of %j in %s by key, and follows a drag of its handle',
  async (example, runtime) => {
    await opened(example, runtime, { width: 900, height: 800 }, async (page, panel) => {
      const handle = panel.getByRole('separator');
      const sizeAfter = async (key: string, percent: string) => {
        await handle.press(key);
        await expect.poll(() => handle.getAttribute('aria-valuenow'), SOON).toBe(percent);
        return settled(page, panel);
      };
      const full = await sizeAfter('End', '100');
      const half = await sizeAfter('Home', '50');
      // The upper edge, because a panel can keep room below it.
      expect(Math.abs(full.height - (full.y + full.height - half.y) * 2)).toBeLessThanOrEqual(4);

      // A short drag moves the panel with the pointer; letting go near the start brings it back.
      const grip = (await handle.boundingBox())!;
      const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 60, { steps: 6 });
      await expect
        .poll(async () => (await panel.boundingBox())!.y, SOON)
        .toBeGreaterThan(half.y + 20);
      await page.mouse.move(x, y + 10, { steps: 6 });
      await page.waitForTimeout(200);
      await page.mouse.up();
      await expect
        .poll(async () => Math.abs((await panel.boundingBox())!.y - half.y), SOON)
        .toBeLessThanOrEqual(2);
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
    });
  },
  90_000
);

it('scales the Handle with the text size, centers it and counts it once in the height', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  try {
    await page.goto(`${baseUrl}${LIBRARIES}/shadcn/drawer/`);
    // The examples use another style; this Drawer has the default one.
    await page.evaluate(async () => {
      const load = new Function('url', 'return import(url)') as (url: string) => Promise<any>;
      const previewer = '/src/components/PrototypePreviewer';
      const { renderDemo } = await load(`${previewer}/demo-renderer.ts`);
      const { loadPrototypes } = await load(`${previewer}/prototype-modules.ts`);
      const part = (name: string, props: object, children: unknown[]) => ({
        kind: 'proto',
        prototypeId: `shadcn-drawer-${name}`,
        ref: `sized-${name}`,
        props,
        children,
      });
      const content = [part('handle', {}, []), part('title', {}, ['Sized'])];
      const still = { side: 'bottom', enterDuration: 0, leaveDuration: 0 };
      const root = part('root', { defaultOpen: true }, [part('content', still, content)]);
      await loadPrototypes(['root', 'content', 'handle', 'title'].map((n) => `shadcn-drawer-${n}`));
      const host = document.body.appendChild(document.createElement('div'));
      await renderDemo({ host, runtime: 'react', demo: { type: 'demo', root } });
    });
    const panel = page.locator('[data-demo-ref="sized-content"]');
    await panel.waitFor();
    for (const root of [16, 32]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`;
      }, root);
      const box = await settled(page, panel);
      const handle = (await page.locator('[data-demo-ref="sized-handle"]').boundingBox())!;
      const title = (await page.locator('[data-demo-ref="sized-title"]').boundingBox())!;
      const [top, bottom] = await panel.evaluate((node) => {
        const css = getComputedStyle(node);
        return [parseFloat(css.borderTopWidth), parseFloat(css.borderBottomWidth)];
      });
      expect(handle.width).toBeCloseTo(100, 1);
      expect(handle.height).toBeCloseTo(root / 2, 1);
      expect(handle.y - box.y - top).toBeCloseTo(root, 1);
      expect(handle.x + handle.width / 2).toBeCloseTo(box.x + box.width / 2, 1);
      expect(title.y).toBeCloseTo(handle.y + handle.height, 1);
      expect(box.height).toBeCloseTo(top + root + root / 2 + title.height + bottom, 1);
    }
  } finally {
    await page.close();
  }
}, 90_000);
