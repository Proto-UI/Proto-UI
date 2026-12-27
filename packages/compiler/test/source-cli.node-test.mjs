import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const badge = fileURLToPath(
  new URL('../../../internal/compiler/examples/readonly-badge.proto.ts.txt', import.meta.url)
);
const toggle = new URL(
  '../../../internal/compiler/examples/controlled-toggle.proto.ts.txt',
  import.meta.url
);
const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));

test('Web Components keep every public name of one authored action', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-action-aliases-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const entry = 'toggle.proto.ts';
  const exposure = "def.expose.action('activate', activate);";
  const source = readFileSync(toggle, 'utf8');
  assert.ok(source.includes(exposure));
  writeFileSync(
    path.join(cwd, entry),
    source.replace(exposure, `${exposure}\n    def.expose.action('toggle', activate);`)
  );
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  const compiled = spawnSync(
    process.execPath,
    [cli, 'compile', entry, '--target', 'web-components', '--name', 'Toggle', '--out', 'Toggle.ts'],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(compiled.status, 0, compiled.stderr);

  const consumer = path.join(cwd, 'consumer.ts');
  writeFileSync(
    consumer,
    `
    import { Toggle } from './Toggle';
    const toggle = new Toggle();
    toggle.activate().status;
    toggle.toggle().status;
  `
  );
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([consumer], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: [],
      paths: {
        '@proto.ui/module-feedback/*': [
          fileURLToPath(new URL('../../modules/feedback/dist/*', import.meta.url)),
        ],
        '@proto.ui/compiler/*': [fileURLToPath(new URL('../src/*', import.meta.url))],
      },
    })
  );
  assert.deepEqual(
    diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')),
    []
  );
});

