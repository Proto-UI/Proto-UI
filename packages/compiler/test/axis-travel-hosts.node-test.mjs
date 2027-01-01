import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const fixture = new URL('./fixtures/authoring-feedback/feedback.proto.ts.txt', import.meta.url);

/** A switch that a press toggles and a drag of its thumb sets. A button joins no family. */
function dragSwitch(axis, tag = 'div') {
  const file = fileURLToPath(fixture);
  const claim = (role) =>
    tag === 'button' ? '' : `def.anatomy.claim(family, { role: '${role}' });`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(new URL('tsconfig.json', fixture)),
      sourceOverrides: {
        [file]: `import { createAnatomyFamily, definePrototype, type AxisSample } from '@proto.ui/core/authoring';
          const family = createAnatomyFamily('DragSwitch', { roles: { root: {}, thumb: {} } });
          export const Thumb = definePrototype({ name: 'drag-thumb', setup(def) {
            ${claim('thumb')}
            return view => view.el('span');
          } });
          export const Track = definePrototype({ name: 'drag-track', setup(def) {
            const props = def.props.define({ off: { type: 'boolean', default: false } });
            const on = def.state.define<boolean>('on', { initialize: () => false });
            const log = def.state.define<string>('log', { initialize: () => '' });
            ${claim('root')}
            def.event.on('press.commit', def.action('toggle', run => {
              run.set(on, !run.get(on));
              run.set(log, run.get(log) + ' press');
            }));
            def.view.axis({ disabled: props.off, ${axis},
              onSample: def.action<[AxisSample], void>('drag', (run, sample) => {
                if (sample.phase === 'move') return;
                if (sample.phase === 'end') run.set(on, sample.totalX > 0.5);
                run.set(log, run.get(log) + ' ' + sample.phase + sample.reason + (sample.totalX === 0.75 ? ' 0.75' : ''));
              }) });
            return view => view.el('${tag}', {}, [view.slot(), view.get(log)]);
          } });
          export default definePrototype({ name: 'drag-switch', setup() {
            return view => view.el('div', {}, [
              view.child(Track, { key: 'track', props: {} }),
              view.child(Thumb, { key: 'thumb', props: {} }),
            ]);
          } });`,
      },
    }),
    { fileName: file, publicName: 'DragSwitch' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

/** A 100px track with a 20px thumb: 80px of travel. */
async function traceSwitch({ target }) {
  const { createElement, createRoot, flushSync, createApp, h, ref, Vue, Track, Thumb } =
    window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  let setOff;
  let dispose;
  if (target === 'react') {
    const root = createRoot(host);
    setOff = (off) =>
      flushSync(() => root.render(createElement(Track, { off }, createElement(Thumb))));
    setOff(false);
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue2') {
    const vm = new Vue({
      data: { off: false },
      render(create) {
        return create(Track, { props: { off: this.off } }, [create(Thumb)]);
      },
    }).$mount(host.appendChild(document.createElement('div')));
    setOff = (off) => (vm.off = off);
    dispose = () => vm.$destroy();
  } else if (target === 'vue3') {
    const off = ref(false);
    const app = createApp({ render: () => h(Track, { off: off.value }, () => h(Thumb)) });
    app.mount(host);
    setOff = (next) => (off.value = next);
    dispose = () => app.unmount();
  } else {
    customElements.define('drag-track', Track);
    customElements.define('drag-thumb', Thumb);
    const element = document.createElement('drag-track');
    element.append(document.createElement('drag-thumb'));
    host.append(element);
    setOff = (off) => element.setProps({ off });
    dispose = () => element.remove();
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  // The thumb is an empty root, so its custom element is the thumb.
  const thumb = host.querySelector(target === 'web-components' ? 'drag-thumb' : 'span');
  const root = thumb.closest('div, button');
  Object.assign(root.style, {
    padding: 0,
    border: 0,
    width: '100px',
    height: '20px',
    position: 'fixed',
    left: 0,
    top: 0,
  });
  Object.assign(thumb.style, { width: '20px', height: '20px', display: 'block' });
  await settle();
  const steps = {};
  const act = async (label, points, during) => {
    const before = root.textContent;
    const send = (type, [clientX, clientY]) =>
      root.dispatchEvent(
        new PointerEvent(type, {
          clientX,
          clientY,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          bubbles: true,
          composed: true,
        })
      );
    root.setPointerCapture = root.releasePointerCapture = () => {};
    root.hasPointerCapture = () => false;
    send('pointerdown', points[0]);
    for (const point of points.slice(1)) send('pointermove', point);
    await during?.();
    send('pointerup', points.at(-1));
    root.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, composed: true }));
    await settle();
    steps[label] = root.textContent.slice(before.length).trim();
  };
  steps.touch = root.style.touchAction;
  await act('press', [[10, 10]]);
  await act('drag', [
    [10, 10],
    [13, 10],
    [30, 10],
    [70, 10],
  ]);
  await act('drag across', [
    [10, 10],
    [12, 40],
  ]);
  await act('press after a drag', [[10, 10]]);
  await act(
    'thumb resized',
    [
      [10, 10],
      [50, 10],
    ],
    async () => {
      thumb.style.width = '40px';
      await settle();
    }
  );
  thumb.style.width = '20px';
  setOff(true);
  await settle();
  steps['touch while disabled'] = root.style.touchAction;
  await act('drag while disabled', [
    [10, 10],
    [70, 10],
  ]);
  setOff(false);
  thumb.style.display = 'none';
  await settle();
  await act('drag without a thumb', [
    [10, 10],
    [70, 10],
  ]);
  dispose();
  await settle();
  host.remove();
  return steps;
}

