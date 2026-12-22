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
import { analyzeProtoProgram, createProtoProgram } from '../src/frontend.ts';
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

const WAVE4A_STYLED_ENTRIES = [
  // Brutalist (3)
  {
    id: 'brutalist/text/root.proto.ts',
    family: 'brutalist',
    kind: 'text',
    adapterKey: 'brutalistText',
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/text/root.proto.ts'),
    publicName: 'BrutalistTextRoot',
    gpuiExpected: 'fail-closed',
    flutterExpected: 'lowered',
  },
  {
    id: 'brutalist/live-region/root.proto.ts',
    family: 'brutalist',
    kind: 'live-region',
    adapterKey: 'brutalistLiveRegion',
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/live-region/root.proto.ts'),
    publicName: 'BrutalistLiveRegionRoot',
    gpuiExpected: 'fail-closed',
    flutterExpected: 'fail-closed',
  },
  {
    id: 'brutalist/label/root.proto.ts',
    family: 'brutalist',
    kind: 'label',
    adapterKey: 'brutalistLabel',
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/label/root.proto.ts'),
    publicName: 'BrutalistLabelRoot',
    gpuiExpected: 'fail-closed',
    flutterExpected: 'fail-closed',
  },
  // Duostrap (1)
  {
    id: 'duostrap/label/root.proto.ts',
    family: 'duostrap',
    kind: 'label',
    adapterKey: 'duostrapLabel',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/label/root.proto.ts'),
    publicName: 'DuostrapLabelRoot',
    gpuiExpected: 'fail-closed',
    flutterExpected: 'fail-closed',
  },
  // Liquid Glass (2)
  {
    id: 'liquid-glass/live-region/root.proto.ts',
    family: 'liquid-glass',
    kind: 'live-region',
    adapterKey: 'liquidGlassLiveRegion',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/live-region/root.proto.ts'
    ),
    publicName: 'LiquidGlassLiveRegionRoot',
    gpuiExpected: 'fail-closed',
    flutterExpected: 'fail-closed',
  },
  {
    id: 'liquid-glass/label/root.proto.ts',
    family: 'liquid-glass',
    kind: 'label',
    adapterKey: 'liquidGlassLabel',
    fileName: path.resolve(repoRoot, 'packages/prototypes/liquid-glass/src/label/root.proto.ts'),
    publicName: 'LiquidGlassLabelRoot',
    gpuiExpected: 'fail-closed',
    flutterExpected: 'fail-closed',
  },
];

async function loadAdapterAndStyledPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { default as brutalistText } from './packages/prototypes/brutalist/src/text/index.ts';
        export { liveRegionRoot as brutalistLiveRegion } from './packages/prototypes/brutalist/src/live-region/index.ts';
        export { default as brutalistLabel } from './packages/prototypes/brutalist/src/label/index.ts';
        export { default as duostrapLabel } from './packages/prototypes/duostrap/src/label/index.ts';
        export { default as liquidGlassLiveRegion } from './packages/prototypes/liquid-glass/src/live-region/index.ts';
        export { default as liquidGlassLabel } from './packages/prototypes/liquid-glass/src/label/index.ts';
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

const flush = () =>
  new Promise((resolve) => setTimeout(resolve, 0)).then(
    () => new Promise((resolve) => setImmediate(resolve))
  );

function inspectSingleFile(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
  const produced = produceComponentIR(program, { fileName, publicName, exportName });
  return { analysis, produced };
}

function produceFile(fileName, publicName, exportName = 'default') {
  const { analysis, produced } = inspectSingleFile(fileName, publicName, exportName);
  assert.equal(
    analysis.sourceValid,
    true,
    `${publicName}: ${JSON.stringify(analysis.diagnostics)}`
  );
  assert.equal(
    analysis.analysisComplete,
    true,
    `${publicName}: ${JSON.stringify(analysis.diagnostics)}`
  );
  assert.equal(
    produced.status,
    'produced',
    `${publicName}: ${JSON.stringify(produced.diagnostics)}`
  );
  assert.deepEqual(produced.diagnostics, [], `${publicName}: producer diagnostics`);
  return produced.component;
}

