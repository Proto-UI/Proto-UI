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
    disabled: false,
    readOnly: false,
    placeholder: '',
    name: '',
    maxLength: -1,
    scrollTop: 0,
    scrollLeft: 0,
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
});
