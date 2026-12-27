import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';

const require = createRequire(import.meta.url);

const fixtureFile = fileURLToPath(
  new URL('./fixtures/authoring-input/input.proto.ts.txt', import.meta.url)
);
const fixtureProject = fileURLToPath(
  new URL('./fixtures/authoring-input/tsconfig.json', import.meta.url)
);

function compileSource(source) {
  const program = createProtoProgram({
    rootNames: [fixtureFile],
    project: fixtureProject,
    sourceOverrides: { [fixtureFile]: source },
  });
  return produceComponentIR(program, { fileName: fixtureFile, exportName: 'default' });
}

test('inlineExpressionCalls and inlineExpression never duplicate, drop, or reorder context reads', async (t) => {
  const source = `
    import { createContextKey, definePrototype } from '@proto.ui/core/authoring';
    const A = createContextKey<number>('a');
    const B = createContextKey<number>('b');
    function dbl(x: number): number { return x + x; }
    function drop(_a: number, b: number): number { return b; }
    function diff(a: number, b: number): number { return b - a; }
    export default definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'wave5-inline-ctx',
      setup(def) {
        const a = def.context.consume(A);
        const b = def.context.consume(B);
        const out = def.state.define<number>('out', { initialize: () => 0 });
        const runDbl = def.action('runDbl', (run) => { run.set(out, dbl(run.get(a))); });
        const runDrop = def.action('runDrop', (run) => { run.set(out, drop(run.get(a), 1)); });
        const runDiff = def.action('runDiff', (run) => { run.set(out, diff(run.get(a), run.get(b))); });
        def.expose.action('runDbl', runDbl);
        def.expose.action('runDrop', runDrop);
        def.expose.action('runDiff', runDiff);
        def.expose.state('out', out);
        return (view) => view.el('div');
      },
    });
  `;
  const produced = compileSource(source, 'InlineCtx');
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));

  // Expose only the keys, so the caller can observe each native getter without
  // changing the authored helper bodies or parsing the generated module text.
  for (const key of produced.component.keys) key.exportName = key.binding.name;
  const { React, ref, trace, errors } = await mountObservedContexts(t, produced, { A: 3, B: 8 });
  for (const [action, expected, reads] of [
    ['runDbl', 6, ['a']],
    ['runDrop', 1, ['a']],
    ['runDiff', 5, ['a', 'b']],
  ]) {
    trace.length = 0;
    await React.act(async () => {
      assert.equal(ref.current[action]().status, 'committed');
    });
    assert.equal(ref.current.out, expected);
    assert.deepEqual(trace, reads, action);
  }
  assert.deepEqual(errors, []);
});

