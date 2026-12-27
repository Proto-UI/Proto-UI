import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { a11yPrograms } from './fixtures/a11y-programs.mjs';
import { emitters, inputTraces, nativeInputTargets } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

/** Mount one generated component and return its root element, exposed handle and disposer. */
function mountProbe(target, sdk, Component, props) {
  const host = document.body.appendChild(document.createElement('main'));
  if (target === 'react') {
    const root = sdk.createRoot(host),
      ref = { current: null };
    sdk.flushSync(() =>
      root.render(sdk.createElement(Component, Component.render ? { ...props, ref } : props))
    );
    return [host.firstElementChild, () => ref.current, () => sdk.flushSync(() => root.unmount())];
  }
  if (target === 'vue2') {
    const vm = new sdk.Vue({ render: (h) => h(Component, { ref: 'probe', props }) }).$mount();
    host.append(vm.$el);
    return [vm.$el, () => vm.$refs.probe.handle, () => vm.$destroy()];
  }
  if (target === 'web-components') {
    customElements.define('pui-probe', Component);
    const element = host.appendChild(Object.assign(document.createElement('pui-probe'), props));
    const surface = element.matches('[data-pui-root-layout]')
      ? element
      : element.querySelector('[data-pui-root-layout]');
    if (!surface) throw new Error('Expected the explicitly marked Root Surface');
    return [surface, () => element, () => element.remove()];
  }
  const app = sdk.createApp(Component, props),
    handle = app.mount(host);
  return [host.firstElementChild, () => handle, () => app.unmount()];
}

async function traceButton({ target, name, mount }) {
  const sdk = window.consumer,
    settle = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const steps = [];
  for (const disabled of [true, false]) {
    const [root, handle, dispose] = new Function(`return ${mount}`)()(target, sdk, sdk[name], {
      disabled,
    });
    const facts = () => [
      ...['role', 'aria-label', 'aria-pressed', 'aria-disabled'].map((key) =>
        root.getAttribute(key)
      ),
      handle().on,
    ];
    steps.push(facts());
    root.click();
    await settle();
    steps.push(facts());
    dispose();
  }
  return steps;
}

/** The page has no stylesheet, so only the attribute can hide the panel. */
async function tracePanel({ target, name, mount }) {
  const sdk = window.consumer,
    settle = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const [root, handle, dispose] = new Function(`return ${mount}`)()(target, sdk, sdk[name], {});
  const facts = () => {
    const button = root.querySelector('button');
    button.focus();
    const reached = document.activeElement === button;
    button.blur();
    return [root.hidden, root.getAttribute('aria-hidden'), root.checkVisibility(), reached];
  };
  await settle();
  const steps = [facts()];
  for (let i = 0; i < 2; i++) {
    handle().toggle();
    await settle();
    steps.push(facts());
  }
  dispose();
  return steps;
}

async function traceLabel({ target, name, mount }) {
  if (!name.startsWith('probe')) return null;
  const settle = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const sdk = window.consumer,
    { Native, createControlLabelRef, createLabelParticipant } = sdk[name];
  const steps = [];
  for (const associated of [true, false]) {
    // The control is a handwritten participant of the same association.
    const control = document.body.appendChild(document.createElement('input')),
      controller = new AbortController(),
      participant = createLabelParticipant(),
      controlLabel = createControlLabelRef();
    let activations = 0;
    participant.attach(control, controller.signal, { naming: false, activation: false }, (live) => {
      if (live()) activations++;
    });
    participant.update({ controlLabel });
    const [label, handle, dispose] = new Function(`return ${mount}`)()(
      target,
      sdk,
      Native,
      associated ? { instanceAssociations: { controlLabel } } : {}
    );
    const named = () => {
      const by = control.getAttribute('aria-labelledby');
      return by ? document.getElementById(by).textContent : null;
    };
    await settle();
    // One primary pointer gesture on the label, as a pointing device delivers it.
    const box = label.getBoundingClientRect(),
      at = { clientX: box.x + 2, clientY: box.y + 2, bubbles: true, composed: true };
    const pointer = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    label.dispatchEvent(new PointerEvent('pointerdown', pointer));
    label.dispatchEvent(new PointerEvent('pointerup', pointer));
    label.dispatchEvent(new PointerEvent('click', { ...pointer, detail: 1 }));
    steps.push([named(), activations, handle()?.count ?? null]);
    dispose();
    await settle();
    steps.push([named(), activations]);
    controller.abort();
    control.remove();
  }
  return steps;
}

