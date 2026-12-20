import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as core from '@proto.ui/core';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import {
  AUTHORING_DECLARATIONS,
  analyzeProtoProgram,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

const SLICE3_ENTRIES = [
  {
    id: 'async-region/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/base/src/async-region/root.proto.ts'),
    publicName: 'BaseAsyncRegionRoot',
    exportName: 'default',
    hookExport: 'asAsyncRegionRoot',
    hookImport: './async-region/root.proto.ts',
    bareSlot: false,
    gpuiExpectedPattern: /gpui does not implement accessible input busy/,
    gpuiReason: 'fail-closed:accessible-busy',
  },
  {
    id: 'surface/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/base/src/surface/root.proto.ts'),
    publicName: 'BaseSurfaceRoot',
    exportName: 'default',
    hookExport: 'asSurfaceRoot',
    hookImport: './surface/root.proto.ts',
    bareSlot: true,
    gpuiExpectedPattern: /GPUI does not yet support native lowering for slot view nodes/,
    gpuiReason: 'fail-closed:slot',
  },
  {
    id: 'text/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/base/src/text/root.proto.ts'),
    publicName: 'BaseTextRoot',
    exportName: 'default',
    hookExport: 'asTextRoot',
    hookImport: './text/root.proto.ts',
    bareSlot: true,
    gpuiExpectedPattern: /GPUI does not yet support native lowering for slot view nodes/,
    gpuiReason: 'fail-closed:slot',
  },
];

async function loadAdapterAndSlice3Prototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export {
          AdaptToWebComponent,
          setElementProps,
        } from './packages/adapters/web-component/src/index.ts';
        export {
          asyncRegionRoot,
          asAsyncRegionRoot,
        } from './packages/prototypes/base/src/async-region/index.ts';
        export {
          surfaceRoot,
          asSurfaceRoot,
        } from './packages/prototypes/base/src/surface/index.ts';
        export {
          textRoot,
          asTextRoot,
        } from './packages/prototypes/base/src/text/index.ts';
      `,
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: [
      'react',
      'react-dom',
      '@proto.ui/core',
      '@proto.ui/core/authoring',
      '@proto.ui/core/internal',
    ],
  });
  const mod = { exports: {} };
  const deps = {
    react: React,
    '@proto.ui/core': core,
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  };
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(
    (name) => (Object.hasOwn(deps, name) ? deps[name] : require(name)),
    mod,
    mod.exports
  );
  return mod.exports;
}

const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'Event',
  'EventTarget',
  'MouseEvent',
  'PointerEvent',
  'KeyboardEvent',
  'FocusEvent',
  'CustomEvent',
  'Node',
  'navigator',
  'MutationObserver',
  'getComputedStyle',
  'customElements',
]) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const WEB_EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

function createSingleFileProgram(fileName, sourceOverrides) {
  return createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    ...(sourceOverrides ? { sourceOverrides } : {}),
  });
}

function produceSingleFile(fileName, publicName, exportName = 'default') {
  const program = createSingleFileProgram(fileName);
  const analysis = analyzeProtoProgram(program);
  assert.deepEqual(
    analysis.diagnostics,
    [],
    `Source analysis failed for ${fileName}: ${JSON.stringify(analysis.diagnostics)}`
  );
  const result = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(
    result.status,
    'produced',
    `Producer failed for ${fileName} (${exportName}): ${JSON.stringify(result.diagnostics)}`
  );
  assert.deepEqual(result.diagnostics, [], `Producer diagnostics for ${fileName}`);
  return { analysis, component: result.component };
}

function produceVirtual(entryName, source, publicName) {
  const entry = path.join(repoRoot, 'packages/prototypes/base/src', entryName);
  const program = createSingleFileProgram(entry, { [entry]: source });
  const analysis = analyzeProtoProgram(program);
  assert.deepEqual(
    analysis.diagnostics,
    [],
    `Source analysis failed for ${entryName}: ${JSON.stringify(analysis.diagnostics)}`
  );
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
  assert.equal(
    result.status,
    'produced',
    `Producer failed for ${entryName}: ${JSON.stringify(result.diagnostics)}`
  );
  return result.component;
}

function assertGpuiFailsClosed(component, expectedPattern) {
  assert.throws(
    () => emitGpui(component),
    (err) => {
      assert.ok(err instanceof ComponentIRDiagnostic, `Expected ComponentIRDiagnostic, got ${err}`);
      assert.equal(err.code, 'host-lowering');
      assert.equal(err.category, 'backend-missing');
      assert.match(err.message, expectedPattern);
      return true;
    }
  );
}

function loadGenerated(text, dependencies = {}) {
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    mod,
    mod.exports
  );
  return mod.exports;
}

let wcSeed = 0;

async function mountCompiled(target, code, exportName, initialProps = {}, children = 'Content') {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const exportsObj = loadGenerated(code, Vue ? { vue: Vue } : {});
  const Component = exportsObj[exportName];
  const host = window.document.body.appendChild(window.document.createElement('main'));

  if (target === 'react') {
    const React = require('react');
    const root = require('react-dom/client').createRoot(host);
    const ref = React.createRef();
    let currentProps = { ...initialProps };
    const supportsRef = typeof Component === 'object' && Component !== null;
    const render = async () => {
      await React.act(async () => {
        root.render(
          React.createElement(
            Component,
            supportsRef ? { ref, ...currentProps } : { ...currentProps },
            children
          )
        );
        await flush();
      });
    };
    await render();
    return {
      handle: () => ref.current,
      hostEl: () => host,
      rootEl: () => host.firstElementChild,
      textContent: () => host.textContent,
      setProps: async (next) => {
        currentProps = { ...currentProps, ...next };
        await render();
      },
      dispose: async () => {
        await React.act(async () => root.unmount());
        host.remove();
      },
    };
  }

  if (target === 'vue3') {
    const ref = Vue.ref();
    const state = Vue.reactive({ ...initialProps });
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ref, ...state }, () => children),
    });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => ref.value,
      hostEl: () => host,
      rootEl: () => host.firstElementChild,
      textContent: () => host.textContent,
      setProps: async (next) => {
        Object.assign(state, next);
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        app.unmount();
        host.remove();
      },
    };
  }

  if (target === 'vue2') {
    const vm = new Vue({
      data() {
        return { p: { ...initialProps } };
      },
      render(h) {
        return h(Component, { ref: 'comp', props: this.p }, [h('p', children)]);
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.comp.handle,
      hostEl: () => host,
      rootEl: () => vm.$el,
      textContent: () => vm.$el.textContent,
      setProps: async (next) => {
        vm.p = { ...vm.p, ...next };
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
      },
    };
  }

  const tag = `pui-slice3-verify-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  el.textContent = children;
  Object.assign(el, initialProps);
  host.append(el);
  await flush();
  return {
    handle: () => el,
    hostEl: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild,
    textContent: () => el.textContent,
    setProps: async (next) => {
      Object.assign(el, next);
      await flush();
    },
    dispose: async () => {
      host.remove();
      await flush();
    },
  };
}

