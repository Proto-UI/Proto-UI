// @vitest-environment node
import { expect, it } from 'vitest';
import { launchBrowser, openRoute, startServer, stopServer } from '../helpers/browser-harness';

const route = '/en/ui-libraries/liquid-glass/resizable/';
const group = 'wc-liquid-glass-resizable-root, wc-adapter-liquid-glass-resizable-root';
const panel = 'wc-liquid-glass-resizable-panel, wc-adapter-liquid-glass-resizable-panel';

it('keeps both nested separators under the pointer through a pause, reversal and release', async () => {
  const url = await startServer(route);
  const browser = await launchBrowser();
  try {
    const { page, context } = await openRoute(browser, url, route, { width: 1440, height: 960 });
    const cdp = await context.newCDPSession(page);
    const demo = page.locator('[data-demo-id="demo-liquid-glass-resizable"]');
    const handles = demo.locator('[role=separator][aria-valuenow]');
    await handles.first().waitFor();
    // 非整数缩放使 Chrome 分别舍入相邻边缘。总布局不变时不应中断接触。
    await handles.first().evaluate((handle, selector) => {
      const owner = handle.closest<HTMLElement>(selector) ?? handle.parentElement!;
      owner.style.transform = 'scale(0.9)';
    }, group);
    for (const index of [0, 1]) {
      const handle = handles.nth(index);
      await handle.scrollIntoViewIfNeeded();
      const horizontal = index === 0;
      const axis = horizontal ? 'x' : 'y';
      const observations = await handle.evaluateHandle((element, selector) => {
        // The compiled WC owns sizesCommit on the public group, not on the inner separator wrapper.
        const root = element.closest<HTMLElement>(selector) ?? element.parentElement!;
        const commits: number[][] = [];
        const captures: string[] = [];
        root.addEventListener('sizesCommit', (event) => {
          if (event.target === root) commits.push((event as CustomEvent).detail.sizes);
        });
        for (const type of ['gotpointercapture', 'lostpointercapture', 'pointercancel']) {
          element.addEventListener(type, () => captures.push(type));
        }
        const transitions: string[] = [];
        element.addEventListener('transitionrun', (event) => {
          if (event instanceof TransitionEvent && event.target !== element)
            transitions.push(event.propertyName);
        });
        return { commits, captures, transitions };
      }, group);
      const start = await handle.evaluate(
        (element, { horizontal, group, panel }) => {
          const box = element.getBoundingClientRect();
          const owner = element.closest(group);
          const root = owner ?? element.parentElement!;
          const siblings = owner
            ? [...owner.querySelectorAll(panel)].filter((child) => child.closest(group) === owner)
            : [...root.children];
          const extent = siblings.reduce((sum, child) => {
            if (child === element) return sum;
            const panel = child.getBoundingClientRect();
            return sum + (horizontal ? panel.width : panel.height);
          }, 0);
          // 先完成初始布局，随后监听真实的 CSS 插值，避免重建装饰节点造成瞬跳。
          return {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
            extent,
            value: Number(element.getAttribute('aria-valuenow')),
          };
        },
        { horizontal, group, panel }
      );
      const send = (
        type: 'mouseMoved' | 'mousePressed' | 'mouseReleased',
        distance: number,
        cross: number
      ) =>
        cdp.send('Input.dispatchMouseEvent', {
          type,
          button: 'left',
          buttons: type === 'mouseReleased' ? 0 : 1,
          clickCount: type === 'mouseMoved' ? 0 : 1,
          pointerType: 'mouse',
          timestamp: Date.now() / 1000,
          x: Math.round(start.x) + (horizontal ? distance + 2 : cross),
          y: Math.round(start.y) + (horizontal ? cross : distance + 2),
        });
      const center = () =>
        handle.evaluate((element, horizontal) => {
          const box = element.getBoundingClientRect();
          return horizontal ? box.x + box.width / 2 : box.y + box.height / 2;
        }, horizontal);
      await send('mousePressed', 0, 0);
      const end = horizontal ? 145 : 130;
      for (const [step, distance] of [
        1,
        3,
        9,
        24,
        51,
        54,
        55,
        49,
        21,
        -6,
        -22,
        7,
        65,
        end,
      ].entries()) {
        await page.waitForTimeout(step === 5 ? 300 : [27, 18, 9][step % 3]!);
        await send('mouseMoved', distance, step < 4 ? 0 : -120);
        expect(Math.abs((await center()) - start[axis] - distance)).toBeLessThanOrEqual(4);
      }
      expect(await observations.evaluate(({ captures }) => captures)).toEqual([
        'gotpointercapture',
      ]);
      expect(await observations.evaluate(({ transitions }) => transitions.splice(0))).toContain(
        'transform'
      );
      await send('mouseReleased', end, -120);
      await page.waitForTimeout(400);
      expect(Math.abs((await center()) - start[axis] - end)).toBeLessThanOrEqual(4);
      const { commits, captures, transitions } = await observations.jsonValue();
      expect(captures).toEqual(['gotpointercapture', 'lostpointercapture']);
      expect(transitions).toContain('transform');
      await observations.dispose();
      expect(commits).toHaveLength(1);
      expect(commits[0][0]).toBeCloseTo(start.value + (end / start.extent) * 100, 5);
      expect(commits[0][1]).toBeCloseTo(100 - commits[0][0], 5);
    }
  } finally {
    await browser.close();
    await stopServer();
  }
}, 300_000);
