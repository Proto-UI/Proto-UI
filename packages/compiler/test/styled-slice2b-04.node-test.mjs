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
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

/**
 * Styled Families Slice 2B — 19 prototypes migrated onto pure @proto.ui/core/authoring
 * (reusing Base ./async-region/root/proto, ./scroll-area/{root,scrollbar,thumb}/proto,
 * and ./switch/{root,thumb}/proto):
 * - AsyncRegion (4/4): shadcn, brutalist, duostrap, liquid-glass
 * - ScrollArea (11/12): shadcn/{root,thumb}, brutalist/{root,scrollbar,thumb},
 *   duostrap/{root,scrollbar,thumb}, liquid-glass/{root,scrollbar,thumb}
 * - Switch (4/8): duostrap/{root,thumb}, liquid-glass/{root,thumb}
 */
const ALL_WEB_LOWERED = {
  react: 'lowered',
  vue3: 'lowered',
  vue2: 'lowered',
  'web-components': 'lowered',
};

const SLICE2B_ENTRIES = [
  // AsyncRegion (4) — bare slot root: WC lowered via slot-root style-rule (#2957)
  {
    id: 'shadcn/async-region/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/async-region/root.proto.ts'),
    publicName: 'ShadcnAsyncRegionRoot',
    webExpected: {
      react: 'fail-closed',
      vue3: 'fail-closed',
      vue2: 'fail-closed',
      'web-components': 'lowered',
    },
  },
  {
    id: 'brutalist/async-region/root.proto.ts',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/brutalist/src/async-region/root.proto.ts'
    ),
    publicName: 'BrutalistAsyncRegionRoot',
    webExpected: {
      react: 'fail-closed',
      vue3: 'fail-closed',
      vue2: 'fail-closed',
      'web-components': 'lowered',
    },
  },
  {
    id: 'duostrap/async-region/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/async-region/root.proto.ts'),
    publicName: 'DuostrapAsyncRegionRoot',
    webExpected: {
      react: 'fail-closed',
      vue3: 'fail-closed',
      vue2: 'fail-closed',
      'web-components': 'lowered',
    },
  },
  {
    id: 'liquid-glass/async-region/root.proto.ts',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/async-region/root.proto.ts'
    ),
    publicName: 'LiquidGlassAsyncRegionRoot',
    webExpected: {
      react: 'fail-closed',
      vue3: 'fail-closed',
      vue2: 'fail-closed',
      'web-components': 'lowered',
    },
  },

  // ScrollArea (11) — ALL 11 lower cleanly across all 4 Web targets
  {
    id: 'shadcn/scroll-area/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/scroll-area/root.proto.ts'),
    publicName: 'ShadcnScrollAreaRoot',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'shadcn/scroll-area/thumb.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/shadcn/src/scroll-area/thumb.proto.ts'),
    publicName: 'ShadcnScrollAreaThumb',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'brutalist/scroll-area/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/brutalist/src/scroll-area/root.proto.ts'),
    publicName: 'BrutalistScrollAreaRoot',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'brutalist/scroll-area/scrollbar.proto.ts',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/brutalist/src/scroll-area/scrollbar.proto.ts'
    ),
    publicName: 'BrutalistScrollAreaScrollbar',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'brutalist/scroll-area/thumb.proto.ts',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/brutalist/src/scroll-area/thumb.proto.ts'
    ),
    publicName: 'BrutalistScrollAreaThumb',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'duostrap/scroll-area/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/scroll-area/root.proto.ts'),
    publicName: 'DuostrapScrollAreaRoot',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'duostrap/scroll-area/scrollbar.proto.ts',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/duostrap/src/scroll-area/scrollbar.proto.ts'
    ),
    publicName: 'DuostrapScrollAreaScrollbar',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'duostrap/scroll-area/thumb.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/scroll-area/thumb.proto.ts'),
    publicName: 'DuostrapScrollAreaThumb',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'liquid-glass/scroll-area/root.proto.ts',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/scroll-area/root.proto.ts'
    ),
    publicName: 'LiquidGlassScrollAreaRoot',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'liquid-glass/scroll-area/scrollbar.proto.ts',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/scroll-area/scrollbar.proto.ts'
    ),
    publicName: 'LiquidGlassScrollAreaScrollbar',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'liquid-glass/scroll-area/thumb.proto.ts',
    fileName: path.resolve(
      repoRoot,
      'packages/prototypes/liquid-glass/src/scroll-area/thumb.proto.ts'
    ),
    publicName: 'LiquidGlassScrollAreaThumb',
    webExpected: ALL_WEB_LOWERED,
  },

  // Switch (4) — Roots lower on React/Vue3/Vue2 (WC fail-closed on HTMLElement.draggable); Thumbs 4/4 Web
  {
    id: 'duostrap/switch/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/switch/root.proto.ts'),
    publicName: 'DuostrapSwitchRoot',
    webExpected: {
      react: 'lowered',
      vue3: 'lowered',
      vue2: 'lowered',
      'web-components': 'fail-closed',
    },
  },
  {
    id: 'duostrap/switch/thumb.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/duostrap/src/switch/thumb.proto.ts'),
    publicName: 'DuostrapSwitchThumb',
    webExpected: ALL_WEB_LOWERED,
  },
  {
    id: 'liquid-glass/switch/root.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/liquid-glass/src/switch/root.proto.ts'),
    publicName: 'LiquidGlassSwitchRoot',
    webExpected: {
      react: 'lowered',
      vue3: 'lowered',
      vue2: 'lowered',
      'web-components': 'fail-closed',
    },
  },
  {
    id: 'liquid-glass/switch/thumb.proto.ts',
    fileName: path.resolve(repoRoot, 'packages/prototypes/liquid-glass/src/switch/thumb.proto.ts'),
    publicName: 'LiquidGlassSwitchThumb',
    webExpected: ALL_WEB_LOWERED,
  },
];

