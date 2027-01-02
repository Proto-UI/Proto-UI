// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';
import { difference, referenceForScene } from './fixtures/glass-reference.mjs';

const scale = 2;
const scene = { width: 640, height: 400, pixels: new Uint8Array(640 * 400 * 4) };
const colours = [
  [230, 41, 56],
  [250, 199, 26],
  [26, 158, 92],
  [26, 92, 235],
];
for (let row = 0; row < scene.height; row++)
  for (let column = 0; column < scene.width; column++) {
    const [r, c] = [Math.floor(row / 40), Math.floor(column / 40)];
    const colour = (r + c) % 2 ? colours[c % 4]! : [255, 255, 255];
    scene.pixels.set([...colour, 255], 4 * (row * scene.width + column));
  }

const shapes = [
  { x: 40, y: 60, width: 56, height: 56, radius: 28, variant: 'regular' },
  { x: 40, y: 60, width: 240, height: 56, radius: 28, variant: 'regular' },
  { x: 40, y: 40, width: 240, height: 120, radius: 24, variant: 'regular' },
  { x: 40, y: 40, width: 240, height: 120, radius: 24, variant: 'clear' },
  {
    x: 40,
    y: 40,
    width: 240,
    height: 120,
    radius: 24,
    variant: 'regular',
    continuous: true,
  },
  { x: 40, y: 40, width: 240, height: 120, radius: 13, variant: 'frosted', continuous: true },
  { x: 40, y: 60, width: 156, height: 58, radius: 13, variant: 'frosted' },
  { x: 60, y: 60, width: 58, height: 37, radius: 18.5, variant: 'lens' },
  { x: 60, y: 60, width: 37, height: 58, radius: 18.5, variant: 'lens', view: [1.1, 1.4] },
  {
    x: 60,
    y: 60,
    width: 121,
    height: 44,
    radius: 22,
    variant: 'lens',
    view: [1.04, 1.23],
    thin: true,
  },
  {
    x: 60,
    y: 60,
    width: 121,
    height: 66,
    radius: 33,
    variant: 'lens',
    view: [1.04, 1.12],
    thin: true,
    out: 0.5,
  },
  { x: 40, y: 60, width: 91, height: 50, radius: 25, variant: 'regular', tint: [0, 0.533, 1] },
  {
    x: 40,
    y: 60,
    width: 91,
    height: 50,
    radius: 25,
    variant: 'regular',
    tint: [0.204, 0.78, 0.349],
  },
] as const;

