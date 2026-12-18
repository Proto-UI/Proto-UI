import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { createProtoProgram } from '../src/frontend.ts';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '../src/producer.ts';
import { numberBits } from '../src/ir.ts';
import { analyzeComponent } from '../src/middle.ts';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { printFile } from '../src/emit/typescript-ast.ts';
import { lowerLocalModule, supportsLocalModule } from '../src/emit/typescript-local.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
import { supportsWebComponentsLocal } from '../src/hosts/web-components.ts';
import { validateReactProps } from '../src/targets/host-props.ts';
import { emitReact } from '../src/targets/react.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);

const source = { file: 'react-local-only-context-keys.proto.ts', start: 0, end: 1 };
const bind = (id, type, name = id) => ({ id, name, type, source });
const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const litNum = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });
const ref = (kind, id) => ({ kind, id });
const bin = (op, left, right, operandType) => ({
  kind: 'bin',
  op,
  left,
  right,
  ...(operandType ? { operandType } : {}),
});
const ret = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const beh = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  dependencies,
  body,
  params,
});
const read = (id, type, dependencies, value, phase = 'pure') =>
  beh(id, type, phase, dependencies, [ret(value)]);

const composedContextSource = `import { createContextKey, definePrototype } from '@proto.ui/core/authoring';

export const THEME = createContextKey<string>('theme');

export const ThemeReader = definePrototype({
  name: 'theme-reader',
  setup(def) {
    const theme = def.context.consume(THEME);
    return (view) => view.el('span', {}, [view.get(theme)]);
  },
});

export const LocalCounter = definePrototype({
  name: 'local-counter',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const increment = def.action('increment', (run) => {
      run.set(count, run.get(count) + 1);
    });
    def.event.on('press.commit', increment);
    return (view) =>
      view.el('button', {}, [
        view.get(count) === 2 ? 'two' : view.get(count) === 1 ? 'one' : 'zero',
      ]);
  },
});

export const StaticDivider = definePrototype({
  name: 'static-divider',
  setup() {
    return (view) => view.el('i', {}, ['|']);
  },
});

export default definePrototype({
  name: 'context-with-local-leaves',
  setup(def) {
    const mode = def.state.define<string>('mode', { initialize: () => 'light' });
    const setMode = def.action('setMode', (run, next: string) => {
      run.set(mode, next);
    });
    def.context.provide(THEME, (read) => read.get(mode));
    def.expose.state('mode', mode);
    def.expose.action('setMode', setMode);
    return (view) =>
      view.el('div', {}, [
        view.child(ThemeReader, { key: 'reader', props: {} }),
        view.child(StaticDivider, { key: 'divider', props: {} }),
        view.child(LocalCounter, { key: 'counter', props: {} }),
      ]);
  },
});
`;

async function produceAuthored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-local-keys-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = path.join(directory, 'entry.ts');
  await writeFile(fileName, contents);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function localCounterWithKeys({ exported = true, record = false, exportName = 'Settings' } = {}) {
  const types = record
    ? [
        {
          kind: 'record',
          source,
          fields: [
            { name: 'label', type: 'text', source },
            { name: 'count', type: 'number', source },
          ],
        },
      ]
    : [];
  const keyType = record ? 'data:0' : 'text';
  return {
    version: 6,
    id: 'local-counter',
    name: 'LocalCounter',
    source,
    props: [],
    consumes: [],
    provides: [],
    fields: [{ kind: 'state', binding: bind('count', 'number'), init: 'initCount' }],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    connections: [{ event: 'press.commit', fn: 'increment', source }],
    behaviors: [
      read('initCount', 'number', [], litNum(0), 'init'),
      read('label', 'text', ['count'], {
        kind: 'cond',
        test: bin('eq', ref('state', 'count'), litNum(2), 'number'),
        then: litText('two'),
        else: {
          kind: 'cond',
          test: bin('eq', ref('state', 'count'), litNum(1), 'number'),
          then: litText('one'),
          else: litText('zero'),
        },
      }),
      beh('increment', 'unit', 'action', ['count'], [
        {
          kind: 'set',
          target: 'count',
          value: bin('add', ref('state', 'count'), litNum(1)),
          source,
        },
        ret(),
      ]),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      source,
      children: [{ kind: 'text', value: 'label', source }],
    },
    types,
    keys: [
      {
        binding: bind('ctx:settings', keyType, 'Settings'),
        debugName: 'settings',
        ...(exported ? { exportName } : {}),
      },
    ],
    externs: [],
    components: [],
  };
}

function assertSyntheticTree(file) {
  let statements = 0;
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source position`);
    assert.equal(node.end, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source end`);
    assert.ok(
      node.flags & ts.NodeFlags.Synthesized,
      `${ts.SyntaxKind[node.kind]} is not a synthetic target node`
    );
    if (ts.isStatement(node)) statements++;
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(statements > 5, 'expected synthetic statements for the lowered React module');
}

function trapLegacyWriter(t) {
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('Legacy React text emitter reached for admitted localOnly Context-key module');
    });
  }
}

