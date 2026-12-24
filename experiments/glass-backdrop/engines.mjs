// Runs one page of probes in every browser of a machine through WebDriver and prints what each shows.
// Usage: engines.mjs OUTPUT NAME=DRIVER[=BROWSER] ... ; NAME starts with safari, firefox or chrome.
// The first row of each table are controls: if they fail, that way of taking pictures proves nothing.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

const [out, ...targets] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const SRGB = 'color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"';
const INVERT = '<feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/>';
const FLOOD_SHIFT =
  '<feFlood flood-color="rgb(0,128,128)" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="80" xChannelSelector="R" yChannelSelector="G"/>';
const svg = (id, body) => `<filter id="${id}" ${SRGB}>${body}</filter>`;
const data = (body) =>
  `url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg">${svg('f', body)}</svg>`)}#f')`;
const RED = '<i style="background:#f00"></i>';
// Red with a blue band of 20 px at the left; a shift of -40 px brings the band to x = 50.
const BAND = `${RED}<i style="background:#00f;width:20px"></i>`;
const layer = (value) =>
  `<div class="cell-layer" data-filter="${encodeURIComponent(value)}"></div>`;
const CYAN = [0, 255, 255];
const BLUE = [0, 0, 255];
/** name, markup, sampled points with the expected colour */
const cells = [
  ['control: nothing', RED, [[50, 50, [255, 0, 0]]]],
  ['control: backdrop invert(1)', RED + layer('invert(1)'), [[50, 50, CYAN]]],
  [
    'control: element filter url(#), shift',
    `<div style="position:absolute;inset:0;filter:url(#shift)">${BAND}</div>`,
    [[50, 50, BLUE]],
  ],
  ['backdrop url(#), feColorMatrix', RED + layer('url(#invert)'), [[50, 50, CYAN]]],
  ['backdrop url(#), feDisplacementMap', BAND + layer('url(#shift)'), [[50, 50, BLUE]]],
  ['backdrop url(#), feImage map', BAND + layer('url(#image)'), [[50, 50, BLUE]]],
  ['backdrop url(data:)', RED + layer(data(INVERT)), [[50, 50, CYAN]]],
  [
    'backdrop url(data:) in a shadow root',
    `${RED}<div class="shadow" data-filter="${encodeURIComponent(data(INVERT))}"></div>`,
    [[50, 50, CYAN]],
  ],
  [
    'backdrop url(#) of the document in a shadow root',
    `${RED}<div class="shadow" data-filter="${encodeURIComponent('url(#invert)')}"></div>`,
    [[50, 50, CYAN]],
  ],
  [
    'true blur at x = 32 and 40',
    `<div style="position:absolute;inset:0;filter:url(#blur)">${RED}<i style="background:#00f;width:30px"></i></div>`,
    [
      [32, 50, [153, 0, 102]],
      [40, 50, [219, 0, 36]],
    ],
  ],
  [
    'larger layer with clip-path, blur',
    `${RED}<i style="background:#00f;width:30px"></i><i class="cell-layer" style="left:0;clip-path:inset(0 0 0 30px)" data-filter="${encodeURIComponent('url(#blur)')}"></i>`,
    [
      [32, 50, [153, 0, 102]],
      [40, 50, [219, 0, 36]],
    ],
  ],
  [
    'plate below a lost backdrop',
    `${RED}<div style="position:absolute;inset:0;opacity:.99">${layer('url(#plate)')}</div>`,
    [[50, 50, [0, 255, 0]]],
  ],
  [
    '-moz-element copy with element filter',
    `<div id="copied" style="position:absolute;inset:0">${BAND}</div><i style="background:-moz-element(#copied);filter:url(#shift)"></i>`,
    [[50, 50, BLUE]],
  ],
  [
    'element filter on an own gradient',
    '<i style="background:linear-gradient(90deg,#00f 20px,#f00 20px);filter:url(#shift)"></i>',
    [[50, 50, BLUE]],
  ],
];
const page = `<!doctype html><meta charset="utf-8"><title>probes</title><style>
html,body{margin:0;background:#fff}
#marker{position:absolute;left:0;top:0;display:flex}#marker b{width:20px;height:20px}
.cell{position:absolute;width:100px;height:100px;overflow:hidden}
.cell i,.cell-layer,.shadow{position:absolute;inset:0;display:block}
</style><div id="marker">${['#f00', '#0f0', '#00f', '#fff', '#f00', '#0f0', '#00f', '#fff'].map((color) => `<b style="background:${color}"></b>`).join('')}</div>
<svg width="0" height="0" style="position:absolute">${svg('invert', INVERT)}${svg('shift', FLOOD_SHIFT)}${svg('blur', '<feGaussianBlur stdDeviation="10"/>')}
${svg('plate', `<feFlood flood-color="rgb(0,255,0)" result="p"/>${INVERT.replace('/>', ' in="SourceGraphic" result="g"/>')}<feMerge><feMergeNode in="p"/><feMergeNode in="g"/></feMerge>`)}<g id="slot"></g></svg>
${cells.map(([, markup], index) => `<div class="cell" style="left:${(index % 5) * 120}px;top:${40 + Math.floor(index / 5) * 120}px">${markup}</div>`).join('')}
<script>
const canvas = document.createElement('canvas'); canvas.width = canvas.height = 100;
const context = canvas.getContext('2d'); context.fillStyle = 'rgb(0,128,128)'; context.fillRect(0, 0, 100, 100);
document.querySelector('#slot').innerHTML = '<filter id="image" ${SRGB}><feImage href="' + canvas.toDataURL() + '" x="0" y="0" width="100" height="100" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="80" xChannelSelector="R" yChannelSelector="G"/></filter>';
for (const element of document.querySelectorAll('[data-filter]')) {
  const value = decodeURIComponent(element.dataset.filter);
  let target = element;
  if (element.className === 'shadow') {
    target = document.createElement('div');
    target.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0';
    element.attachShadow({ mode: 'open' }).append(target);
  }
  target.style.webkitBackdropFilter = value;
  target.style.backdropFilter = value;
}
const media = (feature, values) => values.filter((value) => matchMedia('(' + feature + ': ' + value + ')').matches).join() || 'no answer';
const gl = document.createElement('canvas').getContext('webgl');
const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
window.facts = {
  agent: navigator.userAgent, scale: devicePixelRatio,
  gpu: gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'none',
  parsesUrl: CSS.supports('backdrop-filter', 'url(#a)') || CSS.supports('-webkit-backdrop-filter', 'url(#a)'),
  reducedTransparency: media('prefers-reduced-transparency', ['no-preference', 'reduce']),
  contrast: media('prefers-contrast', ['no-preference', 'more', 'less', 'custom']),
  forcedColors: media('forced-colors', ['none', 'active']),
  htmlInCanvas: 'drawElementImage' in CanvasRenderingContext2D.prototype,
};
</script>`;

