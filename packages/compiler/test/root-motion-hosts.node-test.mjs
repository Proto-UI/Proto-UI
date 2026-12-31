// The size of a held part: every Web host moves it with one spring, Flutter paints it and GPUI warns.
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

const touched = (name) => `def.derive('${name}', (read) => (read.get(held) ? 1 : 0))`;
const BY_TOUCH = `{
  grow: 0,
  response: 0.4,
  damping: 0.5,
  pull: ${touched('pull')},
  light: ${touched('light')},
}`;

/** The size waits for the whole test, so only the place and the blur change. */
const BY_WAY = `{
  scale: def.derive('size', (read) => (read.get(held) ? 0.5 : 1)),
  offsetY: def.derive('way', (read) => (read.get(held) ? 40 : 0)),
  blur: def.derive('blur', (read) => (read.get(held) ? 8 : 0)),
  sizeDelay: 60,
  response: 0.2,
  damping: 1,
}`;

/** Layout has the root 40 px further down already, so the spring of the place draws the way there. */
const LAID_OUT = `{
  scale: 1,
  offsetY: def.derive('way', (read) => (read.get(held) ? 40 : 0)),
  laidOut: 1,
  placeResponse: 0.5,
  placeDamping: 1,
  response: 0.2,
  damping: 1,
}`;

/** `held` says whether the content is there. It leaves when the motion has settled. */
const LEAVES = `{
  scale: def.derive('size', (read) => (read.get(gone) ? 0.5 : 1)),
  opacity: def.derive('shown', (read) => (read.get(gone) ? 0 : 1)),
  response: 0.3,
  damping: 1,
}`;
const UNTIL_MOTION = `
  const gone = def.state.define<boolean>('gone', { initialize: () => false });
  const phase = def.action<[PresenceSample], void>('phase', (run, sample) =>
    run.set(gone, sample.phase === 'absent' || sample.phase === 'unmounting'));
  def.view.presence({ present: held, mode: 'transition', until: 'motion', onSample: phase });`;

