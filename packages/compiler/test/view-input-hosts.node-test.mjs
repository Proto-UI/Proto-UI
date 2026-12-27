import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { emitters } from './fixtures/input-consumer.mjs';

if (!process.env.PUI_CHROMIUM_EXECUTABLE && existsSync('/usr/bin/google-chrome'))
  process.env.PUI_CHROMIUM_EXECUTABLE = '/usr/bin/google-chrome';

const resolveDir = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const targets = ['vue3', 'vue2', 'react', 'web-components'];

const axisSource = `
import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'axis-state-box',
  setup(def) {
    const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
    const events = def.expose.event<AxisSample>('dragged');
    def.view.axis({
      mode: 'horizontal',
      disabled: disabled,
      onSample: def.action<[AxisSample], void>('drag', (run, s) => run.emit(events, s)),
    });
    def.expose.action('disable', def.action('disable', (run) => run.set(disabled, true)));
    def.expose.action('enable', def.action('enable', (run) => run.set(disabled, false)));
    return (view) => null;
  },
});
`;

// A gesture must turn with the state, so a mode read once at setup fails here.
const axisModeSource = `
import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'axis-mode-box',
  setup(def) {
    const mode = def.state.define<'horizontal' | 'vertical'>('mode', { initialize: () => 'horizontal' });
    const events = def.expose.event<AxisSample>('dragged');
    def.view.axis({
      mode,
      activation: 'directional',
      onSample: def.action<[AxisSample], void>('drag', (run, s) => run.emit(events, s)),
    });
    def.expose.action('turn', def.action('turn', (run) => run.set(mode, 'vertical')));
    return (view) => null;
  },
});
`;

const durationSource = `
import { definePrototype, type PresenceSample } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'presence-duration-box',
  setup(def) {
    const shown = def.state.define<boolean>('shown', { initialize: () => true });
    const ms = def.state.define<number>('ms', { initialize: () => 200 });
    const phases = def.expose.event<string>('phase');
    def.view.presence({
      mode: 'transition',
      present: shown,
      duration: ms,
      onSample: def.action<[PresenceSample], void>('sample', (run, s) => run.emit(phases, s.phase)),
    });
    def.expose.action('hide', def.action('hide', (run) => run.set(shown, false)));
    def.expose.action('show', def.action('show', (run) => run.set(shown, true)));
    def.expose.action(
      'setDuration',
      def.action<[next: number], void>('setDuration', (run, next) => run.set(ms, next))
    );
    return (view) => view.el('i', {}, ['body']);
  },
});
`;