it('draws the pixels of the optical model and computes a blur once', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><body></body>');
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const frames = shapes.flatMap((shape) =>
      (['light', 'dark'] as const).map((scheme) => ({ ...shape, scheme }))
    );
    const drawn = await page.evaluate(
      async ({ scene, bytes, frames, scale }) => {
        const program = (window as any).glass.acquireGlassProgram(document, () => {});
        const pixels = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0));
        const source = { ...scene, pixels, revision: 1 };
        const images: string[] = [];
        const colors: string[] = [];
        const read = WebGL2RenderingContext.prototype.readPixels;
        let reads = 0;
        WebGL2RenderingContext.prototype.readPixels = function (
          this: WebGL2RenderingContext,
          ...args: Parameters<typeof read>
        ) {
          reads++;
          return read.apply(this, args);
        } as typeof read;
        // The width of every pass, to see at which resolution a glass blurs its backdrop.
        const viewport = WebGL2RenderingContext.prototype.viewport;
        let widths: number[] = [];
        WebGL2RenderingContext.prototype.viewport = function (
          this: WebGL2RenderingContext,
          ...args: Parameters<typeof viewport>
        ) {
          widths.push(args[2]);
          return viewport.apply(this, args);
        };
        const passes: number[][] = [];
        for (const { x, y, ...shape } of [...frames, ...frames]) {
          const { image, color } = program.render({
            ...shape,
            source,
            dpr: scale,
            bounds: [
              (x * scale) / scene.width,
              (y * scale) / scene.height,
              (shape.width * scale) / scene.width,
              (shape.height * scale) / scene.height,
            ],
          });
          if (images.length === frames.length) continue;
          passes.push(widths);
          widths = [];
          colors.push(color);
          const picture = new Image();
          picture.src = image;
          await picture.decode();
          const canvas = document.createElement('canvas');
          [canvas.width, canvas.height] = [picture.width, picture.height];
          const context = canvas.getContext('2d')!;
          context.drawImage(picture, 0, 0);
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          let text = '';
          for (let i = 0; i < data.length; i += 8192)
            text += String.fromCharCode(...data.subarray(i, i + 8192));
          images.push(btoa(text));
        }
        return {
          images,
          colors,
          passes,
          reads,
          counts: (window as any).glass.inspectGlassProgram(document),
        };
      },
      {
        scene: { width: scene.width, height: scene.height },
        bytes: Buffer.from(scene.pixels).toString('base64'),
        frames,
        scale,
      }
    );
    // Small, large, clear and frosted glass and the lens need a blur each. Large regular glass needs a
    // wide one, which frosted glass of that size shares; frosted glass of another size has its own.
    expect(drawn.counts).toMatchObject({ blurs: 7, paints: 2 * frames.length });
    expect(drawn.reads).toBeLessThanOrEqual(2 * drawn.counts.paints);
    // The first glass is a button. From its radius on half the pixels are enough; clear glass, which
    // shows sharp text, keeps them all.
    const clear = frames.findIndex(({ variant }) => variant === 'clear');
    expect(drawn.passes[0]).toContain(scene.width / 2);
    expect(drawn.passes[clear]).not.toContain(scene.width / 2);
    const reference = referenceForScene(scene);
    frames.forEach((frame, index) => {
      const image = Buffer.from(drawn.images[index]!, 'base64');
      // The nine fallback samples are in WebGL coordinates, from the bottom.
      const width = frame.width * scale,
        height = frame.height * scale;
      const sum = [0, 0, 0];
      for (const x of [0.3, 0.5, 0.7])
        for (const y of [0.3, 0.5, 0.7]) {
          const at = 4 * ((height - 1 - Math.floor(height * y)) * width + Math.floor(width * x));
          for (let c = 0; c < 3; c++) sum[c]! += image[at + c]! / 9;
        }
      expect(drawn.colors[index]).toBe(`rgb(${sum.map(Math.round).join(', ')})`);
      const expected = reference({ ...frame, scale });
      const found = difference(image, expected);
      console.info(
        '[glass]',
        frame.width,
        frame.height,
        frame.variant,
        frame.scheme,
        'tint' in frame,
        found
      );
      expect(found.inside.rms).toBeLessThan(1);
      expect(found.rim.rms).toBeLessThan(1.5);
    });
    // The same check has to notice a lens that points straight inward, as small glass has it.
    const wrong = reference({ ...frames[4]!, scale, variant: 'clear' });
    expect(difference(Buffer.from(drawn.images[4]!, 'base64'), wrong).inside.rms).toBeGreaterThan(
      5
    );
    // Frosted glass that is as small as a button would then have the tone and the edge of one.
    const low = frames.findIndex((frame) => frame.variant === 'frosted' && frame.height === 58);
    const button = reference({ ...frames[low]!, scale, variant: 'regular' });
    const other = difference(Buffer.from(drawn.images[low]!, 'base64'), button);
    expect(Math.min(other.inside.rms, other.rim.rms)).toBeGreaterThan(5);
    // And a panel whose corners are circles.
    const continuous = frames.findIndex((frame) => 'continuous' in frame);
    const circular = reference({ ...frames[continuous]!, scale, continuous: false });
    expect(
      difference(Buffer.from(drawn.images[continuous]!, 'base64'), circular).rim.rms
    ).toBeGreaterThan(1.5);
  } finally {
    await browser.close();
  }
}, 120_000);

