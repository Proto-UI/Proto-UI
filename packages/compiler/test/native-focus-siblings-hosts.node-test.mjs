import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitters, inputTraces, nativeInputTargets } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { authoredSource } from './fixtures/authoring-source.mjs';

const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);
const source = `import { asAccessible, asControlLabel, asFocusable, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'focus-siblings', setup(def) {
    const focus = asFocusable();
    asAccessible();
    asControlLabel();
    return (view) => view.el('div', {}, [view.get(focus.focused) ? 'focused' : 'idle']);
  } });`;
const disabledSource = `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'focus-disabled', setup(def) {
    const focus = asFocusable();
    const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    focus.configure({ disabled: props.disabled });
    return (view) => view.el('div', {}, [view.get(focus.focused) ? 'focused' : 'idle']);
  } });`;
const commandSource = `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'focus-command', setup(def) {
    const focus = asFocusable();
    def.expose.method('focusSelf', focus.focusSelf);
    return (view) => view.el('span', {}, [view.get(focus.focused) ? 'focused' : 'idle']);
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

async function traceFocusCommand({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, h, ref, nextTick, Vue } =
    window.consumer;
  const FocusCommand = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  let handle;
  let dispose;
  let settle = () => Promise.resolve();
  if (target === 'react') {
    const current = { current: null };
    const root = createRoot(host);
    flushSync(() => root.render(createElement(FocusCommand, { ref: current })));
    handle = current.current;
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue2') {
    const vm = new Vue({ render: (create) => create(FocusCommand, { ref: 'probe' }) }).$mount(
      host.appendChild(document.createElement('div'))
    );
    handle = vm.$refs.probe.handle;
    settle = () => Vue.nextTick();
    dispose = () => {
      vm.$destroy();
      vm.$el.remove();
    };
  } else {
    const current = ref(null);
    const app = createApp({ render: () => h(FocusCommand, { ref: current }) });
    app.mount(host);
    handle = current.value;
    settle = nextTick;
    dispose = () => app.unmount();
  }
  const settleDom = async () => {
    await settle();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  };
  await settleDom();
  const element = host.firstElementChild;
  const snap = () => [document.activeElement === element, element.textContent];
  const steps = [snap()];
  handle.focusSelf({ preventScroll: true });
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

async function traceFocusControl({ target, name }) {
  const { createElement, createRoot, flushSync } = window.consumer;
  const FocusControl = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  const current = { current: null };
  const events = [];
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(FocusControl, {
        ref: current,
        onEdited: (facts) => events.push(facts),
      })
    )
  );
  const settle = async () => {
    flushSync(() => {});
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  };
  await settle();
  const input = host.querySelector('input');
  const steps = [[document.activeElement === input, input.value]];
  current.current.focusSelf({ preventScroll: true });
  await settle();
  steps.push([document.activeElement === input, input.value]);
  input.value = 'typed';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  steps.push([document.activeElement === input, input.value, events.length > 0]);
  flushSync(() => root.unmount());
  host.remove();
  return steps;
}

async function traceToggle({ target, name }) {
  const { createElement, createRoot, flushSync } = window.consumer;
  const Toggle = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  const current = { current: null };
  const requests = [];
  const root = createRoot(host);
  const render = (props) =>
    flushSync(() =>
      root.render(
        createElement(Toggle, {
          ...props,
          ref: current,
          onRequest: (value) => requests.push(value),
        })
      )
    );
  const settle = async () => {
    flushSync(() => {});
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  };
  render({});
  await settle();
  const button = host.querySelector('button');
  const snap = () => [
    button.textContent,
    button.getAttribute('aria-pressed'),
    button.className.includes('active'),
    current.current.active,
    current.current.focused,
    document.activeElement === button,
  ];
  const steps = [snap()];
  button.click();
  await settle();
  steps.push(snap());
  button.blur();
  await settle();
  current.current.focusSelf({ preventScroll: true });
  await settle();
  steps.push(snap());
  render({ disabled: true });
  await settle();
  button.blur();
  current.current.focusSelf();
  await settle();
  steps.push(snap());
  render({ disabled: false, active: true });
  await settle();
  steps.push(snap());
  flushSync(() => root.unmount());
  host.remove();
  return { steps, requests };
}

async function traceProbe({ target, name }) {
  const { createElement, createRoot, flushSync } = window.consumer;
  const Probe = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  const current = { current: null };
  const root = createRoot(host);
  const settle = async () => {
    flushSync(() => {});
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  };
  flushSync(() => root.render(createElement(Probe, { ref: current })));
  await settle();
  const button = host.querySelector('button');
  const steps = [document.activeElement === button];
  current.current.exercise();
  await settle();
  steps.push(document.activeElement === button);
  button.blur();
  await settle();
  current.current.focusSelf({ preventScroll: true });
  await settle();
  steps.push(document.activeElement === button);
  flushSync(() => root.unmount());
  host.remove();
  return steps;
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
            [-1, 'idle'],
            [0, 'focused'],
          ],
        }
      );
    });
});

test('disabled non-button focus roots leave React Tab order while keeping programmatic focus', async (t) => {
  const ir = component(disabledSource, 'FocusDisabled');
  const authored = emitters.react(ir);
  typecheckNativeModule([authored], 'react');
  const resolveDir = fileURLToPath(new URL('../', import.meta.url));
  const bundle = await build({
    stdin: {
      contents: `
        import { FocusDisabled } from 'generated:focus';
        export { FocusDisabled };
        export { createElement } from 'react';
        export { createRoot } from 'react-dom/client';
        export { flushSync } from 'react-dom';
      `,
      loader: 'ts',
      resolveDir,
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'consumer',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'focus-disabled',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, () => ({
            path: 'focus',
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, () => ({
            contents: authored,
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent(
    '<button id="before">Before</button><main id="host"></main><button id="after">After</button>'
  );
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    const { FocusDisabled, createElement, createRoot, flushSync } = window.consumer;
    const host = document.getElementById('host');
    const root = createRoot(host);
    window.__focusDisabled = {
      render(disabled) {
        flushSync(() => root.render(createElement(FocusDisabled, { disabled })));
      },
    };
  });
  const settle = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
  const activeId = () => page.evaluate(() => document.activeElement.id);
  const root = page.locator('#host > *');

  await page.evaluate(() => window.__focusDisabled.render(true));
  await settle();
  assert.equal(await root.evaluate((el) => el.tabIndex), -1);
  await page.locator('#before').focus();
  await page.keyboard.press('Tab');
  assert.equal(await activeId(), 'after');
  await page.locator('#after').focus();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await activeId(), 'before');
  assert.deepEqual(
    await root.evaluate((el) => {
      el.focus();
      return [document.activeElement === el, el.tabIndex, el.textContent];
    }),
    [true, -1, 'idle']
  );

  await page.evaluate(() => window.__focusDisabled.render(false));
  await settle();
  assert.equal(await root.evaluate((el) => el.tabIndex), 0);
  await page.locator('#before').focus();
  await page.keyboard.press('Tab');
  assert.ok(await root.evaluate((el) => document.activeElement === el));
  await page.keyboard.press('Tab');
  assert.equal(await activeId(), 'after');
  assert.deepEqual(errors, []);
});

test('exposed focus commands work through native handles on every Web host', async (t) => {
  const ir = component(commandSource, 'FocusCommand');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const authored = emitters[target](ir);
      assert.doesNotMatch(authored, /\bbindInputView\b/, target);
      typecheckNativeModule([authored], target);
      assert.deepEqual(
        await inputTraces(browser, target, 'FocusCommand', { authored }, traceFocusCommand),
        {
          authored: [
            [false, 'idle'],
            [true, 'focused'],
            [false, 'idle'],
          ],
        }
      );
    });
});

test('focus composes with a native text-control root on React', async (t) => {
  const fixture = new URL(
    './fixtures/authoring-native-controls/controls.proto.ts.txt',
    import.meta.url
  );
  const result = authoredSource(fixture, 'Single', 'Single');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  const authored = emitters.react(ir);
  assert.doesNotMatch(authored, /\bbindInputView\b/);
  assert.match(authored, /\$focusTarget\.attach\(_root, \$signal, /);
  assert.match(authored, /\$nativeControl\.attach\(_root, \$signal, \$facts => \{/);
  typecheckNativeModule([authored], 'react');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  assert.deepEqual(await inputTraces(browser, 'react', 'Single', { authored }, traceFocusControl), {
    authored: [
      [false, 'initial'],
      [true, 'initial'],
      [true, 'typed', true],
    ],
  });
});

test('native trigger composes with focus, style-rule, accessibility and label on React', async (t) => {
  const fixture = new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url);
  const result = authoredSource(fixture, 'Toggle', 'Toggle');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const authored = emitters.react(result.component);
  assert.doesNotMatch(authored, /\bbindInputView\b/);
  assert.match(authored, /\$triggerRoute\.attach\(/);
  assert.match(authored, /\$focusTarget\.attach\(/);
  assert.match(authored, /\$labelParticipant\.attach\(/);
  typecheckNativeModule([authored], 'react');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const actual = await inputTraces(browser, 'react', 'Toggle', { authored }, traceToggle);
  assert.deepEqual(actual.authored.requests, [true]);
  assert.deepEqual(actual.authored.steps, [
    ['Off', 'false', false, false, false, false],
    ['On', 'true', true, true, false, false],
    ['On', 'true', true, true, true, true],
    ['On', 'true', true, true, false, false],
    ['On', 'true', true, true, false, false],
  ]);
});

test('anatomy focusSelf role calls focus the native root in Chromium', async (t) => {
  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { nativeBoxProgram: loadProgram } = await import('./fixtures/native-box-program.mjs');
  const ir = (
    await loadProgram(
      MANIFEST.find(
        (entry) => entry.id === 'override/producer-evaluation-provenance/Probe-05447789'
      )
    )
  ).component;
  const authored = emitters.react(ir);
  typecheckNativeModule([authored], 'react');
  assert.match(authored, /focusSelf: \(\$options\?: FocusRequestOptions\)/);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  assert.deepEqual(await inputTraces(browser, 'react', 'Probe', { authored }, traceProbe), {
    authored: [false, true, true],
  });
});
