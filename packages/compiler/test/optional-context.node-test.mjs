import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { ElementProvider } from '../src/support/elements.ts';
import { lowerReference } from './reference/lower.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const runReference = (ir, options) => lowerReference(ir)(options);

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const compilerRoot = path.resolve(import.meta.dirname, '..');

function produce(source, exportName = 'default', publicName) {
  const entry = path.join(import.meta.dirname, '__optional_context_test.proto.ts');
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(program, { fileName: entry, exportName, publicName });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

async function loadGeneratedModule(code, { jsx = false, external = [] } = {}) {
  const bundled = await build({
    stdin: {
      contents: code,
      resolveDir: compilerRoot,
      loader: jsx ? 'tsx' : 'ts',
    },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: jsx ? 'automatic' : undefined,
    external,
    write: false,
    plugins: [
      {
        name: 'compiler-support-alias',
        setup(b) {
          b.onResolve({ filter: /^@proto\.ui\/compiler\/support\// }, (args) => {
            const sub = args.path.slice('@proto.ui/compiler/support/'.length);
            const target =
              sub === 'react'
                ? path.join(compilerRoot, 'src/support/react/index.ts')
                : sub.startsWith('react/')
                  ? path.join(compilerRoot, 'src/support', `${sub}.ts`)
                  : path.join(compilerRoot, 'src/support', `${sub}.ts`);
            return { path: target };
          });
        },
      },
    ],
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', bundled.outputFiles[0].text);
  fn(require, mod, mod.exports);
  return mod.exports;
}

function withHappyDom(fn) {
  const win = new Window();
  const prev = new Map();
  const globals = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'Node',
    'Text',
    'Event',
    'CustomEvent',
    'MutationObserver',
    'customElements',
    'SVGElement',
    'DocumentFragment',
    'navigator',
    'IS_REACT_ACT_ENVIRONMENT',
  ];
  for (const key of globals) {
    prev.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  const assign = (key, value) =>
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  assign('window', win);
  assign('document', win.document);
  assign('HTMLElement', win.HTMLElement);
  assign('Element', win.Element);
  assign('Node', win.Node);
  assign('Text', win.Text);
  assign('Event', win.Event);
  assign('CustomEvent', win.CustomEvent);
  assign('MutationObserver', win.MutationObserver);
  assign('customElements', win.customElements);
  assign('SVGElement', win.SVGElement);
  assign('DocumentFragment', win.DocumentFragment);
  assign('navigator', win.navigator);
  assign('IS_REACT_ACT_ENVIRONMENT', true);

  const restore = () => {
    for (const [key, desc] of prev) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
    win.happyDOM.close();
  };

  try {
    const result = fn(win);
    if (result && typeof result.then === 'function') {
      return result.finally(restore);
    }
    restore();
    return result;
  } catch (err) {
    restore();
    throw err;
  }
}

const OPTIONAL_READER_SOURCE = `
import {
  createContextKey,
  definePrototype,
  equals,
  type Option,
} from '@proto.ui/core/authoring';

export const LABEL = createContextKey<string>('label');
export const FLAG = createContextKey<boolean>('flag');
export const COUNT = createContextKey<number>('count');
export const NESTED = createContextKey<Option<string>>('nested');

export const OptionalReader = definePrototype({
  name: 'optional-reader',
  setup(def) {
    const label = def.context.consumeOptional(LABEL);
    const flag = def.context.consumeOptional(FLAG);
    const count = def.context.consumeOptional(COUNT);
    const nested = def.context.consumeOptional(NESTED);

    const seen = def.expose.event<string>('seen');
    const summary = def.derive('summary', (read) => {
      const l = read.get(label);
      const f = read.get(flag);
      const c = read.get(count);
      const n = read.get(nested);
      const ls = l.kind === 'some' ? 'some:' + l.value : 'none';
      const fs = f.kind === 'some' ? (f.value ? 'some:true' : 'some:false') : 'none';
      const cs = c.kind === 'some' ? (c.value === 0 ? 'some:0' : 'some:nonzero') : 'none';
      const ns =
        n.kind === 'none'
          ? 'none'
          : n.value.kind === 'none'
            ? 'some:inner-none'
            : 'some:inner-some:' + n.value.value;
      return ls + '|' + fs + '|' + cs + '|' + ns;
    });

    const isLabelAbsent = def.derive('isLabelAbsent', (read) =>
      equals(read.get(label), { kind: 'none' })
    );

    const report = def.action('report', (run) => {
      run.emit(seen, run.get(summary));
    });
    def.observe([label, flag, count, nested], report);

    def.expose.state('summary', summary);
    def.expose.state('isLabelAbsent', isLabelAbsent);
    def.expose.state('label', label);
    return (r) => r.el('span', {}, [r.get(summary)]);
  },
});

export const RequiredReader = definePrototype({
  name: 'required-reader',
  setup(def) {
    const label = def.context.consume(LABEL);
    def.expose.state('label', label);
    return (r) => r.el('span', {}, [r.get(label)]);
  },
});

export const MixedReader = definePrototype({
  name: 'mixed-reader',
  setup(def) {
    const req = def.context.consume(LABEL);
    const opt = def.context.consumeOptional(FLAG);
    const textOut = def.derive('textOut', (read) => {
      const f = read.get(opt);
      return read.get(req) + ':' + (f.kind === 'some' ? (f.value ? 'T' : 'F') : 'N');
    });
    def.expose.state('textOut', textOut);
    return (r) => r.el('span', {}, [r.get(textOut)]);
  },
});

export const DynamicProvider = definePrototype({
  name: 'dynamic-provider',
  setup(def) {
    const props = def.props.define({
      initial: { type: 'string', default: '' },
    });
    const value = def.state.define<string>('value', {
      initialize: (read) => read.get(props.initial),
    });
    def.context.provide(LABEL, (read) => read.get(value));
    def.expose.action(
      'setValue',
      def.action<[string], void>('setValue', (run, next) => run.set(value, next))
    );
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const FalsyProvider = definePrototype({
  name: 'falsy-provider',
  setup(def) {
    def.context.provide(LABEL, () => '');
    def.context.provide(FLAG, () => false);
    def.context.provide(COUNT, () => 0);
    def.context.provide(NESTED, (): Option<string> => ({ kind: 'none' }));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;

const ACTION_SOURCE = `${OPTIONAL_READER_SOURCE}
export const Owner = definePrototype({
  name: 'action-provider',
  setup(def) {
    const seed = def.state.define<number>('seed', { initialize: () => 4 });
    const seen = def.state.define<number>('seen', { initialize: () => 0 });
    const pair = def.state.define<{ left: number; right: number }>('pair', {
      initialize: () => ({ left: 1, right: 2 }),
    });
    def.context.provide(COUNT, read => read.get(seed));
    def.expose.state('pair', pair);
    def.expose.action('replace', def.action('replace', run => {
      const previous = run.get(pair);
      run.set(pair, { ...previous, right: run.context.read(COUNT) });
    }));
    def.expose.state('seed', seed);
    def.expose.state('seen', seen);
    def.expose.action('advance', def.action('advance', (run) => {
      const old = run.context.read(COUNT);
      run.context.update(COUNT, old + 1);
      run.context.update(COUNT, previous => previous + old);
      run.set(seen, run.context.read(COUNT));
    }));
    return r => r.el('div');
  },
});
export const Reader = definePrototype({
  name: 'action-reader',
  setup(def) {
    def.context.consume(COUNT);
    const seen = def.state.define<number>('seen', { initialize: () => 0 });
    def.expose.state('seen', seen);
    def.expose.action('refresh', def.action('refresh', run => run.set(seen, run.context.read(COUNT))));
    return r => r.el('div');
  },
});
`;

test('action Context reads follow provider replacement and local updates keep the seed intact', () => {
  const reader = produce(ACTION_SOURCE, 'Reader', 'Reader');
  const key = reader.consumes[0].key;
  const child = runReference(reader, { context: { [key]: 2 } });
  child.handle.refresh();
  assert.equal(child.handle.seen, 2);
  child.updateContext({ [key]: 8 });
  child.handle.refresh();
  assert.equal(child.handle.seen, 8);

  const owner = produce(ACTION_SOURCE, 'Owner', 'Owner');
  const first = runReference(owner);
  const second = runReference(owner);
  first.handle.advance();
  assert.equal(first.handle.seen, 9);
  first.handle.advance();
  assert.equal(first.handle.seen, 19);
  assert.equal(first.handle.seed, 4);
  first.handle.replace();
  assert.deepEqual(first.handle.pair, { left: 1, right: 19 });
  second.handle.advance();
  assert.equal(second.handle.seen, 9);
  const option = produce(
    `${OPTIONAL_READER_SOURCE}
export const Selection = definePrototype({
  name: 'selection',
  setup(def) {
    const result = def.state.define<Option<string>>('result', { initialize: () => ({ kind: 'none' }) });
    def.context.provide(NESTED, (): Option<string> => ({ kind: 'none' }));
    def.expose.state('result', result);
    def.expose.action('toggle', def.action('toggle', run => {
      run.context.update(NESTED, (previous): Option<string> =>
        previous.kind === 'none' ? { kind: 'some', value: '' } : { kind: 'none' });
      run.set(result, run.context.read(NESTED));
    }));
    return r => r.el('div');
  },
});`,
    'Selection',
    'Selection'
  );
  const selected = runReference(option);
  selected.handle.toggle();
  assert.deepEqual(selected.handle.result, { kind: 'some', value: '' });
  selected.handle.toggle();
  assert.deepEqual(selected.handle.result, { kind: 'none' });

  for (const ir of [reader, owner, option]) {
    typecheckNativeModule(emitReact(ir), 'react');
    typecheckNativeModule(emitVue3(ir), 'vue3');
    typecheckNativeModule(emitVue2(ir), 'vue2');
    typecheckNativeModule(emitWebComponents(ir), 'web-components');
    assert.ok(emitGpui(ir));
    assert.ok(emitFlutter(ir));
  }
});

test('compiled React publishes the final local replacement to an existing child', async () => {
  const source = `${OPTIONAL_READER_SOURCE}
const Caption = definePrototype({
  name: 'caption',
  setup(def) {
    const text = def.context.consume(LABEL);
    return view => view.el('span', {}, [view.get(text)]);
  },
});
export const CaptionOwner = definePrototype({
  name: 'caption-owner',
  setup(def) {
    def.context.provide(LABEL, () => 'initial');
    def.expose.action('append', def.action('append', run => {
      run.context.update(LABEL, previous => previous + '-a');
      run.context.update(LABEL, run.context.read(LABEL) + '-b');
    }));
    return view => view.el('div', {}, [view.child(Caption, { key: 'caption', props: {} })]);
  },
});`;
  const { CaptionOwner } = await loadGeneratedModule(
    emitReact(produce(source, 'CaptionOwner', 'CaptionOwner')),
    { jsx: true, external: ['react', 'react-dom'] }
  );
  await withHappyDom(async (win) => {
    const container = win.document.body.appendChild(win.document.createElement('div'));
    const root = createRoot(container);
    const ref = React.createRef();
    const actSync = (fn) => React.act(() => flushSync(fn));
    try {
      actSync(() => root.render(React.createElement(CaptionOwner, { ref })));
      const child = container.querySelector('span');
      assert.equal(child.textContent, 'initial');
      actSync(() => ref.current.append());
      assert.equal(child.textContent, 'initial-a-b');
      actSync(() => ref.current.append());
      assert.equal(child.textContent, 'initial-a-b-a-b');
      assert.equal(container.querySelector('span'), child);
    } finally {
      actSync(() => root.unmount());
    }
  });
});

test('action Context refuses to freeze reactive seeds or write through an ancestor', () => {
  for (const [name, source, expected] of [
    ['Owner', ACTION_SOURCE.replace('const old =', 'run.set(seed, 2); const old ='), /can change/],
    [
      'Reader',
      ACTION_SOURCE.replace(
        'run.set(seen, run.context.read(COUNT))));',
        'run.context.update(COUNT, 2)));'
      ),
      /ancestor provider/,
    ],
  ]) {
    assert.throws(() => produce(source, name, name), expected);
  }
});

test('producer, IR validation, and middle-end contextRequirements distinguish optional vs required context', () => {
  const optIR = produce(OPTIONAL_READER_SOURCE, 'OptionalReader', 'OptionalReader');
  assert.equal(optIR.consumes.length, 4);
  for (const read of optIR.consumes) {
    assert.equal(read.optional, true);
    const dt = optIR.types[Number(read.binding.type.slice(5))];
    assert.equal(dt.kind, 'tagged');
    assert.equal(dt.discriminant, 'kind');
    assert.deepEqual(
      dt.cases.map((c) => c.tag),
      ['none', 'some']
    );
  }

  // Optional-only keys must NOT appear in contextRequirements.
  const optUnit = analyzeComponent(optIR, 'gpui');
  assert.deepEqual(optUnit.contextRequirements.get(optIR.id), []);

  // Mixed component requires ONLY the required key.
  const mixedIR = produce(OPTIONAL_READER_SOURCE, 'MixedReader', 'MixedReader');
  const mixedUnit = analyzeComponent(mixedIR, 'gpui');
  const mixedReqs = mixedUnit.contextRequirements.get(mixedIR.id);
  assert.equal(mixedReqs.length, 1);
  assert.equal(mixedReqs[0].key, mixedIR.consumes.find((c) => !c.optional).key);

  // Negative IR validation: invalid optional flag or non-Option binding type is rejected.
  const badFlag = structuredClone(optIR);
  badFlag.consumes[0].optional = false;
  assert.throws(() => validateComponent(badFlag), /Context read optional must be true/);

  const badType = structuredClone(optIR);
  badType.consumes[0].binding.type = 'text';
  assert.throws(() => validateComponent(badType), /must have Option<text> type/);
});

test('reference interpreter executes optional context absent/falsy/Option.none/updates and fails closed on missing required context', () => {
  const optIR = produce(OPTIONAL_READER_SOURCE, 'OptionalReader', 'OptionalReader');
  const labelKey = optIR.keys.find((k) => k.debugName === 'label').binding.id;
  const flagKey = optIR.keys.find((k) => k.debugName === 'flag').binding.id;
  const countKey = optIR.keys.find((k) => k.debugName === 'count').binding.id;
  const nestedKey = optIR.keys.find((k) => k.debugName === 'nested').binding.id;

  const seen = [];
  const absent = runReference(optIR, {
    listeners: { seen: (v) => seen.push(v) },
  });
  assert.equal(absent.handle.summary, 'none|none|none|none');
  assert.equal(absent.handle.isLabelAbsent, true);
  assert.deepEqual(absent.handle.label, { kind: 'none' });
  assert.deepEqual(seen, []);

  // Mount providers with empty/falsy/Option.none values: NEVER conflated with absent.
  absent.updateContext({
    [labelKey]: '',
    [flagKey]: false,
    [countKey]: 0,
    [nestedKey]: { kind: 'none' },
  });
  assert.equal(absent.handle.summary, 'some:|some:false|some:0|some:inner-none');
  assert.equal(absent.handle.isLabelAbsent, false);
  assert.deepEqual(absent.handle.label, { kind: 'some', value: '' });
  assert.deepEqual(seen, ['some:|some:false|some:0|some:inner-none']);

  // Update provider value, then remove provider back to absent.
  absent.updateContext({ [labelKey]: 'hello', [nestedKey]: { kind: 'some', value: 'v' } });
  assert.equal(absent.handle.summary, 'some:hello|some:false|some:0|some:inner-some:v');
  absent.updateContext({ [labelKey]: undefined });
  assert.equal(absent.handle.summary, 'none|some:false|some:0|some:inner-some:v');
  assert.equal(absent.handle.isLabelAbsent, true);

  // Independent negative test: required consume still fails closed when provider is missing.
  const reqIR = produce(OPTIONAL_READER_SOURCE, 'RequiredReader', 'RequiredReader');
  assert.throws(
    () => runReference(reqIR),
    (err) => err?.code === 'missing-provider'
  );
});

test('compiled React optional context typechecks and executes live (absent, falsy, shadowing, replacement, unmount, negative required)', async () => {
  const optIR = produce(OPTIONAL_READER_SOURCE, 'OptionalReader', 'OptionalReader');
  const reqIR = produce(OPTIONAL_READER_SOURCE, 'RequiredReader', 'RequiredReader');
  const optCode = emitReact(optIR);
  const reqCode = emitReact(reqIR);

  typecheckNativeModule(optCode, 'react');
  typecheckNativeModule(reqCode, 'react');

  const optMod = await loadGeneratedModule(optCode, {
    jsx: true,
    external: ['react', 'react-dom'],
  });
  const reqMod = await loadGeneratedModule(reqCode, {
    jsx: true,
    external: ['react', 'react-dom'],
  });
  const { LABEL, FLAG, COUNT, NESTED, OptionalReader } = optMod;
  const { RequiredReader } = reqMod;

  await withHappyDom(async (win) => {
    const container = win.document.createElement('div');
    win.document.body.appendChild(container);
    const root = createRoot(container);

    const ref = React.createRef();
    const seen = [];
    const h = React.createElement;
    const actSync = (fn) => React.act(() => flushSync(fn));

    // 1. Absent provider -> { kind: 'none' }
    actSync(() => root.render(h(OptionalReader, { ref, onSeen: (v) => seen.push(v) })));
    assert.equal(container.textContent, 'none|none|none|none');
    assert.equal(ref.current.isLabelAbsent, true);
    assert.deepEqual(ref.current.label, { kind: 'none' });
    assert.deepEqual(seen, []);

    // 2. Provided falsy/empty/Option.none values -> distinct from absent!
    const labelP = LABEL.createProvider('');
    const flagP = FLAG.createProvider(false);
    const countP = COUNT.createProvider(0);
    const nestedP = NESTED.createProvider({ kind: 'none' });

    const renderWith = (activeLabelProvider, outerLabelProvider) => {
      let node = h(OptionalReader, { ref, onSeen: (v) => seen.push(v) });
      if (activeLabelProvider) node = h(LABEL.Provider, { value: activeLabelProvider }, node);
      if (outerLabelProvider) node = h(LABEL.Provider, { value: outerLabelProvider }, node);
      node = h(
        FLAG.Provider,
        { value: flagP },
        h(COUNT.Provider, { value: countP }, h(NESTED.Provider, { value: nestedP }, node))
      );
      actSync(() => root.render(node));
    };

    renderWith(labelP, null);
    assert.equal(container.textContent, 'some:|some:false|some:0|some:inner-none');
    assert.equal(ref.current.isLabelAbsent, false);
    assert.deepEqual(ref.current.label, { kind: 'some', value: '' });

    // 3. Nearest-ancestor shadowing: inner shadows outer.
    const outerP = LABEL.createProvider('outer');
    const innerP = LABEL.createProvider('inner');
    renderWith(innerP, outerP);
    assert.equal(container.textContent, 'some:inner|some:false|some:0|some:inner-none');
    actSync(() => outerP.publish('outer-ignored'));
    assert.equal(container.textContent, 'some:inner|some:false|some:0|some:inner-none');
    actSync(() => innerP.publish('inner-next'));
    assert.equal(container.textContent, 'some:inner-next|some:false|some:0|some:inner-none');

    // 4. Provider replacement: swap innerP -> altP; old innerP updates must NOT reach consumer.
    const altP = LABEL.createProvider('alt');
    renderWith(altP, outerP);
    assert.equal(container.textContent, 'some:alt|some:false|some:0|some:inner-none');
    const seenBeforeOldPublish = seen.length;
    actSync(() => innerP.publish('stale-from-inner'));
    assert.equal(seen.length, seenBeforeOldPublish);
    assert.equal(container.textContent, 'some:alt|some:false|some:0|some:inner-none');
    actSync(() => altP.publish('alt-2'));
    assert.equal(container.textContent, 'some:alt-2|some:false|some:0|some:inner-none');

    // 5. Remove inner provider -> falls back to outer, then remove outer -> absent { kind: 'none' }.
    renderWith(null, outerP);
    assert.equal(container.textContent, 'some:outer-ignored|some:false|some:0|some:inner-none');
    renderWith(null, null);
    assert.equal(container.textContent, 'none|some:false|some:0|some:inner-none');
    assert.equal(ref.current.isLabelAbsent, true);

    // 6. Unmount consumer -> later provider publish causes zero updates.
    renderWith(altP, null);
    const seenBeforeUnmount = seen.length;
    actSync(() => root.unmount());
    altP.publish('after-unmount');
    assert.equal(seen.length, seenBeforeUnmount);

    // 7. Independent negative test: required consumer without provider throws MissingProviderError.
    const reqContainer = win.document.createElement('div');
    win.document.body.appendChild(reqContainer);
    let caught;
    const reqRoot = createRoot(reqContainer, {
      onUncaughtError(err) {
        caught = err;
      },
    });
    try {
      actSync(() => reqRoot.render(h(RequiredReader)));
    } catch (err) {
      caught ??= err;
    } finally {
      actSync(() => reqRoot.unmount());
    }
    assert.equal(caught?.code, 'missing-provider');
  });
});

test('compiled Vue 3 & Vue 2 typecheck and Vue 3 executes optional context live + required fails closed', async () => {
  const optIR = produce(OPTIONAL_READER_SOURCE, 'OptionalReader', 'OptionalReader');
  const reqIR = produce(OPTIONAL_READER_SOURCE, 'RequiredReader', 'RequiredReader');
  const vue3Opt = emitVue3(optIR);
  const vue3Req = emitVue3(reqIR);
  const vue2Opt = emitVue2(optIR);
  const vue2Req = emitVue2(reqIR);

  typecheckNativeModule(vue3Opt, 'vue3');
  typecheckNativeModule(vue3Req, 'vue3');
  typecheckNativeModule(vue2Opt, 'vue2');
  typecheckNativeModule(vue2Req, 'vue2');

  await withHappyDom(async (win) => {
    // Load Vue after happy-dom sets globalThis.document so @vue/runtime-dom binds to win.document.
    const Vue = require('vue');
    const optMod = await loadGeneratedModule(vue3Opt, { external: ['vue'] });
    const reqMod = await loadGeneratedModule(vue3Req, { external: ['vue'] });
    const { LABEL, FLAG, COUNT, NESTED, OptionalReader } = optMod;
    const { RequiredReader } = reqMod;

    // 1. Absent provider
    const el1 = win.document.createElement('div');
    win.document.body.appendChild(el1);
    const app1 = Vue.createApp(OptionalReader);
    app1.mount(el1);
    assert.equal(el1.textContent, 'none|none|none|none');
    app1.unmount();

    // 2. Provided falsy/empty/Option.none + reactive update
    const el2 = win.document.createElement('div');
    win.document.body.appendChild(el2);
    const labelRef = Vue.ref('');
    const Host = Vue.defineComponent({
      setup() {
        Vue.provide(LABEL, () => labelRef.value);
        Vue.provide(FLAG, () => false);
        Vue.provide(COUNT, () => 0);
        Vue.provide(NESTED, () => ({ kind: 'none' }));
        return () => Vue.h(OptionalReader);
      },
    });
    const app2 = Vue.createApp(Host);
    app2.mount(el2);
    assert.equal(el2.textContent, 'some:|some:false|some:0|some:inner-none');
    labelRef.value = 'vue-next';
    await Vue.nextTick();
    assert.equal(el2.textContent, 'some:vue-next|some:false|some:0|some:inner-none');
    app2.unmount();

    // 3. Independent negative test: required consumer without provider throws MissingProviderError
    const el3 = win.document.createElement('div');
    win.document.body.appendChild(el3);
    const app3 = Vue.createApp(RequiredReader);
    let captured;
    app3.config.errorHandler = (err) => {
      captured = err;
    };
    app3.config.warnHandler = () => {};
    try {
      app3.mount(el3);
    } catch (err) {
      captured = err;
    }
    assert.equal(captured?.code, 'missing-provider');
    app3.unmount();
  });
});

test('compiled Web Components optional context typechecks and tracks DOM reparenting (absent <-> provider <-> shadow <-> absent)', async () => {
  const optIR = produce(OPTIONAL_READER_SOURCE, 'OptionalReader', 'OptionalReader');
  const reqIR = produce(OPTIONAL_READER_SOURCE, 'RequiredReader', 'RequiredReader');
  const dynIR = produce(OPTIONAL_READER_SOURCE, 'DynamicProvider', 'DynamicProvider');
  const falsyIR = produce(OPTIONAL_READER_SOURCE, 'FalsyProvider', 'FalsyProvider');

  const optCode = emitWebComponents(optIR);
  const reqCode = emitWebComponents(reqIR);
  const dynCode = emitWebComponents(dynIR);
  const falsyCode = emitWebComponents(falsyIR);

  typecheckNativeModule(optCode, 'web-components');
  typecheckNativeModule(reqCode, 'web-components');
  typecheckNativeModule(dynCode, 'web-components');
  typecheckNativeModule(falsyCode, 'web-components');

  await withHappyDom(async (win) => {
    const mod = await loadGeneratedModule(optCode);
    const reqMod = await loadGeneratedModule(reqCode);

    const optTag = 'pui-fr2-opt-reader';
    const reqTag = 'pui-fr2-req-reader';

    win.customElements.define(optTag, mod.OptionalReader);
    win.customElements.define(reqTag, reqMod.RequiredReader);

    const seen = [];
    const reader = win.document.createElement(optTag);
    reader.addEventListener('seen', (e) => seen.push(e.detail));

    // 1. Standalone in document.body -> absent { kind: 'none' }
    win.document.body.appendChild(reader);
    assert.equal(reader.summary, 'none|none|none|none');
    assert.equal(reader.isLabelAbsent, true);
    assert.deepEqual(reader.label, { kind: 'none' });

    // 2. Move into falsy/empty/Option.none provider host -> distinct from absent!
    const falsyHost = win.document.createElement('div');
    new ElementProvider(falsyHost, mod.LABEL, () => '');
    new ElementProvider(falsyHost, mod.FLAG, () => false);
    new ElementProvider(falsyHost, mod.COUNT, () => 0);
    new ElementProvider(falsyHost, mod.NESTED, () => ({ kind: 'none' }));
    win.document.body.appendChild(falsyHost);
    falsyHost.appendChild(reader);
    assert.equal(reader.summary, 'some:|some:false|some:0|some:inner-none');
    assert.equal(reader.isLabelAbsent, false);
    assert.deepEqual(reader.label, { kind: 'some', value: '' });
    assert.equal(seen.at(-1), 'some:|some:false|some:0|some:inner-none');

    // 3. Nested providers (outer & inner shadowing) + provider update + unsubscription on move
    let outerVal = 'outer';
    let innerVal = 'inner';
    const outer = win.document.createElement('div');
    const outerProv = new ElementProvider(outer, mod.LABEL, () => outerVal);
    const inner = win.document.createElement('div');
    const innerProv = new ElementProvider(inner, mod.LABEL, () => innerVal);
    win.document.body.appendChild(outer);
    outer.appendChild(inner);
    inner.appendChild(reader);
    assert.equal(reader.summary, 'some:inner|none|none|none');

    // Outer update ignored while inner shadows outer
    const seenBeforeOuter = seen.length;
    outerVal = 'outer-2';
    outerProv.publish();
    assert.equal(seen.length, seenBeforeOuter);
    assert.equal(reader.summary, 'some:inner|none|none|none');

    // Inner update reaches reader
    innerVal = 'inner-2';
    innerProv.publish();
    assert.equal(reader.summary, 'some:inner-2|none|none|none');
    assert.equal(seen.at(-1), 'some:inner-2|none|none|none');

    // Move back to document.body -> unsubscribes from inner and transitions reactively to absent!
    win.document.body.appendChild(reader);
    assert.equal(reader.summary, 'none|none|none|none');
    assert.equal(reader.isLabelAbsent, true);
    assert.equal(seen.at(-1), 'none|none|none|none');

    // Inner update after move must NOT reach detached-from-provider reader!
    const seenAfterMove = seen.length;
    innerVal = 'inner-stale';
    innerProv.publish();
    assert.equal(seen.length, seenAfterMove);
    assert.equal(reader.summary, 'none|none|none|none');

    // 4. Independent negative test: required reader outside any provider throws MissingProviderError
    const reqEl = win.document.createElement(reqTag);
    assert.throws(
      () => {
        win.document.body.appendChild(reqEl);
        void reqEl.label;
      },
      (err) => err?.code === 'missing-provider'
    );
  });
});

test('GPUI (Rust) and Flutter (Dart) emit optional context without required preflight while preserving required guards', () => {
  const optIR = produce(OPTIONAL_READER_SOURCE, 'OptionalReader', 'OptionalReader');
  const mixedIR = produce(OPTIONAL_READER_SOURCE, 'MixedReader', 'MixedReader');

  const gpuiOpt = emitGpui(optIR);
  assert.match(gpuiOpt, /context_0:\s*Option<pc::BoundContext<__PuiContextKey0>>/);
  assert.match(gpuiOpt, /match &self\.context_0/);
  assert.match(gpuiOpt, /scope\s*\.providers\s*\.provider_0\s*\.as_ref\(\)\s*\.map\(/);
  assert.doesNotMatch(gpuiOpt, /return Err\(MissingContext\s*\{/);

  const gpuiMixed = emitGpui(mixedIR);
  // Required key (index 0) uses direct BoundContext + MissingContext preflight; optional key (index 1) uses Option<BoundContext>.
  assert.match(gpuiMixed, /context_0:\s*pc::BoundContext<__PuiContextKey0>/);
  assert.match(gpuiMixed, /context_1:\s*Option<pc::BoundContext<__PuiContextKey1>>/);
  assert.match(gpuiMixed, /MissingContext\s*\{/);

  const flutterOpt = emitFlutter(optIR);
  assert.match(flutterOpt, /ProtoContextSource<String>\?\s+_ctx_label;/);
  assert.match(flutterOpt, /LABEL\.tryReadOnce\(context\)/);
  assert.match(flutterOpt, /LABEL\.tryDepend\(context\)/);
  assert.doesNotMatch(flutterOpt, /LABEL\.readOnce\(/);
  assert.doesNotMatch(flutterOpt, /LABEL\.depend\(/);

  const flutterMixed = emitFlutter(mixedIR);
  assert.match(flutterMixed, /late ProtoContextSource<String>\s+_ctx_label;/);
  assert.match(flutterMixed, /ProtoContextSource<bool>\?\s+_ctx_flag;/);
  assert.match(flutterMixed, /LABEL\.readOnce\(context,/);
  assert.match(flutterMixed, /FLAG\.tryReadOnce\(context\)/);
  assert.match(flutterMixed, /FLAG\.tryDepend\(context\)/);
});

test('live React Adapter runs optional context (absent, falsy, shadowing, updates) and fails closed on missing required context', async () => {
  const reactAdapterEntry = path.join(repoRoot, 'packages/adapters/react/src/index.ts');
  const bundled = await build({
    entryPoints: [reactAdapterEntry],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: [
      'react',
      'react-dom',
      '@proto.ui/core',
      '@proto.ui/core/authoring',
      '@proto.ui/core/internal',
    ],
    write: false,
  });
  const adapterMod = { exports: {} };
  new Function('require', 'module', 'exports', bundled.outputFiles[0].text)(
    require,
    adapterMod,
    adapterMod.exports
  );
  const { createReactAdapter } = adapterMod.exports;
  const { createContextKey, definePrototype } = require('@proto.ui/core/authoring');

  const KEY = createContextKey('adapter-opt');
  const REQ = createContextKey('adapter-req');

  const Provider = definePrototype({
    name: 'adapter-provider',
    setup(def) {
      const props = def.props.define({ initial: { type: 'string', default: '' } });
      const val = def.state.define('val', { initialize: (read) => read.get(props.initial) });
      def.context.provide(KEY, (read) => read.get(val));
      def.expose.action(
        'setVal',
        def.action('setVal', (run, next) => run.set(val, next))
      );
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });

  const Consumer = definePrototype({
    name: 'adapter-consumer',
    setup(def) {
      const opt = def.context.consumeOptional(KEY);
      const text = def.derive('text', (read) => {
        const v = read.get(opt);
        return v.kind === 'some' ? `some:${v.value}` : 'none';
      });
      def.expose.state('opt', opt);
      return (r) => r.el('span', {}, [r.get(text)]);
    },
  });

  const RequiredConsumer = definePrototype({
    name: 'adapter-req-consumer',
    setup(def) {
      const req = def.context.consume(REQ);
      return (r) => r.el('span', {}, [r.get(req)]);
    },
  });

  const AdaptToReact = createReactAdapter(React);
  const ProviderEl = AdaptToReact(Provider);
  const ConsumerEl = AdaptToReact(Consumer);
  const RequiredEl = AdaptToReact(RequiredConsumer);

  await withHappyDom(async (win) => {
    const h = React.createElement;
    const actSync = (fn) => React.act(() => flushSync(fn));
    const container = win.document.createElement('div');
    win.document.body.appendChild(container);
    const root = createRoot(container);

    // 1. Absent provider -> renders 'none'
    actSync(() => root.render(h(ConsumerEl)));
    assert.equal(container.textContent, 'none');

    // 2. Empty-string provider -> renders 'some:' (not 'none'!), updates reactively
    const provRef = React.createRef();
    actSync(() => root.render(h(ProviderEl, { ref: provRef, initial: '' }, h(ConsumerEl))));
    assert.equal(container.textContent, 'some:');
    actSync(() => provRef.current.getExposes().setVal('updated'));
    assert.equal(container.textContent, 'some:updated');

    // 3. Nested shadowing provider
    const outerRef = React.createRef();
    const innerRef = React.createRef();
    actSync(() =>
      root.render(
        h(
          ProviderEl,
          { ref: outerRef, initial: 'outer' },
          h(ProviderEl, { ref: innerRef, initial: 'inner' }, h(ConsumerEl))
        )
      )
    );
    assert.equal(container.textContent, 'some:inner');
    actSync(() => outerRef.current.getExposes().setVal('outer-2'));
    assert.equal(container.textContent, 'some:inner');
    actSync(() => innerRef.current.getExposes().setVal('inner-2'));
    assert.equal(container.textContent, 'some:inner-2');

    actSync(() => root.unmount());

    // 4. Independent negative test: required consumer without provider throws
    const reqContainer = win.document.createElement('div');
    win.document.body.appendChild(reqContainer);
    let caught;
    const reqRoot = createRoot(reqContainer, {
      onUncaughtError(err) {
        caught = err;
      },
    });
    try {
      actSync(() => reqRoot.render(h(RequiredEl)));
    } catch (err) {
      caught ??= err;
    } finally {
      actSync(() => reqRoot.unmount());
    }
    assert.match(String(caught?.message ?? caught), /required Context unavailable: adapter-req/);
  });
});
