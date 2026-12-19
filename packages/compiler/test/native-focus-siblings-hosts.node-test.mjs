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
const source = `import { asAccessible, asControlLabel, asFocusable, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ name: 'focus-siblings', setup(def) {
    const focus = asFocusable();
    asAccessible();
    asControlLabel();
    return (view) => view.el('div', {}, [view.get(focus.focused) ? 'focused' : 'idle']);
  } });`;
const disabledSource = `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ name: 'focus-disabled', setup(def) {
    const focus = asFocusable();
    const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    focus.configure({ disabled: props.disabled });
    return (view) => view.el('div', {}, [view.get(focus.focused) ? 'focused' : 'idle']);
  } });`;

function component(programSource = source, publicName = 'FocusSiblings') {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: programSource },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function traceFocus({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, nextTick, Vue } = window.consumer;
  const FocusSiblings = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  let root;
  let app;
  let vm;
  let dispose;
  let settle = () => Promise.resolve();
  if (target === 'react') {
    root = createRoot(host);
    flushSync(() => root.render(createElement(FocusSiblings)));
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue2') {
    vm = new Vue({ render: (h) => h(FocusSiblings) }).$mount(
      host.appendChild(document.createElement('div'))
    );
    settle = () => Vue.nextTick();
    dispose = () => {
      vm.$destroy();
      vm.$el.remove();
    };
  } else {
    app = createApp(FocusSiblings);
    app.mount(host);
    settle = nextTick;
    dispose = () => app.unmount();
  }
  const settleDom = async () => {
    await settle();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  };
  await settleDom();
  const element = host.firstElementChild;
  const snap = () => [element.tabIndex, element.textContent];
  const steps = [snap()];
  element.focus();
  await settleDom();
  steps.push(snap());
  element.blur();
  await settleDom();
  steps.push(snap());
  dispose();
  await settle();
  host.remove();
  return steps;
}

async function traceDisabledFocus({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, nextTick, Vue } = window.consumer;
  const FocusDisabled = window.consumer[name];
  const out = [];
  for (const disabled of [true, false]) {
    const host = document.body.appendChild(document.createElement('main'));
    let dispose;
    let settle = () => Promise.resolve();
    if (target === 'react') {
      const root = createRoot(host);
      flushSync(() => root.render(createElement(FocusDisabled, { disabled })));
      dispose = () => flushSync(() => root.unmount());
    } else if (target === 'vue2') {
      const vm = new Vue({
        render: (h) => h(FocusDisabled, { props: { disabled } }),
      }).$mount(host.appendChild(document.createElement('div')));
      settle = () => Vue.nextTick();
      dispose = () => {
        vm.$destroy();
        vm.$el.remove();
      };
    } else {
      const app = createApp(FocusDisabled, { disabled });
      app.mount(host);
      settle = nextTick;
      dispose = () => app.unmount();
    }
    await settle();
    const element = host.firstElementChild;
    element.focus();
    await settle();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    out.push([element.tabIndex, element.textContent]);
    dispose();
    await settle();
    host.remove();
  }
  return out;
}

test('focus composes with callback-free accessible and label siblings on every native Web host', async (t) => {
  const ir = component();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const authored = emitters[target](ir);
      assert.doesNotMatch(authored, /\bbindInputView\b/, target);
      typecheckNativeModule([authored], target);
      assert.deepEqual(
        await inputTraces(browser, target, 'FocusSiblings', { authored }, traceFocus),
        {
          authored: [
            [0, 'idle'],
            [0, 'focused'],
            [0, 'idle'],
          ],
        }
      );
    });
});

test('focus eligibility input blocks focus publication when disabled on every native Web host', async (t) => {
  const ir = component(disabledSource, 'FocusDisabled');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const authored = emitters[target](ir);
      assert.doesNotMatch(authored, /\bbindInputView\b/, target);
      typecheckNativeModule([authored], target);
      assert.deepEqual(
        await inputTraces(browser, target, 'FocusDisabled', { authored }, traceDisabledFocus),
        {
          authored: [
            [0, 'idle'],
            [0, 'focused'],
          ],
        }
      );
    });
});
