import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const {
  PUI_FAMILY_TREE: family,
  PUI_EDITOR_TREE: shared,
  PUI_PROOF_DIR: temp,
  CHROME_PATH: chrome,
} = process.env;
assert(
  family && shared && temp && chrome,
  'Set PUI_FAMILY_TREE, PUI_EDITOR_TREE, PUI_PROOF_DIR and CHROME_PATH.'
);
const deps = createRequire(path.join(family, 'apps/www/package.json'));
const build = deps('esbuild').build,
  chromium = deps('playwright-core').chromium;
const twRoot = path.dirname(deps.resolve('tailwindcss/package.json'));
const { compile } = await import(pathToFileURL(path.join(twRoot, 'dist/lib.mjs')));
const compiler = path.join(shared, 'packages/compiler');
const exports = JSON.parse(await readFile(path.join(compiler, 'package.json'))).exports;
const alias = Object.fromEntries(
  Object.entries(exports)
    .filter(([id, f]) => id.startsWith('./support/') && typeof f === 'string')
    .map(([id, f]) => ['@proto.ui/compiler/' + id.slice(2), path.join(compiler, f)])
);
const pack = await build({
  entryPoints: {
    editor: path.join(shared, 'apps/www/src/components/PrototypePreviewer/checked-style-editor.ts'),
  },
  alias: { '@proto.ui/compiler/browser': path.join(compiler, 'src/browser.ts') },
  absWorkingDir: shared,
  outdir: path.join(temp, 'in-memory'),
  write: false,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  splitting: true,
  tsconfig: path.join(shared, 'tsconfig.json'),
});
const files = new Map(
  pack.outputFiles.map((f) => [
    '/' + path.basename(f.path),
    ['text/javascript', Buffer.from(f.contents)],
  ])
);
const fixture = JSON.parse(await readFile(path.join(temp, 'resizable-style-input.json'), 'utf8'));
const tw = await readFile(path.join(twRoot, 'index.css'), 'utf8'),
  theme = await compile(
    (await readFile(path.join(family, 'apps/www/src/styles/tailwindcss.css'), 'utf8')).replace(
      "@import 'tailwindcss';",
      tw
    )
  );
