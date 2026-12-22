import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters, inputTraces, nativeInputTargets } from './fixtures/input-consumer.mjs';
import { reversedStyleRuleSource, styleRuleSource } from './fixtures/style-rule-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

/** Root classes of a plain and a `strong` instance: initially, pressed, and pressed again. */
async function traceRules({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, nextTick, Vue } = window.consumer;
  const StyleRules = window.consumer[name];
  const out = {};
  for (const [label, props] of [
    ['plain', {}],
    ['strong', { strong: true }],
  ]) {
    const host = document.body.appendChild(document.createElement('main'));
    let dispose;
    let settle = () => {};
    if (target === 'react') {
      const root = createRoot(host);
      flushSync(() => root.render(createElement(StyleRules, props)));
      dispose = () => flushSync(() => root.unmount());
    } else if (target === 'vue2') {
      const vm = new Vue({ render: (h) => h(StyleRules, { props }) }).$mount(
        host.appendChild(document.createElement('div'))
      );
      settle = () => Vue.nextTick();
      dispose = () => vm.$destroy();
    } else {
      const app = createApp(StyleRules, props);
      app.mount(host);
      settle = nextTick;
      dispose = () => app.unmount();
    }
    const button = host.querySelector('button');
    const classes = () => [...button.classList].sort().join(' ');
    const steps = [classes()];
    for (let press = 0; press < 2; press++) {
      target === 'react' ? flushSync(() => button.click()) : button.click();
      await settle();
      steps.push(classes());
    }
    out[label] = steps;
    dispose();
    host.remove();
  }
  return out;
}

test('a preferences capability beside a style rule fails closed in every native host', () => {
  const overlay = new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url);
  const { component } = authoredSource(overlay, 'Search', 'Search');
  const [rule] = component.capabilities;
  assert.equal(rule.kind, 'style-rule');
  const preferences = { kind: 'preferences', inputs: [], source: rule.source };
  const mixed = { ...component, capabilities: [...component.capabilities, preferences] };
  for (const target of nativeInputTargets) {
    assert.doesNotThrow(() => emitters[target](component), target);
    assert.throws(() => emitters[target](mixed), /does not lower this component/, target);
  }
});

test('root style rules merge by group in authored order and withdraw in every native host', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const authored = emitters[target](styleRuleSource());
      const modules = {
        authored,
        reversed: emitters[target](reversedStyleRuleSource()),
        // Control: the same module with the group merge replaced by concatenation.
        concatenated: authored.replace(
          /\bmergeTwTokensV0\(/,
          '((tokens: readonly string[]) => ({ tokens }))('
        ),
      };
      assert.notEqual(modules.concatenated, authored);
      typecheckNativeModule([authored, modules.reversed], target);
      assert.deepEqual(await inputTraces(browser, target, 'StyleRules', modules, traceRules), {
        authored: {
          plain: ['base p-2', 'base on p-4', 'base p-2'],
          strong: ['base p-8', 'base on p-8', 'base p-8'],
        },
        reversed: {
          plain: ['base p-2', 'base on p-4', 'base p-2'],
          strong: ['base p-8', 'base on p-4', 'base p-8'],
        },
        concatenated: {
          plain: ['base p-2', 'base on p-2 p-4', 'base p-2'],
          strong: ['base p-2 p-8', 'base on p-2 p-4 p-8', 'base p-2 p-8'],
        },
      });
    });
});