function load(sourceText) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(require, module, module.exports);
  return module.exports;
}

function setupDom(t) {
  const window = new Window({ url: 'http://localhost/' });
  const globals = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'navigator'];
  const previous = new Map(
    globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  for (const name of globals)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  return window;
}

test('localOnly Context-key admission is opt-in, synthetic, fail-closed, and traps legacy CodeWriter', async (t) => {
  const ir = await produceAuthored(t, composedContextSource, 'ContextWithLocalLeaves');
  const unit = analyzeComponent(ir, 'react');
  assert.equal(unit.ir.keys.length, 1);
  assert.equal(unit.bodies.get(ir.id).localOnly, false);
  assert.equal(unit.bodies.get('ThemeReader').localOnly, false);
  assert.equal(unit.bodies.get('LocalCounter').localOnly, true);
  assert.equal(unit.bodies.get('StaticDivider').localOnly, true);

  // Default and non-opt-in callers remain unchanged.
  assert.equal(supportsLocalModule(unit), false);
  assert.equal(supportsLocalModule(unit, false), false);
  assert.equal(supportsLocalModule(unit, true), false);
  assert.equal(supportsLocalModule(unit, { keyedChildren: true }), false);
  assert.equal(supportsLocalModule(unit, { localOnlyContextKeys: true }), false);
  assert.equal(
    supportsLocalModule(unit, { keyedChildren: true, localOnlyContextKeys: true }),
    true
  );
  for (const target of ['vue3', 'vue2', 'web-components'])
    assert.equal(supportsLocalModule(analyzeComponent(ir, target)), false, target);
  assert.equal(supportsWebComponentsLocal(analyzeComponent(ir, 'web-components')), false);

  // Negative controls stay fail-closed even with both options enabled.
  const withPreferences = {
    ...ir,
    capabilities: [{ kind: 'preferences', inputs: [], source: ir.source }],
  };
  assert.equal(
    supportsLocalModule(analyzeComponent(withPreferences, 'react'), {
      keyedChildren: true,
      localOnlyContextKeys: true,
    }),
    false
  );
  const withRequiredChildProp = structuredClone(ir);
  const divider = withRequiredChildProp.components.find((body) => body.id === 'StaticDivider');
  divider.props = [...divider.props, bind('requiredChildLabel', 'text')];
  assert.equal(
    supportsLocalModule(analyzeComponent(withRequiredChildProp, 'react'), {
      keyedChildren: true,
      localOnlyContextKeys: true,
    }),
    false
  );

  // Trap CodeWriter and prove the negative control still reaches the trap while admitted IR does not.
  trapLegacyWriter(t);
  assert.throws(() => emitReact(withPreferences), /Legacy React text emitter reached/);

  const file = lowerLocalModule(unit, (ctx) => reactLocalBinding(ctx, true), {
    validate: validateReactProps,
    identifierExports: true,
    keyedChildren: true,
    localOnlyContextKeys: true,
  });
  assert.ok(file);
  assertSyntheticTree(file);

  const generated = emitReact(ir);
  assert.equal(generated, printFile(file));
  const generated19 = emitReact(ir, { minimumReact: '19.2' });

  for (const output of [generated, generated19]) {
    typecheckNativeModule(
      output +
        '\ndeclare const h: ContextWithLocalLeavesHandle;' +
        '\nconst m: string = h.mode;' +
        '\nh.setMode("dark");' +
        '\nconst p = THEME.createProvider("light");' +
        '\nconst s: string = p.getSnapshot();' +
        '\nvoid [m, s, LocalCounter, StaticDivider, ThemeReader];',
      'react'
    );
  }
});