it('skips local blur for tinted fills and keeps the wide blur for their shadows', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const seen = await page.evaluate(() => {
      const glass = (window as any).glass;
      const program = glass.acquireGlassProgram(document, () => {});
      const blurs = () => glass.inspectGlassProgram(document).blurs;
      const pixels = new Uint8Array(192 * 96 * 4).fill(255);
      const white = { width: 192, height: 96, pixels };
      const grey = { ...white, pixels: pixels.map((_, i) => (i % 4 === 3 ? 255 : 128)) };
      const frame = { variant: 'regular', scheme: 'light', dpr: 1, radius: 20, width: 192 };
      const tint = [0, 0.533, 1];
      const small = { ...frame, height: 48, bounds: [0, 0.25, 1, 0.5] };
      const large = { ...frame, height: 96, bounds: [0, 0, 1, 1] };
      const bright = program.render({ ...small, source: white, tint });
      const shaded = program.render({ ...small, source: grey, tint });
      const smallBlurs = blurs();
      const tinted = program.render({ ...large, source: grey, tint });
      const largeBlurs = blurs();
      const neutral = program.render({ ...large, source: grey });
      const neutralBlurs = blurs();
      program.release();
      return { bright, shaded, tinted, neutral, smallBlurs, largeBlurs, neutralBlurs };
    });
    expect(seen.smallBlurs).toBe(0);
    expect(seen.bright.image).not.toBe(seen.shaded.image);
    expect(seen.largeBlurs).toBe(1);
    expect(seen.neutralBlurs).toBe(2);
    expect(seen.tinted.shadow.color[0]).toBeGreaterThan(0);
    expect(seen.tinted.shadow).toEqual(seen.neutral.shadow);
    expect(seen.tinted.image).not.toBe(seen.neutral.image);
  } finally {
    await browser.close();
  }
}, 120_000);

it('shares a regional blur across parts without sampling a stale scene or crop', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const seen = await page.evaluate(() => {
      const glass = (window as any).glass;
      const program = glass.acquireGlassProgram(document, () => {});
      const width = 480,
        height = 96;
      const pixels = new Uint8Array(width * height * 4);
      for (let i = 0; i < pixels.length; i += 4) {
        pixels[i + ((i / 4) % width < width / 2 ? 0 : 1)] = 255;
        pixels[i + 3] = 255;
      }
      const scene = { width, height, pixels };
      const crop = { ...scene, composed: true, pixels: new Uint8Array(pixels.length).fill(255) };
      function draw(source: typeof scene, x = 32) {
        return program.render({
          source,
          bounds: [x / width, 0.25, 79 / width, 0.5],
          width: 79,
          height: 48,
          radius: 20,
          dpr: 1,
          variant: 'regular',
          scheme: 'light',
        });
      }
      const left = draw(scene);
      const white = draw(crop);
      const right = draw(scene, 360);
      const again = draw({ ...crop, pixels: crop.pixels.slice() });
      const first = glass.inspectGlassProgram(document);
      const changed = draw({ ...crop, pixels });
      const original = draw(scene);
      const fresh = draw({ ...scene, pixels: crop.pixels });
      const last = glass.inspectGlassProgram(document);
      // A large surface reads a mip level for the shadow. Replace its pixels
      // without changing the texture dimensions, then revisit the first scene.
      const wide = (pixels: Uint8Array) =>
        program.render({
          source: { width, height, pixels },
          bounds: [0, 0, 1, 1],
          width,
          height,
          dpr: 1,
          radius: 16,
          variant: 'regular',
          scheme: 'light',
        }).shadow.color;
      const black = crop.pixels.map((_, i) => (i % 4 === 3 ? 255 : 0));
      const shadows = [wide(black), wide(crop.pixels), wide(black)];
      program.release();
      return {
        left,
        white,
        right,
        again,
        first,
        changed,
        original,
        fresh,
        last,
        shadows,
        released: glass.inspectGlassProgram(document).parts,
      };
    });
    expect(seen.first).toMatchObject({ paints: 4, blurs: 2, extensions: 1 });
    expect(seen.last).toMatchObject({ paints: 7, blurs: 4, extensions: 1 });
    expect(seen.released).toBe(0);
    expect(seen.shadows[0]).toEqual([0, 0, 0]);
    expect(seen.shadows[1][0]).toBeGreaterThan(0);
    expect(seen.shadows[2]).toEqual(seen.shadows[0]);
    expect(seen.right.image).not.toBe(seen.left.image);
    expect(seen.again).toEqual(seen.white);
    expect(seen.original).toEqual(seen.left);
    expect(seen.changed).toEqual(seen.left);
    expect(seen.fresh).toEqual(seen.white);
  } finally {
    await browser.close();
  }
}, 120_000);