function decode(file) {
  const bytes = readFileSync(file);
  let at = 8;
  let header;
  const parts = [];
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') header = body;
    if (type === 'IDAT') parts.push(body);
    at += length + 12;
  }
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const depth = header[8] / 8;
  const channels = { 2: 3, 6: 4 }[header[9]];
  if (!channels || header[12]) throw new Error(`unsupported PNG ${[...header].join()}`);
  const size = channels * depth;
  const stride = width * size;
  const raw = inflateSync(Buffer.concat(parts));
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= size ? pixels[y * stride + x - size] : 0;
      const b = y ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= size && y ? pixels[(y - 1) * stride + x - size] : 0;
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const guess = [0, a, b, (a + b) >> 1, paeth][filter];
      pixels[y * stride + x] = raw[y * (stride + 1) + 1 + x] + guess;
    }
  }
  const pixel = (x, y) =>
    [0, 1, 2].map((channel) => pixels[y * stride + x * size + channel * depth]);
  return { width, height, pixel };
}

const near = (a, b, tolerance) => a.every((value, i) => Math.abs(value - b[i]) <= tolerance);
/** The marker gives the place and the scale of the page inside a picture of the whole screen. */
function locate(image) {
  const order = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 255],
  ];
  const name = (x, y) => order.findIndex((color) => near(image.pixel(x, y), color, 80));
  for (let y = 0; y < image.height; y += 4)
    for (let x = 0; x < image.width - 160; x++) {
      if (name(x, y) !== 0 || (x && name(x - 1, y) === 0)) continue;
      const runs = [];
      let position = x;
      for (let expected = 0; expected < 7; expected++) {
        const start = position;
        while (position < image.width && name(position, y) === expected % 4) position++;
        runs.push(position - start);
      }
      if (runs[0] < 15 || Math.max(...runs) - Math.min(...runs) > 2) continue;
      let top = y;
      while (top && name(x, top - 1) === 0) top--;
      return { x, y: top, scale: (position - x) / 140 };
    }
  return null;
}
function judge(file) {
  const image = decode(file);
  const origin = locate(image);
  if (!origin) return { error: 'marker not found' };
  return Object.fromEntries(
    cells.map(([name, , points], index) => {
      const seen = points.map(([x, y]) =>
        image.pixel(
          Math.round(origin.x + ((index % 5) * 120 + x) * origin.scale),
          Math.round(origin.y + (40 + Math.floor(index / 5) * 120 + y) * origin.scale)
        )
      );
      const right = seen.every((color, i) =>
        near(color, points[i][2], points.length > 1 ? 24 : 60)
      );
      return [name, { shows: right, seen: seen.map((color) => color.join()).join(' ') }];
    })
  );
}

