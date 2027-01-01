// Run at repository root. Optionally supply a checked-out baseline revision with the same direct paint API.
// Read one pixel to fence each WebGL draw. These figures include synchronization, not presentation.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright-core');
const { build } = require('esbuild');
const entry = 'packages/adapters/base/src/material/glass-program.ts';
// The shader, optics and positioning imports must come from the same revision as the entry.
const git = (args) => execFileSync('git', args, { encoding: 'utf8' });
const candidate = git(['rev-parse', '--show-toplevel']).trimEnd();
const requested = process.argv[2];
let baseline;
if (requested) {
  const sha = git(['rev-parse', '--verify', '--end-of-options', requested + '^{commit}']).trimEnd();
  for (const record of git(['worktree', 'list', '--porcelain', '-z']).split('\0\0')) {
    const fields = record.split('\0');
    if (fields.includes('HEAD ' + sha)) baseline = fields[0].slice('worktree '.length);
  }
  if (!baseline) throw new Error('Check out the baseline in a separate git worktree first: ' + sha);
  if (git(['-C', baseline, 'status', '--porcelain', '--untracked-files=normal']).length) {
    throw new Error('The baseline worktree is not clean: ' + sha);
  }
  console.log('baseline', sha);
}
async function bundle(root) {
  const { outputFiles } = await build({
    absWorkingDir: root,
    tsconfig: resolve(root, 'tsconfig.json'),
    entryPoints: [entry],
    bundle: true,
    write: false,
    globalName: 'glass',
    target: 'es2022',
  });
  return outputFiles[0].text;
}
const current = await bundle(candidate);
const previous = baseline ? await bundle(baseline) : undefined;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  const cases = [];
  for (const [label, density] of [
    ...(baseline ? [['baseline', 1]] : []),
    ['full', 1],
    ['balanced', 0.75],
    ['economy', 0.5],
  ]) {
    const page = await browser.newPage();
    await page.addScriptTag({ content: label === 'baseline' ? previous : current });
    const next = await page.evaluateHandle((density) => {
      const program = glass.acquireGlassProgram(document, () => {});
      if (!program.ready) throw new Error('WebGL2 is required');
      const scenes = [0, 1].map((phase) => {
        const pixels = new Uint8Array(640 * 400 * 4);
        for (let i = 0; i < pixels.length; i += 4) {
          pixels[i] = (i / 4 + phase * 101) % 256;
          pixels[i + 1] = Math.floor(i / 2560) % 256;
          pixels[i + 2] = 255 - pixels[i];
          pixels[i + 3] = 255;
        }
        return { width: 640, height: 400, pixels };
      });
      const sample = new Uint8Array(4);
      return (i) => {
        const frame = {
          source: scenes[i % 2],
          bounds: [0.125, 0.2, 0.75, 0.6],
          width: 240,
          height: 120,
          radius: 24,
          dpr: 2 * density,
          ratio: 2,
          density,
          variant: 'regular',
          scheme: 'light',
        };
        let pixels;
        const start = performance.now();
        program.render(frame, (canvas) => {
          pixels = canvas.width * canvas.height;
          const gl = canvas.getContext('webgl2');
          gl.readPixels(
            canvas.width / 2,
            canvas.height / 2,
            1,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            sample
          );
          if (gl.getError() !== gl.NO_ERROR || !sample[3]) throw new Error('paint failed');
        });
        return {
          ms: performance.now() - start,
          pixels,
          colour: sample.join(','),
          ...glass.inspectGlassProgram(document),
        };
      };
    }, density);
    cases.push({ label, next, times: [], colours: new Set() });
  }
  for (let i = 0; i < 40; i++) {
    for (const item of i % 2 ? cases.toReversed() : cases) {
      const paint = await item.next.evaluate((fn, i) => fn(i), i);
      if (paint.paints !== i + 1) throw new Error('revision dropped');
      item.last = paint;
      if (i >= 8) item.times.push(paint.ms);
      item.colours.add(paint.colour);
    }
  }
  console.log(browser.version());
  for (const { label, last, times, colours } of cases) {
    if (colours.size !== 2) throw new Error('stale frame');
    times.sort((a, b) => a - b);
    console.log({
      label,
      pixels: last.pixels,
      measured: times.length,
      p50: times[15],
      p95: times[30],
      blurs: last.blurs,
    });
  }
} finally {
  await browser.close();
}
