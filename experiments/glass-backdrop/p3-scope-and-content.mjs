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
await run(
  'document scope url(#id)',
  svg + red + `<div style="${G}backdrop-filter:url(#inv)"></div>`
);
await run('element in shadow root, filter in document', svg + red + `<div id=h></div>`, () => {
  document.getElementById('h').attachShadow({ mode: 'open' }).innerHTML =
    '<div style="position:absolute;left:0;top:0;width:100px;height:100px;backdrop-filter:url(#inv)"></div>';
});
await run(
  'host with inline style, shadow root attached',
  svg + red + `<div id=h style="${G}backdrop-filter:url(#inv)"></div>`,
  () => {
    document.getElementById('h').attachShadow({ mode: 'open' }).innerHTML = '<slot></slot>';
  }
);
await run(
  'shadow root adoptedStyleSheet, filter in own root',
  red + `<div id=h></div>` + `<template id=t>${svg}</template>`,
  () => {
    const r = document.getElementById('h').attachShadow({ mode: 'open' });
    r.innerHTML =
      document.getElementById('t').innerHTML +
      '<div style="position:absolute;left:0;top:0;width:100px;height:100px;backdrop-filter:url(#inv)"></div>';
  }
);
const data = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg">${inv}</svg>`);
await run(
  'data: URL filter',
  red + `<div style="${G}backdrop-filter:url('data:image/svg+xml,${data}#inv')"></div>`
);
await run(
  'external file filter',
  red + `<div style="${G}backdrop-filter:url('/f.svg#inv')"></div>`
);
await run(
  'cross-origin iframe behind (pixels unreadable to page)',
  svg +
    `<iframe src="http://localhost:8932/frame" style="${G}border:0"></iframe><div style="${G}backdrop-filter:url(#inv)"></div>`
);
await run(
  'cross-origin image behind',
  svg +
    `<img src="http://localhost:8932/x.svg" style="${G}"><div style="${G}backdrop-filter:url(#inv)"></div>`
);
await run(
  'glass on glass (double inversion => 255,0,0)',
  svg +
    red +
    `<div style="${G}backdrop-filter:url(#inv)"></div><div style="${G}backdrop-filter:url(#inv)"></div>`
);
await run(
  'glass inside glass element (nested)',
  svg +
    red +
    `<div style="${G}backdrop-filter:url(#inv)"><div style="${G}backdrop-filter:url(#inv)"></div></div>`
);
await run(
  'ancestor opacity .99 (backdrop root)',
  svg +
    red +
    `<div style="opacity:.99;${G}"><div style="${G}backdrop-filter:url(#inv)"></div></div>`
);
await run(
  'ancestor filter',
  svg +
    red +
    `<div style="filter:brightness(1);${G}"><div style="${G}backdrop-filter:url(#inv)"></div></div>`
);
await run(
  'ancestor will-change opacity',
  svg +
    red +
    `<div style="will-change:opacity;${G}"><div style="${G}backdrop-filter:url(#inv)"></div></div>`
);
await run(
  'ancestor will-change transform',
  svg +
    red +
    `<div style="will-change:transform;${G}"><div style="${G}backdrop-filter:url(#inv)"></div></div>`
);
await run(
  'ancestor transform translate',
  svg +
    red +
    `<div style="transform:translate(0px,0px);${G}"><div style="${G}backdrop-filter:url(#inv)"></div></div>`
);
await run(
  'ancestor border radius + overflow hidden',
  svg +
    red +
    `<div style="border-radius:20px;overflow:hidden;${G}"><div style="${G}backdrop-filter:url(#inv)"></div></div>`
);
await run(
  'ancestor mask',
  svg +
    red +
    `<div style="mask-image:linear-gradient(#000,#000);${G}"><div style="${G}backdrop-filter:url(#inv)"></div></div>`
);
await run(
  'top layer popover',
  svg +
    red +
    `<div id=o popover style="${G}border:0;padding:0;margin:0;background:none;backdrop-filter:url(#inv)"></div>`,
  () => document.getElementById('o').showPopover()
);
await run(
  'element itself opacity .5',
  svg + red + `<div style="opacity:.5;${G}backdrop-filter:url(#inv)"></div>`
);
// live change with no JS touching the glass
await run(
  'canvas behind red',
  svg +
    `<canvas id=c width=100 height=100 style="${G}"></canvas><div style="${G}backdrop-filter:url(#inv)"></div>`,
  () => {
    const g = c.getContext('2d');
    g.fillStyle = '#f00';
    g.fillRect(0, 0, 100, 100);
  }
);
await p.evaluate(() => {
  const g = c.getContext('2d');
  g.fillStyle = '#00f';
  g.fillRect(0, 0, 100, 100);
});
await p.waitForTimeout(100);
console.log('  same canvas repainted blue -> expect 255,255,0'.padEnd(62), await px(50, 50));
// feature detection
console.log(
  await p.evaluate(() => ({
    supports: CSS.supports('backdrop-filter', 'url(#a)'),
    drawElementImage: 'drawElementImage' in CanvasRenderingContext2D.prototype,
    texElementImage2D: 'texElementImage2D' in WebGLRenderingContext.prototype,
    texElementSubImage2D: 'texElementSubImage2D' in WebGLRenderingContext.prototype,
    captureElementImage: 'captureElementImage' in HTMLCanvasElement.prototype,
    drawable: 'drawable' in HTMLElement.prototype,
    content: 'content' in HTMLCanvasElement.prototype,
    restriction: typeof RestrictionTarget,
    crop: typeof CropTarget,
    gdm: !!navigator.mediaDevices?.getDisplayMedia,
    element: CSS.supports('background-image', 'element(#a)'),
    moz: CSS.supports('background-image', '-moz-element(#a)'),
  }))
);
// getDisplayMedia waits for a permission prompt that nobody answers here, so it is not called
// foreignObject
console.log(
  'foreignObject:',
  JSON.stringify(
    await p.evaluate(async () => {
      const mk = async (inner, read = true) => {
        const u =
          'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="800"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${inner}</div></foreignObject></svg>`
          );
        const t = performance.now();
        const i = new Image();
        i.src = u;
        await i.decode();
        const c = document.createElement('canvas');
        c.width = 1000;
        c.height = 800;
        const g = c.getContext('2d');
        g.drawImage(i, 0, 0);
        let r;
        try {
          r = [...g.getImageData(50, 50, 1, 1).data].join();
        } catch (e) {
          r = e.name;
        }
        return [r, +(performance.now() - t).toFixed(1)];
      };
      const out = {
        plain: await mk('<div style="width:100px;height:100px;background:#f00"/>'),
        httpImage: await mk('<img src="http://127.0.0.1:8931/x.svg" width="100" height="100"/>'),
        pageStylesheetClass: await mk('<div class="pageclass" style="width:100px;height:100px"/>'),
        iframe: await mk(
          '<iframe src="http://127.0.0.1:8931/frame" width="100" height="100" style="border:0"></iframe>'
        ),
        canvas: await mk('<canvas width="100" height="100" style="background:none"></canvas>'),
      };
      const rows = Array.from(
        { length: 500 },
        (_, i) =>
          `<p style="margin:0;font:14px sans-serif;color:#123">row ${i} <b>text</b> <span style="background:#ddd;border-radius:4px">chip</span></p>`
      ).join('');
      out.rows500a = await mk(rows);
      out.rows500b = await mk(rows + ' ');
      out.rows500c = await mk(rows + '  ');
      return out;
    })
  )
);
await b.close();
process.exit(0);
