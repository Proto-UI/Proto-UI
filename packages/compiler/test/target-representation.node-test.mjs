import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, transformSync } from 'esbuild';
import { chromium } from 'playwright-core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { localModuleBlocker, supportsLocalModule } from '../src/emit/typescript-local.ts';
import { emitReactModule } from '../src/emit/react.ts';
import { emitVueModule } from '../src/emit/vue.ts';
import { createProtoProgram } from '../src/frontend.ts';
import { vue2LocalBinding, vue3LocalBinding } from '../src/hosts/vue.ts';
import { analyzeComponent } from '../src/middle.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { contextProvider, readonlyBadge } from './fixtures/backend-programs.ts';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const fixtures = new URL('./fixtures/authoring-target-symbols/', import.meta.url);
const project = fileURLToPath(new URL('tsconfig.json', fixtures));

function produce(file, publicName, exportName = publicName) {
  const fileName = fileURLToPath(new URL(file, fixtures));
  const program = createProtoProgram({ rootNames: [fileName], project });
  const result = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

// The module route admits an observer of a watched input. The older emitters
// still serve other programs, so the fallback variants call them directly.
const fallback = {
  react: (ir) => emitReactModule(analyzeComponent(ir, 'react'), {}),
  vue2: (ir) => emitVueModule(analyzeComponent(ir, 'vue2'), vue2LocalBinding, {}),
  vue3: (ir) => emitVueModule(analyzeComponent(ir, 'vue3'), vue3LocalBinding, {}),
};

function checkRoute(ir, target, native, watched, admitted = true) {
  if (!native) {
    const { source } = ir;
    ir.signals.push({ id: 'changed', name: 'changed', type: 'text', source });
    ir.behaviors.push({
      binding: { id: 'notify', name: 'notify', type: 'unit', source },
      phase: 'action',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'emit',
          target: 'changed',
          value: { kind: 'lit', value: { kind: 'text', value: 'changed' } },
          source,
        },
        { kind: 'return', source },
      ],
    });
    ir.observers = [{ watched: [watched], fn: 'notify', source }];
  }
  const unit = analyzeComponent(ir, target);
  assert.equal(supportsLocalModule(unit), admitted);
  assert.equal(localModuleBlocker(unit), native ? undefined : 'input-observer');
}

function collidingBadge() {
  const ir = readonlyBadge();
  const input = (id, name, start) => ({
    id,
    name,
    type: 'text',
    source: { ...ir.source, start, end: start + name.length },
  });
  const first = input('left', 'foo-bar', 10),
    second = input('right', 'fooBar', 24);
  ir.props.push(first, second);
  ir.projections.push({ name: 'combined', fn: 'combine' });
  ir.behaviors.push({
    binding: { id: 'combine', name: 'combine', type: 'text', source: ir.source },
    phase: 'pure',
    params: [],
    dependencies: [first.id, second.id],
    body: [
      {
        kind: 'return',
        source: ir.source,
        value: {
          kind: 'bin',
          op: 'concat',
          left: { kind: 'prop', id: first.id },
          right: { kind: 'prop', id: second.id },
        },
      },
    ],
  });
  return ir;
}

function assertHostNameFailure(emit, ir, props) {
  assert.throws(
    () => emit(ir),
    (error) => {
      assert.equal(error.code, 'host-name');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, props.at(-1).source);
      assert.deepEqual(
        error.bindings,
        props.map((prop) => prop.id)
      );
      for (const prop of props)
        assert.ok(error.message.includes(JSON.stringify(prop.name)), error.message);
      return true;
    }
  );
}

function compileReact(ir, emit = emitReact) {
  const { code } = transformSync(emit(ir), { loader: 'ts', format: 'cjs' });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(require, module, module.exports);
  return module.exports[ir.name];
}

