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
    const classes = () => [...button.classList].join(' ');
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

test('boolean state handles lower to a readable style condition', () => {
  const component = styleRuleSource(["def.rule({ when: active, style: tw('hidden') });"]);
  assert.equal(component.capabilities[0].kind, 'style-rule');
  for (const target of nativeInputTargets) {
    assert.doesNotThrow(() => emitters[target](component), target);
  }
});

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
  // Both equalities match on press. Dividing by the two zeros must still select opposite guards.
  const signedZero = styleRuleSource([
    "def.rule({ when: read => (read.get(active) ? 0 : 1) === 0, style: tw('p-4 on') });",
    "def.rule({ when: read => (read.get(active) ? 0 : 1) === -0, style: tw('p-8') });",
    "def.rule({ when: read => (read.get(props.strong) ? 1 : -1) / 0 > 0, style: tw('strong') });",
    "def.rule({ when: read => (read.get(props.strong) ? 1 : -1) / -0 > 0, style: tw('plain') });",
  ]);
  const factored = styleRuleSource([
    `def.rule({ when: () => true, style: tw("p-3 first") });`,
    `def.rule({ when: () => false, style: tw("p-9 skipped") });`,
    `def.rule({ when: () => true, style: tw("p-4 second") });`,
    `def.rule({ when: read => read.get(active) && read.get(props.strong), style: tw("font-normal both") });`,
    `def.rule({ when: read => read.get(props.strong) && read.get(active), style: tw("later") });`,
    `def.rule({ when: read => read.get(props.strong), style: tw("strong") });`,
    `def.rule({ when: read => !read.get(active), style: tw("font-medium") });`,
    `def.rule({ when: read => read.get(active), style: tw("font-bold") });`,
    `def.rule({ when: () => true, style: tw("text-sm end") });`,
    `def.rule({ when: () => true, style: tw("text-lg") });`,
  ]);
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const authored = emitters[target](styleRuleSource());
      const modules = {
        authored,
        reversed: emitters[target](reversedStyleRuleSource()),
        signedZero: emitters[target](signedZero),
        factored: emitters[target](factored),
        // Control: the same module with the group merge replaced by concatenation.
        concatenated: authored.replace(
          /\bmergeTwTokensV0\(/,
          '((tokens: readonly string[]) => ({ tokens }))('
        ),
      };
      assert.notEqual(modules.concatenated, authored);
      typecheckNativeModule(
        [authored, modules.reversed, modules.signedZero, modules.factored],
        target
      );
      assert.deepEqual(await inputTraces(browser, target, 'StyleRules', modules, traceRules), {
        authored: {
          plain: ['p-2 base', 'p-4 base on', 'p-2 base'],
          strong: ['p-8 base', 'p-8 base on', 'p-8 base'],
        },
        reversed: {
          plain: ['p-2 base', 'p-4 base on', 'p-2 base'],
          strong: ['p-8 base', 'p-4 base on', 'p-8 base'],
        },
        signedZero: {
          plain: ['p-2 base plain', 'p-8 base on plain', 'p-2 base plain'],
          strong: ['p-2 base strong', 'p-8 base on strong', 'p-2 base strong'],
        },
        factored: {
          plain: [
            'p-4 base first second font-medium text-lg end',
            'p-4 base first second font-bold text-lg end',
            'p-4 base first second font-medium text-lg end',
          ],
          strong: [
            'p-4 base first second strong font-medium text-lg end',
            'p-4 base first second font-bold both later strong text-lg end',
            'p-4 base first second strong font-medium text-lg end',
          ],
        },
        concatenated: {
          plain: ['p-2 base', 'p-2 base p-4 on', 'p-2 base'],
          strong: ['p-2 base p-8', 'p-2 base p-4 on p-8', 'p-2 base p-8'],
        },
      });
    });
});

test('literal groups preserve first position and last active value across toggles', async (t) => {
  const rules = styleRuleSource([
    `def.rule({ when: read => read.get(props.strong), style: tw("p-8 text-sm") });`,
    `def.rule({ when: read => read.get(active), style: tw("p-4 text-lg on") });`,
    `def.rule({ when: read => !read.get(props.strong), style: tw("font-medium") });`,
    `def.rule({ when: read => !read.get(active), style: tw("text-xs") });`,
    `def.rule({ when: read => read.get(props.strong), style: tw("font-bold") });`,
  ]);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const compiled = emitters[target](rules);
      assert.doesNotMatch(compiled, /\bmergeTwTokensV0\b/);
      typecheckNativeModule([compiled], target);
      assert.deepEqual(await inputTraces(browser, target, 'StyleRules', { compiled }, traceRules), {
        compiled: {
          plain: [
            'p-2 base font-medium text-xs',
            'p-4 base text-lg on font-medium',
            'p-2 base font-medium text-xs',
          ],
          strong: [
            'p-8 base text-xs font-bold',
            'p-4 base text-lg on font-bold',
            'p-8 base text-xs font-bold',
          ],
        },
      });
    });
});
