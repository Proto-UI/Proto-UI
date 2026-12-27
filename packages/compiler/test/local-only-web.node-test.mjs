import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { lowerLocalModule } from '../src/emit/typescript-local.ts';
import { printFile } from '../src/emit/typescript-ast.ts';
import { nativeButtonLocalBinding } from '../src/hosts/web-components.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
import { vue2LocalBinding, vue3LocalBinding } from '../src/hosts/vue.ts';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(
  new URL('./fixtures/authoring-input/input.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(new URL('./fixtures/authoring-input/tsconfig.json', import.meta.url));
const targets = {
  react: emitReact,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
};

function localCounter() {
  const source = `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: {resolution:{kind:'declared',tag:'button'},layout:{kind:'explicit',targets:{}}}, name: 'native-local', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const copied = def.state.define<number>('copied', { initialize: () => 0 });
      const value = def.state.define<number>('value', { initialize: () => 0 });
      const active = def.state.define<boolean>('active', { initialize: () => false });
      const disabled = def.derive('disabled', read => read.get(count) >= 4);
      const advance = def.action('advance', (run): number => {
        run.set(count, run.get(count) + 1);
        run.set(copied, run.get(count));
        run.set(active, true);
        if (run.get(count) === 1) { run.set(value, -0); return run.get(copied); }
        if (run.get(count) === 2) { run.set(value, NaN); return run.get(copied); }
        if (run.get(count) === 3) { run.set(value, NaN); return run.get(copied); }
        run.set(value, 0);
        run.set(active, false);
        return run.get(copied);
      });
      const label = def.derive('label', read => {
        const c = read.get(count), n = read.get(value);
        const step = c === 0 ? 'zero' : c === 1 ? 'one' : c === 2 ? 'two' : c === 3 ? 'three' : 'four';
        const numeric = n !== n ? 'NaN' : 1 / n === -Infinity ? '-0' : '+0';
        return step + ':' + numeric + ':' + (read.get(copied) === c ? 'copied' : 'stale')
          + ':' + (read.get(active) ? 'active' : 'idle');
      });
      asAccessible().state('disabled', disabled);
      def.event.on('press.commit', advance);
      return view => view.get(label);
    } });
  `;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'NativeLocal' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function readonlyInputs() {
  const source = `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'native-readonly', setup(def) {
      const props = def.props.define({
        label: { type: 'string', default: 'fallback' },
        enabled: { type: 'boolean' },
        mode: { type: 'enum', options: ['a', 'b'], default: 'a' },
        sample: { type: 'string', optional: true },
        puiRender: { type: 'string', default: 'public' },
      });
      const label = def.derive('label', read => {
        const sample = read.get(props.sample);
        return read.get(props.label) + ':' + (read.get(props.enabled) ? 'on' : 'off') + ':' + read.get(props.mode) + ':' + (sample.kind === 'present' ? sample.value : 'omitted') + ':' + read.get(props.puiRender);
      });
      return view => view.el('span', {}, [view.get(label)]);
    } });`;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'NativeReadonly' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const mount = {
  react: `import { createElement } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() {
      const host = document.body.appendChild(document.createElement('main'));
      const root = createRoot(host);
      flushSync(() => root.render(createElement(NativeLocal)));
      return { host, dispose() { flushSync(() => root.unmount()); host.remove(); } };
    }`,
  vue3: `import { createApp, h, ref, KeepAlive, nextTick } from 'vue';
    function mount() {
      const host = document.body.appendChild(document.createElement('main')), visible = ref(true);
      const app = createApp({ render: () => h(KeepAlive, null, { default: () => visible.value ? h(NativeLocal) : null }) });
      app.mount(host);
      return { host, async show(next) { visible.value = next; await nextTick(); }, dispose() { app.unmount(); host.remove(); } };
    }`,
  vue2: `import Vue from 'vue';
    function mount() {
      const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ data: () => ({ visible: true }), render(h) { return h('div', [h('keep-alive', [this.visible ? h(NativeLocal) : null])]); } }).$mount();
      host.append(vm.$el);
      return { host, async show(next) { vm.visible = next; await Vue.nextTick(); }, dispose() { vm.$destroy(); host.remove(); } };
    }`,
  'web-components': `customElements.define('native-local-probe', NativeLocal);
    function mount() {
      const host = document.body.appendChild(document.createElement('main'));
      const element = new NativeLocal(); host.append(element);
      return { host, element, dispose() { element.remove(); host.remove(); } };
    }`,
};

const client = `
  import { NativeLocal } from 'generated:NativeLocal';
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  async function expectText(instance, expected) {
    for (let frame = 0; frame < 20; frame++) {
      if (instance.host.querySelector('button')?.textContent === expected) return;
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    throw new Error('Unexpected native view: ' + instance.host.textContent + ', expected ' + expected);
  }
  window.exerciseNativeLocal = async () => {
    const first = mount(), second = mount();
    const trace = [];
    try {
      await expectText(first, 'zero:+0:copied:idle');
      await expectText(second, 'zero:+0:copied:idle');
      second.host.querySelector('button').click();
      await expectText(second, 'one:-0:copied:active');
      await expectText(first, 'zero:+0:copied:idle');
      const button = first.host.querySelector('button');
      button.click();
      await expectText(first, 'one:-0:copied:active');
      trace.push(button.textContent);
      button.click(); button.click();
      await expectText(first, 'three:NaN:copied:active');
      trace.push(button.textContent);
      if (first.show) {
        await first.show(false);
        button.click();
        await first.show(true);
        await expectText(first, 'three:NaN:copied:active');
        trace.push('retained-after-keepalive');
      }
      if (first.element) {
        const moving = document.body.appendChild(document.createElement('aside'));
        moving.append(first.element); first.host.append(first.element); moving.remove();
        await tick();
        await expectText(first, 'three:NaN:copied:active');
        trace.push('retained-after-move');
      }
      const live = first.host.querySelector('button');
      live.click();
      await expectText(first, 'four:+0:copied:idle');
      if (!live.disabled) throw new Error('Native button was not disabled.');
      live.click(); live.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await tick();
      await expectText(first, 'four:+0:copied:idle');
      trace.push(live.textContent);
      if (first.element) {
        first.element.remove(); await tick();
        first.host.append(first.element);
        await expectText(first, 'zero:+0:copied:idle');
        const fresh = first.host.querySelector('button');
        if (fresh === button) throw new Error('Retired button reused on reconnect.');
        trace.push('initialized-after-retirement');
      }
      const retired = second.host.querySelector('button');
      if (second.element) {
        if (retired.disabled) throw new Error('Retired-button probe must start enabled.');
        second.element.remove(); await tick();
        second.host.append(second.element);
        await expectText(second, 'zero:+0:copied:idle');
        const fresh = second.host.querySelector('button');
        if (fresh === retired || !second.element.isConnected)
          throw new Error('Expected a fresh connected owner for the stale-listener probe.');

        // This action compares changed fields with Object.is synchronously, before
        // any queued repaint. Count only the known change to the counter, and
        // restore the built-in before any other work in the browser page.
        const is = Object.is;
        let countComparisons = 0;
        try {
          Object.is = (old, next) => {
            if (old === 1 && next === 2) countComparisons++;
            return is(old, next);
          };
          retired.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          if (countComparisons !== 0) throw new Error('Retired button entered its old action.');
          fresh.click(); fresh.click();
          if (countComparisons === 0) throw new Error('Enabled fresh action escaped the probe.');
        } finally {
          Object.is = is;
        }
        await expectText(second, 'two:NaN:copied:active');
      }
      second.dispose();
      retired.click(); await tick();
      if (retired.textContent !== 'one:-0:copied:active') throw new Error('Retired native listener mutated its old view.');
      return trace;
    } finally { first.dispose(); second.dispose(); }
  };
  window.stressNativeLocal = async (cycles) => {
    for (let i = 0; i < cycles; i++) {
      const instance = mount();
      try {
        await expectText(instance, 'zero:+0:copied:idle');
        const button = instance.host.querySelector('button');
        button.click();
        await expectText(instance, 'one:-0:copied:active');
      } finally { instance.dispose(); }
    }
    return document.querySelectorAll('main').length;
  };
`;

test('the shared local-only proof emits framework-native state with numeric and lifetime semantics', async (t) => {
  const ir = localCounter();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(targets)) {
    await t.test(target, async () => {
      assert.equal(analyzeComponent(ir, target).bodies.get(ir.id).localOnly, true);
      const generated = emit(ir);
      assert.doesNotMatch(
        generated,
        /@proto\.ui\/compiler\/support|dispatchAction|LiveInputs|\$owner|#_owner|Object\.freeze/
      );
      typecheckNativeModule(generated, target);
      const bundle = await build({
        stdin: { contents: mount[target] + client, resolveDir: compiler },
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
            name: 'native-local-source',
            setup(builder) {
              builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
                path,
                namespace: 'native-local',
              }));
              builder.onLoad({ filter: /.*/, namespace: 'native-local' }, () => ({
                contents: generated,
                loader: 'ts',
                resolveDir: compiler,
              }));
            },
          },
        ],
      });
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseNativeLocal()), [
          'one:-0:copied:active',
          'three:NaN:copied:active',
          ...(target.startsWith('vue') ? ['retained-after-keepalive'] : []),
          ...(target === 'web-components' ? ['retained-after-move'] : []),
          'four:+0:copied:idle',
          ...(target === 'web-components' ? ['initialized-after-retirement'] : []),
        ]);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('HeapProfiler.collectGarbage');
        const before = (await cdp.send('Runtime.getHeapUsage')).usedSize;
        const domNodesBefore = await page.evaluate(() => document.querySelectorAll('*').length);
        const batches = [];
        for (let batch = 0; batch < 8; batch++) {
          const start = performance.now();
          assert.equal(await page.evaluate(() => window.stressNativeLocal(25)), 0);
          const elapsedMs = performance.now() - start;
          const peakBytes = (await cdp.send('Runtime.getHeapUsage')).usedSize;
          await cdp.send('HeapProfiler.collectGarbage');
          const retainedBytes = (await cdp.send('Runtime.getHeapUsage')).usedSize;
          const domNodes = await page.evaluate(() => document.querySelectorAll('*').length);
          assert.equal(
            domNodes,
            domNodesBefore,
            `${target} leaked DOM nodes after stress batch ${batch + 1}`
          );
          batches.push({ cycles: 25, elapsedMs, peakBytes, retainedBytes, domNodes });
        }
        const first = batches[0];
        const last = batches.at(-1);
        assert.ok(
          last.retainedBytes - before < 16 * 1024 * 1024,
          `${target} retained ${last.retainedBytes - before} bytes after 200 lifecycle cycles`
        );
        assert.ok(
          last.retainedBytes - first.retainedBytes < 16 * 1024 * 1024,
          `${target} retained trend grew by ${last.retainedBytes - first.retainedBytes} bytes across batches`
        );
        assert.ok(
          Math.max(...batches.map((item) => item.peakBytes)) - before < 64 * 1024 * 1024,
          `${target} peak heap exceeded 64 MiB over the baseline`
        );
        t.diagnostic(
          `${target}: 8x25 cycles; peak=${Math.max(...batches.map((item) => item.peakBytes))} B; retained=${batches.map((item) => item.retainedBytes - before).join('/')} B; batchMs=${batches.map((item) => item.elapsedMs.toFixed(1)).join('/')}`
        );
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
  }
});