async function mountObservedContexts(t, produced, initials) {
  const reactCode = emitReact(produced.component);
  const window = new Window({ url: 'http://localhost/' });
  const globals = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'navigator'];
  const previous = new Map(
    [...globals, 'IS_REACT_ACT_ENVIRONMENT'].map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ])
  );
  for (const name of globals)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const errors = [];
  const root = createRoot(window.document.body.appendChild(window.document.createElement('main')), {
    onUncaughtError: (error) => errors.push(error),
  });
  t.after(async () => {
    await React.act(() => root.unmount());
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  const module = { exports: {} };
  const javascript = ts.transpileModule(reactCode, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('require', 'module', 'exports', javascript)(require, module, module.exports);
  const trace = [];
  const provider = (key, initial) => {
    const value = key.createProvider(initial);
    const read = value.getSnapshot;
    value.getSnapshot = () => {
      trace.push(key.debugName);
      return read();
    };
    return value;
  };
  const ref = React.createRef();
  const providers = Object.entries(initials).map(([name, initial]) => {
    const key = module.exports[name];
    return { key, value: provider(key, initial) };
  });
  await React.act(async () =>
    root.render(
      providers.reduceRight(
        (child, { key, value }) => React.createElement(key.Provider, { value }, child),
        React.createElement(module.exports[produced.component.name], { ref })
      )
    )
  );
  trace.length = 0;
  return { React, ref, trace, errors, providers: providers.map(({ value }) => value) };
}

test('empty conditionals, presence checks, and tagged matches read each Context once on every executed path', async (t) => {
  const source = `
    import { createContextKey, definePrototype, type Presence, type Result } from '@proto.ui/core/authoring';
    export const Flag = createContextKey<boolean>('flag');
    export const Maybe = createContextKey<Presence<number>>('maybe');
    export const Outcome = createContextKey<Result<number, string>>('outcome');
    export default definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'wave5-prune-ctx',
      setup(def) {
        const flag = def.context.consume(Flag);
        const maybe = def.context.consume(Maybe);
        const outcome = def.context.consume(Outcome);
        const out = def.state.define<number>('out', { initialize: () => 0 });
        const probe = def.action('probe', (run) => {
          if (run.get(flag)) {
          }
          const m = run.get(maybe);
          if (m.kind === 'present') {
          }
          const o = run.get(outcome);
          if (o.kind === 'ok') {
          } else {
          }
          run.set(out, 1);
        });
        def.expose.action('probe', probe);
        def.expose.state('out', out);
        return (view) => view.el('div');
      },
    });
  `;
  const produced = compileSource(source, 'PruneCtx');
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));

  const {
    React,
    ref,
    trace,
    errors,
    providers: [flag, maybe, outcome],
  } = await mountObservedContexts(t, produced, {
    Flag: false,
    Maybe: { kind: 'omitted' },
    Outcome: { kind: 'err', error: 'missing' },
  });
  // Cover both empty-if arms, omitted/present, and both tagged cases independently.
  for (const boolean of [false, true])
    for (const presence of [{ kind: 'omitted' }, { kind: 'present', value: 7 }])
      for (const result of [
        { kind: 'err', error: 'missing' },
        { kind: 'ok', value: 9 },
      ]) {
        await React.act(async () => {
          flag.publish(boolean);
          maybe.publish(presence);
          outcome.publish(result);
        });
        trace.length = 0;
        let dispatched;
        await React.act(async () => {
          dispatched = ref.current.probe();
        });
        assert.equal(dispatched.status, 'committed');
        assert.equal(ref.current.out, 1);
        assert.deepEqual(
          trace,
          ['flag', 'maybe', 'outcome'],
          JSON.stringify([boolean, presence, result])
        );
      }
  assert.deepEqual(errors, []);
  const vueCode = emitVue3(produced.component);
  assert.match(vueCode, /if\s*\(/, `emitted Vue 3 dropped empty conditional:\n${vueCode}`);
  const wcCode = emitWebComponents(produced.component);
  assert.match(wcCode, /if\s*\(/, `emitted Web Components dropped empty conditional:\n${wcCode}`);
});

test('native button with aria-disabled keeps press.commit on bindPress instead of unguarded view.activate', () => {
  const source = `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution: {kind:'declared', tag:'button'}, layout:{kind:'explicit',targets:{react:'inline-block',vue3:'inline-block',vue2:'inline-block','web-components':'inline-block',gpui:'box',flutter:'box'}}}, name: 'wave5-aria-disabled-btn',
      setup(def) {
        const props = def.props.define({ disabled: { type: 'boolean', default: false } });
        const count = def.state.define<number>('count', { initialize: () => 0 });
        const accessible = asAccessible();
        accessible.role('button');
        accessible.state('disabled', props.disabled);
        const inc = def.action('inc', (run) => { run.set(count, run.get(count) + 1); });
        def.event.on('press.commit', inc);
        def.expose.state('count', count);
        return () => null;
      },
    });
  `;
  const produced = compileSource(source, 'AriaDisabledBtn');
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));

  assert.equal(produced.component.view.activate, undefined);
  assert.ok(
    produced.component.connections?.some((c) => c.event === 'press.commit'),
    'press.commit should remain in connections when accessible.disabled is present'
  );
  for (const [label, code] of [
    ['react', emitReact(produced.component)],
    ['vue3', emitVue3(produced.component)],
  ]) {
    assert.match(code, /bindPress\(/, `[${label}] should emit guarded bindPress`);
    assert.doesNotMatch(code, /onClick:/, `[${label}] should not emit unguarded native onClick`);
  }
});

test('value-returning clock helper reports structured producer/effectful-result instead of invalid pure IR', () => {
  const source = `
    import { definePrototype, type ActionContext } from '@proto.ui/core/authoring';
    function stamp(run: ActionContext): number {
      return run.now();
    }
    export default definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'wave5-clock-helper',
      setup(def) {
        const last = def.state.define<number>('last', { initialize: () => 0 });
        const mark = def.action('mark', (run) => {
          run.set(last, stamp(run));
        });
        def.expose.action('mark', mark);
        def.expose.state('last', last);
        return (view) => view.el('div');
      },
    });
  `;
  const produced = compileSource(source, 'ClockHelper');
  assert.equal(produced.status, 'unavailable');
  assert.ok(
    produced.diagnostics.some((d) => d.capabilityKey === 'producer/effectful-result'),
    `expected producer/effectful-result diagnostic, got: ${JSON.stringify(produced.diagnostics)}`
  );
  assert.ok(
    !produced.diagnostics.some((d) => d.ruleId === 'proto/checked-ir'),
    `must not fail with internal checked-ir error: ${JSON.stringify(produced.diagnostics)}`
  );
});

test('non-generic type alias of Presence<TaggedUnion> compiles cleanly while true Presence cycles remain rejected', () => {
  const validAliasSource = `
    import { definePrototype, type Presence, type Result } from '@proto.ui/core/authoring';
    type MaybeResult = Presence<Result<number, string>>;
    export default definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'wave5-presence-alias',
      setup(def) {
        def.expose.event<MaybeResult>('done');
        return (view) => view.el('div');
      },
    });
  `;
  const directSource = `
    import { definePrototype, type Presence, type Result } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'wave5-presence-direct',
      setup(def) {
        def.expose.event<Presence<Result<number, string>>>('done');
        return (view) => view.el('div');
      },
    });
  `;
  const cyclicSource = `
    import { definePrototype, type Presence } from '@proto.ui/core/authoring';
    interface Node { readonly next: Presence<Node>; }
    type Loop = Presence<Node>;
    export default definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'wave5-presence-cycle',
      setup(def) {
        def.expose.event<Loop>('done');
        return (view) => view.el('div');
      },
    });
  `;

  const aliased = compileSource(validAliasSource, 'PresenceAlias');
  const direct = compileSource(directSource, 'PresenceDirect');
  assert.equal(aliased.status, 'produced', JSON.stringify(aliased.diagnostics));
  assert.equal(direct.status, 'produced', JSON.stringify(direct.diagnostics));
  assert.deepEqual(
    aliased.component.types.map((t) => t.kind),
    direct.component.types.map((t) => t.kind)
  );

  const cyclic = compileSource(cyclicSource, 'PresenceCycle');
  assert.equal(cyclic.status, 'unavailable');
  assert.ok(
    cyclic.diagnostics.some((d) => d.capabilityKey === 'producer/recursive-data'),
    `expected producer/recursive-data for cyclic alias, got: ${JSON.stringify(cyclic.diagnostics)}`
  );
});