const tokens = new Set(['font-mono']);
function collect(o) {
  if (!o || typeof o !== 'object') return;
  if (o.kind === 'tokens') for (const t of o.values) tokens.add(t);
  for (const v of Object.values(o)) collect(v);
}
collect(fixture.batch);
const css = theme.build([...tokens]);
files.set('/reviewed/theme.css', ['text/css', css]);
const tag = (id) => 'demo-resizable-' + id;
const selectors = { root: tag('root'), handle: '[role=separator]' };
const known = {};
for (const variant of ['original', 'edited']) {
  const output = JSON.parse(
    await readFile(path.join(temp, 'resizable-' + variant + '.json'), 'utf8')
  );
  assert.equal(output.parts.length, 3);
  const dir = await mkdtemp(path.join(temp, 'static-review-'));
  const register = [];
  for (const m of output.modules) {
    assert.equal(path.basename(m.fileName), m.fileName);
    await writeFile(path.join(dir, m.fileName), m.text);
  }
  for (const [i, n] of ['Root', 'Panel', 'Handle'].entries()) {
    const id = 'DuostrapResizable' + n;
    await writeFile(path.join(dir, n + '.ts'), output.parts[i].code);
    register.push(
      'import {' +
        id +
        "} from './" +
        n +
        "';customElements.define('" +
        tag(n.toLowerCase()) +
        "'," +
        id +
        ');'
    );
  }
  const out = await build({
    stdin: { contents: register.join('\n'), resolveDir: dir },
    alias,
    bundle: true,
    format: 'iife',
    write: false,
    platform: 'browser',
    tsconfig: path.join(family, 'tsconfig.json'),
  });
  files.set('/reviewed/' + variant + '.js', ['text/javascript', out.outputFiles[0].text]);
  files.set('/reviewed/' + variant, [
    'text/html',
    '<!doctype html><meta charset=utf-8><link rel="stylesheet" href="/reviewed/theme.css"><main style="padding:8px;height:72px"></main><script src="/reviewed/' +
      variant +
      '.js"></script><script src="/reviewed/mount.js"></script>',
  ]);
  known[createHash('sha256').update(JSON.stringify(output)).digest('hex')] = variant;
}
files.set('/reviewed/mount.js', [
  'text/javascript',
  [
    "const root=document.createElement('demo-resizable-root');const panel=i=>{const p=document.createElement('demo-resizable-panel');p.setProps({index:i});return p};",
    "const a=panel(0),b=panel(1),h=document.createElement('demo-resizable-handle');root.setProps({defaultSizes:[25,75]});h.setProps({index:0,withHandle:true});a.textContent='Build log';b.textContent='Preview 012345';root.append(a,h,b);document.querySelector('main').append(root);",
  ].join(''),
]);
files.set('/', [
  'text/html',
  '<!doctype html><meta charset=utf-8><style>body{margin:16px;font:14px system-ui;color:#222} label,button{margin-right:8px} output{font-size:12px;color:#555} iframe[hidden]{display:none} iframe{display:block;width:680px;height:100px;margin-top:10px;border:1px solid #bbb}</style><label>Font <select id="style"><option>font-sans</option><option>font-mono</option></select></label> <button id="reset">Reset</button><output id="status"></output><main></main><script type="module">import {createCheckedStyleEditor} from "/editor.js";window.makeEditor=createCheckedStyleEditor;</script>',
]);
const browser = await chromium.launch({
  executablePath: chrome,
  chromiumSandbox: true,
  args: ['--disable-dev-shm-usage', '--disable-background-networking'],
});
try {
  const host = 'http://127.0.0.1:41029',
    requests = [],
    blocked = [],
    errors = [];
  const ctx = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 748, height: 170 },
  });
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url()),
      k = u.pathname;
    const f = files.get(k);
    if (u.origin !== host || !f) {
      blocked.push(u.origin === host ? k : u.origin);
      return r.abort();
    }
    requests.push(k);
    return r.fulfill({ contentType: f[0], body: f[1] });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(host);
  await page.waitForFunction(() => !!window.makeEditor);
  const early = [...requests];
  await page.evaluate(
    async ({ fixture, known }) => {
      const ed = window.makeEditor(
        fixture.batch.map((x) => ({ ...x, declarations: new Map(x.declarations) })),
        'web-components',
        fixture.field
      );
      const frames = new Map();
      const sw = async (fn) => {
        const r = await fn();
        if (r.kind !== 'ready') return r.kind;
        const pub = r.publication,
          lease = ed.preparePreview(pub);
        if (!ed.canPublishPreview(lease)) throw Error('stale selection');
        const hash = Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              'SHA-256',
              new TextEncoder().encode(JSON.stringify(pub.output))
            )
          ),
          (n) => n.toString(16).padStart(2, '0')
        ).join('');
        const name = known[hash];
        if (!name) throw Error('no statically reviewed view matches exact returned bytes');
        if (!ed.canPublishPreview(lease)) return 'stale';
        let f = frames.get(name);
        if (!f) {
          f = document.createElement('iframe');
          f.title = name === 'edited' ? 'Edited Resizable' : 'Original Resizable';
          f.hidden = true;
          f.src = '/reviewed/' + name;
          const loaded = new Promise((ok, no) => {
            f.onload = ok;
            f.onerror = no;
          });
          document.querySelector('main').append(f);
          frames.set(name, f);
          await loaded;
        }
        if (!ed.canPublishPreview(lease)) return 'stale';
        for (const [n, other] of frames) other.hidden = n !== name;
        window.current = f;
        window.lease = lease;
        document.querySelector('output').value = name;
        return name;
      };
      window.run = sw;
      window.editor = ed;
      const sel = document.querySelector('select');
      sel.onchange = () => sw(() => ed.apply(sel.value));
      document.querySelector('#reset').onclick = () => {
        sel.value = 'font-sans';
        return sw(() => ed.reset());
      };
      await sw(() => ed.reset());
    },
    { fixture, known }
  );
  const snap = async (label) =>
    page.evaluate(
      ({ label, s }) => {
        const f = window.current,
          w = f.contentWindow,
          root = f.contentDocument.querySelector(s.root),
          h = f.contentDocument.querySelector(s.handle);
        return {
          label,
          font: w.getComputedStyle(root).fontFamily.split(',')[0],
          child: w
            .getComputedStyle(root.querySelector('demo-resizable-panel'))
            .fontFamily.split(',')[0],
          value: h.getAttribute('aria-valuenow'),
          visible: !f.hidden,
        };
      },
      { label, s: selectors }
    );
  const keyboard = async (target) => {
    const loc = page.frameLocator('iframe[title="' + target + '"]').getByRole('separator');
    await loc.focus();
    await loc.press('ArrowRight');
  };
  await page.waitForFunction(
    () =>
      window.current?.contentDocument
        .querySelector('[role=separator]')
        ?.getAttribute('aria-valuenow') === '25'
  );
  const observations = [await snap('original')];
  await page.screenshot({ path: path.join(temp, 'reviewed-original.png') });
  await keyboard('Original Resizable');
  await page.evaluate(() => {
    window.originalFrame = window.current;
    window.originalHandle = window.current.contentDocument.querySelector('[role=separator]');
  });
  await page.selectOption('#style', 'font-mono');
  await page.waitForFunction(
    () =>
      document.querySelector('output').value === 'edited' &&
      window.current.contentDocument
        .querySelector('[role=separator]')
        ?.getAttribute('aria-valuenow') === '25'
  );
  await keyboard('Edited Resizable');
  observations.push(await snap('edited'));
  const denied = await page.evaluate(async () => {
    const frame = window.current,
      h = frame.contentDocument.querySelector('[role=separator]'),
      good = window.editor.lastGood(),
      lease = window.lease;
    const res = await window.run(() => window.editor.apply('unregistered-token'));
    return {
      status: res,
      sameFrame: frame === window.current,
      sameSeparator: h === window.current.contentDocument.querySelector('[role=separator]'),
      focusedNode: frame.contentDocument.activeElement === h,
      lastGood: window.editor.lastGood() === good,
      staleLease: !window.editor.canPublishPreview(lease),
    };
  });
  observations.push(await snap('denied'));
  await page.screenshot({ path: path.join(temp, 'reviewed-rejected.png') });
  await page.click('#reset');
  await page.waitForFunction(() => document.querySelector('output').value === 'original');
  const restored = await page.evaluate(() => ({
    sameOriginalFrame: window.originalFrame === window.current,
    sameOriginalSeparator:
      window.originalHandle === window.current.contentDocument.querySelector('[role=separator]'),
  }));
  observations.push(await snap('reset'));
  assert.deepEqual(denied, {
    status: 'rejected',
    sameFrame: true,
    sameSeparator: true,
    focusedNode: true,
    lastGood: true,
    staleLease: true,
  });
  assert.deepEqual(restored, { sameOriginalFrame: true, sameOriginalSeparator: true });
  assert.deepEqual(
    observations.map((o) => [o.font, o.child, o.value, o.visible]),
    [
      ['ui-sans-serif', 'ui-sans-serif', '25', true],
      ['ui-monospace', 'ui-monospace', '26', true],
      ['ui-monospace', 'ui-monospace', '26', true],
      ['ui-sans-serif', 'ui-sans-serif', '26', true],
    ]
  );
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  const backends = requests.filter((r) =>
    /^\/(react|gpui|vue2|vue3|web-components|flutter)-/.test(r)
  );
  assert.equal(
    early.some((r) => backends.includes(r)),
    false
  );
  assert.equal(backends.length, 1);
  assert.match(backends[0], /^\/web-components-/);
  const record = JSON.stringify(
    {
      scope: 'static accepted output allowlist, not a production renderer',
      observations,
      rejected: denied,
      reset: restored,
      parts: 3,
      shared: 2,
      early,
      backends,
      unknownOrExternal: blocked,
      pageErrors: errors,
    },
    null,
    2
  );
  console.log(record);
  await writeFile(path.join(temp, 'live-session.json'), record + '\n');
  await ctx.close();
} finally {
  await browser.close();
}
