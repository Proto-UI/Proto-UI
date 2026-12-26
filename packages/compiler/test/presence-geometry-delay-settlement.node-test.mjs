import assert from 'node:assert/strict';
import test from 'node:test';
import { StructuralPresence } from '@proto.ui/compiler/support/structural-presence';
import { ViewGeometry } from '@proto.ui/compiler/support/view-geometry';
import { createTextControl } from '@proto.ui/compiler/support/native-controls';
import { MaterialSurface } from '@proto.ui/compiler/support/material';

function mockResizeObserver(t) {
  const previous = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  t.after(() => {
    if (previous) globalThis.ResizeObserver = previous;
    else delete globalThis.ResizeObserver;
  });
}

function createGeometryNode() {
  return {
    isConnected: true,
    getClientRects() {
      return [{}];
    },
    getBoundingClientRect() {
      return { width: 120, height: 40 };
    },
  };
}

function createHtmlTextEditor(localName = 'input') {
  let dirty = false;
  let value = '';
  let defaultValue = '';
  let selectionStart = 0;
  let selectionEnd = 0;
  let selectionDirection = 'none';
  const attrs = new Map();
  const listeners = new Map();

  return {
    localName,
    type: localName === 'input' ? 'text' : undefined,
    disabled: false,
    readOnly: false,
    placeholder: '',
    name: '',
    maxLength: -1,
    scrollTop: 0,
    scrollLeft: 0,
    inputMode: '',
    enterKeyHint: '',
    ownerDocument: {
      addEventListener() {},
      removeEventListener() {},
    },
    getRootNode() {
      return {};
    },
    get dirty() {
      return dirty;
    },
    get value() {
      return value;
    },
    set value(next) {
      dirty = true;
      value = String(next);
      selectionStart = value.length;
      selectionEnd = value.length;
    },
    get defaultValue() {
      return defaultValue;
    },
    set defaultValue(next) {
      defaultValue = String(next);
      // Per HTML spec for <input> and <textarea>, changing defaultValue while
      // the dirty value flag is false overwrites the element's live value.
      if (!dirty) {
        value = defaultValue;
        selectionStart = value.length;
        selectionEnd = value.length;
      }
    },
    get selectionStart() {
      return selectionStart;
    },
    get selectionEnd() {
      return selectionEnd;
    },
    get selectionDirection() {
      return selectionDirection;
    },
    setSelectionRange(start, end, direction = 'none') {
      selectionStart = start;
      selectionEnd = end;
      selectionDirection = direction;
    },
    removeAttribute(name) {
      attrs.delete(name);
    },
    addEventListener(type, fn, opts) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
      opts?.signal?.addEventListener(
        'abort',
        () => {
          const cur = listeners.get(type);
          if (!cur) return;
          const idx = cur.indexOf(fn);
          if (idx >= 0) cur.splice(idx, 1);
        },
        { once: true }
      );
    },
    removeEventListener(type, fn) {
      const cur = listeners.get(type);
      if (!cur) return;
      const idx = cur.indexOf(fn);
      if (idx >= 0) cur.splice(idx, 1);
    },
  };
}

const materialStyle = 'bg-background text-foreground';

function createMaterialPalette(t) {
  let snapshot = {
    revision: 0,
    scheme: 'light',
    colors: { background: '#f0f0f0', foreground: '#141414' },
  };
  const listeners = new Set();
  t.after(() => assert.equal(listeners.size, 0));
  return {
    current: () => snapshot,
    publish(next) {
      snapshot = next;
      for (const invalidate of [...listeners]) invalidate();
    },
    subscribe(invalidate) {
      listeners.add(invalidate);
      return () => listeners.delete(invalidate);
    },
  };
}

function commitMaterial(geometry, surface, revision) {
  geometry.publish(revision);
  surface.commitStyle(materialStyle);
  geometry.commit(revision);
}

