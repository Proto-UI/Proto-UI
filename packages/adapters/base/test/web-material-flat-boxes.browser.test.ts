// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

const PAGE = `<!doctype html><style>
  body { margin: 0 }
  .scope { position: relative; isolation: isolate; width: 400px; height: 260px }
  canvas { position: absolute; width: 400px; height: 260px }
  .card { position: absolute; inset: 20px 30px; border: 3px solid rgb(0 60 160 / 0.5); border-radius: 24px;
    background: rgb(255 255 255 / 0.8); box-shadow: 0 6px 20px rgb(0 0 0 / 0.3); overflow: hidden }
  .rail { position: absolute; left: 30px; top: 70px; width: 200px; height: 14px; border-radius: 99px;
    background: oklab(0.7 0.02 0.01) }
  .fill { position: absolute; inset: 0 50% 0 0; border-radius: 99px; background: #08f; opacity: 0.7 }
  .late { position: absolute; z-index: -1; left: 90px; top: 50px; width: 90px; height: 30px; background: #fc0 }
  .near { position: absolute; left: 150px; top: 40px; width: 40px; height: 12px; border-radius: 4px; background: #eee;
    box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.5), 3px 9px 0 2px rgb(0 90 0 / 0.4) }
  .shade { position: absolute; left: 60px; top: 100px; width: 110px; height: 40px; border-radius: 9px;
    background: linear-gradient(to bottom right, rgb(14 165 233 / 0.6), rgb(99 102 241 / 0.1) 30%, rgb(217 70 239 / 0.7)) }
  .cut { position: absolute; left: 100px; top: 84px; width: 50px; height: 30px; overflow: hidden; border-radius: 12px }
  .cut div { width: 90px; height: 60px; background: rgb(200 0 80 / 0.6) }
  .panel { background: #fff; border: 0; color: #000; inset: 30px 40px }
  .panel .fill { opacity: 1 }
  .knob { position: absolute; left: 81px; top: -13px; width: 58px; height: 38px; border-radius: 19px }
</style><body><div class="scope"><canvas></canvas><div class="card"><div class="shade"></div><div class="near"></div><div class="cut"><div></div></div>
  <div class="rail"><div class="fill"></div><div class="knob"></div></div><div class="late"></div>
  <p style="margin: 150px 20px 0">Text beside the glass</p></div></div>`;

