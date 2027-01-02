import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { chromium } from 'playwright-core';
import { PartParticipant } from '@proto.ui/compiler/support/anatomy';
import { bindScrollSurface, createWebMoveGestureHost } from '@proto.ui/compiler/support/viewport';
import {
  createParts,
  webEmitters,
  openDom,
  flush,
  partFile,
  repoRoot,
} from './fixtures/web-hosts.mjs';
import { inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const ids = [
  'base/scroll-area/viewport',
  'shadcn/scroll-area/viewport',
  'base/virtual-list/viewport',
];
const component = createParts(ids, {
  'base/horizontal-composed': `import {definePrototype} from '@proto.ui/core/authoring';
    export default definePrototype({name:'horizontal-composed',setup(def){
      const turned = def.state.define<boolean>('turned', {initialize:()=>false});
      const mode = def.derive<'horizontal'|'vertical'>('axis', read=>read.get(turned)?'vertical':'horizontal');
      const surface = def.view.scroll({mode,projection:'composed'});
      def.expose.action('turn',def.action('turn',run=>{
        run.set(turned,true);
        surface.moveTo(0.25,false);
      }));
      def.expose.state('projection', surface.projection);
      return r=>r.el('div',{},[r.slot()]);
    }});`,
  'base/follow-composed': `import {definePrototype} from '@proto.ui/core/authoring';
    export default definePrototype({name:'follow-composed',setup(def){
      const surface = def.view.scroll({mode:'vertical',follow:'end',projection:'composed'});
      def.expose.action('end',def.action('end',()=>surface.toEnd()));
      return r=>r.el('div',{},[r.slot()]);
    }});`,
  'base/illegal-single-chrome': `import {definePrototype} from '@proto.ui/core/authoring';
    export default definePrototype({name:'illegal-single-chrome',setup(def){
      def.view.scroll({mode:'horizontal',chrome:{}} as never);
      return r=>r.el('div',{},[]);
    }});`,
  'base/illegal-plain-family': `import {createAnatomyFamily,createContextKey,definePrototype} from '@proto.ui/core/authoring';
    const scope=createContextKey<{open:boolean}>('scope');
    const anatomy=createAnatomyFamily('plain',{roles:{root:{},viewport:{}}});
    export default definePrototype({name:'illegal-plain-family',setup(def){
      def.anatomy.claim(anatomy,{role:'viewport'});
      def.context.consumeOptional(scope);
      def.view.scroll({mode:'both',chrome:{scope,anatomy}});
      return r=>r.el('div',{},[]);
    }});`,
  'base/illegal-surface-write': `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({name:'illegal-surface-write',setup(def){
      const surface = def.view.scroll({mode:'both'});
      const write = def.action('write', run => run.set(surface.horizontal.position as never, 1));
      def.expose.action('write', write);
      return r => r.el('div',{},[]);
    }});`,
});

test('scroll facts cannot be written by authored actions', () => {
  assert.throws(() => component('base/illegal-surface-write'), /read-only/);
});

test('dual-axis declarations reject malformed chrome, single-axis inputs and incomplete facts', () => {
  assert.throws(() => component('base/illegal-single-chrome'), /scroll.chrome requires mode both/);
  assert.throws(
    () => component('base/illegal-plain-family'),
    /family that declares its scrollbars/
  );
  const ir = component(ids[0]);
  for (const edit of [
    (cap) => {
      cap.meta.chrome.scope = 'missing';
    },
    (cap) => {
      cap.meta.chrome.thumbRole = 'missing';
    },
    (cap) => {
      cap.meta.chrome.orientationExpose = 'missing';
    },
    (cap) => {
      cap.mode = 'horizontal';
    },
    (_cap, _domain, copy) => {
      copy.families[0].scrollbars.orientation = 'missing';
    },
    (cap) => {
      cap.inputs.push({ name: 'mode', fn: 'missing' });
    },
    (_, domain) => {
      domain.entries.pop();
    },
  ]) {
    const copy = structuredClone(ir);
    edit(
      copy.capabilities.find((c) => c.kind === 'scroll'),
      copy.domains.find((d) => d.kind === 'scroll'),
      copy
    );
    assert.throws(() => webEmitters.react(copy), { code: 'ir-shape' });
  }
  const reordered = structuredClone(ir);
  reordered.domains.find((d) => d.kind === 'scroll').entries.reverse();
  assert.throws(() => webEmitters.react(reordered), { code: 'type-mismatch' });
});

async function mountSurface({ target, name }) {
  const { createRoot, createElement, flushSync, createApp, Vue } = window.consumer;
  const Part = window.consumer[name];
  document.body.innerHTML =
    '<button id="before">Before</button><main></main><button id="after">After</button>';
  const main = document.querySelector('main');
  let instance;
  if (target === 'react') {
    const root = createRoot(main);
    flushSync(() =>
      root.render(
        createElement(Part, {
          ref: (value) => {
            instance = value;
          },
        })
      )
    );
  } else if (target === 'vue2') {
    const vm = new Vue({ render: (h) => h(Part, { ref: 'part' }) }).$mount(
      main.appendChild(document.createElement('div'))
    );
    instance = vm.$refs.part.handle;
  } else if (target === 'vue3') instance = createApp(Part).mount(main);
  else {
    customElements.define('test-scroll-viewport', Part);
    instance = main.appendChild(document.createElement('test-scroll-viewport'));
  }
  const root = main.querySelector('[data-pui-scroll-projection]');
  Object.assign(root.style, { display: 'block', width: '100px', height: '100px' });
  const child = root.appendChild(document.createElement('div'));
  child.style.cssText = 'width:50px;height:50px';
  window.surface = { root, child, instance };
  return root.getAttribute('role');
}

async function checkSurface(page) {
  const focused = () => page.evaluate(() => document.activeElement === window.surface.root);
  const tab = () => page.keyboard.press('Tab');
  const resize = (width, height) =>
    page.evaluate(
      ([w, h]) => {
        Object.assign(window.surface.child.style, { width: w + 'px', height: h + 'px' });
      },
      [width, height]
    );
  await page.waitForFunction(() => window.surface.root.tabIndex === -1);
  await page.locator('#before').focus();
  await tab();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'after');
  await resize(300, 50);
  await page.waitForFunction(
    () => window.surface.root.tabIndex === 0 && window.surface.instance.canScrollRight
  );
  assert.equal(await focused(), false);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focused(), true);
  assert.equal(await page.evaluate(() => window.surface.instance.canScrollDown), false);
  await resize(300, 400);
  await page.waitForFunction(() => window.surface.instance.canScrollDown);
  await page.evaluate(() => {
    const { root } = window.surface;
    root.dir = 'rtl';
    root.scrollLeft = -100;
    root.scrollTop = 150;
  });
  await page.waitForFunction(() => {
    const { instance: s } = window.surface;
    return s.scrollXPosition === 0.5 && s.scrollYPosition === 0.5;
  });
  await page.evaluate(() => {
    window.surface.root.scrollTop = 300;
  });
  await page.waitForFunction(() => !window.surface.instance.canScrollDown);
  assert.deepEqual(
    await page.evaluate(() => {
      const { instance: s } = window.surface;
      return [s.scrollXPosition, s.scrollYPosition, s.canScrollLeft, s.canScrollUp];
    }),
    [0.5, 1, true, true]
  );
  await resize(50, 50);
  await page.waitForFunction(() => window.surface.root.tabIndex === -1);
  assert.equal(await focused(), true);
  await tab();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'after');
  await page.evaluate(() => window.surface.root.focus());
  assert.equal(await focused(), true);
}