function createMaterialHostNode() {
  const tokens = new Set(materialStyle.split(' '));
  const inline = new Map();
  const style = {
    getPropertyValue(prop) {
      return inline.get(prop)?.[0] ?? '';
    },
    getPropertyPriority(prop) {
      return inline.get(prop)?.[1] ?? '';
    },
    setProperty(prop, val, pri = '') {
      inline.set(prop, [String(val), String(pri)]);
    },
    removeProperty(prop) {
      inline.delete(prop);
    },
  };
  const computed = {
    display: 'block',
    visibility: 'visible',
    get backgroundColor() {
      return inline.get('background-color')?.[0] || 'rgb(240, 240, 240)';
    },
    color: 'rgb(20, 20, 20)',
    get backgroundImage() {
      return inline.get('background-image')?.[0] || 'none';
    },
    get backdropFilter() {
      return inline.get('backdrop-filter')?.[0] || 'none';
    },
    borderTopLeftRadius: '12px',
    borderTopRightRadius: '12px',
    borderBottomRightRadius: '12px',
    get borderBottomLeftRadius() {
      return style.getPropertyValue('border-bottom-left-radius') || '12px';
    },
    transform: 'none',
    getPropertyValue(prop) {
      if (prop === '-webkit-backdrop-filter') return inline.get('backdrop-filter')?.[0] || 'none';
      return '';
    },
  };
  return {
    isConnected: true,
    classList: { contains: (token) => tokens.has(token), remove: (token) => tokens.delete(token) },
    style,
    ownerDocument: {
      defaultView: {
        devicePixelRatio: 2,
        getComputedStyle() {
          return computed;
        },
      },
    },
    getClientRects() {
      return [{}];
    },
    getBoundingClientRect() {
      return { width: 120, height: 40 };
    },
  };
}

test('StructuralPresence settles mounting and unmounting when delay expires during an uncommitted revision', async (t) => {
  mockResizeObserver(t);
  const node = createGeometryNode();
  const geometry = new ViewGeometry();
  const presence = new StructuralPresence();
  const controller = new AbortController();
  const samples = [];
  let input = { present: true, duration: 10 };

  geometry.attach(node, controller.signal);
  presence.attach(
    geometry,
    controller.signal,
    'transition',
    () => input,
    () => {},
    (sample) => samples.push(sample)
  );

  geometry.publish(1);
  geometry.commit(1);
  assert.deepEqual(
    samples.map((s) => [s.revision, s.phase]),
    [[1, 'mounting']]
  );

  // Publish an unrelated revision before the 10ms timer expires so
  // geometry.current() is undefined when ownedDelay settles.
  geometry.publish(2);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(
    samples.map((s) => [s.revision, s.phase]),
    [[1, 'mounting']]
  );

  // Committing revision 2 with the same intent flushes the deferred settlement.
  geometry.commit(2);
  assert.deepEqual(
    samples.map((s) => [s.revision, s.phase]),
    [
      [1, 'mounting'],
      [2, 'present'],
    ]
  );

  // Same race during unmounting must still settle to absent so content unmounts.
  input = { present: false, duration: 10 };
  geometry.publish(3);
  geometry.commit(3);
  assert.equal(presence.keepsContent(false), true);
  assert.equal(samples.at(-1)?.phase, 'unmounting');

  geometry.publish(4);
  await new Promise((r) => setTimeout(r, 30));
  geometry.commit(4);
  assert.equal(presence.keepsContent(false), false);
  assert.deepEqual(samples.at(-1), { generation: 1, revision: 4, phase: 'absent' });

  // Intent reversal while a settlement is pending drops the stale settlement.
  input = { present: true, duration: 10 };
  geometry.publish(5);
  geometry.commit(5);
  geometry.publish(6);
  await new Promise((r) => setTimeout(r, 30));
  input = { present: false, duration: 0 };
  geometry.commit(6);
  assert.equal(samples.at(-1)?.phase, 'unmounting');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(samples.at(-1)?.phase, 'absent');

  controller.abort();
});