function lowerNativeButton(unit, publicName) {
  const spec = nativeButtonLocalBinding(unit);
  return spec
    ? lowerLocalModule(unit, spec.bind, {
        ...(publicName === undefined ? {} : { publicName }),
        localName: spec.localName,
      })
    : undefined;
}

test('a checked local button cannot fall back to the custom element text emitter', () => {
  const ir = localCounter();
  for (const name of [ir.name, 'RenamedButton', 'queueMicrotask']) {
    const renamed = { ...ir, name, source: { ...ir.source, file: 'other-entry.ts' } };
    const unit = analyzeComponent(renamed, 'web-components');
    const file = lowerNativeButton(unit);
    assert.ok(file);
    const visit = (node) => {
      assert.equal(node.pos, -1);
      assert.ok(node.flags & ts.NodeFlags.Synthesized);
      ts.forEachChild(node, visit);
    };
    visit(file);
    const generated = emitWebComponents(renamed);
    assert.equal(generated, printFile(file));
    assert.doesNotMatch(generated, /@proto\.ui\/compiler\/support/);
  }
  assert.equal(lowerNativeButton(analyzeComponent(readonlyInputs(), 'web-components')), undefined);
});

test('a single native module compiler accepts interchangeable React and Vue host bindings', () => {
  const programs = [localCounter(), readonlyInputs()];
  for (const ir of programs)
    for (const [target, binding] of Object.entries({
      react: reactLocalBinding,
      vue2: vue2LocalBinding,
      vue3: vue3LocalBinding,
    })) {
      const unit = analyzeComponent(ir, target);
      const file = lowerLocalModule(unit, binding);
      assert.ok(file, target);
      const visit = (node) => {
        assert.equal(
          node.pos,
          -1,
          `${target}: ${ts.SyntaxKind[node.kind]} retains a parsed position`
        );
        assert.equal(node.end, -1, target);
        assert.ok(
          node.flags & ts.NodeFlags.Synthesized,
          `${target}: ${ts.SyntaxKind[node.kind]} is not synthetic`
        );
        ts.forEachChild(node, visit);
      };
      visit(file);
      assert.equal(
        targets[target](ir),
        printFile(file),
        `${target}: the public entrypoint must use the same native module path`
      );
    }
});

