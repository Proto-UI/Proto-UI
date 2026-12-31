import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const fixture = new URL('./fixtures/authoring-feedback/feedback.proto.ts.txt', import.meta.url);
const ends = `closed: { opacity: 0, top: { px: 0, rootText: 0, containingBlock: -0.25 } },
  entered: { opacity: 0.8, top: { px: 0, rootText: 0, containingBlock: 0.1 } },`;
const place = (px) => `{ px: ${px}, rootText: 0, ownBox: 0 }`;
const sided = `closed: { opacity: 0, translate: { source: props.side, cases: {
    left: [${place(-40)}, ${place(0)}], right: [${place(40)}, ${place(0)}] } } },
  entered: { opacity: 0.8, translate: [${place(0)}, ${place(0)}] },`;

function sheet(path) {
  const file = fileURLToPath(fixture);
  return produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(new URL('tsconfig.json', fixture)),
      sourceOverrides: {
        [file]: `import { definePrototype } from '@proto.ui/core/authoring';
          export default definePrototype({ name: 'sheet', setup(def) {
            const props = def.props.define({
              open: { type: 'boolean', default: false },
              side: { type: 'string', default: 'right' },
            });
            def.view.presence({ present: props.open, mode: 'transition', duration: 200, ${path} });
            return view => view.el('div', {}, [view.slot()]);
          } });`,
      },
    }),
    { fileName: file, publicName: 'Sheet' }
  );
}

/** Where the browser paints the sheet half-way in, half-way back and at both ends. */
async function traceSheet({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, h, ref, Vue } = window.consumer;
  const Sheet = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  const style = document.head.appendChild(document.createElement('style'));
  style.textContent = '[data-sheet] { position: fixed; top: 10%; opacity: 0.8; display: block }';
  let setOpen;
  let dispose;
  if (target === 'react') {
    const root = createRoot(host);
    setOpen = (open) => flushSync(() => root.render(createElement(Sheet, { open })));
    setOpen(false);
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue2') {
    const vm = new Vue({
      data: { open: false },
      render(create) {
        return create(Sheet, { props: { open: this.open } });
      },
    }).$mount(host.appendChild(document.createElement('div')));
    setOpen = (open) => (vm.open = open);
    dispose = () => vm.$destroy();
  } else if (target === 'vue3') {
    const open = ref(false);
    const app = createApp({ render: () => h(Sheet, { open: open.value }) });
    app.mount(host);
    setOpen = (next) => (open.value = next);
    dispose = () => app.unmount();
  } else {
    customElements.define(`sheet-${name.toLowerCase()}`, Sheet);
    const element = host.appendChild(document.createElement(`sheet-${name.toLowerCase()}`));
    setOpen = (open) => element.setProps({ open });
    dispose = () => element.remove();
  }
  const until = async (test) => {
    for (let turn = 0; turn < 200; turn++) {
      const value = test();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`never: ${test}`);
  };
  const moving = () => {
    const animations = document.getAnimations();
    animations[0]?.effect.target.setAttribute('data-sheet', '');
    return animations.length ? animations : undefined;
  };
  const at = (animations, share) => {
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration * share;
    }
    const css = getComputedStyle(animations[0].effect.target);
    return [
      Number(Number(css.opacity).toFixed(2)),
      Math.round((parseFloat(css.top) / innerHeight) * 1000) / 10,
      Math.round(animations[0].effect.getTiming().duration),
      ...(css.translate === 'none' ? [] : [Number(/-?[\d.]+(?=px)/.exec(css.translate)?.[0] ?? 0)]),
    ];
  };
  const steps = {};
  setOpen(true);
  let animations = await until(moving);
  const element = animations[0].effect.target;
  steps.begins = at(animations, 0);
  steps['half-way in'] = at(animations, 0.5);
  const first = animations[0];
  setOpen(false);
  animations = await until(() => {
    const now = moving();
    return now && now[0] !== first && now;
  });
  steps['turns back'] = at(animations, 0);
  const second = animations[0];
  setOpen(true);
  animations = await until(() => {
    const now = moving();
    return now && now[0] !== second && now;
  });
  for (const animation of animations) animation.finish();
  await until(() => !moving());
  const css = getComputedStyle(element);
  steps.entered = [Number(css.opacity), Math.round((parseFloat(css.top) / innerHeight) * 100)];
  setOpen(false);
  animations = await until(moving);
  steps['begins to leave'] = at(animations, 0);
  steps['has left'] = at(animations, 1);
  for (const animation of animations) animation.finish();
  await new Promise((resolve) => setTimeout(resolve, 50));
  steps['stays away'] = Number(getComputedStyle(element).opacity);
  const last = animations[0];
  setOpen(true);
  animations = await until(() => {
    const now = moving();
    return now && now[0] !== last && now;
  });
  steps['begins again'] = at(animations, 0);
  dispose();
  host.remove();
  style.remove();
  return steps;
}

test('a view follows its presence path and turns back from where it is', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const produced = sheet(`${ends} easing: [0, 0, 1, 1]`);
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const code = emitters[target](produced.component);
      typecheckNativeModule(code, target);
      const traces = await inputTraces(browser, target, 'Sheet', { path: code }, traceSheet);
      assert.deepEqual(traces.path, {
        begins: [0, -25, 200],
        'half-way in': [0.4, -7.5, 200],
        'turns back': [0.4, -7.5, 100],
        entered: [0.8, 10],
        'begins to leave': [0.8, 10, 200],
        'has left': [0, -25, 200],
        'stays away': 0,
        'begins again': [0, -25, 200],
      });
    });
  emitFlutter(produced.component);
  assert.throws(
    () => emitGpui(produced.component),
    /moves the top of a layer that stands in the window/
  );
});

test('Flutter refuses a path that it cannot follow', () => {
  const slide = '{ px: 0, rootText: 1, ownBox: 0 }';
  for (const [path, message] of [
    ['closed: { opacity: 1 }, entered: { opacity: 0 }', /no path to an invisible root/],
    [
      `closed: { translate: [${slide}, ${slide}] }, entered: { translate: [${slide}, ${slide}] }`,
      /no root text size for a path/,
    ],
  ]) {
    const { component, diagnostics } = sheet(path);
    assert.ok(component, JSON.stringify(diagnostics));
    assert.throws(() => emitFlutter(component), message);
  }
});

test('a presence path the compiler cannot state is refused', () => {
  for (const [path, message] of [
    ['closed: { opacity: 0 }, entered: { opacity: 2 }', /presence path of opacity/],
    ['closed: { opacity: 0 }', /both `closed` and `entered`/],
    [`closed: { blockSize: 0 }, entered: { blockSize: 'intrinsic' }`, /no presence path for block/],
    [`${ends} easing: [2, 0, 1, 1]`, /easing of a presence path/],
  ])
    assert.match(
      sheet(path)
        .diagnostics.map((entry) => entry.message)
        .join(),
      message
    );
});

test('a presence path takes the translation that its handle names', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const produced = sheet(`${sided} easing: [0, 0, 1, 1]`);
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const code = emitters[target](produced.component);
      typecheckNativeModule(code, target);
      const traces = await inputTraces(browser, target, 'Sheet', { path: code }, traceSheet);
      assert.deepEqual(traces.path, {
        begins: [0, 10, 200, 40],
        'half-way in': [0.4, 10, 200, 20],
        'turns back': [0.4, 10, 100, 20],
        entered: [0.8, 10],
        'begins to leave': [0.8, 10, 200, 0],
        'has left': [0, 10, 200, 40],
        'stays away': 0,
        'begins again': [0, 10, 200, 40],
      });
    });
});
