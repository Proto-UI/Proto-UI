// @vitest-environment node
import { build } from 'esbuild';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from '../helpers/browser-harness';

// The shared positioning host in Chromium: an open surface that changes side glides there.
// `lead` is the place of the surface relative to its anchor, read once per frame.
type Frame = { lead: number; side: string | undefined; time: number };

const ANCHOR = 40;
const SURFACE = 200;
const GAP = 4;
const VIEW = 600;
const BELOW = ANCHOR + GAP;
const ABOVE = -SURFACE - GAP;

const page_ = `
import { createFloatingUiAnchoredPositionHost } from './packages/modules/positioning/src/web/floating-ui-host.ts';
const place = (top) => {
  document.body.innerHTML =
    '<div style="height:3000px"></div>' +
    '<div id="anchor" style="position:absolute;left:100px;width:80px;height:${ANCHOR}px"></div>' +
    '<div id="surface" style="width:160px;height:${SURFACE}px"></div>';
  scrollTo(0, 1000);
  anchor.style.top = 1000 + top + 'px';
  window.lease?.dispose();
  window.lease = createFloatingUiAnchoredPositionHost().attach({
    anchor, floating: surface,
    config: { side: 'bottom', align: 'start', sideOffset: ${GAP}, alignOffset: 0, strategy: 'fixed',
      avoidCollisions: true, collisionBoundary: 'viewport', collisionPadding: 0 },
  });
};
// Scrolls by one step per frame. The scroll event comes before the next frame reads.
const record = async (steps) => {
  const frames = [];
  for (const step of steps) {
    const time = await new Promise(requestAnimationFrame);
    frames.push({
      lead: surface.getBoundingClientRect().top - anchor.getBoundingClientRect().top,
      side: surface.dataset.side, time,
    });
    scrollBy(0, step);
  }
  return frames;
};
// The host solves the hidden surface below. It is higher once it shows, so it belongs above.
const reveal = async () => {
  surface.style.display = 'none';
  lease.requestUpdate();
  await record([0, 0, 0]);
  surface.style.display = '';
  return record(Array(6).fill(0));
};
window.probe = { place, record, reveal };
`;

let browser: Browser;
let script: string;
const rest = (count: number) => Array<number>(count).fill(0);

beforeAll(async () => {
  const bundle = await build({
    stdin: { contents: page_, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true,
    write: false,
    format: 'iife',
    tsconfig: 'tsconfig.json',
  });
  script = bundle.outputFiles[0]!.text;
  browser = await launchBrowser();
}, 120_000);
afterAll(() => browser?.close());

async function open(top: number, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') {
  const page = await browser.newPage({ viewport: { width: 800, height: VIEW }, reducedMotion });
  await page.setContent('<!doctype html><style>body{margin:0}</style>');
  await page.addScriptTag({ content: script });
  await page.evaluate((at) => (window as any).probe.place(at), top);
  return page;
}
const record = (page: Page, steps: number[]): Promise<Frame[]> =>
  page.evaluate((list) => (window as any).probe.record(list), steps);
/** The largest step that the spring of the glide can make in this time: distance · ω / e. */
const allowed = (from: Frame, to: Frame) =>
  (((BELOW - ABOVE) * 2 * Math.PI) / 0.35 / Math.E) * ((to.time - from.time) / 1000) + 1;

describe('an open anchored surface that changes side', () => {
  it('opens on its final side without a slide and follows its anchor', async () => {
    const page = await open(500);
    const frames = await record(page, [...rest(5), ...Array(20).fill(5)]);
    expect(new Set(frames.map(({ side }) => side))).toEqual(new Set(['top']));
    for (const { lead } of frames) expect(lead).toBeCloseTo(ABOVE, 0);
    await page.close();
  });

  it('opens in place when it was solved before it was shown', async () => {
    const page = await open(500);
    const frames: Frame[] = await page.evaluate(() => (window as any).probe.reveal());
    for (const { lead } of frames.slice(1)) expect(lead).toBeCloseTo(ABOVE, 0);
    expect(frames.at(-1)!.side).toBe('top');
    await page.close();
  });

  it('glides to the other side while it follows the scroll, and turns round without a jump', async () => {
    // Below needs 244 px, so it ends at an anchor top of 356 px. It starts at 340.
    const page = await open(340);
    const frames = await record(page, [
      ...rest(3),
      ...Array(6).fill(-4),
      ...Array(5).fill(8),
      ...rest(60),
    ]);
    const sides = frames.map(({ side }) => side);
    expect(sides[0]).toBe('bottom');
    expect(sides).toContain('top');
    expect(sides.at(-1)).toBe('bottom');
    expect(frames[2]!.lead).toBeCloseTo(BELOW, 0);
    expect(frames.at(-1)!.lead).toBeCloseTo(BELOW, 0);
    // It was on its way when it turned, so it was drawn between the two places.
    const furthest = Math.min(...frames.map(({ lead }) => lead));
    expect(furthest).toBeLessThan(BELOW - 30);
    expect(furthest).toBeGreaterThan(ABOVE + 30);
    for (let i = 1; i < frames.length; i++)
      expect(Math.abs(frames[i]!.lead - frames[i - 1]!.lead), `frame ${i}`).toBeLessThanOrEqual(
        allowed(frames[i - 1]!, frames[i]!)
      );
    await page.close();
  });

  it('returns only when its first side fits with some room', async () => {
    const page = await open(350);
    await record(page, [-10, ...rest(60)]);
    const near = await record(page, [10, ...rest(5)]);
    expect(near.at(-1)!.side).toBe('top');
    const far = await record(page, [12, ...rest(60)]);
    expect(far.at(-1)!.side).toBe('bottom');
    expect(far.at(-1)!.lead).toBeCloseTo(BELOW, 0);
    await page.close();
  });

  it('changes place at once under reduced motion', async () => {
    const page = await open(350, 'reduce');
    const frames = await record(page, [...rest(3), -10, ...rest(5)]);
    expect(new Set(frames.map(({ lead }) => Math.round(lead)))).toEqual(new Set([BELOW, ABOVE]));
    await page.close();
  });
});
