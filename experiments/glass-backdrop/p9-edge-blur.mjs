import { launch } from './lib.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 400, height: 300 } });
// in the box red, outside (x<100) blue. blur 10, read at x=100+2
for (const [n, h] of [
  ['no filter', ''],
  [
    'blur layer = shape',
    '<div style="position:absolute;left:100px;top:50px;width:200px;height:200px;backdrop-filter:url(#b)"></div>',
  ],
  [
    'blur layer = shape + 40, clip-path to shape',
    '<div style="position:absolute;left:60px;top:10px;width:280px;height:280px;clip-path:inset(40px round 24px);backdrop-filter:url(#b)"></div>',
  ],
  ['control: element filter over a copy (true blur)', 'C'],
]) {
  const sc =
    '<div style="position:absolute;inset:0;background:#00f"></div><div style="position:absolute;left:100px;top:50px;width:200px;height:200px;background:#f00"></div>';
  await p.setContent(
    '<body style="margin:0"><svg width=0 height=0 style="position:absolute"><filter id=b x=0 y=0 width=1 height=1 color-interpolation-filters=sRGB><feGaussianBlur stdDeviation=10 /></filter></svg>' +
      (h == 'C' ? `<div style="position:absolute;inset:0;filter:url(#b)">${sc}</div>` : sc + h)
  );
  await p.waitForTimeout(300);
  const u = (await p.screenshot()).toString('base64');
  console.log(
    n.padEnd(48),
    await p.evaluate(async (u) => {
      const i = new Image();
      i.src = 'data:image/png;base64,' + u;
      await i.decode();
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 300;
      const g = c.getContext('2d');
      g.drawImage(i, 0, 0);
      return [98, 102, 110, 120, 140]
        .map((x) => x + ':' + [...g.getImageData(x, 150, 1, 1).data].slice(0, 3))
        .join('  ');
    }, u)
  );
}
await b.close();
