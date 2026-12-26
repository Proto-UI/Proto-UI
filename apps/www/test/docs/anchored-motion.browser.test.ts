// @vitest-environment node
import { build } from 'esbuild';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../helpers/browser-harness';

let browser: Browser;
let script: string;
beforeAll(async () => {
  const bundle = await build({
    stdin: {
      contents: `
      import { createFloatingUiAnchoredPositionHost } from "./packages/modules/positioning/src/web/floating-ui-host.ts";
      import { RootMotion } from "./packages/modules/feedback/src/web/root-motion.ts";
      window.host = createFloatingUiAnchoredPositionHost();
      window.motion = new RootMotion();`,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    tsconfig: 'tsconfig.json',
  });
  script = bundle.outputFiles[0]!.text;
  browser = await launchBrowser();
}, 120_000);
afterAll(() => browser?.close());

it.each(['edge', 'target'])(
  '%s follows the painted anchor before each Chromium paint and sleeps at rest',
  async (policy) => {
    const page = await browser.newPage({
      viewport: { width: 900, height: 700 },
      reducedMotion: 'no-preference',
    });
    try {
      await page.setContent(`<!doctype html><style>
      @keyframes travel {
        0%, 60% { transform: translateX(0) }
        100% { transform: translateX(100px) }
      }
      @keyframes pulse { to { opacity: 0.5 } }
      body { margin:0 }
      section { position:absolute; left:180px; top:210px; width:140px }
      button { display:block; width:140px; height:40px }
      article { width:180px }
      main { height:40px; flex:none }
      div { height:40px }
    </style><section><button>Open</button></section><article><main><aside><div>Selected</div></aside></main></article>`);
      await page.addScriptTag({ content: script });
      const result = await page.evaluate(async (target) => {
        const parent = document.querySelector('section')!;
        const anchor = document.querySelector('button')!;
        const floating = document.querySelector('article')!;
        const row = document.querySelector('div')!;
        const nativeFrame = requestAnimationFrame.bind(window);
        const frame = () => new Promise<number>((resolve) => nativeFrame(resolve));
        let requests = 0;
        window.requestAnimationFrame = (cb) => {
          requests++;
          return nativeFrame(cb);
        };
        const lease = (window as any).host.attach({
          anchor,
          floating,
          config: {
            side: 'bottom',
            align: 'start',
            sideOffset: 4,
            alignOffset: 0,
            strategy: 'fixed',
            avoidCollisions: true,
            collisionBoundary: 'viewport',
            collisionPadding: 10,
          },
          targetAlignment: target
            ? {
                blockReference: anchor,
                inlineReference: anchor,
                surface: document.querySelector('main'),
                scrollport: document.querySelector('aside'),
                blockTarget: row,
                inlineTarget: row,
                atStart: true,
                atEnd: true,
                constraints: {
                  boundary: 'layout-viewport',
                  margin: 10,
                  minimumTargetSpanCount: 5,
                  inlineOverflow: 'preserve-start',
                  expandOnScroll: true,
                },
              }
            : undefined,
        });
        const idle = async () => {
          for (let i = 0; i < 14; i++) await frame();
          const before = requests;
          for (let i = 0; i < 5; i++) await frame();
          return requests - before;
        };
        const errors: number[] = [];
        const measure = () => {
          const a = anchor.getBoundingClientRect();
          const f = (target ? row : floating).getBoundingClientRect();
          const dy = target ? f.top + f.height / 2 - a.top - a.height / 2 : f.top - a.bottom - 4;
          errors.push(Math.max(Math.abs(a.left - f.left), Math.abs(dy)));
          return a.width;
        };
        const initialIdle = await idle();
        // 每帧先让宿主采样，再由另一个回调修改锚点，最后在同一帧绘制前测量。
        for (let i = 1; i <= 18; i++) {
          nativeFrame(() => {
            parent.style.transform = `translate(${i * 2.25}px, ${i * 1.25}px)`;
            anchor.style.scale = String(1 + i / 100);
          });
          await frame();
          measure();
        }
        const settled = await idle();
        const motion = (window as any).motion;
        const owner = new AbortController();
        motion.attach(anchor, owner.signal);
        motion.sync(1, 0.5, 1, 0, 1);
        const press = (type: string, x: number) =>
          anchor.dispatchEvent(
            new PointerEvent(type, {
              isPrimary: true,
              bubbles: true,
              pointerId: 1,
              pointerType: 'mouse',
              buttons: type === 'pointerup' ? 0 : 1,
              clientX: x,
              clientY: 250,
            })
          );
        press('pointerdown', 290);
        motion.sync(1.35, 0.5, 1, 0, 1);
        press('pointermove', 450);
        const start = anchor.getBoundingClientRect();
        const widths = new Set<number>();
        for (let i = 0; i < 14; i++) {
          await frame();
          widths.add(measure());
        }
        const end = anchor.getBoundingClientRect();
        const pull = end.left + end.width / 2 - (start.left + start.width / 2);
        press('pointerup', 450);
        owner.abort();
        const afterSpring = await idle();
        parent.style.transition = 'translate 450ms linear 220ms';
        parent.style.translate = '90px 40px';
        await new Promise((resolve) =>
          parent.addEventListener('transitionstart', resolve, { once: true })
        );
        for (let i = 0; i < 12; i++) {
          await frame();
          measure();
        }
        // 同一轮无限动画先静止超过八帧，再恢复位移。只监听下一轮开始会漏掉这段。
        parent.style.transition = 'none';
        parent.style.animation = 'travel 1000ms linear infinite';
        const travel = parent
          .getAnimations()
          .find((a) => (a as CSSAnimation).animationName === 'travel')!;
        await travel.ready;
        const origin = anchor.getBoundingClientRect().left;
        let still = 0;
        let moving = 0;
        while (moving < 6 && still < 240) {
          await frame();
          measure();
          if (anchor.getBoundingClientRect().left === origin) still++;
          else moving++;
        }
        parent.style.animation = 'pulse 500ms linear infinite alternate';
        const decorative = await idle();
        lease.dispose();
        const disposed = await idle();
        return {
          errors,
          still,
          decorative,
          pull,
          distinctWidths: widths.size,
          initialIdle,
          settled,
          afterSpring,
          disposed,
        };
      }, policy === 'target');
      expect(result.still).toBeGreaterThan(8);
      expect(result.decorative).toBe(0);
      expect(result.errors).toHaveLength(44 + result.still + 6);
      expect(Math.max(...result.errors), JSON.stringify(result.errors)).toBeLessThan(0.05);
      expect(result.pull).toBeGreaterThan(0.5);
      expect(result.distinctWidths).toBeGreaterThan(4);
      expect([result.initialIdle, result.settled, result.afterSpring, result.disposed]).toEqual([
        0, 0, 0, 0,
      ]);
    } finally {
      await page.close();
    }
  },
  20_000
);
