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

const liquidGlassToggleEntry = path.resolve(
  repoRoot,
  'packages/prototypes/liquid-glass/src/toggle/toggle.proto.ts'
);
const scrollAreaRootEntry = path.resolve(
  repoRoot,
  'packages/prototypes/base/src/scroll-area/root.proto.ts'
);
const scrollAreaScrollbarEntry = path.resolve(
  repoRoot,
  'packages/prototypes/base/src/scroll-area/scrollbar.proto.ts'
);
const scrollAreaThumbEntry = path.resolve(
  repoRoot,
  'packages/prototypes/base/src/scroll-area/thumb.proto.ts'
);

const MIGRATED_ENTRIES = [
  {
    id: 'liquid-glass/toggle/toggle.proto.ts',
    fileName: liquidGlassToggleEntry,
    publicName: 'LiquidGlassToggle',
    exportName: 'default',
  },
  {
    id: 'base/scroll-area/root.proto.ts',
    fileName: scrollAreaRootEntry,
    publicName: 'BaseScrollAreaRoot',
    exportName: 'default',
  },
  {
    id: 'base/scroll-area/scrollbar.proto.ts',
    fileName: scrollAreaScrollbarEntry,
    publicName: 'BaseScrollAreaScrollbar',
    exportName: 'default',
  },
  {
    id: 'base/scroll-area/thumb.proto.ts',
    fileName: scrollAreaThumbEntry,
    publicName: 'BaseScrollAreaThumb',
    exportName: 'default',
  },
];

const WEB_EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

async function loadAdaptersAndPrototypes() {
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
        export { default as liquidGlassToggle } from './packages/prototypes/liquid-glass/src/toggle/index.ts';
        export {
          scrollAreaRoot,
          scrollAreaScrollbar,
          scrollAreaThumb,
          asScrollAreaRoot,
          asScrollAreaScrollbar,
          asScrollAreaThumb,
        } from './packages/prototypes/base/src/scroll-area/index.ts';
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
  'customElements',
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
  'ResizeObserver',
  'DOMRect',
  'getComputedStyle',
]) {
  if (name in window || name === 'window') {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const moduleCache = new Map();
const irCache = new Map();

function inspectSingleFile(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
  });
  const analysis = analyzeProtoProgram(program);
  const produced = produceComponentIR(program, { fileName, publicName, exportName });
  return { analysis, produced };
}

function produceSingleFile(fileName, publicName, exportName = 'default') {
  const key = `${fileName}:${exportName}:${publicName}`;
  if (irCache.has(key)) return irCache.get(key);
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
  irCache.set(key, produced.component);
  return produced.component;
}

function loadGenerated(code, dependencies = {}) {
  const key = `${Object.keys(dependencies).sort().join(',')}:${code.slice(0, 80)}:${code.length}`;
  if (moduleCache.has(key)) return moduleCache.get(key);
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    mod,
    mod.exports
  );
  moduleCache.set(key, mod.exports);
  return mod.exports;
}

const flush = () =>
  new Promise((resolve) => setTimeout(resolve, 0)).then(
    () => new Promise((resolve) => setImmediate(resolve))
  );

function classTokens(el) {
  return new Set(
    String(el.getAttribute('class') ?? '')
      .split(/\s+/)
      .filter(Boolean)
  );
}

function adapterTokens(el) {
  return new Set(
    String(el.getAttribute('data-pui-style') ?? '')
      .split(/\s+/)
      .filter(Boolean)
  );
}

function dispatchPointer(el, type, init = {}) {
  const Ctor = window.PointerEvent ?? window.MouseEvent;
  el.dispatchEvent(
    new Ctor(type, {
      bubbles: type !== 'pointerenter' && type !== 'pointerleave',
      cancelable: true,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: 1,
      clientY: 1,
      ...init,
    })
  );
}

function dispatchPressCommit(el) {
  dispatchPointer(el, 'pointerdown');
  dispatchPointer(el, 'pointerup');
  el.dispatchEvent(
    new window.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail: 1,
      clientX: 1,
      clientY: 1,
      button: 0,
    })
  );
}