function produce(motion, held = 'false', more = '') {
  const source = `import { definePrototype, type PresenceSample } from '@proto.ui/core/authoring';
    export const Panel = definePrototype({ name: 'panel', setup(def) {
      const held = def.state.define<boolean>('held', { initialize: () => ${held} });${more}
      def.expose.action('press', def.action('press', run => run.set(held, true)));
      def.expose.action('release', def.action('release', run => run.set(held, false)));
      ${motion ? `def.view.motion(${motion});` : ''}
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
function component(...parts) {
  const result = produce(...parts);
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
  if (name === 'way') {
    await panel.press();
    await wait(900);
    return ['scale', 'translate', 'filter'].map((key) => root.style.getPropertyValue(key));
  }
  if (name === 'laid') {
    const left = () => parseFloat(getComputedStyle(root).translate.split(' ')[1] ?? 0);
    await panel.press();
    await frame();
    const start = left();
    await wait(1500);
    return [start < -20 && start >= -40, left()];
  }
  if (name === 'hover') {
    root.style.cssText = 'width: 80px; height: 50px';
    const box = root.getBoundingClientRect();
    const spots = [];
    for (const x of [12, 65]) {
      root.dispatchEvent(
        new PointerEvent('pointermove', {
          isPrimary: true,
          pointerType: 'mouse',
          clientX: box.x + x,
          clientY: box.y + 25,
        })
      );
      await frame();
      await frame();
      spots.push(
        Number(/ at ([\d.]+)px/.exec(root.style.getPropertyValue('--proto-ui-touch-light'))?.[1])
      );
    }
    return spots;
  }
  if (name === 'touch') {
    // The pointer goes down near the left edge and is drawn 200 px to the right.
    root.style.cssText = 'width: 80px; height: 50px';
    const own = root.style.cssText;
    const box = root.getBoundingClientRect();
    const send = (to, type, x) =>
      to.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          pointerId: 7,
          clientX: box.x + x,
          clientY: box.y + 25,
        })
      );
    const light = () => getComputedStyle(root, '::after').backgroundImage;
    const spot = () => Math.round(/ at ([\d.]+)px/.exec(light())?.[1]);
    send(root, 'pointerdown', 10);
    const before = light();
    await panel.press();
    for (let i = 0; i < 4; i++) await frame();
    const pressed = [spot(), root.getBoundingClientRect().x - box.x];
    send(window, 'pointermove', 210);
    await wait(1500);
    const drawn = root.getBoundingClientRect();
    const pulled = {
      spot: spot(),
      way: +(drawn.x + drawn.width / 2 - box.x - 40).toFixed(1),
      area: Math.round((drawn.width * drawn.height) / 40),
      longer: drawn.width > 80 && drawn.height < 50,
    };
    send(window, 'pointerup', 210);
    await panel.release();
    await wait(1800);
    const marked = root.hasAttribute('data-touch-light');
    return { before, pressed, pulled, after: light(), own: root.style.cssText === own, marked };
  }
  if (name === 'finger' || name === 'glow') {
    // A real touch drags the root to the left, with and without room to scroll around it.
    root.style.cssText = 'width: 80px; height: 50px';
    const scroller = document.body.insertBefore(
      document.createElement('div'),
      document.body.firstChild
    );
    scroller.style.cssText = 'width: 200px; overflow-x: auto; padding-left: 100px';
    const filler = document.createElement('div');
    filler.style.height = '1px';
    scroller.append(root.parentElement === document.body ? root : host, filler);
    const drag = async (width) => {
      filler.style.width = width;
      scroller.scrollLeft = 0;
      await wait(60);
      const box = root.getBoundingClientRect();
      const [x, y] = [box.x + 60, box.y + 25];
      await window.finger('touchStart', [{ x, y }]);
      await panel.press();
      for (let i = 1; i <= 10; i++) await window.finger('touchMove', [{ x: x - 10 * i, y }]);
      await wait(900);
      const drawn = root.getBoundingClientRect();
      const scrolled = scroller.scrollLeft > 20;
      const pulled = drawn.x + drawn.width / 2 - box.x - 40 + scroller.scrollLeft;
      const lit = root.hasAttribute('data-touch-light');
      await window.finger('touchEnd', []);
      await panel.release();
      await wait(900);
      return { scrolled, pulled: pulled < -1, lit };
    };
    return { room: await drag('900px'), none: await drag('10px') };
  }
  if (name === 'leaves') {
    const there = () => root.isConnected && root.textContent === 'content';
    const shown = () => +getComputedStyle(root).opacity;
    await wait(200);
    await panel.release();
    await wait(80);
    const leaving = [there(), shown() > 0.05 && shown() < 1];
    // It turns back on the way out and leaves again.
    await panel.press();
    await wait(900);
    const back = [there(), shown(), root.style.getPropertyValue('opacity')];
    await panel.release();
    const start = performance.now();
    while (there() && performance.now() - start < 3000) await frame();
    const took = performance.now() - start;
    return { leaving, back, over: took > 150 && took < 1500 };
  }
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
  const touchable = {
    async newPage() {
      const page = await browser.newPage({ hasTouch: true });
      const session = await page.context().newCDPSession(page);
      await page.exposeFunction('finger', (type, touchPoints) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints })
      );
      return page;
    },
  };
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const modules = {
        factor: emitters[target](component(BY_FACTOR)),
        pixels: emitters[target](component(BY_PIXELS)),
        hover: emitters[target](
          component('{ grow: 0, response: 0.4, damping: 0.5, hoverLight: 0.4 }')
        ),
        touch: emitters[target](component(BY_TOUCH)),
        finger: emitters[target](component(BY_TOUCH)),
        glow: emitters[target](component(BY_TOUCH.replace(/pull: .*\n/, ''))),
        way: emitters[target](component(BY_WAY)),
        laid: emitters[target](component(LAID_OUT)),
        leaves: emitters[target](component(LEAVES, 'true', UNTIL_MOTION)),
      };
      const seen = await inputTraces(touchable, target, 'Panel', modules, trace);
      const springs = {
        atRest: 1,
        grew: true,
        kept: true,
        undershoots: true,
        ends: 1,
        inline: '',
        sameLayout: true,
      };
      const touch = {
        before: 'none',
        pressed: [10, 0],
        // 80 * (0.000094 * 70 + 0.00041 * 130)
        pulled: { spot: 80, way: 4.8, area: 100, longer: true },
        after: 'none',
        own: true,
        marked: false,
      };
      assert.deepEqual(seen, {
        factor: springs,
        pixels: springs,
        hover: [12, 65],
        touch,
        finger: {
          room: { scrolled: true, pulled: false, lit: false },
          none: { scrolled: false, pulled: true, lit: true },
        },
        // A part that is only lit keeps the finger too.
        glow: {
          room: { scrolled: true, pulled: false, lit: false },
          none: { scrolled: false, pulled: false, lit: true },
        },
        way: ['1', 'calc(0px) calc(40px)', 'blur(8px)'],
        laid: [true, 0],
        leaves: { leaving: [true, true], back: [true, 1, ''], over: true },
      });
    });
});

test('Flutter paints the size of the root and GPUI reports it', () => {
  const warnings = [];
  const options = { onWarning: (warning) => warnings.push(warning) };
  const part = component(BY_FACTOR);
  assert.match(emitFlutter(part, options), /ProtoRootMotion\(/);
  assert.deepEqual(warnings, []);
  assert.ok(emitGpui(part, options).length > 0);
  assert.deepEqual(
    warnings.map(({ code, category }) => [code, category]),
    [['host-unexpressed', 'host-limit']]
  );
  assert.match(warnings[0].message, /without its scale/);
});

test('GPUI leads the place and the opacity, and content leaves when they rest', () => {
  const warnings = [];
  const emit = (mode) =>
    emitGpui(
      component(
        `{ scale: 1, slideY: def.derive('away', (read) => (read.get(held) ? 0 : 1)),
           opacity: 1, response: 0.3, damping: 1 }`,
        'false',
        `def.view.presence({ present: held, mode: '${mode}', until: 'motion' });`
      ),
      { onWarning: (warning) => warnings.push(warning) }
    );
  assert.match(emit('transition'), /\|\| __pui_motion\.moving\(\)/);
  assert.doesNotMatch(emit('immediate'), /__pui_motion\.moving\(\)/);
  const laid = emitGpui(component(LAID_OUT), { onWarning: (warning) => warnings.push(warning) });
  assert.match(laid, /view_motion_on_way\([\s\S]*Way \{\s*spring: \[0\.5/);
  assert.deepEqual(warnings, []);
});

test('GPUI has no clock for a leave of its own duration', () => {
  assert.throws(
    () =>
      emitGpui(
        component(
          undefined,
          'true',
          `def.view.presence({ present: held, mode: 'transition', duration: 200 });`
        )
      ),
    /presence/
  );
});

test('Flutter reports just the omitted velocity stretch and keeps the size spring', () => {
  const warnings = [];
  const part = component(
    `{ scale: 1.55, response: 0.25, damping: 0.58, stretch: ${touched('stretch')} }`
  );
  const dart = emitFlutter(part, { onWarning: (warning) => warnings.push(warning) });
  assert.match(dart, /ProtoRootMotion\(/);
  assert.doesNotMatch(dart, /stretch:/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /without its stretch/);
});

test('Flutter leaves a root at the place of its layout and says so', () => {
  const warnings = [];
  const part = component(
    '{ scale: 1.5, response: 0.4, damping: 1, offsetY: -12, slideY: 1, followY: 0, laidOut: 1 }'
  );
  const dart = emitFlutter(part, { onWarning: (warning) => warnings.push(warning) });
  assert.match(dart, /ProtoRootMotion\(/);
  assert.doesNotMatch(dart, /offsetY:|slideY:|followY:|laidOut:/);
  for (const name of ['offsetY', 'slideY', 'followY', 'laidOut'])
    assert.ok(
      warnings.some(({ message }) => message.includes(`without its ${name}`)),
      name
    );
});

test('a leave until the motion settles needs a motion', () => {
  assert.throws(
    () => emitters.react(component(undefined, 'true', UNTIL_MOTION)),
    /presence until 'motion' requires def\.view\.motion/
  );
});

test('a constant that no spring can use is a compile error', () => {
  for (const [motion, why] of [
    ['{ scale: 1.2, response: 0, damping: 1 }', 'motion.response must be greater than 0.'],
    ['{ scale: 1.2, response: 0.3, damping: -1 }', 'motion.damping must be greater than 0.'],
    ['{ scale: 1, pull: 2, response: 0.3, damping: 1 }', 'motion.pull must be from 0 to 1.'],
    ['{ scale: 1, stretch: -1, response: 0.3, damping: 1 }', 'motion.stretch must be from 0 to 1.'],
    [
      '{ scale: 1, hoverLight: 1.1, response: 0.3, damping: 1 }',
      'motion.hoverLight must be from 0 to 1.',
    ],
    [
      '{ scale: 1, fromAnchor: 2, response: 0.3, damping: 1 }',
      'motion.fromAnchor must be from 0 to 1.',
    ],
    ['{ scale: 1, followX: 2, response: 0.3, damping: 1 }', 'motion.followX must be from 0 to 1.'],
    ['{ scale: 1, fold: 2, response: 0.3, damping: 1 }', 'motion.fold must be from 0 to 1.'],
    ['{ scale: 1, blur: -1, response: 0.3, damping: 1 }', 'motion.blur must not be negative.'],
    [
      '{ scale: 1, sizeDelay: -1, response: 0.3, damping: 1 }',
      'motion.sizeDelay must not be negative.',
    ],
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
