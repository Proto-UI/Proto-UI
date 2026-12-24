import { launch } from './lib.mjs';
import http from 'http';
import fs from 'fs';
const inv = `<filter id="inv" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/></filter>`;
const srv = (port) =>
  http
    .createServer((q, r) => {
      r.setHeader('content-type', q.url.endsWith('.svg') ? 'image/svg+xml' : 'text/html');
      if (q.url == '/x.svg')
        return r.end(
          `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#ff0000"/></svg>`
        );
      if (q.url == '/f.svg') return r.end(`<svg xmlns="http://www.w3.org/2000/svg">${inv}</svg>`);
      if (q.url == '/frame') return r.end('<body style="margin:0;background:#f00">');
      r.end('<!doctype html><body style="margin:0">');
    })
    .listen(port);
srv(8931);
srv(8932);
const b = await launch();
const p = await b.newPage({ viewport: { width: 400, height: 300 } });
await p.goto('http://127.0.0.1:8931/');
const px = async (x, y) => {
  const buf = (await p.screenshot()).toString('base64');
  return p.evaluate(
    async ([u, x0, y0]) => {
      const i = new Image();
      i.src = 'data:image/png;base64,' + u;
      await i.decode();
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 300;
      const g = c.getContext('2d');
      g.drawImage(i, 0, 0);
      return [...g.getImageData(x0, y0, 1, 1).data].slice(0, 3).join();
    },
    [buf, x, y]
  );
};
const G = 'position:absolute;left:0;top:0;width:100px;height:100px;';
const run = async (name, html, js) => {
  await p.evaluate(
    ({ html }) => {
      document.body.innerHTML = html;
    },
    { html }
  );
  if (js) await p.evaluate(js);
  await p.waitForTimeout(250);
  console.log(name.padEnd(62), await px(50, 50));
};
const svg = `<svg width=0 height=0 style="position:absolute">${inv}</svg>`,
  red = `<div style="${G}background:#f00"></div>`;
console.log('red backdrop inverted should be 0,255,255');

const scene = `<div style="position:absolute;left:0;top:0;width:400px;height:200px;background:#f00"></div><div style="position:absolute;left:0;top:0;width:20px;height:200px;background:#00f"></div>`;
const f = (b, id) =>
  `<svg width=0 height=0 style="position:absolute"><filter id=${id} x=0 y=0 width=1 height=1 color-interpolation-filters=sRGB>${b}</filter></svg>`;
const L = (l, w, id) =>
  `<div style="position:absolute;left:${l}px;top:0;width:${w}px;height:100px;backdrop-filter:url(#${id})"></div>`;
const map =
  '<feFlood flood-color="rgb(0,128,128)" result=m /><feDisplacementMap in=SourceGraphic in2=m scale=80 xChannelSelector=R yChannelSelector=G />';
await run(
  'feOffset, filter before, box 0..100, blue expected',
  f('<feOffset in=SourceGraphic dx=40 />', 'o') + scene + L(0, 100, 'o')
);
await run(
  'feOffset, filter after element',
  scene + L(0, 100, 'o2') + f('<feOffset in=SourceGraphic dx=40 />', 'o2')
);
await run(
  'displacement -40, box 0..100: reads x=10, blue expected',
  f(map, 'm1') + scene + L(0, 100, 'm1')
);
await run(
  'displacement -40, box 30..130: x=10 is outside, red=mirrored',
  f(map, 'm2') + scene + L(30, 100, 'm2')
);
await run(
  'oversize layer box -0..200 scene, x=50 reads true x=10',
  f(map, 'm3') + scene + L(0, 200, 'm3')
);
await run(
  'glass half off the left viewport edge (box -60..40+60), reads x=10',
  f(map, 'm4') + scene + L(-60, 160, 'm4')
);
await run(
  'glass half off left edge, reads x=-30 off screen -> mirrored/blue?',
  f(map.replace('scale=80', 'scale=160'), 'm5') + scene + L(-60, 160, 'm5')
);
await b.close();
process.exit(0);