test('StructuralPresence settles when the delay expires during a write that is undone', async (t) => {
  mockResizeObserver(t);
  const geometry = new ViewGeometry();
  const controller = new AbortController();
  const phases = [];
  const input = { present: true, duration: 10 };
  const publish = () => geometry.publishInputs(input.present, input.duration);
  const commit = () => geometry.commitRender([input.present, input.duration], publish);
  const elapse = () => new Promise((resolve) => setTimeout(resolve, 30));

  geometry.attach(createGeometryNode(), controller.signal);
  new StructuralPresence().attach(
    geometry,
    controller.signal,
    'transition',
    () => input,
    () => {},
    (sample) => phases.push(sample.phase)
  );
  publish();
  commit();
  await elapse();
  input.present = false;
  publish();
  commit();
  input.duration = 500;
  publish();
  await elapse();
  assert.deepEqual(phases, ['mounting', 'present', 'unmounting']);
  // The host renders nothing new for the undone write, so no commit follows.
  input.duration = 10;
  publish();
  await Promise.resolve();
  assert.deepEqual(phases, ['mounting', 'present', 'unmounting', 'absent']);
  controller.abort();
});

test('ViewGeometry waits for exactly the writes that a commit does not contain', (t) => {
  mockResizeObserver(t);
  const controller = new AbortController();
  t.after(() => controller.abort());
  /** A view and its live input, which a prop changes without a call. */
  const mount = () => {
    const geometry = new ViewGeometry();
    geometry.attach(createGeometryNode(), controller.signal);
    let live;
    const publish = () => geometry.publishInputs(live);
    const write = (value) => ((live = value), publish());
    const commit = (drawn, { props, during = [] } = {}) => {
      geometry.land();
      assert.equal(geometry.current(), undefined);
      if (props) live = props;
      during.forEach(write);
      assert.equal(geometry.current(), undefined);
      geometry.commitRender([drawn], publish);
    };
    write('A');
    commit('A');
    return { geometry, write, commit };
  };
  const cases = [
    // [writes before the commit, what the commit brings, is the frame of B current?]
    [['B'], {}, true],
    [[], { props: 'B' }, true],
    [['C'], {}, false], // The render left the write out, or the write came after it.
    [['C', 'B'], {}, true],
    [['C'], { props: 'C' }, false],
    [['B'], { during: ['A'] }, false],
    [['B'], { during: ['A', 'C'] }, false],
    [['B'], { during: ['C', 'B'] }, true],
  ];
  for (const [writes, brought, current] of cases) {
    const { geometry, write, commit } = mount();
    const { revision } = geometry.current();
    writes.forEach(write);
    commit('B', brought);
    assert.equal(geometry.current() !== undefined, current, JSON.stringify([writes, brought]));
    write('D');
    commit('D');
    assert.ok(geometry.current().revision > revision);
  }

  // Without a publisher no write reaches the view, so what was drawn is live.
  const quiet = new ViewGeometry();
  quiet.attach(createGeometryNode(), controller.signal);
  quiet.publishInputs('A');
  quiet.commitRender(['B']);
  assert.ok(quiet.current());

  // A list that is computed again on each read is the same list, also with NaN in it.
  const list = mount();
  list.write([NaN, 1]);
  list.commit([NaN, 1]);
  list.write([2]);
  assert.equal(list.geometry.current(), undefined);
  list.write([NaN, 1]);
  assert.ok(list.geometry.current());
});

