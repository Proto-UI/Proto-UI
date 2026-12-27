// Behaviour of the Web Component and React Adapters that compiled parts rely on: the root element
// that a prototype gets, exposed state as attributes, preference changes, and 0.4 asHooks inside
// 0.3 prototypes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import * as core from '@proto.ui/core';
import * as coreAuthoring from '@proto.ui/core/authoring';
import { flush, loadSources, openDom } from './fixtures/web-hosts.mjs';

const { window } = openDom();
test.after(() => window.happyDOM.close());

const {
  AdaptToWebComponent,
  setElementProps,
  createDefaultWebMetaGetter,
  createDefaultWebPreferenceSource,
  asAsyncRegionRoot,
  surfaceRoot,
  asSurfaceRoot,
  asTextRoot,
  asLiveRegionRoot,
  asLabelRoot,
  scrollAreaScrollbar,
  asScrollAreaScrollbar,
} = await loadSources(`
  export {
    AdaptToWebComponent,
    setElementProps,
  } from './packages/adapters/web-component/src/index.ts';
  export {
          createDefaultWebMetaGetter,
          createDefaultWebPreferenceSource,
        } from './packages/adapters/base/src/index.ts';
  export * from './packages/prototypes/base/src/async-region/index.ts';
  export * from './packages/prototypes/base/src/surface/index.ts';
  export * from './packages/prototypes/base/src/text/index.ts';
  export * from './packages/prototypes/base/src/live-region/index.ts';
  export * from './packages/prototypes/base/src/label/index.ts';
  export * from './packages/prototypes/base/src/scroll-area/index.ts';
`);
const { definePrototype } = core;

const adapterStyleTokens = (el) =>
  (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean).sort();
const mountWc = async (tag, childText) => {
  const el = window.document.createElement(tag);
  if (childText) el.textContent = childText;
  window.document.body.appendChild(el);
  await flush();
  return el;
};

test('the Web Component Adapter keeps its explicit host independent of child shape', async () => {
  const plainMulti = coreAuthoring.definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'x-w0a-plain-multi',
    setup() {
      return (r) => [r.el('span', {}, ['Lead']), r.slot(), r.el('span', {}, ['Trail'])];
    },
  });
  const styledMulti = coreAuthoring.definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'x-w0a-styled-multi',
    setup() {
      return (r) =>
        r.el('div', { style: coreAuthoring.tw('flex') }, [
          r.el('span', {}, ['A']),
          r.el('span', {}, ['B']),
        ]);
    },
  });
  const tabIndexMulti = coreAuthoring.definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'x-w0a-tabindex-multi',
    setup() {
      return (r) =>
        r.el('div', { tabIndex: 0 }, [r.el('span', {}, ['A']), r.el('span', {}, ['B'])]);
    },
  });
  const sectionMulti = coreAuthoring.definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'x-w0a-section-multi',
    setup() {
      return (r) => r.el('section', {}, [r.el('span', {}, ['A']), r.el('span', {}, ['B'])]);
    },
  });
  const singleSlot = coreAuthoring.definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'x-w0a-single-slot',
    setup() {
      return (r) => r.slot();
    },
  });

  for (const proto of [plainMulti, styledMulti, tabIndexMulti, sectionMulti, singleSlot]) {
    AdaptToWebComponent(proto);
  }

  const elPlain = await mountWc('x-w0a-plain-multi', 'Mid');
  const elStyled = await mountWc('x-w0a-styled-multi');
  const elTab = await mountWc('x-w0a-tabindex-multi');
  const elSection = await mountWc('x-w0a-section-multi');
  const elSingle = await mountWc('x-w0a-single-slot', 'Solo');
  try {
    assert.equal(elPlain.firstElementChild?.tagName, 'SPAN');
    assert.equal(elPlain.lastElementChild?.tagName, 'SPAN');
    assert.equal(elPlain.textContent, 'LeadMidTrail');

    assert.equal(elStyled.firstElementChild?.tagName, 'DIV');
    assert.equal(elStyled.firstElementChild?.getAttribute('data-pui-style'), 'flex');
    assert.equal(elTab.firstElementChild?.tagName, 'DIV');
    assert.equal(elTab.firstElementChild?.getAttribute('tabindex'), '0');
    assert.equal(elSection.firstElementChild?.tagName, 'SECTION');
    // Explicit slot-only children stay on the declared host; no template wrapper is folded.
    assert.equal(elSingle.childElementCount, 0);
    assert.equal(elSingle.textContent, 'Solo');
  } finally {
    for (const el of [elPlain, elStyled, elTab, elSection, elSingle]) el.remove();
  }
});

