// full stage chain, 60pt shift: blur (two radii mixed by depth mask) -> displace -> colour transform; compared against JS evaluation of the same stages
import { launch, out } from './lib.mjs';
const b = await launch();
for (const dpr of [2, 3]) {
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
  await p.screenshot({ path: `${out}/p2-scene-${dpr}.png` });
  const set = async (body, name) => {
    await p.evaluate(
      ({ body, dpr }) => {
        const M = 60,
          B = 24,
          W = 240 * dpr,
          H = 120 * dpr;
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
        window.map ??= mk((X, Y, a, k) => {
          a[k] = Math.round(255 * (0.5 + e(X, 240) / (2 * M)));
          a[k + 1] = Math.round(255 * (0.5 + e(Y, 120) / (2 * M)));
          a[k + 2] = 128;
          a[k + 3] = 255;
        });
        // depth mask in alpha: 1 at the edge, 0 in the middle
        window.mask ??= mk((X, Y, a, k) => {
          const d = Math.min(X, 240 - X, Y, 120 - Y);
          a[k] = a[k + 1] = a[k + 2] = 255;
          a[k + 3] = Math.round(255 * Math.max(0, 1 - d / 40));
        });
        const img = (u, r) =>
          `<feImage href="${u}" x="0" y="0" width="240" height="120" preserveAspectRatio="none" result="${r}"/>`;
        const id = 'f' + Math.random().toString(36).slice(2);
        document.getElementById('d').innerHTML =
          `<filter id=${id} x=0 y=0 width=1 height=1 color-interpolation-filters=sRGB>${body.replace('$MAP', img(map, 'm')).replace('$MASK', img(mask, 'k'))}</filter>`;
        document.getElementById('g').style.backdropFilter = `url(#${id})`;
      },
      { body, dpr }
    );
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${out}/p2-${name}-${dpr}.png` });
  };
  const D =
    '<feDisplacementMap in=$I in2=m scale=120 xChannelSelector=R yChannelSelector=G result=o />';
  await set('$MAP' + D.replace('$I', 'SourceGraphic'), 'shift60');
  await set(
    '<feGaussianBlur in=SourceGraphic stdDeviation=2 edgeMode=duplicate result=b1 />',
    'blur2'
  );
  await set(
    '<feGaussianBlur in=SourceGraphic stdDeviation=8 edgeMode=duplicate result=b2 />',
    'blur8'
  );
  const mix =
    '<feGaussianBlur in=SourceGraphic stdDeviation=2 result=b1 /><feGaussianBlur in=SourceGraphic stdDeviation=8 result=b2 />$MASK<feComposite in=b2 in2=k operator=in result=e /><feComposite in=e in2=b1 operator=over result=v />';
  await set(mix, 'mix');
  await set('$MAP' + mix + D.replace('$I', 'v'), 'mixshift');
  await set(
    '$MAP' +
      mix +
      D.replace('$I', 'v') +
      '<feColorMatrix in=o type=matrix values="0.5 0 0 0 0.45  0 0.5 0 0 0.45  0 0 0.5 0 0.45  0 0 0 1 0" />',
    'all'
  );
  await p.close();
}
await b.close();
