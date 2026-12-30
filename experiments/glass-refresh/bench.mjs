// How often glass follows a moving part, by the way it reaches the screen. The page runs by itself
// and posts its numbers: node bench.mjs "open -a Safari" "open -a 'Google Chrome'"
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const root = new URL('../../', import.meta.url);
const { build } = createRequire(new URL('packages/compiler/package.json', root))('esbuild');
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './live-filter';export * from './glass-program'`,
    resolveDir: new URL('packages/adapters/base/src/material', root).pathname,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  globalName: 'glass',
});

async function run() {
  const shape = { width: 360, height: 86, radius: 26, continuous: true, scheme: 'light' };
  const [width, height, dpr] = [800, 600, devicePixelRatio];
  const image = new Image();
  image.src = '/scene.png';
  await image.decode();
  const scene = document.createElement('canvas');
  [scene.width, scene.height] = [width * dpr, height * dpr];
  scene.style.cssText = `left:0;top:0;width:${width}px;height:${height}px`;
  const context = scene.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, scene.width, scene.height);
  document.body.append(scene);
  const read = context.getImageData(0, 0, scene.width, scene.height);
  const source = {
    width: read.width,
    height: read.height,
    pixels: new Uint8Array(read.data.buffer),
  };
  const program = glass.acquireGlassProgram(document, () => {});
  const encode = HTMLCanvasElement.prototype.toDataURL;
  const pixels = WebGL2RenderingContext.prototype.readPixels;
  const results = [];
  for (const mode of ['nothing', 'css blur', 'live filter', 'png', 'canvas', 'nothing']) {
    // The way "canvas" copies the drawing on the graphics card and reads nothing back.
    let drawn;
    const direct = mode === 'canvas';
    HTMLCanvasElement.prototype.toDataURL = direct
      ? function () {
          return ((drawn = this), '');
        }
      : encode;
    WebGL2RenderingContext.prototype.readPixels = direct ? () => {} : pixels;
    const parts = [0, 1, 2].map((index) => {
      const part = document.createElement('div');
      part.style.cssText = `left:${200 + index * 20}px;top:0;width:360px;height:86px;border-radius:35px;corner-shape:superellipse(1.55);will-change:transform;overflow:hidden`;
      if (mode === 'css blur')
        part.style.cssText += ';-webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px)';
      if (mode === 'live filter')
        part.style.backdropFilter = glass.createLiveGlassFilter(document, { ...shape, dpr });
      let layer;
      if (direct) {
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [360 * dpr, 86 * dpr];
        canvas.style.cssText = 'left:0;top:0;width:100%;height:100%';
        part.append(canvas);
        layer = canvas.getContext('2d');
      }
      document.body.append(part);
      return { part, layer, waiting: false };
    });
    const gaps = [];
    let updates = 0;
    let script = 0;
    let last = 0;
    await new Promise((done) => {
      const start = performance.now();
      const step = (now) => {
        const time = now - start;
        if (time > 5000) return done();
        if (last) gaps.push(now - last);
        last = now;
        const before = performance.now();
        parts.forEach((entry, index) => {
          const y = 60 + 150 * index + 60 * Math.sin(time / 300 + index);
          entry.part.style.transform = `translateY(${y}px)`;
          if ((mode !== 'png' && !direct) || entry.waiting) return;
          const paint = program.render({
            ...shape,
            source,
            dpr,
            variant: 'regular',
            bounds: [(200 + index * 20) / width, y / height, 360 / width, 86 / height],
          });
          if (direct) {
            entry.layer.globalCompositeOperation = 'copy';
            entry.layer.drawImage(drawn, 0, 0);
            updates++;
            return;
          }
          entry.waiting = true;
          const picture = new Image();
          picture.src = paint.image;
          picture.decode().then(() => {
            entry.waiting = false;
            updates++;
            entry.part.style.background = `url("${paint.image}") 0 0 / 100% 100%`;
          });
        });
        script += performance.now() - before;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    gaps.sort((a, b) => a - b);
    results.push({
      mode,
      'frames/s': Math.round((1000 * gaps.length) / gaps.reduce((a, b) => a + b, 0)),
      'slow frame ms': Math.round(gaps[Math.floor(gaps.length * 0.95)]),
      'glass/s': updates ? Math.round(updates / 15) : '',
      'script ms': +(script / gaps.length).toFixed(1),
    });
    for (const { part } of parts) part.remove();
  }
  const gl = document.createElement('canvas').getContext('webgl');
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  await fetch('/result', {
    method: 'POST',
    body: JSON.stringify({
      agent: navigator.userAgent,
      renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      dpr,
      results,
    }),
  });
}

let finished = () => {};
const server = createServer((request, response) => {
  if (request.url === '/scene.png')
    response.end(readFileSync(new URL('experiments/apple-glass-reference/refraction.png', root)));
  else if (request.url === '/result') {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.end();
      finished(JSON.parse(body));
    });
  } else
    response
      .setHeader('content-type', 'text/html')
      .end(
        `<!doctype html><style>*{margin:0}canvas,div{position:absolute}</style><body><script>${outputFiles[0].text}</script><script>(${run})().catch((error) => fetch('/result', { method: 'POST', body: JSON.stringify({ error: String(error) }) }))</script>`
      );
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
for (const command of process.argv.slice(2)) {
  const result = await new Promise((resolve) => {
    finished = resolve;
    setTimeout(resolve, 120_000, { error: 'no answer' });
    spawn(`${command} http://127.0.0.1:${server.address().port}/`, {
      shell: true,
      stdio: 'ignore',
      detached: true,
    }).unref();
  });
  console.log(command, result.error ?? `${result.agent}\n${result.renderer}, scale ${result.dpr}`);
  if (result.results) console.table(result.results);
}
process.exit();
