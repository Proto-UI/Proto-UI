import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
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

const brutalistButtonEntry = path.resolve(
  repoRoot,
  'packages/prototypes/brutalist/src/button/button.proto.ts'
);
const brutalistToggleEntry = path.resolve(
  repoRoot,
  'packages/prototypes/brutalist/src/toggle/toggle.proto.ts'
);
const duostrapButtonEntry = path.resolve(
  repoRoot,
  'packages/prototypes/duostrap/src/button/button.proto.ts'
);
const duostrapToggleEntry = path.resolve(
  repoRoot,
  'packages/prototypes/duostrap/src/toggle/toggle.proto.ts'
);
const liquidGlassButtonEntry = path.resolve(
  repoRoot,
  'packages/prototypes/liquid-glass/src/button/button.proto.ts'
);

const MIGRATED_ENTRIES = [
  { fileName: brutalistButtonEntry, publicName: 'BrutalistButton', exportName: 'default' },
  { fileName: brutalistToggleEntry, publicName: 'BrutalistToggle', exportName: 'default' },
  { fileName: duostrapButtonEntry, publicName: 'DuostrapButton', exportName: 'default' },
  { fileName: duostrapToggleEntry, publicName: 'DuostrapToggle', exportName: 'default' },
  { fileName: liquidGlassButtonEntry, publicName: 'LiquidGlassButton', exportName: 'default' },
];

async function loadAdapterAndStyledPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { default as brutalistButton } from './packages/prototypes/brutalist/src/button/index.ts';
        export { default as brutalistToggle } from './packages/prototypes/brutalist/src/toggle/index.ts';
        export { default as duostrapButton } from './packages/prototypes/duostrap/src/button/index.ts';
        export { default as duostrapToggle } from './packages/prototypes/duostrap/src/toggle/index.ts';
        export { default as liquidGlassButton } from './packages/prototypes/liquid-glass/src/button/index.ts';
      `,
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', '@proto.ui/core/authoring', '@proto.ui/core/internal'],
  });
  const mod = { exports: {} };
  const deps = {
    react: React,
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
  assert.equal(analysis.sourceValid, true, JSON.stringify(analysis.diagnostics));
  assert.equal(analysis.analysisComplete, true, JSON.stringify(analysis.diagnostics));
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

function assertNativeTargetFailsClosed(emit, targetName, component) {
  assert.throws(
    () => emit(component),
    (err) => {
      assert.ok(err instanceof ComponentIRDiagnostic, `Expected ComponentIRDiagnostic, got ${err}`);
      assert.equal(err.category, 'backend-missing', `${targetName} category`);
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

function createManualPreferenceSource(initial = {}) {
  const values = { ...initial };
  const listeners = new Set();
  return {
    get(key) {
      return Object.hasOwn(values, key) ? values[key] : 'unknown';
    },
    subscribe(_keys, invalidate, signal) {
      if (signal?.aborted) return () => {};
      listeners.add(invalidate);
      const off = () => {
        listeners.delete(invalidate);
        signal?.removeEventListener('abort', off);
      };
      signal?.addEventListener('abort', off, { once: true });
      return off;
    },
    set(key, value) {
      values[key] = value;
      for (const listener of [...listeners]) listener();
    },
  };
}

function createMockMaterialProvider() {
  const committed = [];
  let released = 0;
  return {
    committed,
    get released() {
      return released;
    },
    facts: {
      supportedBackends: ['web-gpu'],
      capabilities: {
        'liquid-glass': {
          variants: ['regular'],
          tints: ['style-fill'],
          deformations: ['press'],
        },
      },
      profiles: { 'liquid-glass': ['default'] },
    },
    sourceFacts() {
      return {
        available: true,
        kind: 'in-app-backdrop',
        quality: 'live',
      };
    },
    commit(frame) {
      committed.push(frame);
    },
    release() {
      released += 1;
    },
  };
}

let wcSeed = 0;

async function mountCompiled(target, code, exportName, initialProps = {}, children = 'Action') {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const exportsObj = loadGenerated(code, Vue ? { vue: Vue } : {});
  const Component = exportsObj[exportName];
  const host = window.document.body.appendChild(window.document.createElement('main'));

  if (target === 'react') {
    const React = require('react');
    const root = require('react-dom/client').createRoot(host);
    const ref = React.createRef();
    let currentProps = { ...initialProps };
    const render = async () => {
      await React.act(async () => {
        root.render(React.createElement(Component, { ref, ...currentProps }, children));
        await flush();
      });
    };
    await render();
    return {
      handle: () => ref.current,
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        currentProps = { ...currentProps, ...next };
        await render();
      },
      run: async (fn) => {
        await React.act(async () => {
          await fn();
          await flush();
        });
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
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        Object.assign(state, next);
        await Vue.nextTick();
        await flush();
      },
      run: async (fn) => {
        await fn();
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
    const { onClick, onActiveChange, ...rest } = initialProps;
    const listeners = {};
    if (onClick) listeners.click = onClick;
    if (onActiveChange) listeners['active-change'] = onActiveChange;
    const vm = new Vue({
      data() {
        return { p: { ...rest } };
      },
      render(h) {
        return h(Component, { ref: 'comp', props: this.p, on: listeners }, [children]);
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.comp.handle,
      rootEl: () => vm.$el,
      setProps: async (next) => {
        const { onClick: _c, onActiveChange: _a, ...nextProps } = next;
        vm.p = { ...vm.p, ...nextProps };
        await Vue.nextTick();
        await flush();
      },
      run: async (fn) => {
        await fn();
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
      },
    };
  }

  const tag = `pui-styled-slice1-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  el.textContent = children;
  const { onClick, onActiveChange, ...rest } = initialProps;
  Object.assign(el, rest);
  if (onClick) {
    el.addEventListener('click', (ev) => {
      if (ev instanceof window.CustomEvent) onClick(ev.detail);
    });
  }
  if (onActiveChange) {
    el.addEventListener('activeChange', (ev) => {
      if (ev instanceof window.CustomEvent) onActiveChange(ev.detail);
    });
  }
  host.append(el);
  await flush();
  return {
    handle: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild,
    setProps: async (next) => {
      const { onClick: _c, onActiveChange: _a, ...nextProps } = next;
      Object.assign(el, nextProps);
      await flush();
    },
    run: async (fn) => {
      await fn();
      await flush();
    },
    dispose: async () => {
      host.remove();
      await flush();
    },
  };
}

