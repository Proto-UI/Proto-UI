// What does the glass layer paint once an ancestor takes its backdrop away?
import { launch } from './lib.mjs';

const plate = 'rgb(0,255,0)';
const invert = '<feColorMatrix values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/>';
const chain = {
  plain: invert,
  // The opaque plate lies under the backdrop, so an empty backdrop leaves the plate.
  plate: `<feFlood flood-color="${plate}" result="p"/><feMerge><feMergeNode in="p"/><feMergeNode in="g"/></feMerge>`,
};
const filter = (id) =>
  `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${
    id === 'plain' ? invert : invert.replace('/>', ' in="SourceGraphic" result="g"/>') + chain.plate
  }</filter>`;
const box = 'position:absolute;left:0;top:0;width:100px;height:100px;';
const scene = (id, ancestor = '') => `<!doctype html><body style="margin:0">
  <style>.glass{${box}isolation:isolate}.glass::before{content:"";position:absolute;inset:0;z-index:-1;backdrop-filter:url(#${id})}</style>
  <svg width="0" height="0" style="position:absolute">${filter(id)}</svg>
  <div style="${box}background:#f00"></div><div id="a" style="${box}${ancestor}"><div class="glass"></div></div>`;

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 200, height: 150 } });
const pixel = async () => {
  const url = (await page.screenshot()).toString('base64');
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 150;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(50, 50, 1, 1).data].slice(0, 3).join();
  }, url);
};
console.log(
  'red backdrop; glass inverts it to 0,255,255; the plate is 0,255,0; see-through is 255,0,0'
);
for (const id of ['plain', 'plate'])
  for (const ancestor of [
    '',
    'opacity:.99',
    'opacity:.5',
    'filter:brightness(1)',
    'mask-image:linear-gradient(#000,#000)',
    'will-change:opacity',
    'mix-blend-mode:multiply',
    'backdrop-filter:blur(1px)',
    'clip-path:inset(0)',
  ]) {
    await page.setContent(scene(id, ancestor));
    await page.waitForTimeout(150);
    console.log(id.padEnd(6), (ancestor || 'no ancestor effect').padEnd(40), await pixel());
  }
for (const id of ['plain', 'plate']) {
  await page.setContent(scene(id));
  await page.waitForTimeout(150);
  const seen = [await pixel()];
  await page.evaluate(() => {
    const animation = document
      .getElementById('a')
      .animate([{ opacity: 1 }, { opacity: 0.8 }], { duration: 1000, fill: 'both' });
    animation.pause();
    window.step = (time) => (animation.currentTime = time);
    window.end = () => animation.cancel();
  });
  for (const time of [0, 1, 500, 1000]) {
    await page.evaluate((value) => window.step(value), time);
    await page.waitForTimeout(100);
    seen.push(await pixel());
  }
  await page.evaluate(() => window.end());
  await page.waitForTimeout(100);
  seen.push(await pixel());
  console.log(
    id,
    'before, 0 ms, 1 ms, 500 ms, 1000 ms of a fade to .8, cancelled:',
    seen.join('  ')
  );
}
await page.setContent(scene('plate').replace('<div style="' + box + 'background:#f00"></div>', ''));
await page.waitForTimeout(150);
console.log('page without any background: white inverts to 0,0,0:', await pixel());
await browser.close();