test('createTextControl preserves live value when defaultValue updates on an undirtied input or textarea', () => {
  for (const tag of ['input', 'textarea']) {
    // 1. Initial mount with controlled empty value + non-empty defaultValue.
    const editorA = createHtmlTextEditor(tag);
    const controlA = createTextControl();
    const acA = new AbortController();
    controlA.update({
      value: { kind: 'present', value: '' },
      defaultValue: 'fallback',
    });
    controlA.attach(editorA, acA.signal);
    assert.equal(editorA.value, '');
    assert.equal(editorA.defaultValue, 'fallback');
    acA.abort();

    // 2. Controlled empty value mounted first, defaultValue added later.
    const editorB = createHtmlTextEditor(tag);
    const controlB = createTextControl();
    const acB = new AbortController();
    controlB.update({ value: { kind: 'present', value: '' } });
    controlB.attach(editorB, acB.signal);
    editorB.scrollTop = 14;
    controlB.update({
      value: { kind: 'present', value: '' },
      defaultValue: 'later',
    });
    assert.equal(editorB.value, '');
    assert.equal(editorB.defaultValue, 'later');
    assert.equal(editorB.scrollTop, 14);
    acB.abort();

    // 3. Uncontrolled mount with empty defaultValue, later defaultValue change must not overwrite value.
    const editorC = createHtmlTextEditor(tag);
    const controlC = createTextControl();
    const acC = new AbortController();
    controlC.update({ defaultValue: '' });
    controlC.attach(editorC, acC.signal);
    controlC.update({ defaultValue: 'later' });
    assert.equal(editorC.value, '');
    assert.equal(editorC.defaultValue, 'later');
    acC.abort();

    // 4. Uncontrolled mount with non-empty defaultValue still initializes both value and defaultValue.
    const editorD = createHtmlTextEditor(tag);
    const controlD = createTextControl();
    const acD = new AbortController();
    controlD.update({ defaultValue: 'initial' });
    controlD.attach(editorD, acD.signal);
    assert.equal(editorD.value, 'initial');
    assert.equal(editorD.defaultValue, 'initial');
    acD.abort();
  }
});

function materialInputs(t) {
  mockResizeObserver(t);
  const palette = createMaterialPalette(t);
  const slot = {
    version: 2,
    shape: { kind: 'rounded-rect', geometry: 'style' },
    source: { kind: 'in-app-backdrop' },
    fallback: { fill: 'style', foreground: 'style' },
  };
  const candidate = {
    intent: 'liquid-glass',
    variant: 'regular',
    tint: 'style-fill',
  };
  const prefs = {
    get(key) {
      if (key === 'preference.forcedColors') return 'none';
      return 'no-preference';
    },
    subscribe() {
      return () => {};
    },
  };
  const providerFacts = {
    backend: 'self-optical',
    profile: 'glass-v1',
    ready: true,
    sourceKind: 'in-app-backdrop',
    staticSupported: true,
    pressDeformationSupported: false,
    variants: ['regular'],
    styleTintVariants: ['regular'],
    tones: [],
    maxSurfacePixels: 1_000_000,
  };
  const sourceFacts = () => ({
    kind: 'in-app-backdrop',
    current: true,
    sameScope: true,
    excludesOwnOutput: true,
  });
  return { palette, slot, candidate, prefs, providerFacts, sourceFacts };
}

function mountMaterial(t) {
  const { palette, slot, candidate, prefs, providerFacts, sourceFacts } = materialInputs(t);
  const root = createMaterialHostNode();
  const geometry = new ViewGeometry();
  const surface = new MaterialSurface();
  const controller = new AbortController();
  const frames = [];
  const releases = [];
  const samples = [];
  geometry.attach(root, controller.signal);
  surface.attach(
    geometry,
    root,
    controller.signal,
    slot,
    () => [candidate],
    (sample) => samples.push(sample),
    prefs,
    {
      palette,
      facts: providerFacts,
      sourceFacts,
      commit: (frame) => frames.push(frame),
      release: (element) => releases.push(element),
    }
  );
  const commit = (authored = materialStyle) => {
    geometry.land();
    surface.commitStyle(authored);
    geometry.commitRender([authored]);
  };
  return { root, geometry, surface, controller, palette, frames, releases, samples, commit };
}