function kebab(name) {
  return name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

let wcSeq = 0;

async function mountTarget(
  target,
  ir,
  publicName,
  { props = {}, listeners = {}, slotText = 'Pin' } = {}
) {
  const host = window.document.body.appendChild(window.document.createElement('section'));
  const code = WEB_EMITTERS[target](ir);
  const deps = target === 'vue2' ? { vue: require('vue2') } : {};
  const Component = loadGenerated(code, deps)[publicName];

  if (target === 'react') {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const root = createRoot(host);
    const ref = React.createRef();
    let currentProps = { ...props };
    const reactListeners = Object.fromEntries(
      Object.entries(listeners).map(([k, fn]) => [`on${k[0].toUpperCase()}${k.slice(1)}`, fn])
    );
    const render = async () => {
      await React.act(async () => {
        root.render(
          React.createElement(Component, { ref, ...currentProps, ...reactListeners }, slotText)
        );
        await flush();
      });
    };
    await render();
    return {
      rootEl: () => host.firstElementChild,
      readExpose: (name) => ref.current?.[name],
      async setProps(next) {
        currentProps = { ...currentProps, ...next };
        await render();
      },
      async run(fn) {
        await React.act(async () => {
          await fn();
          await flush();
        });
      },
      async dispose() {
        await React.act(async () => root.unmount());
        host.remove();
      },
    };
  }

  if (target === 'vue3') {
    const vue = require('vue');
    const state = vue.reactive({ ...props });
    const ref = vue.ref(null);
    const vueListeners = Object.fromEntries(
      Object.entries(listeners).map(([k, fn]) => [`on${k[0].toUpperCase()}${k.slice(1)}`, fn])
    );
    const app = vue.createApp({
      render() {
        return vue.h(Component, { ref, ...state, ...vueListeners }, { default: () => slotText });
      },
    });
    app.mount(host);
    await vue.nextTick();
    await flush();
    return {
      rootEl: () => host.firstElementChild,
      readExpose: (name) => ref.value?.[name],
      async setProps(next) {
        Object.assign(state, next);
        await vue.nextTick();
        await flush();
      },
      async run(fn) {
        await fn();
        await vue.nextTick();
        await flush();
      },
      async dispose() {
        app.unmount();
        host.remove();
      },
    };
  }

  if (target === 'vue2') {
    const Vue2 = require('vue2');
    const vue2Listeners = Object.fromEntries(
      Object.entries(listeners).map(([k, fn]) => [kebab(k), fn])
    );
    const mountPoint = host.appendChild(window.document.createElement('div'));
    const vm = new Vue2({
      data: () => ({ propsData: { ...props } }),
      render(h) {
        return h(Component, { ref: 'cmp', props: { ...this.propsData }, on: vue2Listeners }, [
          slotText,
        ]);
      },
    }).$mount(mountPoint);
    await Vue2.nextTick();
    await flush();
    return {
      rootEl: () => vm.$el,
      readExpose: (name) => vm.$refs.cmp?.handle?.[name] ?? vm.$refs.cmp?.[name],
      async setProps(next) {
        vm.propsData = { ...vm.propsData, ...next };
        await Vue2.nextTick();
        await flush();
      },
      async run(fn) {
        await fn();
        await Vue2.nextTick();
        await flush();
      },
      async dispose() {
        vm.$destroy();
        host.remove();
      },
    };
  }

  // Web Components
  const tagName = `x-w0a-${kebab(publicName)}-${++wcSeq}`;
  window.customElements.define(tagName, Component);
  const el = window.document.createElement(tagName);
  el.textContent = slotText;
  Object.assign(el, props);
  const offs = Object.entries(listeners).map(([eventName, fn]) => {
    const handler = (ev) => {
      if (ev instanceof window.CustomEvent) fn(ev.detail);
    };
    el.addEventListener(eventName, handler);
    return () => el.removeEventListener(eventName, handler);
  });
  host.appendChild(el);
  await flush();
  return {
    rootEl: () => (el.shadowRoot ?? el).firstElementChild,
    readExpose: (name) => el[name],
    async setProps(next) {
      Object.assign(el, next);
      await flush();
    },
    async run(fn) {
      await fn();
      await flush();
    },
    async dispose() {
      for (const off of offs) off();
      el.remove();
      host.remove();
      await flush();
    },
  };
}

function assertHonestNativeTarget(emit, targetName, component) {
  let code = null;
  let diag = null;
  try {
    code = emit(component);
  } catch (err) {
    assert.ok(
      err instanceof ComponentIRDiagnostic,
      `${component.publicName} ${targetName} expected ComponentIRDiagnostic, got ${err}`
    );
    assert.equal(err.category, 'backend-missing', `${component.publicName} ${targetName} category`);
    diag = err;
  }
  assert.ok(
    diag !== null || (typeof code === 'string' && code.length > 0),
    `${component.publicName} ${targetName} must either emit code honestly or fail closed`
  );
  return { lowered: diag === null, diagnostic: diag?.message ?? null };
}

test('Wave 0A + 6B-Core: single-file IR production, strict 4-Web typecheck, and honest GPUI/Flutter status', () => {
  const modulesByTarget = {
    react: [],
    vue3: [],
    vue2: [],
    'web-components': [],
  };

  for (const entry of MIGRATED_ENTRIES) {
    const { analysis, produced } = inspectSingleFile(
      entry.fileName,
      entry.publicName,
      entry.exportName
    );
    assert.equal(analysis.sourceValid, true, `${entry.id}: sourceValid`);
    assert.equal(analysis.analysisComplete, true, `${entry.id}: analysisComplete`);
    assert.equal(
      analysis.diagnostics.length,
      0,
      `${entry.id}: ${JSON.stringify(analysis.diagnostics)}`
    );
    assert.equal(
      produced.status,
      'produced',
      `${entry.id}: ${JSON.stringify(produced.diagnostics)}`
    );
    assert.equal(produced.diagnostics.length, 0, `${entry.id}: producer diagnostics`);

    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(produced.component);
      assert.ok(code.length > 0, `${entry.id}: ${target} emitted code`);
      modulesByTarget[target].push(code);
    }

    const gpui = assertHonestNativeTarget(emitGpui, 'gpui', produced.component);
    const flutter = assertHonestNativeTarget(emitFlutter, 'flutter', produced.component);
    if (entry.publicName === 'LiquidGlassToggle') {
      assert.equal(gpui.lowered, false, 'LiquidGlassToggle must fail closed on GPUI');
      assert.equal(flutter.lowered, false, 'LiquidGlassToggle must fail closed on Flutter');
    }
  }

  for (const [target, modules] of Object.entries(modulesByTarget)) {
    assert.equal(modules.length, MIGRATED_ENTRIES.length);
    typecheckNativeModule(modules, target);
  }

  // Verify LiquidGlassToggle preserves V2 material declaration & 4 tint/press rules in IR.
  const toggleIr = produceSingleFile(liquidGlassToggleEntry, 'LiquidGlassToggle');
  const materialCap = toggleIr.capabilities.find((cap) => cap.kind === 'material');
  const materialRules = toggleIr.capabilities.filter((cap) => cap.kind === 'material-rule');
  assert.ok(materialCap, 'LiquidGlassToggle IR must declare V2 material');
  assert.equal(materialCap.meta?.material?.source?.kind, 'in-app-backdrop');
  assert.equal(
    materialRules.length,
    4,
    'LiquidGlassToggle must preserve 4 active x press material rules'
  );
  assert.equal(
    materialRules.filter((cap) => cap.meta?.candidate?.tint === 'style-fill').length,
    2,
    'Active material rules must request tint: style-fill'
  );
});

