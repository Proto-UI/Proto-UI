import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createProtoProgram } from '../src/frontend.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { loadSources } from './fixtures/web-hosts.mjs';
import { createResizableHandleDemo } from '../../../apps/www/src/content/docs/zh-cn/resizable-demo.shared.ts';

const { renderProtoStyleSheets } = await loadSources(
  `export { renderProtoStyleSheets } from './packages/cli/src/services/proto-style-css.ts';`
);
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const compiler = fileURLToPath(new URL('../', import.meta.url));
const repo = path.resolve(compiler, '../..');
const roles = ['root', 'panel', 'handle'];
const publicName = (r) => 'GlassResizable' + r[0].toUpperCase() + r.slice(1);

/** Link three real parts as one declaration graph. Keep the browser and its page off the network. */
async function compiledGlass() {
  const files = roles.map((r) =>
    path.join(repo, 'packages/prototypes/liquid-glass/src/resizable', r + '.proto.ts')
  );
  const program = createProtoProgram({ rootNames: files, currentDirectory: repo });
  const inputs = files.map((fileName, i) => {
    const result = produceComponentIR(program, {
      fileName,
      exportName: 'default',
      publicName: publicName(roles[i]),
    });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return { component: result.component, declarations: result.declarations };
  });
  const plan = await planMultiPartSharing(inputs, 'web-components', {
    pureFunctions: false,
    minUsers: 1,
  });
  const filesByName = new Map(plan.modules.map((m) => [m.fileName, m.text]));
  inputs.forEach(({ component }, i) =>
    filesByName.set(
      roles[i] + '.ts',
      emitWebComponents(component, { ...plan.parts[i], styleTokens: 'attribute' })
    )
  );
  const manifest = require('../package.json');
  const alias = Object.fromEntries(
    Object.entries(manifest.exports)
      .filter(([key, source]) => key.startsWith('./support/') && typeof source === 'string')
      .map(([key, source]) => ['@proto.ui/compiler' + key.slice(1), path.resolve(compiler, source)])
  );
  const result = await build({
    stdin: {
      contents: roles
        .map(
          (r) =>
            `import {${publicName(r)}} from 'glass:${r}.ts'; customElements.define('glass-${r}',${publicName(r)});`
        )
        .join('\n'),
      resolveDir: compiler,
    },
    target: 'es2022',
    bundle: true,
    format: 'iife',
    write: false,
    alias,
    plugins: [
      {
        name: 'checked-glass',
        setup(b) {
          b.onResolve({ filter: /^glass:/ }, ({ path: p }) => ({
            path: p.slice(6),
            namespace: 'glass',
          }));
          b.onResolve({ filter: /^\.\//, namespace: 'glass' }, ({ path: p }) => ({
            path: p.slice(2).endsWith('.ts') ? p.slice(2) : p.slice(2) + '.ts',
            namespace: 'glass',
          }));
          b.onLoad({ filter: /.*/, namespace: 'glass' }, ({ path: p }) => ({
            contents: filesByName.get(p),
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

test('authored Glass resize demo preserves adjacent sizes and its three handle treatments when compiled', async () => {
  const bundle = await compiledGlass();
  const browser = await chromium.launch({
    executablePath: process.env.PUI_CHROMIUM_EXECUTABLE || process.env.CHROME_PATH,
    chromiumSandbox: true,
    args: [
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-dev-shm-usage',
      '--no-pings',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  });
  try {
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
    const page = await context.newPage(),
      errors = [],
      requests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await context.route(/https?:/, (r) => {
      requests.push(r.request().url());
      return r.abort();
    });
    await page.setContent(
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'\"><main></main>"
    );
    await page.addScriptTag({ content: bundle });
    await page.evaluate((recipe) => {
      function render(n) {
        if (typeof n === 'string') return document.createTextNode(n);
        const el = document.createElement(
          n.kind === 'proto'
            ? 'glass-' + n.prototypeId.replace('liquid-glass-resizable-', '')
            : (n.tag ?? 'div')
        );
        Object.assign(el, n.props);
        if (n.className) {
          el.className = n.className;
          if (n.kind !== 'proto') el.setAttribute('data-pui-style', n.className);
        }
        for (const child of n.children ?? []) el.append(render(child));
        return el;
      }
      document.querySelector('main').append(render(recipe));
    }, createResizableHandleDemo('liquid-glass').root);
    const handles = page.getByRole('separator', { name: 'Resize panels' }),
      first = handles.first();
    const values = () =>
      handles.evaluateAll((el) => el.map((n) => Number(n.getAttribute('aria-valuenow'))));
    const painting = () =>
      handles.evaluateAll((es) =>
        es.map((e) =>
          [...e.querySelectorAll('[data-pui-style]')].map((n) =>
            n.getAttribute('data-pui-style').split(' ')
          )
        )
      );
    assert.deepEqual(await values(), [25, 50, 50]);
    const [regular, prominent, hairline] = await painting();
    assert.ok(
      regular.some((t) => t.includes('w-1') && t.includes('h-12') && t.includes('bg-foreground/60'))
    );
    assert.ok(prominent.some((t) => t.includes('bg-primary') && t.includes('h-12')));
    assert.equal(
      hairline.filter((t) => t.includes('hidden') && t.includes('pointer-events-none')).length,
      3
    );
    assert.equal(await page.getByText('Sidebar', { exact: true }).count(), 1);
    assert.equal(await page.getByText('Left', { exact: true }).count(), 1);
    await first.focus();
    await page.keyboard.press('ArrowRight');
    await page
      .getByRole('separator', { name: 'Resize panels' })
      .and(page.locator('[aria-valuenow="26"]'))
      .waitFor({ state: 'attached', timeout: 3000 });
    assert.deepEqual(await values(), [26, 49, 50]);
    await page.keyboard.press('ArrowLeft');
    await page
      .locator('[role=separator][aria-valuenow="25"]')
      .waitFor({ state: 'attached', timeout: 3000 });
    assert.deepEqual(await values(), [25, 50, 50]);
    // The surrounding document may size a flex row from its content instead of
    // specifying a height. The divider must still span the panels and take a
    // real pointer drag; an absolute decorative bar alone is not a hit surface.
    const sceneTokens = () =>
      page
        .locator('[data-pui-style]')
        .evaluateAll((nodes) => [
          ...new Set(
            nodes.flatMap((n) => n.getAttribute('data-pui-style').split(/\s+/)).filter(Boolean)
          ),
        ]);
    const tokens = await sceneTokens();
    await page.addStyleTag({ content: renderProtoStyleSheets(tokens).documentCss });
    const { x, y, width, height } = await first.boundingBox();
    assert.equal(width, 1);
    assert.ok(height > 16, 'the real divider spans its content-sized panel');
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + 24, y + height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(
      () => Number(document.querySelector('[role=separator]').getAttribute('aria-valuenow')) > 25
    );
    const [left, right, independent] = await values();
    assert.ok(left > 25 && right < 50);
    assert.ok(Math.abs(left + right - 75) < 1e-8);
    assert.equal(independent, 50);

    // Rotate only the second group, then drag its (horizontal) separator.
    await page
      .locator('glass-root')
      .nth(1)
      .evaluate((el) => {
        el.style.height = '160px';
        el.orientation = 'vertical';
      });
    const horizontal = page.locator('[role=separator][aria-orientation=horizontal]');
    await horizontal.waitFor({ state: 'attached', timeout: 3000 });
    // Build the same two-orientation utility set from the actual states.
    await page.addStyleTag({
      content: renderProtoStyleSheets([...new Set([...tokens, ...(await sceneTokens())])])
        .documentCss,
    });
    const box = await horizontal.boundingBox();
    assert.equal(box.height, 1);
    assert.ok(box.width > 16);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 16, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        Number(
          document
            .querySelector('[role=separator][aria-orientation=horizontal]')
            .getAttribute('aria-valuenow')
        ) > 50
    );
    const [stillLeft, stillRight, lower] = await values();
    assert.deepEqual([stillLeft, stillRight], [left, right]);
    assert.ok(lower > 50);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  } finally {
    await browser.close();
  }
});
