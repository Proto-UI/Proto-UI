import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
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
const buttonEntry = path.resolve(repoRoot, 'packages/prototypes/base/src/button/button.proto.ts');
const toggleEntry = path.resolve(repoRoot, 'packages/prototypes/base/src/toggle/toggle.proto.ts');

async function loadAdapterAndBasePrototypes() {
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: {
      contents: `
        export { createReactAdapter } from './packages/adapters/react/src/index.ts';
        export { default as button } from './packages/prototypes/base/src/button/button.proto.ts';
        export { default as toggle } from './packages/prototypes/base/src/toggle/toggle.proto.ts';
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

const flush = () => new Promise((resolve) => setImmediate(resolve));

function produceFile(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function produceVirtual(entryName, source, publicName, { expectProduced = true } = {}) {
  const entry = path.join(repoRoot, 'packages/prototypes/base/src', entryName);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
  if (expectProduced) {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  }
  return result;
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

  const tag = `pui-base-verify-${wcSeed++}`;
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

test('PU-1 Slice 1: real Base button + toggle + hooks compile & strict-typecheck on all 4 Web targets and fail closed on GPUI', () => {
  const baseButtonIR = produceFile(buttonEntry, 'BaseButton');
  const baseToggleIR = produceFile(toggleEntry, 'BaseToggle');

  const asButtonConsumerIR = produceVirtual(
    '__verify_as_button.proto.ts',
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      import { asButton } from './button/button.proto.ts';
      export default definePrototype({
        name: 'verify-as-button-consumer',
        setup() {
          asButton();
          return (r) => r.el('div', {}, [r.slot()]);
        },
      });
    `,
    'AsButtonConsumer'
  );

  const asToggleConsumerIR = produceVirtual(
    '__verify_as_toggle.proto.ts',
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      import { asToggle } from './toggle/toggle.proto.ts';
      export default definePrototype({
        name: 'verify-as-toggle-consumer',
        setup() {
          asToggle();
          return (r) => r.el('div', {}, [r.slot()]);
        },
      });
    `,
    'AsToggleConsumer'
  );

  const focusRetainedConsumerIR = produceVirtual(
    '__verify_focus_retained.proto.ts',
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      import { asButton } from './button/button.proto.ts';
      import { asFocusRetainedVisibility } from './button/focus-retained-visibility.proto.ts';
      export default definePrototype({
        name: 'verify-focus-retained-consumer',
        setup() {
          asButton();
          asFocusRetainedVisibility();
          return (r) => r.el('div', {}, [r.slot()]);
        },
      });
    `,
    'FocusRetainedConsumer'
  );

  const allIRs = [
    baseButtonIR,
    baseToggleIR,
    asButtonConsumerIR,
    asToggleConsumerIR,
    focusRetainedConsumerIR,
  ];

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const modules = allIRs.map((ir) => emit(ir));
    typecheckNativeModule(modules, target);
  }

  for (const ir of allIRs) {
    assertGpuiFailsClosed(ir, /gpui does not implement capability trigger/);
  }
});

