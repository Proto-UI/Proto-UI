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
    background: #fff; transition: scale 0.4s, opacity 0.4s, color 0.15s }
  .dark button { color: #fff; background: #1c1c1e }
</style><body><div class="scope"><canvas></canvas><div class="wrapper"><button>Button</button></div></div>`;

it('shows glass in every frame while a part opens, moves, changes its theme and closes', async () => {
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
      const paint = (context: CanvasRenderingContext2D, width: number, height: number) => {
        for (let x = 0; x < width; x += 20) {
          context.fillStyle = `hsl(${x} 80% 60%)`;
          context.fillRect(x, 0, 20, height);
        }
      };
      source.draw(paint);
      const schemes = {
        light: { background: '#ffffff', foreground: '#000000' },
        dark: { background: '#1c1c1e', foreground: '#ffffff' },
      };
      let palette = { revision: 1, scheme: 'light' as 'light' | 'dark', colors: schemes.light };
      const themed = new Set<() => void>();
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
            current: () => palette,
            subscribe: (listener: () => void) => (
              themed.add(listener),
              () => void themed.delete(listener)
            ),
          },
          preferences: {
            current: () => ({
              reducedMotion: 'no-preference',
              reducedTransparency: 'no-preference',
              contrast: 'no-preference',
              forcedColors: 'none',
            }),
            subscribe: () => () => {},
          },
        }
      );
      let revision = 0;
      const commit = (candidates: object[]) =>
        sink.commit({
          view: 1,
          revision: ++revision,
          style: { kind: 'tw', tokens },
          material: {
            slot: {
              version: 2,
              shape: { kind: 'rounded-rect', geometry: 'style' },
              source: { kind: 'in-app-backdrop' },
              fallback: { fill: 'style', foreground: 'style' },
            },
            candidates,
          },
        });
      // What is on the screen, asked after each frame is painted.
      const painted: Array<{ picture: string; color: string; state: string; theme: string }> = [];
      let step = '';
      const layer = () => host.querySelector<HTMLCanvasElement>('[data-pui-glass-layer]');
      const look = () => {
        const css = getComputedStyle(host);
        if (css.display === 'none') return;
        // A part above the scene shows nothing.
        if (host.getBoundingClientRect().bottom <= scope.getBoundingClientRect().top) return;
        painted.push({
          // The glass is a canvas under the label, drawn in the frame that shows it.
          picture: layer()?.toDataURL() ?? '',
          color: css.backgroundColor,
          theme: document.documentElement.className,
          state: `${step}: ${host.dataset.materialQuality} ${host.dataset.materialReason}`,
        });
      };
      let watching = true;
      const watch = () => {
        if (!watching) return;
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = look;
        port2.postMessage(0);
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
      step = 'open';
      host.style.display = 'none';
      commit([]);
      await new Promise((done) => setTimeout(done, 50));
      host.style.display = '';
      // A part that comes in blurred is blurred with its glass.
      host.animate({ opacity: [0, 1], scale: [0.9, 1], filter: ['blur(8px)', 'blur(0px)'] }, 150);
      commit([{ intent: 'liquid-glass' }]);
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
        const drawn = paints();
        await new Promise((done) => setTimeout(done, 300));
        const later = paints() - drawn;
        return {
          states: [...states],
          drawn: drawn - before,
          later,
          size: [layer()?.width ?? 0, layer()?.height ?? 0],
        };
      };
      const steps = {} as Record<string, () => void>;
      // As a held control does: one size for each frame, up, held, over the end and back.
      steps.press = () => {
        const start = performance.now();
        const press = () => {
          const t = (performance.now() - start) / 60;
          const size = t < 2 ? 1 + 0.1 * t : t < 4 ? 1.2 : 1.2 - 0.15 * (t - 4);
          host.style.transition = 'none';
          if (t < 5.6) host.style.scale = String(size);
          else host.style.removeProperty('scale');
          if (t < 5.6) requestAnimationFrame(press);
          else host.style.removeProperty('transition');
        };
        press();
      };
      steps.grow = () => (host.style.scale = '1.25');
      steps.move = () => (wrapper.style.transform = 'translate(80px, 30px)');
      steps.fade = () => (host.style.opacity = '0.5');
      steps.theme = () => {
        document.documentElement.className = 'dark';
        palette = { revision: 2, scheme: 'dark', colors: schemes.dark };
        source.revoke();
        themed.forEach((listener) => listener());
        source.draw(paint);
      };
      steps.redraw = () => {
        source.revoke();
        setTimeout(() => source.draw(paint), 40);
      };
      const moves = [];
      for (step in steps) moves.push(await follow(steps[step]!));
      // As a toast does: a script moves it in from above while something else is animated too.
      step = 'enter';
      host.style.transition = 'none';
      host.style.translate = '0 -200px';
      await rest();
      const other = wrapper.animate({ paddingTop: ['0px', '1px'] }, 5000);
      host.style.translate = '0 -199px';
      await new Promise((done) => setTimeout(done));
      for (let y = -190; y <= 0; y += 10) {
        await frame();
        host.style.translate = `0 ${y}px`;
      }
      other.cancel();
      await rest();
      step = 'close';
      commit([]);
      for (let i = 0; i < 3; i++) await frame();
      host.style.display = 'none';
      await frame();
      host.style.display = '';
      watching = false;
      // The hold is for a moment only: a part that stays without a candidate becomes opaque.
      await new Promise((done) => setTimeout(done, 700));
      return { moves, painted, end: host.dataset.materialQuality };
    });
    const frames = seen.painted;
    const without = frames.filter(({ picture }) => !picture);
    console.info('[motion]', JSON.stringify(seen.moves), frames.length, without.length);
    expect(frames.length).toBeGreaterThan(20);
    expect(frames.filter(({ state }) => state.startsWith('enter')).length).toBeGreaterThan(5);
    expect([...new Set(without.map(({ state }) => state))]).toEqual([]);
    // Until the picture is there the box has the colour of the glass, never the authored fill.
    expect(frames.map(({ color }) => color)).not.toContain('rgb(255, 255, 255)');
    // Light glass never lies under the label of the dark theme.
    const dark = frames.findIndex(({ theme }) => theme === 'dark');
    expect(dark).toBeGreaterThan(0);
    const light = new Set(frames.slice(0, dark).map(({ picture }) => picture));
    expect(frames.slice(dark).filter(({ picture }) => light.has(picture)).length).toBe(0);
    expect(seen.end).toBe('opaque-fallback');
    const [press, grow, move, fade] = seen.moves;
    for (const { states, later } of seen.moves) {
      expect(states).toEqual(['self-optical rendered']);
      expect(later).toBe(0);
    }
    // Drawn at the size that is shown.
    expect(press!.size).toEqual([120, 48]);
    for (const { size } of seen.moves.slice(1)) expect(size).toEqual([150, 60]);
    expect(press!.drawn).toBeGreaterThan(3);
    expect(grow!.drawn).toBeGreaterThan(3);
    expect(move!.drawn).toBeGreaterThan(3);
    // Fading changes nothing about the glass itself.
    expect(fade!.drawn).toBe(0);
  } finally {
    await browser.close();
  }
}, 120_000);