it('keeps off-centre lens dispersion equal to a full blur while moving and revisiting a region', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const result = await page.evaluate(async () => {
      const glass = (window as any).glass;
      const program = glass.acquireGlassProgram(document, () => {});
      const width = 384,
        height = 192;
      // Only the lens can separate red and blue on achromatic stripes.
      const pixels = new Uint8Array(width * height * 4);
      for (let i = 0; i < pixels.length; i += 4) {
        const x = (i / 4) % width,
          y = Math.floor(i / (4 * width));
        const value = (Math.floor(x / 4) + Math.floor(y / 27)) % 2 ? 255 : 0;
        pixels.set([value, value, value, 255], i);
      }
      const scene = { width, height, pixels };
      const lens = { variant: 'lens', scheme: 'light', dpr: 2, radius: 21 };
      const positions = [
        [9, 13, 1, 1],
        [205, 91, 1.14, 1.33],
        [95.5, 32.25, 1.5, 2],
        [9, 13, 1, 1],
      ] as const;
      const move = (source: typeof scene) =>
        positions.map(
          ([x, y, vx, vy]) =>
            program.render({
              ...lens,
              source,
              width: 78,
              height: 42,
              view: [vx, vy],
              bounds: [x / width, y / height, 156 / width, 84 / height],
            }).image as string
        );
      const actual = move(scene);
      const regional = glass.inspectGlassProgram(document);
      // Prime a new revision with the entire scene at the same lens sigma.
      const fresh = { ...scene, pixels: pixels.slice() };
      program.render({
        ...lens,
        source: fresh,
        width: width / 2,
        height: height / 2,
        bounds: [0, 0, 1, 1],
      });
      const full = move(fresh);
      const completed = glass.inspectGlassProgram(document);
      program.release();
      const picture = new Image();
      picture.src = actual[1]!;
      await picture.decode();
      const canvas = document.createElement('canvas');
      canvas.width = picture.width;
      canvas.height = picture.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(picture, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, 12);
      let peak = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] === 255) peak = Math.max(peak, Math.abs(data[i]! - data[i + 2]!));
      return {
        regional,
        completed,
        peak,
        matches: actual.map((image, i) => image === full[i]),
        revisited: actual[0] === actual[3],
      };
    });
    expect(result.regional).toMatchObject({ blurs: 1, extensions: 2 });
    expect(result.completed).toMatchObject({ blurs: 2, extensions: 2 });
    expect(result.matches).toEqual([true, true, true, true]);
    expect(result.revisited).toBe(true);
    expect(result.peak).toBeGreaterThan(50);
  } finally {
    await browser.close();
  }
}, 120_000);

