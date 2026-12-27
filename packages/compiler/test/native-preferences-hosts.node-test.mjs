import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitters, inputTraces, nativeInputTargets } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);
const source = `import { definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'preference-view', setup(def) {
    const contrast = def.meta.preference('preference.contrast');
    return (view) => view.el('section', {}, [view.get(contrast)]);
  } });`;

function component() {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'PreferenceView' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function tracePreferences({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, nextTick, Vue } = window.consumer;
  const PreferenceView = window.consumer[name];
  let value = 'no-preference';
  let invalidate = null;
  let subscribes = 0;
  let unsubscribes = 0;
  let subscribedKeys = null;
  const source = {
    get(key) {
      return key === 'preference.contrast' ? value : 'unknown';
    },
    subscribe(keys, callback) {
      subscribes++;
      subscribedKeys = [...keys];
      invalidate = callback;
      return () => {
        unsubscribes++;
        if (invalidate === callback) invalidate = null;
      };
    },
  };
  const host = document.body.appendChild(document.createElement('main'));
  let root;
  let app;
  let vm;
  let dispose;
  let settle = () => Promise.resolve();
  if (target === 'react') {
    root = createRoot(host);
    flushSync(() => root.render(createElement(PreferenceView, { preferenceSource: source })));
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue2') {
    vm = new Vue({
      render: (h) => h(PreferenceView, { props: { preferenceSource: source } }),
    }).$mount(host.appendChild(document.createElement('div')));
    settle = () => Vue.nextTick();
    dispose = () => {
      vm.$destroy();
      vm.$el.remove();
    };
  } else {
    app = createApp(PreferenceView, { preferenceSource: source });
    app.mount(host);
    settle = nextTick;
    dispose = () => app.unmount();
  }
  const settleDom = async () => {
    await settle();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  };
  await settleDom();
  const steps = [host.textContent];
  value = 'more';
  if (target === 'react') flushSync(() => invalidate());
  else invalidate();
  await settleDom();
  steps.push(host.textContent);
  dispose();
  await settle();
  steps.push(unsubscribes);
  host.remove();
  return { steps, subscribes, subscribedKeys };
}

test('view-only preference publishers update and release subscriptions in every native Web host', async (t) => {
  const ir = component();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const authored = emitters[target](ir);
      assert.doesNotMatch(authored, /\bbindInputView\b/, target);
      typecheckNativeModule([authored], target);
      assert.deepEqual(
        await inputTraces(browser, target, 'PreferenceView', { authored }, tracePreferences),
        {
          authored: {
            steps: ['no-preference', 'more', 1],
            subscribes: 1,
            subscribedKeys: ['preference.contrast'],
          },
        }
      );
    });
});