const server = http.createServer((_, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(page);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = `http://127.0.0.1:${server.address().port}/`;
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
const report = {};
let port = 4500;
for (const target of targets) {
  const [name, driver, browser] = target.split('=');
  port++;
  const flag = name.startsWith('safari') ? ['-p', `${port}`] : [`--port=${port}`];
  const process_ = spawn(driver, flag, { stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  const send = async (method, path, body) => {
    const response = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    const { value } = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(value).slice(0, 400));
    return value;
  };
  let session;
  try {
    for (let tries = 0; ; tries++) {
      await wait(500);
      if (
        await fetch(`${base}/status`).then(
          (r) => r.ok,
          () => false
        )
      )
        break;
      if (tries > 30) throw new Error('driver does not answer');
    }
    const capabilities = name.startsWith('safari')
      ? { browserName: 'safari' }
      : name.startsWith('firefox')
        ? { browserName: 'firefox', ...(browser && { 'moz:firefoxOptions': { binary: browser } }) }
        : {
            browserName: 'chrome',
            'goog:chromeOptions': {
              ...(browser && { binary: browser }),
              args: (process.env.PROBE_CHROME_ARGS ?? '').split(' ').filter(Boolean),
            },
          };
    session = await send('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
    const path = `/session/${session.sessionId}`;
    await send('POST', `${path}/window/rect`, { x: 0, y: 40, width: 1000, height: 760 }).catch(
      () => {}
    );
    await send('POST', `${path}/url`, { url: address });
    await wait(1500);
    const facts = await send('POST', `${path}/execute/sync`, {
      script: 'return window.facts',
      args: [],
    });
    const shot = join(out, `${name}-driver.png`);
    writeFileSync(shot, Buffer.from(await send('GET', `${path}/screenshot`), 'base64'));
    const result = { facts, driver: judge(shot) };
    if (process.platform === 'darwin' && process.env.PROBE_SCREEN) {
      const screen = join(out, `${name}-screen.png`);
      try {
        execFileSync('screencapture', ['-x', '-D1', screen]);
        execFileSync(
          'sips',
          ['--matchTo', '/System/Library/ColorSync/Profiles/sRGB Profile.icc', screen],
          { stdio: 'ignore' }
        );
        result.screen = judge(screen);
      } catch (error) {
        result.screen = { error: String(error).slice(0, 300) };
      }
    }
    report[name] = result;
  } catch (error) {
    report[name] = { error: String(error).slice(0, 600) };
  } finally {
    if (session) await send('DELETE', `/session/${session.sessionId}`).catch(() => {});
    process_.kill();
  }
  console.log(`\n== ${name}`);
  const result = report[name];
  if (result.error) console.log(result.error);
  if (result.facts) console.log(JSON.stringify(result.facts));
  for (const way of ['driver', 'screen'])
    if (result[way]?.error) console.log(way, result[way].error);
    else if (result[way])
      for (const [cell, { shows, seen }] of Object.entries(result[way]))
        console.log(way, shows ? 'yes' : 'NO ', cell.padEnd(52), seen);
}
writeFileSync(join(out, 'engines.json'), JSON.stringify(report, null, 1));
server.close();
process.exit(0);
