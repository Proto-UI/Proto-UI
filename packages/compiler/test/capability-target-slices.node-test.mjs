import assert from 'node:assert/strict';
import test from 'node:test';
import { capabilitySupported } from '../src/capabilities.ts';
import { analyzeComponent } from '../src/middle.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';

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

test('style rules require a root that receives the selected host style binding', () => {
  const ir = component({
    kind: 'style-rule',
    inputs: [input('when', 'enabled'), input('style', 'tokens')],
  });
  ir.behaviors.push({
    binding: binding('tokens', 'tokens'),
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'return',
        value: { kind: 'lit', value: { kind: 'tokens', values: ['active'] } },
        source,
      },
    ],
  });
  const viewSource = { ...source, start: 40, end: 60 };
  const slot = { ...ir, view: { kind: 'slot', source: viewSource } };
  const svg = {
    ...ir,
    view: { kind: 'svg', tag: 'svg', attributes: [], children: [], source: viewSource },
  };
  const styled = (program, target) => {
    const facts = analyzeComponent(program, target).bodies.get(program.id);
    assert.equal(facts.realizations.get('style-rule').role, 'translated', target);
    assert.ok(facts.reachedBehaviors.has('tokens'), target);
  };
  const web = ['react', 'vue2', 'vue3', 'web-components'];
  for (const target of [...web, 'gpui', 'flutter']) {
    styled(ir, target);
    missing(slot, target, /style-rule on root kind slot/);
    if (target === 'web-components') styled(svg, target);
    else missing(svg, target, /style-rule on root kind svg/);
  }
  for (const control of [
    { kind: 'text-control', inputs: [] },
    { kind: 'image-view', inputs: [input('src', 'label')] },
  ]) {
    const native = {
      ...ir,
      view: { ...ir.view, tag: 'native-control', source: viewSource },
      capabilities: [{ ...control, source: viewSource }, ...ir.capabilities],
    };
    for (const target of web) styled(native, target);
    missing(native, 'flutter', /style-rule on root kind native-control/);
    const plain = { ...native, capabilities: native.capabilities.slice(0, 1) };
    const facts = analyzeComponent(plain, 'flutter').bodies.get(plain.id);
    assert.equal(facts.realizations.get(control.kind).role, 'native');
  }
});

test('host selection records only reached implementations and applies their storage requirements', () => {
  const ir = component({ kind: 'focus' });
  for (const [target, role, mechanism, sync] of [
    ['react', 'translated', 'createFocusTarget', true],
    ['vue2', 'translated', 'createFocusTarget', true],
    ['vue3', 'translated', 'createFocusTarget', true],
    ['web-components', 'translated', 'createFocusTarget', true],
    ['gpui', 'native', 'FocusHandle', false],
    ['flutter', 'native', 'FocusNode', false],
  ]) {
    const facts = analyzeComponent(ir, target).bodies.get(ir.id);
    assert.deepEqual([...facts.realizations.keys()], ['focus'], target);
    const selected = facts.realizations.get('focus');
    assert.equal(selected.role, role, target);
    assert.equal(selected.mechanism, mechanism, target);
    assert.equal(facts.needsSyncRecord, sync, target);
    if (sync) assert.match(selected.reason, /focus-visible/);
  }
  const scope = component({ kind: 'focusScope' });
  missing(scope, 'gpui', /scoped entry or restoration/);
  assert.equal(capabilitySupported('focusScope', 'gpui'), false);
  assert.equal(
    analyzeComponent(scope, 'flutter').bodies.get(scope.id).realizations.get('focusScope')
      .mechanism,
    'FocusScope'
  );
});

test('authored viewport options reserve the renderer only on hosts with a renderer prop', () => {
  const result = authoredSource(
    new URL('./fixtures/authoring-presentation/presentation.proto.ts.txt', import.meta.url),
    'Rows',
    'Rows'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  for (const target of ['react', 'vue2', 'vue3', 'web-components']) {
    const unit = analyzeComponent(ir, target);
    const selected = unit.bodies.get(ir.id).realizations;
    assert.equal(selected.get('scroll').role, 'translated');
    assert.equal(selected.get('window').role, 'emulated');
    assert.match(selected.get('window').reason, /keyed range/);
    assert.deepEqual(
      unit.bodies.get(ir.id).reservedProps,
      target === 'react' || target === 'web-components' ? ['renderItem'] : []
    );
  }
  const scroll = ir.capabilities.find((cap) => cap.kind === 'scroll');
  for (const [target, detail] of [
    ['gpui', /scroll sampling/],
    ['flutter', /scroll input preserveAnchor/],
  ]) {
    assert.throws(
      () => analyzeComponent(ir, target),
      (error) => {
        assert.equal(error.category, 'backend-missing');
        assert.deepEqual(error.source, scroll.source);
        assert.deepEqual(error.bindings, [ir.id, scroll.callback]);
        assert.match(error.message, detail);
        return true;
      }
    );
  }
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
