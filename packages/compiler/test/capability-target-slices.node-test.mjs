import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { TARGET_DESCRIPTIONS } from '../src/target-description.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';

const source = { file: 'capability-target-slices.proto.ts', start: 12, end: 24 };
const binding = (id, type) => ({ id, name: id, type, source });

function component(capability, parameterTypes = []) {
  return {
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
      source,
    },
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

function selected(ir, target, kind = ir.capabilities[0].kind) {
  const facts = analyzeComponent(ir, target).bodies.get(ir.id);
  assert.ok(facts.realizations.has(kind), `${target}:${kind}`);
  assert.equal(facts.realizations.get(kind), TARGET_DESCRIPTIONS[target].realizations[kind]);
  return facts;
}

function missing(ir, target, detail) {
  // These programs are valid portable IR. Rejection belongs to the target analysis,
  // so clients get the same located result without invoking a source printer.
  validateComponent(ir);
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

test('unknown capability kinds fail IR validation at the declaration before host selection', () => {
  const declaration = { ...source, start: 40, end: 60 };
  for (const kind of ['unregistered', 'constructor', 'toString', '__proto__']) {
    const ir = component({ kind, callback: 'unresolved' });
    ir.capabilities[0].source = declaration;
    assert.throws(
      () => analyzeComponent(ir, 'react'),
      { code: 'ir-shape', category: 'invalid-ir', source: declaration, bindings: [ir.id] },
      kind
    );
  }
});

test('target analysis checks supplied capability inputs and policies', () => {
  selected(
    component({ kind: 'positioning', inputs: [input('x', 'offset'), input('y', 'offset')] }),
    'gpui'
  );
  missing(
    component({ kind: 'positioning', inputs: [input('sideOffset', 'offset')] }),
    'gpui',
    /positioning input sideOffset/
  );
  missing(
    component({ kind: 'positioning', policies: { placement: 'top' } }),
    'gpui',
    /placement=top/
  );
  selected(
    component({
      kind: 'positioning',
      inputs: [input('sideOffset', 'offset')],
      policies: { placement: 'top' },
    }),
    'react'
  );
});

test('target analysis rejects unsupported callbacks and payloads before emission', () => {
  const callback = component({ kind: 'positioning', callback: 'onSample' });
  selected(component({ kind: 'positioning' }), 'gpui');
  missing(callback, 'gpui', /positioning callbacks/);
  missing(callback, 'flutter', /capability positioning/);
  selected(callback, 'vue3');
  const edit = component({ kind: 'text-control', callback: 'onSample' });
  edit.view = { kind: 'empty', source };
  edit.rootSurface.resolution = { kind: 'declared', tag: 'input' };
  const control = component({ kind: 'text-control' });
  control.view = edit.view;
  control.rootSurface = edit.rootSurface;
  selected(control, 'flutter');
  selected(edit, 'flutter');
  const boundary = component({ kind: 'boundary', callback: 'onSample' }, ['text']);
  selected(component({ kind: 'boundary', callback: 'onSample' }), 'gpui');
  missing(boundary, 'gpui', /without a payload/);
  selected(boundary, 'flutter');
});

test('a warning handler cannot change an already checked view before emission', () => {
  const ir = component({ kind: 'accessible', inputs: [input('busy', 'enabled')] });
  assert.throws(
    () =>
      analyzeComponent(ir, 'flutter', () => {
        ir.view.tag = 'section';
      }),
    /component changed during warning delivery/
  );
  const next = analyzeComponent(ir, 'flutter', () => {});
  assert.equal(next.ir.view.tag, 'section');
});

test('uncached inputs are validated again after warnings without delivering them twice', () => {
  const ir = component({ kind: 'accessible', inputs: [input('busy', 'enabled')] });
  ir.extra = ir;
  let delivered = 0;
  const checked = analyzeComponent(ir, 'flutter', () => delivered++);
  assert.equal(delivered, 1);
  assert.deepEqual(checked.ir.capabilities[0].inputs, []);
  assert.throws(
    () =>
      analyzeComponent(ir, 'flutter', () => {
        ir.view = null;
      }),
    /field view must be an object/
  );
});

test('uncached warning handlers cannot introduce an unreported omission', () => {
  const ir = component({ kind: 'accessible', inputs: [input('busy', 'enabled')] });
  ir.extra = ir;
  assert.throws(
    () =>
      analyzeComponent(ir, 'flutter', () => {
        ir.capabilities[0].meta = { relations: [{ key: 'describedBy', target: 'help' }] };
      }),
    /component changed during warning delivery/
  );
});

test('capability metadata and target-specific input slices use the same analysis boundary', () => {
  // GPUI admits the roles AccessKit has; the generic role would drop the node from its tree.
  selected(component({ kind: 'accessible', meta: { role: 'checkbox' } }), 'gpui');
  missing(
    component({ kind: 'accessible', meta: { role: 'generic' } }),
    'gpui',
    /metadata role=generic/
  );
  selected(component({ kind: 'accessible', callback: 'onSample' }), 'gpui');
  const busy = component({ kind: 'accessible', inputs: [input('busy', 'enabled')] });
  selected(busy, 'gpui');
  const busyWarnings = [];
  const delivered = [];
  const loweredBusy = analyzeComponent(busy, 'flutter', (warning, ...extra) => {
    delivered.push(extra);
    busyWarnings.push(warning);
  });
  assert.deepEqual(delivered, [[]]);
  assert.notEqual(busyWarnings[0].source, source);
  assert.deepEqual(busyWarnings[0].source, source);
  assert.throws(() => busyWarnings[0].bindings.pop(), TypeError);
  assert.throws(() => {
    busyWarnings[0].source.start = 0;
  }, TypeError);
  assert.throws(() => loweredBusy.warnings.pop(), TypeError);
  assert.throws(() => {
    busyWarnings[0].message = 'erased';
  }, TypeError);
  assert.throws(() => analyzeComponent(busy, 'flutter'), /without its accessible busy/);
  assert.deepEqual(
    busyWarnings.map(({ code, category }) => [code, category]),
    [['host-unexpressed', 'host-limit']]
  );
  assert.deepEqual(loweredBusy.ir.capabilities[0].inputs, []);
  const outside = component({
    kind: 'boundary',
    inputs: [input('closeOnOutsidePress', 'enabled')],
    callback: 'onSample',
  });
  missing(outside, 'gpui', /closeOnOutsidePress/);
  selected(outside, 'flutter');
  const escape = component({
    kind: 'boundary',
    inputs: [input('closeOnEscape', 'enabled')],
    callback: 'onSample',
  });
  missing(escape, 'flutter', /closeOnEscape/);
  selected(escape, 'gpui');
});

test('pruning a Flutter relation retains non-enumerable accessible metadata', () => {
  const meta = { relations: [{ key: 'describedBy', target: 'help' }] };
  Object.defineProperty(meta, 'role', { value: 'button' });
  Object.defineProperty(meta, 'nameFromContent', { value: true });
  const ir = component({ kind: 'accessible', meta });
  const warnings = [];
  const unit = analyzeComponent(ir, 'flutter', (warning) => warnings.push(warning));
  assert.deepEqual(unit.ir.capabilities[0].meta, { role: 'button', nameFromContent: true });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /accessible describedBy/);
});

test('Flutter does not accept scroll, portal, control or accessibility options that it ignores', () => {
  for (const declaration of [
    { kind: 'positioning', inputs: [input('x', 'offset'), input('y', 'offset')] },
    { kind: 'scroll', inputs: [input('position', 'offset')] },
    { kind: 'scroll', inputs: [input('preserveAnchor', 'enabled')] },
    { kind: 'overlay', inputs: [input('open', 'enabled'), input('portal', 'enabled')] },
    { kind: 'overlay', inputs: [input('open', 'enabled'), input('container', 'label')] },
    { kind: 'accessible', meta: { role: 'radio' } },
  ]) {
    const ir = component(declaration);
    missing(ir, 'flutter', /does not implement/);
    selected(ir, 'react');
  }
  selected(component({ kind: 'accessible', meta: { role: 'checkbox' } }), 'flutter');
  const namedControl = component({ kind: 'text-control', inputs: [input('name', 'label')] });
  namedControl.view = { kind: 'empty', source };
  namedControl.rootSurface.resolution = { kind: 'declared', tag: 'input' };
  selected(namedControl, 'flutter');
  assert.match(emitFlutter(namedControl), /identifier: 'label'/);
  selected(namedControl, 'react');
  // Immediate presence ends at once on the Web whatever its duration, so Flutter ignores nothing.
  const immediate = component({
    kind: 'presence',
    mode: 'immediate',
    inputs: [input('present', 'enabled'), input('duration', 'offset')],
  });
  selected(immediate, 'react');
  selected(immediate, 'flutter');
  assert.doesNotMatch(emitFlutter(immediate), /ProtoPresenceTransition/);
});

test('style rules bind the explicit Root Surface independently of its template children', () => {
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
    const facts = selected(program, target, 'style-rule');
    assert.equal(facts.realizations.get('style-rule').role, 'translated', target);
    assert.ok(facts.reachedBehaviors.has('tokens'), target);
  };
  const web = ['react', 'vue2', 'vue3', 'web-components'];
  for (const target of [...web, 'gpui', 'flutter']) {
    styled(ir, target);
    styled(slot, target);
    styled(svg, target);
    const missingSurface = { ...slot, rootSurface: undefined };
    assert.throws(() => analyzeComponent(missingSurface, target), {
      code: 'root-surface',
      category: 'invalid-ir',
      source,
      message: `${source.file}:${source.start}-${source.end}: Standalone components require explicit rootSurface metadata.`,
    });
  }
  for (const [control, flutterRole] of [
    [{ kind: 'text-control', inputs: [] }, 'native'],
    [{ kind: 'image-view', inputs: [input('src', 'label')] }, 'translated'],
  ]) {
    const native = {
      ...ir,
      view: { kind: 'empty', source: viewSource },
      rootSurface: {
        ...ir.rootSurface,
        resolution: { kind: 'declared', tag: control.kind === 'text-control' ? 'input' : 'img' },
      },
      capabilities: [{ ...control, source: viewSource }, ...ir.capabilities],
    };
    for (const target of [...web, 'flutter', ...(control.kind === 'text-control' ? ['gpui'] : [])])
      styled(native, target);
    const plain = { ...native, capabilities: native.capabilities.slice(0, 1) };
    const facts = selected(plain, 'flutter');
    assert.equal(facts.realizations.get(control.kind).role, flutterRole);
  }
});

