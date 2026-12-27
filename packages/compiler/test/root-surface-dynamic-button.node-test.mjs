import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { analyzeComponent } from '../src/middle.ts';
import { emitTargetComponent } from '../src/target-dispatch.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { styleRuleSource } from './fixtures/style-rule-source.mjs';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

// Existing Button/Rule fixture, but one derived token read and a plain child now
// coexist. Rule ordering/guard withdrawal and general capability routing have
// independent coverage; this scenario checks their shared Root Surface owner.
const ir = styleRuleSource(
  [
    `const paint = def.derive('paint', read => read.get(active)
    ? tw('p-4 bg-red-500') : tw('p-2 bg-blue-500'));
   def.rule({ when: () => true, style: paint });`,
  ],
  "renderer.el('span', {}, ['Rules'])"
);
const allEmitters = { ...emitters, gpui: emitGpui, flutter: emitFlutter };

test('Button keeps a derived Root Rule separate from plain TemplateChildren on all six targets', async (t) => {
  assert.deepEqual(ir.rootSurface.resolution, { kind: 'declared', tag: 'button' });
  assert.equal(ir.view.kind, 'element');
  assert.equal(ir.view.tag, 'span');
  assert.equal(ir.view.style, undefined);
  assert.equal(ir.components?.length ?? 0, 0);
  const rules = ir.capabilities.filter((cap) => cap.kind === 'style-rule');
  assert.equal(
    rules.length,
    2,
    'one baseline and one dynamic Rule, not two static conditional replacements'
  );
  const style = ir.behaviors.find(
    (fn) => fn.binding.id === rules[1].inputs.find((input) => input.name === 'style').fn
  );
  assert.equal(style.binding.type, 'tokens');
  assert.equal(style.body[0].value.kind, 'derived');
  for (const [target, emit] of Object.entries(allEmitters)) {
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.size, 1);
      const body = unit.bodies.get(ir.id);
      assert.deepEqual(body.resolvedRootSurface.resolution, { kind: 'declared', tag: 'button' });
      assert.equal(body.resolvedRootSurface.owner, 'root-surface');
      assert.equal(body.resolvedRootSurface.splitSurface, target === 'web-components');
      assert.equal(
        body.resolvedRootSurface.shell,
        target === 'web-components' ? 'separate' : 'same'
      );
      if (target === 'gpui' || target === 'flutter') {
        assert.equal(body.nativeRootView.tag, 'button');
        assert.deepEqual(body.nativeRootView.children, [ir.view]);
      }
      const generated = emit(ir);
      assert.equal(
        await emitTargetComponent(target, ir, { bindings: {}, trustedHostTypes: false }),
        generated
      );
      if (target in emitters) typecheckNativeModule(generated, target);
      else if (target === 'gpui') {
        assert.match(generated, /for t in tokens\.iter\(\)/);
        assert.match(generated, /role\(g::Role::Button\)/);
      } else {
        assert.match(generated, /TokenStyle\(/);
        assert.match(generated, /button: true/);
      }
    });
  }
});

test('Button press repaints only the same resolved Root, never its plain child or WC shell', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const traces = await inputTraces(
      browser,
      target,
      'StyleRules',
      { button: emit(ir) },
      async ({ target, name }) => {
        const sdk = window.consumer,
          Component = sdk[name];
        const host = document.body.appendChild(document.createElement('main'));
        let boundary, dispose;
        if (target === 'react') {
          const root = sdk.createRoot(host);
          sdk.flushSync(() => root.render(sdk.createElement(Component)));
          boundary = host.firstElementChild;
          dispose = () => sdk.flushSync(() => root.unmount());
        } else if (target === 'vue3') {
          const app = sdk.createApp(Component);
          app.mount(host);
          boundary = host.firstElementChild;
          dispose = () => app.unmount();
        } else if (target === 'vue2') {
          const vm = new sdk.Vue({ render: (h) => h(Component) }).$mount();
          host.append(vm.$el);
          boundary = vm.$el;
          dispose = () => vm.$destroy();
        } else {
          customElements.define('dynamic-root-button', Component);
          boundary = host.appendChild(document.createElement('dynamic-root-button'));
          dispose = () => boundary.remove();
        }
        try {
          const root = host.querySelector('button');
          const child = root.firstElementChild;
          const snapshots = [];
          for (let step = 0; step < 3; step++) {
            if (step) {
              root.click();
              await new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve))
              );
            }
            snapshots.push({
              rootTag: root.localName,
              roots: host.querySelectorAll('button').length,
              children: root.childElementCount,
              sameRoot: root === host.querySelector('button'),
              sameChild: child === root.firstElementChild,
              rootTokens: [...root.classList].sort(),
              childTag: child.localName,
              childText: child.textContent,
              childTokens: [...child.classList],
              childRootLayout: child.getAttribute('data-pui-root-layout'),
              shellTokens: boundary === root ? [] : [...boundary.classList],
              parts: host.querySelectorAll('[part="surface"]').length,
            });
          }
          return snapshots;
        } finally {
          dispose();
          host.remove();
        }
      }
    );
    assert.deepEqual(
      traces.button,
      [false, true, false].map((active) => ({
        rootTag: 'button',
        roots: 1,
        children: 1,
        sameRoot: true,
        sameChild: true,
        rootTokens: (active
          ? ['base', 'p-4', 'bg-red-500']
          : ['base', 'p-2', 'bg-blue-500']
        ).sort(),
        childTag: 'span',
        childText: 'Rules',
        childTokens: [],
        childRootLayout: null,
        shellTokens: [],
        parts: target === 'web-components' ? 1 : 0,
      })),
      target
    );
  }
});
