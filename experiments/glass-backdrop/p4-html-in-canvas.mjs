import { launch } from './lib.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 500, height: 400 }, deviceScaleFactor: 2 });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.setContent(
  `<!doctype html><style>body{margin:0}</style><div id=out drawable style="width:80px;height:80px;background:#f00"></div><canvas id=c content="drawable" width=800 height=600 style="width:400px;height:300px"><div id=app drawable style="width:400px;height:300px;background:#0f0"><p>hello</p><div id=glass drawable style="position:absolute;left:20px;top:20px;width:100px;height:60px;background:#00f"></div></div></canvas>`
);
console.log(
  JSON.stringify(
    await p.evaluate(async () => {
      const g = c.getContext('2d');
      const t = async (n, f) => {
        try {
          const r = await f();
          return [n, r ?? 'ok'];
        } catch (e) {
          return [n, e.name + ': ' + e.message];
        }
      };
      const paint = () =>
        new Promise((r, j) => {
          c.onpaint = (e) => r(e.changedElements?.length ?? 'painted');
          c.requestPaint();
          setTimeout(() => j(new Error('no paint event')), 1500);
        });
      const at = (x, y) => [...g.getImageData(x, y, 1, 1).data].join();
      const res = [];
      res.push(await t('paint event', paint));
      for (const [n, e] of [
        ['app inside canvas', app],
        ['element outside canvas', out],
        ['document.body', document.body],
      ]) {
        res.push(
          await t('draw ' + n, async () => {
            let r;
            await new Promise((ok, no) => {
              c.onpaint = () => {
                try {
                  g.clearRect(0, 0, 800, 600);
                  g.drawElementImage(e, 0, 0);
                  r = { bg: at(700, 500), underGlass: at(100, 100) };
                  ok();
                } catch (x) {
                  no(x);
                }
              };
              c.requestPaint();
              setTimeout(() => no(new Error('timeout')), 1500);
            });
            return r;
          })
        );
      }
      return res;
    }),
    null,
    1
  )
);
await b.close();