test('PU-1 Slice 3: per-file single-program verification (source analysis, producer, 4-Web lowering, GPUI fail-closed)', () => {
  const report = [];

  for (const entry of SLICE3_ENTRIES) {
    const { analysis, component } = produceSingleFile(
      entry.file,
      entry.publicName,
      entry.exportName
    );
    const webTargets = {};
    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(component);
      typecheckNativeModule(code, target);
      webTargets[target] = 'lowered';
    }
    assertGpuiFailsClosed(component, entry.gpuiExpectedPattern);

    report.push({
      file: entry.id,
      exportName: entry.exportName,
      sourceDiagnostics: analysis.diagnostics.length,
      producerStatus: 'produced',
      webTargets,
      gpui: entry.gpuiReason,
    });

    // Also verify the exported defineAsHook in an independent single-file consumer program.
    const viewExpr = entry.bareSlot ? 'r.slot()' : "r.el('div', {}, [r.slot()])";
    const consumerIR = produceVirtual(
      `__verify_slice3_${entry.hookExport}.proto.ts`,
      `
        import { definePrototype } from '@proto.ui/core/authoring';
        import { ${entry.hookExport} } from '${entry.hookImport}';
        export default definePrototype({
          name: 'verify-${entry.hookExport}-consumer',
          setup() {
            ${entry.hookExport}();
            return (r) => ${viewExpr};
          },
        });
      `,
      `${entry.publicName}Consumer`
    );
    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(consumerIR);
      typecheckNativeModule(code, target);
    }
    assertGpuiFailsClosed(consumerIR, entry.gpuiExpectedPattern);
  }

  assert.equal(report.length, 3);
  for (const row of report) {
    assert.equal(row.sourceDiagnostics, 0, row.file);
    assert.equal(row.producerStatus, 'produced', row.file);
    assert.deepEqual(row.webTargets, {
      react: 'lowered',
      vue3: 'lowered',
      vue2: 'lowered',
      'web-components': 'lowered',
    });
  }
});

