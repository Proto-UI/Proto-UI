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
import { emitFlutter } from '../src/targets/flutter.ts';
import { createControlLabelRef, createLabelParticipant } from '../src/support/control-label.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

const WAVE4A_ENTRIES = [
  {
    id: 'text/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/base/src/text/root.proto.ts'),
    publicName: 'BaseTextRoot',
    exportName: 'default',
    hookExport: 'asTextRoot',
    hookImport: './text/root.proto.ts',
    bareSlot: true,
    gpuiExpectedPattern: /slot|empty: 'fallback'|fallback/i,
    flutterExpected: 'lowered',
  },
  {
    id: 'live-region/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/base/src/live-region/root.proto.ts'),
    publicName: 'BaseLiveRegionRoot',
    exportName: 'default',
    hookExport: 'asLiveRegionRoot',
    hookImport: './live-region/root.proto.ts',
    bareSlot: false,
    gpuiExpectedPattern: /accessible|live|atomic|role|slot/i,
    flutterExpected: 'fail-closed',
    flutterExpectedPattern: /accessible|live|atomic|role|slot/i,
  },
  {
    id: 'label/root.proto.ts',
    file: path.resolve(repoRoot, 'packages/prototypes/base/src/label/root.proto.ts'),
    publicName: 'BaseLabelRoot',
    exportName: 'default',
    hookExport: 'asLabelRoot',
    hookImport: './label/root.proto.ts',
    bareSlot: false,
    gpuiExpectedPattern: /control-label|slot/i,
    flutterExpected: 'fail-closed',
    flutterExpectedPattern: /control-label|slot/i,
  },
];

async function loadAdapterAndWave4APrototypes() {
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
          setElementAssociations,
        } from './packages/adapters/web-component/src/index.ts';
        export { textRoot, asTextRoot } from './packages/prototypes/base/src/text/index.ts';
        export {
          liveRegionRoot,
          asLiveRegionRoot,
        } from './packages/prototypes/base/src/live-region/index.ts';
        export { labelRoot, asLabelRoot } from './packages/prototypes/base/src/label/index.ts';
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