for (const route of ['native', 'fallback']) {
  const native = route === 'native';
  for (const [target, emit] of Object.entries({ vue2: emitVue2, vue3: emitVue3 })) {
    test(`${target} ${route} reports both normalized props at the second declaration`, () => {
      const ir = collidingBadge();
      checkRoute(ir, target, native, 'availableValue');
      assertHostNameFailure(native ? emit : fallback[target], ir, ir.props.slice(-2));
    });
  }

  test(`React ${route} keeps foo-bar and fooBar distinct in the public projection`, () => {
    const ir = collidingBadge();
    checkRoute(ir, 'react', native, 'availableValue');
    const Badge = compileReact(ir, native ? emitReact : fallback.react);
    for (const [connected, label] of [
      [true, 'Ready ✓'],
      [false, 'Offline'],
    ]) {
      let projection;
      const html = renderToStaticMarkup(
        createElement(Badge, {
          connected,
          caption: 'Ready',
          'foo-bar': 'left',
          fooBar: 'Right',
          appearance(value) {
            projection = value;
            return {};
          },
        })
      );
      assert.deepEqual(projection, { available: connected, combined: 'leftRight' });
      assert.equal(html, `<span>${label}</span>`);
    }
  });

  test(`React ${route} rejects a children input at its declaration when the root is a slot`, () => {
    const ir = contextProvider();
    const [input] = ir.props;
    input.name = 'children';
    input.source = { ...ir.source, start: 36, end: 44 };
    // #2694 admits owned slot roots without view-bound lifetime, and #2653 admits the observer the
    // fallback route adds, so both routes are admitted; the fallback calls the old emitter directly.
    checkRoute(ir, 'react', native, 'providedLevel');
    assertHostNameFailure(native ? emitReact : fallback.react, ir, [input]);
  });

  test(`React ${route} accepts children as a public text input without a slot`, () => {
    const ir = contextProvider();
    ir.props[0].name = 'children';
    ir.view = {
      kind: 'element',
      tag: 'span',
      source: ir.source,
      children: [{ kind: 'text', value: 'providedLevel', source: ir.source }],
    };
    checkRoute(ir, 'react', native, 'providedLevel');
    const Provider = compileReact(ir, native ? emitReact : fallback.react);
    assert.equal(
      renderToStaticMarkup(createElement(Provider, { children: 'A&B' })),
      '<span>A&amp;B</span>'
    );
  });
}

test('React keeps hook state identities and legal task names through execution, cancellation and retirement', async (t) => {
  const states = produce('owner.proto.ts.txt', 'StateNames');
  assert.deepEqual(
    states.fields.map((field) => field.binding.name),
    ['value', 'value']
  );
  assert.equal(new Set(states.fields.map((field) => field.binding.id)).size, 2);
  const tasks = produce('owner.proto.ts.txt', 'TaskNames');
  assert.deepEqual(
    tasks.tasks.map((task) => tasks.behaviors.find((fn) => fn.binding.id === task.fn).binding.name),
    ['load-value', 'load_value']
  );
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-target-symbols-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const name of [
    'react',
    'react-dom',
    '@types/react',
    '@types/react-dom',
    '@proto.ui/compiler',
  ]) {
    const target = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(target), { recursive: true });
    await symlink(
      name === '@proto.ui/compiler'
        ? compiler
        : path.dirname(require.resolve(`${name}/package.json`)),
      target,
      'dir'
    );
  }
  await writeFile(path.join(directory, 'StateNames.ts'), emitReact(states));
  await writeFile(
    path.join(directory, 'TaskNames.ts'),
    emitReact(tasks, {
      bindings: { 'fixture.named-load': { module: './named-task-loader', export: 'loadNamed' } },
    })
  );
  for (const name of ['target-symbols.tsx', 'named-task-loader.ts'])
    await copyFile(
      new URL(`./consumers/react/${name}.in`, import.meta.url),
      path.join(directory, name)
    );
  const entry = path.join(directory, 'target-symbols.tsx');
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([entry], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      types: [],
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
    })
  );
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );
  const bundle = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  assert.deepEqual(await page.evaluate(() => window.targetSymbols.state()), {
    values: [1, 10],
    text: 'left1:right10',
  });
  assert.equal((await page.evaluate(() => window.targetSymbols.apply())).status, 'committed');
  assert.deepEqual(await page.evaluate(() => window.targetSymbols.state()), {
    values: [2, 20],
    text: 'left2:right20',
  });
  await page.evaluate(() => window.targetSymbols.left(3));
  assert.deepEqual((await page.evaluate(() => window.targetSymbols.state())).values, [3, 20]);
  await page.evaluate(() => window.targetSymbols.right(30));
  assert.deepEqual((await page.evaluate(() => window.targetSymbols.state())).values, [3, 30]);

  await page.evaluate(() => window.targetSymbols.begin('old'));
  await page.evaluate(() => window.targetSymbols.begin('new'));
  await page.evaluate(() => window.targetSymbols.beginOther('peer'));
  assert.deepEqual(await page.evaluate(() => window.targetSymbols.history()), [
    { name: 'old', aborted: true, finished: false },
    { name: 'new', aborted: false, finished: false },
    { name: 'peer', aborted: false, finished: false },
  ]);
  await page.evaluate(() => window.targetSymbols.finish('old', 100));
  assert.deepEqual(await page.evaluate(() => window.targetSymbols.task()), {
    current: 0,
    other: 0,
  });
  await page.evaluate(() => window.targetSymbols.finish('peer', 20));
  assert.deepEqual(await page.evaluate(() => window.targetSymbols.task()), {
    current: 0,
    other: 20,
  });
  await page.evaluate(() => window.targetSymbols.finish('new', 2));
  assert.deepEqual(await page.evaluate(() => window.targetSymbols.task()), {
    current: 2,
    other: 20,
  });
  await page.evaluate(() => window.targetSymbols.begin('cancelled'));
  await page.evaluate(() => window.targetSymbols.cancel());
  await page.evaluate(() => window.targetSymbols.finish('cancelled', 500));
  assert.deepEqual(await page.evaluate(() => window.targetSymbols.task()), {
    current: 2,
    other: 20,
  });
  await page.evaluate(() => window.targetSymbols.begin('hidden'));
  await page.evaluate(() => window.targetSymbols.hide());
  await page.evaluate(() => window.targetSymbols.finish('hidden', 7));
  await page.evaluate(() => window.targetSymbols.show());
  assert.deepEqual(await page.evaluate(() => window.targetSymbols.task()), {
    current: 7,
    other: 20,
  });
  await page.evaluate(() => window.targetSymbols.beginOther('retired'));
  assert.equal((await page.evaluate(() => window.targetSymbols.retireTask())).status, 'disposed');
  assert.deepEqual((await page.evaluate(() => window.targetSymbols.history())).at(-1), {
    name: 'retired',
    aborted: true,
    finished: false,
  });
  await page.evaluate(() => window.targetSymbols.finish('retired', 999));
  assert.deepEqual((await page.evaluate(() => window.targetSymbols.state())).values, [3, 30]);
  assert.equal((await page.evaluate(() => window.targetSymbols.unmount())).status, 'disposed');
  assert.equal(await page.locator('#app').innerHTML(), '');
  assert.deepEqual(errors, []);
});

