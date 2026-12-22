// @vitest-environment node
import type { Browser, Locator, Page } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser, startServer, stopServer } from '../helpers/browser-harness';

const route = '/zh-cn/start-here/quick-start/';
let browser: Browser;
let baseUrl: string;

beforeAll(async () => {
  baseUrl = await startServer(route);
  browser = await launchBrowser();
}, 150_000);

afterAll(async () => {
  await browser?.close();
  await stopServer();
}, 60_000);

async function openRoute(
  contextOptions: Parameters<Browser['newContext']>[0],
  targetRoute = route
) {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const response = await page.goto(`${baseUrl}${targetRoute}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  expect(response?.ok()).toBe(true);
  return { context, page };
}

interface PixelBand {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerY: number;
}

async function elementRawPixels(locator: Locator) {
  const png = await locator.screenshot();
  return sharp(png).raw().toBuffer({ resolveWithObject: true });
}

/** Group dark pixels into contiguous horizontal ink bands (CSS-px coordinates relative to element). */
async function readHorizontalInkBands(locator: Locator, mergeGapCssPx = 3): Promise<PixelBand[]> {
  const cssWidth = (await locator.boundingBox())!.width;
  const { data, info } = await elementRawPixels(locator);
  const W = info.width;
  const H = info.height;
  const ch = info.channels;
  const scale = W / cssWidth;
  const pts: Array<[number, number]> = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * ch;
      if (data[i]! < 150 && data[i + 1]! < 150 && data[i + 2]! < 150) pts.push([x, y]);
    }
  }
  if (!pts.length) return [];
  const ys = [...new Set(pts.map(([, y]) => y))].sort((a, b) => a - b);
  const yBands: Array<[number, number]> = [];
  let start = ys[0]!;
  let prev = ys[0]!;
  for (const y of ys.slice(1)) {
    if (y - prev > mergeGapCssPx * scale) {
      yBands.push([start, prev]);
      start = y;
    }
    prev = y;
  }
  yBands.push([start, prev]);
  return yBands.map(([y0, y1]) => {
    const bandPts = pts.filter(([, y]) => y >= y0 && y <= y1);
    const xs = bandPts.map(([x]) => x);
    return {
      minX: Math.min(...xs) / scale,
      maxX: Math.max(...xs) / scale,
      minY: y0 / scale,
      maxY: y1 / scale,
      centerY: (y0 + y1) / 2 / scale,
    };
  });
}

/** Dark-ink vertical bounds inside sub-element boxes, relative to the frame element. */
async function readSubElementInkCenterY(
  page: Page,
  frameSelector: string,
  subSelectors: readonly [string, string],
  options: { padCss?: number; excludeBottomCss?: number } = {}
) {
  const frame = page.locator(frameSelector).first();
  const boxes = await frame.evaluate(
    (el, sels) => {
      const fr = el.getBoundingClientRect();
      return sels.map((sel) => {
        const r = el.querySelector(sel)!.getBoundingClientRect();
        return { x: r.left - fr.left, y: r.top - fr.top, width: r.width, height: r.height };
      });
    },
    subSelectors as [string, string]
  );
  const { data, info } = await elementRawPixels(frame);
  const W = info.width;
  const H = info.height;
  const ch = info.channels;
  const scale = W / (await frame.boundingBox())!.width;
  const pad = options.padCss ?? 1;
  const bottomLimit = H - Math.floor((options.excludeBottomCss ?? 0) * scale);
  const centers = boxes.map((b) => {
    const x0 = Math.max(0, Math.floor((b.x - pad) * scale));
    const x1 = Math.min(W, Math.ceil((b.x + b.width + pad) * scale));
    const y0 = Math.max(0, Math.floor((b.y - pad) * scale));
    const y1 = Math.min(H, Math.min(bottomLimit, Math.ceil((b.y + b.height + pad) * scale)));
    let minY = Infinity;
    let maxY = -Infinity;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * ch;
        if (data[i]! < 175 && data[i + 1]! < 175 && data[i + 2]! < 175) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    expect(Number.isFinite(minY), `dark ink must exist for ${subSelectors.join(', ')}`).toBe(true);
    return (minY + maxY) / 2 / scale;
  });
  return centers[0]! - centers[1]!;
}

it('optically aligns code caption Lucide icons with their labels (#2934)', async () => {
  const { context, page } = await openRoute({
    viewport: { width: 1280, height: 1100 },
    deviceScaleFactor: 2,
  });
  try {
    await page.locator('#quick-start-cli-help [data-code-file-header] svg').waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const [label, frame] of [
      ['terminal caption', '#quick-start-cli-help > [data-code-file-header]'],
      ['file caption', '[id^="cli-init-generated-code-"] > [data-code-file-header]'],
    ] as const) {
      const delta = await readSubElementInkCenterY(page, frame, ['svg', '[data-code-file-title]'], {
        padCss: 1,
        excludeBottomCss: 5,
      });
      expect(
        Math.abs(delta),
        `${label} icon vs label ink center delta (CSS px)`
      ).toBeLessThanOrEqual(1);
    }
  } finally {
    await context.close();
  }
}, 120_000);

it('keeps details disclosure indicator and Typography-enhanced summary label on one line (#2934)', async () => {
  const { context, page } = await openRoute({
    viewport: { width: 1280, height: 1100 },
    deviceScaleFactor: 2,
  });
  try {
    const summary = page.locator('details[data-cli-provenance] > summary');
    await summary
      .locator('[data-typography-prototype]')
      .waitFor({ state: 'attached', timeout: 45_000 });
    await page.evaluate(() => document.fonts.ready);
    const bands = await readHorizontalInkBands(summary);
    expect(bands.length, `summary horizontal ink bands: ${JSON.stringify(bands)}`).toBe(1);
    const band = bands[0]!;
    expect(band.minX).toBeLessThanOrEqual(12); // disclosure triangle ink at start of band
    expect(band.maxX - band.minX).toBeGreaterThan(50); // text label extends in the same band
  } finally {
    await context.close();
  }
}, 120_000);

it('renders CLI generated file tabs as standard non-scrolling tabs and keeps them working (#2934)', async () => {
  const { context, page } = await openRoute({
    viewport: { width: 1280, height: 1100 },
    deviceScaleFactor: 1,
  });
  try {
    const tablist = page.locator('[data-code-example-tablist="file"][role="tablist"]');
    await tablist.waitFor({ state: 'visible', timeout: 60_000 });
    await page
      .locator('details[data-cli-provenance] > summary [data-typography-prototype]')
      .waitFor({
        state: 'attached',
        timeout: 45_000,
      });
    const tabs = tablist.locator('[role="tab"]');
    expect(await tabs.count()).toBeGreaterThanOrEqual(3);

    const readListState = () =>
      tablist.evaluate((el) => {
        const lr = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const selected = el.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')!;
        const sr = selected.getBoundingClientRect();
        return {
          overflowX: cs.overflowX,
          overflowY: cs.overflowY,
          flexWrap: cs.flexWrap,
          selectedBg: getComputedStyle(selected).backgroundColor,
          selectedInside: sr.top >= lr.top - 1 && sr.bottom <= lr.bottom + 1,
          scrollTop: el.scrollTop,
          scrollLeft: el.scrollLeft,
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });

    const desktop = await readListState();
    expect(['auto', 'scroll']).not.toContain(desktop.overflowX);
    expect(['auto', 'scroll']).not.toContain(desktop.overflowY);
    expect(desktop.flexWrap).toBe('wrap');
    expect(desktop.selectedInside, 'selected tab stays inside its tablist box').toBe(true);
    expect(desktop.selectedBg, 'selected shadcn default tab owns opaque pill background').not.toBe(
      'rgba(0, 0, 0, 0)'
    );

    await tablist.scrollIntoViewIfNeeded();
    const box = (await tablist.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(250);
    const afterVerticalWheel = await readListState();
    expect(afterVerticalWheel.scrollTop).toBe(0);
    expect(afterVerticalWheel.scrollLeft).toBe(0);

    await page.setViewportSize({ width: 390, height: 1000 });
    await page.waitForTimeout(300);
    await tablist.scrollIntoViewIfNeeded();
    const narrowBox = (await tablist.boundingBox())!;
    await page.mouse.move(narrowBox.x + narrowBox.width / 2, narrowBox.y + narrowBox.height / 2);
    await page.mouse.wheel(180, 0);
    await page.waitForTimeout(250);
    expect((await readListState()).scrollLeft).toBe(0);

    await tabs.last().focus();
    await page.waitForTimeout(300);
    expect((await readListState()).scrollLeft).toBe(0);

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await page.waitForTimeout(300);
    expect((await readListState()).docOverflow).toBeLessThanOrEqual(1);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });

    const secondPath = await tabs.nth(1).getAttribute('data-cli-file-path');
    await tabs.nth(1).click();
    await expect.poll(async () => tabs.nth(1).getAttribute('aria-selected')).toBe('true');
    await expect
      .poll(async () =>
        page
          .locator('[data-cli-file-panel]:visible')
          .evaluateAll((panels) => panels.map((panel) => panel.getAttribute('data-cli-file-path')))
      )
      .toEqual([secondPath]);
  } finally {
    await context.close();
  }
}, 120_000);

it('styles native no-JS file tabs as non-scrolling wrapping tabs with a selected state (#2934)', async () => {
  const { context, page } = await openRoute({
    javaScriptEnabled: false,
    viewport: { width: 826, height: 1000 },
  });
  try {
    await page.locator('[data-cli-file-tab]').first().waitFor({ state: 'visible' });
    const state = await page.evaluate(() => {
      const strip = document.querySelector<HTMLElement>('.cli-init-files__strip')!;
      const nav = document.querySelector<HTMLElement>('[data-cli-file-tabs]')!;
      const first = document.querySelector<HTMLElement>('[data-cli-file-tab]')!;
      return {
        stripOverflowX: getComputedStyle(strip).overflowX,
        navFlexWrap: getComputedStyle(nav).flexWrap,
        firstSelected: first.getAttribute('aria-selected'),
        firstBg: getComputedStyle(first).backgroundColor,
      };
    });
    expect(['auto', 'scroll']).not.toContain(state.stripOverflowX);
    expect(state.navFlexWrap).toBe('wrap');
    expect(state.firstSelected).toBe('true');
    expect(state.firstBg).not.toBe('rgba(0, 0, 0, 0)');
  } finally {
    await context.close();
  }
}, 120_000);

it('keeps Duostrap default prototype TabsList out of viewport scrolling (#2934)', async () => {
  const { context, page } = await openRoute(
    { viewport: { width: 390, height: 1000 } },
    '/zh-cn/ui-libraries/duostrap/tabs/'
  );
  try {
    await page.waitForFunction(
      () => {
        const lists = [...document.querySelectorAll('wc-duostrap-tabs-list[role="tablist"]')];
        const first = lists.find(
          (el) =>
            el.closest('.pui-runtime-preview-surface') &&
            getComputedStyle(el).flexDirection === 'row' &&
            el.textContent?.includes('Overview')
        );
        return Boolean(first?.getAttribute('data-pui-style')?.includes('border-[#ddd]'));
      },
      undefined,
      { timeout: 60_000 }
    );
    const handle = await page.evaluateHandle(() => {
      const lists = [...document.querySelectorAll('wc-duostrap-tabs-list[role="tablist"]')];
      return lists.find(
        (el) =>
          el.closest('.pui-runtime-preview-surface') &&
          getComputedStyle(el).flexDirection === 'row' &&
          el.textContent?.includes('Overview')
      ) as HTMLElement;
    });
    const el = handle.asElement();
    expect(el).not.toBeNull();
    await el!.scrollIntoViewIfNeeded();
    const before = await el!.evaluate((node) => {
      const cs = getComputedStyle(node);
      return {
        overflowX: cs.overflowX,
        overflowY: cs.overflowY,
        flexWrap: cs.flexWrap,
        sl: node.scrollLeft,
        st: node.scrollTop,
      };
    });
    expect(['auto', 'scroll']).not.toContain(before.overflowX);
    expect(before.flexWrap).toBe('wrap');
    const box = (await el!.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(200);
    await page.mouse.wheel(120, 0);
    await page.waitForTimeout(200);
    const after = await el!.evaluate((node) => ({ sl: node.scrollLeft, st: node.scrollTop }));
    expect(after).toEqual({ sl: 0, st: 0 });
  } finally {
    await context.close();
  }
}, 120_000);
