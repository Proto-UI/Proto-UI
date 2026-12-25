import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { affectedObservers } from '../src/middle/body-facts.ts';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { latchedVersion, localCounter, orderedSignalLedger } from './fixtures/backend-programs.ts';

const compiler = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const targets = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};
function alwaysFails(stmts) {
  for (const s of stmts) {
    if (s.kind === 'fail') return true;
    if (s.kind === 'return') return false;
    if (
      s.kind === 'if' &&
      s.then.length &&
      s.else.length &&
      alwaysFails(s.then) &&
      alwaysFails(s.else)
    )
      return true;
  }
  return false;
}
function reentry(ir, target) {
  const unit = analyzeComponent(ir, target);
  const body = unit.ir;
  const info = unit.bodies.get(ir.id);
  const mayReenter = new Set();
  const hasTokenOrPresenceProp = body.props.some((p) => p.type === 'tokens');
  const fns = new Map(body.behaviors.map((b) => [b.binding.id, b]));
  for (const a of body.actions) {
    const f = info.behaviors.get(a.fn);
    const fn = fns.get(a.fn);
    if (!f || !fn || alwaysFails(fn.body)) continue;
    const obs = affectedObservers(info.observers, [...f.writes]);
    const watchedWrite =
      (unit.description.publication === 'synchronous' ||
        (target === 'web-components' && hasTokenOrPresenceProp)) &&
      [...f.writes].some((id) => info.observedFields.has(id));
    if (
      f.hasEffects ||
      obs.length > 0 ||
      (body.provides.length > 0 && f.writes.size > 0) ||
      watchedWrite ||
      (target === 'web-components' && body.provides.length > 0 && info.needsSyncRecord) ||
      (target === 'web-components' && hasTokenOrPresenceProp && f.writes.size > 0)
    ) {
      mayReenter.add(a.fn);
    }
  }
  return {
    mayReenter,
    needsQueue:
      mayReenter.size > 0 ||
      (unit.description.publication === 'synchronous' &&
        info.observedFields.size > 0 &&
        info.writtenFields.size > 0),
  };
}

test('entry facts distinguish discarded effects, helper calls, host publication and Context', () => {
  const ledger = orderedSignalLedger();
  const reset = ledger.behaviors.find((fn) => fn.binding.id === 'reset');
  reset.body.push({
    kind: 'emit',
    target: 'changed',
    value: { kind: 'lit', value: { kind: 'text', value: 'discarded' } },
    source: ledger.source,
  });
  for (const target of Object.keys(targets)) {
    const facts = reentry(ledger, target);
    assert.equal(facts.needsQueue, true);
    for (const fn of ['apply', 'bump', 'ordered'])
      assert.ok(facts.mayReenter.has(fn), `${target}/${fn}`);
    assert.equal(facts.mayReenter.has('reset'), false, target);
    const watched = target === 'vue2' || target === 'vue3';
    assert.equal(facts.mayReenter.has('silent'), watched, target);
    assert.equal(reentry(localCounter(), target).needsQueue, watched);
    assert.equal(reentry(latchedVersion(), target).needsQueue, false);
    assert.doesNotMatch(targets[target](latchedVersion()), /\b(?:dispatchAction|actionQueue)\b/);
  }
  const provider = localCounter();
  provider.keys = [{ binding: { ...provider.fields[0].binding, id: 'key' }, debugName: 'count' }];
  provider.provides = [{ key: 'key', fn: 'currentCount', source: provider.source }];
  assert.ok(reentry(provider, 'web-components').mayReenter.has('increment'));

  const hostRead = localCounter();
  hostRead.props.push({
    ...hostRead.props[0],
    id: 'tokens',
    name: 'tokens',
    type: 'tokens',
    default: { kind: 'tokens', values: [] },
  });
  assert.ok(reentry(hostRead, 'web-components').mayReenter.has('increment'));
  assert.equal(reentry(hostRead, 'react').needsQueue, false);
});

test('trusted scalar props omit readers while public action arguments remain checked', () => {
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  assert.equal(toggle.status, 'produced');
  for (const emit of Object.values(targets)) {
    assert.match(emit(localCounter()), /\breadNumber\b/);
    assert.doesNotMatch(emit(localCounter(), { trustedHostTypes: true }), /\breadNumber\b/);
    assert.match(emit(toggle.component), /\breadBool\b/);
    assert.doesNotMatch(emit(toggle.component, { trustedHostTypes: true }), /\breadBool\b/);
    assert.match(emit(latchedVersion(), { trustedHostTypes: true }), /\breadNumber\b/);
  }
});

