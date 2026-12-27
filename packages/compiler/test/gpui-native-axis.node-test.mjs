// Focused PR guard for GPUI F2 def.view.axis captured-pointer drag & axis input lowering.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { analyzeComponent } from '../src/middle.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const presentationSource = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);
const hasRustfmt =
  spawnSync('rustfmt', ['--version'], { encoding: 'utf8', stdio: 'ignore' }).status === 0;

function checkRustfmt(rust, label) {
  if (!hasRustfmt) return;
  const formatted = spawnSync('rustfmt', ['--edition', '2021', '--check'], {
    input: rust,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  assert.equal(
    formatted.status,
    0,
    `${label} failed rustfmt --check:\n${formatted.stdout}\n${formatted.stderr}`
  );
}

function produceInline(name, source) {
  const entry = fileURLToPath(new URL(`./__gpui_axis_${name}.proto.ts`, import.meta.url));
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(program, {
    fileName: entry,
    publicName: name,
    exportName: 'default',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

function authoredPresentation(name) {
  const result = authoredSource(presentationSource, name, name);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return JSON.parse(JSON.stringify(result.component));
}

test('GPUI natively lowers presentation Axis with bounds, options publishing, and sample dispatch', () => {
  const axis = authoredPresentation('Axis');
  const unit = analyzeComponent(axis, 'gpui');
  assert.equal(unit.bodies.get(axis.id)?.realizations.get('axis')?.role, 'native');

  const rust = emitGpui(axis);
  assert.ok(rust.startsWith('#[allow(\n'));
  assert.match(rust, /view_axis: p::view_axis::ViewAxis/);
  assert.match(
    rust,
    /p::view_axis::ViewAxis::new\(\s*p::view_axis::AxisMode::Both,\s*p::view_axis::AxisActivation::Immediate,\s*p::view_axis::AxisContactBasis::PreserveStart,?\s*\)/
  );
  assert.match(rust, /fn __pui_publish_axis\(&self\)/);
  assert.match(rust, /fn __pui_axis_sample\(/);
  assert.match(rust, /sample: p::view_axis::AxisSample/);
  assert.match(rust, /self\.__pui_publish_axis\(\);/);
  assert.match(rust, /p::view_axis::view_axis\(/);
  assert.match(rust, /Self::__pui_axis_sample/);
  checkRustfmt(rust, 'presentation.Axis');
});

test('GPUI lowers horizontal/vertical directional axis, contactBasis, rtl direction, epoch, nullary callback and scoped disposal', () => {
  const surface = produceInline(
    'GestureSurface',
    `
      import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';

      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
        name: 'gesture-surface',
        setup(def) {
          const props = def.props.define({
            reverse: { type: 'boolean', default: false },
            disabled: { type: 'boolean', default: false },
            readOnly: { type: 'boolean', default: false },
            direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr' },
          });
          const epoch = def.state.define<number>('epoch', { initialize: () => 0 });
          const dragged = def.expose.event<AxisSample>('dragged');
          def.view.axis({
            mode: 'horizontal',
            activation: 'directional',
            contactBasis: 'cancel-on-extent-change',
            reverse: props.reverse,
            disabled: props.disabled,
            readOnly: props.readOnly,
            direction: props.direction,
            epoch,
            onSample: def.action<[AxisSample], void>('onAxis', (run, sample) => {
              run.emit(dragged, sample);
            }),
          });
          def.expose.action(
            'bumpEpoch',
            def.action('bumpEpoch', (run) => run.set(epoch, run.get(epoch) + 1))
          );
          return (view) => null;
        },
      });
    `
  );
  const surfaceRust = emitGpui(surface);
  assert.match(surfaceRust, /p::view_axis::AxisMode::Horizontal/);
  assert.match(surfaceRust, /p::view_axis::AxisActivation::Directional/);
  assert.match(surfaceRust, /p::view_axis::AxisContactBasis::CancelOnExtentChange/);
  assert.match(surfaceRust, /direction_rtl: .*== "rtl"/);
  assert.match(surfaceRust, /epoch: Some\(/);
  checkRustfmt(surfaceRust, 'GestureSurface');

  const vertical = produceInline(
    'VerticalAxis',
    `
      import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';

      export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'section' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
        name: 'vertical-axis',
        setup(def) {
          const hits = def.state.define<number>('hits', { initialize: () => 0 });
          def.view.axis({
            mode: 'vertical',
            direction: 'rtl',
            onSample: def.action<[AxisSample], void>('tick', (run) =>
              run.set(hits, run.get(hits) + 1)
            ),
          });
          def.expose.state('hits', hits);
          return (view) => null;
        },
      });
    `
  );
  const verticalRust = emitGpui(vertical);
  assert.match(verticalRust, /p::view_axis::AxisMode::Vertical/);
  assert.match(verticalRust, /fn __pui_axis_sample\(/);
  checkRustfmt(verticalRust, 'VerticalAxis');

  // Direct-IR nullary callback emits no sample record construction.
  const nullary = structuredClone(vertical);
  const tick = nullary.behaviors.find((b) => b.binding.id === nullary.capabilities[0].callback);
  tick.params = [];
  const nullaryRust = emitGpui(nullary);
  assert.match(nullaryRust, /fn __pui_axis_sample\(/);
  assert.doesNotMatch(nullaryRust, /ratio_x: sample\.ratio_x/);
  checkRustfmt(nullaryRust, 'VerticalAxisNullary');

  // Scoped multi-body host with a keyed child using axis disposes view_axis on retirement.
  const child = authoredPresentation('Axis');
  const src = child.source;
  const parent = {
    version: 6,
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
    id: 'AxisHost',
    name: 'AxisHost',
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
      kind: 'fragment',
      source: src,
      children: [{ kind: 'child', component: child.id, key: 'key_fn', props: [], source: src }],
    },
  };
  const scopedRust = emitGpui(parent);
  assert.match(scopedRust, /self\.view_axis\.dispose\(\);/);
  assert.match(scopedRust, /self\.__pui_publish_axis\(\);/);
  assert.match(scopedRust, /p::view_axis::view_axis\(/);
  checkRustfmt(scopedRust, 'AxisHost');
});

test('an axis mode may follow a handle of one axis, and no other handle', () => {
  const source = (options) => `
    import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
      name: 'turning-axis',
      setup(def) {
        const props = def.props.define({
          mode: { type: 'enum', options: ${options}, default: 'horizontal' },
        });
        def.view.axis({
          mode: props.mode,
          activation: 'directional',
          onSample: def.action<[AxisSample], void>('drag', () => {}),
        });
        return (view) => null;
      },
    });
  `;
  const ir = produceInline('TurningAxis', source("['horizontal', 'vertical']"));
  const rust = emitGpui(ir);
  assert.match(rust, /vertical: Some\([\s\S]*?"vertical"\)/);
  checkRustfmt(rust, 'TurningAxis');
  // Neither a mode nor its input, and both at once, are malformed IR.
  const axisOf = (component) => component.capabilities.find(({ kind }) => kind === 'axis');
  const both = structuredClone(ir);
  axisOf(both).mode = 'vertical';
  const none = structuredClone(ir);
  axisOf(none).inputs = [];
  for (const broken of [both, none])
    assert.throws(() => emitGpui(broken), /axis requires either a mode or a mode input/);
  assert.throws(
    () => produceInline('WideAxis', source("['horizontal', 'both']")),
    /PUI_TYPESCRIPT_2322[\s\S]*both[\s\S]*is not assignable/
  );
});

test('GPUI lowers travel-axis regions and rejects other-part regions, one-axis policies on both, and malformed callbacks', () => {
  // Region-bound axis (family / inputRole / geometryRole / travelRole) lowers its travel part.
  const withRegions = produceInline(
    'RegionalAxis',
    `
      import { createAnatomyFamily, definePrototype, type AxisSample } from '@proto.ui/core/authoring';

      const FAMILY = createAnatomyFamily('gpui-axis-region', {
        roles: { root: {}, thumb: {} },
        cardinality: { root: { min: 1, max: 1 }, thumb: { min: 0, max: 1 } },
        relations: [{ kind: 'contains', parent: 'root', child: 'thumb' }],
      });

      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
        name: 'regional-axis',
        setup(def) {
          def.anatomy.claim(FAMILY, { role: 'root' });
          def.view.axis({
            mode: 'horizontal',
            family: FAMILY,
            inputRole: 'root',
            geometryRole: 'root',
            travelRole: 'thumb',
            onSample: def.action<[AxisSample], void>('drag', () => {}),
          });
          return (view) => null;
        },
      });
    `
  );
  const regionalRust = emitGpui(withRegions);
  assert.match(regionalRust, /p::view_axis::view_axis_with_travel\(/);
  assert.match(regionalRust, /self\.parts_0_1\.clone\(\)/);
  checkRustfmt(regionalRust, 'RegionalAxis');

  const axisCap = (ir) => ir.capabilities.find((cap) => cap.kind === 'axis');
  for (const field of ['inputRole', 'geometryRole']) {
    const otherPart = structuredClone(withRegions);
    axisCap(otherPart).meta.regions[field] = 'thumb';
    assert.throws(
      () => emitGpui(otherPart),
      (error) => {
        assert.equal(error.code, 'host-lowering');
        assert.equal(error.category, 'backend-missing');
        assert.match(error.message, /listens to or measures another part/);
        return true;
      }
    );
  }

  const bothTravel = structuredClone(withRegions);
  axisCap(bothTravel).mode = 'both';
  assert.throws(
    () => emitGpui(bothTravel),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.match(error.message, /axis policy for one axis on both/);
      return true;
    }
  );

  // Directional activation on 2D `both` mode is rejected fail-closed.
  const base = authoredPresentation('Axis');
  const directionalBoth = structuredClone(base);
  directionalBoth.capabilities[0].policies = { activation: 'directional' };
  assert.throws(
    () => emitGpui(directionalBoth),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, directionalBoth.capabilities[0].source);
      assert.match(error.message, /directional axis activation requires a single-axis/);
      return true;
    }
  );
  const cancellingBoth = structuredClone(base);
  cancellingBoth.capabilities[0].policies = { contactBasis: 'cancel-on-extent-change' };
  assert.throws(
    () => emitGpui(cancellingBoth),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.match(error.message, /axis policy for one axis on both/);
      return true;
    }
  );

  // Extra callback parameter is rejected fail-closed.
  const extraParam = structuredClone(base);
  const drag = extraParam.behaviors.find(
    (b) => b.binding.id === extraParam.capabilities[0].callback
  );
  drag.params.push({ ...drag.params[0], id: 'p_1_extra', name: 'extra' });
  assert.throws(
    () => emitGpui(extraParam),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, extraParam.capabilities[0].source);
      assert.match(error.message, /axis callback accepts at most one/);
      return true;
    }
  );

  // Non-AxisSample callback record is rejected fail-closed.
  const badField = structuredClone(base);
  badField.types[0].fields.push({
    name: 'pointerId',
    type: 'number',
    source: badField.types[0].source,
  });
  assert.throws(
    () => emitGpui(badField),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, badField.capabilities[0].source);
      assert.match(error.message, /AxisSample record/);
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
      assert.match(error.message, /AxisSample record/);
      return true;
    }
  );
});
