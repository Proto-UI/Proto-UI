// @vitest-environment node
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser, startServer, stopServer } from '../../test/helpers/browser-harness';

const PHOTOS = '/en/test/image-preview-markdown/';
const FIGURES = '/en/test/image-preview-mdx/';
const RASTER = 'Raster comparison diagram';
let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  baseUrl = await startServer([PHOTOS, FIGURES]);
  browser = await launchBrowser();
}, 180_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 30_000);

async function visit(
  route: string,
  use: (page: Page) => Promise<void>,
  options: Parameters<Browser['newContext']>[0] = {}
) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ...options,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${baseUrl}${route}`);
    await use(page);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}
const trigger = (page: Page, name: string) =>
  page.getByRole('button', { name: `Enlarge image: ${name}`, exact: true });
const preview = (page: Page) => page.getByRole('dialog', { name: 'Image preview' });
const width = async (page: Page) => (await preview(page).boundingBox())?.width ?? 0;
async function settled(page: Page) {
  await preview(page).locator('.docs-image-full').waitFor();
  await page.waitForFunction(() =>
    document.querySelector('[data-docs-image-content]')?.matches('[data-transition-state=entered]')
  );
}

it('grows from its place, fits the window, and closes by keyboard to where the reader was', async () => {
  await visit(PHOTOS, async (page) => {
    const source = trigger(page, RASTER);
    await source.focus();
    const small = (await source.locator('img').boundingBox())!;
    const scroll = await page.evaluate(() => scrollY);
    // Record the width in each frame of the opening.
    await page.evaluate(() => {
      const widths: number[] = ((window as any).widths = []);
      const frame = () => {
        const content = document.querySelector('[data-docs-image-content]');
        const now = content?.getBoundingClientRect().width;
        if (now) widths.push(now);
        requestAnimationFrame(frame);
      };
      frame();
    });
    await page.keyboard.press('Enter');
    await settled(page);

    const image = (await preview(page).locator('.docs-image-full').boundingBox())!;
    expect(image.width).toBeGreaterThan(small.width * 1.2);
    expect(image.width / image.height).toBeCloseTo(small.width / small.height, 1);
    expect(Math.min(image.x, image.y)).toBeGreaterThanOrEqual(0);
    expect(image.x + image.width).toBeLessThanOrEqual(1280);
    expect(image.y + image.height).toBeLessThanOrEqual(900);
    const widths: number[] = await page.evaluate(() => (window as any).widths);
    const between = (value: number) => value > small.width * 1.05 && value < image.width * 0.95;
    expect(widths.some(between), 'a size between the source and the full image').toBe(true);

    // The button for the keyboard shows only when it has the focus.
    await page.keyboard.press('Tab');
    const close = preview(page).getByRole('button', { name: 'Close preview' });
    await expect.poll(() => close.evaluate((el) => el === document.activeElement)).toBe(true);
    const box = (await close.boundingBox())!;
    const hit = await close.evaluate(
      (el, [x, y]) => el.contains(document.elementFromPoint(x!, y!)),
      [box.x + box.width / 2, box.y + box.height / 2]
    );
    expect(hit, 'Close is visible above the image').toBe(true);
    await page.keyboard.press('Enter');
    await preview(page).waitFor({ state: 'hidden' });
    expect(await source.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await page.evaluate(() => scrollY)).toBe(scroll);
    expect(await source.locator('img').isVisible()).toBe(true);
  });
}, 90_000);

it('closes on a tap beside the image on a phone, also while it still opens', async () => {
  await visit(
    PHOTOS,
    async (page) => {
      const source = trigger(page, RASTER);
      await source.tap();
      await settled(page);
      expect(await width(page)).toBeLessThanOrEqual(390);
      await page.touchscreen.tap(195, 20);
      await preview(page).waitFor({ state: 'hidden' });

      await source.tap();
      await preview(page).waitFor();
      await page.keyboard.press('Escape');
      await preview(page).waitFor({ state: 'hidden' });
      await source.tap();
      await settled(page);
    },
    { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
  );
}, 90_000);

it('opens drawings with their caption, and leaves links and other actions alone', async () => {
  await visit(FIGURES, async (page) => {
    await trigger(page, 'Static inline diagram').click();
    await settled(page);
    expect(
      await preview(page)
        .locator('.docs-image-full')
        .evaluate((img: HTMLImageElement) => img.naturalWidth)
    ).toBeGreaterThan(0);
    expect(await preview(page).textContent()).toContain('Only static shapes and text');
    await page.keyboard.press('Escape');
    await preview(page).waitFor({ state: 'hidden' });

    await trigger(page, 'Unavailable diagram').click();
    await preview(page).getByText('This image could not be loaded').waitFor();
    await page.keyboard.press('Escape');
    await preview(page).waitFor({ state: 'hidden' });

    for (const name of ['Unsupported styled vector', 'Explicit opt out', 'Original image action'])
      expect(await trigger(page, name).count(), name).toBe(0);
    await page.getByRole('button', { name: 'Original image action' }).click();
    expect(await preview(page).isVisible()).toBe(false);
  });
  await visit(PHOTOS, async (page) => {
    await trigger(page, RASTER).waitFor();
    await page.getByRole('link', { name: 'Linked vector' }).click();
    expect(new URL(page.url()).hash).toBe('#linked-destination');
    expect(await preview(page).isVisible()).toBe(false);
  });
}, 90_000);

it('opens without movement when the reader asks for less, and needs no JavaScript to read', async () => {
  await visit(
    PHOTOS,
    async (page) => {
      await trigger(page, RASTER).click();
      await preview(page).waitFor();
      const first = await width(page);
      await settled(page);
      expect(await width(page)).toBe(first);
    },
    { reducedMotion: 'reduce' }
  );
  await visit(
    PHOTOS,
    async (page) => {
      expect(await page.getByRole('img', { name: RASTER }).isVisible()).toBe(true);
      expect(await page.locator('[data-docs-image-trigger]').count()).toBe(0);
    },
    { javaScriptEnabled: false }
  );
}, 90_000);