test('one-axis composed projection hides scrollbar chrome without losing native scrolling', async (t) => {
  const following = component('base/follow-composed');
  assert.equal(following.capabilities.find((cap) => cap.kind === 'scroll').meta.follow, 'end');
  const ir = component('base/horizontal-composed');
  assert.equal(
    ir.capabilities.find((cap) => cap.kind === 'scroll').policies.projection,
    'composed'
  );
  const { emitFlutter } = await import('../src/targets/flutter.ts');
  const { emitGpui } = await import('../src/targets/gpui.ts');
  assert.match(emitFlutter(ir), /hideSystemBars: true/);
  assert.match(emitGpui(ir), /String::from\("composed"\)/);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(webEmitters))
    await t.test(target, async () => {
      await inputTraces(browser, target, 'Part', { viewport: emit(ir) }, mountSurface, {
        exercise: async (page) => {
          const result = await page.evaluate(() => {
            const { root, child } = window.surface;
            child.style.cssText = 'width:500px;height:500px';
            root.scrollLeft = 80;
            return [
              root.dataset.puiScrollProjection,
              getComputedStyle(root).scrollbarWidth,
              root.scrollLeft,
            ];
          });
          assert.deepEqual(result, ['composed', 'none', 80]);
          await page.evaluate(() => window.surface.instance.turn());
          await page.waitForFunction(() => window.surface.root.scrollTop === 100);
          assert.deepEqual(
            await page.evaluate(() => [
              window.surface.root.dataset.puiScrollProjection,
              getComputedStyle(window.surface.root).scrollbarWidth,
            ]),
            ['composed', 'none']
          );
        },
      });
    });
});