test('MaterialSurface requires the committed style and geometry even when the DOM still matches', (t) => {
  const { root, geometry, surface, controller, palette, frames, releases, samples, commit } =
    mountMaterial(t);
  // Matching classes and computed colours alone cannot authorize a first frame.
  geometry.commitRender([]);
  assert.deepEqual(samples.at(-1).diagnostics, ['unresolved-owned-opaque-fallback']);
  assert.equal(frames.length, 0);
  commit();
  assert.equal(frames.length, 1);
  assert.deepEqual(frames[0].geometry, {
    width: 120,
    height: 40,
    radius: 12,
    dpr: 2,
    axisAligned: true,
  });
  assert.equal(root.style.getPropertyValue('background-color'), 'transparent');

  // A palette notification during a render cannot repaint the previous geometry.
  const previous = samples.at(-1);
  geometry.land();
  palette.publish({ ...palette.current(), revision: 1, scheme: 'dark' });
  assert.equal(samples.at(-1), previous);
  assert.equal(frames.length, 1);
  assert.deepEqual(releases, [root]);
  assert.equal(root.style.getPropertyValue('background-color'), '');
  surface.commitStyle('');
  geometry.commitRender(['']);
  assert.equal(samples.at(-1).decision, 'unavailable');
  assert.deepEqual(samples.at(-1).diagnostics, ['unresolved-owned-opaque-fallback']);
  commit('bg-background');
  assert.equal(frames.length, 1);
  commit();
  assert.equal(frames.length, 2);
  assert.equal(frames.at(-1).scheme, 'dark');

  root.style.setProperty('border-bottom-left-radius', '12px 8px');
  commit();
  assert.deepEqual(samples.at(-1).diagnostics, ['geometry-or-provider-budget-unavailable']);
  assert.equal(root.style.getPropertyValue('background-color'), '');
  root.style.removeProperty('border-bottom-left-radius');
  root.classList.remove('text-foreground');
  commit();
  assert.deepEqual(samples.at(-1).diagnostics, ['unresolved-owned-opaque-fallback']);
  assert.equal(frames.length, 2);
  controller.abort();
});

test('MaterialSurface withdraws stale or mismatched palette paint and recovers on a fresh palette alone', (t) => {
  const { root, controller, palette, frames, releases, samples, commit } = mountMaterial(t);
  const initial = palette.current();
  commit();
  palette.publish({ ...initial, revision: 3, scheme: 'dark' });
  assert.deepEqual(
    frames.map((frame) => frame.scheme),
    ['light', 'dark']
  );
  palette.publish(initial);
  assert.equal(samples.at(-1).decision, 'unavailable');
  assert.deepEqual(releases, [root]);
  assert.equal(root.style.getPropertyValue('background-color'), '');
  // The rejected older snapshot cannot lower the revision required for re-entry.
  palette.publish({ ...initial, revision: 2 });
  assert.equal(frames.length, 2);
  palette.publish({ ...initial, revision: 4, scheme: undefined });
  assert.equal(samples.at(-1).decision, 'opaque-fallback');
  assert.deepEqual(samples.at(-1).diagnostics, ['scheme-missing']);
  palette.publish({ ...initial, revision: 5, colors: { ...initial.colors, foreground: '#000' } });
  assert.deepEqual(samples.at(-1).diagnostics, ['unresolved-owned-opaque-fallback']);
  assert.equal(frames.length, 2);
  palette.publish({ ...initial, revision: 6 });
  assert.equal(samples.at(-1).decision, 'eligible');
  assert.equal(frames.length, 3);
  assert.equal(frames.at(-1).revision, frames[0].revision);
  assert.deepEqual(frames.at(-1).fallback.foreground, [20 / 255, 20 / 255, 20 / 255, 1]);
  controller.abort();
  assert.deepEqual(releases, [root, root]);
  assert.equal(root.style.getPropertyValue('background-color'), '');
});

