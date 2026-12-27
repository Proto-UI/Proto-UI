import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const fixture = new URL('./fixtures/authoring-feedback/feedback.proto.ts.txt', import.meta.url);

function region(focusEntry, extra = '') {
  const file = fileURLToPath(fixture);
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(new URL('tsconfig.json', fixture)),
      sourceOverrides: {
        [file]: `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
          export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'entry-region', setup(def) {
            const props = def.props.define({ off: { type: 'boolean', default: false } });
            def.view.focusEntry(${focusEntry});
            ${extra}
            return view => view.el('div', {}, [view.slot()]);
          } });`,
      },
    }),
    { fileName: file, publicName: 'EntryRegion' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

/** The region's tabindex as its content, its focus and its `off` input change. */
async function traceRegion({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, h, ref, Vue } = window.consumer;
  const Region = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  let setOff;
  let dispose;
  if (target === 'react') {
    const root = createRoot(host);
    setOff = (off) => flushSync(() => root.render(createElement(Region, { off })));
    setOff(false);
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue2') {
    const vm = new Vue({
      data: { off: false },
      render(create) {
        return create(Region, { props: { off: this.off } });
      },
    }).$mount(host.appendChild(document.createElement('div')));
    setOff = (off) => (vm.off = off);
    dispose = () => vm.$destroy();
  } else if (target === 'vue3') {
    const off = ref(false);
    const app = createApp({ render: () => h(Region, { off: off.value }) });
    app.mount(host);
    setOff = (next) => (off.value = next);
    dispose = () => app.unmount();
  } else {
    customElements.define(`entry-${name}`, Region);
    const element = host.appendChild(document.createElement(`entry-${name}`));
    setOff = (off) => element.setProps({ off });
    dispose = () => element.remove();
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const steps = {};
  const step = async (label) => {
    await settle();
    steps[label] = root.getAttribute('tabindex');
  };
  await settle();
  // The region is an empty root, so its custom element is the region.
  const root = target === 'web-components' ? host.firstChild : host.querySelector('div');
  const button = document.createElement('button');
  await step('empty');
  root.append(button);
  await step('button inside');
  button.disabled = true;
  await step('button disabled');
  setOff(true);
  await step('entry disabled');
  setOff(false);
  await step('entry enabled');
  root.focus();
  button.disabled = false;
  await step('button enabled while the region has focus');
  button.focus();
  await step('focus moved inside');
  dispose();
  button.remove();
  await step('retired');
  host.remove();
  return steps;
}

test('a focus entry region is a tab stop only while nothing inside it is', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const descend = region(`{ strategy: 'descendant-first', fallback: 'self', disabled: props.off }`);
  const none = region(`{ strategy: 'descendant-first', fallback: 'none' }`);
  const self = region('{}');
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const modules = {
        descend: emitters[target](descend),
        none: emitters[target](none),
        self: emitters[target](self),
      };
      for (const code of Object.values(modules)) typecheckNativeModule(code, target);
      const always = (value) => ({
        empty: value,
        'button inside': value,
        'button disabled': value,
        'entry disabled': value,
        'entry enabled': value,
        'button enabled while the region has focus': value,
        'focus moved inside': value,
        retired: null,
      });
      assert.deepEqual(await inputTraces(browser, target, 'EntryRegion', modules, traceRegion), {
        descend: {
          empty: '0',
          'button inside': null,
          'button disabled': '0',
          'entry disabled': null,
          'entry enabled': '0',
          'button enabled while the region has focus': '0',
          'focus moved inside': null,
          retired: null,
        },
        none: always(null),
        self: always('0'),
      });
    });
});

test('a focus entry region that is already a tab stop is rejected', () => {
  const both = region('{}', 'asFocusable();');
  for (const target of Object.keys(emitters))
    assert.throws(() => emitters[target](both), /focusEntry on a root that is already a tab stop/);
});
