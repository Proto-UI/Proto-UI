import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { authoredTransitionSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('Vue 3 retires owned tasks when Suspense replaces a pending authored Transition', async () => {
  const window = new Window();
  const globals = ['window', 'document', 'Element', 'SVGElement'];
  const descriptors = globals.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  for (const name of globals) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  }
  let app;
  try {
    const Vue = await import('vue');
    const authored = authoredTransitionSource();
    assert.equal(authored.status, 'produced', JSON.stringify(authored.diagnostics));
    const { outputText } = ts.transpileModule(
      emitVue3(authored.component, {
        bindings: {
          'fixture.transition-timer': { module: './timer', export: 'waitTransitionTimer' },
        },
      }),
      { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }
    );
    const timers = [];
    const timer = (generation, _kind, signal) =>
      new Promise((resolve) => {
        // The test controls late completion independently of the abort signal.
        timers.push({ generation, signal, resolve });
      });
    const module = { exports: {} };
    const load = (name) =>
      name === 'vue' ? Vue : name === './timer' ? { waitTransitionTimer: timer } : require(name);
    new Function('require', 'module', 'exports', outputText)(load, module, module.exports);
    const { AuthoringTransition } = module.exports;

    const branch = Vue.shallowRef('first');
    const handles = new Map();
    const removed = [];
    const gates = new Map();
    const Gate = Vue.defineComponent({
      props: { branch: String },
      setup(props) {
        return new Promise((resolve) =>
          gates.set(props.branch, () => resolve(() => Vue.h('span', 'ready')))
        );
      },
    });
    const host = window.document.createElement('main');
    window.document.body.append(host);
    app = Vue.createApp({
      render() {
        const key = branch.value;
        return Vue.h(Vue.Suspense, null, {
          default: () =>
            Vue.h('section', { key }, [
              Vue.h(AuthoringTransition, {
                ref(handle) {
                  if (handle) handles.set(key, handle);
                  else removed.push(key);
                },
              }),
              Vue.h(Gate, { branch: key }),
            ]),
          fallback: () => Vue.h('p', 'Waiting'),
        });
      },
    });
    app.mount(host);
    await flush();
    assert.equal(host.textContent, 'Waiting');
    const first = handles.get('first');
    assert.equal(first.enter().status, 'committed');
    const firstTimer = timers[0];

    branch.value = 'replacement';
    await flush();
    assert.deepEqual(removed, ['first']);
    assert.deepEqual(firstTimer.signal.reason, { status: 'owner-ended' });
    assert.equal(first.enter().status, 'disposed');
    assert.throws(() => first.phase, { code: 'disposed' });

    const current = handles.get('replacement');
    assert.equal(current.enter().status, 'committed');
    assert.equal(timers[1].generation, firstTimer.generation);
    firstTimer.resolve('late result');
    await flush();
    assert.throws(() => first.phase, { code: 'disposed' });
    assert.equal(current.phase, 'entering');
    timers[1].resolve('current result');
    gates.get('replacement')();
    await flush();
    assert.equal(host.textContent, 'enteredready');

    assert.equal(current.enter().status, 'committed');
    app.unmount();
    app = undefined;
    assert.deepEqual(timers[2].signal.reason, { status: 'owner-ended' });
    assert.throws(() => current.phase, { code: 'disposed' });
    assert.equal(host.textContent, '');
  } finally {
    app?.unmount();
    await window.happyDOM.close();
    globals.forEach((name, index) => {
      if (descriptors[index]) Object.defineProperty(globalThis, name, descriptors[index]);
      else delete globalThis[name];
    });
  }
});