const DIRECTIONAL = `mode: 'horizontal', activation: 'directional', contactBasis: 'cancel-on-extent-change'`;

test('a directional axis drags the thumb and leaves the press alone', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const shared = {
    touch: 'pan-y',
    press: 'press',
    'drag across': '',
    'press after a drag': 'press',
    'touch while disabled': '',
    'drag while disabled': 'press',
  };
  const cases = {
    div: [
      dragSwitch(`${DIRECTIONAL}, family, travelRole: 'thumb'`),
      {
        ...shared,
        drag: 'start end 0.75',
        'thumb resized': 'start cancelbasis-changed',
        'drag without a thumb': 'press',
      },
    ],
    // Without its axis, this button would print its press as a native click.
    button: [
      dragSwitch(DIRECTIONAL, 'button'),
      {
        ...shared,
        drag: 'start end',
        'thumb resized': 'start end',
        'drag without a thumb': 'start end',
      },
    ],
  };
  for (const target of Object.keys(emitters))
    for (const [tag, [program, expected]] of Object.entries(cases))
      await t.test(`${target} ${tag}`, async () => {
        const module = emitters[target](program);
        typecheckNativeModule(module, target);
        assert.deepEqual(
          await inputTraces(browser, target, ['Track', 'Thumb'], { drag: module }, traceSwitch),
          { drag: expected }
        );
      });
});

const SHARES = `mode: 'horizontal', family, originRole: 'pane', deltaBasisRole: 'pane'`;