function assertNativeTargetFailsClosed(emitFn, component, expectedPattern, label) {
  assert.throws(
    () => emitFn(component),
    (err) => {
      assert.ok(
        err instanceof ComponentIRDiagnostic,
        `[${label}] Expected ComponentIRDiagnostic, got ${err}`
      );
      assert.equal(err.code, 'host-lowering', `[${label}] code`);
      assert.equal(err.category, 'backend-missing', `[${label}] category`);
      assert.match(err.message, expectedPattern, `[${label}] message`);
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
        currentProps = { ...next };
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
    const state = Vue.ref({ ...initialProps });
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ref, ...state.value }, () => children),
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
        state.value = { ...next };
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
        vm.p = { ...next };
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
      },
    };
  }

  const tag = `pui-wave4a-verify-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  el.textContent = children;
  Object.assign(el, initialProps);
  host.append(el);
  await flush();
  let previousKeys = Object.keys(initialProps);
  return {
    handle: () => el,
    hostEl: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild,
    textContent: () => el.textContent,
    setProps: async (next) => {
      for (const key of previousKeys) {
        if (!Object.hasOwn(next, key)) el[key] = undefined;
      }
      Object.assign(el, next);
      previousKeys = Object.keys(next);
      await flush();
    },
    dispose: async () => {
      host.remove();
      await flush();
    },
  };
}

function classTokens(el) {
  return (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).sort();
}

function adapterStyleTokens(el) {
  return (el?.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean).sort();
}

function dispatchClickGesture(target) {
  target.dispatchEvent(
    new window.PointerEvent('pointerdown', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      button: 0,
      isPrimary: true,
    })
  );
  target.dispatchEvent(
    new window.PointerEvent('pointerup', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      button: 0,
      isPrimary: true,
    })
  );
  target.dispatchEvent(
    new window.MouseEvent('click', {
      bubbles: true,
      composed: true,
      button: 0,
      detail: 1,
    })
  );
}

test('PU-1 Wave 4A: per-file single-program verification (source analysis, producer, 4-Web strict typecheck, GPUI/Flutter status)', () => {
  const report = [];

  for (const entry of WAVE4A_ENTRIES) {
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
    assertNativeTargetFailsClosed(
      emitGpui,
      component,
      entry.gpuiExpectedPattern,
      `${entry.id}:gpui`
    );
    let flutterStatus;
    if (entry.flutterExpected === 'lowered') {
      const dartCode = emitFlutter(component);
      assert.ok(dartCode.length > 0, `${entry.id}: flutter emitted non-empty Dart`);
      flutterStatus = 'lowered';
    } else {
      assertNativeTargetFailsClosed(
        emitFlutter,
        component,
        entry.flutterExpectedPattern,
        `${entry.id}:flutter`
      );
      flutterStatus = 'fail-closed';
    }

    report.push({
      file: entry.id,
      sourceDiagnostics: analysis.diagnostics.length,
      producerStatus: 'produced',
      webTargets,
      flutter: flutterStatus,
    });

    // Verify the exported defineAsHook in an independent single-file consumer program.
    const viewExpr = entry.bareSlot ? 'r.slot()' : "r.el('div', {}, [r.slot()])";
    const consumerIR = produceVirtual(
      `__verify_wave4a_${entry.hookExport}.proto.ts`,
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

test('PU-1 Wave 4A: compiled BaseTextRoot preserves bare-slot passive DOM across all 4 Web targets', async () => {
  const entry = WAVE4A_ENTRIES.find((item) => item.id === 'text/root.proto.ts');
  const { component } = produceSingleFile(entry.file, entry.publicName);

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(component);
    const mounted = await mountCompiled(
      target,
      code,
      entry.publicName,
      { size: 'lg', tone: 'muted', weight: 'semibold', leading: 'size' },
      'Preserved text'
    );
    try {
      assert.equal(mounted.textContent(), 'Preserved text', `${target} initial text`);
      if (target === 'react' || target === 'vue3') {
        assert.equal(
          mounted.hostEl().children.length,
          0,
          `${target} must not synthesize wrapper elements`
        );
      } else if (target === 'vue2') {
        assert.equal(
          mounted.rootEl().tagName.toLowerCase(),
          'p',
          'vue2 must render slotted child directly'
        );
      } else {
        const shadow = mounted.hostEl().shadowRoot ?? mounted.hostEl();
        assert.equal(shadow.querySelector('div'), null, 'wc must not synthesize wrapper div');
      }

      await mounted.setProps({ size: 'not-a-size', leading: 'tighter', tracking: 'tighter' });
      assert.equal(
        mounted.textContent(),
        'Preserved text',
        `${target} invalid fallback keeps text`
      );
      await mounted.setProps({});
      assert.equal(
        mounted.textContent(),
        'Preserved text',
        `${target} restored defaults keep text`
      );
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-1 Wave 4A: compiled BaseLiveRegionRoot projects role, aria-live, and aria-atomic across all 4 Web targets', async () => {
  const entry = WAVE4A_ENTRIES.find((item) => item.id === 'live-region/root.proto.ts');
  const { component } = produceSingleFile(entry.file, entry.publicName);

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(component);
    const mounted = await mountCompiled(target, code, entry.publicName, {}, '3 new notifications');
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'status', `${target} default role`);
      assert.equal(rootEl.getAttribute('aria-live'), 'polite', `${target} default aria-live`);
      assert.equal(rootEl.getAttribute('aria-atomic'), 'true', `${target} default aria-atomic`);
      assert.equal(rootEl.hasAttribute('tabindex'), false, `${target} non-focusable`);
      assert.equal(mounted.textContent(), '3 new notifications', `${target} preserves payload`);

      await mounted.setProps({ politeness: 'assertive', atomic: false });
      assert.equal(rootEl.getAttribute('role'), 'alert', `${target} assertive role`);
      assert.equal(rootEl.getAttribute('aria-live'), 'assertive', `${target} assertive aria-live`);
      assert.equal(rootEl.getAttribute('aria-atomic'), 'false', `${target} atomic=false`);
      assert.equal(mounted.textContent(), '3 new notifications', `${target} keeps payload`);

      await mounted.setProps({ politeness: 'polite', atomic: true });
      assert.equal(rootEl.getAttribute('role'), 'status', `${target} restored role`);
      assert.equal(rootEl.getAttribute('aria-live'), 'polite', `${target} restored aria-live`);
      assert.equal(rootEl.getAttribute('aria-atomic'), 'true', `${target} restored aria-atomic`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-1 Wave 4A: compiled BaseLabelRoot projects selection policy and control-label association across all 4 Web targets', async () => {
  const entry = WAVE4A_ENTRIES.find((item) => item.id === 'label/root.proto.ts');
  const { component } = produceSingleFile(entry.file, entry.publicName);

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(component);
    const control = window.document.body.appendChild(window.document.createElement('input'));
    const controller = new AbortController();
    const participant = createLabelParticipant();
    const ref = createControlLabelRef();
    let activations = 0;
    participant.attach(control, controller.signal, { naming: false, activation: false }, (live) => {
      if (live()) activations += 1;
    });
    participant.update({ controlLabel: ref });

    const associations = Object.freeze({ controlLabel: ref });
    const mounted = await mountCompiled(
      target,
      code,
      entry.publicName,
      { instanceAssociations: associations },
      'Enable alerts'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.tagName.toLowerCase(), 'span', `${target} renders span root`);
      assert.deepEqual(classTokens(rootEl), ['select-none'], `${target} default policy`);
      assert.ok(rootEl.id, `${target} assigns label id`);
      assert.equal(control.getAttribute('aria-labelledby'), rootEl.id, `${target} names control`);

      dispatchClickGesture(rootEl);
      await flush();
      assert.equal(activations, 1, `${target} activates paired control when activation=true`);

      await mounted.setProps({
        instanceAssociations: associations,
        naming: true,
        activation: false,
      });
      assert.deepEqual(classTokens(rootEl), [], `${target} passive naming-only clears select-none`);
      assert.equal(
        control.getAttribute('aria-labelledby'),
        rootEl.id,
        `${target} keeps aria-labelledby when naming=true`
      );
      dispatchClickGesture(rootEl);
      await flush();
      assert.equal(activations, 1, `${target} does not activate when activation=false`);

      await mounted.setProps({
        instanceAssociations: associations,
        activation: true,
        selection: 'text',
      });
      assert.deepEqual(classTokens(rootEl), ['select-text'], `${target} selection=text override`);

      await mounted.setProps({
        instanceAssociations: associations,
        activation: true,
        selection: 'auto',
      });
      assert.deepEqual(classTokens(rootEl), ['select-auto'], `${target} selection=auto override`);

      await mounted.setProps({
        instanceAssociations: associations,
        activation: false,
        selection: 'none',
      });
      assert.deepEqual(classTokens(rootEl), ['select-none'], `${target} selection=none override`);

      if (target === 'web-components') {
        await mounted.setProps({
          instanceAssociations: associations,
          activation: false,
          selection: 'policy',
        });
      } else {
        await mounted.setProps({ instanceAssociations: associations, activation: false });
      }
      assert.deepEqual(
        classTokens(rootEl),
        [],
        `${target} restoring selection policy restores passive`
      );
    } finally {
      await mounted.dispose();
      controller.abort();
      control.remove();
    }
  }
});

test('PU-1 Wave 4A: Adapter React and Compiled React share identical trajectories and preserve 0.3 bridged asHook interoperability', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const {
    createReactAdapter,
    AdaptToWebComponent,
    setElementProps,
    textRoot,
    asTextRoot,
    liveRegionRoot,
    asLiveRegionRoot,
    labelRoot,
    asLabelRoot,
  } = await loadAdapterAndWave4APrototypes();
  const { definePrototype } = core;
  const adapt = createReactAdapter(React);

  // 1. LiveRegion trajectory parity
  async function runLiveRegionTrajectory(Component) {
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const read = () => {
      const el = host.firstElementChild;
      return {
        role: el.getAttribute('role'),
        ariaLive: el.getAttribute('aria-live'),
        ariaAtomic: el.getAttribute('aria-atomic'),
        hasTabIndex: el.hasAttribute('tabindex'),
        text: el.textContent,
      };
    };
    const render = async (props) => {
      await React.act(async () => {
        root.render(React.createElement(Component, props, 'Saved'));
        await flush();
      });
    };
    const trace = [];
    try {
      await render({});
      trace.push(['default', read()]);
      await render({ politeness: 'assertive', atomic: false });
      trace.push(['assertive-false', read()]);
      await render({ politeness: 'polite', atomic: true });
      trace.push(['polite-true', read()]);
      await render({ politeness: 'assertive' });
      trace.push(['assertive-default-atomic', read()]);
      await render({});
      trace.push(['reset', read()]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  const liveEntry = WAVE4A_ENTRIES.find((item) => item.id === 'live-region/root.proto.ts');
  const CompiledLiveRegion = loadGenerated(
    emitReact(produceSingleFile(liveEntry.file, liveEntry.publicName).component)
  )[liveEntry.publicName];
  const AdaptedLiveRegion = adapt(liveRegionRoot, {
    rootTag: 'div',
    schedule: (task) => task(),
  });
  assert.deepEqual(
    await runLiveRegionTrajectory(CompiledLiveRegion),
    await runLiveRegionTrajectory(AdaptedLiveRegion)
  );

  // 2. Label selection-policy trajectory parity
  async function runLabelTrajectory(Component, isAdapter) {
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const read = () => {
      const el = host.firstElementChild;
      return {
        tokens: isAdapter ? adapterStyleTokens(el) : classTokens(el),
        hasRole: el.hasAttribute('role'),
        hasTabIndex: el.hasAttribute('tabindex'),
        text: el.textContent,
      };
    };
    const render = async (props) => {
      await React.act(async () => {
        root.render(React.createElement(Component, props, 'Label text'));
        await flush();
      });
    };
    const trace = [];
    try {
      await render({});
      trace.push(['default', read()]);
      await render({ activation: false });
      trace.push(['passive', read()]);
      await render({ activation: true, selection: 'text' });
      trace.push(['text-override', read()]);
      await render({ activation: true, selection: 'auto' });
      trace.push(['auto-override', read()]);
      await render({ activation: false, selection: 'none' });
      trace.push(['none-override', read()]);
      await render({ activation: false });
      trace.push(['passive-restored', read()]);
      await render({});
      trace.push(['default-restored', read()]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  const labelEntry = WAVE4A_ENTRIES.find((item) => item.id === 'label/root.proto.ts');
  const CompiledLabel = loadGenerated(
    emitReact(produceSingleFile(labelEntry.file, labelEntry.publicName).component)
  )[labelEntry.publicName];
  const AdaptedLabel = adapt(labelRoot, {
    rootTag: 'span',
    schedule: (task) => task(),
  });
  assert.deepEqual(
    await runLabelTrajectory(CompiledLabel, false),
    await runLabelTrajectory(AdaptedLabel, true)
  );

  // 3. Text passive trajectory parity
  async function runTextTrajectory(Component, isAdapter) {
    const host = window.document.body.appendChild(window.document.createElement('p'));
    const root = createRoot(host);
    const read = () => ({
      text: host.textContent,
      role: (isAdapter ? host.firstElementChild : host).getAttribute('role'),
      tabindex: (isAdapter ? host.firstElementChild : host).getAttribute('tabindex'),
    });
    const render = async (props) => {
      await React.act(async () => {
        root.render(React.createElement(Component, props, 'Passive copy'));
        await flush();
      });
    };
    const trace = [];
    try {
      await render({});
      trace.push(['default', read()]);
      await render({ size: 'xl', weight: 'bold', leading: 'size' });
      trace.push(['styled-props', read()]);
      await render({ size: 'invalid-size', tracking: 'tighter' });
      trace.push(['invalid-fallback', read()]);
      await render({});
      trace.push(['reset', read()]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  const textEntry = WAVE4A_ENTRIES.find((item) => item.id === 'text/root.proto.ts');
  const CompiledText = loadGenerated(
    emitReact(produceSingleFile(textEntry.file, textEntry.publicName).component)
  )[textEntry.publicName];
  const AdaptedText = adapt(textRoot, {
    rootTag: 'span',
    schedule: (task) => task(),
  });
  assert.deepEqual(
    await runTextTrajectory(CompiledText, false),
    await runTextTrajectory(AdaptedText, true)
  );

  // 4. Verify 0.3 bridged defineAsHook interoperability on Web Component Adapter
  for (const hook of [asTextRoot, asLiveRegionRoot, asLabelRoot]) {
    assert.equal(hook.kind, 'asHook');
    assert.ok(Array.isArray(hook.modules));
    assert.equal(Object.isFrozen(hook.modules), true);
  }

  const BridgedText = definePrototype({
    name: 'x-wave4a-bridged-text',
    modules: asTextRoot.modules,
    setup() {
      const inherited = asTextRoot();
      return inherited.render;
    },
  });
  const BridgedLiveRegion = definePrototype({
    name: 'x-wave4a-bridged-live-region',
    modules: asLiveRegionRoot.modules,
    setup() {
      const inherited = asLiveRegionRoot();
      return inherited.render;
    },
  });
  const BridgedLabel = definePrototype({
    name: 'x-wave4a-bridged-label',
    modules: asLabelRoot.modules,
    setup() {
      const inherited = asLabelRoot();
      return inherited.render;
    },
  });

  AdaptToWebComponent(BridgedText);
  AdaptToWebComponent(BridgedLiveRegion);
  AdaptToWebComponent(BridgedLabel);

  const bText = window.document.createElement('x-wave4a-bridged-text');
  const textSpan = window.document.createElement('span');
  textSpan.textContent = 'Bridged text';
  bText.append(textSpan);
  window.document.body.appendChild(bText);
  await flush();
  assert.equal(bText.firstChild, textSpan);
  assert.equal(bText.hasAttribute('role'), false);
  bText.remove();

  const bLive = window.document.createElement('x-wave4a-bridged-live-region');
  bLive.textContent = 'Alert payload';
  window.document.body.appendChild(bLive);
  await flush();
  assert.equal(bLive.getAttribute('role'), 'status');
  assert.equal(bLive.getAttribute('aria-live'), 'polite');
  assert.equal(bLive.getAttribute('aria-atomic'), 'true');
  setElementProps(bLive, { politeness: 'assertive', atomic: false });
  assert.equal(bLive.getAttribute('role'), 'alert');
  assert.equal(bLive.getAttribute('aria-live'), 'assertive');
  assert.equal(bLive.getAttribute('aria-atomic'), 'false');
  bLive.remove();

  const bLabel = window.document.createElement('x-wave4a-bridged-label');
  bLabel.textContent = 'Bridged label';
  window.document.body.appendChild(bLabel);
  await flush();
  assert.deepEqual(adapterStyleTokens(bLabel), ['select-none']);
  setElementProps(bLabel, { activation: false });
  bLabel.update();
  await flush();
  assert.deepEqual(adapterStyleTokens(bLabel), []);
  bLabel.remove();
});
