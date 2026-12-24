// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

const PAGE = `<!doctype html><style>
  .scope { position: relative; width: 400px; height: 240px; overflow: hidden }
  canvas { position: absolute; width: 400px; height: 240px }
  .wrapper { position: absolute; left: 40px; top: 60px; transition: transform 0.4s }
  button { width: 120px; height: 48px; padding: 0; border: 0; border-radius: 24px; color: #000;
    background: #fff; transition: scale 0.4s, opacity 0.4s }
</style><body><div class="scope"><canvas></canvas><div class="wrapper"><button>Button</button></div></div>`;

it('keeps the glass of a part that moves, grows and fades, and rests with it', async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `export * from './material'; export { inspectGlassProgram } from './material/glass-program';`,
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    globalName: 'material',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const seen = await page.evaluate(async () => {
      const material = (window as any).material;
      const find = <T extends HTMLElement>(name: string) => document.querySelector<T>(name)!;
      const [scope, canvas] = [find('.scope'), find<HTMLCanvasElement>('canvas')];
      const [wrapper, host] = [find('.wrapper'), find('button')];
      const source = material.createCanvasBackdropLease(scope, canvas);
      source.draw((context: CanvasRenderingContext2D, width: number, height: number) => {
        for (let x = 0; x < width; x += 20) {
          context.fillStyle = `hsl(${x} 80% 60%)`;
          context.fillRect(x, 0, 20, height);
        }
      });
      const colors = { background: '#ffffff', foreground: '#000000' };
      const tokens = ['bg-background', 'text-foreground'];
      const sink = material.createWebMaterialSink(
        host,
        {
          queueStyle() {},
          requestFlush: () => host.setAttribute('data-pui-style', tokens.join(' ')),
        },
        {
          source,
          palette: {
            current: () => ({ revision: 1, scheme: 'light', colors }),
            subscribe: () => () => {},
          },
        }
      );
      sink.commit({
        view: 1,
        revision: 1,
        style: { kind: 'tw', tokens },
        material: {
          slot: {
            version: 2,
            shape: { kind: 'rounded-rect', geometry: 'style' },
            source: { kind: 'in-app-backdrop' },
            fallback: { fill: 'style', foreground: 'style' },
          },
          candidates: [{ intent: 'liquid-glass' }],
        },
      });
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      const paints = () => material.inspectGlassProgram(document).paints as number;
      const rest = async () => {
        for (let still = 0, last = -1; still < 10; last = paints()) {
          await frame();
          still = last === paints() ? still + 1 : 0;
        }
      };
      await rest();
      const follow = async (start: () => void) => {
        const before = paints();
        const states = new Set<string>();
        start();
        for (const end = performance.now() + 450; performance.now() < end; ) {
          await frame();
          states.add(`${host.dataset.materialQuality} ${host.dataset.materialReason}`);
        }
        await rest();
        const image = new Image();
        image.src = /url\("(.*)"\)/.exec(host.style.backgroundImage)![1]!;
        await image.decode();
        const drawn = paints();
        await new Promise((done) => setTimeout(done, 300));
        const later = paints() - drawn;
        return {
          states: [...states],
          drawn: drawn - before,
          later,
          size: [image.width, image.height],
        };
      };
      return [
        await follow(() => (host.style.scale = '1.25')),
        await follow(() => (wrapper.style.transform = 'translate(80px, 30px)')),
        await follow(() => (host.style.opacity = '0.5')),
      ];
    });
    console.info('[motion]', JSON.stringify(seen));
    for (const { states, later, size } of seen) {
      expect(states).toEqual(['self-optical rendered']);
      expect(later).toBe(0);
      expect(size).toEqual([150, 60]);
    }
    expect(seen[0]!.drawn).toBeGreaterThan(3);
    expect(seen[1]!.drawn).toBeGreaterThan(3);
    // Fading changes nothing about the glass itself.
    expect(seen[2]!.drawn).toBe(0);
  } finally {
    await browser.close();
  }
}, 120_000);