test('MaterialSurface releases provider after a throwing first commit and on throwing provider switch', (t) => {
  const { palette, slot, candidate, prefs, providerFacts, sourceFacts } = materialInputs(t);

  // Case 1: first commit mutates root and throws -> provider.release(root) must still run.
  const events1 = [];
  const throwingFirst = {
    palette,
    facts: providerFacts,
    sourceFacts,
    commit({ root }) {
      events1.push('commit');
      root.style.setProperty('backdrop-filter', 'blur(8px)');
      throw new Error('boom-first');
    },
    release(root) {
      events1.push('release');
      root.style.removeProperty('backdrop-filter');
    },
  };

  const root1 = createMaterialHostNode();
  const geometry1 = new ViewGeometry();
  const binding1 = new MaterialSurface();
  const ac1 = new AbortController();
  const samples1 = [];
  geometry1.attach(root1, ac1.signal);
  binding1.attach(
    geometry1,
    root1,
    ac1.signal,
    slot,
    () => [candidate],
    (sample) => samples1.push(sample),
    prefs,
    throwingFirst
  );
  commitMaterial(geometry1, binding1, 1);

  assert.deepEqual(events1, ['commit', 'release']);
  assert.equal(root1.style.getPropertyValue('backdrop-filter'), '');
  assert.equal(root1.style.getPropertyValue('background-color'), '');
  assert.equal(samples1.at(-1)?.decision, 'opaque-fallback');
  assert.ok(samples1.at(-1)?.diagnostics.includes('provider-commit-failed'));
  ac1.abort();

  // Case 2: switching from active provider A to provider B whose first commit throws
  // releases both A (before switching) and B (on commit error).
  const events2 = [];
  const providerA = {
    palette,
    facts: providerFacts,
    sourceFacts,
    commit({ root }) {
      events2.push('A:commit');
      root.style.setProperty('backdrop-filter', 'blur(4px)');
    },
    release(root) {
      events2.push('A:release');
      root.style.removeProperty('backdrop-filter');
    },
  };
  const providerB = {
    palette,
    facts: providerFacts,
    sourceFacts,
    commit({ root }) {
      events2.push('B:commit');
      root.style.setProperty('backdrop-filter', 'blur(16px)');
      throw new Error('boom-switch');
    },
    release(root) {
      events2.push('B:release');
      root.style.removeProperty('backdrop-filter');
    },
  };

  const root2 = createMaterialHostNode();
  const geometry2 = new ViewGeometry();
  const binding2 = new MaterialSurface();
  const ac2 = new AbortController();
  const samples2 = [];
  geometry2.attach(root2, ac2.signal);
  binding2.attach(
    geometry2,
    root2,
    ac2.signal,
    slot,
    () => [candidate],
    (sample) => samples2.push(sample),
    prefs,
    providerA
  );
  commitMaterial(geometry2, binding2, 1);
  assert.equal(samples2.at(-1)?.decision, 'eligible');

  binding2.update(prefs, providerB);
  assert.deepEqual(events2, ['A:commit', 'A:release', 'B:commit', 'B:release']);
  assert.equal(root2.style.getPropertyValue('backdrop-filter'), '');
  assert.equal(root2.style.getPropertyValue('background-color'), '');
  assert.equal(samples2.at(-1)?.decision, 'opaque-fallback');
  assert.ok(samples2.at(-1)?.diagnostics.includes('provider-commit-failed'));
  ac2.abort();

  // Case 3: provider.facts.variants reentrantly mutates candidates[0] to a poisoned proxy
  // whose getPrototypeOf() throws during policy resolution -> candidate revalidation stays
  // inside the guarded cleanup boundary, restores the transparent background reservation,
  // releases any previously active provider lease, and reports opaque-fallback.
  const poisonedCandidate = new Proxy(
    {},
    {
      getPrototypeOf() {
        throw new Error('poisoned-candidate-proto');
      },
    }
  );
  const candidates3 = [candidate];
  let mutateOnFactsRead = false;
  const events3 = [];
  const mutatingProvider = {
    palette,
    facts: {
      ...providerFacts,
      get variants() {
        if (mutateOnFactsRead) candidates3[0] = poisonedCandidate;
        return ['regular'];
      },
    },
    sourceFacts,
    commit({ root }) {
      events3.push('commit');
      root.style.setProperty('backdrop-filter', 'blur(6px)');
    },
    release(root) {
      events3.push('release');
      root.style.removeProperty('backdrop-filter');
    },
  };

  // 3a: poisoned candidate on initial frame (never committed) restores reservation and emits fallback.
  mutateOnFactsRead = true;
  const root3a = createMaterialHostNode();
  const geometry3a = new ViewGeometry();
  const binding3a = new MaterialSurface();
  const ac3a = new AbortController();
  const samples3a = [];
  geometry3a.attach(root3a, ac3a.signal);
  binding3a.attach(
    geometry3a,
    root3a,
    ac3a.signal,
    slot,
    () => candidates3,
    (sample) => samples3a.push(sample),
    prefs,
    mutatingProvider
  );
  assert.doesNotThrow(() => {
    commitMaterial(geometry3a, binding3a, 1);
  });
  assert.deepEqual(events3, []);
  assert.equal(root3a.style.getPropertyValue('background-color'), '');
  assert.equal(samples3a.at(-1)?.decision, 'opaque-fallback');
  assert.ok(samples3a.at(-1)?.diagnostics.includes('provider-commit-failed'));
  ac3a.abort();

  // 3b: poisoned candidate on a re-sync after an active commit releases the prior lease cleanly.
  candidates3[0] = candidate;
  mutateOnFactsRead = false;
  const root3b = createMaterialHostNode();
  const geometry3b = new ViewGeometry();
  const binding3b = new MaterialSurface();
  const ac3b = new AbortController();
  const samples3b = [];
  geometry3b.attach(root3b, ac3b.signal);
  binding3b.attach(
    geometry3b,
    root3b,
    ac3b.signal,
    slot,
    () => candidates3,
    (sample) => samples3b.push(sample),
    prefs,
    mutatingProvider
  );
  commitMaterial(geometry3b, binding3b, 1);
  assert.equal(samples3b.at(-1)?.decision, 'eligible');

  mutateOnFactsRead = true;
  assert.doesNotThrow(() => {
    commitMaterial(geometry3b, binding3b, 2);
  });
  assert.deepEqual(events3, ['commit', 'release']);
  assert.equal(root3b.style.getPropertyValue('backdrop-filter'), '');
  assert.equal(root3b.style.getPropertyValue('background-color'), '');
  assert.equal(samples3b.at(-1)?.decision, 'opaque-fallback');
  assert.ok(samples3b.at(-1)?.diagnostics.includes('provider-commit-failed'));
  ac3b.abort();
});