it('preserves fine lines inside a held lens without splitting their sharp edges into spikes', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const result = await page.evaluate(async () => {
      // The bare slider on the lines-x card from apple-glass-reference, at 3x.
      const width = 360,
        height = 270;
      const pixels = new Uint8Array(width * height * 4);
      for (let i = 0; i < pixels.length; i += 4) {
        const x = ((i / 4) % width) + 0.5 - width / 2;
        const value = Math.abs(x - Math.round(x / 24) * 24) < 1.5 ? 0 : 255;
        pixels.set([value, value, value, 255], i);
      }
      const program = (window as any).glass.acquireGlassProgram(document, () => {});
      const picture = new Image();
      picture.src = program.render({
        variant: 'lens',
        scheme: 'light',
        dpr: 3,
        radius: 18.5,
        width: 172 / 3,
        height: 37,
        source: { width, height, pixels },
        bounds: [94 / width, 79 / height, 172 / width, 111 / height],
      }).image;
      program.release();
      await picture.decode();
      const canvas = document.createElement('canvas');
      canvas.width = picture.width;
      canvas.height = picture.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(picture, 0, 0);
      // One period at the top of the lens, where the blur gives way to detail.
      const { data } = context.getImageData(74, 13, 24, 7);
      let squares = 0,
        peak = 0;
      for (let i = 0; i < data.length; i += 4) {
        const gap = Math.abs(data[i]! - data[i + 2]!);
        squares += gap * gap;
        peak = Math.max(peak, gap);
      }
      const line = context.getImageData(132, 56, 4, 1).data;
      return {
        rms: Math.sqrt(squares / (data.length / 4)),
        peak,
        line: [line[0]!, line[4]!, line[8]!, line[12]!],
      };
    });
    // Two independent holds on iOS 26.5 gave RMS 11.73, peak 29 and a two-pixel line.
    // Splitting the sharp image throughout the band gave RMS 31 and peak 93.
    expect(result.rms).toBeGreaterThan(8);
    expect(result.rms).toBeLessThan(18);
    expect(result.peak).toBeLessThan(55);
    [246, 25, 25, 246].forEach((value, i) =>
      expect(Math.abs(result.line[i]! - value)).toBeLessThan(4)
    );
  } finally {
    await browser.close();
  }
}, 120_000);

it('draws a box that is given as distances like the box itself, with its shadow around it', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><body></body>');
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const seen = await page.evaluate(
      ({ bytes, wide, high }) => {
        const program = (window as any).glass.acquireGlassProgram(document, () => {});
        const pixels = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0));
        const source = { width: wide, height: high, pixels, revision: 1 };
        const box = { x: 20, y: 20, width: 160, height: 100 };
        const area = { x: 0, y: 0, width: 200, height: 140 };
        const radius = 30;
        const draw = ({ x, y, width, height }: typeof area, more: object) => {
          let data!: Uint8ClampedArray;
          const bounds = [(2 * x) / wide, (2 * y) / high, (2 * width) / wide, (2 * height) / high];
          const frame = { variant: 'regular', scheme: 'light', radius, dpr: 2, source };
          program.render(
            { ...frame, width, height, bounds, ...more },
            (drawn: HTMLCanvasElement) => {
              const copy = document.createElement('canvas');
              [copy.width, copy.height] = [drawn.width, drawn.height];
              const context = copy.getContext('2d')!;
              context.drawImage(drawn, 0, 0);
              data = context.getImageData(0, 0, copy.width, copy.height).data;
            }
          );
          return (px: number, py: number) => {
            const at = 4 * (4 * py * width + 2 * px);
            return [...data.slice(at, at + 4)];
          };
        };
        const [columns, rows, step] = [101, 71, 2];
        const values = new Float32Array(columns * rows);
        for (let row = 0; row < rows; row++)
          for (let column = 0; column < columns; column++) {
            const across = Math.abs(column * step - 100) - (80 - radius);
            const down = Math.abs(row * step - 70) - (50 - radius);
            values[row * columns + column] =
              Math.hypot(Math.max(across, 0), Math.max(down, 0)) +
              Math.min(Math.max(across, down), 0) -
              radius;
          }
        const plain = draw(box, {});
        const shadow = { shape: '', color: [0, 0, 0], alpha: 0.2 };
        const melted = draw(area, {
          melt: { values, columns, rows, step, shadow, rest: 100, body: [100, 70, 160, 100] },
        });
        let [total, count] = [0, 0];
        for (let y = 3; y < 97; y += 5)
          for (let x = 3; x < 157; x += 5) {
            const [one, other] = [plain(x, y), melted(x + 20, y + 20)];
            if (one[3] !== 255) continue;
            one.forEach((channel, i) => (total += Math.abs(channel - other[i]!)));
            count += 4;
          }
        return { mean: total / count, below: melted(100, 128)[3]!, far: melted(2, 2)[3]! };
      },
      {
        bytes: Buffer.from(scene.pixels).toString('base64'),
        wide: scene.width,
        high: scene.height,
      }
    );
    expect(seen.mean).toBeLessThan(2);
    expect(seen.below).toBeGreaterThan(Math.max(8, seen.far));
  } finally {
    await browser.close();
  }
}, 60_000);