test('PU-1 Slice 1: real BaseButton executes natively across React, Vue 3, Vue 2, and Web Components', async () => {
  const ir = produceFile(buttonEntry, 'BaseButton');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const clicks = [];
    const mounted = await mountCompiled(
      target,
      code,
      'BaseButton',
      {
        disabled: false,
        onClick: (payload) => clicks.push(payload),
      },
      'Save'
    );
    try {
      const rootEl = mounted.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role`);
      assert.equal(rootEl.getAttribute('aria-disabled'), 'false', `${target} aria-disabled`);
      assert.ok(rootEl.className.includes('select-none'), `${target} select-none class`);
      assert.equal(mounted.handle().disabled, false, `${target} initial disabled`);
      assert.equal(mounted.handle().hovered, false, `${target} initial hovered`);
      assert.equal(mounted.handle().pressed, false, `${target} initial pressed`);

      await mounted.run(() => {
        dispatchPointer(rootEl, 'pointerenter');
      });
      assert.equal(mounted.handle().hovered, true, `${target} hovered after pointerenter`);

      await mounted.run(() => {
        dispatchPointer(rootEl, 'pointerdown');
      });
      assert.equal(mounted.handle().pressed, true, `${target} pressed after pointerdown`);

      await mounted.run(() => {
        dispatchPointer(rootEl, 'pointerup');
      });
      assert.equal(mounted.handle().pressed, false, `${target} pressed cleared after pointerup`);
      assert.equal(clicks.length, 1, `${target} emitted 1 click`);
      assert.equal(
        clicks[0],
        target === 'web-components' ? null : undefined,
        `${target} void click payload`
      );

      await mounted.run(() => {
        mounted.handle().focusSelf();
      });
      const spaceEvent = new window.KeyboardEvent('keydown', {
        key: ' ',
        bubbles: true,
        cancelable: true,
      });
      await mounted.run(() => {
        window.dispatchEvent(spaceEvent);
      });
      assert.equal(
        spaceEvent.defaultPrevented,
        true,
        `${target} Space preventDefault when focused`
      );

      await mounted.setProps({ disabled: true });
      assert.equal(mounted.handle().disabled, true, `${target} disabled updated`);
      assert.equal(mounted.handle().hovered, false, `${target} disabled clears hovered`);
      assert.equal(mounted.handle().pressed, false, `${target} disabled clears pressed`);
      assert.equal(rootEl.getAttribute('aria-disabled'), 'true', `${target} aria-disabled=true`);

      await mounted.run(() => {
        dispatchPressCommit(rootEl);
      });
      assert.equal(clicks.length, 1, `${target} disabled suppresses click`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('PU-1 Slice 1: real BaseToggle executes natively across React, Vue 3, Vue 2, and Web Components', async () => {
  const ir = produceFile(toggleEntry, 'BaseToggle');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const changes = [];
    const uncontrolled = await mountCompiled(
      target,
      code,
      'BaseToggle',
      {
        defaultActive: true,
        disabled: false,
        onActiveChange: (payload) => changes.push(payload),
      },
      'Bold'
    );
    try {
      const rootEl = uncontrolled.rootEl();
      assert.equal(rootEl.getAttribute('role'), 'button', `${target} role`);
      assert.equal(
        rootEl.getAttribute('aria-pressed'),
        'true',
        `${target} defaultActive aria-pressed`
      );
      assert.equal(uncontrolled.handle().active, true, `${target} defaultActive state`);

      await uncontrolled.run(() => dispatchPressCommit(rootEl));
      assert.equal(uncontrolled.handle().active, false, `${target} flips false`);
      assert.equal(rootEl.getAttribute('aria-pressed'), 'false', `${target} aria-pressed false`);
      assert.deepEqual(changes, [{ active: false }], `${target} emits activeChange false`);

      await uncontrolled.run(() => dispatchPressCommit(rootEl));
      assert.equal(uncontrolled.handle().active, true, `${target} flips true`);
      assert.deepEqual(
        changes,
        [{ active: false }, { active: true }],
        `${target} emits activeChange true`
      );

      await uncontrolled.setProps({ disabled: true });
      await uncontrolled.run(() => dispatchPressCommit(rootEl));
      assert.equal(uncontrolled.handle().active, true, `${target} disabled does not flip`);
      assert.equal(changes.length, 2, `${target} disabled suppresses activeChange`);
    } finally {
      await uncontrolled.dispose();
    }

    const controlledChanges = [];
    const controlled = await mountCompiled(
      target,
      code,
      'BaseToggle',
      {
        active: false,
        onActiveChange: (payload) => controlledChanges.push(payload),
      },
      'Italic'
    );
    try {
      const rootEl = controlled.rootEl();
      assert.equal(controlled.handle().active, false, `${target} controlled initial false`);
      assert.equal(
        rootEl.getAttribute('aria-pressed'),
        'false',
        `${target} controlled aria-pressed false`
      );

      await controlled.run(() => dispatchPressCommit(rootEl));
      assert.deepEqual(controlledChanges, [{ active: true }], `${target} controlled emits next`);
      assert.equal(
        controlled.handle().active,
        false,
        `${target} controlled keeps prop value until parent updates`
      );

      await controlled.setProps({ active: true });
      assert.equal(
        controlled.handle().active,
        true,
        `${target} controlled mirrors parent active=true`
      );
      assert.equal(
        rootEl.getAttribute('aria-pressed'),
        'true',
        `${target} controlled aria-pressed=true`
      );
    } finally {
      await controlled.dispose();
    }
  }
});

test('PU-1 Slice 1: asFocusRetainedVisibility retains visibility while focused and hides on blur', async () => {
  const ir = produceVirtual(
    '__verify_focus_retained_live.proto.ts',
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      import { asButton } from './button/button.proto.ts';
      import { asFocusRetainedVisibility } from './button/focus-retained-visibility.proto.ts';
      export default definePrototype({
        name: 'verify-focus-retained-live',
        setup() {
          asButton();
          asFocusRetainedVisibility();
          return (r) => r.el('div', {}, [r.slot()]);
        },
      });
    `,
    'FocusRetainedButton'
  );
  const code = emitReact(ir);
  const mounted = await mountCompiled(
    'react',
    code,
    'FocusRetainedButton',
    { requestedVisible: true },
    'Previous'
  );
  try {
    const rootEl = mounted.rootEl();
    assert.equal(rootEl.className.includes('hidden'), false);

    await mounted.run(() => {
      mounted.handle().focusSelf();
    });
    assert.equal(mounted.handle().focused, true);

    await mounted.setProps({ requestedVisible: false });
    assert.equal(
      rootEl.className.includes('hidden'),
      false,
      'hidden stays suppressed while focused'
    );

    await mounted.run(() => {
      rootEl.blur();
      rootEl.dispatchEvent(new window.FocusEvent('blur', { bubbles: false }));
    });
    assert.equal(mounted.handle().focused, false);
    assert.equal(rootEl.className.includes('hidden'), true, 'hidden applies once focus leaves');
  } finally {
    await mounted.dispose();
  }
});

