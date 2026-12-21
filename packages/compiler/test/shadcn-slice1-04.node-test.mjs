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
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const buttonEntry = path.resolve(repoRoot, 'packages/prototypes/shadcn/src/button/button.proto.ts');
const toggleEntry = path.resolve(repoRoot, 'packages/prototypes/shadcn/src/toggle/toggle.proto.ts');

const MIGRATED_ENTRIES = [
  { fileName: buttonEntry, publicName: 'ShadcnButton', exportName: 'default' },
  { fileName: toggleEntry, publicName: 'ShadcnToggle', exportName: 'default' },
];

async function loadAdapterAndShadcnPrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export {
          createDefaultWebMetaGetter,
          createDefaultWebPreferenceSource,
        } from './packages/adapters/base/src/index.ts';
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { default as shadcnButton } from './packages/prototypes/shadcn/src/button/index.ts';
        export { default as shadcnToggle } from './packages/prototypes/shadcn/src/toggle/index.ts';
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
  'getComputedStyle',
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
  assert.equal(analysis.sourceValid, true, JSON.stringify(analysis.diagnostics));
  assert.equal(analysis.analysisComplete, true, JSON.stringify(analysis.diagnostics));
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

function assertGpuiFailsClosed(component) {
  assert.throws(
    () => emitGpui(component),
    (err) => {
      assert.ok(err instanceof ComponentIRDiagnostic, `Expected ComponentIRDiagnostic, got ${err}`);
      assert.equal(err.code, 'host-lowering');
      assert.equal(err.category, 'backend-missing');
      assert.match(err.message, /gpui does not implement capability/);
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

  const tag = `pui-shadcn-slice1-${wcSeed++}`;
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

test('PU-3 Slice 1: per-file independent program verification separates source analysis, producer, and host lowering', () => {
  let sourceValidCount = 0;
  let producedCount = 0;
  const hostLoweringCounts = {
    react: 0,
    vue3: 0,
    vue2: 0,
    'web-components': 0,
    gpuiFailClosed: 0,
  };
  const modulesByTarget = {
    react: [],
    vue3: [],
    vue2: [],
    'web-components': [],
  };

  for (const { fileName, publicName, exportName } of MIGRATED_ENTRIES) {
    const { analysis, produced } = inspectSingleFile(fileName, publicName, exportName);

    // Stage 1: Source analysis
    assert.equal(analysis.sourceValid, true, `${publicName}: sourceValid`);
    assert.equal(analysis.analysisComplete, true, `${publicName}: analysisComplete`);
    assert.equal(analysis.diagnostics.length, 0, `${publicName}: source diagnostics`);
    sourceValidCount++;

    // Stage 2: Producer
    assert.equal(produced.status, 'produced', `${publicName}: producer status`);
    assert.equal(produced.diagnostics.length, 0, `${publicName}: producer diagnostics`);
    producedCount++;

    // Stage 3: Host lowering across 4 Web targets + honest GPUI fail-closed
    for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
      const code = emit(produced.component);
      assert.ok(code.length > 0, `${publicName}: ${target} emitted code`);
      modulesByTarget[target].push(code);
      hostLoweringCounts[target]++;
    }
    assertGpuiFailsClosed(produced.component);
    hostLoweringCounts.gpuiFailClosed++;
  }

  assert.equal(sourceValidCount, MIGRATED_ENTRIES.length);
  assert.equal(producedCount, MIGRATED_ENTRIES.length);
  for (const [target, modules] of Object.entries(modulesByTarget)) {
    assert.equal(hostLoweringCounts[target], MIGRATED_ENTRIES.length);
    typecheckNativeModule(modules, target);
  }
  assert.equal(hostLoweringCounts.gpuiFailClosed, MIGRATED_ENTRIES.length);
});

test('PU-3 Slice 1: compiled ShadcnButton executes natively with style profiles, wrap, dark preference.colorScheme, and disabled across all 4 Web targets', async () => {
  const ir = produceFile(buttonEntry, 'ShadcnButton');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const clicks = [];
    const prefSource = createManualPreferenceSource({
      'preference.colorScheme': 'light',
      'preference.reducedMotion': 'no-preference',
    });
    const mounted = await mountCompiled(
      target,
      code,
      'ShadcnButton',
      {
        preferenceSource: prefSource,
        onClick: (payload) => clicks.push(payload),
      },
      'Submit'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role`);
      assert.equal(rootEl.getAttribute('aria-disabled'), 'false', `${target} aria-disabled`);

      // Default Rhea baseline
      let tokens = classTokens(rootEl);
      assert.ok(tokens.has('select-none'), `${target} select-none`);
      assert.ok(tokens.has('bg-primary'), `${target} bg-primary`);
      assert.ok(tokens.has('h-8'), `${target} rhea default h-8`);
      assert.ok(tokens.has('rounded-[var(--pui-radius-2xl)]'), `${target} rhea radius`);

      // Hover & press & activation
      await mounted.run(() => dispatchPointer(rootEl, 'pointerenter'));
      assert.ok(classTokens(rootEl).has('bg-primary/80'), `${target} modern default hover`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerdown'));
      assert.ok(classTokens(rootEl).has('translate-y-px'), `${target} pressed translate-y-px`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerup'));
      assert.equal(clicks.length, 1, `${target} emitted click`);
      await mounted.run(() => dispatchPointer(rootEl, 'pointerleave'));

      // Explicit new-york alias + outline + lg + wrap
      await mounted.setProps({
        styleProfile: 'new-york',
        variant: 'outline',
        size: 'lg',
        wrap: true,
      });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('rounded-md'), `${target} new-york radius`);
      assert.ok(tokens.has('min-h-10'), `${target} new-york lg wrap min-h-10`);
      assert.ok(tokens.has('h-auto'), `${target} wrap h-auto`);
      assert.ok(tokens.has('whitespace-normal'), `${target} wrap whitespace-normal`);
      assert.ok(tokens.has('border-border'), `${target} light outline border-border`);
      assert.ok(tokens.has('shadow-xs'), `${target} new-york outline shadow-xs`);

      // Reactive dark preference.colorScheme transition
      await mounted.setProps({ styleProfile: 'nova', variant: 'outline', size: 'default', wrap: false });
      assert.ok(classTokens(rootEl).has('border-border'), `${target} nova light outline`);
      assert.ok(!classTokens(rootEl).has('border-input'), `${target} nova light has no border-input`);
      await mounted.run(() => prefSource.set('preference.colorScheme', 'dark'));
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('border-input'), `${target} nova dark outline border-input`);
      assert.ok(tokens.has('bg-input/30'), `${target} nova dark outline bg-input/30`);

      // Reduced motion disables transition
      await mounted.run(() => prefSource.set('preference.reducedMotion', 'reduce'));
      assert.ok(classTokens(rootEl).has('transition-none'), `${target} reducedMotion transition-none`);

      // Disabled suppresses activation and applies disabled tokens
      await mounted.setProps({ disabled: true });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('opacity-50'), `${target} disabled opacity-50`);
      assert.ok(tokens.has('pointer-events-none'), `${target} disabled pointer-events-none`);
      assert.equal(rootEl.getAttribute('aria-disabled'), 'true', `${target} aria-disabled=true`);
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(clicks.length, 1, `${target} disabled suppresses click`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-3 Slice 1: compiled ShadcnToggle executes natively across all 4 Web targets with New York and modern profiles', async () => {
  const ir = produceFile(toggleEntry, 'ShadcnToggle');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const changes = [];
    const mounted = await mountCompiled(
      target,
      code,
      'ShadcnToggle',
      {
        defaultActive: false,
        onActiveChange: (payload) => changes.push(payload),
      },
      'Italic'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role`);
      assert.equal(rootEl.getAttribute('aria-pressed'), 'false', `${target} initial aria-pressed`);

      // Default new-york-v4 baseline
      let tokens = classTokens(rootEl);
      assert.ok(tokens.has('select-none'), `${target} select-none`);
      assert.ok(tokens.has('rounded-md'), `${target} new-york-v4 rounded-md`);
      assert.ok(tokens.has('h-9'), `${target} new-york-v4 default h-9`);
      assert.ok(tokens.has('bg-transparent'), `${target} default variant bg-transparent`);

      // Uncontrolled activation flips active + applies New York accent tokens
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(mounted.handle().active, true, `${target} active=true`);
      assert.equal(rootEl.getAttribute('aria-pressed'), 'true', `${target} aria-pressed=true`);
      assert.deepEqual(changes, [{ active: true }], `${target} emits activeChange`);
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('bg-accent'), `${target} new-york-v4 active bg-accent`);
      assert.ok(tokens.has('text-accent-foreground'), `${target} new-york-v4 active foreground`);

      // Switch to modern nova outline sm: active switches to bg-muted
      await mounted.setProps({ styleProfile: 'nova', variant: 'outline', size: 'sm' });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('border-input'), `${target} nova outline border-input`);
      assert.ok(tokens.has('h-7'), `${target} nova sm h-7`);
      assert.ok(tokens.has('bg-muted'), `${target} nova active bg-muted`);
      assert.ok(!tokens.has('bg-accent'), `${target} nova removes new-york bg-accent`);

      // Disabled suppresses flip and applies opacity-50
      await mounted.setProps({ disabled: true });
      tokens = classTokens(rootEl);
      assert.ok(tokens.has('opacity-50'), `${target} disabled opacity-50`);
      assert.ok(tokens.has('pointer-events-none'), `${target} disabled pointer-events-none`);
      await mounted.run(() => dispatchPressCommit(rootEl));
      assert.equal(mounted.handle().active, true, `${target} disabled keeps active=true`);
      assert.equal(changes.length, 1, `${target} disabled suppresses activeChange`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-3 Slice 1: Adapter React and Compiled React share identical ShadcnButton and ShadcnToggle visual & state trajectories', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { createReactAdapter, shadcnButton, shadcnToggle } = await loadAdapterAndShadcnPrototypes();
  const adapt = createReactAdapter(React);

  const pickTokens = (el, isAdapter, keys) => {
    const set = isAdapter ? adapterTokens(el) : classTokens(el);
    return Object.fromEntries(keys.map((k) => [k, set.has(k)]));
  };

  async function runButtonTrajectory(Component, isAdapter) {
    window.document.documentElement.classList.remove('dark', 'light');
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const clicks = [];
    const tracked = [
      'select-none',
      'bg-primary',
      'bg-primary/80',
      'h-8',
      'rounded-[var(--pui-radius-2xl)]',
      'border-border',
      'border-input',
      'bg-input/30',
      'rounded-md',
      'min-h-10',
      'whitespace-normal',
      'opacity-50',
    ];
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
            'Go'
          )
        );
        await flush();
      });
    };
    const trace = [];
    try {
      await render({ variant: 'default', size: 'default', disabled: false });
      const el = host.firstElementChild;
      trace.push(['init', read(el)]);

      await React.act(async () => {
        dispatchPointer(el, 'pointerenter');
        await flush();
      });
      trace.push(['hover', read(el)]);

      await React.act(async () => {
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
        await flush();
      });
      trace.push(['click', read(el)]);

      await render({
        styleProfile: 'nova',
        variant: 'outline',
        size: 'default',
        disabled: false,
      });
      trace.push(['nova-outline-light', read(el)]);

      await React.act(async () => {
        window.document.documentElement.classList.add('dark');
        await flush();
        await flush();
      });
      trace.push(['nova-outline-dark', read(el)]);

      await render({
        styleProfile: 'new-york',
        variant: 'outline',
        size: 'lg',
        wrap: true,
        disabled: true,
      });
      trace.push(['new-york-wrap-disabled', read(el)]);
      return trace;
    } finally {
      window.document.documentElement.classList.remove('dark', 'light');
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  async function runToggleTrajectory(Component, isAdapter) {
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const emitted = [];
    const tracked = [
      'select-none',
      'rounded-md',
      'h-9',
      'bg-transparent',
      'bg-accent',
      'text-accent-foreground',
      'bg-muted',
      'border-input',
      'h-7',
      'opacity-50',
    ];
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
            'Bold'
          )
        );
        await flush();
      });
    };
    const trace = [];
    try {
      await render({ defaultActive: false, disabled: false });
      const el = host.firstElementChild;
      trace.push(['init', read(el)]);

      await React.act(async () => {
        dispatchPressCommit(el);
        await flush();
      });
      trace.push(['active-new-york', read(el)]);

      await render({
        defaultActive: false,
        styleProfile: 'nova',
        variant: 'outline',
        size: 'sm',
        disabled: true,
      });
      trace.push(['active-nova-disabled', read(el)]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  const AdaptedButton = adapt(shadcnButton, { rootTag: 'div', schedule: (task) => task() });
  const AdaptedToggle = adapt(shadcnToggle, { rootTag: 'div', schedule: (task) => task() });
  const CompiledButton = loadGenerated(
    emitReact(produceFile(buttonEntry, 'ShadcnButton'))
  ).ShadcnButton;
  const CompiledToggle = loadGenerated(
    emitReact(produceFile(toggleEntry, 'ShadcnToggle'))
  ).ShadcnToggle;

  assert.deepEqual(
    await runButtonTrajectory(CompiledButton, false),
    await runButtonTrajectory(AdaptedButton, true)
  );
  assert.deepEqual(
    await runToggleTrajectory(CompiledToggle, false),
    await runToggleTrajectory(AdaptedToggle, true)
  );
});

