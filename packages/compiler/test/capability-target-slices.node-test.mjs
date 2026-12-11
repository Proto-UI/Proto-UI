import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { validateComponent } from '../src/targets/validate.ts';

const source = { file: 'capability-target-slices.proto.ts', start: 12, end: 24 };
const binding = (id, type) => ({ id, name: id, type, source });

function component(capability, parameterTypes = []) {
  return {
    version: 6,
    id: 'capability-slice',
    name: 'CapabilitySlice',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [],
    fields: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    capabilities: [{ inputs: [], ...capability, source }],
    behaviors: [
      {
        binding: binding('enabled', 'bool'),
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          { kind: 'return', value: { kind: 'lit', value: { kind: 'bool', value: true } }, source },
        ],
      },
      {
        binding: binding('offset', 'number'),
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'number', bits: '4020000000000000' } },
            source,
          },
        ],
      },
      {
        binding: binding('onSample', 'unit'),
        phase: 'action',
        params: parameterTypes.map((type, index) => binding(`argument${index}`, type)),
        dependencies: [],
        body: [{ kind: 'return', source }],
      },
      {
        binding: binding('label', 'text'),
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'text', value: 'label' } },
            source,
          },
        ],
      },
    ],
    view: { kind: 'element', tag: 'div', children: [], source },
  };
}

const input = (name, fn) => ({ name, fn, source });

function missing(ir, target, detail) {
  // These programs are valid portable IR. Rejection belongs to the target analysis,
  // so clients get the same located result without invoking a source printer.
  assert.doesNotThrow(() => validateComponent(ir));
  assert.throws(
    () => analyzeComponent(ir, target),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, source);
      assert.match(error.message, detail);
      return true;
    }
  );
}

test('target analysis checks supplied capability inputs and policies', () => {
  for (const target of ['gpui']) {
    assert.doesNotThrow(() =>
      analyzeComponent(
        component({ kind: 'positioning', inputs: [input('x', 'offset'), input('y', 'offset')] }),
        target
      )
    );
    missing(
      component({ kind: 'positioning', inputs: [input('sideOffset', 'offset')] }),
      target,
      /positioning input sideOffset/
    );
    missing(
      component({ kind: 'positioning', policies: { placement: 'top' } }),
      target,
      /placement=top/
    );
  }
  assert.doesNotThrow(() =>
    analyzeComponent(
      component({
        kind: 'positioning',
        inputs: [input('sideOffset', 'offset')],
        policies: { placement: 'top' },
      }),
      'react'
    )
  );
});

test('target analysis rejects unsupported callbacks and payloads before emission', () => {
  const callback = component({ kind: 'positioning', callback: 'onSample' });
  missing(callback, 'gpui', /positioning callbacks/);
  missing(callback, 'flutter', /capability positioning/);
  const edit = component({ kind: 'text-control', callback: 'onSample' });
  edit.view.tag = 'native-control';
  missing(edit, 'flutter', /text-control callbacks/);
  const boundary = component({ kind: 'boundary', callback: 'onSample' }, ['text']);
  missing(boundary, 'gpui', /without a payload/);
  assert.doesNotThrow(() => analyzeComponent(boundary, 'flutter'));
  assert.doesNotThrow(() => analyzeComponent(callback, 'vue3'));
});

test('capability metadata and target-specific input slices use the same analysis boundary', () => {
  missing(component({ kind: 'accessible', meta: { role: 'button' } }), 'gpui', /metadata role/);
  const outside = component({
    kind: 'boundary',
    inputs: [input('closeOnOutsidePress', 'enabled')],
    callback: 'onSample',
  });
  missing(outside, 'gpui', /closeOnOutsidePress/);
  assert.doesNotThrow(() => analyzeComponent(outside, 'flutter'));
  const escape = component({
    kind: 'boundary',
    inputs: [input('closeOnEscape', 'enabled')],
    callback: 'onSample',
  });
  missing(escape, 'flutter', /closeOnEscape/);
  assert.doesNotThrow(() => analyzeComponent(escape, 'gpui'));
});

test('Flutter does not accept scroll, portal, control or accessibility options that it ignores', () => {
  for (const declaration of [
    { kind: 'positioning', inputs: [input('x', 'offset'), input('y', 'offset')] },
    { kind: 'scroll', inputs: [input('position', 'offset')] },
    { kind: 'scroll', inputs: [input('preserveAnchor', 'enabled')] },
    { kind: 'overlay', inputs: [input('open', 'enabled'), input('portal', 'enabled')] },
    { kind: 'overlay', inputs: [input('open', 'enabled'), input('container', 'label')] },
    { kind: 'accessible', meta: { role: 'checkbox' } },
    {
      kind: 'presence',
      mode: 'immediate',
      inputs: [input('present', 'enabled'), input('duration', 'offset')],
    },
  ]) {
    const ir = component(declaration);
    missing(ir, 'flutter', /does not implement/);
    assert.doesNotThrow(() => analyzeComponent(ir, 'react'));
  }
  const namedControl = component({ kind: 'text-control', inputs: [input('name', 'label')] });
  namedControl.view.tag = 'native-control';
  missing(namedControl, 'flutter', /text-control input name/);
  assert.doesNotThrow(() => analyzeComponent(namedControl, 'react'));
});

test('portable capability inputs retain group and data-type constraints', () => {
  for (const name of ['x', 'y']) {
    const ir = component({ kind: 'positioning', inputs: [input(name, 'offset')] });
    assert.throws(
      () => validateComponent(ir),
      (error) => {
        assert.equal(error.category, 'invalid-ir');
        assert.match(error.message, /requires inputs x, y together/);
        return true;
      }
    );
  }
  const window = component({
    kind: 'window',
    inputs: [input('keys', 'offset'), input('itemExtent', 'offset')],
  });
  assert.throws(
    () => validateComponent(window),
    (error) => {
      assert.equal(error.category, 'invalid-ir');
      assert.match(error.message, /keys requires text-list/);
      return true;
    }
  );
});
