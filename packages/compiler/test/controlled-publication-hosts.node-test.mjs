import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const probeFile = fileURLToPath(
  new URL('./controlled-publication-probe.proto.ts', import.meta.url)
);
const targets = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

// A single controlled prop keeps the authored program inside Vue 2's one-model
// surface. The action stages three ordinary fields, reads them back while staged,
// and commits them as one publication next to the accepted controlled local.
function probeSource({ earlyAbort }) {
  const stage = earlyAbort
    ? `
      run.set(right, nextRight);
      const stagedRight = run.get(right);
      if (abort) {
        return stagedRight;
      }
      run.set(marker, nextMarker + ':' + stagedRight);
      const stagedMarker = run.get(marker);
      run.set(stamp, stagedRight + '|' + stagedMarker);
      const stagedStamp = run.get(stamp);
      const committed = run.get(left) + '/' + stagedRight + '/' + stagedMarker + '/' + stagedStamp;
      run.emit(changed, committed);
      return committed;`
    : `
      run.set(right, nextRight);
      const stagedRight = run.get(right);
      run.set(marker, nextMarker + ':' + stagedRight);
      const stagedMarker = run.get(marker);
      run.set(stamp, stagedRight + '|' + stagedMarker);
      const stagedStamp = run.get(stamp);
      const committed = run.get(left) + '/' + stagedRight + '/' + stagedMarker + '/' + stagedStamp;
      if (abort) {
        return committed;
      }
      run.emit(changed, committed);
      return committed;`;
  return `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'controlled-publication-probe', setup(def) {
  const props = def.props.define({
    first: { type: 'string', optional: true, controlMode: 'dynamic' },
    gate: { type: 'string', optional: true, controlMode: 'fixed-instance' },
  });
  const left = def.state.define<string>('left', { initialize: () => '0' });
  const right = def.state.define<string>('right', { initialize: () => '0' });
  const marker = def.state.define<string>('marker', { initialize: () => 'init' });
  const stamp = def.state.define<string>('stamp', { initialize: () => 'init' });
  const summary = def.derive<string>('summary', (read) =>
    read.get(left) + '/' + read.get(right) + '/' + read.get(marker) + '/' + read.get(stamp)
  );
  const firstChange = def.expose.event<string>('firstChange');
  def.expose.controlled(props.first, firstChange, left);
  const changed = def.expose.event<string>('changed');
  const watched = def.expose.event<string>('watched');
  const reentered = def.expose.event<string>('reentered');
  const stage = def.action('stage', (run, nextRight: string, nextMarker: string, abort: boolean) => {${stage}
  });
  const reenter = def.action('reenter', run => {
    run.emit(reentered, 'queued');
  });
  const observe = def.action('observe', run => {
    run.emit(watched, run.get(summary));
  });
  def.observe(summary, observe);
  def.expose.state('left', left);
  def.expose.state('right', right);
  def.expose.state('marker', marker);
  def.expose.state('stamp', stamp);
  def.expose.state('summary', summary);
  def.expose.action('stage', stage);
  def.expose.action('reenter', reenter);
  return view => view.el('span', {}, [view.get(summary)]);
} });
`;
}