/** A row of two panes, 20px and 30px wide, in a track of 100px. */
function panes(axis) {
  const file = fileURLToPath(fixture);
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(new URL('tsconfig.json', fixture)),
      sourceOverrides: {
        [file]: `import { createAnatomyFamily, definePrototype, text, type AxisSample } from '@proto.ui/core/authoring';
          const family = createAnatomyFamily('Panes', { roles: { root: {}, pane: {} } });
          export const Pane = definePrototype({ name: 'pane', setup(def) {
            def.anatomy.claim(family, { role: 'pane' });
            return view => view.el('span');
          } });
          export const Panes = definePrototype({ name: 'panes', setup(def) {
            const log = def.state.define<string>('log', { initialize: () => '' });
            def.anatomy.claim(family, { role: 'root' });
            def.view.axis({ ${axis}, contactBasis: 'cancel-on-extent-change',
              onSample: def.action<[AxisSample], void>('drag', (run, sample) => {
                run.set(log, run.get(log) + ' ' + sample.phase + sample.reason + ':' + text.fromNumber(sample.originIndex)
                  + (sample.totalX === 0.5 ? ':half' : ''));
              }) });
            return view => view.el('div', {}, [view.slot(), view.get(log)]);
          } });
          export default definePrototype({ name: 'panes-demo', setup() {
            return view => view.el('div', {}, [
              view.child(Panes, { key: 'panes', props: {} }),
              view.child(Pane, { key: 'pane', props: {} }),
            ]);
          } });`,
      },
    }),
    { fileName: file, publicName: 'PanesDemo' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function tracePanes({ target }) {
  const { createElement, createRoot, flushSync, createApp, h, Vue, Panes, Pane } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  if (target === 'react') {
    flushSync(() =>
      createRoot(host).render(createElement(Panes, null, createElement(Pane), createElement(Pane)))
    );
  } else if (target === 'vue2') {
    new Vue({ render: (create) => create(Panes, [create(Pane), create(Pane)]) }).$mount(
      host.appendChild(document.createElement('div'))
    );
  } else if (target === 'vue3') {
    createApp({ render: () => h(Panes, () => [h(Pane), h(Pane)]) }).mount(host);
  } else {
    customElements.define('two-panes', Panes);
    customElements.define('one-pane', Pane);
    const element = document.createElement('two-panes');
    element.append(document.createElement('one-pane'), document.createElement('one-pane'));
    host.append(element);
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  // A pane is an empty root, so its custom element is the pane.
  const panes = [...host.querySelectorAll(target === 'web-components' ? 'one-pane' : 'span')];
  const root = panes[0].closest('div');
  Object.assign(root.style, { position: 'fixed', left: 0, top: 0, width: '100px', height: '20px' });
  panes.forEach((pane, index) =>
    Object.assign(pane.style, {
      position: 'absolute',
      left: `${index * 20}px`,
      width: `${20 + index * 10}px`,
      height: '20px',
    })
  );
  root.setPointerCapture = root.releasePointerCapture = () => {};
  root.hasPointerCapture = () => false;
  const drag = async (from, during) => {
    const before = root.textContent;
    const send = (type, element, clientX) =>
      element.dispatchEvent(
        new PointerEvent(type, {
          clientX,
          clientY: 10,
          pointerId: 1,
          isPrimary: true,
          bubbles: true,
          composed: true,
        })
      );
    send('pointerdown', document.elementFromPoint(from, 10), from);
    send('pointermove', root, from + 25);
    await during?.();
    send('pointerup', root, from + 25);
    await settle();
    return root.textContent.slice(before.length).trim();
  };
  return [
    await drag(10),
    await drag(30),
    await drag(70),
    await drag(30, () => (panes[0].style.width = '10px')),
  ];
}

test('a contact tells the part it began on and moves in shares of the named parts', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const program = panes(SHARES);
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const module = emitters[target](program);
      typecheckNativeModule(module, target);
      assert.deepEqual(
        await inputTraces(browser, target, ['Panes', 'Pane'], { drag: module }, tracePanes),
        {
          drag: [
            'start:0 move:0:half end:0:half',
            'start:1 move:1:half end:1:half',
            'start:-1 move:-1:half end:-1:half',
            'start:1 move:1:half cancelbasis-changed:1:half',
          ],
        }
      );
    });
});

test('an axis whose options the printer cannot combine is rejected', () => {
  for (const [axis, reason] of [
    [`mode: 'horizontal', family, inputRole: 'thumb'`, /an axis that listens to another part/],
    [
      `mode: 'horizontal', family, geometryRole: 'thumb', travelRole: 'thumb'`,
      /an axis that measures another part and the travel in it/,
    ],
    [`mode: 'both', activation: 'directional'`, /an axis policy for one axis on both/],
    [`mode: 'both', family, deltaBasisRole: 'thumb'`, /an axis policy for one axis on both/],
  ])
    for (const target of Object.keys(emitters))
      assert.throws(() => emitters[target](dragSwitch(axis)), reason);
  // Only the IR can put an activation on a view element.
  const clicked = dragSwitch(DIRECTIONAL);
  const track = clicked.components.find((body) => body.connections?.length);
  track.view.activate = track.connections[0].fn;
  for (const target of Object.keys(emitters))
    assert.throws(
      () => emitters[target](clicked),
      /a directional axis with its own element activation/
    );
});
