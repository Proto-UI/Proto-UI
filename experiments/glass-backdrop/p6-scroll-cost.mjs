// relative cost while the page scrolls behind fixed glass, CPU rasteriser (SwiftShader): not a device number
import { launch } from './lib.mjs';
const b = await launch();
for (const [mode, n] of [
  ['none', 0],
  ['cssblur', 6],
  ['ours', 1],
  ['ours', 6],
  ['ours', 12],
]) {
  const p = await b.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 2 });
  await p.setContent(
    `<!doctype html><style>body{margin:0}</style>` +
      Array.from(
        { length: 300 },
        (_, i) =>
          `<p style="margin:0;font:16px sans-serif;background:hsl(${i * 37} 70% 70%)">row ${i} lorem ipsum dolor sit amet</p>`
      ).join('')
  );
  const r = await p.evaluate(
    async ({ mode, n }) => {
      const W = 240,
        H = 56,
        mk = () => {
          const c = document.createElement('canvas');
          c.width = W * 2;
          c.height = H * 2;
          const x = c.getContext('2d');
          x.fillStyle = 'rgb(140,120,0)';
          x.fillRect(0, 0, W * 2, H * 2);
          return c.toDataURL();
        };
      const u = mk(),
        im = (r) =>
          `<feImage href="${u}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" result="${r}"/>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="f" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="2" result="b1"/><feGaussianBlur in="SourceGraphic" stdDeviation="8" result="b2"/>${im('k')}<feComposite in="b2" in2="k" operator="in" result="e"/><feComposite in="e" in2="b1" operator="over" result="v"/>${im('a')}<feDisplacementMap in="v" in2="a" scale="120" xChannelSelector="R" yChannelSelector="G" result="o"/>${im('ff')}<feDisplacementMap in="o" in2="ff" scale="1" xChannelSelector="R" yChannelSelector="G"/><feColorMatrix values=".5 0 0 0 .45 0 .5 0 0 .45 0 0 .5 0 .45 0 0 0 1 0"/></filter></svg>`;
      for (let i = 0; i < n; i++) {
        const d = document.createElement('div');
        d.style.cssText = `position:fixed;border-radius:28px;width:${W}px;height:${H}px;left:${20 + (i % 3) * 320}px;top:${40 + Math.floor(i / 3) * 150}px;backdrop-filter:${mode == 'cssblur' ? 'blur(8px)' : `url("data:image/svg+xml,${encodeURIComponent(svg)}#f")`}`;
        document.body.append(d);
      }
      await new Promise((r) => setTimeout(r, 500));
      const t = [];
      let y = 0,
        l = performance.now();
      for (let i = 0; i < 90; i++) {
        await new Promise(requestAnimationFrame);
        const q = performance.now();
        t.push(q - l);
        l = q;
        scrollTo(0, (y += 7));
      }
      t.splice(0, 10);
      t.sort((a, b) => a - b);
      return { median: +t[40].toFixed(1), p95: +t[76].toFixed(1) };
    },
    { mode, n }
  );
  console.log(mode, n, JSON.stringify(r));
  await p.close();
}
await b.close();
