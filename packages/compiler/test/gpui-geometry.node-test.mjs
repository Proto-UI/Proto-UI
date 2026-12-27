// Focused PR guard for C16 GPUI revision-bound geometry measurement lowering and admission.
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';

const presentationSource = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);

function authored(name) {
  const result = authoredSource(presentationSource, name, name);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return JSON.parse(JSON.stringify(result.component));
}

test('GPUI natively lowers exact and at-least geometry with revision publishing and bounds binding', () => {
  const exact = authored('Exact');
  const exactUnit = analyzeComponent(exact, 'gpui');
  assert.equal(exactUnit.bodies.get(exact.id)?.realizations.get('geometry')?.role, 'native');

  const exactRust = emitGpui(exact);
  assert.ok(exactRust.startsWith('#[allow(\n'));
  assert.match(exactRust, /view_geometry: p::view_geometry::ViewGeometry/);
  assert.match(
    exactRust,
    /p::view_geometry::ViewGeometry::new\(p::view_geometry::GeometryMode::Exact\)/
  );
  assert.match(exactRust, /fn __pui_publish_geometry\(&self\)/);
  assert.match(exactRust, /fn __pui_geometry_sample\(/);
  assert.match(exactRust, /sample: p::view_geometry::GeometrySample/);
  assert.match(exactRust, /self\.__pui_publish_geometry\(\);/);
  assert.match(exactRust, /p::view_geometry::view_geometry\(/);
  assert.match(exactRust, /Some\(Self::__pui_geometry_sample\)/);

  const later = authored('Later');
  const laterRust = emitGpui(later);
  assert.ok(laterRust.startsWith('#[allow(\n'));
  assert.match(
    laterRust,
    /p::view_geometry::ViewGeometry::new\(p::view_geometry::GeometryMode::AtLeast\)/
  );
  assert.match(laterRust, /p::view_geometry::view_geometry\(/);
});

test('GPUI lowers optional request input, callback-free geometry, nullary callback and scoped keyed disposal', () => {
  // Explicit revision + request inputs without a callback.
  const quiet = authored('Exact');
  quiet.capabilities[0].inputs.push({
    name: 'request',
    fn: quiet.capabilities[0].inputs[0].fn,
    source: quiet.capabilities[0].source,
  });
  delete quiet.capabilities[0].callback;
  const quietRust = emitGpui(quiet);
  assert.ok(quietRust.startsWith('#[allow(\n'));
  assert.doesNotMatch(quietRust, /fn __pui_geometry_sample/);
  assert.match(quietRust, /None,\s*\)/);

  // Nullary callback receives no sample record construction.
  const nullary = authored('Exact');
  const measure = nullary.behaviors.find((b) => b.binding.id === nullary.capabilities[0].callback);
  measure.params = [];
  measure.body = [measure.body[0]];
  const nullaryRust = emitGpui(nullary);
  assert.ok(nullaryRust.startsWith('#[allow(\n'));
  assert.match(nullaryRust, /fn __pui_geometry_sample\(/);
  assert.doesNotMatch(nullaryRust, /status: String::from\(sample\.status\)/);

  // Scoped multi-body component with a keyed child using geometry disposes on retirement.
  const child = authored('Exact');
  const src = child.source;
  const parent = {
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
      source: src,
    },
    version: 6,
    id: 'GeometryHost',
    name: 'GeometryHost',
    source: src,
    types: child.types,
    keys: [],
    externs: [],
    components: [child],
    props: [{ id: 'p_key', name: 'childKey', type: 'text', source: src }],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    behaviors: [
      {
        binding: { id: 'key_fn', name: 'key_fn', type: 'text', source: src },
        phase: 'pure',
        params: [],
        dependencies: ['p_key'],
        body: [{ kind: 'return', value: { kind: 'prop', id: 'p_key' }, source: src }],
      },
    ],
    view: {
      kind: 'element',
      tag: 'div',
      source: src,
      children: [{ kind: 'child', component: child.id, key: 'key_fn', props: [], source: src }],
    },
  };
  const scopedRust = emitGpui(parent);
  assert.ok(scopedRust.startsWith('#[allow(\n'));
  assert.match(scopedRust, /self\.view_geometry\.dispose\(\);/);
  assert.match(scopedRust, /self\.__pui_publish_geometry\(\);/);
  assert.match(scopedRust, /p::view_geometry::view_geometry\(/);
});

test('GPUI admission rejects malformed geometry callbacks before lowering', () => {
  const base = authored('Exact');

  const extraParam = structuredClone(base);
  const measure = extraParam.behaviors.find(
    (b) => b.binding.id === extraParam.capabilities[0].callback
  );
  measure.params.push({ ...measure.params[0], id: 'p_1_extra', name: 'extra' });
  assert.throws(
    () => emitGpui(extraParam),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, extraParam.capabilities[0].source);
      assert.match(error.message, /geometry callback accepts at most one/);
      return true;
    }
  );

  const badField = structuredClone(base);
  badField.types[0].fields.push({
    name: 'bogus',
    type: 'number',
    source: badField.types[0].source,
  });
  assert.throws(
    () => emitGpui(badField),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, badField.capabilities[0].source);
      assert.match(error.message, /GeometrySample record/);
      return true;
    }
  );

  const missingField = structuredClone(base);
  missingField.types[0].fields.pop();
  assert.throws(
    () => emitGpui(missingField),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, missingField.capabilities[0].source);
      assert.match(error.message, /GeometrySample record/);
      return true;
    }
  );
});
