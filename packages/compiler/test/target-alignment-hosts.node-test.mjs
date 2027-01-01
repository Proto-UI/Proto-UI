import assert from 'node:assert/strict';
import test from 'node:test';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
const source = new URL('./fixtures/authoring-overlay/alignment.proto.ts.txt', import.meta.url);
const parts = ['Group', 'Reference', 'Frame', 'Surface', 'Scroll', 'Row'];
async function trace({ target }) {
  const c = window.consumer;
  const style = document.createElement('style');
  style.textContent = `.geo-reference {position:fixed;left:120px;top:180px;width:131px;height:36px}.geo-frame {position:fixed;width:160px}.geo-frame > span{display:none}.geo-surface{width:160px}.geo-row{box-sizing:border-box;width:80px;height:21px}.geo-scroll{overflow:auto}`;
  document.head.append(style);
  const container = document.body.appendChild(document.createElement('div'));
  const { Group, Reference, Frame, Surface, Scroll, Row } = c;
  const render = (h) =>
    h(Group, [h(Reference, []), h(Frame, [h(Surface, [h(Scroll, [h(Row, []), h(Row, [])])])])]);
  if (target === 'react') {
    const root = c.createRoot(container);
    c.flushSync(() => root.render(render((T, kids) => c.createElement(T, null, ...kids))));
  } else if (target === 'vue3')
    c.createApp({ render: () => render((T, kids) => c.h(T, null, () => kids)) }).mount(container);
  else if (target === 'vue2') new c.Vue({ render }).$mount(container);
  else {
    for (const [name, T] of Object.entries({ Group, Reference, Frame, Surface, Scroll, Row }))
      customElements.define('aligned-' + name.toLowerCase(), T);
    container.append(
      render((T, kids) => {
        const el = new T();
        el.append(...kids);
        return el;
      })
    );
  }
  const settle = () =>
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await settle();
  const frame = document.querySelector('.geo-frame');
  const send = async (key) => {
    frame.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
    await settle();
    const rows = [...document.querySelectorAll('.geo-row')];
    return [
      frame.querySelector('span').textContent,
      ...rows.map((el) => el.offsetWidth),
      ...rows.map((el) => Math.round(el.getBoundingClientRect().top)),
    ];
  };
  let moved;
  if (target === 'web-components') {
    const owner = document.querySelector('aligned-frame');
    const first = send('Home');
    owner.parentNode.append(owner);
    moved = (await first).slice(0, 3);
  }
  return [await send('Home'), await send('End'), await send('Escape'), moved];
}
test('committed target alignment replaces and withdraws a portal lease', async (t) => {
  const result = authoredSource(source, 'Alignment');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [host, emit] of Object.entries(emitters))
    await t.test(host, async () => {
      const code = emit(result.component);
      typecheckNativeModule(code, host);
      const { alignment } = await inputTraces(browser, host, parts, { alignment: code }, trace);
      assert.deepEqual(
        alignment[0].slice(0, 4),
        ['applied', 131, 131, 180],
        JSON.stringify(alignment)
      );
      assert.deepEqual(alignment[1], ['applied', 131, 131, 144, 180]);
      assert.deepEqual(alignment[2].slice(1, 3), [80, 80]);
      if (host === 'web-components') assert.deepEqual(alignment[3], ['idle', 80, 80]);
    });
});