test('Web Components type declared events and preserve native listener types', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-event-types-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const example = fileURLToPath(
    new URL('../../../internal/compiler/examples/controlled-toggle.proto.ts.txt', import.meta.url)
  );
  const source = readFileSync(example, 'utf8');
  const collision = path.join(cwd, 'click.proto.ts');
  const unit = path.join(cwd, 'unit.proto.ts');
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  writeFileSync(
    collision,
    source.replace(
      "event<{ active: boolean }>('activeChange')",
      "event<{ active: boolean }>('click')"
    )
  );
  writeFileSync(
    unit,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'unit-event', setup(def) {
      def.expose.event<void>('empty');
      return view => view.el('span', {}, ['unit']);
    } });
  `
  );
  for (const [entry, name] of [
    [example, 'Toggle'],
    [collision, 'ClickToggle'],
    [example, 'globalThis'],
    [unit, 'UnitEvent'],
  ]) {
    const compiled = spawnSync(
      process.execPath,
      [cli, 'compile', entry, '--target', 'web-components', '--name', name, '--out', `${name}.ts`],
      { cwd, encoding: 'utf8' }
    );
    assert.equal(compiled.status, 0, compiled.stderr);
  }

  const consumer = path.join(cwd, 'consumer.ts');
  writeFileSync(
    consumer,
    `
    import { Toggle } from './Toggle';
    import { ClickToggle } from './ClickToggle';
    import { globalThis as GlobalToggle } from './globalThis';
    import { UnitEvent } from './UnitEvent';

    const toggle = new Toggle();
    toggle.addEventListener('activeChange', function (event) {
      this satisfies Toggle;
      event.detail.active satisfies boolean;
      // @ts-expect-error The authored payload has no enabled field.
      event.detail.enabled;
    });
    const listener = (event: CustomEvent<{ readonly active: boolean }>) => event.detail.active;
    toggle.addEventListener('activeChange', listener, { once: true });
    toggle.removeEventListener('activeChange', listener, { capture: true });
    toggle.addEventListener('activeChange', { handleEvent(event) { event.detail.active satisfies boolean; } });
    toggle.removeEventListener('activeChange', { handleEvent(event) { event.detail.active satisfies boolean; } });
    toggle.addEventListener('click', event => event.pointerId satisfies number);
    const native: HTMLElement = toggle;
    native.addEventListener('focus', event => event.relatedTarget);
    const focusObject = { handleEvent(event: FocusEvent) { event.relatedTarget; } };
    native.addEventListener('focus', focusObject);
    toggle.addEventListener('focus', focusObject);
    const extension = { handleEvent(event: CustomEvent<{ ready: boolean }>) { event.detail.ready; } };
    native.addEventListener('extension-ready', extension);
    toggle.addEventListener('extension-ready', extension);
    toggle.removeEventListener('extension-ready', extension);
    function forward<K extends string>(name: K, listener: EventListenerObject) {
      native.addEventListener(name, listener);
      toggle.addEventListener(name, listener, { once: true, signal: new AbortController().signal });
      toggle.removeEventListener(name, listener, { capture: true });
      toggle.addEventListener(name, null);
      toggle.removeEventListener(name, null);
    }
    const unknownName: string = 'another-event';
    toggle.addEventListener(unknownName, event => event.type);
    new GlobalToggle().addEventListener('activeChange', event => event.detail.active satisfies boolean);
    new UnitEvent().addEventListener('empty', event => event.detail satisfies null);

    const collision = new ClickToggle();
    const target: EventTarget = collision;
    const nativeCollision: HTMLElement = collision;
    customElements.define('test-click-toggle', ClickToggle);
    collision.addEventListener('click', event => {
      if (event instanceof CustomEvent) event.detail.active satisfies boolean;
      else event.pointerId satisfies number;
      // @ts-expect-error The collision may be a CustomEvent.
      event.pointerId;
    });
    const unionListener = (event: PointerEvent | CustomEvent<{ readonly active: boolean }>) => event.type;
    collision.addEventListener('click', unionListener);
    collision.removeEventListener('click', unionListener);
    const nativeOnly = (event: PointerEvent) => event.pointerId;
    // @ts-expect-error A native-only callback cannot receive the custom event.
    collision.addEventListener('click', nativeOnly);
    // @ts-expect-error A custom-only callback cannot receive the native event.
    collision.removeEventListener('click', listener);
    // @ts-expect-error Listener objects must also accept both events.
    collision.addEventListener('click', { handleEvent(event: PointerEvent) { event.pointerId; } });
  `
  );
  const nativeSources = fileURLToPath(new URL('../src/*', import.meta.url));
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([consumer], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: [],
      paths: {
        '@proto.ui/module-feedback/*': [
          fileURLToPath(new URL('../../modules/feedback/dist/*', import.meta.url)),
        ],
        '@proto.ui/compiler/*': [nativeSources],
      },
    })
  );
  assert.deepEqual(
    diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')),
    []
  );
});

test('Web Components protect the native constructor and allocate valid private names', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-constructor-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  const source = readFileSync(
    new URL('../../../internal/compiler/examples/controlled-toggle.proto.ts.txt', import.meta.url),
    'utf8'
  );
  const file = 'toggle.proto.ts';
  const compile = (target, authored) => {
    writeFileSync(path.join(cwd, file), authored);
    return spawnSync(process.execPath, [cli, 'compile', file, '--target', target], {
      cwd,
      encoding: 'utf8',
    });
  };
  const action = source.replace("expose.action('activate'", "expose.action('constructor'");
  const projection = source.replace("expose.state('active'", "expose.state('constructor'");
  const prop = source
    .replace('defaultActive:', 'constructor:')
    .replace('props.defaultActive', 'props.constructor');
  for (const authored of [action, projection, prop]) {
    const refused = compile('web-components', authored);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stderr, /\[host-name\].*cannot expose "constructor"/);
    assert.equal(refused.stdout, '');
  }
  for (const authored of [action, projection]) {
    const vue = compile('vue3', authored);
    assert.equal(vue.status, 0, vue.stderr);
  }

  const safe = compile(
    'web-components',
    source
      .replace("define<boolean>('localActive'", "define<boolean>('constructor'")
      .replace("expose.action('activate'", "expose.action('Constructor'")
  );
  assert.equal(safe.status, 0, safe.stderr);
  assert.match(safe.stdout, /Constructor\(\): ActionDispatch/);
  assert.doesNotMatch(safe.stdout, /#constructor\b/);
  const generated = path.join(cwd, 'generated.ts');
  writeFileSync(generated, safe.stdout);
  const nativeSources = fileURLToPath(new URL('../src/*', import.meta.url));
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([generated], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: [],
      paths: {
        '@proto.ui/module-feedback/*': [
          fileURLToPath(new URL('../../modules/feedback/dist/*', import.meta.url)),
        ],
        '@proto.ui/compiler/*': [nativeSources],
      },
    })
  );
  assert.deepEqual(
    diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')),
    []
  );
});

test('Web Components keep declared event names independent of input properties', async (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-declared-events-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const entry = 'created.proto.ts';
  const source = readFileSync(
    new URL('./fixtures/authoring-created/created.proto.ts.txt', import.meta.url),
    'utf8'
  );
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  writeFileSync(
    path.join(cwd, entry),
    source
      .replace(
        "seed: { type: 'string', default: 'unconfigured' }",
        "onReady: { type: 'string', default: 'unconfigured' }"
      )
      .replace('props.seed', 'props.onReady')
      .replace(
        '    const boot =',
        "    const settled = def.expose.event<{ before: string; after: string }>('Ready');\n    const boot ="
      )
      .replace(
        "run.set(phase, 'settled');\n      run.emit(ready,",
        "run.set(phase, 'settled');\n      run.emit(settled,"
      )
  );
  const compile = (target) =>
    spawnSync(process.execPath, [cli, 'compile', entry, '--target', target], {
      cwd,
      encoding: 'utf8',
    });

  const native = compile('web-components');
  assert.equal(native.status, 0, native.stderr);
  const bundle = await build({
    stdin: {
      contents: native.stdout,
      loader: 'ts',
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true,
    write: false,
    globalName: 'compiled',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const trace = await page.evaluate(() => {
    customElements.define('test-created', window.compiled.Created);
    const node = document.createElement('test-created'),
      events = [];
    node.onReady = 'seed';
    for (const name of ['ready', 'Ready'])
      node.addEventListener(name, ({ type, detail }) => events.push([type, detail]));
    document.body.append(node);
    return { input: node.onReady, events };
  });
  assert.deepEqual(trace, {
    input: 'seed',
    events: [
      ['ready', { before: 'seed', after: 'ready' }],
      ['Ready', { before: 'ready', after: 'settled' }],
    ],
  });

  for (const target of ['react', 'vue3']) {
    const result = compile(target);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /\[host-name\].*cannot expose "onReady"/);
  }
  const vue2 = compile('vue2');
  assert.equal(vue2.status, 2, vue2.stderr);
  assert.match(vue2.stderr, /\[host-name\].*vue2 cannot expose "ready".*Two signals claim "ready"/);
});

test('compile emits the selected disk source and preserves published output on unavailable paths', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-source-cli-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const output = path.join(cwd, 'component.ts');
  const compile = (...args) =>
    spawnSync(process.execPath, [cli, 'compile', badge, ...args], { cwd, encoding: 'utf8' });
  const selected = ['--export', 'default', '--name', 'TransportBadge'];

  const printed = compile('--target', 'react', ...selected);
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stderr, '');
  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    const trusted = compile('--trusted-host-types', '--target', target, ...selected);
    assert.equal(trusted.status, 0, trusted.stderr);
    assert.doesNotMatch(trusted.stdout, /\breadCallback\b/);
    assert.match(trusted.stdout, /\breadText\b/);
  }
  assert.match(printed.stdout, /\breadCallback\b/);
  assert.equal(compile('--target', 'gpui', '--trusted-host-types').status, 64);
  assert.equal(
    compile('--target', 'react', '--trusted-host-types', '--trusted-host-types').status,
    64
  );
  const module = ts.createSourceFile(output, printed.stdout, ts.ScriptTarget.ESNext, true);
  const publicNames = module.statements
    .filter(ts.isExportDeclaration)
    .flatMap(({ exportClause }) =>
      exportClause && ts.isNamedExports(exportClause)
        ? exportClause.elements.map((item) => item.name.text)
        : []
    );
  assert.ok(publicNames.includes('TransportBadge'));

  writeFileSync(output, 'previous generation\n');
  const written = compile('--target', 'react', ...selected, '--out', output);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(written.stdout, '');
  assert.equal(readFileSync(output, 'utf8'), printed.stdout);

  // Every target prints the same source in its own host's terms.
  const hosts = {
    vue2: /Vue\.extend\(/,
    vue3: /defineComponent\(/,
    'web-components': /class TransportBadge extends HTMLElement/,
  };
  for (const [target, native] of Object.entries(hosts)) {
    const other = compile('--target', target, ...selected);
    assert.equal(other.status, 0, other.stderr);
    assert.equal(other.stderr, '');
    assert.match(other.stdout, native);
    assert.equal(readFileSync(output, 'utf8'), printed.stdout);
  }

  // Equal declaration bytes at a different resolved module do not grant authoring authority.
  const alternate = 'compiler/prelude/alternate.d.ts';
  mkdirSync(path.dirname(path.join(cwd, alternate)), { recursive: true });
  mkdirSync(path.join(cwd, 'core/src'), { recursive: true });
  copyFileSync(authoring, path.join(cwd, alternate));
  copyFileSync(
    new URL('../../core/src/target-ids.ts', import.meta.url),
    path.join(cwd, 'core/src/target-ids.ts')
  );
  const callerProject = 'tsconfig.json';
  for (const pattern of ['@proto.ui/core/authoring', '@proto.ui/*']) {
    writeFileSync(
      path.join(cwd, callerProject),
      JSON.stringify({
        compilerOptions: { paths: { [pattern]: [`./${alternate}`] } },
      })
    );
    const unavailable = compile('--target', 'react', '--project', callerProject, '--out', output);
    assert.equal(unavailable.status, 2, unavailable.stderr);
    assert.match(unavailable.stderr, /compiler-missing/);
    assert.match(unavailable.stderr, /producer\/authoring-origin/);
    assert.equal(unavailable.stdout, '');
    assert.equal(readFileSync(output, 'utf8'), printed.stdout);
  }

  // Automatic discovery starts at the Badge source even with a conflicting caller tsconfig.
  const nearest = compile('--target', 'react', ...selected);
  assert.equal(nearest.status, 0, nearest.stderr);
  assert.equal(nearest.stderr, '');
  assert.equal(nearest.stdout, printed.stdout);

  const directory = path.join(cwd, 'existing-directory');
  mkdirSync(directory);
  const before = readdirSync(cwd).sort();
  const rejectedWrite = compile('--target', 'react', '--out', directory);
  assert.equal(rejectedWrite.status, 1, rejectedWrite.stderr);
  assert.equal(rejectedWrite.stdout, '');
  assert.deepEqual(readdirSync(cwd).sort(), before);
  assert.equal(readFileSync(output, 'utf8'), printed.stdout);
});

test('Web Components refuse to expose authored actions and projections as native lifecycle callbacks', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-callbacks-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  const file = 'toggle.proto.ts';
  const source = readFileSync(toggle, 'utf8');
  const compile = (target) =>
    spawnSync(process.execPath, [cli, 'compile', file, '--target', target], {
      cwd,
      encoding: 'utf8',
    });
  for (const [name, declaration, replacement] of [
    ['adoptedCallback', "expose.action('activate'", "expose.action('adoptedCallback'"],
    ['connectedCallback', "expose.action('activate'", "expose.action('connectedCallback'"],
    ['connectedMoveCallback', "expose.action('activate'", "expose.action('connectedMoveCallback'"],
    [
      'attributeChangedCallback',
      "expose.state('active'",
      "expose.state('attributeChangedCallback'",
    ],
  ]) {
    assert.ok(source.includes(declaration));
    writeFileSync(path.join(cwd, file), source.replace(declaration, replacement));
    const unavailable = compile('web-components');
    assert.equal(unavailable.status, 2, unavailable.stderr);
    assert.match(unavailable.stderr, /backend-missing/);
    assert.ok(unavailable.stderr.includes(`cannot expose ${JSON.stringify(name)}`));
    assert.equal(unavailable.stdout, '');
  }

  writeFileSync(
    path.join(cwd, file),
    source.replace("expose.action('activate'", "expose.action('adoptedCallback'")
  );
  const vue = compile('vue3');
  assert.equal(vue.status, 0, vue.stderr);
  assert.match(vue.stdout, /adoptedCallback\(/);
});

test('Web Components keep native globals visible with same-named public exports and helpers', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-native-names-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  const toggle = fileURLToPath(
    new URL('../../../internal/compiler/examples/controlled-toggle.proto.ts.txt', import.meta.url)
  );
  const compile = (entry, name) => {
    const output = path.join(cwd, `${name}.ts`);
    const emitted = spawnSync(
      process.execPath,
      [cli, 'compile', entry, '--target', 'web-components', '--name', name, '--out', output],
      { cwd, encoding: 'utf8' }
    );
    assert.equal(emitted.status, 0, emitted.stderr);
  };

  const names = [
    'HTMLElement',
    'document',
    'CustomEvent',
    'queueMicrotask',
    'AbortController',
    'OrdinaryToggle',
  ];
  for (const name of names) compile(toggle, name);

  const created = fileURLToPath(
    new URL('./fixtures/authoring-created/created.proto.ts.txt', import.meta.url)
  );
  for (const [entry, name] of [
    [badge, 'Text'],
    [badge, 'HTMLSpanElement'],
    [badge, 'CSSStyleDeclaration'],
    [badge, 'Partial'],
    [toggle, 'HTMLButtonElement'],
    [created, 'HTMLDivElement'],
  ]) {
    compile(entry, name);
    names.push(name);
  }

  const helper = path.join(cwd, 'helper.proto.ts');
  const source = readFileSync(badge, 'utf8');
  assert.match(source, /function badgeStyle\(/);
  writeFileSync(helper, source.replace(/\bbadgeStyle\b/g, 'document'));
  compile(helper, 'HelperBadge');
  names.push('HelperBadge');

  const consumer = path.join(cwd, 'consumer.ts');
  const bindings = names.map((_, index) => `Component${index}`);
  const imports = names.map(
    (name, index) => `import { ${name} as ${bindings[index]} } from './${name}';`
  );
  writeFileSync(
    consumer,
    [
      ...imports,
      `export const components: (typeof HTMLElement)[] = [${bindings.join(', ')}];`,
      `new ${bindings[names.indexOf('CSSStyleDeclaration')]}().styleProjection = () => ({ color: 'red' });`,
    ].join('\n')
  );
  const nativeSources = fileURLToPath(new URL('../src/*', import.meta.url));
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([consumer], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: [],
      paths: {
        '@proto.ui/module-feedback/*': [
          fileURLToPath(new URL('../../modules/feedback/dist/*', import.meta.url)),
        ],
        '@proto.ui/compiler/*': [nativeSources],
      },
    })
  );
  assert.deepEqual(
    diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')),
    []
  );
});
