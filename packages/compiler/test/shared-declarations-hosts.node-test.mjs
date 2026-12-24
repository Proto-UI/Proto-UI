import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReactDeclaration } from '@proto.ui/compiler/targets/react';
import { emitVue2Declaration } from '@proto.ui/compiler/targets/vue2';
import { emitVue3Declaration } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponentsDeclaration } from '@proto.ui/compiler/targets/web-components';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const declarationEmitters = {
  react: emitReactDeclaration,
  vue2: emitVue2Declaration,
  vue3: emitVue3Declaration,
  'web-components': emitWebComponentsDeclaration,
};

function produce(part, publicName) {
  const fileName = `${repository}packages/prototypes/base/src/${part}.proto.ts`;
  const result = produceComponentIR(
    createProtoProgram({ rootNames: [fileName], project: `${repository}tsconfig.json` }),
    { fileName, publicName }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result;
}

const PARTS = {
  SwitchRoot: produce('switch/root', 'SwitchRoot'),
  SwitchThumb: produce('switch/thumb', 'SwitchThumb'),
  TabsRoot: produce('tabs/root', 'TabsRoot'),
  TabsList: produce('tabs/list', 'TabsList'),
  TabsTrigger: produce('tabs/trigger', 'TabsTrigger'),
};

/** Print each part as its own module, with one more module for each declaration they share. */
function compile(target, names) {
  const imports = {};
  for (const name of names) {
    const { component, declarations } = PARTS[name];
    const shared = new Map();
    for (const [id, site] of declarations) {
      const text = declarationEmitters[target](component, id);
      // Every part has to print the same module for one declaration.
      assert.equal(imports[site.name] ?? text, text);
      imports[site.name] = text;
      shared.set(id, `generated:${site.name}`);
    }
    imports[name] = emitters[target](component, { shared });
  }
  const files = Object.keys(imports);
  typecheckNativeModule(
    files.map((file) =>
      files.reduce(
        (text, name, i) =>
          text.replaceAll(`"generated:${name}"`, `"./native-${target}-${i}.generated"`),
        imports[file]
      )
    ),
    target
  );
  const parts = names.map((name) => `export { ${name} } from 'generated:${name}';`).join('\n');
  return { modules: { parts }, imports };
}

async function trace({ target }) {
  const consumer = window.consumer;
  const { createElement, createRoot, flushSync, createApp, h, Vue } = consumer;
  /** Mount `[part, inputs, ...children]`. */
  const mount = async (tree) => {
    const host = document.body.appendChild(document.createElement('main'));
    if (target === 'react') {
      const make = ([part, inputs, ...children]) =>
        createElement(consumer[part], inputs, ...children.map(make));
      flushSync(() => createRoot(host).render(make(tree)));
    } else if (target === 'vue3') {
      const make = ([part, inputs, ...children]) =>
        h(consumer[part], inputs, () => children.map(make));
      createApp({ render: () => make(tree) }).mount(host);
    } else if (target === 'vue2') {
      new Vue({
        render(create) {
          const make = ([part, props, ...children]) =>
            create(consumer[part], { props }, children.map(make));
          return make(tree);
        },
      }).$mount(host.appendChild(document.createElement('div')));
    } else {
      const make = ([part, inputs, ...children]) => {
        const name = part.replace(/(?!^)[A-Z]/g, '-$&').toLowerCase();
        if (!customElements.get(name)) customElements.define(name, consumer[part]);
        const element = Object.assign(document.createElement(name), inputs);
        element.append(...children.map(make));
        return element;
      };
      host.append(make(tree));
    }
    await settle();
    return host;
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  const gesture = async (element, points) => {
    element.setPointerCapture = element.releasePointerCapture = () => {};
    element.hasPointerCapture = () => false;
    const types = ['pointerdown', ...points.slice(1).map(() => 'pointermove'), 'pointerup'];
    for (const [index, type] of types.entries()) {
      const [clientX, clientY] = points[Math.min(index, points.length - 1)];
      const init = { clientX, clientY, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      element.dispatchEvent(new PointerEvent(type, { ...init, bubbles: true, composed: true }));
    }
    await settle();
  };
  const steps = {};
  const tabs = await mount([
    'TabsRoot',
    { defaultValue: 'a' },
    ['TabsList', {}, ['TabsTrigger', { value: 'a' }], ['TabsTrigger', { value: 'b' }]],
  ]);
  const selected = () =>
    [...tabs.querySelectorAll('[role=tab]')].map((tab) => tab.ariaSelected).join();
  steps.tabs = selected();
  await gesture(tabs.querySelectorAll('[role=tab]')[1], [[1, 1]]);
  steps['second tab pressed'] = selected();
  if (consumer.SwitchRoot) {
    const host = await mount(['SwitchRoot', { draggable: true }, ['SwitchThumb', {}]]);
    const root = host.querySelector('[role=switch]');
    const box = { display: 'block', boxSizing: 'border-box', padding: 0, border: 0 };
    Object.assign(root.style, box, { position: 'fixed', left: 0, top: 0, width: '100px' });
    Object.assign(root.firstElementChild.style, box, { width: '20px', height: '20px' });
    await settle();
    steps.switch = root.ariaChecked;
    await gesture(root, [
      [10, 10],
      [30, 10],
      [80, 10],
    ]);
    steps['thumb dragged'] = root.ariaChecked;
    await gesture(root, [[10, 10]]);
    steps['switch pressed'] = root.ariaChecked;
  }
  return steps;
}

test('parts compiled into separate modules share their Context and anatomy family', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const expected = { tabs: 'true,false', 'second tab pressed': 'false,true' };
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      // Web Components rejects the Switch root: its input `draggable` is an element property.
      const dragged = target !== 'web-components';
      const names = Object.keys(PARTS).filter((name) => dragged || name.startsWith('Tabs'));
      const { modules, imports } = compile(target, names);
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: {
          ...expected,
          ...(dragged && { switch: 'false', 'thumb dragged': 'true', 'switch pressed': 'false' }),
        },
      });
    });
});