function dispatchPointer(el, type, extra = {}) {
  const Ctor = window.PointerEvent ?? window.MouseEvent;
  el.dispatchEvent(
    new Ctor(type, {
      bubbles: type !== 'pointerenter' && type !== 'pointerleave',
      cancelable: true,
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientX: 1,
      clientY: 1,
      ...extra,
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

const classTokens = (el) => new Set((el.className ?? '').split(/\s+/).filter(Boolean));
const adapterTokens = (el) =>
  new Set((el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean));

test('PU-4/5/6 Slice 1: per-file independent program verification separates source analysis, producer, and host lowering', () => {
  const modulesByTarget = {
    react: [],
    vue3: [],
    vue2: [],
    'web-components': [],
  };

  for (const { fileName, publicName, exportName } of MIGRATED_ENTRIES) {
    const { analysis, produced } = inspectSingleFile(fileName, publicName, exportName);

    assert.equal(analysis.sourceValid, true, `${publicName}: sourceValid`);
    assert.equal(analysis.analysisComplete, true, `${publicName}: analysisComplete`);
    assert.equal(
      analysis.diagnostics.length,
      0,
      `${publicName}: ${JSON.stringify(analysis.diagnostics)}`
    );

    assert.equal(
      produced.status,
      'produced',
      `${publicName}: ${JSON.stringify(produced.diagnostics)}`
    );
    assert.equal(produced.diagnostics.length, 0, `${publicName}: producer diagnostics`);

    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(produced.component);
      assert.ok(code.length > 0, `${publicName}: ${target} emitted code`);
      modulesByTarget[target].push(code);
    }
    assertNativeTargetFailsClosed(emitGpui, 'gpui', produced.component);
    assertNativeTargetFailsClosed(emitFlutter, 'flutter', produced.component);
  }

  for (const [target, modules] of Object.entries(modulesByTarget)) {
    assert.equal(modules.length, MIGRATED_ENTRIES.length);
    typecheckNativeModule(modules, target);
  }
});

test('PU-4 Slice 1: compiled BrutalistButton executes natively across all 4 Web targets', async () => {
  const ir = produceFile(brutalistButtonEntry, 'BrutalistButton');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const clicks = [];
    const prefSource = createManualPreferenceSource({
      'preference.reducedMotion': 'unknown',
    });
    const mounted = await mountCompiled(
      target,
      code,
      'BrutalistButton',
      {
        preferenceSource: prefSource,
        onClick: (payload) => clicks.push(payload),
      },
      'Go'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role`);
      assert.equal(rootEl.getAttribute('aria-disabled'), 'false', `${target} aria-disabled`);

      // Default solid/main/default + unknown reducedMotion => transition-none
      let tokens = classTokens(rootEl);
      assert.ok(tokens.has('group/brutalist-button'), `${target} group token`);
      assert.ok(tokens.has('bg-main'), `${target} bg-main`);
      assert.ok(tokens.has('text-main-foreground'), `${target} text-main-foreground`);
      assert.ok(tokens.has('h-10'), `${target} h-10`);
      assert.ok(tokens.has('shadow-[4px_4px_0_0_#000]'), `${target} hard shadow`);
      assert.ok(
        tokens.has('transition-none'),
        `${target} unknown reducedMotion -> transition-none`
      );

      // Live reducedMotion -> no-preference enables transition-all
      await mounted.run(() => prefSource.set('preference.reducedMotion', 'no-preference'));
      assert.ok(
        classTokens(rootEl).has('transition-all'),
        `${target} no-preference -> transition-all`
      );

      // Hover + press applies lift/snap and hit envelope
      await mounted.run(() => dispatchPointer(rootEl, 'pointerenter'));
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('translate-x-1'), `${target} hover translate-x-1`);
      assert.ok(tokens.has('shadow-none'), `${target} hover shadow-none`);
      assert.ok(tokens.has('hit-envelope-translate-1'), `${target} hit envelope`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerdown'));
      await mounted.run(() => dispatchPointer(rootEl, 'pointerup'));
      assert.equal(clicks.length, 1, `${target} emitted click`);

      // noShadow variant omits hover/press lift
      await mounted.setProps({ variant: 'noShadow', color: 'mint', size: 'lg', wrap: true });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-mint'), `${target} mint`);
      assert.ok(tokens.has('text-mint-foreground'), `${target} mint-fg`);
      assert.ok(tokens.has('min-h-11'), `${target} wrap min-h-11`);
      assert.ok(tokens.has('whitespace-normal'), `${target} wrap whitespace-normal`);
      assert.ok(!tokens.has('translate-x-1'), `${target} noShadow omits lift`);

      // Surface + disabled
      await mounted.setProps({ variant: 'surface', size: 'icon', disabled: true });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-secondary-background'), `${target} surface bg`);
      assert.ok(tokens.has('size-10'), `${target} icon size-10`);
      assert.ok(tokens.has('opacity-50'), `${target} disabled opacity-50`);
      assert.ok(tokens.has('pointer-events-none'), `${target} disabled pointer-events-none`);
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(clicks.length, 1, `${target} disabled suppresses click`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-4 Slice 1: compiled BrutalistToggle executes natively across all 4 Web targets', async () => {
  const ir = produceFile(brutalistToggleEntry, 'BrutalistToggle');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const changes = [];
    const mounted = await mountCompiled(
      target,
      code,
      'BrutalistToggle',
      {
        defaultActive: false,
        onActiveChange: (payload) => changes.push(payload),
      },
      'Bold'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role`);
      assert.equal(rootEl.getAttribute('aria-pressed'), 'false', `${target} initial aria-pressed`);
      assert.ok(classTokens(rootEl).has('bg-secondary-background'), `${target} resting bg`);
      assert.ok(classTokens(rootEl).has('h-10'), `${target} default h-10`);

      // Outline non-active resolves to bg-transparent
      await mounted.setProps({ variant: 'outline', size: 'sm' });
      assert.ok(classTokens(rootEl).has('bg-transparent'), `${target} outline bg-transparent`);
      assert.ok(classTokens(rootEl).has('h-9'), `${target} sm h-9`);

      // Activation flips active and applies paired fill + inset frame
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(mounted.handle().active, true, `${target} active=true`);
      assert.equal(rootEl.getAttribute('aria-pressed'), 'true', `${target} aria-pressed=true`);
      assert.deepEqual(changes, [{ active: true }], `${target} activeChange`);
      const tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-main'), `${target} active bg-main`);
      assert.ok(tokens.has('text-main-foreground'), `${target} active fg`);
      assert.ok(tokens.has('shadow-[inset_0_0_0_2px_#000]'), `${target} active inset frame`);

      // Disabled suppresses flip
      await mounted.setProps({ disabled: true });
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(mounted.handle().active, true, `${target} disabled retains active`);
      assert.equal(changes.length, 1, `${target} disabled suppresses activeChange`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-5 Slice 1: compiled DuostrapButton executes natively across all 4 Web targets', async () => {
  const ir = produceFile(duostrapButtonEntry, 'DuostrapButton');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const clicks = [];
    const mounted = await mountCompiled(
      target,
      code,
      'DuostrapButton',
      {
        variant: 'primary',
        onClick: (payload) => clicks.push(payload),
      },
      'Save'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role`);
      let tokens = classTokens(rootEl);
      assert.ok(
        tokens.has('bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]'),
        `${target} primary rest gradient`
      );
      assert.ok(tokens.has('px-[12px]'), `${target} default size`);
      assert.ok(!tokens.has('transition-[background-position]'), `${target} no rest motion`);

      // Hover enters interactive gradient + transition
      await mounted.run(() => dispatchPointer(rootEl, 'pointerenter'));
      tokens = classTokens(rootEl);
      assert.ok(
        tokens.has('bg-[#04c_linear-gradient(#08c,#04c)_0_-15px_repeat-x]'),
        `${target} primary interactive fill`
      );
      assert.ok(tokens.has('transition-[background-position]'), `${target} hover transition`);

      // Press flattens image and applies pressed inset shadow
      await mounted.run(() => dispatchPointer(rootEl, 'pointerdown'));
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-[#04c_none_0_-15px_repeat-x]'), `${target} pressed fill`);
      assert.ok(
        tokens.has('shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'),
        `${target} pressed shadow`
      );
      await mounted.run(() => dispatchPointer(rootEl, 'pointerup'));
      assert.equal(clicks.length, 1, `${target} click emitted`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerleave'));

      // Navbar context overrides palette and removes background-position motion
      await mounted.setProps({ colorContext: 'navbar', size: 'small' });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-transparent'), `${target} navbar rest bg-transparent`);
      assert.ok(tokens.has('border-transparent'), `${target} navbar border-transparent`);
      assert.ok(tokens.has('text-[11.9px]'), `${target} small font size`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerenter'));
      assert.ok(classTokens(rootEl).has('bg-black/10'), `${target} navbar hover bg-black/10`);
      assert.ok(
        !classTokens(rootEl).has('transition-[background-position]'),
        `${target} navbar has no gradient transition`
      );

      // Disabled flattens paint and suppresses clicks
      await mounted.setProps({ colorContext: 'default', variant: 'danger', disabled: true });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-[#bd362f_none_0_0_repeat-x]'), `${target} disabled flat fill`);
      assert.ok(tokens.has('opacity-65'), `${target} disabled opacity-65`);
      assert.ok(tokens.has('shadow-none'), `${target} disabled shadow-none`);
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(clicks.length, 1, `${target} disabled suppresses click`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-5 Slice 1: compiled DuostrapToggle executes natively across all 4 Web targets', async () => {
  const ir = produceFile(duostrapToggleEntry, 'DuostrapToggle');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const changes = [];
    const mounted = await mountCompiled(
      target,
      code,
      'DuostrapToggle',
      {
        variant: 'success',
        defaultActive: false,
        onActiveChange: (payload) => changes.push(payload),
      },
      'Pin'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('aria-pressed'), 'false', `${target} initial`);
      assert.ok(
        classTokens(rootEl).has('bg-[#5bb75b_linear-gradient(#62c462,#51a351)_0_0_repeat-x]'),
        `${target} success rest gradient`
      );

      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(mounted.handle().active, true, `${target} active=true`);
      assert.equal(rootEl.getAttribute('aria-pressed'), 'true', `${target} aria-pressed=true`);
      assert.deepEqual(changes, [{ active: true }], `${target} activeChange`);
      let tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-[#51a351_none_0_0_repeat-x]'), `${target} active flat fill`);
      assert.ok(
        tokens.has('shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'),
        `${target} active pressed shadow`
      );

      await mounted.setProps({ disabled: true });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('opacity-65'), `${target} disabled opacity-65`);
      assert.ok(tokens.has('shadow-none'), `${target} disabled shadow-none`);
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(changes.length, 1, `${target} disabled suppresses flip`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-6 Slice 1: compiled LiquidGlassButton preserves V2 material candidates, live preferences, and opaque fallback across all 4 Web targets', async () => {
  const ir = produceFile(liquidGlassButtonEntry, 'LiquidGlassButton');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    assert.match(
      code,
      /@proto\.ui\/compiler\/support\/material/,
      `${target} imports material support`
    );
    assert.match(code, /intent:\s*"liquid-glass"/, `${target} preserves liquid-glass intent`);
    assert.match(code, /tint:\s*"style-fill"/, `${target} preserves style-fill tint`);
    assert.match(code, /phase:\s*"pressed"/, `${target} preserves press deformation`);

    const clicks = [];
    const prefSource = createManualPreferenceSource({
      'preference.reducedMotion': 'no-preference',
      'preference.reducedTransparency': 'no-preference',
      'preference.contrast': 'no-preference',
      'preference.forcedColors': 'none',
    });
    const materialProvider = createMockMaterialProvider();
    const mounted = await mountCompiled(
      target,
      code,
      'LiquidGlassButton',
      {
        preferenceSource: prefSource,
        materialProvider,
        onClick: (payload) => clicks.push(payload),
      },
      'Glass'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role`);
      let tokens = classTokens(rootEl);
      assert.ok(tokens.has('rounded-full'), `${target} rounded-full`);
      assert.ok(tokens.has('bg-secondary'), `${target} regular opaque fallback bg`);
      assert.ok(tokens.has('text-secondary-foreground'), `${target} regular opaque fallback fg`);
      assert.ok(tokens.has('transition-shadow'), `${target} no-preference transition-shadow`);
      assert.ok(!tokens.has('backdrop-blur'), `${target} never degrades to CSS blur`);

      // Reduced motion cancels shadow transition without altering fallback fill
      await mounted.run(() => prefSource.set('preference.reducedMotion', 'reduce'));
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('transition-none'), `${target} reduce -> transition-none`);
      assert.ok(!tokens.has('transition-shadow'), `${target} reduce removes transition-shadow`);

      // Prominent variant updates fallback fill/fg
      await mounted.setProps({ variant: 'prominent', size: 'lg', wrap: true });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-primary'), `${target} prominent bg-primary`);
      assert.ok(tokens.has('text-primary-foreground'), `${target} prominent fg`);
      assert.ok(tokens.has('whitespace-normal'), `${target} wrap`);

      // Pointer hover/press + click activation
      await mounted.run(() => dispatchPointer(rootEl, 'pointerenter'));
      assert.ok(classTokens(rootEl).has('shadow-md'), `${target} hover shadow-md`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerdown'));
      assert.ok(classTokens(rootEl).has('shadow-xs'), `${target} press shadow-xs`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerup'));
      assert.equal(clicks.length, 1, `${target} emitted click`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerleave'));

      // Disabled withdraws elevation without whole-host opacity-50
      await mounted.setProps({ disabled: true });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('shadow-none'), `${target} disabled shadow-none`);
      assert.ok(tokens.has('pointer-events-none'), `${target} disabled pointer-events-none`);
      assert.ok(
        !tokens.has('opacity-50'),
        `${target} disabled never applies whole-host opacity-50`
      );
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(clicks.length, 1, `${target} disabled suppresses click`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-4/5/6 Slice 1: Adapter React and Compiled React share identical visual & state trajectories', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const {
    createReactAdapter,
    brutalistButton,
    brutalistToggle,
    duostrapButton,
    duostrapToggle,
    liquidGlassButton,
  } = await loadAdapterAndStyledPrototypes();
  const adapt = createReactAdapter(React);

  const pickTokens = (el, isAdapter, keys) => {
    const set = isAdapter ? adapterTokens(el) : classTokens(el);
    return Object.fromEntries(keys.map((k) => [k, set.has(k)]));
  };

  async function runButtonParity(Adapted, Compiled, tracked, steps) {
    async function runOne(Component, isAdapter) {
      const host = window.document.body.appendChild(window.document.createElement('section'));
      const root = createRoot(host);
      const ref = React.createRef();
      const clicks = [];
      const read = (el) => {
        const state = isAdapter
          ? {
              disabled: ref.current.getExposes().disabled.get(),
              hovered: ref.current.getExposes().hovered.get(),
              pressed: ref.current.getExposes().pressed.get(),
            }
          : {
              disabled: ref.current.disabled,
              hovered: ref.current.hovered,
              pressed: ref.current.pressed,
            };
        return {
          ...state,
          clicks: clicks.length,
          role: el.getAttribute('role'),
          ariaDisabled: el.getAttribute('aria-disabled'),
          tokens: pickTokens(el, isAdapter, tracked),
        };
      };
      const render = async (props) => {
        await React.act(async () => {
          root.render(
            React.createElement(
              Component,
              { ref, ...props, onClick: () => clicks.push(1) },
              'Action'
            )
          );
          await flush();
        });
      };
      const trace = [];
      try {
        for (const step of steps) {
          if (step.props) await render(step.props);
          const el = host.firstElementChild;
          if (step.act) {
            await React.act(async () => {
              step.act(el, isAdapter);
              await flush();
            });
          }
          trace.push([step.label, read(el)]);
        }
        return trace;
      } finally {
        await React.act(async () => root.unmount());
        host.remove();
      }
    }
    assert.deepEqual(await runOne(Compiled, false), await runOne(Adapted, true));
  }

  async function runToggleParity(Adapted, Compiled, tracked, steps) {
    async function runOne(Component, isAdapter) {
      const host = window.document.body.appendChild(window.document.createElement('section'));
      const root = createRoot(host);
      const ref = React.createRef();
      const emitted = [];
      const read = (el) => {
        const state = isAdapter
          ? {
              active: ref.current.getExposes().active.get(),
              disabled: ref.current.getExposes().disabled.get(),
            }
          : {
              active: ref.current.active,
              disabled: ref.current.disabled,
            };
        return {
          ...state,
          emitted: [...emitted],
          ariaPressed: el.getAttribute('aria-pressed'),
          tokens: pickTokens(el, isAdapter, tracked),
        };
      };
      const render = async (props) => {
        await React.act(async () => {
          root.render(
            React.createElement(
              Component,
              { ref, ...props, onActiveChange: (p) => emitted.push(p) },
              'Toggle'
            )
          );
          await flush();
        });
      };
      const trace = [];
      try {
        for (const step of steps) {
          if (step.props) await render(step.props);
          const el = host.firstElementChild;
          if (step.act) {
            await React.act(async () => {
              step.act(el, isAdapter);
              await flush();
            });
          }
          trace.push([step.label, read(el)]);
        }
        return trace;
      } finally {
        await React.act(async () => root.unmount());
        host.remove();
      }
    }
    assert.deepEqual(await runOne(Compiled, false), await runOne(Adapted, true));
  }

  const clickAction = (el, isAdapter) => {
    dispatchPointer(el, 'pointerdown');
    dispatchPointer(el, 'pointerup');
    if (isAdapter) {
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
    dispatchPointer(el, 'pointerleave');
  };

  await runButtonParity(
    adapt(brutalistButton, { rootTag: 'div', schedule: (t) => t() }),
    loadGenerated(emitReact(produceFile(brutalistButtonEntry, 'BrutalistButton'))).BrutalistButton,
    [
      'select-none',
      'bg-main',
      'text-main-foreground',
      'bg-secondary-background',
      'shadow-[4px_4px_0_0_#000]',
      'shadow-none',
      'translate-x-1',
      'h-10',
      'min-h-11',
      'opacity-50',
    ],
    [
      {
        label: 'init',
        props: { variant: 'solid', color: 'main', size: 'default', disabled: false },
      },
      { label: 'hover', act: (el) => dispatchPointer(el, 'pointerenter') },
      { label: 'click', act: clickAction },
      {
        label: 'surface-lg-wrap',
        props: { variant: 'surface', size: 'lg', wrap: true, disabled: false },
      },
      { label: 'disabled', props: { variant: 'surface', size: 'lg', wrap: true, disabled: true } },
    ]
  );

  await runToggleParity(
    adapt(brutalistToggle, { rootTag: 'div', schedule: (t) => t() }),
    loadGenerated(emitReact(produceFile(brutalistToggleEntry, 'BrutalistToggle'))).BrutalistToggle,
    [
      'bg-secondary-background',
      'bg-transparent',
      'bg-main',
      'text-main-foreground',
      'shadow-[inset_0_0_0_2px_#000]',
      'h-10',
      'h-9',
      'opacity-50',
    ],
    [
      {
        label: 'init',
        props: { defaultActive: false, variant: 'outline', size: 'sm', disabled: false },
      },
      { label: 'activate', act: (el) => dispatchPressCommit(el) },
      {
        label: 'disabled',
        props: { defaultActive: false, variant: 'default', size: 'default', disabled: true },
      },
    ]
  );

  await runButtonParity(
    adapt(duostrapButton, { rootTag: 'div', schedule: (t) => t() }),
    loadGenerated(emitReact(produceFile(duostrapButtonEntry, 'DuostrapButton'))).DuostrapButton,
    [
      'bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]',
      'bg-[#04c_linear-gradient(#08c,#04c)_0_-15px_repeat-x]',
      'bg-transparent',
      'bg-black/10',
      'opacity-65',
      'shadow-none',
    ],
    [
      { label: 'init', props: { variant: 'primary', size: 'default', disabled: false } },
      { label: 'hover', act: (el) => dispatchPointer(el, 'pointerenter') },
      { label: 'click', act: clickAction },
      { label: 'navbar', props: { variant: 'primary', colorContext: 'navbar', disabled: false } },
      { label: 'navbar-hover', act: (el) => dispatchPointer(el, 'pointerenter') },
      { label: 'disabled', props: { variant: 'primary', colorContext: 'default', disabled: true } },
    ]
  );

  await runToggleParity(
    adapt(duostrapToggle, { rootTag: 'div', schedule: (t) => t() }),
    loadGenerated(emitReact(produceFile(duostrapToggleEntry, 'DuostrapToggle'))).DuostrapToggle,
    [
      'bg-[#5bb75b_linear-gradient(#62c462,#51a351)_0_0_repeat-x]',
      'bg-[#51a351_none_0_0_repeat-x]',
      'shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
      'opacity-65',
      'shadow-none',
    ],
    [
      { label: 'init', props: { variant: 'success', defaultActive: false, disabled: false } },
      { label: 'activate', act: (el) => dispatchPressCommit(el) },
      { label: 'disabled', props: { variant: 'success', defaultActive: false, disabled: true } },
    ]
  );

  await runButtonParity(
    adapt(liquidGlassButton, { rootTag: 'div', schedule: (t) => t() }),
    loadGenerated(emitReact(produceFile(liquidGlassButtonEntry, 'LiquidGlassButton')))
      .LiquidGlassButton,
    [
      'rounded-full',
      'bg-secondary',
      'bg-primary',
      'text-primary-foreground',
      'shadow-md',
      'shadow-xs',
      'shadow-none',
      'pointer-events-none',
      'opacity-50',
    ],
    [
      { label: 'init', props: { variant: 'regular', material: 'auto', disabled: false } },
      { label: 'hover', act: (el) => dispatchPointer(el, 'pointerenter') },
      { label: 'click', act: clickAction },
      { label: 'prominent', props: { variant: 'prominent', material: 'opaque', disabled: false } },
      { label: 'disabled', props: { variant: 'prominent', material: 'auto', disabled: true } },
    ]
  );
});