test('dual-axis Web surfaces update independent RTL facts and sequential focus on resize', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const base = component(ids[0]);
  const styled = component(ids[1]);
  const virtual = component(ids[2]);
  assert.equal(virtual.capabilities.filter((cap) => cap.kind === 'scroll').length, 1);
  for (const [target, emit] of Object.entries(webEmitters))
    await t.test(target, async () => {
      typecheckNativeModule(emit(base), target);
      const source = emit(styled);
      typecheckNativeModule(source, target);
      const result = await inputTraces(
        browser,
        target,
        'Part',
        { viewport: source },
        mountSurface,
        { exercise: checkSurface }
      );
      assert.equal(result.viewport, null);
      // The VirtualList viewport inherits the same physical scroll and focus owner.
      const virtualSource = emit(virtual);
      typecheckNativeModule(virtualSource, target);
      const virtualResult = await inputTraces(
        browser,
        target,
        'Part',
        { viewport: virtualSource },
        mountSurface,
        { exercise: checkSurface }
      );
      assert.equal(virtualResult.viewport, null);
    });
});

test('composed tracks skip missing surfaces and retire the drag when a thumb leaves', async (t) => {
  const { window } = openDom();
  const controller = new AbortController();
  t.after(async () => {
    controller.abort();
    await window.happyDOM.close();
  });
  const scopeKey = Symbol('scope');
  const outer = new PartParticipant('root', true, [scopeKey]);
  const inner = new PartParticipant('root', true);
  const domain = outer.domain;
  assert.equal(domain.provides(scopeKey), true);
  assert.equal(domain.provides(Symbol('scope')), false);
  assert.equal(inner.domain.provides(scopeKey), false);
  const element = (parent = document.body) => parent.appendChild(document.createElement('div'));
  const root = element();
  Object.defineProperties(root, {
    clientWidth: { value: 100 },
    clientHeight: { value: 100 },
    scrollWidth: { value: 200 },
    scrollHeight: { value: 400 },
  });
  const control = (direction) => {
    const track = element();
    const thumb = element(track);
    Object.defineProperties(track, { clientWidth: { value: 100 }, clientHeight: { value: 100 } });
    const rail = new PartParticipant('rail', false);
    const grip = new PartParticipant('grip', false);
    rail.bind(domain);
    grip.bind(domain);
    const attachRail = () => rail.attach(track, controller.signal, { direction: () => direction });
    const attach = () => {
      const mount = new AbortController();
      grip.attach(thumb, mount.signal, {});
      return () => mount.abort();
    };
    attachRail();
    return { track, thumb, attach, attachRail, leave: attach() };
  };
  const x = control('horizontal');
  domain.join(
    'rail',
    element(),
    () => assert.fail('no target'),
    () => null
  );
  const y = control('vertical');
  const connect = bindScrollSurface(
    root,
    controller.signal,
    'composed',
    createWebMoveGestureHost(),
    () => {}
  );
  const size = (thumb) => thumb.style.getPropertyValue('--proto-ui-scroll-thumb-size');
  const nested = element();
  const nestedThumb = element(nested);
  inner.domain.join('rail', nested, () => ({ direction: () => 'vertical' }));
  inner.domain.join('grip', nestedThumb, () => ({}));
  const disconnectInner = connect(inner.domain, scopeKey, 'rail', 'grip', 'direction');
  await flush();
  assert.equal(size(nestedThumb), '');
  disconnectInner();
  const off = connect(domain, scopeKey, 'rail', 'grip', 'direction');
  assert.deepEqual([size(x.thumb), size(y.thumb)], ['50px', '25px']);
  document.body.prepend(y.track);
  await flush();
  assert.deepEqual([size(x.thumb), size(y.thumb)], ['50px', '25px']);
  y.thumb.getBoundingClientRect = () =>
    new window.DOMRect(0, 0, 10, Number.parseFloat(size(y.thumb)));
  let captured = false;
  Object.assign(y.thumb, {
    setPointerCapture() {
      captured = true;
    },
    hasPointerCapture() {
      return captured;
    },
    releasePointerCapture() {
      captured = false;
    },
  });
  const pointer = (type, clientY) =>
    y.thumb.dispatchEvent(
      new window.PointerEvent(type, {
        pointerId: 4,
        pointerType: 'mouse',
        isPrimary: true,
        clientY,
        clientX: 5,
        button: 0,
        buttons: 1,
        bubbles: true,
        cancelable: true,
      })
    );
  pointer('pointerdown', 5);
  assert.equal(captured, true);
  pointer('pointermove', 30);
  assert.equal(root.scrollTop, 100);
  assert.equal(root.scrollLeft, 0);
  y.leave();
  await flush();
  assert.equal(captured, false);
  assert.equal(size(y.thumb), '');
  pointer('pointermove', 45);
  assert.equal(root.scrollTop, 100);
  const leave = y.attach();
  await flush();
  assert.equal(size(y.thumb), '25px');
  pointer('pointerdown', 5);
  assert.equal(captured, true);
  x.leave();
  x.attach();
  await flush();
  assert.equal(captured, true, 'replacing an unrelated control keeps the current drag');
  leave();
  y.attach();
  pointer('pointermove', 45);
  assert.equal(root.scrollTop, 100, 'a retired thumb cannot move the surface before refresh');
  await flush();
  assert.equal(captured, false, 'a new thumb lease on the same node retires the drag');
  pointer('pointerdown', 5);
  assert.equal(captured, true);
  y.attachRail();
  assert.equal(captured, false, 'replacing a track releases capture synchronously');
  await flush();
  pointer('pointermove', 45);
  assert.equal(root.scrollTop, 100);
  assert.equal(size(y.thumb), '25px');
  pointer('pointerdown', 5);
  assert.equal(captured, true);
  pointer('pointercancel', 5);
  assert.equal(captured, false);
  off();
  assert.equal(size(x.thumb), '');
  assert.equal(size(y.thumb), '');
  controller.abort();
  assert.equal(root.getAttribute('data-pui-scroll-projection'), null);
});