/** A handwritten module pairing one generated label with the association runtime. */
const labelProbe = (component, module) => `
  import { ${component} as Native } from 'generated:${module}';
  import { createControlLabelRef, createLabelParticipant } from '@proto.ui/compiler/support/control-label';
  export const ${component} = { Native, createControlLabelRef, createLabelParticipant };
`;
const tracer = (browser, target, mount) => (trace, component, modules) =>
  inputTraces(
    browser,
    target,
    component,
    modules,
    new Function('options', `return (${trace})({ ...options, mount: ${JSON.stringify(mount)} })`)
  );

test('native accessible roots and control labels behave as declared in Chromium', async (t) => {
  const { button, label } = a11yPrograms();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const mount = mountProbe.toString();
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const original = emitters[target](button);
      // Keep the press recognizer and drop only the accessible eligibility.
      const unguarded = original.replace(/return !\$inputs\.disabled;/, 'return true;');
      assert.notEqual(unguarded, original, 'expected an accessible press guard');
      typecheckNativeModule(original, target);
      const run = tracer(browser, target, mount);
      const buttons = await run(traceButton, button.name, { original, unguarded });
      assert.deepEqual(buttons.original, [
        ['button', 'Mute', 'false', 'true', false],
        ['button', 'Mute', 'false', 'true', false],
        ['button', 'Mute', 'false', 'false', false],
        ['button', 'Mute', 'true', 'false', true],
      ]);
      assert.deepEqual(buttons.unguarded[1], ['button', 'Mute', 'true', 'true', true]);

      const native = emitters[target](label);
      typecheckNativeModule(native, target);
      const labels = await run(traceLabel, label.name, {
        native,
        probe: labelProbe(label.name, 'native'),
      });
      assert.deepEqual(labels.probe, [
        ['Enable alerts', 1, null],
        [null, 1],
        // Without the host association the same label neither names nor activates.
        [null, 0, null],
        [null, 0],
      ]);
    });
});

test('a native label that is a pressable button commits one press and still labels', async (t) => {
  const { pressableLabel } = a11yPrograms();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const native = emitters[target](pressableLabel);
      assert.doesNotMatch(
        native,
        /\bonClick\b|\bclick:/,
        'the press stays on the shared recognizer'
      );
      // Keep the label attachment and drop only the press recognizer.
      const pressless = native.replace(/\bbindPress\(_root/, '((..._: unknown[]) => {})(_root');
      assert.notEqual(pressless, native, 'expected a shared press recognizer');
      typecheckNativeModule(native, target);
      const { name } = pressableLabel;
      const traces = await tracer(browser, target, mountProbe.toString())(traceLabel, name, {
        native,
        pressless,
        probe: labelProbe(name, 'native'),
        probePressless: labelProbe(name, 'pressless'),
      });
      // One gesture: the control is named and activated once, and the press commits once.
      assert.deepEqual(traces.probe, [
        ['Enable alerts', 1, 1],
        [null, 1],
        [null, 0, 1],
        [null, 0],
      ]);
      assert.deepEqual(traces.probePressless[0], ['Enable alerts', 1, 0]);
    });
});

test('a hidden part is hidden without a stylesheet on every Web target', async (t) => {
  const { panel } = a11yPrograms();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const native = emitters[target](panel);
      typecheckNativeModule(native, target);
      const run = tracer(browser, target, mountProbe.toString());
      const [closed, open] = [
        [true, 'true', false, false],
        [false, 'false', true, true],
      ];
      assert.deepEqual(await run(tracePanel, panel.name, { native }), {
        native: [closed, open, closed],
      });
    });
});