const WEB_EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

async function loadAdapterAndStyledPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export {
          ShadcnScrollAreaRoot as shadcnScrollAreaRoot,
          ShadcnScrollAreaThumb as shadcnScrollAreaThumb,
        } from './packages/prototypes/shadcn/src/scroll-area/index.ts';
        export {
          BrutalistScrollAreaRoot as brutalistScrollAreaRoot,
          BrutalistScrollAreaScrollbar as brutalistScrollAreaScrollbar,
          BrutalistScrollAreaThumb as brutalistScrollAreaThumb,
        } from './packages/prototypes/brutalist/src/scroll-area/index.ts';
        export {
          scrollAreaRoot as duostrapScrollAreaRoot,
          scrollAreaScrollbar as duostrapScrollAreaScrollbar,
          scrollAreaThumb as duostrapScrollAreaThumb,
        } from './packages/prototypes/duostrap/src/scroll-area/index.ts';
        export {
          scrollAreaRoot as liquidGlassScrollAreaRoot,
          scrollAreaScrollbar as liquidGlassScrollAreaScrollbar,
          scrollAreaThumb as liquidGlassScrollAreaThumb,
        } from './packages/prototypes/liquid-glass/src/scroll-area/index.ts';
        export {
          switchRoot as duostrapSwitchRoot,
        } from './packages/prototypes/duostrap/src/switch/index.ts';
        export {
          switchRoot as liquidGlassSwitchRoot,
        } from './packages/prototypes/liquid-glass/src/switch/index.ts';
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

const flush = () =>
  new Promise((resolve) => setTimeout(resolve, 0)).then(
    () => new Promise((resolve) => setImmediate(resolve))
  );

function produceFile(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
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
  const produced = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(
    produced.status,
    'produced',
    `${publicName}: ${JSON.stringify(produced.diagnostics)}`
  );
  assert.deepEqual(produced.diagnostics, [], `${publicName}: producer diagnostics`);
  return produced.component;
}

