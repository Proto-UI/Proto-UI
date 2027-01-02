import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const family = process.env.PUI_FAMILY_TREE,
  temp = process.env.PUI_PROOF_DIR,
  shared = process.env.PUI_EDITOR_TREE;
assert(family && temp && shared, 'Set PUI_FAMILY_TREE, PUI_EDITOR_TREE and PUI_PROOF_DIR.');
const req = createRequire(path.join(family, 'apps/www/package.json')),
  { build } = req('esbuild'),
  { chromium } = req('playwright-core');
const source = path.join(
    shared,
    'apps/www/src/components/PrototypePreviewer/checked-style-editor.ts'
  ),
  dom = 'http://127.0.0.1:41029';
const fixture = JSON.parse(await readFile(path.join(temp, 'resizable-style-input.json'), 'utf8'));
const built = await build({
  entryPoints: { editor: source },
  absWorkingDir: shared,
  outdir: path.join(temp, 'virtual-editor-only'),
  write: false,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  splitting: true,
  metafile: true,
  tsconfig: path.join(shared, 'tsconfig.json'),
  alias: { '@proto.ui/compiler/browser': path.join(shared, 'packages/compiler/src/browser.ts') },
});
const files = new Map(built.outputFiles.map((f) => ['/' + path.basename(f.path), f.contents]));
const requests = [],
  blocked = [],
  errors = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  chromiumSandbox: true,
  args: ['--disable-dev-shm-usage', '--disable-background-networking'],
});
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== dom) {
      blocked.push(u.origin);
      return route.abort();
    }
    if (u.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Checked Resizable fixture</title><script type="module">import {createCheckedStyleEditor} from "/editor.js"; window.makeEditor=createCheckedStyleEditor</script>',
      });
    if (!files.has(u.pathname)) return route.fulfill({ status: 404, body: 'no such source' });
    requests.push(u.pathname);
    return route.fulfill({
      contentType: 'text/javascript',
      body: Buffer.from(files.get(u.pathname)),
    });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(dom);
  await page.waitForFunction(() => !!window.makeEditor);
  const before = [...requests];
  const result = await page.evaluate(async ({ batch, field }) => {
    const baseline = JSON.stringify(batch);
    const inputs = batch.map((x) => ({ ...x, declarations: new Map(x.declarations) }));
    const editor = window.makeEditor(inputs, 'web-components', field);
    const run = async (fn) => {
      const r = await fn();
      if (r.kind !== 'ready') throw Error('unexpected result ' + r.kind + ': ' + String(r.error));
      return r.publication;
    };
    const first = await run(() => editor.reset());
    const edited = await run(() => editor.apply('font-mono'));
    const lease = editor.preparePreview(edited);
    const valid = editor.canPublishPreview(lease);
    const bad = await editor.apply('unregistered-token');
    const stale = editor.canPublishPreview(lease);
    const last = editor.lastGood() === edited;
    const reset = await run(() => editor.reset());
    let same = JSON.stringify(reset.output) === JSON.stringify(first.output),
      others =
        JSON.stringify(first.output.parts.slice(1)) ===
          JSON.stringify(edited.output.parts.slice(1)) &&
        JSON.stringify(first.output.modules) === JSON.stringify(edited.output.modules),
      exact =
        edited.output.parts[0].code.replaceAll('font-mono', 'font-sans') ===
          first.output.parts[0].code &&
        edited.output.parts[0].code.includes('font-mono') &&
        !edited.output.parts[0].code.includes('font-sans');
    editor.dispose();
    return {
      first: first.output,
      edited: edited.output,
      verified: {
        valid,
        stale,
        last,
        same,
        others,
        exact,
        denied: bad.kind,
        sameBatch: baseline === JSON.stringify(batch),
      },
    };
  }, fixture);
  const { verified } = result;
  assert.deepEqual(verified, {
    valid: true,
    stale: false,
    last: true,
    same: true,
    others: true,
    exact: true,
    denied: 'rejected',
    sameBatch: true,
  });
  assert.equal(result.first.parts.length, 3);
  assert.ok(result.first.modules.length > 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  for (const r of before) assert.ok(!/^\/(react|gpui|vue2|vue3|web-components|flutter)-/.test(r));
  const targetNames = requests.filter((r) =>
    /^\/(react|gpui|vue2|vue3|web-components|flutter)-/.test(r)
  );
  assert.ok(targetNames.some((p) => p.startsWith('/web-components-')));
  assert.ok(targetNames.every((p) => p.startsWith('/web-components-')));
  for (const [name, output] of [
    ['original', result.first],
    ['edited', result.edited],
  ])
    await writeFile(path.join(temp, 'resizable-' + name + '.json'), JSON.stringify(output));
  console.log(
    JSON.stringify({
      verified,
      preloads: before,
      selectedTargets: targetNames,
      parts: result.first.parts.length,
      shared: result.first.modules.length,
      errors,
      external: blocked,
    })
  );
} finally {
  await browser.close();
}
