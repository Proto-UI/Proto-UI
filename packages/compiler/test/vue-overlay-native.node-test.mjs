// Native Vue 3 and Vue 2 lowering for standalone root `overlay` capabilities.
// Verifies realization-driven admission, no-legacy traps, strict framework typechecking,
// fail-closed boundaries, and Vue 3 / Vue 2 runtime execution including portal targets,
// inline fallback, KeepAlive epochs, Context updates, controlled props, and teardown.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { existsSync } from 'node:fs';
import { lowerLocalModule, supportsLocalModule } from '../src/emit/typescript-local.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
import { webComponentsLocalBinding } from '../src/hosts/web-components.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const overlayFixture = new URL(
  './fixtures/authoring-overlay/overlay.proto.ts.txt',
  import.meta.url
);
const entry = fileURLToPath(overlayFixture);
const project = fileURLToPath(
  new URL('./fixtures/authoring-overlay/tsconfig.json', import.meta.url)
);

function produce(source, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName, exportName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function authoredOverlay(publicName, exportName = 'default') {
  const result = authoredSource(overlayFixture, publicName, exportName);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const propOverlaySource = `import { definePrototype, tw } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'overlay-probe',
  setup(def) {
    const props = def.props.define({
      open: { type: 'boolean', default: false },
      portal: { type: 'boolean', default: true },
      container: { type: 'string', default: '' },
    });
    def.view.overlay({
      open: props.open,
      portal: props.portal,
      container: props.container,
    });
    def.expose.state('isOpen', props.open);
    return (view) => view.el('section', { style: tw('layer') }, [view.slot()]);
  },
});
`;

const stateOverlaySource = `import { definePrototype, tw } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'state-overlay',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const portal = def.state.define<boolean>('portal', { initialize: () => true });
    def.view.overlay({ open, portal });
    def.expose.state('open', open);
    def.expose.action(
      'setOpen',
      def.action<[boolean], void>('setOpen', (run, next) => {
        run.set(open, next);
      })
    );
    def.expose.action(
      'setPortal',
      def.action<[boolean], void>('setPortal', (run, next) => {
        run.set(portal, next);
      })
    );
    return (view) => view.el('section', { style: tw('layer') }, [view.slot()]);
  },
});
`;

const contextOverlaySource = `import { createContextKey, definePrototype, tw } from '@proto.ui/core/authoring';

export const OVERLAY_OPEN = createContextKey<boolean>('overlay-open');
export const OVERLAY_DEST = createContextKey<string>('overlay-dest');

export default definePrototype({
  name: 'context-overlay',
  setup(def) {
    const open = def.context.consume(OVERLAY_OPEN);
    const container = def.context.consume(OVERLAY_DEST);
    def.view.overlay({ open, portal: true, container });
    return (view) => view.el('section', { style: tw('layer') }, [view.slot()]);
  },
});
`;

const controlledOverlaySource = `import { definePrototype, tw } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'controlled-overlay',
  setup(def) {
    const props = def.props.define({
      open: { type: 'boolean', optional: true, controlMode: 'dynamic' },
    });
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const openChange = def.expose.event<boolean>('openChange');
    def.expose.controlled(props.open, openChange, open);
    def.view.overlay({ open, portal: true });
    def.expose.state('open', open);
    return (view) => view.el('section', { style: tw('layer') }, [view.slot()]);
  },
});
`;

const bareOverlaySource = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'bare-overlay',
  setup(def) {
    const props = def.props.define({
      open: { type: 'boolean', default: false },
    });
    def.view.overlay({ open: props.open });
    return (view) => view.el('section');
  },
});
`;

const buttonOverlaySource = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'button-overlay',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => true });
    const hits = def.state.define<number>('hits', { initialize: () => 0 });
    def.view.overlay({ open, portal: false });
    def.event.on(
      'press.commit',
      def.action('hit', (run) => {
        run.set(hits, run.get(hits) + 1);
      })
    );
    def.expose.state('hits', hits);
    return (view) => view.el('button', {}, ['tap']);
  },
});
`;