test('PU-1 Slice 1: Adapter and Compiled React share identical Button and Toggle trajectories', async () => {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { createReactAdapter, button, toggle } = await loadAdapterAndBasePrototypes();
  const adapt = createReactAdapter(React);

  async function runButtonTrajectory(Component, isAdapter) {
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const clicks = [];
    const read = () => {
      if (isAdapter) {
        const ex = ref.current.getExposes();
        return {
          disabled: ex.disabled.get(),
          hovered: ex.hovered.get(),
          pressed: ex.pressed.get(),
          clicks: clicks.length,
        };
      }
      return {
        disabled: ref.current.disabled,
        hovered: ref.current.hovered,
        pressed: ref.current.pressed,
        clicks: clicks.length,
      };
    };
    const render = async (disabled) => {
      await React.act(async () => {
        root.render(
          React.createElement(Component, { ref, disabled, onClick: () => clicks.push(1) }, 'Go')
        );
        await flush();
      });
    };
    const trace = [];
    try {
      await render(false);
      await React.act(async () => {
        await flush();
      });
      const el = host.firstElementChild;
      trace.push(['init', read(), el.getAttribute('role'), el.getAttribute('aria-disabled')]);
      await React.act(async () => {
        dispatchPointer(el, 'pointerenter');
        dispatchPointer(el, 'pointerdown');
        await flush();
      });
      trace.push(['hover+down', read()]);
      await React.act(async () => {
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
        await flush();
      });
      trace.push(['click', read()]);
      await render(true);
      await React.act(async () => {
        dispatchPressCommit(el);
        await flush();
      });
      trace.push(['disabled+click', read(), el.getAttribute('aria-disabled')]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  async function runToggleTrajectory(Component, isAdapter) {
    const host = window.document.body.appendChild(window.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const emitted = [];
    const read = () => {
      if (isAdapter) {
        const ex = ref.current.getExposes();
        return { active: ex.active.get(), disabled: ex.disabled.get(), emitted: [...emitted] };
      }
      return { active: ref.current.active, disabled: ref.current.disabled, emitted: [...emitted] };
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
      await render({ defaultActive: false, disabled: false });
      await React.act(async () => {
        await flush();
      });
      const el = host.firstElementChild;
      trace.push(['init', read(), el.getAttribute('aria-pressed')]);
      await React.act(async () => {
        dispatchPressCommit(el);
        await flush();
      });
      trace.push(['toggle1', read(), el.getAttribute('aria-pressed')]);
      await render({ defaultActive: false, disabled: true });
      await React.act(async () => {
        dispatchPressCommit(el);
        await flush();
      });
      trace.push(['disabled', read(), el.getAttribute('aria-disabled')]);
      return trace;
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  }

  const AdaptedButton = adapt(button, { rootTag: 'div', schedule: (task) => task() });
  const AdaptedToggle = adapt(toggle, { rootTag: 'div', schedule: (task) => task() });
  const CompiledButton = loadGenerated(
    emitReact(produceFile(buttonEntry, 'BaseButton'))
  ).BaseButton;
  const CompiledToggle = loadGenerated(
    emitReact(produceFile(toggleEntry, 'BaseToggle'))
  ).BaseToggle;

  assert.deepEqual(
    await runButtonTrajectory(CompiledButton, false),
    await runButtonTrajectory(AdaptedButton, true)
  );
  assert.deepEqual(
    await runToggleTrajectory(CompiledToggle, false),
    await runToggleTrajectory(AdaptedToggle, true)
  );
});

test('unit void-event literal negative guard: undefined is rejected for non-unit value types', () => {
  const result = produceVirtual(
    '__verify_unit_negative.proto.ts',
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'verify-unit-negative',
        setup(def) {
          const flag = def.state.define<boolean>('flag', { initialize: () => false });
          const bad = def.action('bad', (run) => {
            run.set(flag, undefined as unknown as boolean);
          });
          def.event.on('press.commit', bad);
          return (r) => r.el('div', {}, ['Bad']);
        },
      });
    `,
    'UnitNegative',
    { expectProduced: false }
  );
  assert.equal(result.status, 'unavailable');
  assert.ok(result.diagnostics.length > 0);
});