function compileProbe(source) {
  const program = createProtoProgram({
    rootNames: [probeFile],
    sourceOverrides: { [probeFile]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, {
    fileName: probeFile,
    publicName: 'ControlledPublicationProbe',
  });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function rejectAbortsWithFailure(ir) {
  const action = ir.actions.find((item) => item.name === 'stage');
  assert.ok(action, 'stage action is exposed');
  const stage = ir.behaviors.find((fn) => fn.binding.id === action.fn);
  const abort = stage.params.find((param) => param.name === 'abort');
  assert.ok(abort, 'stage action keeps its abort parameter');
  let replacements = 0;
  const visit = (statements) => {
    for (const statement of statements) {
      if (
        statement.kind === 'if' &&
        statement.test.kind === 'ref' &&
        statement.test.id === abort.id
      ) {
        statement.then = [{ kind: 'fail', reason: 'stage-aborted', source: statement.source }];
        replacements++;
      }
      if (statement.kind === 'if') {
        visit(statement.then);
        visit(statement.else);
      }
    }
  };
  visit(stage.body);
  assert.equal(replacements, 1, 'stage has one abort branch');
  return ir;
}

const sdkImports = {
  react: `import { createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';`,
  vue3: `import { createApp, h, nextTick, shallowRef } from 'vue';`,
  vue2: `import Vue from 'vue';`,
  'web-components': '',
};

const mountBodies = {
  react: `
async function mountComponent(Component, callbacks, initial, host) {
  const root = createRoot(host), ref = createRef();
  const render = (props) => flushSync(() => root.render(createElement(Component, { ...props, ...callbacks, ref })));
  render(initial);
  return {
    handle: ref.current,
    async update(props) { render(props); flushSync(() => {}); await Promise.resolve(); },
    async flush() { flushSync(() => {}); await Promise.resolve(); },
    // An action called outside a React event schedules its render on the Scheduler's task
    // queue, which neither flushSync(() => {}) nor a microtask drains; only text() waits for it.
    async settle() { await new Promise((resolve) => setTimeout(resolve, 0)); },
    dispose() { flushSync(() => root.unmount()); host.remove(); },
    text() { return host.textContent; },
  };
}`,
  vue3: `
async function mountComponent(Component, callbacks, initial, host) {
  const inputs = shallowRef(initial), ref = shallowRef(null);
  const app = createApp({ render: () => h(Component, { ...inputs.value, ...callbacks, ref }) });
  app.mount(host);
  return {
    handle: ref.value,
    async update(props) { inputs.value = props; await nextTick(); await Promise.resolve(); },
    async flush() { await nextTick(); await Promise.resolve(); },
    async settle() {},
    dispose() { app.unmount(); host.remove(); },
    text() { return host.textContent; },
  };
}`,
  vue2: `
async function mountComponent(Component, callbacks, initial, host) {
  const on = { changed: callbacks.onChanged, watched: callbacks.onWatched, reentered: callbacks.onReentered };
  const vm = new Vue({
    data: () => ({ inputs: initial }),
    render(h) { return h(Component, { ref: 'probe', props: this.inputs, on }); },
  }).$mount(host.appendChild(document.createElement('div')));
  return {
    handle: vm.$refs.probe.handle,
    async update(props) { vm.inputs = props; await Vue.nextTick(); await Promise.resolve(); },
    async flush() { await Vue.nextTick(); await Promise.resolve(); },
    async settle() {},
    dispose() { vm.$destroy(); host.remove(); },
    text() { return host.textContent; },
  };
}`,
  'web-components': `
async function mountComponent(Component, callbacks, initial, host) {
  const tag = 'controlled-publication-probe';
  if (!customElements.get(tag)) customElements.define(tag, Component);
  const element = document.createElement(tag);
  element.addEventListener('changed', event => callbacks.onChanged(event.detail));
  element.addEventListener('watched', event => callbacks.onWatched(event.detail));
  element.addEventListener('reentered', event => callbacks.onReentered(event.detail));
  const has = (props, name) => Object.prototype.hasOwnProperty.call(props, name);
  const push = (props) => {
    if (props.gate === undefined) {
      element.gate = undefined;
      element.first = has(props, 'first') ? props.first : undefined;
    } else {
      element.first = has(props, 'first') ? props.first : undefined;
      element.gate = props.gate;
    }
  };
  push(initial);
  host.append(element);
  return {
    handle: element,
    async update(props) { push(props); await Promise.resolve(); await Promise.resolve(); },
    async flush() { await Promise.resolve(); await Promise.resolve(); },
    async settle() {},
    dispose() { element.remove(); host.remove(); },
    text() { return host.textContent; },
  };
}`,
};

const clientTail = `
const variants = { primary: Primary, unchecked: Unchecked, partial: Partial };
window.runProbe = async function (variantName) {
  const Component = variants[variantName];
  const host = document.body.appendChild(document.createElement('main'));
  const events = [];
  let handle;
  const fields = () => [handle.left, handle.right, handle.marker, handle.stamp, handle.summary];
  const callbacks = {
    onChanged(value) {
      const result = handle.reenter();
      events.push({ kind: 'changed', value, status: result.status, fields: fields() });
    },
    onWatched(value) { events.push({ kind: 'watched', value, fields: fields() }); },
    onReentered(value) { events.push({ kind: 'reentered', value, fields: fields() }); },
  };
  const mounted = await mountComponent(Component, callbacks, { gate: 'ready' }, host);
  handle = mounted.handle;
  await mounted.flush();
  const trace = {};
  // Fields and events are read at the flush, as strictly as before; only the rendered text may
  // wait for the host to settle.
  const record = async (name, extra = {}) => {
    const entry = { ...extra, fields: fields(), events: events.splice(0) };
    await mounted.settle();
    trace[name] = { ...entry, text: mounted.text() };
  };
  const update = async (name, props) => {
    await mounted.update(props);
    await mounted.flush();
    await record(name);
  };
  const normalize = (result) => {
    if (result.status === 'committed') return { status: 'committed', value: result.value };
    if (result.status === 'failed') return { status: 'failed', reason: result.reason };
    if (result.status === 'effect-failed') return { status: 'effect-failed', errors: result.errors.length };
    return { status: result.status };
  };
  const stage = async (name, nextRight, nextMarker, abort) => {
    const result = handle.stage(nextRight, nextMarker, abort);
    await mounted.flush();
    await record(name, { outcome: normalize(result) });
  };
  try {
    await record('initial');
    await update('firstA', { gate: 'ready', first: 'A' });
    await update('duplicate', { gate: 'ready', first: 'A' });
    await update('withdrawFirst', { gate: 'ready' });
    await update('firstC', { gate: 'ready', first: 'C' });
    await update('rejected', { first: 'D' });
    await update('restored', { gate: 'ready', first: 'C' });
    await update('firstE', { gate: 'ready', first: 'E' });
    await stage('stageSuccess', 'P', 'M', false);
    await stage('stageFailure', 'X', 'Y', true);
    await stage('stageAgain', 'Q', 'N', false);
    return trace;
  } finally {
    mounted.dispose();
    host.remove();
  }
};
`;

async function bundleProbe(target, modules) {
  const imports = `
import { ControlledPublicationProbe as Primary } from 'generated:primary';
import { ControlledPublicationProbe as Unchecked } from 'generated:unchecked';
import { ControlledPublicationProbe as Partial } from 'generated:partial';
${sdkImports[target]}
${mountBodies[target]}
${clientTail}`;
  const bundle = await build({
    stdin: { contents: imports, resolveDir: compiler, loader: 'ts' },
    bundle: true,
    write: false,
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
    plugins: [
      {
        name: 'controlled-publication-source',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path: path.slice('generated:'.length),
            namespace: 'controlled-publication',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'controlled-publication' }, ({ path }) => ({
            contents: modules[path],
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
  return bundle.outputFiles[0].text;
}

const summaryOf = (left, right, marker, stamp) => `${left}/${right}/${marker}/${stamp}`;
const mark = (left, right, marker, stamp) => [
  left,
  right,
  marker,
  stamp,
  summaryOf(left, right, marker, stamp),
];
const watched = (left, right, marker, stamp) => ({
  kind: 'watched',
  value: summaryOf(left, right, marker, stamp),
  fields: mark(left, right, marker, stamp),
});
const changed = (left, right, marker, stamp) => ({
  kind: 'changed',
  value: summaryOf(left, right, marker, stamp),
  status: 'queued',
  fields: mark(left, right, marker, stamp),
});
const reentered = (left, right, marker, stamp) => ({
  kind: 'reentered',
  value: 'queued',
  fields: mark(left, right, marker, stamp),
});
const step = (left, right, marker, stamp, events = []) => ({
  fields: mark(left, right, marker, stamp),
  text: summaryOf(left, right, marker, stamp),
  events,
});

const expected = {
  initial: step('0', '0', 'init', 'init'),
  firstA: step('A', '0', 'init', 'init', [watched('A', '0', 'init', 'init')]),
  duplicate: step('A', '0', 'init', 'init'),
  withdrawFirst: step('A', '0', 'init', 'init'),
  firstC: step('C', '0', 'init', 'init', [watched('C', '0', 'init', 'init')]),
  rejected: step('C', '0', 'init', 'init'),
  restored: step('C', '0', 'init', 'init'),
  firstE: step('E', '0', 'init', 'init', [watched('E', '0', 'init', 'init')]),
  stageSuccess: {
    outcome: { status: 'committed', value: 'E/P/M:P/P|M:P' },
    ...step('E', 'P', 'M:P', 'P|M:P', [
      changed('E', 'P', 'M:P', 'P|M:P'),
      watched('E', 'P', 'M:P', 'P|M:P'),
      reentered('E', 'P', 'M:P', 'P|M:P'),
    ]),
  },
  stageFailure: {
    outcome: { status: 'failed', reason: 'stage-aborted' },
    ...step('E', 'P', 'M:P', 'P|M:P'),
  },
  stageAgain: {
    outcome: { status: 'committed', value: 'E/Q/N:Q/Q|N:Q' },
    ...step('E', 'Q', 'N:Q', 'Q|N:Q', [
      changed('E', 'Q', 'N:Q', 'Q|N:Q'),
      watched('E', 'Q', 'N:Q', 'Q|N:Q'),
      reentered('E', 'Q', 'N:Q', 'Q|N:Q'),
    ]),
  },
};

test('controlled input rejection, staged reads, atomic commits and rollback hold across Web hosts', async (t) => {
  const primary = rejectAbortsWithFailure(compileProbe(probeSource({ earlyAbort: false })));
  const partial = compileProbe(probeSource({ earlyAbort: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  for (const [target, emit] of Object.entries(targets))
    await t.test(target, async () => {
      const generated = emit(primary);
      const partialGenerated = emit(partial);
      typecheckNativeModule([generated, partialGenerated], target);
      let replacements = 0;
      const unchecked = generated.replace(
        /[\w$]+\.gate\.kind\s*!==\s*[\w$]+\.gate\.kind\b/g,
        () => {
          replacements++;
          return 'false';
        }
      );
      assert.equal(replacements, 1, `${target} fixed gate presence check`);
      const script = await bundleProbe(target, {
        primary: generated,
        unchecked,
        partial: partialGenerated,
      });

      async function run(variant) {
        const page = await browser.newPage();
        const errors = [],
          rejected = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
          if (message.type() === 'error' && message.text().includes('same input presence'))
            rejected.push(message.text());
        });
        try {
          await page.setContent('<main></main>');
          await page.addScriptTag({ content: script });
          const trace = await page.evaluate((name) => window.runProbe(name), variant);
          assert.deepEqual(errors, [], target);
          return { trace, rejected };
        } finally {
          await page.close();
        }
      }

      const main = await run('primary');
      assert.equal(main.rejected.length, 1, `${target} fixed gate rejection report`);
      assert.match(
        main.rejected[0],
        /ControlledPublicationProbe\.gate requires the same input presence/,
        target
      );
      assert.deepEqual(main.trace, expected, target);

      // Without the fixed presence check the rejected owner update is accepted and
      // its watcher sees the new controlled local instead of the retained snapshot.
      const uncheckedRun = await run('unchecked');
      assert.deepEqual(uncheckedRun.rejected, [], target);
      assert.deepEqual(
        uncheckedRun.trace.rejected,
        step('D', '0', 'init', 'init', [watched('D', '0', 'init', 'init')])
      );
      assert.notDeepEqual(uncheckedRun.trace, expected, target);

      // The control action returns successfully after writing only one staged field.
      // The observer must observe that partial commit, proving the atomic expectation
      // above distinguishes a complete rollback/commit from a partial publication.
      const partialRun = await run('partial');
      assert.equal(partialRun.rejected.length, 1, `${target} partial control keeps fixed gate`);
      assert.deepEqual(
        partialRun.trace.stageFailure,
        {
          outcome: { status: 'committed', value: 'X' },
          ...step('E', 'X', 'M:P', 'P|M:P', [watched('E', 'X', 'M:P', 'P|M:P')]),
        },
        `${target} partial commit fixture`
      );
      assert.notDeepEqual(partialRun.trace.stageFailure, expected.stageFailure);
      const { stageFailure: _partialFailure, ...partialRest } = partialRun.trace;
      const { stageFailure: _expectedFailure, ...expectedRest } = expected;
      assert.deepEqual(partialRest, expectedRest, `${target} partial control outside abort path`);
    });
});