test('MaterialSurface rolls back leaked provider paint styles on throwing/incomplete release and avoids poisoning host baseline on provider switch', (t) => {
  const { palette, slot, candidate, providerFacts, sourceFacts } = materialInputs(t);

  // Case 1: fallback (reducedTransparency -> reduce) and teardown when provider.release() throws
  // before clearing backdrop-filter / background-image must restore host paint baseline.
  let reducedTransparency = 'no-preference';
  let notifyPref = () => {};
  const prefs = {
    get(key) {
      if (key === 'preference.forcedColors') return 'none';
      if (key === 'preference.reducedTransparency') return reducedTransparency;
      return 'no-preference';
    },
    subscribe(_keys, fn) {
      notifyPref = fn;
      return () => {};
    },
  };
  const leakyProvider = {
    palette,
    facts: providerFacts,
    sourceFacts,
    commit({ root }) {
      root.style.setProperty('backdrop-filter', 'blur(8px)');
      root.style.setProperty('background-image', 'linear-gradient(#fff, #eee)');
    },
    release() {
      throw new Error('release crashed before cleanup');
    },
  };
  const root1 = createMaterialHostNode();
  const geometry1 = new ViewGeometry();
  const surface1 = new MaterialSurface();
  const ac1 = new AbortController();
  const samples1 = [];
  geometry1.attach(root1, ac1.signal);
  surface1.attach(
    geometry1,
    root1,
    ac1.signal,
    slot,
    () => [candidate],
    (sample) => samples1.push(sample),
    prefs,
    leakyProvider
  );
  commitMaterial(geometry1, surface1, 1);
  assert.equal(samples1.at(-1)?.decision, 'eligible');
  assert.equal(root1.style.getPropertyValue('backdrop-filter'), 'blur(8px)');
  assert.equal(root1.style.getPropertyValue('background-image'), 'linear-gradient(#fff, #eee)');

  reducedTransparency = 'reduce';
  notifyPref();
  assert.equal(samples1.at(-1)?.decision, 'opaque-fallback');
  assert.equal(root1.style.getPropertyValue('backdrop-filter'), '');
  assert.equal(root1.style.getPropertyValue('background-image'), '');
  ac1.abort();

  // Case 2: teardown via AbortController.abort() with a release() that omits cleanup
  // must clear provider-owned paint while preserving an external host edit.
  reducedTransparency = 'no-preference';
  const root2 = createMaterialHostNode();
  const geometry2 = new ViewGeometry();
  const surface2 = new MaterialSurface();
  const ac2 = new AbortController();
  geometry2.attach(root2, ac2.signal);
  surface2.attach(
    geometry2,
    root2,
    ac2.signal,
    slot,
    () => [candidate],
    () => {},
    prefs,
    {
      palette,
      facts: providerFacts,
      sourceFacts,
      commit({ root }) {
        root.style.setProperty('backdrop-filter', 'blur(8px)');
        root.style.setProperty('background-image', 'linear-gradient(#fff, #eee)');
      },
      release() {
        // intentionally forgets to clear styles
      },
    }
  );
  commitMaterial(geometry2, surface2, 1);
  // External host edits background-image; backdrop-filter remains provider-owned.
  root2.style.setProperty('background-image', 'url(/host.png)');
  ac2.abort();
  assert.equal(root2.style.getPropertyValue('backdrop-filter'), '');
  assert.equal(root2.style.getPropertyValue('background-image'), 'url(/host.png)');

  // Case 3: switching from throwing-release providerA to healthy providerB must not
  // snapshot providerA's leaked backdrop-filter as host baseline and downgrade on next sync.
  const root3 = createMaterialHostNode();
  const geometry3 = new ViewGeometry();
  const surface3 = new MaterialSurface();
  const ac3 = new AbortController();
  const samples3 = [];
  const healthyProviderB = {
    palette,
    facts: providerFacts,
    sourceFacts,
    commit({ root }) {
      root.style.setProperty('backdrop-filter', 'blur(12px)');
    },
    release(root) {
      root.style.removeProperty('backdrop-filter');
    },
  };
  geometry3.attach(root3, ac3.signal);
  surface3.attach(
    geometry3,
    root3,
    ac3.signal,
    slot,
    () => [candidate],
    (sample) => samples3.push(sample),
    prefs,
    leakyProvider
  );
  commitMaterial(geometry3, surface3, 1);
  assert.equal(samples3.at(-1)?.decision, 'eligible');

  surface3.update(prefs, healthyProviderB);
  assert.equal(samples3.at(-1)?.decision, 'eligible');
  assert.equal(root3.style.getPropertyValue('backdrop-filter'), 'blur(12px)');
  assert.equal(root3.style.getPropertyValue('background-image'), '');

  // Second sync must NOT misclassify providerA's old blur(8px) as competing host backdrop paint.
  commitMaterial(geometry3, surface3, 2);
  assert.equal(samples3.at(-1)?.decision, 'eligible');
  assert.equal(root3.style.getPropertyValue('backdrop-filter'), 'blur(12px)');

  ac3.abort();
  assert.equal(root3.style.getPropertyValue('backdrop-filter'), '');
});