test('createDefaultWebPreferenceSource invalidates preference.colorScheme on post-mount .dark class and data-theme toggles', async (t) => {
  const window = new Window();
  t.after(() => window.close());
  const doc = window.document;
  const { createDefaultWebMetaGetter, createDefaultWebPreferenceSource } =
    await loadAdapterAndShadcnPrototypes();

  const getter = createDefaultWebMetaGetter(doc);
  const source = createDefaultWebPreferenceSource(getter, doc);
  assert.ok(source, 'expected default web preference source for live document');

  let invalidations = 0;
  const off = source.subscribe(['preference.colorScheme'], () => {
    invalidations += 1;
  });
  const initial = getter('preference.colorScheme');

  doc.documentElement.classList.add('dark');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(getter('preference.colorScheme'), 'dark');
  assert.equal(invalidations, initial === 'dark' ? 0 : 1);

  const afterDark = invalidations;
  doc.documentElement.classList.remove('dark');
  doc.documentElement.setAttribute('data-theme', 'light');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(getter('preference.colorScheme'), 'light');
  assert.equal(invalidations, afterDark + 1);

  doc.documentElement.setAttribute('data-theme', 'dark');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(getter('preference.colorScheme'), 'dark');
  assert.equal(invalidations, afterDark + 2);

  off();
  doc.documentElement.removeAttribute('data-theme');
  doc.documentElement.classList.add('light');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(invalidations, afterDark + 2, 'observer must stop notifying after unsubscribe');
});