it('draws an arrow on any edge in the outline that its shadow is cut to', async () => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../src/material', import.meta.url)),
      contents: `export * from './glass-program'; export * from './glass-outline';`,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><body></body>');
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const worst = await page.evaluate(() => {
      const { acquireGlassProgram, glassOutline } = (window as any).glass;
      const program = acquireGlassProgram(document, () => {});
      const read = (paint: (context: CanvasRenderingContext2D) => void, w: number, h: number) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
        const context = canvas.getContext('2d')!;
        paint(context);
        return context.getImageData(0, 0, w, h).data;
      };
      return ['top', 'right', 'bottom', 'left'].map((edge) => {
        const upright = edge === 'top' || edge === 'bottom';
        const [width, height] = upright ? [160, 113] : [173, 100];
        const arrow = { edge, at: 60, width: 26, height: 13, radius: 3 };
        const shape = { width, height, radius: 20, continuous: true, arrow };
        const pixels = new Uint8Array(4 * 200 * 200).fill(255);
        const glass = read(
          (context) =>
            program.render(
              {
                ...shape,
                source: { width: 200, height: 200, pixels },
                bounds: [0.05, 0.05, width / 200, height / 200],
                dpr: 2,
                variant: 'regular',
                scheme: 'light',
              },
              (drawn: HTMLCanvasElement) => context.drawImage(drawn, 0, 0)
            ),
          2 * width,
          2 * height
        );
        const outline = read(
          (context) => {
            context.scale(2, 2);
            context.beginPath();
            glassOutline(shape, 0, context);
            context.fill();
          },
          2 * width,
          2 * height
        );
        let most = 0;
        for (let i = 3; i < glass.length; i += 4)
          most = Math.max(most, Math.abs(glass[i]! - outline[i]!));
        return most;
      });
    });
    // A pixel on a slope is covered a little differently by a path. A tenth of a pixel is 25.
    for (const most of worst) expect(most).toBeLessThan(40);
  } finally {
    await browser.close();
  }
});

it('keeps one blur while a held button slides through a spring sigma range', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/material/glass-program.ts', import.meta.url))],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: outputFiles[0]!.text });
    const seen = await page.evaluate(() => {
      const glass = (window as any).glass;
      const program = glass.acquireGlassProgram(document, () => {});
      const width = 240,
        height = 240;
      const pixels = new Uint8Array(width * height * 4);
      for (let i = 0; i < pixels.length; i += 4) {
        const x = (i / 4) % width,
          y = Math.floor(i / (4 * width));
        pixels.set([(x * 3) & 255, (y * 5) & 255, 128, 255], i);
      }
      const source = { width, height, pixels, revision: 1 };
      const images: string[] = [];
      // A 100×50 button growing to 100×60 at 2× moves sigma 4.40→4.60.
      for (let h = 50; h <= 60; h += 0.5) {
        program.render(
          {
            source,
            bounds: [70 / width, 80 / height, 100 / width, h / height],
            width: 100,
            height: h,
            radius: 25,
            dpr: 2,
            variant: 'regular',
            scheme: 'light',
          },
          (picture: HTMLCanvasElement) => images.push(picture.toDataURL())
        );
      }
      const counts = glass.inspectGlassProgram(document);
      program.release();
      return { counts, frames: images.length, first: images[0], last: images.at(-1) };
    });
    expect(seen.counts).toMatchObject({ blurs: 1, paints: seen.frames });
    expect(seen.first).not.toBe(seen.last);
  } finally {
    await browser.close();
  }
}, 120_000);
