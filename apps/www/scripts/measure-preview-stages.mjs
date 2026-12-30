// Writes how tall each Liquid Glass demo is, so that a page can give its stage that height before the
// demo loads. Start the dev site first: `node scripts/measure-preview-stages.mjs [origin] [page…]`.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = process.argv[2] ?? 'http://127.0.0.1:4321';
const root = new URL('../src/', import.meta.url);
const file = new URL('components/PrototypePreviewer/preview-stage-heights.json', root);
const pages = process.argv.slice(3);
if (!pages.length)
  for (const name of readdirSync(new URL('content/docs/en/ui-libraries/liquid-glass/', root)))
    if (name.endsWith('.mdx')) pages.push(name.slice(0, -4));

const heights = JSON.parse(readFileSync(file, 'utf8'));
const late = [];
const browser = await chromium.launch({
  executablePath: process.env.PUI_CHROMIUM_EXECUTABLE,
});
const WIDTHS = [390, 1280];
const queue = pages.flatMap((name) => WIDTHS.map((width, index) => ({ name, width, index })));

async function measure({ name, width, index }) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.goto(`${origin}/en/ui-libraries/liquid-glass/${name}/`, {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  for (const preview of await page.locator('.proto-previewer').all()) {
    const id = await preview.evaluate((node) => node.dataset.demoId || node.dataset.prototypeId);
    await preview.scrollIntoViewIfNeeded();
    const mount = preview.locator('[data-material-mount]').first();
    const loaded = await mount.waitFor({ timeout: 60_000 }).then(
      () => true,
      () => false
    );
    if (!loaded) {
      late.push(`${name} ${id} ${width}`);
      continue;
    }
    await page.waitForTimeout(400);
    const rem = await mount.evaluate((node) => Math.ceil(node.getBoundingClientRect().height / 16));
    (heights[id] ??= [0, 0])[index] = rem;
  }
  await page.close();
}
const worker = async () => {
  for (let job; (job = queue.shift()); )
    await measure(job).catch((error) => late.push(`${job.name} ${job.width}: ${error.message}`));
};
await Promise.all([worker(), worker(), worker()]);
await browser.close();

// The stage of a control is 15rem tall. Smaller demos need no entry.
const tall = Object.entries(heights).filter(([, sizes]) => Math.max(...sizes) > 15);
writeFileSync(file, `${JSON.stringify(Object.fromEntries(tall.sort()), null, 2)}\n`);
console.log(`${tall.length} tall demos`);
if (late.length) {
  console.error(`Not measured:\n${late.join('\n')}`);
  process.exitCode = 1;
}