test('the Web Component Adapter shows exposed state of any type as data attributes', async () => {
  const multiTypeExpose = coreAuthoring.definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'x-w0a-nonbool-expose',
    setup(def) {
      const props = def.props.define({
        orientation: {
          type: 'enum',
          empty: 'fallback',
          options: ['horizontal', 'vertical'],
          default: 'vertical',
        },
        count: { type: 'number', default: 3 },
        active: { type: 'boolean', default: false },
      });
      const orientation = def.state.define('orientation', {
        initialize: (read) => read.get(props.orientation),
      });
      const count = def.state.define('count', {
        initialize: (read) => read.get(props.count),
      });
      const active = def.state.define('active', {
        initialize: (read) => read.get(props.active),
      });
      const sync = def.action('sync', (run) => {
        run.set(orientation, run.get(props.orientation));
        run.set(count, run.get(props.count));
        run.set(active, run.get(props.active));
      });
      def.observe([props.orientation, props.count, props.active], sync);
      def.expose.state('orientation', orientation);
      def.expose.state('count', count);
      def.expose.state('active', active);
      return (r) => r.slot();
    },
  });
  AdaptToWebComponent(multiTypeExpose);

  const elExpose = await mountWc('x-w0a-nonbool-expose');
  try {
    assert.equal(elExpose.getAttribute('data-orientation'), 'vertical');
    assert.equal(elExpose.getAttribute('data-count'), '3');
    assert.equal(elExpose.getAttribute('data-active'), null);

    setElementProps(elExpose, { orientation: 'horizontal', count: 7, active: true });
    await flush();
    assert.equal(elExpose.getAttribute('data-orientation'), 'horizontal');
    assert.equal(elExpose.getAttribute('data-count'), '7');
    assert.equal(elExpose.getAttribute('data-active'), '');
  } finally {
    elExpose.remove();
  }

  AdaptToWebComponent(scrollAreaScrollbar);
  const elBar = await mountWc('base-scroll-area-scrollbar');
  try {
    assert.equal(elBar.getAttribute('data-orientation'), 'vertical');
    setElementProps(elBar, { orientation: 'horizontal' });
    await flush();
    assert.equal(elBar.getAttribute('data-orientation'), 'horizontal');
  } finally {
    elBar.remove();
  }

  let capturedHandle = null;
  const bridgedScrollbar = core.definePrototype({
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
    },
    name: 'x-w0a-bridged-scrollbar',
    modules: asScrollAreaScrollbar.modules,
    setup(def) {
      const inherited = asScrollAreaScrollbar();
      capturedHandle = inherited.stateHandles?.orientation ?? null;
      def.rule({
        when: (w) => w.state(inherited.stateHandles.orientation).eq('horizontal'),
        intent: (i) => i.feedback.style.use(core.tw('flex-col')),
      });
      return inherited.render;
    },
  });
  AdaptToWebComponent(bridgedScrollbar);
  const elBridged = await mountWc('x-w0a-bridged-scrollbar');
  try {
    assert.ok(capturedHandle, 'bridged asScrollAreaScrollbar must expose stateHandles.orientation');
    assert.equal(capturedHandle.get(), 'vertical');
    assert.equal(elBridged.getAttribute('data-orientation'), 'vertical');
    assert.equal(
      adapterStyleTokens(elBridged).includes('data-[orientation=horizontal]:flex-col'),
      true,
      'rule-expose-state-web compiles string orientation rule to data-[orientation=horizontal]:flex-col'
    );

    setElementProps(elBridged, { orientation: 'horizontal' });
    await flush();
    assert.equal(capturedHandle.get(), 'horizontal');
    assert.equal(elBridged.getAttribute('data-orientation'), 'horizontal');
  } finally {
    elBridged.remove();
  }
});

test('0.3 prototypes compose the AsyncRegion and Surface asHooks', async () => {
  // Verify 0.3 bridged defineAsHook consumers and bare-slot passive Web Component DOM preservation.
  for (const hook of [asAsyncRegionRoot, asSurfaceRoot]) {
    assert.equal(hook.kind, 'asHook');
    assert.ok(Array.isArray(hook.modules));
    assert.equal(Object.isFrozen(hook.modules), true);
  }

  let capturedBusyHandle;
  const BridgedAsync = definePrototype({
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
    },
    name: 'x-slice3-bridged-async',
    modules: asAsyncRegionRoot.modules,
    setup() {
      const inherited = asAsyncRegionRoot();
      capturedBusyHandle = inherited.stateHandles?.busy;
      return inherited.render;
    },
  });
  const BridgedSurface = definePrototype({
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
    },
    name: 'x-slice3-bridged-surface',
    setup() {
      const inherited = asSurfaceRoot();
      return inherited.render;
    },
  });

  AdaptToWebComponent(BridgedAsync);
  AdaptToWebComponent(BridgedSurface);
  AdaptToWebComponent(surfaceRoot);

  const bridgedAsyncEl = window.document.createElement('x-slice3-bridged-async');
  const control = window.document.createElement('button');
  control.textContent = 'Retry';
  bridgedAsyncEl.append(control);
  window.document.body.appendChild(bridgedAsyncEl);
  await flush();
  assert.equal(typeof capturedBusyHandle?.get, 'function');
  assert.equal(bridgedAsyncEl.getAttribute('aria-busy'), 'false');
  assert.equal(bridgedAsyncEl.firstChild, control);
  setElementProps(bridgedAsyncEl, { busy: true });
  await flush();
  assert.equal(bridgedAsyncEl.getAttribute('aria-busy'), 'true');
  assert.equal(capturedBusyHandle.get(), true);
  assert.equal(bridgedAsyncEl.firstChild, control);
  setElementProps(bridgedAsyncEl, {});
  await flush();
  assert.equal(bridgedAsyncEl.getAttribute('aria-busy'), 'false');
  assert.equal(capturedBusyHandle.get(), false);
  bridgedAsyncEl.remove();

  for (const tag of ['base-surface-root', 'x-slice3-bridged-surface']) {
    const el = window.document.createElement(tag);
    const child = window.document.createElement('span');
    child.textContent = 'Passive';
    el.append(child);
    window.document.body.appendChild(el);
    await flush();
    setElementProps(el, { variant: 'solid', radius: 'full', fade: true });
    await flush();
    setElementProps(el, {});
    await flush();
    assert.equal(
      el.firstChild,
      child,
      `${tag} must preserve direct slotted child without wrapper div`
    );
    assert.equal(el.hasAttribute('role'), false, `${tag} must not synthesize role`);
    el.remove();
  }
});

