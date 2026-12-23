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

function createMaterialHostNode() {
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
    transform: 'none',
    getPropertyValue(prop) {
      if (prop === '-webkit-backdrop-filter') return inline.get('backdrop-filter')?.[0] || 'none';
      return '';
    },
  };
  return {
    isConnected: true,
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
  geometry.commit(0);
  await elapse();
  input.present = false;
  publish();
  geometry.commit(1);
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

test('ViewGeometry keeps waiting for a write that a late commit does not contain', (t) => {
  mockResizeObserver(t);
  const controller = new AbortController();
  const open = () => {
    const geometry = new ViewGeometry();
    geometry.attach(createGeometryNode(), controller.signal);
    geometry.publishInputs('A');
    geometry.commit(0);
    return geometry;
  };
  /** What a host does with a render: it publishes the rendered inputs, then commits. */
  const land = (geometry, inputs, revision) => {
    geometry.publishInputs(inputs);
    geometry.commit(revision);
  };
  t.after(() => controller.abort());

  // B renders, A is written again, then the commit of B lands.
  const undone = open();
  undone.publishInputs('B');
  const renderedB = undone.revisionFor('B');
  undone.publishInputs('A');
  assert.equal(undone.current()?.revision, 0);
  land(undone, 'B', renderedB);
  assert.equal(undone.current(), undefined);
  land(undone, 'A', undone.revisionFor('A'));
  assert.ok(undone.current().revision > renderedB);

  // An unrelated render of A lands after C was written.
  const unrelated = open();
  const renderedA = unrelated.revisionFor('A');
  unrelated.publishInputs('C');
  land(unrelated, 'A', renderedA);
  assert.equal(unrelated.current(), undefined);
  land(unrelated, 'C', unrelated.revisionFor('C'));
  assert.ok(unrelated.current());

  // The same write is undone before that render, which then has nothing left to wait for.
  unrelated.publishInputs('D');
  unrelated.publishInputs('C');
  land(unrelated, 'C', unrelated.revisionFor('C'));
  assert.ok(unrelated.current());

  // While B commits, a child writes A back and then C. The commit still shows B, not C.
  const nested = open();
  nested.publishInputs('B');
  const shown = nested.revisionFor('B');
  nested.publishInputs('B');
  nested.publishInputs('A');
  nested.publishInputs('C');
  nested.commit(shown);
  nested.publishInputs('C');
  assert.equal(nested.current(), undefined);
  land(nested, 'C', nested.revisionFor('C'));
  assert.ok(nested.current());

  // A list that is computed again on each read is the same list, also with NaN in it.
  const list = open();
  land(list, [NaN, 1], list.revisionFor([NaN, 1]));
  list.publishInputs([2]);
  list.publishInputs([NaN, 1]);
  assert.ok(list.current());
  controller.abort();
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

test('MaterialSurface releases provider after a throwing first commit and on throwing provider switch', (t) => {
  mockResizeObserver(t);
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

  // Case 1: first commit mutates root and throws -> provider.release(root) must still run.
  const events1 = [];
  const throwingFirst = {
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
  geometry1.publish(1);
  geometry1.commit(1);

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
  geometry2.publish(1);
  geometry2.commit(1);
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
    geometry3a.publish(1);
    geometry3a.commit(1);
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
  geometry3b.publish(1);
  geometry3b.commit(1);
  assert.equal(samples3b.at(-1)?.decision, 'eligible');

  mutateOnFactsRead = true;
  assert.doesNotThrow(() => {
    geometry3b.publish(2);
    geometry3b.commit(2);
  });
  assert.deepEqual(events3, ['commit', 'release']);
  assert.equal(root3b.style.getPropertyValue('backdrop-filter'), '');
  assert.equal(root3b.style.getPropertyValue('background-color'), '');
  assert.equal(samples3b.at(-1)?.decision, 'opaque-fallback');
  assert.ok(samples3b.at(-1)?.diagnostics.includes('provider-commit-failed'));
  ac3b.abort();
});

test('MaterialSurface rolls back leaked provider paint styles on throwing/incomplete release and avoids poisoning host baseline on provider switch', (t) => {
  mockResizeObserver(t);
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
  geometry1.publish(1);
  geometry1.commit(1);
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
  geometry2.publish(1);
  geometry2.commit(1);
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
  geometry3.publish(1);
  geometry3.commit(1);
  assert.equal(samples3.at(-1)?.decision, 'eligible');

  surface3.update(prefs, healthyProviderB);
  assert.equal(samples3.at(-1)?.decision, 'eligible');
  assert.equal(root3.style.getPropertyValue('backdrop-filter'), 'blur(12px)');
  assert.equal(root3.style.getPropertyValue('background-image'), '');

  // Second sync must NOT misclassify providerA's old blur(8px) as competing host backdrop paint.
  geometry3.publish(2);
  geometry3.commit(2);
  assert.equal(samples3.at(-1)?.decision, 'eligible');
  assert.equal(root3.style.getPropertyValue('backdrop-filter'), 'blur(12px)');

  ac3.abort();
  assert.equal(root3.style.getPropertyValue('backdrop-filter'), '');
});