test('LiquidGlassToggle: live 4-Web-target execution preserves inline SVG check, flex reserves, tokens, and fallback', async () => {
  const ir = produceSingleFile(liquidGlassToggleEntry, 'LiquidGlassToggle');
  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    const emittedEvents = [];
    const mounted = await mountTarget(target, ir, 'LiquidGlassToggle', {
      props: { defaultActive: false, size: 'default', material: 'auto', disabled: false },
      listeners: { activeChange: (payload) => emittedEvents.push(payload) },
      slotText: 'Pin',
    });
    try {
      const rootEl = mounted.rootEl();
      const svg = () => rootEl.querySelector('svg');

      // Direct children: leading reserve span, slot content, trailing check span with SVG
      assert.equal(rootEl.firstElementChild?.tagName, 'SPAN', `${target} leading reserve is SPAN`);
      assert.equal(rootEl.lastElementChild?.tagName, 'SPAN', `${target} trailing reserve is SPAN`);
      assert.ok(svg(), `${target} renders inline SVG check`);
      assert.equal(svg().getAttribute('aria-hidden'), 'true', `${target} svg aria-hidden`);
      assert.equal(svg().getAttribute('opacity'), '0', `${target} initial svg opacity=0`);
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role=button`);
      assert.equal(
        rootEl.getAttribute('aria-pressed'),
        'false',
        `${target} initial aria-pressed=false`
      );

      let tokens = classTokens(rootEl);
      assert.ok(tokens.has('rounded-full'), `${target} rounded-full`);
      assert.ok(tokens.has('bg-secondary'), `${target} bg-secondary`);
      assert.ok(tokens.has('border-border'), `${target} inactive border-border`);
      assert.ok(
        tokens.has('px-2') && tokens.has('py-2') && tokens.has('text-sm'),
        `${target} default size`
      );

      // Activation flips active, svg opacity, tokens, and emits activeChange
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(mounted.readExpose('active'), true, `${target} active=true after commit`);
      assert.equal(rootEl.getAttribute('aria-pressed'), 'true', `${target} aria-pressed=true`);
      assert.equal(svg().getAttribute('opacity'), '1', `${target} active svg opacity=1`);
      assert.deepEqual(emittedEvents, [{ active: true }], `${target} activeChange emitted`);
      tokens = classTokens(rootEl);
      assert.ok(
        tokens.has('bg-primary') &&
          tokens.has('text-primary-foreground') &&
          tokens.has('border-ring'),
        `${target} active tokens`
      );
      assert.ok(!tokens.has('border-border'), `${target} active removes border-border`);

      // Size switching + C-PROPS-0009 invalid retention & empty:fallback recovery
      await mounted.setProps({ size: 'lg' });
      tokens = classTokens(rootEl);
      assert.ok(
        tokens.has('px-3') && tokens.has('py-2.5') && tokens.has('text-base'),
        `${target} lg size`
      );

      await mounted.setProps({ size: 'invalid-size' });
      tokens = classTokens(rootEl);
      assert.ok(
        tokens.has('px-3') && tokens.has('py-2.5') && tokens.has('text-base'),
        `${target} invalid size retains previous valid (lg)`
      );

      await mounted.setProps({ size: undefined });
      tokens = classTokens(rootEl);
      assert.ok(
        tokens.has('px-3') && tokens.has('py-2.5') && tokens.has('text-base'),
        `${target} empty size after lg retains previous valid (lg) per C-PROPS-0009 fallback`
      );

      await mounted.setProps({ size: 'sm' });
      tokens = classTokens(rootEl);
      assert.ok(
        tokens.has('px-2') && tokens.has('py-1.5') && tokens.has('text-xs'),
        `${target} sm size`
      );

      // Disabled withdraws interactivity without whole-host opacity-50
      await mounted.setProps({ disabled: true });
      assert.equal(rootEl.getAttribute('aria-disabled'), 'true', `${target} aria-disabled=true`);
      tokens = classTokens(rootEl);
      assert.ok(
        tokens.has('shadow-none') && tokens.has('pointer-events-none'),
        `${target} disabled tokens`
      );
      assert.ok(!tokens.has('opacity-50'), `${target} disabled never sets opacity-50`);
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(emittedEvents.length, 1, `${target} disabled suppresses activation`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('Base ScrollArea {Root, Scrollbar, Thumb}: live 4-Web-target execution', async () => {
  const rootIr = produceSingleFile(scrollAreaRootEntry, 'BaseScrollAreaRoot');
  const scrollbarIr = produceSingleFile(scrollAreaScrollbarEntry, 'BaseScrollAreaScrollbar');
  const thumbIr = produceSingleFile(scrollAreaThumbEntry, 'BaseScrollAreaThumb');

  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    const mRoot = await mountTarget(target, rootIr, 'BaseScrollAreaRoot', {
      slotText: 'Scroll content',
    });
    try {
      const el = mRoot.rootEl();
      assert.equal(el.textContent, 'Scroll content', `${target} root slot text`);
      assert.equal(el.getAttribute('role'), null, `${target} root has no role`);
      assert.equal(el.getAttribute('tabindex'), null, `${target} root has no tabindex`);
    } finally {
      await mRoot.dispose();
    }

    const mThumb = await mountTarget(target, thumbIr, 'BaseScrollAreaThumb', { slotText: '' });
    try {
      const el = mThumb.rootEl();
      assert.equal(el.getAttribute('role'), null, `${target} thumb has no role`);
      assert.equal(el.getAttribute('tabindex'), null, `${target} thumb has no tabindex`);
    } finally {
      await mThumb.dispose();
    }

    const mBar = await mountTarget(target, scrollbarIr, 'BaseScrollAreaScrollbar', {
      slotText: '',
    });
    try {
      assert.equal(
        mBar.readExpose('orientation'),
        'vertical',
        `${target} default orientation=vertical`
      );
      await mBar.setProps({ orientation: 'horizontal' });
      assert.equal(
        mBar.readExpose('orientation'),
        'horizontal',
        `${target} updated orientation=horizontal`
      );
      await mBar.setProps({ orientation: 'diagonal' });
      assert.equal(
        mBar.readExpose('orientation'),
        'horizontal',
        `${target} invalid orientation retains previous valid (horizontal)`
      );
      await mBar.setProps({ orientation: undefined });
      assert.equal(
        mBar.readExpose('orientation'),
        'horizontal',
        `${target} empty orientation after horizontal retains previous valid per C-PROPS-0009 fallback`
      );
      await mBar.setProps({ orientation: 'vertical' });
      assert.equal(
        mBar.readExpose('orientation'),
        'vertical',
        `${target} explicit reset to vertical`
      );
    } finally {
      await mBar.dispose();
    }
  }
});

test('Adapter React vs Compiled React parity for LiquidGlassToggle and BaseScrollAreaScrollbar', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { createReactAdapter, liquidGlassToggle, scrollAreaScrollbar } =
    await loadAdaptersAndPrototypes();
  const adapt = createReactAdapter(React);

  const CompiledToggle = loadGenerated(
    emitReact(produceSingleFile(liquidGlassToggleEntry, 'LiquidGlassToggle'))
  ).LiquidGlassToggle;
  const AdaptedToggle = adapt(liquidGlassToggle, { rootTag: 'div', schedule: (t) => t() });

  const trackedTokens = [
    'rounded-full',
    'bg-secondary',
    'bg-primary',
    'text-primary-foreground',
    'border-border',
    'border-ring',
    'px-2',
    'py-1.5',
    'py-2',
    'shadow-none',
    'pointer-events-none',
    'opacity-50',
  ];

  async function runToggleTrace(Component, isAdapter) {
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const emitted = [];
    const read = (el) => {
      const set = isAdapter ? adapterTokens(el) : classTokens(el);
      return {
        active: isAdapter ? ref.current.getExposes().active.get() : ref.current.active,
        disabled: isAdapter ? ref.current.getExposes().disabled.get() : ref.current.disabled,
        emitted: [...emitted],
        ariaPressed: el.getAttribute('aria-pressed'),
        ariaDisabled: el.getAttribute('aria-disabled'),
        firstChildTag: el.firstElementChild?.tagName ?? null,
        lastChildTag: el.lastElementChild?.tagName ?? null,
        svgOpacity: el.lastElementChild?.querySelector('svg')?.getAttribute('opacity') ?? null,
        tokens: Object.fromEntries(trackedTokens.map((k) => [k, set.has(k)])),
      };
    };
    const render = async (props) => {
      await React.act(async () => {
        root.render(
          React.createElement(
            Component,
            { ref, ...props, onActiveChange: (p) => emitted.push(p) },
            'Pin'
          )
        );
        await flush();
      });
    };
    const trace = [];
    try {
      await render({ defaultActive: false, size: 'default', material: 'auto', disabled: false });
      trace.push(['init', read(host.firstElementChild)]);
      await React.act(async () => {
        dispatchPressCommit(host.firstElementChild);
        await flush();
      });
      trace.push(['activate', read(host.firstElementChild)]);
      await render({ defaultActive: false, size: 'sm', material: 'opaque', disabled: false });
      trace.push(['sm-opaque', read(host.firstElementChild)]);
      await render({ defaultActive: false, size: 'sm', material: 'auto', disabled: true });
      trace.push(['disabled', read(host.firstElementChild)]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  assert.deepEqual(
    await runToggleTrace(CompiledToggle, false),
    await runToggleTrace(AdaptedToggle, true)
  );

  const CompiledScrollbar = loadGenerated(
    emitReact(produceSingleFile(scrollAreaScrollbarEntry, 'BaseScrollAreaScrollbar'))
  ).BaseScrollAreaScrollbar;
  const AdaptedScrollbar = adapt(scrollAreaScrollbar, { rootTag: 'div', schedule: (t) => t() });

  async function runScrollbarTrace(Component, isAdapter) {
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const read = () => ({
      orientation: isAdapter ? ref.current.getExposes().orientation.get() : ref.current.orientation,
    });
    const render = async (props) => {
      await React.act(async () => {
        root.render(React.createElement(Component, { ref, ...props }));
        await flush();
      });
    };
    const trace = [];
    try {
      await render({});
      trace.push(['default', read()]);
      await render({ orientation: 'horizontal' });
      trace.push(['horizontal', read()]);
      await render({ orientation: 'diagonal' });
      trace.push(['invalid-fallback', read()]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  assert.deepEqual(
    await runScrollbarTrace(CompiledScrollbar, false),
    await runScrollbarTrace(AdaptedScrollbar, true)
  );
});

test('Wave 0A & non-boolean expose.state regressions: Adapter root unwrapping, Web data-* projection, and 0.3 bridged asHook', async () => {
  const { AdaptToWebComponent, setElementProps, scrollAreaScrollbar, asScrollAreaScrollbar } =
    await loadAdaptersAndPrototypes();

  const plainMulti = coreAuthoring.definePrototype({
    name: 'x-w0a-plain-multi',
    setup() {
      return (r) =>
        r.el('div', {}, [r.el('span', {}, ['Lead']), r.slot(), r.el('span', {}, ['Trail'])]);
    },
  });
  const styledMulti = coreAuthoring.definePrototype({
    name: 'x-w0a-styled-multi',
    setup() {
      return (r) =>
        r.el('div', { style: coreAuthoring.tw('flex') }, [
          r.el('span', {}, ['A']),
          r.el('span', {}, ['B']),
        ]);
    },
  });
  const tabIndexMulti = coreAuthoring.definePrototype({
    name: 'x-w0a-tabindex-multi',
    setup() {
      return (r) =>
        r.el('div', { tabIndex: 0 }, [r.el('span', {}, ['A']), r.el('span', {}, ['B'])]);
    },
  });
  const sectionMulti = coreAuthoring.definePrototype({
    name: 'x-w0a-section-multi',
    setup() {
      return (r) => r.el('section', {}, [r.el('span', {}, ['A']), r.el('span', {}, ['B'])]);
    },
  });
  const singleSlot = coreAuthoring.definePrototype({
    name: 'x-w0a-single-slot',
    setup() {
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });

  for (const proto of [plainMulti, styledMulti, tabIndexMulti, sectionMulti, singleSlot]) {
    AdaptToWebComponent(proto);
  }

  const mountWc = async (tag, childText) => {
    const el = window.document.createElement(tag);
    if (childText) el.textContent = childText;
    window.document.body.appendChild(el);
    await flush();
    return el;
  };

  const elPlain = await mountWc('x-w0a-plain-multi', 'Mid');
  const elStyled = await mountWc('x-w0a-styled-multi');
  const elTab = await mountWc('x-w0a-tabindex-multi');
  const elSection = await mountWc('x-w0a-section-multi');
  const elSingle = await mountWc('x-w0a-single-slot', 'Solo');
  try {
    assert.equal(elPlain.firstElementChild?.tagName, 'SPAN');
    assert.equal(elPlain.lastElementChild?.tagName, 'SPAN');
    assert.equal(elPlain.textContent, 'LeadMidTrail');

    assert.equal(elStyled.firstElementChild?.tagName, 'DIV');
    assert.equal(elStyled.firstElementChild?.getAttribute('data-pui-style'), 'flex');
    assert.equal(elTab.firstElementChild?.tagName, 'DIV');
    assert.equal(elTab.firstElementChild?.getAttribute('tabindex'), '0');
    assert.equal(elSection.firstElementChild?.tagName, 'SECTION');
    assert.equal(elSingle.firstElementChild?.tagName, 'DIV');
    assert.equal(elSingle.textContent, 'Solo');
  } finally {
    for (const el of [elPlain, elStyled, elTab, elSection, elSingle]) el.remove();
  }

  const multiTypeExpose = coreAuthoring.definePrototype({
    name: 'x-w0a-nonbool-expose',
    setup(def) {
      const props = def.props.define({
        orientation: {
          type: 'enum',
          empty: 'fallback',
          options: ['horizontal', 'vertical'],
          default: 'vertical',
        },
        count: { type: 'number', default: 3 },
        active: { type: 'boolean', default: false },
      });
      const orientation = def.state.define('orientation', {
        initialize: (read) => read.get(props.orientation),
      });
      const count = def.state.define('count', {
        initialize: (read) => read.get(props.count),
      });
      const active = def.state.define('active', {
        initialize: (read) => read.get(props.active),
      });
      const sync = def.action('sync', (run) => {
        run.set(orientation, run.get(props.orientation));
        run.set(count, run.get(props.count));
        run.set(active, run.get(props.active));
      });
      def.observe([props.orientation, props.count, props.active], sync);
      def.expose.state('orientation', orientation);
      def.expose.state('count', count);
      def.expose.state('active', active);
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });
  AdaptToWebComponent(multiTypeExpose);

  const elExpose = await mountWc('x-w0a-nonbool-expose');
  try {
    assert.equal(elExpose.getAttribute('data-orientation'), 'vertical');
    assert.equal(elExpose.getAttribute('data-count'), '3');
    assert.equal(elExpose.getAttribute('data-active'), null);

    setElementProps(elExpose, { orientation: 'horizontal', count: 7, active: true });
    await flush();
    assert.equal(elExpose.getAttribute('data-orientation'), 'horizontal');
    assert.equal(elExpose.getAttribute('data-count'), '7');
    assert.equal(elExpose.getAttribute('data-active'), '');
  } finally {
    elExpose.remove();
  }

  AdaptToWebComponent(scrollAreaScrollbar);
  const elBar = await mountWc('base-scroll-area-scrollbar');
  try {
    assert.equal(elBar.getAttribute('data-orientation'), 'vertical');
    setElementProps(elBar, { orientation: 'horizontal' });
    await flush();
    assert.equal(elBar.getAttribute('data-orientation'), 'horizontal');
  } finally {
    elBar.remove();
  }

  let capturedHandle = null;
  const bridgedScrollbar = core.definePrototype({
    name: 'x-w0a-bridged-scrollbar',
    modules: asScrollAreaScrollbar.modules,
    setup(def) {
      const inherited = asScrollAreaScrollbar();
      capturedHandle = inherited.stateHandles?.orientation ?? null;
      def.rule({
        when: (w) => w.state(inherited.stateHandles.orientation).eq('horizontal'),
        intent: (i) => i.feedback.style.use(core.tw('flex-col')),
      });
      return inherited.render;
    },
  });
  AdaptToWebComponent(bridgedScrollbar);
  const elBridged = await mountWc('x-w0a-bridged-scrollbar');
  try {
    assert.ok(capturedHandle, 'bridged asScrollAreaScrollbar must expose stateHandles.orientation');
    assert.equal(capturedHandle.get(), 'vertical');
    assert.equal(elBridged.getAttribute('data-orientation'), 'vertical');
    assert.equal(
      adapterTokens(elBridged).has('data-[orientation=horizontal]:flex-col'),
      true,
      'rule-expose-state-web compiles string orientation rule to data-[orientation=horizontal]:flex-col'
    );

    setElementProps(elBridged, { orientation: 'horizontal' });
    await flush();
    assert.equal(capturedHandle.get(), 'horizontal');
    assert.equal(elBridged.getAttribute('data-orientation'), 'horizontal');
  } finally {
    elBridged.remove();
  }
});