function assertTargetFailsClosed(emitFn, targetName, component, label) {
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
      act: async (fn) => {
        await React.act(async () => {
          await fn();
          await flush();
        });
      },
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
      act: async (fn) => {
        await fn();
        await Vue.nextTick();
        await flush();
      },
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
      act: async (fn) => {
        await fn();
        await Vue.nextTick();
        await flush();
      },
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

  const tag = `pui-styled-slice2b-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  el.textContent = children;
  Object.assign(el, initialProps);
  host.append(el);
  await flush();
  return {
    handle: () => el,
    hostEl: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild ?? el,
    setProps: async (next) => {
      if (typeof el.setProps === 'function') el.setProps(next);
      else Object.assign(el, next);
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
  const Ctor = window.PointerEvent ?? window.MouseEvent;
  target.dispatchEvent(
    new Ctor('pointerdown', {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 1,
      clientY: 1,
    })
  );
  target.dispatchEvent(
    new Ctor('pointerup', {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 1,
      clientY: 1,
    })
  );
  target.dispatchEvent(
    new window.MouseEvent('click', {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: 1,
      button: 0,
      clientX: 1,
      clientY: 1,
    })
  );
}

const emittedByEntry = new Map();

test('Styled Slice 2B: per-file independent source analysis, 0-diagnostic IR, strict Web typecheck, and honest fail-closed diagnostics across all 19 prototypes', () => {
  const generatedByTarget = {
    react: [],
    vue3: [],
    vue2: [],
    'web-components': [],
  };

  for (const entry of SLICE2B_ENTRIES) {
    const component = produceFile(entry.fileName, entry.publicName);

    const emitted = {};
    for (const [target, emitFn] of Object.entries(WEB_EMITTERS)) {
      if (entry.webExpected[target] === 'lowered') {
        const result = emitFn(component);
        const code = typeof result === 'string' ? result : result.code;
        emitted[target] = code;
        generatedByTarget[target].push(code);
      } else {
        assertTargetFailsClosed(emitFn, target, component, entry.id);
      }
    }
    emittedByEntry.set(entry.id, emitted);

    assertTargetFailsClosed(emitGpui, 'gpui', component, entry.id);
    assertTargetFailsClosed(emitFlutter, 'flutter', component, entry.id);
  }

  assert.equal(generatedByTarget.react.length, 15);
  assert.equal(generatedByTarget.vue3.length, 15);
  assert.equal(generatedByTarget.vue2.length, 15);
  assert.equal(generatedByTarget['web-components'].length, 17);

  for (const [target, modules] of Object.entries(generatedByTarget)) {
    typecheckNativeModule(modules, target);
  }
});

test('Styled Slice 2B: compiled ScrollArea scrollbars and AsyncRegion WC execute across Web targets', async () => {
  const brutalistScrollbarId = 'brutalist/scroll-area/scrollbar.proto.ts';
  const duostrapScrollbarId = 'duostrap/scroll-area/scrollbar.proto.ts';
  const liquidGlassScrollbarId = 'liquid-glass/scroll-area/scrollbar.proto.ts';

  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    // BrutalistScrollAreaScrollbar toggles vertical/horizontal tokens and corner-filler span visibility.
    const brutalistBar = await mountCompiled(
      target,
      emittedByEntry.get(brutalistScrollbarId)[target],
      'BrutalistScrollAreaScrollbar',
      { orientation: 'vertical' },
      'Thumb'
    );
    try {
      const root = brutalistBar.rootEl();
      assert.ok(classTokens(root).includes('bg-lavender'), `${target} brutalist base`);
      assert.ok(classTokens(root).includes('right-0'), `${target} brutalist vertical`);
      assert.ok(!classTokens(root).includes('bottom-0'), `${target} brutalist not horizontal`);
      const cornerSpan = root.querySelector('span');
      assert.ok(cornerSpan, `${target} brutalist corner filler exists`);
      assert.ok(
        classTokens(cornerSpan).includes('hidden'),
        `${target} corner hidden when vertical`
      );

      await brutalistBar.setProps({ orientation: 'horizontal' });
      const rootH = brutalistBar.rootEl();
      assert.ok(classTokens(rootH).includes('bottom-0'), `${target} brutalist horizontal`);
      assert.ok(!classTokens(rootH).includes('right-0'), `${target} brutalist not vertical`);
      const cornerSpanH = rootH.querySelector('span');
      assert.ok(
        !classTokens(cornerSpanH).includes('hidden'),
        `${target} corner visible when horizontal`
      );
      assert.ok(
        classTokens(cornerSpanH).includes('pointer-events-none'),
        `${target} corner non-interactive`
      );
    } finally {
      await brutalistBar.dispose();
    }

    // DuostrapScrollAreaScrollbar switches vertical/horizontal geometry tokens.
    const duostrapBar = await mountCompiled(
      target,
      emittedByEntry.get(duostrapScrollbarId)[target],
      'DuostrapScrollAreaScrollbar',
      { orientation: 'vertical' },
      'Thumb'
    );
    try {
      const rootV = duostrapBar.rootEl();
      assert.ok(classTokens(rootV).includes('bg-[#eee]'), `${target} duostrap trough`);
      assert.ok(classTokens(rootV).includes('w-[12px]'), `${target} duostrap vertical`);

      await duostrapBar.setProps({ orientation: 'horizontal' });
      const rootH = duostrapBar.rootEl();
      assert.ok(classTokens(rootH).includes('h-[12px]'), `${target} duostrap horizontal`);
      assert.ok(classTokens(rootH).includes('flex-col'), `${target} duostrap horizontal flex-col`);
    } finally {
      await duostrapBar.dispose();
    }

    // LiquidGlassScrollAreaScrollbar switches vertical/horizontal geometry tokens.
    const liquidBar = await mountCompiled(
      target,
      emittedByEntry.get(liquidGlassScrollbarId)[target],
      'LiquidGlassScrollAreaScrollbar',
      { orientation: 'vertical' },
      'Thumb'
    );
    try {
      assert.ok(classTokens(liquidBar.rootEl()).includes('w-2.5'), `${target} liquid vertical`);
      await liquidBar.setProps({ orientation: 'horizontal' });
      assert.ok(classTokens(liquidBar.rootEl()).includes('h-2.5'), `${target} liquid horizontal`);
    } finally {
      await liquidBar.dispose();
    }
  }

  // Compiled Web Components slot-root AsyncRegion projects host classes and aria-busy with zero wrapper element.
  for (const [id, name, expectedToken] of [
    ['shadcn/async-region/root.proto.ts', 'ShadcnAsyncRegionRoot', 'text-foreground'],
    ['brutalist/async-region/root.proto.ts', 'BrutalistAsyncRegionRoot', 'font-sans'],
    ['liquid-glass/async-region/root.proto.ts', 'LiquidGlassAsyncRegionRoot', 'text-foreground'],
  ]) {
    const mounted = await mountCompiled(
      'web-components',
      emittedByEntry.get(id)['web-components'],
      name,
      { busy: false },
      'Status'
    );
    try {
      const host = mounted.hostEl();
      assert.equal(host.getAttribute('aria-busy'), 'false', `${name} initial aria-busy`);
      assert.ok(classTokens(host).includes(expectedToken), `${name} host class ${expectedToken}`);
      await mounted.setProps({ busy: true });
      assert.equal(host.getAttribute('aria-busy'), 'true', `${name} busy aria-busy`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('Styled Slice 2B: compiled DuostrapSwitchRoot and LiquidGlassSwitchRoot execute toggle, aria-checked, disabled guard, and checked paint across React, Vue 3, and Vue 2', async () => {
  const cases = [
    {
      id: 'duostrap/switch/root.proto.ts',
      publicName: 'DuostrapSwitchRoot',
      checkedToken: 'bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]',
      disabledToken: 'cursor-not-allowed',
    },
    {
      id: 'liquid-glass/switch/root.proto.ts',
      publicName: 'LiquidGlassSwitchRoot',
      checkedToken: 'bg-primary',
      disabledToken: 'cursor-not-allowed',
    },
  ];

  for (const item of cases) {
    for (const target of ['react', 'vue3', 'vue2']) {
      const mounted = await mountCompiled(
        target,
        emittedByEntry.get(item.id)[target],
        item.publicName,
        {},
        'Thumb'
      );
      try {
        const el = mounted.rootEl();
        assert.equal(el.getAttribute('role'), 'switch', `${item.publicName}/${target} role`);
        assert.equal(
          el.getAttribute('aria-checked'),
          'false',
          `${item.publicName}/${target} initial aria-checked`
        );
        assert.ok(
          !classTokens(el).includes(item.checkedToken),
          `${item.publicName}/${target} initial unchecked paint`
        );

        await mounted.act(() => dispatchClickGesture(el));
        assert.equal(
          el.getAttribute('aria-checked'),
          'true',
          `${item.publicName}/${target} toggled aria-checked`
        );
        assert.ok(
          classTokens(el).includes(item.checkedToken),
          `${item.publicName}/${target} checked paint`
        );

        await mounted.setProps({ disabled: true });
        assert.equal(
          el.getAttribute('aria-disabled'),
          'true',
          `${item.publicName}/${target} aria-disabled`
        );
        assert.ok(
          classTokens(el).includes(item.disabledToken),
          `${item.publicName}/${target} disabled cursor`
        );
        await mounted.act(() => dispatchClickGesture(el));
        assert.equal(
          el.getAttribute('aria-checked'),
          'true',
          `${item.publicName}/${target} disabled stays checked`
        );
      } finally {
        await mounted.dispose();
      }
    }
  }
});

test('Styled Slice 2B: React Adapter vs Compiled React exact token and attribute parity on ScrollArea and Switch', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const loaded = await loadAdapterAndStyledPrototypes();
  const AdaptToReact = loaded.createReactAdapter({
    createElement: React.createElement,
    useEffect: React.useEffect,
    useLayoutEffect: React.useLayoutEffect,
    useRef: React.useRef,
    useState: React.useState,
    useMemo: React.useMemo,
    forwardRef: React.forwardRef,
    useImperativeHandle: React.useImperativeHandle,
  });

  const parityCases = [
    {
      id: 'shadcn/scroll-area/root.proto.ts',
      publicName: 'ShadcnScrollAreaRoot',
      proto: loaded.shadcnScrollAreaRoot,
      propSequence: [{}],
    },
    {
      id: 'shadcn/scroll-area/thumb.proto.ts',
      publicName: 'ShadcnScrollAreaThumb',
      proto: loaded.shadcnScrollAreaThumb,
      propSequence: [{}, { styleProfile: 'lyra' }, { styleProfile: 'vega' }],
    },
    {
      id: 'brutalist/scroll-area/root.proto.ts',
      publicName: 'BrutalistScrollAreaRoot',
      proto: loaded.brutalistScrollAreaRoot,
      propSequence: [{}],
    },
    {
      id: 'brutalist/scroll-area/scrollbar.proto.ts',
      publicName: 'BrutalistScrollAreaScrollbar',
      proto: loaded.brutalistScrollAreaScrollbar,
      propSequence: [{ orientation: 'vertical' }, { orientation: 'horizontal' }],
    },
    {
      id: 'brutalist/scroll-area/thumb.proto.ts',
      publicName: 'BrutalistScrollAreaThumb',
      proto: loaded.brutalistScrollAreaThumb,
      propSequence: [{}],
    },
    {
      id: 'duostrap/scroll-area/root.proto.ts',
      publicName: 'DuostrapScrollAreaRoot',
      proto: loaded.duostrapScrollAreaRoot,
      propSequence: [{}],
    },
    {
      id: 'duostrap/scroll-area/scrollbar.proto.ts',
      publicName: 'DuostrapScrollAreaScrollbar',
      proto: loaded.duostrapScrollAreaScrollbar,
      propSequence: [{ orientation: 'vertical' }, { orientation: 'horizontal' }],
    },
    {
      id: 'duostrap/scroll-area/thumb.proto.ts',
      publicName: 'DuostrapScrollAreaThumb',
      proto: loaded.duostrapScrollAreaThumb,
      propSequence: [{}],
    },
    {
      id: 'liquid-glass/scroll-area/root.proto.ts',
      publicName: 'LiquidGlassScrollAreaRoot',
      proto: loaded.liquidGlassScrollAreaRoot,
      propSequence: [{}],
    },
    {
      id: 'liquid-glass/scroll-area/scrollbar.proto.ts',
      publicName: 'LiquidGlassScrollAreaScrollbar',
      proto: loaded.liquidGlassScrollAreaScrollbar,
      propSequence: [{ orientation: 'vertical' }, { orientation: 'horizontal' }],
    },
    {
      id: 'liquid-glass/scroll-area/thumb.proto.ts',
      publicName: 'LiquidGlassScrollAreaThumb',
      proto: loaded.liquidGlassScrollAreaThumb,
      propSequence: [{ material: 'auto' }, { material: 'opaque' }],
    },
  ];

  for (const item of parityCases) {
    const AdapterComp = AdaptToReact(item.proto);
    const adapterHost = window.document.body.appendChild(window.document.createElement('section'));
    const adapterRoot = createRoot(adapterHost);
    const compiled = await mountCompiled(
      'react',
      emittedByEntry.get(item.id).react,
      item.publicName,
      item.propSequence[0],
      'Content'
    );

    try {
      for (const props of item.propSequence) {
        await React.act(async () => {
          adapterRoot.render(React.createElement(AdapterComp, props, 'Content'));
          await flush();
        });
        await compiled.setProps(props);

        const aTokens = adapterStyleTokens(adapterHost.firstElementChild);
        const cTokens = classTokens(compiled.rootEl());
        assert.deepEqual(
          cTokens,
          aTokens,
          `${item.publicName} (${JSON.stringify(props)}): compiled tokens must match React Adapter`
        );
      }
    } finally {
      await React.act(async () => adapterRoot.unmount());
      adapterHost.remove();
      await compiled.dispose();
    }
  }

  // Interactive React Adapter vs Compiled React parity for DuostrapSwitchRoot & LiquidGlassSwitchRoot
  for (const [id, publicName, proto] of [
    ['duostrap/switch/root.proto.ts', 'DuostrapSwitchRoot', loaded.duostrapSwitchRoot],
    ['liquid-glass/switch/root.proto.ts', 'LiquidGlassSwitchRoot', loaded.liquidGlassSwitchRoot],
  ]) {
    const AdapterSwitch = AdaptToReact(proto);
    const adapterHost = window.document.body.appendChild(window.document.createElement('section'));
    const adapterRoot = createRoot(adapterHost);
    const compiled = await mountCompiled(
      'react',
      emittedByEntry.get(id).react,
      publicName,
      {},
      'Thumb'
    );
    try {
      await React.act(async () => {
        adapterRoot.render(React.createElement(AdapterSwitch, {}, 'Thumb'));
        await flush();
      });
      const aEl = adapterHost.firstElementChild;
      const cEl = compiled.rootEl();
      assert.equal(cEl.getAttribute('role'), aEl.getAttribute('role'));
      assert.equal(cEl.getAttribute('aria-checked'), aEl.getAttribute('aria-checked'));
      assert.deepEqual(classTokens(cEl), adapterStyleTokens(aEl), `${publicName} rest parity`);

      await React.act(async () => {
        dispatchClickGesture(aEl);
        dispatchClickGesture(cEl);
        await flush();
      });
      assert.equal(cEl.getAttribute('aria-checked'), 'true');
      assert.equal(aEl.getAttribute('aria-checked'), 'true');
      assert.deepEqual(classTokens(cEl), adapterStyleTokens(aEl), `${publicName} checked parity`);

      await React.act(async () => {
        adapterRoot.render(React.createElement(AdapterSwitch, { disabled: true }, 'Thumb'));
        await flush();
      });
      await compiled.setProps({ disabled: true });
      assert.equal(cEl.getAttribute('aria-disabled'), aEl.getAttribute('aria-disabled'));
      assert.deepEqual(classTokens(cEl), adapterStyleTokens(aEl), `${publicName} disabled parity`);
    } finally {
      await React.act(async () => adapterRoot.unmount());
      adapterHost.remove();
      await compiled.dispose();
    }
  }
});