test('host selection records only reached implementations and applies their storage requirements', () => {
  const ir = component({ kind: 'focus' });
  for (const [target, role, sync] of [
    ['react', 'translated', true],
    ['vue2', 'translated', true],
    ['vue3', 'translated', true],
    ['web-components', 'translated', true],
    ['gpui', 'native', false],
    ['flutter', 'native', false],
  ]) {
    const facts = selected(ir, target);
    assert.deepEqual([...facts.realizations.keys()], ['focus'], target);
    assert.equal(facts.realizations.get('focus').role, role, target);
    assert.equal(facts.needsSyncRecord, sync, target);
    if (sync) assert.match(facts.realizations.get('focus').reason, /focus-visible/);
  }
  const scope = component({ kind: 'focusScope' });
  missing(scope, 'gpui', /scoped entry or restoration/);
  assert.equal(selected(scope, 'flutter').realizations.get('focusScope').role, 'native');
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
    const facts = selected(ir, target, 'window');
    assert.equal(facts.realizations.get('scroll').role, 'translated');
    assert.equal(facts.realizations.get('window').role, 'emulated');
    assert.match(facts.realizations.get('window').reason, /keyed range/);
    assert.deepEqual(
      facts.reservedProps,
      target === 'react'
        ? ['renderItem', 'className']
        : target === 'web-components'
          ? ['renderItem']
          : []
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
