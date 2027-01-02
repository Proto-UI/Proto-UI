import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import path from 'node:path';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { styleRulesForTarget } from '../src/middle/style-rules.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { decorationSource } from './fixtures/owned-decoration-source.mjs';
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

/** Mount one genuinely generated, author-owned decoration tree, not a handmade DOM lookalike. */
async function traceOwned({ target, name }) {
  const { h, createApp, ref, nextTick, Vue, createElement, createRoot, flushSync } =
    window.consumer;
  const Owned = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  let update, dispose;
  if (target === 'react') {
    const root = createRoot(host);
    update = (active) =>
      flushSync(() => root.render(createElement(Owned, { active }, createElement('input'))));
    update(false);
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue3') {
    const active = ref(false);
    const app = createApp({ render: () => h(Owned, { active: active.value }, () => [h('input')]) });
    app.mount(host);
    update = async (value) => {
      active.value = value;
      await nextTick();
    };
    dispose = () => app.unmount();
  } else if (target === 'vue2') {
    const vm = new Vue({
      data: () => ({ active: false }),
      render(h) {
        return h(Owned, { props: { active: this.active } }, [h('input')]);
      },
    }).$mount(host.appendChild(document.createElement('div')));
    update = async (active) => {
      vm.active = active;
      await vm.$nextTick();
    };
    dispose = () => vm.$destroy();
  } else {
    customElements.define('owned-style-target-trace', Owned);
    const element = new Owned();
    element.active = false;
    element.append(document.createElement('input'));
    host.append(element);
    update = (active) => {
      element.active = active;
    };
    dispose = () => element.remove();
  }
  const settle = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  try {
    await settle();
    const root = host.querySelector('.bg-white');
    const input = root.querySelector('input');
    const leaves = [...root.querySelectorAll('span[inert][aria-hidden=true]')];
    input.focus();
    const observe = () => ({
      root:
        root.classList.contains('bg-white') &&
        !['bg-red-500', 'bg-blue-500', 'bg-green-500'].some((token) =>
          root.classList.contains(token)
        ),
      first: ['bg-red-500', 'bg-blue-500', 'opacity-50', 'opacity-100'].filter((token) =>
        leaves[0].classList.contains(token)
      ),
      second:
        leaves[1].classList.contains('bg-green-500') &&
        !['bg-red-500', 'bg-blue-500'].some((token) => leaves[1].classList.contains(token)),
      inert: leaves.every(
        (node) =>
          node.inert &&
          node.getAttribute('aria-hidden') === 'true' &&
          node.style.pointerEvents === 'none'
      ),
      same:
        root.querySelector('input') === input &&
        [...root.querySelectorAll('span[inert]')].every((node, i) => node === leaves[i]),
      focused: document.activeElement === input,
    });
    const start = observe();
    await update(true);
    await settle();
    const active = observe();
    await update(false);
    await settle();
    return [start, active, observe()];
  } finally {
    dispose();
    host.remove();
  }
}

test('owned style target classification preserves declaration order and isolates every real Web host', async (t) => {
  const fileName = path.resolve('packages/compiler/test/__owned_style_target.proto.ts');
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: process.cwd(),
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [fileName]: decorationSource },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'Owned' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  const [root, first, second, active] = ir.capabilities.filter((cap) => cap.kind === 'style-rule');
  assert.notEqual(first.meta.target, second.meta.target);
  const check = (actual, expected) => {
    assert.deepEqual(actual, expected);
    expected.forEach((rule, index) => assert.equal(actual[index], rule));
  };
  check(styleRulesForTarget(ir.capabilities), [root]);
  check(styleRulesForTarget(ir.capabilities, first.meta.target), [first, active]);
  check(styleRulesForTarget(ir.capabilities, second.meta.target), [second]);
  check(styleRulesForTarget(ir.capabilities, 'unknown'), []);
  // Ordinary-flow decoration is still tracked separately from the absolute native layer.
  await t.test('Flutter ordinary-flow decoration remains open (#3279)', { todo: true }, () => {
    assert.throws(
      () => emitFlutter(ir),
      (error) => {
        assert.equal(error.category, 'backend-missing');
        assert.equal(error.capabilityKey, 'style-rule');
        assert.deepEqual(error.criterion, ['C-FEEDBACK-STYLE-OWNED-TARGET-0001-SUPPORT']);
        assert.equal(error.trackingRef, 'https://github.com/Proto-UI/Proto-UI/issues/3279');
        return true;
      }
    );
  });

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  try {
    for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
      await t.test(target, async () => {
        const trace = await inputTraces(
          browser,
          target,
          'Owned',
          { compiled: emitters[target](ir) },
          traceOwned
        );
        const expected = (first) => ({
          root: true,
          first,
          second: true,
          inert: true,
          same: true,
          focused: true,
        });
        assert.deepEqual(trace.compiled, [
          expected(['bg-red-500', 'opacity-50']),
          expected(['bg-blue-500', 'opacity-100']),
          expected(['bg-red-500', 'opacity-50']),
        ]);
      });
    }
  } finally {
    await browser.close();
  }
});