function assertNativeTargetFailsClosed(emitFn, targetName, component, label) {
  assert.throws(
    () => emitFn(component),
    (err) => {
      assert.ok(
        err instanceof ComponentIRDiagnostic,
        `[${label}:${targetName}] Expected ComponentIRDiagnostic, got ${err}`
      );
      assert.equal(err.category, 'backend-missing', `[${label}:${targetName}] category`);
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

async function mountCompiled(target, code, exportName, initialProps = {}, children = 'Sample') {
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
        return h(Component, { ref: 'comp', props: this.p }, [children]);
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.comp.handle,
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

  const tag = `pui-styled-wave4a-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  el.textContent = children;
  Object.assign(el, initialProps);
  host.append(el);
  await flush();
  let previousKeys = Object.keys(initialProps);
  return {
    handle: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild,
    textContent: () => el.textContent,
    setProps: async (next) => {
      const { instanceAssociations, ...declaredProps } = next;
      if (typeof el.setProps === 'function') {
        el.setProps(declaredProps);
        if (instanceAssociations !== undefined) {
          el.instanceAssociations = instanceAssociations;
        }
      } else {
        for (const key of previousKeys) {
          if (!Object.hasOwn(next, key)) el[key] = undefined;
        }
        Object.assign(el, next);
      }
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

test('Styled Wave 4A: per-file independent program verification across all 6 prototypes (4 Web strict typecheck + honest GPUI/Flutter status)', () => {
  const modulesByTarget = {
    react: [],
    vue3: [],
    vue2: [],
    'web-components': [],
  };

  for (const entry of WAVE4A_STYLED_ENTRIES) {
    const component = produceFile(entry.fileName, entry.publicName);

    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(component);
      assert.ok(code.length > 0, `${entry.id}: ${target} emitted code`);
      modulesByTarget[target].push(code);
    }

    assertNativeTargetFailsClosed(emitGpui, 'gpui', component, entry.id);

    if (entry.flutterExpected === 'lowered') {
      const dartCode = emitFlutter(component);
      assert.ok(dartCode.length > 0, `${entry.id}: flutter emitted non-empty Dart`);
    } else {
      assertNativeTargetFailsClosed(emitFlutter, 'flutter', component, entry.id);
    }
  }

  for (const [target, modules] of Object.entries(modulesByTarget)) {
    assert.equal(modules.length, WAVE4A_STYLED_ENTRIES.length);
    typecheckNativeModule(modules, target);
  }
});

test('Styled Wave 4A: compiled LiveRegionRoot executes natively across Brutalist & Liquid Glass on all 4 Web targets', async () => {
  const entries = WAVE4A_STYLED_ENTRIES.filter((item) => item.kind === 'live-region');
  assert.equal(entries.length, 2);

  for (const entry of entries) {
    const component = produceFile(entry.fileName, entry.publicName);
    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(component);
      const mounted = await mountCompiled(target, code, entry.publicName, {}, 'Saved changes');
      try {
        const rootEl = mounted.rootEl();
        assert.equal(rootEl.tagName.toLowerCase(), 'div', `${entry.id} ${target} div root`);
        assert.equal(rootEl.getAttribute('role'), 'status', `${entry.id} ${target} default role`);
        assert.equal(
          rootEl.getAttribute('aria-live'),
          'polite',
          `${entry.id} ${target} default aria-live`
        );
        assert.equal(
          rootEl.getAttribute('aria-atomic'),
          'true',
          `${entry.id} ${target} default aria-atomic`
        );
        assert.equal(rootEl.hasAttribute('tabindex'), false, `${entry.id} ${target} non-focusable`);
        assert.equal(mounted.textContent(), 'Saved changes', `${entry.id} ${target} payload`);
        const tokens = new Set(classTokens(rootEl));
        assert.ok(tokens.has('min-w-0'), `${entry.id} ${target} min-w-0`);
        assert.ok(tokens.has('max-w-full'), `${entry.id} ${target} max-w-full`);
        assert.ok(tokens.has('text-foreground'), `${entry.id} ${target} text-foreground`);

        await mounted.setProps({ politeness: 'assertive', atomic: false });
        assert.equal(rootEl.getAttribute('role'), 'alert', `${entry.id} ${target} assertive role`);
        assert.equal(
          rootEl.getAttribute('aria-live'),
          'assertive',
          `${entry.id} ${target} assertive aria-live`
        );
        assert.equal(
          rootEl.getAttribute('aria-atomic'),
          'false',
          `${entry.id} ${target} atomic=false`
        );

        await mounted.setProps({});
        assert.equal(rootEl.getAttribute('role'), 'status', `${entry.id} ${target} fallback role`);
        assert.equal(
          rootEl.getAttribute('aria-live'),
          'polite',
          `${entry.id} ${target} fallback aria-live`
        );
        assert.equal(
          rootEl.getAttribute('aria-atomic'),
          'true',
          `${entry.id} ${target} fallback aria-atomic`
        );
      } finally {
        await mounted.dispose();
      }
    }
  }
});

test('Styled Wave 4A: compiled LabelRoot executes natively with control-label association across Brutalist, Duostrap & Liquid Glass on all 4 Web targets', async () => {
  const entries = WAVE4A_STYLED_ENTRIES.filter((item) => item.kind === 'label');
  assert.equal(entries.length, 3);

  for (const entry of entries) {
    const component = produceFile(entry.fileName, entry.publicName);
    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(component);
      const control = window.document.body.appendChild(window.document.createElement('input'));
      const controller = new AbortController();
      const participant = createLabelParticipant();
      const ref = createControlLabelRef();
      let activations = 0;
      participant.attach(
        control,
        controller.signal,
        { naming: false, activation: false },
        (live) => {
          if (live()) activations += 1;
        }
      );
      participant.update({ controlLabel: ref });
      const associations = Object.freeze({ controlLabel: ref });

      const mounted = await mountCompiled(
        target,
        code,
        entry.publicName,
        { instanceAssociations: associations },
        'Notifications'
      );
      try {
        const rootEl = mounted.rootEl();
        assert.equal(rootEl.tagName.toLowerCase(), 'span', `${entry.id} ${target} span root`);
        assert.ok(rootEl.id, `${entry.id} ${target} assigns label id`);
        assert.equal(
          control.getAttribute('aria-labelledby'),
          rootEl.id,
          `${entry.id} ${target} names control`
        );

        let tokens = new Set(classTokens(rootEl));
        assert.ok(tokens.has('select-none'), `${entry.id} ${target} default select-none`);
        assert.ok(tokens.has('text-foreground'), `${entry.id} ${target} default ink`);

        dispatchClickGesture(rootEl);
        await flush();
        assert.equal(activations, 1, `${entry.id} ${target} click activates control`);

        await mounted.setProps({
          instanceAssociations: associations,
          naming: true,
          activation: false,
        });
        tokens = new Set(classTokens(rootEl));
        assert.ok(!tokens.has('select-none'), `${entry.id} ${target} passive clears select-none`);

        if (entry.family === 'liquid-glass') {
          await mounted.setProps({
            instanceAssociations: associations,
            tone: 'secondary',
          });
          tokens = new Set(classTokens(rootEl));
          assert.ok(tokens.has('text-muted-foreground'), `${entry.id} ${target} secondary tone`);
          assert.ok(!tokens.has('text-foreground'), `${entry.id} ${target} drops primary tone`);

          await mounted.setProps({ instanceAssociations: associations });
          tokens = new Set(classTokens(rootEl));
          assert.ok(
            tokens.has('text-foreground'),
            `${entry.id} ${target} fallback restores primary`
          );
        }
      } finally {
        controller.abort();
        control.remove();
        await mounted.dispose();
      }
    }
  }
});

test('Styled Wave 4A: compiled BrutalistTextRoot executes natively with typography & fallback recovery across all 4 Web targets', async () => {
  const entry = WAVE4A_STYLED_ENTRIES.find((item) => item.id === 'brutalist/text/root.proto.ts');
  assert.ok(entry);
  const component = produceFile(entry.fileName, entry.publicName);

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(component);
    const mounted = await mountCompiled(target, code, entry.publicName, {}, 'Body copy');
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.tagName.toLowerCase(), 'span', `${target} span root`);
      assert.equal(mounted.textContent(), 'Body copy', `${target} text`);

      let tokens = new Set(classTokens(rootEl));
      assert.ok(tokens.has('text-base'), `${target} default text-base`);
      assert.ok(tokens.has('text-foreground'), `${target} default text-foreground`);
      assert.ok(tokens.has('font-normal'), `${target} default font-normal`);
      assert.ok(tokens.has('font-sans'), `${target} default font-sans`);
      assert.ok(tokens.has('leading-normal'), `${target} default leading-normal`);
      assert.ok(tokens.has('tracking-normal'), `${target} default tracking-normal`);
      assert.ok(tokens.has('not-italic'), `${target} default not-italic`);
      assert.ok(tokens.has('no-underline'), `${target} default no-underline`);

      await mounted.setProps({
        size: 'lg',
        tone: 'muted',
        weight: 'semibold',
        font: 'mono',
        leading: 'tight',
        tracking: 'tight',
        emphasis: 'italic',
        decoration: 'underline',
      });
      tokens = new Set(classTokens(rootEl));
      assert.ok(tokens.has('text-lg'), `${target} text-lg`);
      assert.ok(tokens.has('text-muted-foreground'), `${target} muted`);
      assert.ok(tokens.has('font-semibold'), `${target} font-semibold`);
      assert.ok(tokens.has('font-mono'), `${target} font-mono`);
      assert.ok(tokens.has('leading-tight'), `${target} leading-tight`);
      assert.ok(tokens.has('tracking-tight'), `${target} tracking-tight`);
      assert.ok(tokens.has('italic'), `${target} italic`);
      assert.ok(tokens.has('underline'), `${target} underline`);

      await mounted.setProps({});
      tokens = new Set(classTokens(rootEl));
      assert.ok(tokens.has('text-base'), `${target} fallback text-base`);
      assert.ok(tokens.has('text-foreground'), `${target} fallback text-foreground`);
      assert.ok(tokens.has('font-normal'), `${target} fallback font-normal`);
      assert.ok(tokens.has('not-italic'), `${target} fallback not-italic`);
      assert.ok(tokens.has('no-underline'), `${target} fallback no-underline`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('Styled Wave 4A: React Adapter vs Compiled React exact token and attribute parity across all 6 prototypes', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const loaded = await loadAdapterAndStyledPrototypes();
  const adapt = loaded.createReactAdapter(React);

  const CASES = [
    {
      entryId: 'brutalist/live-region/root.proto.ts',
      steps: [{}, { politeness: 'assertive', atomic: false }, {}],
      attrs: ['role', 'aria-live', 'aria-atomic'],
    },
    {
      entryId: 'liquid-glass/live-region/root.proto.ts',
      steps: [{}, { politeness: 'assertive', atomic: false }, {}],
      attrs: ['role', 'aria-live', 'aria-atomic'],
    },
    {
      entryId: 'brutalist/label/root.proto.ts',
      steps: [{}, { activation: false }, { selection: 'text' }],
      attrs: [],
    },
    {
      entryId: 'duostrap/label/root.proto.ts',
      steps: [{}, { activation: false }, { selection: 'text' }],
      attrs: [],
    },
    {
      entryId: 'liquid-glass/label/root.proto.ts',
      steps: [{}, { tone: 'secondary' }, { activation: false, tone: 'primary' }],
      attrs: [],
    },
    {
      entryId: 'brutalist/text/root.proto.ts',
      steps: [
        {},
        { size: '2xl', tone: 'muted', weight: 'bold', emphasis: 'italic', decoration: 'underline' },
        {},
      ],
      attrs: [],
    },
  ];

  for (const testCase of CASES) {
    const entry = WAVE4A_STYLED_ENTRIES.find((item) => item.id === testCase.entryId);
    assert.ok(entry, `Missing entry ${testCase.entryId}`);
    const proto = loaded[entry.adapterKey];
    const AdapterComp = adapt(proto);
    const ir = produceFile(entry.fileName, entry.publicName);
    const compiledCode = emitReact(ir);

    const adapterHost = window.document.body.appendChild(window.document.createElement('div'));
    const adapterRoot = createRoot(adapterHost);
    const compiled = await mountCompiled('react', compiledCode, entry.publicName, {}, 'Parity');

    try {
      for (const step of testCase.steps) {
        await React.act(async () => {
          adapterRoot.render(React.createElement(AdapterComp, step, 'Parity'));
          await flush();
        });
        await compiled.setProps(step);

        const adapterEl = adapterHost.firstElementChild;
        const compiledEl = compiled.rootEl();
        assert.deepEqual(
          classTokens(compiledEl),
          adapterStyleTokens(adapterEl),
          `${entry.id} tokens parity for ${JSON.stringify(step)}`
        );
        for (const attr of testCase.attrs) {
          assert.equal(
            compiledEl.getAttribute(attr),
            adapterEl.getAttribute(attr),
            `${entry.id} attr ${attr} parity for ${JSON.stringify(step)}`
          );
        }
      }
    } finally {
      await React.act(async () => adapterRoot.unmount());
      adapterHost.remove();
      await compiled.dispose();
    }
  }
});