test('native readonly modules retain host-specific missing-input rules and live props', async (t) => {
  const ir = readonlyInputs();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const setup = {
    react: `import {createElement as h} from 'react'; import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
      function mount(){ const host=document.body.appendChild(document.createElement('main')); let error;
        const root=createRoot(host,{onUncaughtError:e=>error=e});
        return {async set(props){error=undefined;flushSync(()=>root.render(h(NativeReadonly,props)));return error?.code??host.textContent;},dispose(){flushSync(()=>root.unmount());host.remove();}}; }`,
    vue2: `import Vue from 'vue'; function mount(){ const host=document.body.appendChild(document.createElement('main')); let error;Vue.config.errorHandler=e=>error=e;
      const vm=new Vue({data:()=>({current:{enabled:false}}),render(h){return h('div',[h(NativeReadonly,{props:this.current})]);}}).$mount();host.append(vm.$el);
      return {async set(props){error=undefined;vm.current=props;await Vue.nextTick();return error?.code??host.textContent;},dispose(){vm.$destroy();host.remove();}}; }`,
    vue3: `import {createApp,h,shallowRef,nextTick} from 'vue'; function mount(){const host=document.body.appendChild(document.createElement('main'));let error;
      const current=shallowRef({enabled:false});const app=createApp({render:()=>h(NativeReadonly,current.value)});app.config.errorHandler=e=>error=e;app.mount(host);
      return {async set(props){error=undefined;current.value=props;await nextTick();return error?.code??host.textContent;},dispose(){app.unmount();host.remove();}}; }`,
  };
  for (const [target, preamble] of Object.entries(setup))
    await t.test(target, async () => {
      const generated = targets[target](ir);
      typecheckNativeModule(generated, target);
      const client =
        preamble +
        `
import {NativeReadonly} from 'generated:NativeReadonly';
      window.readonlyTrace=async()=>{
        const instance=mount(); const trace=[];
        try {trace.push(await instance.set({enabled:false}));trace.push(await instance.set({enabled:true,label:'updated',mode:'b',sample:'seen'}));trace.push(await instance.set({enabled:false}));} finally {instance.dispose();}
        for(const props of [{enabled:false,label:undefined},{enabled:false,sample:undefined},{enabled:false,label:null},{enabled:false,mode:'wrong'},{},{enabled:false,label:'\\uD800'}]){
          const probe=mount();try{trace.push(await probe.set(props));}finally{probe.dispose();}
        }return trace;
      };`;
      const bundle = await build({
        stdin: { contents: client, resolveDir: compiler },
        bundle: true,
        write: false,
        define: {
          'process.env.NODE_ENV': '"production"',
          __VUE_OPTIONS_API__: 'true',
          __VUE_PROD_DEVTOOLS__: 'false',
        },
        ...(target === 'vue2' ? { alias: { vue: require.resolve('vue2') } } : {}),
        plugins: [
          {
            name: 'native-input',
            setup(builder) {
              builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
                path,
                namespace: 'native-input',
              }));
              builder.onLoad({ filter: /.*/, namespace: 'native-input' }, () => ({
                contents: generated,
                loader: 'ts',
                resolveDir: compiler,
              }));
            },
          },
        ],
      });
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        const absent = 'fallback:off:a:omitted:public',
          bad = 'invalid-host-value';
        assert.deepEqual(await page.evaluate(() => window.readonlyTrace()), [
          absent,
          'updated:on:b:seen:public',
          absent,
          // Vue cannot tell undefined from omitted. React rejects it unless the input is optional.
          target === 'react' ? bad : absent,
          absent,
          bad,
          bad,
          bad,
          bad,
        ]);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('public handles, inputs, observations, tasks and Context escape the local-only proof', () => {
  const original = localCounter(),
    source = original.source;
  const binding = (id, type) => ({ id, name: id, type, source });
  const noop = {
    binding: binding('noop', 'unit'),
    params: [],
    dependencies: [],
    phase: 'action',
    body: [],
  };
  const count = original.fields.find((field) => field.binding.name === 'count');
  const read = {
    binding: binding('current', 'number'),
    params: [],
    dependencies: [count.binding.id],
    phase: 'pure',
    body: [{ kind: 'return', value: { kind: 'state', id: count.binding.id }, source }],
  };
  const action = original.behaviors.find((behavior) => behavior.phase === 'action');
  const cases = {
    action(ir) {
      ir.actions.push({ name: 'advance', fn: action.binding.id });
    },
    projection(ir) {
      ir.behaviors.push(read);
      ir.projections.push({ name: 'count', fn: read.binding.id });
    },
    input(ir) {
      ir.props.push({ ...binding('enabled', 'bool'), default: { kind: 'bool', value: true } });
    },
    signal(ir) {
      ir.signals.push(binding('changed', 'unit'));
    },
    observer(ir) {
      ir.behaviors.push(read, noop);
      ir.observers = [{ watched: [read.binding.id], fn: noop.binding.id, source }];
    },
    task(ir) {
      ir.behaviors.push({ ...noop, binding: binding('worker', 'unit'), phase: 'task' });
      ir.tasks.push({ fn: 'worker', policy: 'latest', source });
      ir.behaviors
        .find((behavior) => behavior.binding.id === action.binding.id)
        .body.unshift({ kind: 'call', fn: 'worker', effect: 'start', args: [], source });
    },
    context(ir) {
      ir.keys.push({ binding: binding('key', 'number'), debugName: 'count' });
      ir.consumes.push({ key: 'key', binding: binding('context', 'number') });
    },
  };
  for (const [name, escape] of Object.entries(cases)) {
    const ir = structuredClone(original);
    escape(ir);
    for (const target of Object.keys(targets))
      assert.equal(
        analyzeComponent(ir, target).bodies.get(ir.id).localOnly,
        false,
        `${target}/${name}`
      );
  }
});