test('PU-1 Slice 3: compiled AsyncRegionRoot projects aria-busy and busy state across all 4 Web targets', async () => {
  const entry = SLICE3_ENTRIES.find((item) => item.id === 'async-region/root.proto.ts');
  const { component } = produceSingleFile(entry.file, entry.publicName);

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(component);
    const mounted = await mountCompiled(target, code, entry.publicName, {}, 'Retry');
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('aria-busy'), 'false', `${target} default aria-busy`);
      assert.equal(rootEl.hasAttribute('role'), false, `${target} no role`);
      assert.equal(mounted.handle().busy, false, `${target} default busy state`);
      assert.equal(mounted.textContent(), 'Retry', `${target} preserves children`);

      await mounted.setProps({ busy: true });
      assert.equal(rootEl.getAttribute('aria-busy'), 'true', `${target} busy=true aria-busy`);
      assert.equal(mounted.handle().busy, true, `${target} busy=true state`);
      assert.equal(mounted.textContent(), 'Retry', `${target} preserves children while busy`);

      await mounted.setProps({ busy: false });
      assert.equal(rootEl.getAttribute('aria-busy'), 'false', `${target} busy=false aria-busy`);
      assert.equal(mounted.handle().busy, false, `${target} busy=false state`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-1 Slice 3: compiled SurfaceRoot and TextRoot preserve bare-slot passive DOM across all 4 Web targets', async () => {
  const passiveCases = [
    {
      id: 'surface/root.proto.ts',
      initialProps: { variant: 'outline', transitionState: 'preparing' },
      nextProps: { variant: 'solid', radius: 'lg', fade: true, hovered: true },
      children: 'Surface body',
    },
    {
      id: 'text/root.proto.ts',
      initialProps: { size: 'base', tone: 'default' },
      nextProps: { size: '2xl', tone: 'muted', weight: 'semibold', leading: 'size' },
      children: 'Heading copy',
    },
  ];

  for (const spec of passiveCases) {
    const entry = SLICE3_ENTRIES.find((item) => item.id === spec.id);
    const { component } = produceSingleFile(entry.file, entry.publicName);
    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(component);
      const mounted = await mountCompiled(
        target,
        code,
        entry.publicName,
        spec.initialProps,
        spec.children
      );
      try {
        assert.equal(mounted.textContent(), spec.children, `${spec.id} ${target} initial children`);
        if (target === 'react' || target === 'vue3') {
          assert.equal(
            mounted.hostEl().children.length,
            0,
            `${spec.id} ${target} must not synthesize extra wrapper elements`
          );
        } else if (target === 'vue2') {
          assert.equal(
            mounted.rootEl().tagName.toLowerCase(),
            'p',
            `${spec.id} vue2 must render the slotted child directly without a wrapper div`
          );
        } else {
          const shadow = mounted.hostEl().shadowRoot ?? mounted.hostEl();
          assert.equal(
            shadow.querySelector('div'),
            null,
            `${spec.id} web-components must not synthesize a wrapper div`
          );
        }

        await mounted.setProps(spec.nextProps);
        assert.equal(mounted.textContent(), spec.children, `${spec.id} ${target} updated children`);
      } finally {
        await mounted.dispose();
      }
    }
  }
});