test('alignment on a roving overlay keeps inline anchoring independent of size matching', () => {
  for (const size of [false, true]) {
    const result = authoredSource(source, 'Alignment', 'default', (text) =>
      text
        .replace(
          'def.view.positioning({',
          `def.view.focusRoving({navigation:'arrow',orientation:'vertical',entry:'manual'});
        def.view.positioning({ overAnchor: true,`
        )
        .replace(
          'sizeMatch: { reference, targets: rows },',
          `inlineStart: 'target', ${size ? 'sizeMatch: { reference, targets: rows },' : ''}`
        )
    );
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    for (const [host, emit] of Object.entries(emitters)) {
      const code = emit(result.component);
      assert.match(code, /inlineStart:\s*["']target["']/);
      assert.equal(/sizeMatch:/.test(code), size);
      assert.match(code, /overAnchor:/);
      typecheckNativeModule(code, host);
    }
  }
});

test('target alignment warns on native hosts and requires a declaration and typed operands', () => {
  const { component } = authoredSource(source, 'Alignment');
  const positioningFirst = structuredClone(component);
  positioningFirst.components.find((c) => c.name === 'Frame').capabilities.reverse();
  // A native host lines up nothing: it says so, and answers each request without its operands.
  for (const [emit, answer] of [
    [emitGpui, /unsupported-host/],
    [emitFlutter, /_targetAlignment\.ask\(/],
  ])
    for (const candidate of [component, positioningFirst]) {
      const warnings = [];
      const code = emit(candidate, { onWarning: ({ message }) => warnings.push(message) });
      assert.ok(warnings.some((message) => /its target alignment/.test(message)));
      assert.match(code, answer);
      assert.doesNotMatch(code, /layout-viewport|preserve-start/);
    }
  function find(node) {
    if (!node || typeof node !== 'object') return;
    if (node.kind === 'call' && node.cap === 'positioning' && node.args.length) return node;
    for (const child of Object.values(node)) {
      const found = find(child);
      if (found) return found;
    }
  }
  for (const change of [
    (frame) => delete frame.capabilities.find((c) => c.kind === 'positioning').meta.targetAlignment,
    (frame) => delete frame.capabilities.find((c) => c.kind === 'overlay').meta.regions,
    (_, args) => args.pop(),
    (_, args) => (args[0] = args[6]),
    (_, args) => (args[14] = args[4]),
    (_, args) => (args[8] = args[11]),
  ]) {
    const copy = structuredClone(component);
    const frame = copy.components.find((c) => c.name === 'Frame');
    change(frame, find(frame.behaviors).args);
    assert.throws(() => validateComponent(copy), /targetAlignment|overlay family/);
  }
});

test('foreign, forged and retired leases cannot drive positioning or revive stale reports', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const { scope } = await inputTraces(
    browser,
    'web-components',
    ['PartParticipant', 'WebTargetAlignment', 'OverlaySurface', 'observeFocusOutside'],
    {
      scope: `export {PartParticipant} from '@proto.ui/compiler/support/anatomy';export {WebTargetAlignment,OverlaySurface,observeFocusOutside} from '@proto.ui/compiler/support/overlay';`,
    },
    async () => {
      const { PartParticipant, WebTargetAlignment, OverlaySurface, observeFocusOutside } =
        window.consumer;
      const owner = new PartParticipant('frame', true);
      const frame = document.body.appendChild(document.createElement('section'));
      const life = new AbortController();
      owner.attach(frame, life.signal, {});
      const join = (parent, domain = owner.domain) => {
        const el = parent.appendChild(document.createElement('div'));
        const part = new PartParticipant('box', false);
        part.bind(domain);
        const controller = new AbortController();
        part.attach(el, controller.signal, {});
        return { el, controller, read: domain.partsOf('box')[part.indexOfSelf()] };
      };
      const ref = join(document.body),
        surface = join(frame),
        port = join(surface.el),
        row = join(port.el);
      const foreign = join(port.el, new PartParticipant('root', true).domain);
      const binding = new WebTargetAlignment();
      const log = [];
      const attach = (signal) =>
        binding.attach(
          frame,
          owner,
          signal,
          () => true,
          () => {},
          (s) => {
            log.push(s.reason ?? s.status);
            binding.submit(null);
          }
        );
      attach(life.signal);
      const send = (target) =>
        binding.submit({
          surface: surface.read,
          scrollport: port.read,
          blockReference: ref.read,
          inlineReference: ref.read,
          blockTarget: target,
          inlineTarget: target,
          atStart: true,
          atEnd: true,
          constraints: {
            boundary: 'layout-viewport',
            margin: 5,
            minimumTargetSpanCount: 1,
            inlineOverflow: 'preserve-start',
            expandOnScroll: false,
          },
        });
      send(foreign.read);
      send(row.read);
      binding.submit(null);
      await Promise.resolve();
      const layer = new OverlaySurface();
      const host = document.body.appendChild(document.createElement('div'));
      host.append(frame);
      let open = true;
      let measure;
      const outside = [];
      let pressed;
      const press = (el, name) => {
        pressed = name;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      };
      layer.attach(
        {
          listen(_, update) {
            measure = update;
          },
          current: () => ({ measurable: true }),
        },
        frame,
        host,
        life.signal,
        () => ({ open, shown: true, portal: false, boundary: { closeOnOutsidePress: true } }),
        { trigger: () => [ref.el] },
        () => outside.push(pressed),
        undefined,
        binding,
        owner,
        (s) => log.push(s.status)
      );
      send(foreign.read);
      open = false;
      layer.project();
      open = true;
      layer.project();
      await Promise.resolve();
      const stale = log.length;
      measure();
      const focusOutside = [];
      const focusLife = new AbortController();
      const focus = (el, name) => {
        el.tabIndex = -1;
        el.dataset.name = name;
        el.focus();
      };
      observeFocusOutside(
        frame,
        focusLife.signal,
        () => focusOutside.push(document.activeElement.dataset.name),
        { trigger: () => [ref.el] }
      );
      focus(frame, 'initial');
      send(row.read);
      focus(surface.el, 'surface');
      focus(ref.el, 'trigger');
      focus(frame, 'aligned');
      binding.submit(null);
      focus(surface.el, 'surface');
      focus(frame, 'withdrawn');
      focusLife.abort();
      press(frame, 'initial');
      send(row.read);
      press(surface.el, 'surface');
      press(ref.el, 'trigger');
      press(frame, 'aligned');
      send(foreign.read);
      press(frame, 'invalid');
      binding.submit(null);
      press(frame, 'withdrawn');
      attach(life.signal);
      for (const invalid of [
        foreign.read,
        Object.assign(() => ({}), { id: row.read.id }),
        ref.read,
      ]) {
        send(invalid);
        await Promise.resolve();
      }
      const moving = new PartParticipant('moving', false);
      moving.bind(owner.domain);
      const node = port.el.appendChild(document.createElement('div'));
      for (const el of [frame, ref.el, surface.el, port.el, node])
        el.style.cssText = 'width:100px;height:30px';
      let physical = node;
      moving.attach(node, life.signal, {}, undefined, () => physical);
      const member = owner.domain.partsOf('moving')[0];
      send(member);
      physical = null;
      await Promise.resolve();
      await Promise.resolve();
      const replaced = log.pop();
      row.controller.abort();
      send(row.read);
      await Promise.resolve();
      send(foreign.read);
      life.abort();
      attach(new AbortController().signal);
      await Promise.resolve();
      return { log, stale, replaced, outside, focusOutside, active: binding.active };
    }
  );
  assert.deepEqual(scope, {
    log: Array(4).fill('invalid-association'),
    stale: 0,
    replaced: 'missing-target',
    outside: ['aligned', 'invalid'],
    focusOutside: ['aligned'],
    active: false,
  });
});
