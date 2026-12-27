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
          export const Thumb = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'drag-thumb', setup(def) {
            ${claim('thumb')}
            return view => null;
          } });
          export const Track = definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: '${tag}' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'drag-track', setup(def) {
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
            return view => [view.slot(), view.get(log)];
          } });
          export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'drag-switch', setup() {
            return view => [
              view.child(Track, { key: 'track', props: {} }),
              view.child(Thumb, { key: 'thumb', props: {} }),
            ];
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
  // Select the declared component carriers, not a tag formerly supplied by its template.
  const thumb =
    target === 'web-components'
      ? host.querySelector('drag-thumb')
      : host.firstElementChild.firstElementChild;
  const root = target === 'web-components' ? thumb.closest('div, button') : host.firstElementChild;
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

test('unsupported axis policies are rejected while template activation stays independent', () => {
  for (const [axis, reason] of [
    [
      `mode: 'horizontal', family, inputRole: 'thumb'`,
      /an axis that listens to or measures another part/,
    ],
    [
      `mode: 'horizontal', family, geometryRole: 'thumb'`,
      /an axis that listens to or measures another part/,
    ],
    [`mode: 'both', activation: 'directional'`, /an axis policy for one axis on both/],
  ])
    for (const target of Object.keys(emitters))
      assert.throws(() => emitters[target](dragSwitch(axis)), reason);
  // A template child activation is not a second Root Surface activation owner.
  const clicked = dragSwitch(DIRECTIONAL);
  const track = clicked.components.find((body) => body.connections?.length);
  track.view.activate = track.connections[0].fn;
  for (const [target, emit] of Object.entries(emitters)) {
    const module = emit(clicked);
    assert.ok(module, `${target} lowers the independent template activation`);
    typecheckNativeModule(module, target);
  }
});