test('PU-1 Slice 3: Adapter and Compiled React share identical trajectories and preserve 0.3 bridged asHook interoperability', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const {
    createReactAdapter,
    AdaptToWebComponent,
    setElementProps,
    asyncRegionRoot,
    asAsyncRegionRoot,
    surfaceRoot,
    asSurfaceRoot,
    textRoot,
    asTextRoot,
  } = await loadAdapterAndSlice3Prototypes();
  const { definePrototype } = core;
  const adapt = createReactAdapter(React);

  async function runAsyncRegionTrajectory(Component, isAdapter) {
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const read = () => {
      const el = host.firstElementChild;
      const busy = isAdapter ? ref.current.getExposes().busy.get() : ref.current.busy;
      return {
        busy,
        ariaBusy: el.getAttribute('aria-busy'),
        hasRole: el.hasAttribute('role'),
        text: el.textContent,
      };
    };
    const render = async (props) => {
      await React.act(async () => {
        root.render(React.createElement(Component, { ref, ...props }, 'Retry'));
        await flush();
      });
    };
    const trace = [];
    try {
      await render({});
      await React.act(async () => {
        await flush();
      });
      trace.push(['default', read()]);
      await render({ busy: true });
      await React.act(async () => {
        await flush();
      });
      trace.push(['busy-true', read()]);
      await render({ busy: false });
      await React.act(async () => {
        await flush();
      });
      trace.push(['busy-false', read()]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  const asyncEntry = SLICE3_ENTRIES.find((item) => item.id === 'async-region/root.proto.ts');
  const CompiledAsyncRegion = loadGenerated(
    emitReact(produceSingleFile(asyncEntry.file, asyncEntry.publicName).component)
  )[asyncEntry.publicName];
  const AdaptedAsyncRegion = adapt(asyncRegionRoot, { rootTag: 'div', schedule: (task) => task() });

  assert.deepEqual(
    await runAsyncRegionTrajectory(CompiledAsyncRegion, false),
    await runAsyncRegionTrajectory(AdaptedAsyncRegion, true)
  );

  // Verify 0.3 bridged defineAsHook consumers and bare-slot passive Web Component DOM preservation.
  for (const hook of [asAsyncRegionRoot, asSurfaceRoot, asTextRoot]) {
    assert.equal(hook.kind, 'asHook');
    assert.ok(Array.isArray(hook.modules));
    assert.equal(Object.isFrozen(hook.modules), true);
  }

  let capturedBusyHandle;
  const BridgedAsync = definePrototype({
    name: 'x-slice3-bridged-async',
    modules: asAsyncRegionRoot.modules,
    setup() {
      const inherited = asAsyncRegionRoot();
      capturedBusyHandle = inherited.stateHandles?.busy;
      return inherited.render;
    },
  });
  const BridgedSurface = definePrototype({
    name: 'x-slice3-bridged-surface',
    setup() {
      const inherited = asSurfaceRoot();
      return inherited.render;
    },
  });
  const BridgedText = definePrototype({
    name: 'x-slice3-bridged-text',
    setup() {
      const inherited = asTextRoot();
      return inherited.render;
    },
  });

  AdaptToWebComponent(BridgedAsync);
  AdaptToWebComponent(BridgedSurface);
  AdaptToWebComponent(BridgedText);
  AdaptToWebComponent(surfaceRoot);
  AdaptToWebComponent(textRoot);

  const bridgedAsyncEl = window.document.createElement('x-slice3-bridged-async');
  const control = window.document.createElement('button');
  control.textContent = 'Retry';
  bridgedAsyncEl.append(control);
  window.document.body.appendChild(bridgedAsyncEl);
  await flush();
  assert.equal(typeof capturedBusyHandle?.get, 'function');
  assert.equal(bridgedAsyncEl.getAttribute('aria-busy'), 'false');
  assert.equal(bridgedAsyncEl.firstChild, control);
  setElementProps(bridgedAsyncEl, { busy: true });
  await flush();
  assert.equal(bridgedAsyncEl.getAttribute('aria-busy'), 'true');
  assert.equal(capturedBusyHandle.get(), true);
  assert.equal(bridgedAsyncEl.firstChild, control);
  bridgedAsyncEl.remove();

  for (const tag of [
    'base-surface-root',
    'base-text-root',
    'x-slice3-bridged-surface',
    'x-slice3-bridged-text',
  ]) {
    const el = window.document.createElement(tag);
    const child = window.document.createElement('span');
    child.textContent = 'Passive';
    el.append(child);
    window.document.body.appendChild(el);
    await flush();
    assert.equal(
      el.firstChild,
      child,
      `${tag} must preserve direct slotted child without wrapper div`
    );
    assert.equal(el.hasAttribute('role'), false, `${tag} must not synthesize role`);
    el.remove();
  }
});