const mount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(Type, props, listeners = {}) {
      const ref = createRef(), root = createRoot(document.createElement('div'));
      const events = Object.fromEntries(Object.entries(listeners).map(([name, fn]) => ['on' + name[0].toUpperCase() + name.slice(1), fn]));
      flushSync(() => root.render(createElement(Type, {...props, ...events, ref})));
      return { handle: ref.current, dispose: () => flushSync(() => root.unmount()) };
    }`,
  vue3: `import { createApp, watch } from 'vue';
    function mount(Type, props, listeners = {}) {
      const events = Object.fromEntries(Object.entries(listeners).map(([name, fn]) => ['on' + name[0].toUpperCase() + name.slice(1), fn]));
      const app = createApp(Type, {...props, ...events});
      const handle = app.mount(document.createElement('div'));
      return { handle, dispose: () => app.unmount(), watchCount: fn => watch(() => handle.count, fn, {flush: 'sync'}) };
    }`,
  vue2: `import Vue from 'vue';
    function mount(Type, props, listeners = {}) {
      const vm = new Type({ propsData: props }); vm.$mount();
      for (const [name, fn] of Object.entries(listeners)) vm.$on(name.replace(/[A-Z]/g, c => '-' + c.toLowerCase()), fn);
      return { handle: vm.handle, dispose: () => vm.$destroy(), watchCount: fn => vm.$watch(() => vm.handle.count, fn, {sync: true}) };
    }`,
  'web-components': `for (const [tag, Type] of [['local-count', LocalCounter], ['latched-version', LatchedVersion], ['test-ledger', Ledger], ['test-toggle', ControlledToggle]]) customElements.define(tag, Type);
    function mount(Type, props, listeners = {}) {
      const el = Object.assign(new Type(), props);
      for (const [name, fn] of Object.entries(listeners)) el.addEventListener(name, e => fn(e.detail));
      document.body.append(el); return { handle: el, dispose: () => el.remove() };
    }`,
};

const trace = `
  const counter = mount(LocalCounter, {initial: 9});
  const version = mount(LatchedVersion, {initial: 9});
  const seen = [], queued = [];
  const ledger = mount(Ledger, {initial: '', locked: false, allowed: 'yes', next: 'yes'}, {
    changed() {
      const update = counter.handle.increment(), failure = ledger.handle.reset(), stale = version.handle.verify(8);
      seen.push([update.status, failure.status, stale.status, counter.handle.count]);
      queued.push(update.completion, failure.completion, stale.completion);
    },
    audit() { seen.push(['audit', counter.handle.count]); },
  });
  window.sample = async () => {
    const status = ledger.handle.ordered().status;
    const completions = (await Promise.all(queued)).map(r => [r.status, r.reason ?? '']);
    const count = counter.handle.count, watched = [];
    if (counter.watchCount) {
      const stop = counter.watchCount(next => {
        if (next === 11) watched.push(counter.handle.increment().status, counter.handle.count);
      });
      counter.handle.increment(); stop(); watched.push(counter.handle.count);
    }
    const controlled = mount(ControlledToggle, {active: false, defaultActive: true});
    const local = mount(ControlledToggle, {defaultActive: true});
    const defaults = mount(ControlledToggle, {});
    const modes = [controlled.handle.active, local.handle.active, defaults.handle.active];
    controlled.handle.activate(); local.handle.activate();
    modes.push(controlled.handle.active, local.handle.active);
    const verified = version.handle.verify(9).status;
    counter.dispose(); version.dispose(); await Promise.resolve();
    return { status, seen, completions, count, watched, modes, verified, retired: version.handle.verify(9).status };
  };`;

test('checked and trusted TS hosts defer a separate receiver until both signals finish', async (t) => {
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  assert.equal(toggle.status, 'produced');
  const modules = {
    LocalCounter: localCounter(),
    LatchedVersion: latchedVersion(),
    Ledger: orderedSignalLedger(),
    ControlledToggle: toggle.component,
  };
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(targets)) {
    for (const trustedHostTypes of [false, true])
      await t.test(`${target} trusted=${trustedHostTypes}`, async () => {
        const bundle = await build({
          stdin: {
            contents:
              Object.keys(modules)
                .map((name) => `import { ${name} } from 'generated:${name}';`)
                .join('\n') +
              '\n' +
              mount[target] +
              trace,
            resolveDir: compiler,
          },
          bundle: true,
          write: false,
          define: {
            'process.env.NODE_ENV': '"production"',
            __VUE_OPTIONS_API__: 'true',
            __VUE_PROD_DEVTOOLS__: 'false',
          },
          ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
          plugins: [
            {
              name: 'compiled-components',
              setup(builder) {
                builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
                  path: path.slice(10),
                  namespace: 'generated',
                }));
                builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path }) => ({
                  contents: emit(modules[path], { trustedHostTypes }),
                  loader: 'ts',
                  resolveDir: compiler,
                }));
              },
            },
          ],
        });
        const page = await browser.newPage();
        try {
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          assert.deepEqual(await page.evaluate(() => window.sample()), {
            status: 'committed',
            seen: [
              ['queued', 'queued', 'queued', 9],
              ['audit', 9],
            ],
            completions: [
              ['committed', ''],
              ['failed', 'never'],
              ['failed', 'stale'],
            ],
            count: 10,
            watched: target === 'vue2' || target === 'vue3' ? ['queued', 11, 12] : [],
            modes: [false, true, false, false, false],
            verified: 'committed',
            retired: 'disposed',
          });
        } finally {
          await page.close();
        }
      });
  }
});
