// fidelity: backdrop-filter url() with a displacement map we generate, vs the same map evaluated in JS over the screenshot of the bare scene
import { launch, out } from './lib.mjs';
import fs from 'fs';
const b = await launch();
for (const dpr of [1, 2, 3]) {
  const p = await b.newPage({ viewport: { width: 390, height: 600 }, deviceScaleFactor: dpr });
  await p.setContent(
    `<style>body{margin:0}</style><canvas id=c style="position:absolute;left:0;top:0;width:390px;height:600px"></canvas><svg width=0 height=0 style="position:absolute"><defs id=d></defs></svg><div id=g style="position:absolute;left:75px;top:220px;width:240px;height:120px"></div>`
  );
  await p.evaluate(
    ({ dpr }) => {
      const c = document.getElementById('c');
      c.width = 390 * dpr;
      c.height = 600 * dpr;
      const x = c.getContext('2d');
      x.scale(dpr, dpr);
      const col = ['#e62938', '#fac71a', '#1a9e5c', '#1a5ceb'];
      for (let r = 0; r < 30; r++)
        for (let q = 0; q < 20; q++) {
          x.fillStyle = (r + q) % 2 ? col[q % 4] : '#fff';
          x.fillRect(q * 20, r * 20, 20, 20);
        }
      x.fillStyle = '#000';
      for (let y = 0; y < 600; y += 40) x.fillRect(0, y, 390, 1);
    },
    { dpr }
  );
  const shot = (n) => p.screenshot({ path: `${out}/p1-${n}-${dpr}.png` });
  await shot('scene');
  await p.evaluate(
    ({ dpr }) => {
      // mirrored inward: within band B of an edge, sample from D px further inside
      const W = 240 * dpr,
        H = 120 * dpr,
        B = 20,
        M = 40;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const x = c.getContext('2d');
      const im = x.createImageData(W, H);
      const e = (p, L) =>
        p < B ? M * (1 - p / B) ** 2 : p > L - B ? -M * (1 - (L - p) / B) ** 2 : 0;
      for (let j = 0; j < H; j++)
        for (let i = 0; i < W; i++) {
          const k = 4 * (j * W + i);
          const X = (i + 0.5) / dpr,
            Y = (j + 0.5) / dpr;
          im.data[k] = Math.round(255 * (0.5 + e(X, 240) / (2 * M)));
          im.data[k + 1] = Math.round(255 * (0.5 + e(Y, 120) / (2 * M)));
          im.data[k + 2] = 128;
          im.data[k + 3] = 255;
        }
      x.putImageData(im, 0, 0);
      const url = c.toDataURL();
      document.getElementById('d').innerHTML =
        `<filter id=f x=0 y=0 width=1 height=1 color-interpolation-filters=sRGB><feImage href="${url}" x=0 y=0 width=240 height=120 result=m preserveAspectRatio=none /><feDisplacementMap in=SourceGraphic in2=m scale=${2 * M} xChannelSelector=R yChannelSelector=G /></filter>`;
      document.getElementById('g').style.backdropFilter = 'url(#f)';
    },
    { dpr }
  );
  await p.waitForTimeout(300);
  await shot('lens');
  // zero map: is identity exact?  and out-of-box sampling
  await p.evaluate(() => {
    const M = 40;
    document.getElementById('d').innerHTML =
      `<filter id=f2 x=0 y=0 width=1 height=1 color-interpolation-filters=sRGB><feFlood flood-color="rgb(0,128,128)" result=m /><feDisplacementMap in=SourceGraphic in2=m scale=${2 * M} xChannelSelector=R yChannelSelector=G /></filter>`;
    document.getElementById('g').style.backdropFilter = 'url(#f2)';
  });
  await p.waitForTimeout(300);
  await shot('outside');
  await p.close();
}
await b.close();
