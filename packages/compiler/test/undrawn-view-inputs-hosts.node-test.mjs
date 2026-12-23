import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const project = new URL('./fixtures/authoring-feedback/tsconfig.json', import.meta.url);
const file = fileURLToPath(new URL('feedback.proto.ts.txt', project));

/** A root whose view input changes without anything drawn changing. */
function panel(body, drawn = `'content'`) {
  const source = `import { createContextKey, definePrototype, type AxisSample, type DismissReason, type PresenceSample } from '@proto.ui/core/authoring';
    const Lent = createContextKey<boolean>('Lent');
    export default definePrototype({ name: 'panel', setup(def) {
      const log = def.expose.event<string>('logged');
      const flag = def.state.define<boolean>('flag', { initialize: () => false });
      const count = def.state.define<number>('count', { initialize: () => 40 });
      def.expose.action('lock', def.action('lock', run => run.set(flag, true)));
      def.expose.action('unlock', def.action('unlock', run => run.set(flag, false)));
      def.expose.action('retime', def.action('retime', run => run.set(count, 500)));
      ${body}
      return view => view.el('div', {}, [${drawn}]);
    } });`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(project),
      sourceOverrides: { [file]: source },
    }),
    { fileName: file, publicName: 'Panel' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const AXIS = `
  const blocked = def.derive('blocked', run => run.get(flag));
  def.view.axis({ mode: 'horizontal', disabled: blocked,
    onSample: def.action<[AxisSample], void>('drag', (run, s) => run.emit(log, s.phase)) });`;
const PRESENCE = `
  const shown = def.state.define<boolean>('shown', { initialize: () => true });
  def.expose.action('hide', def.action('hide', run => run.set(shown, false)));
  def.view.presence({ mode: 'transition', present: shown, duration: count,
    onSample: def.action<[PresenceSample], void>('phase', (run, s) => run.emit(log, s.phase)) });`;

async function trace({ target }) {
  const { createElement, createRoot, flushSync, createApp, h, ref, Vue, Panel } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const steps = [];
  const onLogged = (text) => steps.push(text);
  let panel;
  if (target === 'react') {
    const hold = (value) => (panel = value ?? panel);
    flushSync(() => createRoot(host).render(createElement(Panel, { ref: hold, onLogged })));
  } else if (target === 'vue2') {
    const vm = new Vue({
      render: (create) => create(Panel, { ref: 'panel', on: { logged: onLogged } }),
    }).$mount(host.appendChild(document.createElement('div')));
    panel = vm.$refs.panel.handle;
  } else if (target === 'vue3') {
    const held = ref();
    createApp({ render: () => h(Panel, { ref: held, onLogged }) }).mount(host);
    panel = held.value;
  } else {
    customElements.define('test-panel', Panel);
    panel = document.createElement('test-panel');
    panel.addEventListener('logged', (event) => onLogged(event.detail));
    host.append(panel);
  }
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(100);
  const root = [...host.querySelectorAll('div')].at(-1);
  Object.assign(root.style, { width: '100px', height: '20px' });
  root.setPointerCapture = root.releasePointerCapture = () => {};
  root.hasPointerCapture = () => false;
  const drag = async (label) => {
    steps.push(label);
    for (const [type, clientX] of [
      ['pointerdown', 10],
      ['pointermove', 50],
      ['pointerup', 50],
    ])
      root.dispatchEvent(
        new PointerEvent(type, {
          clientX,
          clientY: 10,
          pointerId: 1,
          isPrimary: true,
          bubbles: true,
        })
      );
    await wait(20);
  };
  await drag('drag');
  panel.lock();
  await wait(20);
  await drag('locked');
  panel.unlock();
  await wait(20);
  await drag('unlocked');
  if (panel.hide) {
    steps.push('hide');
    panel.hide();
    await wait(10);
    panel.retime();
    await wait(100);
    steps.push(root.textContent);
  }
  return steps;
}

const DRAG = ['start', 'move', 'end'];
const DRAGS = ['drag', ...DRAG, 'locked', 'unlocked', ...DRAG];
const EXIT = ['hide', 'unmounting', 'absent', ''];
const CASES = {
  axis: [AXIS, DRAGS],
  presence: [PRESENCE, ['mounting', 'present', 'drag', 'locked', 'unlocked', ...EXIT]],
  both: [PRESENCE + AXIS, ['mounting', 'present', ...DRAGS, ...EXIT]],
};

test('a view input that nothing draws still commits after its state changes', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    for (const [name, [body, expected]] of Object.entries(CASES))
      await t.test(`${target} ${name}`, async () => {
        const module = emitters[target](panel(body));
        typecheckNativeModule(module, target);
        assert.deepEqual(await inputTraces(browser, target, ['Panel'], { [name]: module }, trace), {
          [name]: expected,
        });
      });
});

const LENT = 'const lent = def.context.consume(Lent);';

test('a Vue render reads the view inputs that wait for it and that nothing draws', () => {
  // A field write applies hit participation and focus entry at once. Context has no such write.
  const inputs = {
    geometry: [`def.view.geometry({ mode: 'exact', revision: count });`, ['count']],
    positioning: [`def.view.positioning({ x: count, y: count });`, ['count']],
    focusScope: [`def.view.focusScope({ trap: flag });`, ['flag']],
    focusEntry: [`def.view.focusEntry({ disabled: flag });`, []],
    lentFocusEntry: [`${LENT} def.view.focusEntry({ disabled: lent });`, ['Lent']],
    lentHit: [
      `${LENT} const mode = def.derive<'participating' | 'passthrough'>('mode',
        run => run.get(lent) ? 'passthrough' : 'participating'); def.view.hitParticipation({ mode });`,
      ['Lent'],
    ],
    overlay: [
      `const dismiss = def.action<[DismissReason], void>('dismiss', () => {});
        def.view.overlay({ open: true }); def.view.positioning({ x: count, y: 0 });
        def.view.boundary({ closeOnEscape: flag, onDismiss: dismiss });`,
      ['count', 'flag'],
    ],
  };
  const drawn = "view.get(flag) ? (view.get(count) === 1 ? 'one' : 'many') : 'none'";
  for (const target of ['vue2', 'vue3'])
    for (const [name, [body, expected]] of Object.entries(inputs)) {
      const reads = (ir) =>
        [...emitters[target](ir).matchAll(/^ *void (.*);$/gm)].flatMap(
          ([, read]) => read.match(/flag|count|Lent/) ?? []
        );
      assert.deepEqual(reads(panel(body)), expected, `${target} ${name}`);
      // An overlay draws nothing while it is closed, so what its view draws does not count.
      assert.deepEqual(
        reads(panel(body, drawn)),
        name === 'overlay' ? expected : expected.filter((read) => read !== 'flag'),
        `${target} drawn ${name}`
      );
    }
});
