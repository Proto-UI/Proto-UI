// The size of a held part: every Web host moves it with one spring, native hosts say they do not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';

const project = new URL('./fixtures/authoring-feedback/tsconfig.json', import.meta.url);
const file = fileURLToPath(new URL('feedback.proto.ts.txt', project));

const FOLLOWS_HELD = `{
  SIZE,
  response: def.derive('response', (read) => (read.get(held) ? 0.2 : 0.4)),
  damping: 0.5,
}`;
const BY_FACTOR = FOLLOWS_HELD.replace(
  'SIZE',
  `scale: def.derive('size', (read) => (read.get(held) ? 1.5 : 1))`
);
const BY_PIXELS = FOLLOWS_HELD.replace(
  'SIZE',
  `grow: def.derive('growth', (read) => (read.get(held) ? 400 : 0))`
);

function produce(motion) {
  const source = `import { definePrototype } from '@proto.ui/core/authoring';
    export const Panel = definePrototype({ name: 'panel', setup(def) {
      const held = def.state.define<boolean>('held', { initialize: () => false });
      def.expose.action('press', def.action('press', run => run.set(held, true)));
      def.expose.action('release', def.action('release', run => run.set(held, false)));
      def.view.motion(${motion});
      return view => view.el('div', {}, ['content']);
    } });`;
  return produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(project),
      sourceOverrides: { [file]: source },
    }),
    { fileName: file, publicName: 'Panel', exportName: 'Panel' }
  );
}
function component(motion) {
  const result = produce(motion);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function trace({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, h, ref, Vue } = window.consumer;
  const Panel = window.consumer[name];
  const host = document.body.appendChild(document.createElement('main'));
  let panel;
  if (target === 'react') {
    const hold = (value) => (panel = value ?? panel);
    flushSync(() => createRoot(host).render(createElement(Panel, { ref: hold })));
  } else if (target === 'vue2') {
    const vm = new Vue({ render: (create) => create(Panel, { ref: 'panel' }) }).$mount(
      host.appendChild(document.createElement('div'))
    );
    panel = vm.$refs.panel.handle;
  } else if (target === 'vue3') {
    const p = ref();
    createApp({ render: () => h(Panel, { ref: p }) }).mount(host);
    panel = p.value;
  } else {
    customElements.define(`motion-${name}`, Panel);
    host.append((panel = document.createElement(`motion-${name}`)));
  }
  const frame = () => new Promise(requestAnimationFrame);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(60);
  const root = [...document.querySelectorAll('div')]
    .filter((node) => node.textContent === 'content')
    .at(-1);
  const layout = [root.offsetWidth, root.offsetHeight];
  const size = () => Number(getComputedStyle(root).scale.replace('none', '1').split(' ')[0]);
  const atRest = size();
  const samples = [];
  const record = async (until) => {
    const end = performance.now() + until;
    while (performance.now() < end) {
      await frame();
      samples.push(size());
    }
  };
  await panel.press();
  await record(60);
  const rising = samples.at(-1);
  await panel.release();
  const turned = size();
  await record(1800);
  return {
    atRest,
    grew: rising > 1.02,
    // The first frame after the release still moves on from the last drawn size.
    kept: Math.abs(turned - rising) < 0.12,
    undershoots: Math.min(...samples) < 0.99,
    ends: size(),
    inline: root.style.getPropertyValue('scale'),
    sameLayout: root.offsetWidth === layout[0] && root.offsetHeight === layout[1],
  };
}

test('every Web host grows a held part and lets it spring back', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const modules = {
        factor: emitters[target](component(BY_FACTOR)),
        pixels: emitters[target](component(BY_PIXELS)),
      };
      const seen = await inputTraces(browser, target, 'Panel', modules, trace);
      const springs = {
        atRest: 1,
        grew: true,
        kept: true,
        undershoots: true,
        ends: 1,
        inline: '',
        sameLayout: true,
      };
      assert.deepEqual(seen, { factor: springs, pixels: springs });
    });
});

test('a native host without the spring compiles the part and says what is missing', () => {
  for (const emit of [emitGpui, emitFlutter]) {
    const warnings = [];
    const code = emit(component(BY_FACTOR), { onWarning: (warning) => warnings.push(warning) });
    assert.ok(code.length > 0);
    assert.deepEqual(
      warnings.map(({ code, category }) => [code, category]),
      [['host-unexpressed', 'host-limit']]
    );
    assert.match(warnings[0].message, /without its motion/);
  }
});

test('a constant that no spring can use is a compile error', () => {
  for (const [motion, why] of [
    ['{ scale: 1.2, response: 0, damping: 1 }', 'motion.response must be greater than 0.'],
    ['{ scale: 1.2, response: 0.3, damping: -1 }', 'motion.damping must be greater than 0.'],
    ['{ scale: -1, response: 0.3, damping: 1 }', 'motion.scale must not be negative.'],
  ]) {
    const result = produce(motion);
    assert.notEqual(result.status, 'produced', motion);
    assert.ok(
      result.diagnostics.some(
        (item) => item.code === 'PUI_MOTION_INPUT' && item.message.includes(why)
      ),
      JSON.stringify(result.diagnostics)
    );
  }
  // The types already refuse a wrong set of inputs.
  for (const motion of [
    '{ scale: 1.2, damping: 1 }',
    '{ response: 0.3, damping: 1 }',
    '{ scale: 1.2, grow: 16, response: 0.3, damping: 1 }',
  ]) {
    const result = produce(motion);
    assert.notEqual(result.status, 'produced', motion);
    assert.ok(result.diagnostics.some((item) => item.code === 'PUI_TYPESCRIPT_2345'));
  }
});
