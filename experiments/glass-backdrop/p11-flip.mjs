// Can small glass turn dark with its backdrop, and the label with it, without a readable pixel?
// Layer 1 lies under the label. It averages the backdrop, decides once for the whole shape and
// packs the decision into the level: dark glass 0.5 to 0.72, light glass 0.78 to 1. The label is
// black. Layer 2 lies above the label and unpacks both: glass colour, and black or white label.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, out } from './lib.mjs';

const M = 24; // layer 1 is larger than the shape by this margin, for a true blur at the edge
const W = 120 + 2 * M;
const H = 56 + 2 * M;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 2 });
await page.setContent(`<!doctype html><style>
  body { margin: 0 } #scene { position: absolute; inset: 0 }
  .glass { position: absolute; left: 100px; top: 100px; width: 120px; height: 56px; border-radius: 28px;
    isolation: isolate; display: grid; place-items: center; font: 600 17px sans-serif; color: #000 }
  .glass::before, .glass::after { content: ""; position: absolute; inset: 0; pointer-events: none }
  .glass::before { z-index: -1; inset: -${M}px; clip-path: inset(${M}px round 28px) } .glass::after { z-index: 1; border-radius: 28px }
  </style><style id="filters"></style><div id="scene"></div><div id="parent" style="position:absolute;inset:0"><div class="glass"><span>Label</span></div></div>`);
await page.evaluate(
  ({ W, H }) => {
    // Every pixel reads the centre of the blurred backdrop, so the decision is one for the shape.
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const context = canvas.getContext('2d');
    const image = context.createImageData(W, H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        image.data.set(
          [255 * (0.5 + (W / 2 - x) / (2 * W)), 255 * (0.5 + (H / 2 - y) / (2 * W)), 0, 255],
          4 * (y * W + x)
        );
    context.putImageData(image, 0, 0);
    const map = canvas.toDataURL();
    const each = (type) => ['R', 'G', 'B'].map((channel) => `<feFunc${channel} ${type}/>`).join('');
    const luma = '.2126 .7152 .0722 0 0';
    const toAlpha = `<feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 ${luma}"/>`;
    const step = (level) => {
      const table = Array.from({ length: 256 }, (_, i) => (i / 256 >= level ? 1 : 0)).join(' ');
      return `<feComponentTransfer result="bit"><feFuncA type="discrete" tableValues="${table}"/></feComponentTransfer>`;
    };
    const mix = (light, dark, under = '') =>
      `<feComposite in="${light}" in2="bit" operator="in" result="on"/><feComposite in="${dark}" in2="bit" operator="out" result="off"/><feMerge>${under}<feMergeNode in="off"/><feMergeNode in="on"/></feMerge>`;
    const line = (slope, intercept) =>
      each(`type="linear" slope="${slope}" intercept="${intercept}"`);
    const one = `<feImage href="${map}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" result="map"/><feGaussianBlur in="SourceGraphic" stdDeviation="40" result="wide"/><feDisplacementMap in="wide" in2="map" scale="${2 * W}" xChannelSelector="R" yChannelSelector="G"/>${toAlpha}${step(0.22)}
      <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="soft"/><feComponentTransfer in="soft" result="light">${line(0.22, 0.78)}</feComponentTransfer><feComponentTransfer in="soft" result="dark">${line(0.22, 0.5)}</feComponentTransfer><feFlood flood-color="rgb(243,243,243)" result="plate"/>${mix('light', 'dark', '<feMergeNode in="plate"/>')}`;
    // Dilation removes the label, so the level under it is the packed one again.
    const two = `<feMorphology in="SourceGraphic" operator="dilate" radius="6"/>${toAlpha}${step(0.75)}
      <feComponentTransfer in="SourceGraphic" result="light">${each('type="table" tableValues="0 .13 .27 .4 1"')}</feComponentTransfer>
      <feComponentTransfer in="SourceGraphic" result="dark">${each('type="table" tableValues="1 .56 .12 .45 .45"')}</feComponentTransfer>${mix('light', 'dark')}`;
    const url = (body) =>
      `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg"><filter id="f" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${body}</filter></svg>`)}#f")`;
    document.getElementById('filters').textContent =
      `.glass::before{backdrop-filter:${url(one)}}.glass::after{backdrop-filter:${url(two)}}`;
  },
  { W, H }
);
const luminance = ([r, g, b]) =>
  [r, g, b]
    .map((value) => value / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
const scenes = [
  ...[0, 0x20, 0x30, 0x40, 0x80, 0xc0, 0xff].map((level) => [
    `grey ${level.toString(16)}`,
    `rgb(${level},${level},${level})`,
  ]),
  ['black and white halves', 'linear-gradient(90deg,#000 160px,#fff 160px)'],
  ['dark photo-like', 'repeating-linear-gradient(45deg,#102,#402 20px,#024 40px)'],
  ['light checks', 'conic-gradient(#fff 25%,#fac71a 0 50%,#fff 0 75%,#1a5ceb 0) 0 0/40px 40px'],
  ['black, parent opacity .99', '#000', 'opacity:.99'],
  ['black, parent will-change', '#000', 'will-change:opacity'],
];
for (const [name, background, parent = ''] of scenes) {
  await page.evaluate(
    ([value, ancestor]) => {
      document.getElementById('scene').style.background = value;
      document.getElementById('parent').style.cssText = `position:absolute;inset:0;${ancestor}`;
    },
    [background, parent]
  );
  await page.waitForTimeout(200);
  const png = await page.screenshot();
  writeFileSync(join(out, `p11-${name.replaceAll(/\W+/g, '-')}.png`), png);
  const { glass, label } = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const read = (x, y, w, h) => {
      const { data } = context.getImageData(x, y, w, h);
      return Array.from({ length: w * h }, (_, i) => [...data.slice(4 * i, 4 * i + 3)]);
    };
    return { glass: read(230, 220, 30, 70), label: read(264, 236, 110, 40) };
  }, png.toString('base64'));
  const levels = glass.map(luminance).sort((a, b) => a - b);
  const inks = label.map(luminance);
  const middle = levels[levels.length >> 1];
  const ink = middle > 0.15 ? Math.min(...inks) : Math.max(...inks);
  const worst = middle > 0.15 ? levels[0] : levels.at(-1);
  const contrast = (Math.max(ink, worst) + 0.05) / (Math.min(ink, worst) + 0.05);
  console.log(
    name.padEnd(27),
    `glass ${glass[glass.length >> 1].join()}`.padEnd(22),
    middle > 0.15 ? 'light glass, dark label ' : 'dark glass, light label ',
    `contrast ${contrast.toFixed(1)}`
  );
}
await browser.close();
