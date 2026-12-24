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

const css = (r = '') =>
  `<style>.g{${G}${r}}.g::before{content:"";position:absolute;inset:0;z-index:-1;backdrop-filter:url(#inv)}</style>`;
await run(
  '::before layer, root isolation:isolate',
  svg + css('isolation:isolate;') + red + '<div class=g></div>'
);
await run('::before layer, root z-index:0', svg + css('z-index:0;') + red + '<div class=g></div>');
await run(
  'nested glass, both ::before (sees outer glass => 255,0,0)',
  svg + css('isolation:isolate;') + red + '<div class=g><div class=g></div></div>'
);
await run(
  '::before layer, root border-radius+overflow:hidden',
  svg + css('isolation:isolate;border-radius:20px;overflow:hidden;') + red + '<div class=g></div>'
);
await run(
  'oversize layer reads true pixels outside box: blue left 20px',
  svg +
    `<div style="${G}background:#f00"></div><div style="position:absolute;left:0;top:0;width:20px;height:100px;background:#00f"></div><div style="position:absolute;left:0;top:0;width:100px;height:100px;backdrop-filter:url(#sh)"></div><svg width=0 height=0 style="position:absolute"><filter id=sh x=0 y=0 width=1 height=1 color-interpolation-filters=sRGB><feOffset in=SourceGraphic dx=40 /></filter></svg>`
);
await b.close();
process.exit(0);
