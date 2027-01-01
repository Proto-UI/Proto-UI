// 在已安装依赖的独立工作树中运行。生成器会更新官网样式与 CLI 示例。
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { hostname } from 'node:os';
import { fileURLToPath } from 'node:url';
import { startStrictPreview } from '../../apps/www/scripts/search-production-preview.mjs';

const site = new URL('../../apps/www/', import.meta.url);
const repeats = Number(process.argv[2] ?? 5);
assert.ok(Number.isSafeInteger(repeats) && repeats > 0);
const report = (data) => console.log('[website-benchmark]', JSON.stringify(data));
report({
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: site, encoding: 'utf8' }).trim(),
  host: hostname(),
  node: process.version,
  repeats,
});

// 与 apps-www 的 build 和 check 共用一次生成结果，分别记录各阶段的进程墙钟时间。
function run(stage, ...args) {
  const start = performance.now();
  const result = spawnSync(process.execPath, args, { cwd: site, stdio: 'inherit' });
  report({ stage, args, ms: performance.now() - start, status: result.status, signal: result.signal });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = 1;
  return result.status === 0;
}

async function measurePreview() {
  const { chromium } = createRequire(new URL('package.json', site))('playwright-core');
  const port = 4391;
  const url = `http://127.0.0.1:${port}/en/ui-libraries/base/button/`;
  const preview = await startStrictPreview({ root: fileURLToPath(site), port });
  try {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    try {
      const samples = [];
      for (let i = 0; i < repeats; i++) {
        const context = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
        try {
          const page = await context.newPage();
          page.on('pageerror', (error) => console.error(error));
          page.on('console', (message) => {
            if (message.type() === 'error') console.error(message.text());
          });
          await page.addInitScript(() => {
            document.addEventListener(
              'previewer:mounted',
              (event) => {
                if (event.target.dataset.demoId !== 'demo-base-button') return;
                window.baseButtonMount ??= {
                  runtime: event.detail.runtime,
                  mountedMs: performance.now(),
                  responseStartMs: performance.getEntriesByType('navigation')[0].responseStart,
                };
              },
              true
            );
          });
          const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
          assert.equal(response?.status(), 200);
          try {
            const mount = await page.waitForFunction(() => window.baseButtonMount);
            const sample = await mount.jsonValue();
            assert.equal(sample.runtime, 'wc');
            samples.push(sample);
          } catch (error) {
            const demo = page.locator('[data-demo-id="demo-base-button"]');
            const details = await demo.evaluateAll((roots) =>
              roots.map((root) => ({ ...root.dataset, text: root.innerText.slice(0, 200) }))
            );
            console.error(details);
            throw error;
          }
        } finally {
          await context.close();
        }
      }
      report({ stage: 'preview', url, chromium: browser.version(), samples });
    } finally {
      await browser.close();
    }
  } finally {
    await preview.stop();
  }
}

if (process.argv.includes('--preview-only')) {
  await measurePreview();
} else if (
  run('style', 'scripts/generate-cli-init-docs.mjs', '--website-styles') &&
  run('tokens', 'scripts/generate-website-prototype-tokens.mjs')
) {
  const cssBytes = statSync(new URL('src/styles/proto-ui-tokens.generated.css', site)).size;
  assert.ok(cssBytes > 0);
  report({ cssBytes });
  const astro = 'node_modules/astro/astro.js';
  if (run('build', astro, 'build') && run('sitemap', 'scripts/clean-sitemap.mjs')) {
    try {
      await measurePreview();
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    }
  }
  run('check', astro, 'check');
}