it('draws the flat boxes under the glass as the browser paints them, and refuses other paint', async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `export * from './material'; export { composeFlatBackdrop } from './material/flat-boxes';`,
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
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.setContent(PAGE);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    // The oracle is the page itself, photographed without the knob, which paints nothing here.
    const compare = async () => {
      const drawn = await page.evaluate(() => {
        const material = (window as any).material;
        const [scope, canvas, knob] = ['.scope', 'canvas', '.knob'].map(
          (name) => document.querySelector(name)!
        ) as [HTMLElement, HTMLCanvasElement, HTMLElement];
        const lease = ((window as any).lease ??= material.createCanvasBackdropLease(scope, canvas));
        if (!lease.current())
          lease.draw((context: CanvasRenderingContext2D, width: number, height: number) => {
            for (let x = 0; x < width; x += 40) {
              context.fillStyle = `hsl(${x} 80% 60%)`;
              context.fillRect(x, 0, 40, height);
            }
          });
        const place = material.inspectCanvasBackdrop(knob, lease.current(), 30, true);
        if (!place.valid) return { reason: place.reason as string };
        const { limit, area, boxes, covered } = place;
        const { pixels, ...picture } = material.composeFlatBackdrop(
          document,
          covered ? null : canvas,
          limit,
          area,
          boxes,
          2
        );
        return {
          ...picture,
          covered,
          reason: place.reason,
          pixels: Array.from(pixels as Uint8Array),
        };
      });
      if (!drawn.pixels) return drawn;
      const { left, top, width, height } = drawn as any;
      const shot = await page.screenshot({
        clip: { x: left, y: top, width: width / 2, height: height / 2 },
      });
      const seen = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [image.width, image.height];
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return Array.from(context.getImageData(0, 0, image.width, image.height).data);
      }, shot.toString('base64'));
      expect(seen.length).toBe(drawn.pixels.length);
      const off = seen.map((value, i) => Math.abs(value - drawn.pixels![i]!));
      return {
        reason: drawn.reason,
        mean: off.reduce((sum, value) => sum + value, 0) / off.length,
        // Edges are antialiased a little differently; whole areas are not.
        wrong: off.filter((value) => value > 40).length / off.length,
      };
    };
    const change = (name: string, css: string) =>
      page.evaluate(
        ([name, css]) => {
          document.querySelector<HTMLElement>(name!)!.style.cssText = css!;
        },
        [name, css]
      );

    const over = await compare();
    expect(over.reason).toBe('visible-app-canvas');
    expect(over).toMatchObject({ mean: expect.any(Number) });
    expect(over.mean).toBeLessThan(0.6);
    expect(over.wrong).toBeLessThan(0.002);

    // Without its scene the glass still has an opaque card behind it.
    await change('.card', 'background: #fff');
    await page.evaluate(() => (window as any).lease.current().canvas.remove());
    const covered = await compare();
    expect(covered.reason).toBe('flat-boxes');
    expect(covered.mean).toBeLessThan(0.6);
    await change('.card', '');
    expect((await compare()).reason).toBe('source-scope-unavailable');
    await change('.card', 'background: #fff');

    for (const [css, reason] of [
      ['background: radial-gradient(red, blue)', 'source-overlapping-content'],
      ['box-shadow: inset 0 0 9px #000', 'source-overlapping-content'],
    ] as const) {
      await change('.fill', css);
      expect([css, (await compare()).reason]).toEqual([css, reason]);
      await change('.fill', '');
    }
    // What is certainly painted over the glass is no part of the backdrop. The levels decide, not
    // the order in the document, and without a certain order the refusal stays.
    const paint = 'background: radial-gradient(red, blue)';
    for (const [fill, knob, reason] of [
      [`z-index: 9; ${paint}`, '', 'flat-boxes'],
      [`z-index: 9; ${paint}`, 'z-index: 10', 'source-overlapping-content'],
      [`z-index: 9; filter: blur(1px); ${paint}`, '', 'flat-boxes'],
      [`filter: blur(1px); ${paint}`, '', 'source-overlapping-content'],
      [`z-index: 9; filter: contrast(2); ${paint}`, '', 'source-overlapping-content'],
    ] as const) {
      await change('.fill', fill);
      await change('.knob', knob);
      expect([fill, knob, (await compare()).reason]).toEqual([fill, knob, reason]);
    }
    await page.evaluate(() => {
      const [fill, knob] = ['.fill', '.knob'].map((name) => document.querySelector(name)!);
      knob.after(fill!);
    });
    for (const [knob, reason] of [
      ['z-index: 1', 'source-overlapping-content'],
      ['', 'flat-boxes'],
      ['position: static; margin: -13px 81px', 'flat-boxes'],
    ] as const) {
      await change('.fill', paint);
      await change('.knob', knob);
      expect([knob, (await compare()).reason]).toEqual([knob, reason]);
    }
    // Both in one layer: a later block may still be painted under an earlier line.
    await change(
      '.fill',
      `position: static; opacity: 1; height: 14px; margin-top: -14px; ${paint}`
    );
    await change('.knob', 'position: static; margin: 0');
    expect((await compare()).reason).toBe('source-overlapping-content');
    await change('.knob', '');
    await change('.fill', '');
    await page.evaluate(() => {
      const [fill, knob] = ['.fill', '.knob'].map((name) => document.querySelector(name)!);
      knob!.before(fill!);
    });
    await change('.rail', 'background: conic-gradient(red, blue)');
    expect((await compare()).reason).toBe('source-painted-ancestor');
    await change('.rail', '');
    // Generated boxes have no place that can be asked for, so they are not drawn.
    for (const [box, reason] of [
      ['.fill', 'source-authored-pseudo-unavailable'],
      ['.rail', 'source-painted-ancestor-pseudo'],
    ] as const) {
      const sheet = await page.addStyleTag({
        content: `${box}::after { content: ''; position: absolute; inset: 0; background: red }`,
      });
      expect([box, (await compare()).reason]).toEqual([box, reason]);
      await sheet.evaluate((element) => (element as HTMLElement).remove());
    }
    // One other glass under the knob: its finished picture belongs to the backdrop.
    await page.setContent(PAGE.replaceAll('class="shade"', 'class="shade" hidden'));
    const glass = await page.evaluate(async () => {
      const material = (window as any).material;
      delete (window as any).lease;
      const find = (name: string) => document.querySelector<HTMLElement>(name)!;
      const [scope, card, knob] = [find('.scope'), find('.card'), find('.knob')];
      card.querySelector('p')!.remove();
      card.classList.add('panel');
      const source = ((window as any).lease = material.createCanvasBackdropLease(
        scope,
        find('canvas')
      ));
      const draw = (turn: number) =>
        source.draw((context: CanvasRenderingContext2D, width: number, height: number) => {
          for (let x = 0; x < width; x += 40) {
            context.fillStyle = `hsl(${x + turn} 80% 60%)`;
            context.fillRect(x, 0, 40, height);
          }
        });
      draw(0);
      const tokens = ['bg-background', 'text-foreground'];
      const sinkOf = (host: HTMLElement) => {
        const sink = material.createWebMaterialSink(
          host,
          {
            queueStyle() {},
            requestFlush: () => host.setAttribute('data-pui-style', tokens.join(' ')),
          },
          {
            source,
            palette: {
              current: () => ({
                revision: 1,
                scheme: 'light',
                colors: { background: '#ffffff', foreground: '#000000' },
              }),
              subscribe: () => () => {},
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
        return (variant: string) =>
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
              candidates: [{ intent: 'liquid-glass', variant }],
            },
          });
      };
      const wait = () => new Promise((done) => setTimeout(done, 400));
      sinkOf(card)('regular');
      await wait();
      (window as any).ask = sinkOf(knob);
      (window as any).draw = draw;
      return card.dataset.materialReason;
    });
    expect(glass).toBe('rendered');
    const refracted = await compare();
    expect(refracted.mean).toBeLessThan(0.6);
    expect(refracted.wrong).toBeLessThan(0.002);
    const layers = await page.evaluate(async () => {
      const [card, knob, fill] = ['.card', '.knob', '.fill'].map(
        (name) => document.querySelector<HTMLElement>(name)!
      );
      const wait = () => new Promise((done) => setTimeout(done, 400));
      (window as any).ask('lens');
      await wait();
      const picture = () =>
        knob!.querySelector<HTMLCanvasElement>('[data-pui-glass-layer]')?.toDataURL();
      const first = picture();
      // The card is drawn again over another scene. The lens follows and stays glass all the while.
      const states = new Set<string>();
      const watch = setInterval(() => states.add(knob!.dataset.materialQuality!), 4);
      (window as any).draw(120);
      await wait();
      clearInterval(watch);
      const followed = !!first && picture() !== first;
      // New content that makes the card scroll would take the canvas along, so the card changes over.
      const held = () => !!card!.querySelector(':scope > [data-pui-glass-layer]');
      const before = held();
      card!.style.overflow = 'auto';
      const long = document.createElement('div');
      long.style.height = '900px';
      card!.append(long);
      await wait();
      const scrolls = [before, held(), card!.style.backgroundImage.startsWith('url(')];
      long.remove();
      card!.style.overflow = '';
      await wait();
      // A card that is opaque again is a flat box.
      card!.dataset.materialQuality = 'opaque-fallback';
      fill!.dataset.materialIntent = 'liquid-glass';
      const third = (window as any).material.inspectCanvasBackdrop(
        knob,
        (window as any).lease.current(),
        5,
        true
      ).reason;
      delete fill!.dataset.materialIntent;
      card!.dataset.materialQuality = 'self-optical';
      (window as any).ask('regular');
      await wait();
      return {
        scrolls,
        followed,
        states: [...states],
        third,
        steady: knob!.dataset.materialReason,
      };
    });
    expect(layers).toEqual({
      scrolls: [true, false, true],
      followed: true,
      states: ['self-optical'],
      third: 'source-overlapping-content',
      steady: 'source-painted-ancestor',
    });
    await page.setContent(PAGE);
    await change('.card', 'background: #fff');
    // Text and other glass under the knob.
    for (const change of ['text', 'glass'] as const) {
      const reason = await page.evaluate((change) => {
        const fill = document.querySelector<HTMLElement>('.fill')!;
        if (change === 'text') fill.textContent = 'some words under the knob';
        else fill.dataset.materialIntent = 'liquid-glass';
        const { reason } = (window as any).material.inspectCanvasBackdrop(
          document.querySelector('.knob'),
          null
        );
        fill.textContent = '';
        delete fill.dataset.materialIntent;
        return reason;
      }, change);
      expect([change, reason]).toEqual([change, 'source-overlapping-content']);
    }
    // What an ancestor cuts away paints nothing under the glass, though it is laid out there.
    const cutAway = await page.evaluate(() => {
      const card = document.querySelector('.card')!;
      const clip = document.createElement('div');
      clip.style.cssText =
        'position:absolute;left:10px;top:10px;width:10px;height:10px;overflow:hidden;border-radius:5px';
      const paint = document.createElement('div');
      paint.style.cssText = 'width:150px;height:150px;background:radial-gradient(red, blue)';
      clip.append(paint);
      card.append(clip);
      const result = (window as any).material.inspectCanvasBackdrop(
        document.querySelector('.knob'),
        null
      );
      clip.remove();
      return { valid: result.valid, reason: result.reason };
    });
    expect(cutAway).toEqual({ valid: true, reason: 'flat-boxes' });
  } finally {
    await browser.close();
  }
}, 120_000);