const multiCapOverlaySource = `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'multi-cap-overlay',
  setup(def) {
    const props = def.props.define({
      open: { type: 'boolean', default: false },
    });
    const a11y = asAccessible();
    a11y.role('dialog');
    def.view.overlay({ open: props.open });
    return (view) => view.el('section', {}, [view.slot()]);
  },
});
`;

function withRealization(unit, patch) {
  const next = patch(unit.description.realizations.overlay);
  const bodies = new Map(unit.bodies);
  const body = unit.bodies.get(unit.ir.id);
  const realizations = new Map(body.realizations);
  if (next.role === 'unsupported') realizations.delete('overlay');
  else realizations.set('overlay', next);
  bodies.set(unit.ir.id, { ...body, realizations });
  return {
    ...unit,
    bodies,
    description: {
      ...unit.description,
      realizations: { ...unit.description.realizations, overlay: next },
    },
  };
}

function loadModule(sourceText, Vue) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === 'vue' ? Vue : require(name)),
    module,
    module.exports
  );
  return module.exports;
}

function installDom(t) {
  const win = new Window({ url: 'http://localhost/' });
  const rawCreateElement = win.document.createElement.bind(win.document);
  win.document.createElement = (tagName, options) => {
    const el = rawCreateElement(tagName, options);
    if (String(tagName).toLowerCase() === 'section') {
      Object.defineProperties(el, {
        getClientRects: {
          configurable: true,
          value: () =>
            el.hidden || el.style.display === 'none' ? [] : [{ width: 180, height: 48 }],
        },
        getBoundingClientRect: {
          configurable: true,
          value: () => ({
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: 180,
            bottom: 48,
            width: 180,
            height: 48,
          }),
        },
      });
    }
    return el;
  };
  const globals = [
    ['window', win],
    ['document', win.document],
    ['Node', win.Node],
    ['Element', win.Element],
    ['HTMLElement', win.HTMLElement],
    ['SVGElement', win.SVGElement],
    ['Event', win.Event],
    ['CustomEvent', win.CustomEvent],
    ['MutationObserver', win.MutationObserver],
    ['navigator', win.navigator],
    [
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    ],
  ];
  const descriptors = new Map(
    globals.map(([name]) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const [name, value] of globals) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }
  t.after(async () => {
    await win.happyDOM.close();
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return win;
}

function directSurface(parent, className = 'layer') {
  for (const child of Array.from(parent.children)) {
    if (child.tagName === 'SECTION' && child.classList.contains(className)) return child;
    if (child.tagName === 'SPAN') {
      for (const nested of Array.from(child.children)) {
        if (nested.tagName === 'SECTION' && nested.classList.contains(className)) return nested;
      }
    }
  }
  return null;
}

test('standalone root overlay lowers natively on Vue 3 and Vue 2 without legacy fallback', () => {
  assert.equal(existsSync(new URL('../src/emit/code-writer.ts', import.meta.url)), false);

  const propOverlay = produce(propOverlaySource, 'OverlayProbe');
  const stateOverlay = produce(stateOverlaySource, 'StateOverlay');
  const contextOverlay = produce(contextOverlaySource, 'ContextOverlay');
  const controlledOverlay = produce(controlledOverlaySource, 'ControlledOverlay');
  const bareOverlay = produce(bareOverlaySource, 'BareOverlay');
  const buttonOverlay = produce(buttonOverlaySource, 'ButtonOverlay');
  const programs = [
    propOverlay,
    stateOverlay,
    contextOverlay,
    controlledOverlay,
    bareOverlay,
    buttonOverlay,
  ];

  for (const [target, emit] of [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    const emitted = [];
    for (const ir of programs) {
      const unit = analyzeComponent(ir, target);
      assert.equal(
        supportsLocalModule(unit),
        false,
        `${target} ${ir.name} requires explicit opt-in`
      );
      assert.equal(
        supportsLocalModule(unit, { capabilities: ['overlay'] }),
        true,
        `${target} ${ir.name} admitted`
      );
      const code = emit(ir);
      assert.doesNotMatch(code, /^  [^ ]/m, `${target} ${ir.name} uses legacy indentation`);
      assert.doesNotMatch(
        code,
        /\bbindInputView\b/,
        `${target} ${ir.name} uses legacy bindInputView`
      );
      assert.match(
        code,
        /import \{ ViewGeometry \} from "@proto\.ui\/compiler\/support\/view-geometry";/,
        `${target} ${ir.name}`
      );
      assert.match(
        code,
        /import \{ OverlaySurface \} from "@proto\.ui\/compiler\/support\/overlay";/,
        `${target} ${ir.name}`
      );
      assert.match(code, /\bbindViewEpoch\(/, `${target} ${ir.name}`);
      assert.match(
        code,
        /\$geometry\.attach\(_root, \$signal, undefined\);/,
        `${target} ${ir.name}`
      );
      assert.match(code, /\$overlay\.attach\(/, `${target} ${ir.name}`);
      assert.match(code, /\$overlay\.project\(\);/, `${target} ${ir.name}`);
      assert.match(code, /\$geometry\.commit\(/, `${target} ${ir.name}`);
      if (target === 'vue3') {
        assert.match(code, /\bTeleport\b/, ir.name);
        assert.match(code, /\$overlay\.target\(\$portalOwner\.value\)/, ir.name);
        assert.match(code, /flush: "post"/, ir.name);
        assert.match(code, /watch\(\$portalOwner,[\s\S]*\$commitView\(\);/, ir.name);
        assert.match(code, /watch\(\$bindView,[\s\S]*\$viewEpoch\(\$el\);[\s\S]*\$commitView\(\);/, ir.name);
        assert.match(code, /\bonMounted\(/, ir.name);
        assert.match(code, /\bonUpdated\(/, ir.name);
        assert.match(code, /\bonActivated\(/, ir.name);
        assert.match(code, /\bonDeactivated\(/, ir.name);
        assert.match(code, /\bonBeforeUnmount\(/, ir.name);
      } else {
        assert.match(code, /ref: "overlaySurface"/, ir.name);
        assert.match(code, /\$vm\.\$refs\.overlaySurface as HTMLElement/, ir.name);
        assert.match(code, /\$vm\.\$el as HTMLElement/, ir.name);
        assert.match(code, /\bmounted\(\)/, ir.name);
        assert.match(code, /\bupdated\(\)/, ir.name);
        assert.match(code, /\bactivated\(\)/, ir.name);
        assert.match(code, /\bdeactivated\(\)/, ir.name);
        assert.match(code, /\bbeforeDestroy\(\)/, ir.name);
      }
      if (ir === buttonOverlay) {
        assert.match(code, /\bbindPress\(/, `${target} keeps shared press recognizer`);
        assert.doesNotMatch(
          code,
          target === 'vue3' ? /\bonClick:/ : /\bclick:/,
          `${target} avoids native click shortcut under overlay`
        );
      }
      emitted.push(code);
    }
    typecheckNativeModule(emitted, target);
  }
});

test('overlay admission follows TargetDescription realizations and fails closed', () => {
  const options = { capabilities: ['overlay'] };
  const propOverlay = produce(propOverlaySource, 'OverlayProbe');
  const multiCap = produce(multiCapOverlaySource, 'MultiCapOverlay');
  const panel = authoredOverlay('Panel', 'Panel');
  const layers = authoredOverlay('Layers');

  for (const target of ['vue3', 'vue2']) {
    const unit = analyzeComponent(propOverlay, target);
    assert.equal(supportsLocalModule(unit), false);
    assert.equal(supportsLocalModule(unit, { capabilities: ['scroll'] }), false);
    assert.equal(supportsLocalModule(unit, options), true);

    for (const [label, patch] of [
      ['unsupported role', () => ({ role: 'unsupported', reason: 'disabled' })],
      ['incompatible root', (cur) => ({ ...cur, roots: ['slot'] })],
      ['narrowed inputs', (cur) => ({ ...cur, inputs: ['open'] })],
    ]) {
      assert.equal(
        supportsLocalModule(withRealization(unit, patch), options),
        false,
        `${target}: ${label}`
      );
    }

    const withRegions = {
      ...unit,
      ir: {
        ...unit.ir,
        capabilities: unit.ir.capabilities.map((cap) =>
          cap.kind === 'overlay'
            ? { ...cap, meta: { regions: { family: 'fam_0', trigger: 'opener' } } }
            : cap
        ),
      },
    };
    assert.equal(
      supportsLocalModule(withRegions, options),
      false,
      `${target} keeps overlay.meta.regions on legacy`
    );

    const withMode = {
      ...unit,
      ir: {
        ...unit.ir,
        capabilities: unit.ir.capabilities.map((cap) =>
          cap.kind === 'overlay' ? { ...cap, mode: 'modal' } : cap
        ),
      },
    };
    assert.equal(
      supportsLocalModule(withMode, options),
      false,
      `${target} rejects unexpected overlay mode`
    );

    assert.equal(
      supportsLocalModule(analyzeComponent(multiCap, target), options),
      false,
      `${target} rejects extra capabilities`
    );
    assert.equal(
      supportsLocalModule(analyzeComponent(panel, target), options),
      false,
      `${target} keeps authored overlay.Panel on legacy`
    );
    assert.equal(
      supportsLocalModule(analyzeComponent(layers, target), options),
      false,
      `${target} keeps composed overlay.Layers on legacy`
    );
  }

  // React and Web Components realize the generic portal/view-commit contract.
  // A host binding without those hooks still fails closed.
  const reactUnit = analyzeComponent(propOverlay, 'react');
  assert.equal(supportsLocalModule(reactUnit), false, 'react default admission unchanged');
  assert.ok(
    lowerLocalModule(reactUnit, reactLocalBinding, options),
    'react admits overlay natively'
  );
  const webUnit = analyzeComponent(propOverlay, 'web-components');
  assert.equal(supportsLocalModule(webUnit), false, 'web-components default admission unchanged');
  assert.ok(
    lowerLocalModule(webUnit, webComponentsLocalBinding, options),
    'web-components admits overlay natively'
  );
  assert.throws(
    () =>
      lowerLocalModule(
        webUnit,
        (ctx) => ({ ...webComponentsLocalBinding(ctx), portal: undefined, viewCommit: undefined }),
        options
      ),
    (error) => error?.name === 'ComponentIRDiagnostic' && error?.code === 'host-lowering',
    'host binding without portal/view-commit hooks fails closed'
  );
});

test('native Vue 3 and Vue 2 overlay components execute portal, KeepAlive, Context, controlled, and teardown traces', async (t) => {
  const win = installDom(t);
  const propIr = produce(propOverlaySource, 'OverlayProbe');
  const stateIr = produce(stateOverlaySource, 'StateOverlay');
  const contextIr = produce(contextOverlaySource, 'ContextOverlay');
  const controlledIr = produce(controlledOverlaySource, 'ControlledOverlay');

  for (const [target, emit] of [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    await t.test(target, async (t) => {
      const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
      if (target === 'vue2') {
        const previous = {
          devtools: Vue.config.devtools,
          productionTip: Vue.config.productionTip,
        };
        Vue.config.devtools = Vue.config.productionTip = false;
        t.after(() => Object.assign(Vue.config, previous));
      }
      const flush = async () => {
        await Vue.nextTick();
        await Vue.nextTick();
      };

      // Case A: prop-driven open, container, inline fallback, slot gating, and teardown.
      await t.test('prop-driven open, portal target, inline switch, and teardown', async (t) => {
        const { ViewGeometry } = require('@proto.ui/module-positioning/web');
        const originalCommit = ViewGeometry.prototype.commit;
        let mountedCommits = 0;
        ViewGeometry.prototype.commit = function (...args) {
          mountedCommits++;
          return originalCommit.apply(this, args);
        };
        t.after(() => {
          ViewGeometry.prototype.commit = originalCommit;
        });
        const { OverlayProbe } = loadModule(emit(propIr), Vue);
        const host = win.document.createElement('main');
        const destination = win.document.createElement('div');
        destination.id = 'destination';
        win.document.body.append(host, destination);
        t.after(() => {
          host.remove();
          destination.remove();
        });
        let handle;
        let setProps;
        let unmount;
        if (target === 'vue3') {
          const state = Vue.reactive({ open: false, portal: true, container: '' });
          const ref = Vue.shallowRef();
          const app = Vue.createApp({
            render: () =>
              Vue.h(
                OverlayProbe,
                {
                  ref,
                  open: state.open,
                  portal: state.portal,
                  container: state.container,
                },
                () => [Vue.h('p', null, 'portal body')]
              ),
          });
          app.mount(host);
          await flush();
          handle = ref.value;
          setProps = async (patch) => {
            Object.assign(state, patch);
            await flush();
          };
          unmount = async () => {
            app.unmount();
            await flush();
          };
        } else {
          const vm = new Vue({
            data: () => ({ open: false, portal: true, container: '' }),
            render(h) {
              return h(
                OverlayProbe,
                {
                  ref: 'probe',
                  props: {
                    open: this.open,
                    portal: this.portal,
                    container: this.container,
                  },
                },
                [h('p', 'portal body')]
              );
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          await flush();
          handle = vm.$refs.probe.handle;
          setProps = async (patch) => {
            Object.assign(vm, patch);
            await flush();
          };
          unmount = async () => {
            vm.$destroy();
            vm.$el.remove();
            await flush();
          };
        }

        assert.equal(
          mountedCommits,
          1,
          'portal mount must commit one first physical geometry frame'
        );
        assert.equal(handle.isOpen, false);
        assert.equal(directSurface(win.document.body), null);
        assert.equal(directSurface(destination), null);
        const closed = host.querySelector('section.layer');
        assert.ok(closed);
        assert.equal(closed.hidden, true);
        assert.equal(closed.querySelector('p'), null);

        await setProps({ open: true });
        assert.equal(handle.isOpen, true);
        const surface = directSurface(win.document.body);
        assert.equal(surface, closed);
        assert.equal(surface.hidden, false);
        assert.equal(surface.querySelector('p')?.textContent, 'portal body');
        assert.equal(host.querySelector('section.layer'), null);

        await setProps({ container: 'destination' });
        assert.equal(directSurface(win.document.body), null);
        assert.equal(directSurface(destination), surface);
        assert.equal(surface.hidden, false);
        assert.equal(surface.querySelector('p')?.textContent, 'portal body');

        await setProps({ portal: false });
        assert.equal(directSurface(destination), null);
        assert.equal(directSurface(win.document.body), null);
        assert.equal(host.querySelector('section.layer'), surface);
        assert.equal(surface.hidden, false);
        assert.equal(surface.querySelector('p')?.textContent, 'portal body');

        await setProps({ portal: true, container: 'missing-target' });
        assert.equal(directSurface(win.document.body), surface);
        assert.equal(surface.hidden, false);

        await setProps({ open: false });
        assert.equal(directSurface(win.document.body), null);
        assert.equal(host.querySelector('section.layer'), surface);
        assert.equal(surface.hidden, true);
        assert.equal(surface.querySelector('p'), null);

        await setProps({ open: true, container: 'destination' });
        assert.equal(directSurface(destination), surface);
        await unmount();
        assert.equal(directSurface(destination), null);
        assert.equal(directSurface(win.document.body), null);
        assert.equal(destination.children.length, 0);
        assert.equal(win.document.querySelectorAll('section.layer').length, 0);
        assert.throws(
          () => handle.isOpen,
          (error) => error?.name === 'DisposedInstanceError' && error?.code === 'disposed'
        );
      });

      // Case B: state-driven actions across KeepAlive deactivate/reactivate epochs.
      await t.test('state-driven overlay across KeepAlive epochs', async (t) => {
        const { ViewGeometry } = require('@proto.ui/module-positioning/web');
        const originalCommit = ViewGeometry.prototype.commit;
        let commits = 0;
        ViewGeometry.prototype.commit = function (...args) {
          commits++;
          return originalCommit.apply(this, args);
        };
        t.after(() => {
          ViewGeometry.prototype.commit = originalCommit;
        });
        const { StateOverlay } = loadModule(emit(stateIr), Vue);
        const host = win.document.createElement('main');
        win.document.body.append(host);
        t.after(() => host.remove());
        let handle;
        let setVisible;
        let unmount;
        if (target === 'vue3') {
          const visible = Vue.ref(true);
          const ref = Vue.shallowRef();
          const app = Vue.createApp({
            render: () =>
              Vue.h(Vue.KeepAlive, null, () =>
                visible.value
                  ? Vue.h(StateOverlay, { ref }, () => [Vue.h('em', null, 'kept')])
                  : null
              ),
          });
          app.mount(host);
          await flush();
          handle = ref.value;
          setVisible = async (next) => {
            visible.value = next;
            await flush();
          };
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            data: () => ({ visible: true }),
            render(h) {
              return h('div', [
                h(
                  'keep-alive',
                  this.visible ? [h(StateOverlay, { ref: 'overlay' }, [h('em', 'kept')])] : []
                ),
              ]);
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          await flush();
          handle = vm.$refs.overlay.handle;
          setVisible = async (next) => {
            vm.visible = next;
            await flush();
          };
          unmount = () => {
            vm.$destroy();
            vm.$el.remove();
          };
        }
        t.after(unmount);

        if (target === 'vue3') {
          assert.equal(
            commits,
            1,
            'KeepAlive portal initial mount must commit one physical geometry frame'
          );
        }
        const initial = host.querySelector('section.layer');
        assert.ok(initial);
        assert.equal(initial.hidden, true);
        assert.equal(directSurface(win.document.body), null);

        assert.equal(handle.setOpen(true).status, 'committed');
        await flush();
        assert.equal(directSurface(win.document.body), initial);
        assert.equal(initial.hidden, false);
        assert.equal(initial.querySelector('em')?.textContent, 'kept');

        assert.equal(handle.setPortal(false).status, 'committed');
        await flush();
        assert.equal(directSurface(win.document.body), null);
        assert.equal(host.querySelector('section.layer'), initial);
        assert.equal(initial.hidden, false);

        assert.equal(handle.setPortal(true).status, 'committed');
        await flush();
        assert.equal(directSurface(win.document.body), initial);

        await setVisible(false);
        assert.equal(directSurface(win.document.body), null);
        assert.equal(handle.open, true);

        assert.equal(handle.setOpen(false).status, 'committed');
        await flush();
        assert.equal(directSurface(win.document.body), null);

        const beforeReactivate = commits;
        await setVisible(true);
        if (target === 'vue3') {
          assert.equal(
            commits - beforeReactivate,
            1,
            'KeepAlive reactivation must commit one physical geometry frame'
          );
        } else {
          assert.ok(
            commits > beforeReactivate,
            'KeepAlive reactivation must commit physical geometry'
          );
        }
        assert.equal(handle.open, false);
        assert.equal(directSurface(win.document.body), null);
        assert.equal(host.querySelector('section.layer'), initial);
        assert.equal(initial.hidden, true);

        const beforeReopen = commits;
        assert.equal(handle.setOpen(true).status, 'committed');
        await flush();
        assert.equal(
          commits - beforeReopen,
          1,
          'state update after KeepAlive reactivation must commit once'
        );
        assert.equal(directSurface(win.document.body), initial);
        assert.equal(initial.hidden, false);
        assert.equal(initial.querySelector('em')?.textContent, 'kept');

        await setVisible(false);
        assert.equal(directSurface(win.document.body), null);

        const beforeUnchangedReactivate = commits;
        await setVisible(true);
        if (target === 'vue3') {
          assert.equal(
            commits - beforeUnchangedReactivate,
            1,
            'unchanged KeepAlive reactivation must commit one physical geometry frame'
          );
        } else {
          assert.ok(
            commits > beforeUnchangedReactivate,
            'unchanged KeepAlive reactivation must commit physical geometry'
          );
        }
        assert.equal(directSurface(win.document.body), initial);
        assert.equal(initial.hidden, false);

        const beforeClose = commits;
        assert.equal(handle.setOpen(false).status, 'committed');
        await flush();
        assert.equal(
          commits - beforeClose,
          1,
          'state update after unchanged KeepAlive reactivation must commit once'
        );
        assert.equal(directSurface(win.document.body), null);
        assert.equal(host.querySelector('section.layer'), initial);
        assert.equal(initial.hidden, true);
      });

      // Case C: Context-driven open and container updates on provider change.
      await t.test('Context-driven overlay updates on provider change', async (t) => {
        const { ContextOverlay, OVERLAY_OPEN, OVERLAY_DEST } = loadModule(emit(contextIr), Vue);
        const host = win.document.createElement('main');
        const dest = win.document.createElement('div');
        dest.id = 'ctx-dest';
        win.document.body.append(host, dest);
        t.after(() => {
          host.remove();
          dest.remove();
        });
        let setContext;
        let unmount;
        if (target === 'vue3') {
          const open = Vue.ref(false);
          const container = Vue.ref('');
          const app = Vue.createApp({
            setup() {
              Vue.provide(OVERLAY_OPEN, () => open.value);
              Vue.provide(OVERLAY_DEST, () => container.value);
              return () =>
                Vue.h(ContextOverlay, null, () => [Vue.h('strong', null, 'from-context')]);
            },
          });
          app.mount(host);
          await flush();
          setContext = async (nextOpen, nextDest) => {
            open.value = nextOpen;
            container.value = nextDest;
            await flush();
          };
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            data: () => ({ open: false, container: '' }),
            provide() {
              return {
                [OVERLAY_OPEN]: () => this.open,
                [OVERLAY_DEST]: () => this.container,
              };
            },
            render(h) {
              return h(ContextOverlay, [h('strong', 'from-context')]);
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          await flush();
          setContext = async (nextOpen, nextDest) => {
            vm.open = nextOpen;
            vm.container = nextDest;
            await flush();
          };
          unmount = () => {
            vm.$destroy();
            vm.$el.remove();
          };
        }
        t.after(unmount);

        const initial = host.querySelector('section.layer');
        assert.ok(initial);
        assert.equal(initial.hidden, true);
        assert.equal(directSurface(dest), null);

        await setContext(true, 'ctx-dest');
        assert.equal(directSurface(dest), initial);
        assert.equal(initial.hidden, false);
        assert.equal(initial.querySelector('strong')?.textContent, 'from-context');

        await setContext(false, 'ctx-dest');
        assert.equal(directSurface(dest), null);
        assert.equal(host.querySelector('section.layer'), initial);
        assert.equal(initial.hidden, true);
      });

      // Case D: dynamic controlled open updates cell, projects portal, and retains value on withdrawal.
      await t.test('dynamic controlled open updates and retains on withdrawal', async (t) => {
        const { ControlledOverlay } = loadModule(emit(controlledIr), Vue);
        const host = win.document.createElement('main');
        win.document.body.append(host);
        t.after(() => host.remove());
        let handle;
        let setControlled;
        let unmount;
        if (target === 'vue3') {
          const open = Vue.ref(undefined);
          const ref = Vue.shallowRef();
          const app = Vue.createApp({
            render: () =>
              Vue.h(ControlledOverlay, { ref, open: open.value }, () => [
                Vue.h('p', null, 'ctrl-body'),
              ]),
          });
          app.mount(host);
          await flush();
          handle = ref.value;
          setControlled = async (next) => {
            open.value = next;
            await flush();
          };
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            data: () => ({ open: undefined }),
            render(h) {
              return h(ControlledOverlay, { ref: 'ctrl', props: { open: this.open } }, [
                h('p', 'ctrl-body'),
              ]);
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          await flush();
          handle = vm.$refs.ctrl.handle;
          setControlled = async (next) => {
            vm.open = next;
            await flush();
          };
          unmount = () => {
            vm.$destroy();
            vm.$el.remove();
          };
        }
        t.after(unmount);

        const initial = host.querySelector('section.layer');
        assert.ok(initial);
        assert.equal(handle.open, false);
        assert.equal(initial.hidden, true);
        assert.equal(directSurface(win.document.body), null);

        await setControlled(true);
        assert.equal(handle.open, true);
        assert.equal(directSurface(win.document.body), initial);
        assert.equal(initial.hidden, false);
        assert.equal(initial.querySelector('p')?.textContent, 'ctrl-body');

        await setControlled(undefined);
        assert.equal(handle.open, true);
        assert.equal(directSurface(win.document.body), initial);
        assert.equal(initial.hidden, false);

        await setControlled(false);
        assert.equal(handle.open, false);
        assert.equal(directSurface(win.document.body), null);
        assert.equal(host.querySelector('section.layer'), initial);
        assert.equal(initial.hidden, true);
      });

      // Case E: negative control proves the generated onUpdated/updated viewCommit hook is load-bearing.
      await t.test(
        'negative control: dropping viewCommit project stalls prop updates',
        async (t) => {
          const generated = emit(propIr);
          let seen = 0;
          const mutated = generated.replace(/\$overlay\.project\(\);/g, (match) => {
            seen += 1;
            return seen === 1 ? '/* dropped viewCommit project */' : match;
          });
          assert.equal(seen, 1, `${target} should emit the viewCommit project call`);

          const { OverlayProbe } = loadModule(mutated, Vue);
          const host = win.document.createElement('main');
          win.document.body.append(host);
          t.after(() => host.remove());
          let setOpen;
          let unmount;
          if (target === 'vue3') {
            const open = Vue.ref(false);
            const app = Vue.createApp({
              render: () =>
                Vue.h(OverlayProbe, { open: open.value, portal: true }, () => [
                  Vue.h('p', null, 'stalled'),
                ]),
            });
            app.mount(host);
            await flush();
            setOpen = async (next) => {
              open.value = next;
              await flush();
            };
            unmount = () => app.unmount();
          } else {
            const vm = new Vue({
              data: () => ({ open: false }),
              render(h) {
                return h(OverlayProbe, { props: { open: this.open, portal: true } }, [
                  h('p', 'stalled'),
                ]);
              },
            }).$mount(host.appendChild(win.document.createElement('div')));
            await flush();
            setOpen = async (next) => {
              vm.open = next;
              await flush();
            };
            unmount = () => {
              vm.$destroy();
              vm.$el.remove();
            };
          }
          t.after(unmount);

          const initial = host.querySelector('section.layer');
          assert.ok(initial);
          assert.equal(initial.hidden, true);
          assert.equal(directSurface(win.document.body), null);

          await setOpen(true);
          assert.equal(directSurface(win.document.body), null);
          assert.equal(host.querySelector('section.layer'), initial);
          assert.equal(initial.hidden, true);
        }
      );
    });
  }
});