async function authored(t, source, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-view-input-hosts-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = path.join(directory, 'entry.ts');
  await writeFile(fileName, source);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function bundleHost(target, code, exportName) {
  const sdk = {
    react: [
      ['react', 'createElement'],
      ['react-dom/client', 'createRoot'],
      ['react-dom', 'flushSync'],
    ],
    vue2: [['vue2', 'default', 'Vue']],
    vue3: [
      ['vue', 'createApp'],
      ['vue', 'h'],
      ['vue', 'ref'],
      ['vue', 'nextTick'],
    ],
    'web-components': [],
  }[target];
  const lines = sdk.map(
    ([mod, name, alias]) => `export { ${name} as ${alias ?? name} } from ${JSON.stringify(mod)};`
  );
  lines.push(`export { ${exportName} as Component } from "generated:main";`);
  const result = await build({
    stdin: { contents: lines.join('\n'), loader: 'ts', resolveDir },
    bundle: true,
    write: false,
    globalName: 'host',
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
    plugins: [
      {
        name: 'view-input-host',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path: p }) => ({
            path: p.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, () => ({
            contents: code,
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

async function openMounted(browser, target, ir, exportName, { clock = false, event } = {}) {
  const code = emitters[target](ir);
  typecheckNativeModule(code, target);
  const bundle = await bundleHost(target, code, exportName);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (clock) await page.clock.install();
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(
    ({ target: hostTarget, tag, eventName }) => {
      const { createElement, createRoot, flushSync, Vue, createApp, h, ref } = window.host;
      const Component = window.host.Component;
      const host = document.getElementById('app');
      window.__log = [];
      const listener = (value) => window.__log.push(value);
      let handle, dispose;
      if (hostTarget === 'react') {
        const root = createRoot(host);
        const owner = { current: null };
        const props = {
          ref: owner,
          [`on${eventName[0].toUpperCase()}${eventName.slice(1)}`]: listener,
        };
        flushSync(() => root.render(createElement(Component, props)));
        handle = owner.current;
        dispose = () => flushSync(() => root.unmount());
      } else if (hostTarget === 'vue2') {
        const vm = new Vue({
          render(create) {
            return create(Component, { ref: 'owner', on: { [eventName]: listener } });
          },
        }).$mount(host.appendChild(document.createElement('div')));
        handle = vm.$refs.owner.handle;
        dispose = () => vm.$destroy();
      } else if (hostTarget === 'vue3') {
        const owner = ref(null);
        const props = {
          ref: owner,
          [`on${eventName[0].toUpperCase()}${eventName.slice(1)}`]: listener,
        };
        const app = createApp({ render: () => h(Component, props) });
        app.mount(host);
        handle = owner.value;
        dispose = () => app.unmount();
      } else {
        customElements.define(tag, Component);
        const element = document.createElement(tag);
        element.addEventListener(eventName, (e) => listener(e.detail));
        host.append(element);
        handle = element;
        dispose = () => element.remove();
      }
      window.__handle = handle;
      window.__dispose = dispose;
    },
    { target, tag: `${ir.name.toLowerCase()}-el`, eventName: event }
  );
  return {
    page,
    errors,
    async close() {
      await page.evaluate(() => window.__dispose());
      assert.deepEqual(errors, []);
      await page.close();
    },
  };
}

const settle = (page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );

async function runAxisDisabledTrace(browser, target, ir) {
  const mounted = await openMounted(browser, target, ir, 'AxisStateBox', { event: 'dragged' });
  try {
    await mounted.page.evaluate(() => {
      const root = document.querySelector('section');
      Object.assign(root.style, {
        width: '100px',
        height: '20px',
        position: 'fixed',
        left: '0',
        top: '0',
      });
      root.setPointerCapture = root.releasePointerCapture = () => {};
      root.hasPointerCapture = () => false;
      window.__drag = () => {
        const before = window.__log.length;
        const send = (type, x) =>
          root.dispatchEvent(
            new PointerEvent(type, {
              clientX: x,
              clientY: 10,
              pointerId: 1,
              pointerType: 'mouse',
              isPrimary: true,
              bubbles: true,
              composed: true,
            })
          );
        send('pointerdown', 10);
        send('pointermove', 40);
        send('pointerup', 70);
        return window.__log.slice(before).map((s) => s.phase);
      };
    });
    await settle(mounted.page);
    const initialTouch = await mounted.page.evaluate(
      () => document.querySelector('section').style.touchAction
    );
    const firstDrag = await mounted.page.evaluate(() => window.__drag());

    await mounted.page.evaluate(() => window.__handle.disable());
    await mounted.page
      .waitForFunction(() => document.querySelector('section').style.touchAction === '', null, {
        timeout: 1000,
      })
      .catch(() => {});
    const disabledTouch = await mounted.page.evaluate(
      () => document.querySelector('section').style.touchAction
    );
    const whileDisabled = await mounted.page.evaluate(() => window.__drag());

    await mounted.page.evaluate(() => window.__handle.enable());
    await mounted.page
      .waitForFunction(() => document.querySelector('section').style.touchAction === 'none', null, {
        timeout: 1000,
      })
      .catch(() => {});
    const reenabledTouch = await mounted.page.evaluate(
      () => document.querySelector('section').style.touchAction
    );
    const afterEnable = await mounted.page.evaluate(() => window.__drag());
    return { initialTouch, firstDrag, disabledTouch, whileDisabled, reenabledTouch, afterEnable };
  } finally {
    await mounted.close();
  }
}

async function runDurationDuringExitTrace(browser, target, ir) {
  const mounted = await openMounted(browser, target, ir, 'PresenceDurationBox', {
    clock: true,
    event: 'phase',
  });
  const state = () =>
    mounted.page.evaluate(() => ({
      phases: window.__log.slice(),
      items: document.querySelectorAll('section i').length,
    }));
  try {
    await mounted.page.clock.runFor(250);
    await mounted.page.clock.runFor(32);
    const mountedState = await state();

    await mounted.page.evaluate(() => window.__handle.hide());
    await mounted.page.clock.runFor(32);
    const exiting = await state();

    await mounted.page.clock.runFor(50);
    await mounted.page.evaluate(() => window.__handle.setDuration(100));
    await mounted.page.clock.runFor(32);
    const afterChange = await state();

    // The original 200ms exit timer completes and must not be stranded on an uncommitted view.
    await mounted.page.clock.runFor(200);
    const exited = await state();

    await mounted.page.evaluate(() => window.__handle.show());
    await mounted.page.clock.runFor(250);
    await mounted.page.clock.runFor(32);
    const reentered = await state();

    await mounted.page.evaluate(() => window.__handle.setDuration(-1));
    await mounted.page.clock.runFor(32);
    await mounted.page.evaluate(() => window.__handle.hide());
    await mounted.page.clock.runFor(32);
    const immediateExit = await state();

    return { mountedState, exiting, afterChange, exited, reentered, immediateExit };
  } finally {
    await mounted.close();
  }
}

test('an axis mode that follows state turns the gesture and the direction left to scrolling', async (t) => {
  const ir = await authored(t, axisModeSource, 'AxisModeBox');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of targets)
    await t.test(target, async () => {
      const mounted = await openMounted(browser, target, ir, 'AxisModeBox', { event: 'dragged' });
      const { page } = mounted;
      try {
        await page.evaluate(() => {
          const root = document.querySelector('section');
          root.style.cssText += 'width:100px;height:200px;position:fixed;left:0;top:0';
          root.setPointerCapture = root.releasePointerCapture = () => {};
          root.hasPointerCapture = () => false;
          window.__send = (type, clientX, clientY) =>
            root.dispatchEvent(
              new PointerEvent(type, {
                clientX,
                clientY,
                pointerId: 1,
                pointerType: 'touch',
                isPrimary: true,
                bubbles: true,
                composed: true,
              })
            );
          window.__run = (...steps) => {
            const before = window.__log.length;
            for (const step of steps) window.__send(...step);
            return window.__log.slice(before).map((s) => [s.phase, s.reason, s.ratioX, s.ratioY]);
          };
          window.__touch = () => root.style.touchAction;
        });
        await settle(page);
        assert.equal(await page.evaluate(() => window.__touch()), 'pan-y');
        const across = [
          ['pointerdown', 10, 100],
          ['pointermove', 50, 100],
        ];
        const down = [
          ['pointerdown', 50, 50],
          ['pointermove', 50, 100],
          ['pointerup', 50, 150],
        ];
        // A held gesture ends when the axis turns.
        assert.deepEqual(await page.evaluate((s) => window.__run(...s), across), [
          ['start', '', 0.1, 0],
          ['move', '', 0.5, 0],
        ]);
        const before = await page.evaluate(() => {
          const count = window.__log.length;
          window.__handle.turn();
          return count;
        });
        await page.waitForFunction(() => window.__touch() === 'pan-x');
        assert.deepEqual(
          await page.evaluate((n) => window.__log.slice(n).map((s) => [s.phase, s.reason]), before),
          [['cancel', 'configuration-changed']]
        );
        await page.evaluate(() => window.__send('pointerup', 50, 100));
        assert.deepEqual(await page.evaluate((s) => window.__run(...s), down), [
          ['start', '', 0, 0.25],
          ['move', '', 0, 0.5],
          ['end', '', 0, 0.75],
        ]);
      } finally {
        await mounted.close();
      }
    });
});

test('axis disabled state not read by render toggles off and back on across Web targets', async (t) => {
  const ir = await authored(t, axisSource, 'AxisStateBox');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const expected = {
    initialTouch: 'none',
    firstDrag: ['start', 'move', 'end'],
    disabledTouch: '',
    whileDisabled: [],
    reenabledTouch: 'none',
    afterEnable: ['start', 'move', 'end'],
  };
  for (const target of targets)
    await t.test(target, async () => {
      assert.deepEqual(await runAxisDisabledTrace(browser, target, ir), expected);
    });
});

test('changing presence duration state during exit does not strand content across Web targets', async (t) => {
  const ir = await authored(t, durationSource, 'PresenceDurationBox');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of targets)
    await t.test(target, async () => {
      assert.deepEqual(await runDurationDuringExitTrace(browser, target, ir), {
        mountedState: { phases: ['mounting', 'present'], items: 1 },
        exiting: { phases: ['mounting', 'present', 'unmounting'], items: 1 },
        afterChange: { phases: ['mounting', 'present', 'unmounting'], items: 1 },
        exited: { phases: ['mounting', 'present', 'unmounting', 'absent'], items: 0 },
        reentered: {
          phases: ['mounting', 'present', 'unmounting', 'absent', 'mounting', 'present'],
          items: 1,
        },
        immediateExit: {
          phases: ['mounting', 'present', 'unmounting', 'absent', 'mounting', 'present', 'absent'],
          items: 0,
        },
      });
    });
});