it.each(['host', 'wrap'])(
  'checks resting text and clips when pulling %s across a neighbour',
  async (moving) => {
    const { outputFiles } = await build({
      stdin: {
        contents: `export { RootMotion } from "@proto.ui/module-feedback/web";
        export { createCanvasBackdropLease, inspectCanvasBackdrop } from "./material";`,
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
      const page = await browser.newPage({ viewport: { width: 400, height: 200 } });
      await page.setContent(`<!doctype html><style>
      body { margin: 0 }
      main { position: relative; width: 400px; height: 200px }
      canvas { position: absolute; width: 100%; height: 100% }
      #wrap, #host { position: absolute; top: 70px; width: 96px; height: 48px; border-radius: 8px }
      #wrap { left: 60px; background: #eed7ba; box-shadow: 10px 0 8px #888 }
      #host { left: 161px; z-index: 2; background: #9bd8ff80 }
      #peer { font: 20px/48px monospace; white-space: nowrap; text-indent: 78px }
    </style><main><canvas></canvas><div id="wrap"><div id="peer">X</div></div><div id="host"></div></main>`);
      await page.addScriptTag({ content: outputFiles[0]!.text });
      const result = await page.evaluate(async (moving) => {
        const { RootMotion, createCanvasBackdropLease, inspectCanvasBackdrop } = (window as any)
          .material;
        const wrap = document.getElementById('wrap')!;
        const peer = document.getElementById('peer')!;
        const host = document.getElementById('host')!;
        const lease = createCanvasBackdropLease(
          document.querySelector('main'),
          document.querySelector('canvas')
        );
        const draw = () =>
          lease.draw((ctx: CanvasRenderingContext2D, width: number, height: number) => {
            ctx.fillStyle = '#fafafa';
            ctx.fillRect(0, 0, width, height);
          });
        draw();
        const inspect = () => inspectCanvasBackdrop(host, lease.current());
        const reason = () => inspect().reason;
        const paints = () =>
          inspect().boxes?.map((box: { shadow?: unknown }) => (box.shadow ? 'shadow' : 'fill'));
        const restPaints = paints();
        const range = document.createRange();
        range.selectNodeContents(peer.firstChild!);
        const overlap = () =>
          range.getBoundingClientRect().right - host.getBoundingClientRect().left;
        const gap = host.getBoundingClientRect().left - peer.getBoundingClientRect().right;
        const before = overlap();
        peer.style.textIndent = '104px';
        const overflow = overlap();
        const beforePress = reason();
        peer.style.textIndent = '78px';
        const controller = new AbortController();
        const motion = new RootMotion();
        const part = moving === 'host' ? host : wrap;
        motion.attach(part, controller.signal);
        motion.sync(1, 0.25, 1, 0, 1);
        const pointer = (type: string, x: number) =>
          part.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              isPrimary: true,
              pointerId: 1,
              pointerType: 'mouse',
              buttons: 1,
              clientX: x,
              clientY: 94,
            })
          );
        pointer('pointerdown', part.getBoundingClientRect().left + 48);
        motion.sync(1.2, 0.25, 1, 0, 1);
        pointer('pointermove', moving === 'host' ? 10 : 350);
        await new Promise<void>((resolve) => motion.settled(resolve));
        const during = overlap();
        const dragOnly = reason();
        const dragPaints = paints();
        // 单独验证两块玻璃，排除文字相交和普通背景可重建的影响。
        peer.hidden = true;
        wrap.dataset.materialIntent = 'glass';
        const glassDrag = reason();
        // 场景外的缩放也会改变根控件的位移和缩放原点在视口中的距离。
        document.body.style.transformOrigin = '0 0';
        document.body.style.scale = '2';
        draw();
        const scaledGlassDrag = reason();
        delete wrap.dataset.materialIntent;
        peer.hidden = false;
        const scaledDrag = reason();
        const scaledPaints = paints();
        document.body.style.scale = 'none';
        draw();
        peer.style.textIndent = '104px';
        const obstructed = reason();
        wrap.style.overflow = 'hidden';
        const ancestorClip = reason();
        wrap.style.overflow = 'visible';
        peer.style.overflow = 'hidden';
        const selfClip = reason();
        controller.abort();
        lease.dispose();
        return {
          gap,
          before,
          overflow,
          beforePress,
          restPaints,
          dragPaints,
          glassDrag,
          scaledGlassDrag,
          scaledDrag,
          scaledPaints,
          during,
          dragOnly,
          obstructed,
          ancestorClip,
          selfClip,
        };
      }, moving);
      expect(result.gap).toBe(5);
      expect(result.before).toBeLessThan(0);
      expect(result.overflow).toBeGreaterThan(0);
      expect(result.during).toBeGreaterThan(0);
      expect(result).toMatchObject({
        restPaints: ['shadow', 'fill'],
        dragPaints: ['shadow', 'fill'],
        scaledPaints: ['shadow', 'fill'],
        glassDrag: 'visible-app-canvas',
        scaledGlassDrag: 'visible-app-canvas',
        scaledDrag: 'visible-app-canvas',
        beforePress: 'source-overlapping-content',
        dragOnly: 'visible-app-canvas',
        obstructed: 'source-overlapping-content',
        ancestorClip: 'visible-app-canvas',
        selfClip: 'visible-app-canvas',
      });
    } finally {
      await browser.close();
    }
  },
  15000
);