test('0.3 prototypes compose the Text, LiveRegion and Label asHooks', async () => {
  // 4. Verify 0.3 bridged defineAsHook interoperability on Web Component Adapter
  for (const hook of [asTextRoot, asLiveRegionRoot, asLabelRoot]) {
    assert.equal(hook.kind, 'asHook');
    assert.ok(Array.isArray(hook.modules));
    assert.equal(Object.isFrozen(hook.modules), true);
  }

  const BridgedText = definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'x-wave4a-bridged-text',
    modules: asTextRoot.modules,
    setup() {
      const inherited = asTextRoot();
      return inherited.render;
    },
  });
  const BridgedLiveRegion = definePrototype({
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
    },
    name: 'x-wave4a-bridged-live-region',
    modules: asLiveRegionRoot.modules,
    setup() {
      const inherited = asLiveRegionRoot();
      return inherited.render;
    },
  });
  const BridgedLabel = definePrototype({
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
    },
    name: 'x-wave4a-bridged-label',
    modules: asLabelRoot.modules,
    setup() {
      const inherited = asLabelRoot();
      return inherited.render;
    },
  });

  AdaptToWebComponent(BridgedText);
  AdaptToWebComponent(BridgedLiveRegion);
  AdaptToWebComponent(BridgedLabel);

  const bText = window.document.createElement('x-wave4a-bridged-text');
  const textSpan = window.document.createElement('span');
  textSpan.textContent = 'Bridged text';
  bText.append(textSpan);
  window.document.body.appendChild(bText);
  await flush();
  assert.equal(bText.firstChild, textSpan);
  assert.equal(bText.hasAttribute('role'), false);
  bText.remove();

  const bLive = window.document.createElement('x-wave4a-bridged-live-region');
  bLive.textContent = 'Alert payload';
  window.document.body.appendChild(bLive);
  await flush();
  assert.equal(bLive.getAttribute('role'), 'status');
  assert.equal(bLive.getAttribute('aria-live'), 'polite');
  assert.equal(bLive.getAttribute('aria-atomic'), 'true');
  setElementProps(bLive, { politeness: 'assertive', atomic: false });
  assert.equal(bLive.getAttribute('role'), 'alert');
  assert.equal(bLive.getAttribute('aria-live'), 'assertive');
  assert.equal(bLive.getAttribute('aria-atomic'), 'false');
  bLive.remove();

  const bLabel = window.document.createElement('x-wave4a-bridged-label');
  bLabel.textContent = 'Bridged label';
  window.document.body.appendChild(bLabel);
  await flush();
  assert.deepEqual(adapterStyleTokens(bLabel), ['select-none']);
  setElementProps(bLabel, { activation: false });
  bLabel.update();
  await flush();
  assert.deepEqual(adapterStyleTokens(bLabel), []);
  bLabel.remove();
});

test('createDefaultWebPreferenceSource invalidates preference.colorScheme on post-mount .dark class and data-theme toggles', async (t) => {
  const window = new Window();
  t.after(() => window.close());
  const doc = window.document;
  const getter = createDefaultWebMetaGetter(doc);
  const source = createDefaultWebPreferenceSource(getter, doc);
  assert.ok(source, 'expected default web preference source for live document');

  let invalidations = 0;
  const off = source.subscribe(['preference.colorScheme'], () => {
    invalidations += 1;
  });
  const initial = getter('preference.colorScheme');

  doc.documentElement.classList.add('dark');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(getter('preference.colorScheme'), 'dark');
  assert.equal(invalidations, initial === 'dark' ? 0 : 1);

  const afterDark = invalidations;
  doc.documentElement.classList.remove('dark');
  doc.documentElement.setAttribute('data-theme', 'light');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(getter('preference.colorScheme'), 'light');
  assert.equal(invalidations, afterDark + 1);

  doc.documentElement.setAttribute('data-theme', 'dark');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(getter('preference.colorScheme'), 'dark');
  assert.equal(invalidations, afterDark + 2);

  off();
  doc.documentElement.removeAttribute('data-theme');
  doc.documentElement.classList.add('light');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(invalidations, afterDark + 2, 'observer must stop notifying after unsubscribe');
});
