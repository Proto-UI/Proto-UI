// Native Web Components lowering for preferences, focus, and scroll capabilities.
// Verifies no-legacy traps, strict TypeScript checking, host-name checks, and
// happy-dom runtime behavior (subscription lifecycle, move preservation, focus
// commands/eligibility, scroll geometry commits, anchor preservation, and teardown).
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);

const traitsEntry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const traitsProject = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);
const presentationFixture = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);
const presentationEntry = fileURLToPath(presentationFixture);
const presentationProject = fileURLToPath(
  new URL('./fixtures/authoring-presentation/tsconfig.json', import.meta.url)
);

function produce(entry, project, source, publicName) {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const preferenceSource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'wc-preference-probe',
  setup(def) {
    const contrast = def.meta.preference('preference.contrast');
    def.expose.state('contrast', contrast);
    return (view) => view.el('section', {}, [view.get(contrast)]);
  },
});
`;

const focusCommandSource = `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'wc-focus-probe',
  setup(def) {
    const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    const focus = asFocusable();
    focus.configure({ disabled: props.disabled });
    def.expose.state('focused', focus.focused);
    def.expose.method('focusSelf', focus.focusSelf);
    return (view) => view.el('div', {}, [view.get(focus.focused) ? 'focused' : 'idle']);
  },
});
`;

const verticalScrollSource = `import {
  definePrototype,
  tw,
  type ScrollSample,
} from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'wc-scroll-probe',
  setup(def) {
    const props = def.props.define({
      position: { type: 'number', default: 0 },
    });
    const lastRevision = def.state.define<number>('lastRevision', { initialize: () => -1 });
    const lastPosition = def.state.define<number>('lastPosition', { initialize: () => -1 });
    const sampled = def.expose.event<ScrollSample>('sampled');
    def.view.scroll({
      mode: 'vertical',
      preserveAnchor: true,
      position: props.position,
      onSample: def.action<[ScrollSample], void>('record', (run, sample) => {
        run.set(lastRevision, sample.revision);
        run.set(lastPosition, sample.position);
        run.emit(sampled, sample);
      }),
    });
    def.expose.state('lastRevision', lastRevision);
    def.expose.state('lastPosition', lastPosition);
    return (view) => view.el('section', { style: tw('scroll-root') }, [view.slot()]);
  },
});
`;

function loadModule(sourceText) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(require, module, module.exports);
  return module.exports;
}

function installDom(t) {
  const win = new Window({ url: 'http://localhost/' });
  const rawCreateElement = win.document.createElement.bind(win.document);
  win.document.createElement = (tagName, options) => {
    const el = rawCreateElement(tagName, options);
    if (String(tagName).toLowerCase() === 'section') {
      let top = 0;
      let left = 0;
      Object.defineProperties(el, {
        scrollTop: {
          configurable: true,
          get: () => top,
          set: (value) => {
            top = Number(value) || 0;
          },
        },
        scrollLeft: {
          configurable: true,
          get: () => left,
          set: (value) => {
            left = Number(value) || 0;
          },
        },
        clientHeight: { configurable: true, get: () => 60 },
        scrollHeight: {
          configurable: true,
          get: () => Math.max(60, el.children.length * 24),
        },
        clientWidth: { configurable: true, get: () => 160 },
        scrollWidth: {
          configurable: true,
          get: () => Math.max(160, el.children.length * 32),
        },
        getClientRects: {
          configurable: true,
          value: () => (el.style.display === 'none' ? [] : [{ width: 160, height: 60 }]),
        },
        getBoundingClientRect: {
          configurable: true,
          value: () => ({
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: 160,
            bottom: 60,
            width: 160,
            height: 60,
          }),
        },
      });
    }
    return el;
  };
  const globals = [
    ['window', win],
    ['document', win.document],
    ['customElements', win.customElements],
    ['Node', win.Node],
    ['Element', win.Element],
    ['HTMLElement', win.HTMLElement],
    ['SVGElement', win.SVGElement],
    ['Event', win.Event],
    ['CustomEvent', win.CustomEvent],
    ['FocusEvent', win.FocusEvent],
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

const flush = async () => {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

test('preferences, focus, and scroll lower natively on Web Components without legacy fallback', async (t) => {
  const legacy = new URL('../src/emit/web-components.ts', import.meta.url).href;
  const target = new URL('../src/targets/web-components.ts', import.meta.url).href;
  let targetWired = false;
  const shim =
    'data:text/javascript,' +
    encodeURIComponent(`
    export let calls = 0;
    export function emitWebComponentsModule() {
      calls++;
      throw new Error('unexpected legacy Web Components emission');
    }
  `);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (result.url === legacy) {
        if (context.parentURL === target) targetWired = true;
        return { url: shim, shortCircuit: true };
      }
      return result;
    },
  });
  t.after(() => hooks.deregister());

  const trap = await import(legacy);
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  assert.equal(targetWired, false, 'Web Components target has no runtime legacy import');

  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('Unexpected legacy CodeWriter emission');
    });
  }

  const { supportsWebComponentsLocal } = await import('../src/hosts/web-components.ts');
  const prefIr = produce(traitsEntry, traitsProject, preferenceSource, 'WcPreferenceProbe');
  const focusIr = produce(traitsEntry, traitsProject, focusCommandSource, 'WcFocusProbe');
  const scrollIr = produce(
    presentationEntry,
    presentationProject,
    verticalScrollSource,
    'WcScrollProbe'
  );
  const anchoredResult = authoredSource(presentationFixture, 'Anchored', 'Anchored');
  assert.equal(anchoredResult.status, 'produced', JSON.stringify(anchoredResult.diagnostics));
  const anchoredIr = anchoredResult.component;

  const emitted = [];
  for (const ir of [prefIr, focusIr, scrollIr, anchoredIr]) {
    assert.equal(
      supportsWebComponentsLocal(analyzeComponent(ir, 'web-components')),
      true,
      `${ir.name} should be admitted natively`
    );
    const code = emitWebComponents(ir);
    assert.doesNotMatch(code, /\bbindInputView\b/, `${ir.name} must not use legacy bindInputView`);
    emitted.push(code);
  }
  assert.equal(trap.calls, 0, 'admitted capabilities must not reach legacy emission');
  typecheckNativeModule(emitted, 'web-components');

  // Focus command names colliding with HTMLElement members are rejected cleanly.
  const collidingFocus = structuredClone(focusIr);
  collidingFocus.capabilities.find((cap) => cap.kind === 'focus').meta.command = 'focus';
  assert.throws(
    () => emitWebComponents(collidingFocus),
    (error) => error instanceof ComponentIRDiagnostic && error.code === 'host-name'
  );
  assert.equal(trap.calls, 0);

  // Runtime execution in happy-dom: preferences, focus, scroll, move preservation, and retirement.
  const win = installDom(t);
  const { WcPreferenceProbe } = loadModule(emitted[0]);
  const { WcFocusProbe } = loadModule(emitted[1]);
  const { WcScrollProbe } = loadModule(emitted[2]);
  const { Anchored } = loadModule(emitted[3]);
  win.customElements.define('wc-pref-probe', WcPreferenceProbe);
  win.customElements.define('wc-focus-probe', WcFocusProbe);
  win.customElements.define('wc-scroll-probe', WcScrollProbe);
  win.customElements.define('wc-anchored-probe', Anchored);

  const host = win.document.createElement('main');
  const aside = win.document.createElement('aside');
  win.document.body.append(host, aside);

  // 1. Preferences: subscribe once, update live, survive DOM move, unsubscribe on retirement.
  {
    let contrastValue = 'no-preference';
    let notify = null;
    let subscribes = 0;
    let unsubscribes = 0;
    const source = {
      get: (key) => (key === 'preference.contrast' ? contrastValue : 'unknown'),
      subscribe: (_keys, cb) => {
        subscribes++;
        notify = cb;
        return () => {
          unsubscribes++;
          if (notify === cb) notify = null;
        };
      },
    };
    const el = win.document.createElement('wc-pref-probe');
    el.preferenceSource = source;
    host.append(el);
    await flush();
    assert.equal(el.contrast, 'no-preference');
    assert.equal(el.textContent, 'no-preference');
    assert.equal(subscribes, 1);

    contrastValue = 'more';
    notify();
    await flush();
    assert.equal(el.contrast, 'more');
    assert.equal(el.textContent, 'more');

    aside.append(el);
    host.append(el);
    await flush();
    assert.equal(subscribes, 1, 'DOM move must not resubscribe preferences');
    assert.equal(unsubscribes, 0, 'DOM move must not unsubscribe preferences');

    el.remove();
    await flush();
    assert.equal(unsubscribes, 1, 'retirement must unsubscribe preferences');
    assert.throws(
      () => el.contrast,
      (err) => err?.name === 'DisposedInstanceError'
    );
  }

  // 2. Focus: command focuses root, disabled toggles tabindex and blocks focus, move preserves epoch.
  {
    const el = win.document.createElement('wc-focus-probe');
    host.append(el);
    await flush();
    const root = el.firstElementChild;
    assert.equal(root.getAttribute('tabindex'), '0');
    assert.equal(el.focused, false);

    el.focusSelf();
    await flush();
    assert.equal(win.document.activeElement, root);
    assert.equal(el.focused, true);
    assert.equal(el.textContent, 'focused');

    aside.append(el);
    host.append(el);
    await flush();
    assert.equal(el.firstElementChild, root);

    el.disabled = true;
    await flush();
    assert.equal(root.getAttribute('tabindex'), '-1');

    el.remove();
    await flush();
    assert.throws(
      () => el.focused,
      (err) => err?.name === 'DisposedInstanceError'
    );
  }

  // 3. Scroll: initial sample, prop position update, user scroll, move keeps generation, teardown cleans styles.
  {
    const el = win.document.createElement('wc-scroll-probe');
    for (let i = 0; i < 10; i++) {
      const item = win.document.createElement('div');
      item.textContent = String(i);
      el.append(item);
    }
    const events = [];
    el.addEventListener('sampled', (e) => events.push(e.detail));
    host.append(el);
    await flush();

    const root = el.firstElementChild;
    assert.equal(root.style.getPropertyValue('overflow-y'), 'auto');
    assert.equal(root.style.getPropertyValue('overflow-anchor'), 'none');
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], {
      generation: 1,
      revision: 0,
      position: 0,
      viewportRatio: 0.25,
      atStart: true,
      atEnd: false,
    });
    assert.equal(el.lastRevision, 0);
    assert.equal(el.lastPosition, 0);

    el.position = 0.5;
    await flush();
    assert.equal(root.scrollTop, 90);
    assert.deepEqual(events.at(-1), {
      generation: 1,
      revision: 1,
      position: 0.5,
      viewportRatio: 0.25,
      atStart: false,
      atEnd: false,
    });

    root.scrollTop = 180;
    root.dispatchEvent(new win.Event('scroll'));
    assert.deepEqual(events.at(-1), {
      generation: 1,
      revision: 1,
      position: 1,
      viewportRatio: 0.25,
      atStart: false,
      atEnd: true,
    });

    aside.append(el);
    host.append(el);
    await flush();
    assert.equal(events.at(-1).generation, 1, 'DOM move must keep scroll generation');
    assert.equal(root.style.getPropertyValue('overflow-y'), 'auto');

    const beforeRemove = events.length;
    el.remove();
    await flush();
    assert.equal(root.style.getPropertyValue('overflow-y'), '');
    assert.equal(root.style.getPropertyValue('overflow-anchor'), '');
    root.scrollTop = 0;
    root.dispatchEvent(new win.Event('scroll'));
    assert.equal(events.length, beforeRemove);
    assert.throws(
      () => el.lastRevision,
      (err) => err?.name === 'DisposedInstanceError'
    );
  }

  // 4. Anchored scroll preserves scrollTop when light-DOM slot items prepend.
  {
    const el = win.document.createElement('wc-anchored-probe');
    for (let i = 0; i < 10; i++) {
      const item = win.document.createElement('div');
      item.textContent = String(i);
      el.append(item);
    }
    host.append(el);
    await flush();
    const root = el.firstElementChild;
    root.scrollTop = 40;
    const a = win.document.createElement('div');
    const b = win.document.createElement('div');
    a.textContent = 'a';
    b.textContent = 'b';
    el.prepend(a, b);
    await flush();
    assert.equal(root.scrollTop, 88);
    el.remove();
    await flush();
  }
});
