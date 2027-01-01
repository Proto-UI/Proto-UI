// @vitest-environment node
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser, openRoute, startServer, stopServer } from '../helpers/browser-harness';

const ROUTE = '/en/ui-libraries/liquid-glass/slider/';
let browser: Browser;
let baseUrl = '';
beforeAll(async () => {
  baseUrl = await startServer(ROUTE);
  browser = await launchBrowser();
}, 240_000);
afterAll(async () => {
  await browser?.close();
  await stopServer();
});

it('shows a held knob as glass on the page and in a card, and as a plain knob over a picture', async () => {
  const { context, page } = await openRoute(browser, baseUrl, ROUTE, { width: 1280, height: 900 });
  try {
    const knob = page.locator('[data-material-scene] [role=slider]').first();
    await knob.waitFor({ timeout: 60_000 });
    await knob.scrollIntoViewIfNeeded();
    /** Holds and drags the knob and returns what it reported, and how many pictures it showed. */
    /** How far the middle of the rail lies below the middle of the knob, in px. */
    const offset = () =>
      knob.evaluate((element) => {
        const middle = (box: DOMRect) => box.top + box.height / 2;
        const rail = element.parentElement!.getBoundingClientRect();
        return middle(rail) - middle(element.getBoundingClientRect());
      });
    const drag = async (card: string) => {
      await knob.evaluate((element, css) => {
        // The painted box of the demo is the last one around the slider inside its scene.
        let box = element.parentElement!;
        while (box.getBoundingClientRect().height < 60) box = box.parentElement!;
        box.style.cssText = css;
      }, card);
      const place = (await knob.boundingBox())!;
      const [x, y] = [place.x + place.width / 2, place.y + place.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await expect
        .poll(() => knob.getAttribute('data-material-reason'), { timeout: 10_000 })
        .not.toBe('no-active-material-candidate');
      const width = () => knob.evaluate((element) => element.getBoundingClientRect().width);
      await expect.poll(width, { timeout: 10_000 }).toBeCloseTo(1.55 * 37, 1);
      expect(await offset()).toBeCloseTo(0, 1);
      const seen = new Set<string>();
      const pictures = new Set<string>();
      for (let step = 0; step < 12; step++) {
        await page.mouse.move(x - 8 * step, y);
        const [state, picture] = await knob.evaluate(
          (element: HTMLElement) =>
            new Promise<[string, string]>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() =>
                  resolve([
                    `${element.dataset.materialQuality} ${element.dataset.materialReason}`,
                    element.querySelector<HTMLCanvasElement>(':scope > canvas')?.toDataURL() ?? '',
                  ])
                )
              )
            )
        );
        seen.add(state);
        if (picture.includes('data:image/png')) pictures.add(picture);
      }
      await knob.evaluate((element: HTMLElement) => {
        const covers: string[] = [];
        element.dataset.covers = '';
        const look = () => {
          const cover = element.style.getPropertyValue('--pui-glass-cover');
          if (cover) covers.push(cover);
          element.dataset.covers = covers.join(' ');
          if (cover || !covers.length) requestAnimationFrame(look);
        };
        look();
      });
      await page.mouse.up();
      await expect
        .poll(() => knob.getAttribute('data-material-quality'), { timeout: 10_000 })
        .toBe('opaque-fallback');
      await expect.poll(width, { timeout: 10_000 }).toBeCloseTo(37, 1);
      expect(await offset()).toBeCloseTo(0, 1);
      const covers = await knob.getAttribute('data-covers');
      return {
        seen: [...seen],
        pictures: pictures.size,
        covers: covers!.split(' ').filter(Boolean).map(Number),
      };
    };

    // Knob and rail have one middle, also when the slider stands.
    const vertical = page.locator('[data-demo-id="demo-liquid-glass-slider-vertical"]');
    await vertical.scrollIntoViewIfNeeded();
    const upright = vertical.locator('[role=slider][aria-orientation=vertical]').first();
    await upright.scrollIntoViewIfNeeded();
    for (const [part, across] of [
      [knob, 'y'],
      [upright, 'x'],
    ] as const) {
      const [middle, rail] = await part.evaluate((element, axis) => {
        const [own, track] = [element, element.parentElement!].map((node) =>
          node.getBoundingClientRect()
        );
        const middle = (box: DOMRect) =>
          axis === 'x' ? box.left + box.width / 2 : box.top + box.height / 2;
        return [middle(own!), middle(track!)];
      }, across);
      expect(middle).toBeCloseTo(rail!, 1);
    }
    await knob.scrollIntoViewIfNeeded();

    const plain = await drag('');
    expect(plain.seen).toEqual(['self-optical rendered']);
    // The fill of the rail ends under the knob, so the glass over it changes as the knob moves.
    expect(plain.pictures).toBeGreaterThan(3);
    // The white comes back over the glass step by step.
    expect(plain.covers[0]).toBe(0);
    expect(plain.covers.filter((cover) => cover > 0.05 && cover < 0.95).length).toBeGreaterThan(1);
    const card = await drag(
      'background: #fff; border: 1px solid #ddd; border-radius: 20px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.2)'
    );
    expect(card.seen).toEqual(['self-optical rendered']);
    const over = await drag(
      `background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E")`
    );
    expect(over).toEqual({
      seen: ['opaque-fallback source-painted-ancestor'],
      pictures: 0,
      covers: [],
    });
    // Where motion is not wanted, a held knob turns to glass, but keeps its size.
    await drag('');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await knob.hover();
    await page.mouse.down();
    await expect
      .poll(() => knob.getAttribute('data-material-quality'), { timeout: 10_000 })
      .toBe('self-optical');
    expect((await knob.boundingBox())!.width).toBe(37);
    await page.mouse.up();
  } finally {
    await context.close();
  }
}, 180_000);

it('turns the held knob of a switch to glass about its own middle and lets it slide back to white', async () => {
  const route = '/en/ui-libraries/liquid-glass/switch/';
  const { context, page } = await openRoute(browser, baseUrl, route, { width: 1280, height: 900 });
  try {
    const track = page.locator('[data-material-scene] [role=switch]').first();
    await track.waitFor({ timeout: 60_000 });
    await track.scrollIntoViewIfNeeded();
    const knob = track.locator('> *').first();
    /** The middle of the knob from the middle of the track, and the size of the knob. */
    const place = () =>
      knob.evaluate((element) => {
        const [own, rail] = [element, element.closest('[role=switch]')!].map((node) =>
          node.getBoundingClientRect()
        );
        return [
          own!.left + own!.width / 2 - rail!.left - rail!.width / 2,
          own!.top + own!.height / 2 - rail!.top - rail!.height / 2,
          own!.width,
          own!.height,
        ].map((value) => Math.round(value * 10) / 10);
      });
    const quality = () => knob.getAttribute('data-material-quality');
    expect(await place()).toEqual([-11, 0, 37, 24]);
    await track.hover();
    await page.mouse.down();
    await expect.poll(place, { timeout: 10_000 }).toEqual([-11, 0, 58.5, 37.9]);
    expect(await quality()).toBe('self-optical');
    await page.mouse.up();
    await expect.poll(quality, { timeout: 10_000 }).toBe('opaque-fallback');
    await expect.poll(place, { timeout: 10_000 }).toEqual([11, 0, 37, 24]);
  } finally {
    await context.close();
  }
}, 180_000);