async function mountNested({ target }) {
  const {
    Root,
    Inner,
    Viewport,
    Track,
    Thumb,
    createRoot,
    createElement,
    flushSync,
    Vue,
    createApp,
    h,
  } = window.consumer;
  const main = document.body.appendChild(document.createElement('main'));
  if (target === 'web-components') {
    for (const [tag, part] of Object.entries({ Root, Inner, Viewport, Track, Thumb }))
      customElements.define('nested-' + tag.toLowerCase(), part);
  }
  function tree(el) {
    const controls = () => [el(Viewport), el(Track, el(Thumb))];
    return el(Root, ...controls(), el(Inner, ...controls()), el(Root, ...controls()));
  }
  if (target === 'react') {
    const reactRoot = createRoot(main);
    flushSync(() =>
      reactRoot.render(tree((part, ...children) => createElement(part, null, ...children)))
    );
  } else if (target === 'vue3') {
    createApp({ render: () => tree((part, ...children) => h(part, null, () => children)) }).mount(
      main
    );
  } else if (target === 'vue2') {
    new Vue({ render: (make) => tree((part, ...children) => make(part, {}, children)) }).$mount(
      main.appendChild(document.createElement('div'))
    );
  } else {
    main.append(
      tree((part, ...children) => {
        const el = new part();
        el.append(...children);
        return el;
      })
    );
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const surfaces = [...main.querySelectorAll('[data-pui-scroll-projection]')];
  const thumbs = surfaces.map((surface, index) => {
    Object.assign(surface.style, { display: 'block', height: '100px', width: '100px' });
    const child = surface.appendChild(document.createElement('div'));
    child.style.height = [200, 250, 400][index] + 'px';
    const track = surface.nextElementSibling;
    Object.assign(track.style, { display: 'block', height: '100px', width: '10px' });
    const thumb = track.firstElementChild;
    Object.assign(thumb.style, { display: 'block', width: '10px', position: 'relative' });
    return thumb;
  });
  window.nestedThumbs = thumbs;
  window.nestedSurfaces = surfaces;
  return surfaces.length;
}

test('only a family root providing the actual Context key binds its own chrome', async (t) => {
  const parts = {
    Root: 'base/scroll-area/root',
    Inner: 'base/scroll-area/no-provider',
    Viewport: ids[1],
    Track: 'base/scroll-area/scrollbar',
    Thumb: 'base/scroll-area/thumb',
  };
  const program = createProtoProgram({
    rootNames: Object.values(parts).map(partFile),
    project: path.join(repoRoot, 'tsconfig.json'),
    sourceOverrides: {
      [partFile(parts.Inner)]: `import {definePrototype} from '@proto.ui/core/authoring';
    import {SCROLL_AREA_FAMILY} from './shared';
    export default definePrototype({name:'inner-without-provider',setup(def){
      def.anatomy.claim(SCROLL_AREA_FAMILY,{role:'root'});
      return r=>r.el('div',{},[r.slot()]);
    }});`,
    },
  });
  const inputs = Object.entries(parts).map(([publicName, id]) => {
    const result = produceComponentIR(program, { fileName: partFile(id), publicName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result;
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(webEmitters))
    await t.test(target, async () => {
      const sharing = await planMultiPartSharing(inputs, target, { pureFunctions: false });
      const imports = Object.fromEntries(sharing.modules.map((m) => [m.specifier, m.text]));
      const names = Object.keys(parts);
      const entry = inputs
        .map(({ component }, index) => {
          const shared = new Map(
            [...sharing.parts[index].shared].map(([key, file]) => [key, 'generated:' + file])
          );
          imports[names[index]] = emit(component, { shared });
          return `export { ${names[index]} } from 'generated:${names[index]}';`;
        })
        .join('\n');
      const result = await inputTraces(browser, target, names, { nested: entry }, mountNested, {
        imports,
        exercise: async (page) => {
          await page.waitForFunction(
            () =>
              window.nestedThumbs.length === 3 &&
              window.nestedThumbs[2].style.getPropertyValue('--proto-ui-scroll-thumb-size') !== '',
            undefined,
            { timeout: 4000 }
          );
          assert.deepEqual(
            await page.evaluate(() =>
              window.nestedThumbs.map((thumb) =>
                thumb.style.getPropertyValue('--proto-ui-scroll-thumb-size')
              )
            ),
            ['50px', '', '25px']
          );
          const [x, y] = await page.evaluate(() => {
            const thumb = window.nestedThumbs[2];
            thumb.scrollIntoView({ block: 'center' });
            const rect = thumb.getBoundingClientRect();
            return [rect.left + 5, rect.top + 5];
          });
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x, y + 25);
          await page.mouse.up();
          assert.deepEqual(
            await page.evaluate(() => window.nestedSurfaces.map((root) => root.scrollTop)),
            [0, 0, 100]
          );
        },
      });
      assert.equal(result.nested, 3);
    });
});