const stringValues = {
  paths: 'C:\\foo|\\bar|\\u0041|\\u{41}|\\\\|ending\\',
  controls: '\0\u0001\b\f\n\r\t\v\u001f\u007f\u0085\u009f',
  unicode: '汉字 café a\u0301 😀 \u{10ffff}',
  delimiters: '"quotes" \'apostrophe\' # {} /* text */ \\n',
  lines: 'a\r\nb\u2028c\u2029d',
  empty: '',
};

test('actual GPUI-generated string functions preserve backslashes, controls and Unicode under rustc', async (t) => {
  const rustc = process.env.PUI_RUSTC ?? 'rustc';
  const available = spawnSync(rustc, ['--version'], { encoding: 'utf8' });
  if (available.error?.code === 'ENOENT') {
    t.skip('Set PUI_RUSTC or install rustc to execute the generated Rust functions.');
    return;
  }
  assert.equal(available.status, 0, available.stderr);
  const ir = produce('rust-strings.proto.ts.txt', 'RustStrings', 'default');
  const generated = emitGpui(ir);
  const declarations = [],
    checks = [];
  for (const [name, expected] of Object.entries(stringValues)) {
    const fn = ir.projections.find((projection) => projection.name === name).fn;
    const index = ir.behaviors.findIndex((behavior) => behavior.binding.id === fn);
    const symbol = `__pui_fn_${index}`;
    // The native backend inlines nullary string derivations into the projection; compile the
    // exact emitted field initializer as a function body.
    const value = generated.match(
      new RegExp(`^\\s*${name}: (String::from\\("(?:[^"\\\\]|\\\\.)*"\\)),$`, 'm')
    )?.[1];
    assert.ok(value, `Missing generated projection value for ${name}`);
    declarations.push(`fn ${symbol}() -> String {\n${value}\n}`);
    checks.push(
      `let expected: &[u8] = &[${[...Buffer.from(expected, 'utf8')].join(', ')}];\nassert_eq!(Strings::${symbol}().as_bytes(), expected, "${name}");`
    );
  }
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-rust-literals-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'strings.rs'),
    binary = path.join(directory, 'strings');
  await writeFile(
    file,
    `struct Strings;\nimpl Strings {\n${declarations.join('\n')}\n}\nfn main() {\n${checks.join('\n')}\n}\n`
  );
  const compiled = spawnSync(rustc, ['--edition=2021', file, '-o', binary], { encoding: 'utf8' });
  assert.equal(compiled.status, 0, compiled.stderr);
  const executed = spawnSync(binary, [], { encoding: 'utf8' });
  assert.equal(executed.status, 0, executed.stderr);
});

test('GPUI rejects unpaired UTF-16 at the invalid expression before Rust emission', () => {
  for (const value of ['\ud800', '\udfff']) {
    const ir = produce('rust-strings.proto.ts.txt', 'RustStrings', 'default');
    const fn = ir.projections.find((projection) => projection.name === 'paths').fn;
    const behavior = ir.behaviors.find((behavior) => behavior.binding.id === fn);
    behavior.body[0].value.value.value = value;
    assert.throws(
      () => emitGpui(ir),
      (error) => {
        assert.equal(error.code, 'ir-shape');
        assert.equal(error.category, 'invalid-ir');
        assert.deepEqual(error.source, behavior.body[0].source);
        assert.match(error.message, /Invalid literal value/);
        return true;
      }
    );
  }
});