test('standalone localOnly modules emit exported Context keys, prune unused private keys, and diagnose collisions', async (t) => {
  const exportedRecord = localCounterWithKeys({ exported: true, record: true });
  const exportedUnit = analyzeComponent(exportedRecord, 'react');
  assert.equal(exportedUnit.bodies.get(exportedRecord.id).localOnly, true);
  assert.equal(supportsLocalModule(exportedUnit), false);
  assert.equal(supportsLocalModule(exportedUnit, { localOnlyContextKeys: true }), true);
  assert.equal(
    supportsWebComponentsLocal(analyzeComponent(exportedRecord, 'web-components')),
    false
  );

  const unusedPrivate = localCounterWithKeys({ exported: false, record: true });
  const unusedUnit = analyzeComponent(unusedPrivate, 'react');
  assert.equal(unusedUnit.bodies.get(unusedPrivate.id).localOnly, true);
  assert.equal(supportsLocalModule(unusedUnit), false);
  assert.equal(supportsLocalModule(unusedUnit, { localOnlyContextKeys: true }), true);

  trapLegacyWriter(t);

  // 1. Exported record Context key retains full validation and structural equality while LocalCounter stays lean.
  const exportedCode = emitReact(exportedRecord);
  assert.match(exportedCode, /createNativeContext/);
  assert.match(exportedCode, /readData0/);
  assert.match(exportedCode, /sameData0/);
  assert.doesNotMatch(exportedCode, /dispatchAction|useRetainedInputs|\$owner/);
  typecheckNativeModule(
    exportedCode +
      '\nconst provider = Settings.createProvider({ label: "ok", count: 1 });' +
      '\nconst snap: { readonly label: string; readonly count: number } = provider.getSnapshot();' +
      '\nvoid [snap, LocalCounter];',
    'react'
  );

  // 2. Unexported unused Context key is pruned, leaving a zero-support localOnly module.
  const prunedCode = emitReact(unusedPrivate);
  assert.doesNotMatch(
    prunedCode,
    /createNativeContext|Symbol\(|@proto\.ui\/compiler\/support|readData0|Data0/
  );
  typecheckNativeModule(prunedCode + '\nvoid LocalCounter;', 'react');

  // 3. Export collisions with the component or its Props interface diagnose fail-closed.
  for (const exportName of ['LocalCounter', 'LocalCounterProps']) {
    const colliding = localCounterWithKeys({ exported: true, record: false, exportName });
    assert.throws(
      () => emitReact(colliding),
      (error) =>
        error.code === 'host-name' &&
        error.bindings.includes('ctx:settings') &&
        error.bindings.includes(colliding.id)
    );
  }

  // 4. Runtime check of the exported record key and the lean localOnly component.
  const window = setupDom(t);
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { HostValueError } = require('@proto.ui/compiler/support/react');
  const { Settings, LocalCounter } = load(exportedCode);

  const provider = Settings.createProvider({ label: 'alpha', count: 1 });
  assert.deepEqual(provider.getSnapshot(), { label: 'alpha', count: 1 });
  assert.ok(Object.isFrozen(provider.getSnapshot()));
  let notifications = 0;
  const unsub = provider.subscribe(() => {
    notifications++;
  });
  provider.publish({ label: 'alpha', count: 1 });
  assert.equal(notifications, 0, 'equal record publication must not notify subscribers');
  provider.publish({ label: 'beta', count: 2 });
  assert.equal(notifications, 1);
  assert.deepEqual(provider.getSnapshot(), { label: 'beta', count: 2 });
  assert.throws(() => provider.publish({ label: 123, count: 2 }), HostValueError);
  unsub();

  const host = window.document.createElement('main');
  window.document.body.append(host);
  const root = createRoot(host);
  try {
    await React.act(() => {
      root.render(React.createElement(LocalCounter));
    });
    const button = host.querySelector('button');
    assert.equal(button.textContent, 'zero');
    await React.act(() => {
      button.click();
      button.click();
    });
    assert.equal(button.textContent, 'two');
  } finally {
    await React.act(() => {
      root.unmount();
    });
    host.remove();
  }
});

test('composed Context provider retains localOnly keyed leaf state across Context updates', async (t) => {
  const ir = await produceAuthored(t, composedContextSource, 'ContextWithLocalLeaves');
  trapLegacyWriter(t);
  const window = setupDom(t);
  const React = require('react');
  const { createRoot } = require('react-dom/client');

  for (const minimumReact of ['18.3', '19.2']) {
    const { THEME, ContextWithLocalLeaves } = load(emitReact(ir, { minimumReact }));
    const host = window.document.createElement('main');
    window.document.body.append(host);
    const root = createRoot(host);
    const ref = { current: null };
    let unmounted = false;
    try {
      await React.act(() => {
        root.render(React.createElement(ContextWithLocalLeaves, { ref }));
      });
      const span = host.querySelector('span');
      const divider = host.querySelector('i');
      const button = host.querySelector('button');
      const handle = ref.current;
      assert.ok(handle);
      assert.equal(handle.mode, 'light');
      assert.equal(span.textContent, 'light');
      assert.equal(divider.textContent, '|');
      assert.equal(button.textContent, 'zero');

      // Advance the localOnly button leaf before updating parent Context.
      await React.act(() => {
        button.click();
      });
      assert.equal(button.textContent, 'one');
      assert.equal(span.textContent, 'light');

      // Publish a Context update through the parent action; localOnly leaf identity and state stay intact.
      let outcome;
      await React.act(() => {
        outcome = handle.setMode('dark');
      });
      assert.deepEqual(outcome, { status: 'committed' });
      assert.equal(handle.mode, 'dark');
      assert.equal(host.querySelector('span').textContent, 'dark');
      assert.equal(host.querySelector('i').textContent, '|');
      assert.equal(host.querySelector('button'), button);
      assert.equal(button.textContent, 'one');

      // Subsequent clicks on the localOnly leaf continue from its retained count.
      await React.act(() => {
        button.click();
      });
      assert.equal(button.textContent, 'two');
      assert.equal(host.querySelector('span').textContent, 'dark');

      // Exported THEME key remains usable directly by host code.
      const external = THEME.createProvider('ocean');
      assert.equal(external.getSnapshot(), 'ocean');

      await React.act(() => {
        root.unmount();
      });
      unmounted = true;
      assert.deepEqual(handle.setMode('after'), { status: 'disposed' });
    } finally {
      if (!unmounted) {
        await React.act(() => {
          root.unmount();
        });
      }
      host.remove();
    }
  }
});
