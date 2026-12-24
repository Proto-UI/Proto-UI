// precision: neutral offset compensated, and coarse+fine cascade (two maps => ~16 bit)
import { launch, out } from './lib.mjs';
const b = await launch();
for (const dpr of [2, 3]) {
  const p = await b.newPage({ viewport: { width: 390, height: 600 }, deviceScaleFactor: dpr });
  await p.setContent(
    `<style>body{margin:0}</style><canvas id=c style="position:absolute;left:0;top:0;width:390px;height:600px"></canvas><div id=g style="position:absolute;left:75px;top:220px;width:240px;height:120px"></div>`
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
    },
    { dpr }
  );
  const set = async (kind) => {
    await p.evaluate(
      ({ kind, dpr }) => {
        const M = 60,
          B = 24,
          W = 240 * dpr,
          H = 120 * dpr,
          S = 120;
        const mk = (f) => {
          const c = document.createElement('canvas');
          c.width = W;
          c.height = H;
          const x = c.getContext('2d'),
            im = x.createImageData(W, H);
          for (let j = 0; j < H; j++)
            for (let i = 0; i < W; i++)
              f((i + 0.5) / dpr, (j + 0.5) / dpr, im.data, 4 * (j * W + i));
          x.putImageData(im, 0, 0);
          return c.toDataURL();
        };
        const e = (p, L) =>
          p < B ? M * (1 - p / B) ** 2 : p > L - B ? -M * (1 - (L - p) / B) ** 2 : 0;
        const co = (v) => Math.round(255 * (0.5 + v / S)),
          cv = (k) => (k / 255 - 0.5) * S,
          F = 1;
        const a = mk((X, Y, a, k) => {
          a[k] = co(e(X, 240));
          a[k + 1] = co(e(Y, 120));
          a[k + 3] = 255;
        });
        const f = mk((X, Y, a, k) => {
          const q = (v) => Math.round(255 * (0.5 + (v - cv(co(v))) / F));
          a[k] = q(e(X, 240));
          a[k + 1] = q(e(Y, 120));
          a[k + 3] = 255;
        });
        const img = (u, r) =>
          `<feImage href="${u}" x="0" y="0" width="240" height="120" preserveAspectRatio="none" result="${r}"/>`;
        const D = (i, m, s, r) =>
          `<feDisplacementMap in="${i}" in2="${m}" scale="${s}" xChannelSelector="R" yChannelSelector="G" result="${r}"/>`;
        const blur = '<feGaussianBlur in="SourceGraphic" stdDeviation="2" result="b"/>';
        const body =
          kind == 'blur'
            ? blur
            : kind == 'one'
              ? blur + img(a, 'a') + D('b', 'a', S, 'o')
              : blur + img(a, 'a') + img(f, 'f') + D('b', 'a', S, 'o') + D('o', 'f', F, 'z');
        const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="f" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${body}</filter></svg>`;
        document.getElementById('g').style.backdropFilter =
          `url("data:image/svg+xml,${encodeURIComponent(svg)}#f")`;
      },
      { kind, dpr }
    );
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${out}/p5-${kind}-${dpr}.png` });
  };
  for (const k of ['blur', 'one', 'two']) await set(k);
  await p.close();
}
await b.close();
