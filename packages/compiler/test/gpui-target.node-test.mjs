import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { walkStmts } from '@proto.ui/compiler/ir';
import { targetDeclarationModule } from '@proto.ui/compiler/target-dispatch';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { emitGpui, emitGpuiDeclaration } from '@proto.ui/compiler/targets/gpui';
import {
  C45_RULES_V1,
  C45_RULES_V2,
  materializeC45AppSources,
} from './fixtures/c45-app-fixture.mjs';
import {
  controlledSelection,
  directPair,
  readonlyBadge,
  resumedFailure,
} from './fixtures/gpui-v6-programs.ts';
import {
  authoredBadgeSource,
  authoredBidiTextSource,
  authoredLiteral,
  authoredContextSource,
  authoredEqualsSource,
  authoredHostBinding,
  authoredKeyedTaskSource,
  authoredPairSource,
  authoredBubble,
  authoredWatcher,
  authoredCaption,
  authoredParts,
  authoredRovingSource,
  authoredScrollSources,
  authoredRequests,
  authoredSource,
  authoredSyncRetirementSource,
  authoredTaskPolicySource,
  authoredUtf16OrderSource,
  officialPart,
} from './fixtures/authoring-source.mjs';
import { authoredPath } from './fixtures/presence-paths.mjs';
import { listPosition, listPositionRust } from './fixtures/list-position.mjs';
import { equals as runtimeEquals } from '../../core/src/authoring.ts';
import { capturedPair } from './fixtures/native-semantics.ts';
import { observerProbe, observedTask } from './fixtures/native-observers.mjs';
import * as lifecycle from './fixtures/native-lifecycle.mjs';
import {
  nativeGlobalInputs,
  nativeInputs,
  withSameScopeResponses,
} from './fixtures/native-inputs.mjs';
import { returnedValues } from './fixtures/public-action-values.mjs';
import { conditionalTaskFlow, structuredTaskFlow } from './fixtures/structured-task-flow.ts';
import {
  contextProvider,
  contextReader,
  dynamicSelection,
  latchedVersion,
  lifecycleCounter,
  localCounter,
} from './fixtures/backend-programs.ts';
import { gpuiVersion, writeGpuiPackage } from './fixtures/gpui-consumer.mjs';
import { loadProgram } from './golden/harness.mjs';
import { MANIFEST } from './golden/manifest.mjs';

const sdkSource = 'registry+https://github.com/rust-lang/crates.io-index';
const consumerSource = new URL('./consumers/gpui/', import.meta.url);

// Cargo writes one [[package]] table per resolved package, including the local root.
function packageTables(lock) {
  return lock.split(/^\[\[/m).filter((table) => table.startsWith('package]]'));
}

const f64 = (value) => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return `f64::from_bits(0x${view.getBigUint64(0).toString(16).padStart(16, '0')}_u64)`;
};
const numberBits = (value) => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
};
const svgText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const svgNumber = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });

function svgGeometryConsumerProbe(dynamic) {
  const ir = readonlyBadge();
  const source = ir.source;
  let index = 0;
  const behavior = (type, value) => {
    const id = `svg_${index++}`;
    ir.behaviors.push({
      binding: { id, name: id, type, source },
      phase: 'pure',
      dependencies: [],
      params: [],
      body: [{ kind: 'return', value, source }],
    });
    return id;
  };
  const text = (value) => behavior('text', svgText(value));
  const number = (value) => behavior('number', svgNumber(value));
  const attr = (name, fn) => ({ name, fn, source });
  const geometry = (tag, attributes) => ({ kind: 'svg', tag, attributes, children: [], source });
  const line = geometry('line', [
    attr('x1', number(1)),
    attr('y1', number(1)),
    attr('x2', number(12)),
    attr('y2', number(12)),
  ]);
  const rootAttributes = [
    attr('viewBox', text('0 0 24 24')),
    attr('width', number(24)),
    attr('height', number(24)),
    attr('strokeWidth', number(2)),
    attr('stroke', text('currentColor')),
    attr('fill', text('none')),
    attr('fillRule', text('evenodd')),
    attr('opacity', text('0.75')),
    attr('strokeLinecap', text('round')),
    attr('strokeLinejoin', text('round')),
  ];
  const children = [
    geometry('path', [attr('d', text('M1 2L9 10'))]),
    geometry('circle', [attr('cx', number(5)), attr('cy', number(5)), attr('r', number(3))]),
    geometry('ellipse', [
      attr('cx', number(9)),
      attr('cy', number(9)),
      attr('rx', number(3)),
      attr('ry', number(2)),
    ]),
    line,
    geometry('polyline', [attr('points', text('0,0 2,3 4,1'))]),
    geometry('polygon', [attr('points', text('0,0 2,3 4,1'))]),
    geometry('rect', [
      attr('x', number(1)),
      attr('y', number(1)),
      attr('width', number(8)),
      attr('height', number(6)),
      attr('rx', number(1)),
      attr('ry', number(1)),
    ]),
  ];
  if (dynamic) {
    const selector = `svg_${index++}`;
    ir.behaviors.push({
      binding: { id: selector, name: selector, type: 'text', source },
      phase: 'pure',
      dependencies: ['connected'],
      params: [],
      body: [
        {
          kind: 'if',
          test: { kind: 'prop', id: 'connected' },
          then: [{ kind: 'return', value: svgText('curve'), source }],
          else: [{ kind: 'return', value: svgText('line'), source }],
          source,
        },
      ],
    });
    children.splice(0, children.length, {
      kind: 'geometry-choice',
      selector,
      cases: [
        { key: 'curve', children: [children[0], children[1]] },
        { key: 'line', children: [line] },
      ],
      source,
    });
  }
  ir.view = { kind: 'svg', tag: 'svg', attributes: rootAttributes, children, source };
  return ir;
}

const optional = (value) =>
  value === undefined ? 'None' : `Some(${JSON.stringify(value)}.into())`;
const flag = (holds) => JSON.stringify(holds ? '1' : '0');

// Expected values come from the runtime equals on the structures the source builds.
function equalsCases(cases) {
  const rows = cases.map((input) => {
    const presence = (value) =>
      value === undefined ? { kind: 'omitted' } : { kind: 'present', value };
    const holder = (brand) => ({ tag: { __brand: brand, debugName: 'same' }, count: 1 });
    const expected = {
      records: runtimeEquals(
        { score: input.leftNum, label: input.leftText },
        { score: input.rightNum, label: input.rightText }
      ),
      presence: runtimeEquals(presence(input.optA), presence(input.optB)),
      outcome: runtimeEquals(
        input.ok ? { kind: 'ok', value: input.leftNum } : { kind: 'err', error: input.leftText },
        { kind: 'ok', value: input.rightNum }
      ),
      branded: runtimeEquals(holder(input.leftText), holder(input.rightText)),
    };
    return `Case { props: EqualsParityProps { leftNum: ${f64(input.leftNum)}, rightNum: ${f64(input.rightNum)}, leftText: ${JSON.stringify(input.leftText)}.into(), rightText: ${JSON.stringify(input.rightText)}.into(), optA: ${optional(input.optA)}, optB: ${optional(input.optB)}, ok: ${input.ok} }, records: ${flag(expected.records)}, presence: ${flag(expected.presence)}, outcome: ${flag(expected.outcome)}, branded: ${flag(expected.branded)} }`;
  });
  return `vec![\n${rows.map((row) => `    ${row},`).join('\n')}\n]\n`;
}

// Expected flags come from JavaScript's own relational operators on the same strings.
function utf16OrderCases(pairs) {
  const flags = (a, b) => [a < b, a <= b, a > b, a >= b].map((holds) => (holds ? '1' : '0'));
  const rows = pairs.map(
    ([a, b]) => `(${JSON.stringify(a)}, ${JSON.stringify(b)}, "${flags(a, b).join('')}")`
  );
  return `vec![\n${rows.map((row) => `    ${row},`).join('\n')}\n]\n`;
}

// A relay no corpus program has: it reads a key from its scope and provides the same key, from
// its own state, to the scope it hands its children.
function contextRelay() {
  const ir = contextReader();
  const source = ir.keys[0].binding.source;
  const bind = (id, type) => ({ id, name: id, type, source });
  const lit = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  const fn = (id, type, phase, dependencies, body) => ({
    binding: bind(id, type),
    phase,
    dependencies,
    params: [],
    body,
  });
  return {
    ...ir,
    id: 'context-relay',
    name: 'ContextRelay',
    fields: [{ kind: 'state', binding: bind('own', 'text'), init: 'initialOwn' }],
    projections: [{ name: 'seen', fn: 'visibleLevel' }],
    actions: [{ name: 'relay', fn: 'relay' }],
    provides: [{ key: ir.keys[0].binding.id, fn: 'ownLevel', source }],
    behaviors: [
      ...ir.behaviors,
      fn('initialOwn', 'text', 'init', [], [{ kind: 'return', value: lit('own'), source }]),
      fn(
        'ownLevel',
        'text',
        'pure',
        ['own'],
        [{ kind: 'return', value: { kind: 'state', id: 'own' }, source }]
      ),
      fn(
        'relay',
        'unit',
        'action',
        ['own'],
        [
          { kind: 'set', target: 'own', value: lit('relayed'), source },
          { kind: 'return', source },
        ]
      ),
    ],
  };
}

// Press shapes no corpus program has: a failing entry, two presses, tabIndex and focus on the
// root, and a nested element whose disabled value makes it a button of its own.
function pressProbe() {
  const ir = localCounter(),
    source = ir.source;
  const check = structuredClone(latchedVersion().behaviors.find((b) => b.binding.id === 'verify'));
  check.binding = { ...check.binding, id: 'check', name: 'check' };
  check.params = [];
  const two = { kind: 'lit', value: { kind: 'number', bits: '4000000000000000' } };
  check.body[0].test.right = two;
  const pure = (id, type, value, dependencies = []) => ({
    binding: { id, name: id, type, source },
    phase: 'pure',
    dependencies,
    params: [],
    body: [{ kind: 'return', value, source }],
  });
  const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  const off = { kind: 'bin', op: 'eq', left: { kind: 'state', id: 'count' }, right: two };
  ir.id = 'press-probe';
  ir.name = 'PressProbe';
  ir.behaviors.push(
    check,
    pure('off', 'bool', { ...off, type: 'number' }, ['count']),
    pure('tab', 'number', two),
    pure('first', 'text', text('go')),
    pure('second', 'text', text('!'))
  );
  ir.view = {
    kind: 'element',
    tag: 'button',
    tabIndex: 'tab',
    source,
    children: [
      {
        kind: 'element',
        tag: 'span',
        disabled: 'off',
        source,
        children: [{ kind: 'text', value: 'first', source }],
      },
      { kind: 'text', value: 'second', source },
    ],
  };
  ir.connections = ['increment', 'check'].map((fn) => ({ event: 'press.commit', fn, source }));
  ir.capabilities = [{ kind: 'focus', inputs: [], source }];
  return ir;
}

function fallbackProbe() {
  const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const entry = fileURLToPath(new URL('./__gpui_fallback_probe.proto.ts', import.meta.url));
  const source = `
    import { definePrototype } from '@proto.ui/core/authoring';

    export default definePrototype({
      name: 'fallback-probe',
      setup(def) {
        const props = def.props.define({
          size: {
            type: 'enum',
            options: ['xs', 'sm', 'base', 'lg', 'xl'],
            default: 'base',
            empty: 'fallback',
          },
          count: {
            type: 'number',
            default: 10,
            empty: 'fallback',
          },
          range: {
            type: 'number-list',
            default: [0, 1],
            constraints: { minLength: 2, sorted: 'asc' },
            empty: 'fallback',
          },
          tone: { type: 'enum', options: ['soft', 'loud'], optional: true, empty: 'fallback' },
          marks: {
            type: 'number-list',
            optional: true,
            constraints: { sorted: 'asc' },
            empty: 'fallback',
          },
        });
        const changes = def.state.define<number>('changes', { initialize: () => 0 });
        def.observe(
          props.count,
          def.action('onCountChange', (run) => {
            run.set(changes, run.get(changes) + 1);
          })
        );
        const toneText = def.derive<string>('toneText', (read) => {
          const tone = read.get(props.tone);
          return tone.kind === 'omitted' ? 'none' : tone.value;
        });
        def.expose.state('tone', toneText);
        def.expose.state('marks', props.marks);
        def.expose.state('size', props.size);
        def.expose.state('count', props.count);
        def.expose.state('range', props.range);
        def.expose.state('changes', changes);
        return (r) => r.el('div', {}, [r.get(props.size)]);
      },
    });
  `;
  const prog = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(prog, {
    fileName: entry,
    publicName: 'FallbackProbe',
    exportName: 'default',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

function performanceKeyProbe() {
  const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const entry = fileURLToPath(new URL('./__gpui_performance_key.proto.ts', import.meta.url));
  const source = `
    import { asFocusable, definePrototype, type KeyFacts } from '@proto.ui/core/authoring';

    export default definePrototype({
      name: 'performance-key',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
        });
        const focus = asFocusable();
        focus.configure({ disabled: props.disabled });
        def.expose.method('focusSelf', focus.focusSelf);
        def.expose.method('blurSelf', focus.blurSelf);

        const armed = def.state.define<boolean>('armed', { initialize: () => true });
        const active = def.state.define<boolean>('active', { initialize: () => false });
        const activations = def.state.define<number>('activations', { initialize: () => 0 });
        const log = def.expose.event<string>('log');

        const onKeyDown = def.action('onKeyDown', (run, facts: KeyFacts) => {
          const flags =
            (facts.repeat ? 'r' : '-') +
            (facts.shiftKey ? 's' : '-') +
            (facts.ctrlKey ? 'c' : '-') +
            (facts.altKey ? 'a' : '-') +
            (facts.metaKey ? 'm' : '-');
          run.emit(log, 'down:' + facts.key + ':' + flags);
          if (!facts.repeat && (facts.key === 'a' || facts.key === ' ')) {
            run.set(active, true);
            run.set(activations, run.get(activations) + 1);
            run.set(armed, false);
          }
        });
        const onKeyDownSecond = def.action('onKeyDownSecond', (run, facts: KeyFacts) => {
          if (facts.key === ' ') {
            run.emit(log, 'second:' + (run.get(armed) ? 'armed' : 'disarmed'));
          }
        });
        const onKeyUp = def.action('onKeyUp', (run, facts: KeyFacts) => {
          const flags =
            (facts.repeat ? 'r' : '-') +
            (facts.shiftKey ? 's' : '-') +
            (facts.ctrlKey ? 'c' : '-') +
            (facts.altKey ? 'a' : '-') +
            (facts.metaKey ? 'm' : '-');
          run.emit(log, 'up:' + facts.key + ':' + flags);
          if (facts.key === 'a' || facts.key === ' ') {
            run.set(active, false);
          }
        });

        def.event.on('key.down', onKeyDown, {
          preventDefault: (read, facts) =>
            read.get(armed) && !facts.repeat && (facts.key === 'a' || facts.key === ' '),
        });
        def.event.on('key.down', onKeyDownSecond, {
          preventDefault: (read, facts) => !read.get(armed) && facts.key === ' ',
        });
        def.event.on('key.up', onKeyUp, {
          preventDefault: (_read, facts) => facts.key === 'a' || facts.key === ' ',
        });

        def.expose.action(
          'rearm',
          def.action('rearm', (run) => run.set(armed, true))
        );
        def.expose.state('active', active);
        def.expose.state('armed', armed);
        def.expose.state('activations', activations);

        return (view) => view.el('div', { disabled: view.get(props.disabled) }, ['Key']);
      },
    });
  `;
  const prog = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(prog, {
    fileName: entry,
    publicName: 'PerformanceKey',
    exportName: 'default',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

function axisGestureSurfaceProbe() {
  const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const entry = fileURLToPath(new URL('./__gpui_axis_gesture_surface.proto.ts', import.meta.url));
  const source = `
    import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';

    export default definePrototype({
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
        return (view) => view.el('div');
      },
    });
  `;
  const prog = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(prog, {
    fileName: entry,
    publicName: 'GestureSurface',
    exportName: 'default',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

function verticalAxisProbe() {
  const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const entry = fileURLToPath(new URL('./__gpui_vertical_axis.proto.ts', import.meta.url));
  const source = `
    import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';

    export default definePrototype({
      name: 'vertical-axis',
      setup(def) {
        const props = def.props.define({
          reverse: { type: 'boolean', default: false },
          disabled: { type: 'boolean', default: false },
        });
        const dragged = def.expose.event<AxisSample>('dragged');
        def.view.axis({
          mode: 'vertical',
          reverse: props.reverse,
          disabled: props.disabled,
          onSample: def.action<[AxisSample], void>('onAxis', (run, sample) => {
            run.emit(dragged, sample);
          }),
        });
        return (view) => view.el('section');
      },
    });
  `;
  const prog = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(prog, {
    fileName: entry,
    publicName: 'VerticalAxis',
    exportName: 'default',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

function packageSources(tables, name) {
  return tables
    .filter((table) => /^name = "([^"\r\n]+)"\r?$/m.exec(table)?.[1] === name)
    .map((table) => /^source = "([^"\r\n]+)"\r?$/m.exec(table)?.[1] ?? '(path)');
}

test('Rust host name diagnostics preserve the source binding for a target caller', () => {
  const ir = readonlyBadge();
  ir.name = 'not-a-rust-identifier';
  assert.throws(
    () => emitGpui(ir),
    (error) => {
      assert.equal(error.category, 'backend-missing');
      assert.equal(error.code, 'host-name');
      assert.deepEqual(error.source, ir.source);
      assert.deepEqual(error.bindings, [ir.id]);
      assert.ok(
        error.message.includes(ir.name),
        'the diagnostic must identify the rejected public spelling'
      );
      return true;
    }
  );
});

test('Waves 1-3 capabilities lower to native GPUI Rust and unsupported capabilities emit host-lowering diagnostics', () => {
  const ir = readonlyBadge();
  const src = ir.source;
  ir.behaviors.push(
    {
      binding: { id: 'openFn', name: 'openFn', type: 'bool', source: src },
      phase: 'pure',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'return',
          value: { kind: 'lit', value: { kind: 'bool', value: true } },
          source: src,
        },
      ],
    },
    {
      binding: { id: 'posX', name: 'posX', type: 'number', source: src },
      phase: 'pure',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'return',
          value: { kind: 'lit', value: { kind: 'number', bits: '4024000000000000' } },
          source: src,
        },
      ],
    },
    {
      binding: { id: 'onDismiss', name: 'onDismiss', type: 'unit', source: src },
      phase: 'action',
      params: [],
      dependencies: [],
      body: [{ kind: 'return', source: src }],
    }
  );
  ir.capabilities = [
    { kind: 'focus', inputs: [], source: src },
    { kind: 'accessible', inputs: [{ name: 'name', fn: 'badgeLabel', source: src }], source: src },
    {
      kind: 'overlay',
      inputs: [
        { name: 'open', fn: 'openFn', source: src },
        { name: 'portal', fn: 'openFn', source: src },
      ],
      source: src,
    },
    {
      kind: 'positioning',
      inputs: [
        { name: 'x', fn: 'posX', source: src },
        { name: 'y', fn: 'posX', source: src },
      ],
      source: src,
    },
    {
      kind: 'boundary',
      inputs: [{ name: 'closeOnEscape', fn: 'openFn', source: src }],
      callback: 'onDismiss',
      source: src,
    },
  ];
  const rust = emitGpui(ir);
  assert.match(rust, /focus_handle: g::FocusHandle/);
  assert.match(rust, /node\.track_focus\(&self\.focus_handle\)/);
  assert.match(rust, /node\.aria_label\(/);
  assert.match(rust, /node\.absolute\(\)/);
  assert.match(rust, /p::positioning::positioned\(/);
  assert.match(rust, /node\.invisible\(\)/);
  assert.match(rust, /p::dismissal::in_front\(/);
  assert.match(rust, /p::dismissal::dismissible\([\s\S]*escape: /);

  const picker = readonlyBadge();
  picker.capabilities = [{ kind: 'file-picker', inputs: [], source: src }];
  picker.view = { kind: 'element', tag: 'native-control', children: [], source: src };
  assert.match(emitGpui(picker), /FilePicker/);

  const unsupportedCap = readonlyBadge();
  unsupportedCap.capabilities = [
    {
      kind: 'hitParticipation',
      inputs: [{ name: 'mode', fn: 'badgeLabel', source: src }],
      source: src,
    },
  ];
  assert.throws(
    () => emitGpui(unsupportedCap),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.deepEqual(error.source, src);
      assert.deepEqual(error.bindings, [unsupportedCap.id]);
      return true;
    }
  );
});

test('GPUI refuses to turn a non-button into a button for a pressed state', () => {
  const ir = readonlyBadge();
  const pressed = {
    name: 'pressed',
    fn: 'availableValue',
    source: { ...ir.view.source, start: 12, end: 18 },
  };
  ir.capabilities = [{ kind: 'accessible', inputs: [pressed], source: ir.source }];
  const button = { ...ir.view, tag: 'button' };
  for (const view of [
    ir.view,
    { ...ir.view, tag: 'section' },
    { ...ir.view, tag: 'div', children: [button] },
  ])
    assert.throws(
      () => emitGpui({ ...ir, view }),
      (error) => {
        assert.equal(error.code, 'host-lowering');
        assert.equal(error.category, 'backend-missing');
        assert.deepEqual(error.source, pressed.source);
        assert.deepEqual(error.bindings, [ir.id, pressed.fn]);
        assert.match(error.message, /pressed.*button role/);
        return true;
      }
    );
});

test('GPUI paints pure --pui-percentage width tokens as a width fraction and lowers other own variable reads', () => {
  const indicator = officialPart('brutalist/meter/indicator');
  assert.deepEqual(indicator.diagnostics, []);
  const rust = emitGpui(indicator.component);
  assert.match(rust, /g::DefiniteLength::Fraction\(/);
  assert.doesNotMatch(rust, /w-\[calc\(var\(--pui-percentage\)\*1%\)\]/);

  // Other own reads resolve through the runtime token substitution instead of direct width paint.
  const heightRead = JSON.parse(
    JSON.stringify(indicator.component).replaceAll(
      'w-[calc(var(--pui-percentage)*1%)]',
      'h-[calc(var(--pui-percentage)*1%)]'
    )
  );
  const heightRust = emitGpui(heightRead);
  assert.match(heightRust, /p::style_tokens_vars/);
  assert.match(heightRust, /p::format_number/);

  // An inherited read from a surrounding supplier never paints on the supplier's root.
  const inner = JSON.parse(JSON.stringify(indicator.component));
  inner.id = 'pct-inner';
  inner.name = 'PctInner';
  inner.projections = inner.projections.filter((p) => p.name !== 'percentage');
  inner.components = [];
  const outer = JSON.parse(JSON.stringify(indicator.component));
  outer.capabilities = outer.capabilities.map((cap) =>
    cap.kind === 'anatomy' ? { ...cap, meta: { ...cap.meta, role: 'root' } } : cap
  );
  const inherited = { ...outer, id: 'pct-owner', name: 'PctOwner', components: [inner] };
  assert.throws(
    () => emitGpui(inherited),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.match(error.message, /--pui-percentage/);
      return true;
    }
  );

  // A non-literal style expression matches the width token inside its token loop only.
  const rootDir = fileURLToPath(new URL('../../../', import.meta.url));
  const entry = resolve(rootDir, 'dynamic-percentage-width.proto.ts');
  const source = `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'dynamic-percentage-width',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 40 });
        const alt = def.state.define<boolean>('alt', { initialize: () => false });
        def.expose.state('percentage', value);
        def.expose.state('alt', alt);
        return (r) =>
          r.el(
            'div',
            {
              style: r.get(alt)
                ? tw('w-[calc(var(--pui-percentage)*1%)]')
                : tw('block w-[calc(var(--pui-percentage)*1%)]'),
            },
            []
          );
      },
    });
  `;
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: rootDir,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(program, {
    fileName: entry,
    publicName: 'DynamicPercentageWidth',
    exportName: 'default',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const dynamicRust = emitGpui(produced.component);
  assert.match(
    dynamicRust,
    /for t in tokens\.iter\(\)\s*\{[^}]*if t\.as_str\(\) == "w-\[calc\(var\(--pui-percentage\)\*1%\)\]"/
  );
  assert.doesNotMatch(dynamicRust, /resolve_token\("w-\[calc\(var\(--pui-percentage\)\*1%\)\]"/);
});

// Node 24: node --test packages/compiler/test/gpui-target.node-test.mjs
// Set PROTO_UI_GPUI_CONSUMER_DIR to retain the generated crate after success.
/** A reader whose style rule holds while the provided level is `raised`. */
function styledContextReader() {
  const ir = contextReader();
  const [visible] = ir.behaviors;
  const level = ir.consumes[0].binding.id;
  const lit = (kind, value) => ({
    kind: 'lit',
    value: { kind, [Array.isArray(value) ? 'values' : 'value']: value },
  });
  const pure = (id, type, value, dependencies) => ({
    ...visible,
    binding: { ...visible.binding, id, name: id, type },
    dependencies,
    body: [{ ...visible.body[0], value }],
  });
  const raised = {
    kind: 'bin',
    op: 'eq',
    operandType: 'text',
    left: { kind: 'context', id: level },
    right: lit('text', 'raised'),
  };
  const { source } = ir;
  return {
    ...ir,
    behaviors: [
      visible,
      pure('isRaised', 'bool', raised, [level]),
      pure('raisedStyle', 'tokens', lit('tokens', ['raised-style']), []),
    ],
    capabilities: [
      {
        kind: 'style-rule',
        inputs: [
          { name: 'when', fn: 'isRaised', source },
          { name: 'style', fn: 'raisedStyle', source },
        ],
        source,
      },
    ],
  };
}

test('external Rust consumer renders and interacts with generated views in headless GPUI TestAppContext', async (t) => {
  const retainedRoot = process.env.PROTO_UI_GPUI_CONSUMER_DIR;
  const scratch = resolve(retainedRoot || tmpdir());
  mkdirSync(scratch, { recursive: true });
  const packageName = `proto-gpui-consumer-${randomUUID()}`;
  const crate = join(scratch, packageName);
  mkdirSync(crate);
  t.diagnostic(`Generated consumer: ${crate}`);

  cpSync(consumerSource, crate, { recursive: true });
  cpSync(
    new URL('./fixtures/authoring-sync-retirement/owner.proto.ts.txt', import.meta.url),
    join(crate, 'sync-retirement.proto.ts.txt')
  );
  const cargoToml = join(crate, 'Cargo.toml');
  const cargoLock = join(crate, 'Cargo.lock');
  writeGpuiPackage(crate, {
    name: packageName,
    lib: 'generated_gpui_consumer',
    // The versions that GPUI names, for its test renderer and its accessibility tree.
    devDependencies: 'image = { version = "0.25", default-features = false }\nserde_json = "1"\n',
  });

  const authoredInput = authoredBadgeSource();
  const roving = (name) => {
    const produced = authoredRovingSource(name);
    assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
    return produced.component;
  };
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  assert.equal(toggle.status, 'produced', JSON.stringify(toggle.diagnostics));
  // Direct IR variant of the same program. Keep the original as the omission control.
  const toggleInput = (name, projection) => ({
    name,
    fn: toggle.component.projections.find((item) => item.name === projection).fn,
    source: toggle.component.source,
  });
  const accessibleToggle = {
    ...toggle.component,
    capabilities: [
      ...(toggle.component.capabilities ?? []),
      {
        kind: 'accessible',
        meta: { nameFromContent: true },
        inputs: [toggleInput('pressed', 'active'), toggleInput('disabled', 'disabled')],
        source: toggle.component.source,
      },
    ],
  };
  const contextOwner = authoredContextSource();
  assert.equal(contextOwner.status, 'produced', JSON.stringify(contextOwner.diagnostics));
  const keyedOwner = authoredKeyedTaskSource();
  assert.equal(keyedOwner.status, 'produced', JSON.stringify(keyedOwner.diagnostics));
  const pairReader = authoredPairSource();
  assert.equal(pairReader.status, 'produced', JSON.stringify(pairReader.diagnostics));
  const directPairReader = directPair();
  assert.equal(directPairReader.status, 'produced', JSON.stringify(directPairReader.diagnostics));
  const failureReader = resumedFailure();
  const policyReader = authoredTaskPolicySource();
  assert.equal(policyReader.status, 'produced', JSON.stringify(policyReader.diagnostics));
  const syncTree = authoredSyncRetirementSource();
  assert.equal(syncTree.status, 'produced', JSON.stringify(syncTree.diagnostics));
  const equalsParity = authoredEqualsSource();
  assert.equal(equalsParity.status, 'produced', JSON.stringify(equalsParity.diagnostics));
  const literal = authoredLiteral();
  assert.equal(literal.status, 'produced', JSON.stringify(literal.diagnostics));
  const bidiText = authoredBidiTextSource();
  assert.equal(bidiText.status, 'produced', JSON.stringify(bidiText.diagnostics));
  const scopedEffects = authoredSource(
    new URL('./fixtures/authoring-flutter-boundaries/boundaries.proto.ts.txt', import.meta.url),
    'ScopedEffects',
    'ScopedEffects'
  );
  assert.equal(scopedEffects.status, 'produced', JSON.stringify(scopedEffects.diagnostics));
  const presentationFile = new URL(
    './fixtures/authoring-presentation/presentation.proto.ts.txt',
    import.meta.url
  );
  const geometryExact = authoredSource(presentationFile, 'Exact', 'Exact');
  assert.equal(geometryExact.status, 'produced', JSON.stringify(geometryExact.diagnostics));
  const fade = authoredSource(presentationFile, 'Fade', 'Fade');
  assert.equal(fade.status, 'produced', JSON.stringify(fade.diagnostics));
  const geometryLater = authoredSource(presentationFile, 'Later', 'Later');
  assert.equal(geometryLater.status, 'produced', JSON.stringify(geometryLater.diagnostics));
  const viewAxisBoth = authoredSource(presentationFile, 'Axis', 'Axis');
  assert.equal(viewAxisBoth.status, 'produced', JSON.stringify(viewAxisBoth.diagnostics));
  const { scrollBox, horizontalScroll } = authoredScrollSources();
  const scrollRows = authoredSource(presentationFile, 'ScrollRows', 'ScrollRows');
  assert.equal(scrollRows.status, 'produced', JSON.stringify(scrollRows.diagnostics));
  const dualScroll = authoredSource(presentationFile, 'DualScroll', 'DualScroll');
  assert.equal(dualScroll.status, 'produced', JSON.stringify(dualScroll.diagnostics));
  writeFileSync(
    join(crate, 'tests', 'equals_parity', 'cases.rs'),
    equalsCases([
      { leftNum: +0, rightNum: -0, leftText: 'x', rightText: 'x', ok: true },
      { leftNum: NaN, rightNum: NaN, leftText: 'x', rightText: 'x', ok: true },
      { leftNum: 1, rightNum: 1, leftText: 'x', rightText: 'y', optA: 'p', optB: 'p', ok: true },
      { leftNum: 1, rightNum: 1, leftText: 'x', rightText: 'x', optA: 'p', ok: false },
      {
        leftNum: 2,
        rightNum: 2,
        leftText: 'ContextKey',
        rightText: 'ContextKey',
        optA: 'p',
        optB: 'q',
        ok: true,
      },
      { leftNum: 2, rightNum: 3, leftText: 'ContextKey', rightText: 'AnatomyFamily', ok: true },
    ]),
    { flag: 'wx' }
  );
  const utf16Order = authoredUtf16OrderSource();
  assert.equal(utf16Order.status, 'produced', JSON.stringify(utf16Order.diagnostics));
  writeFileSync(
    join(crate, 'tests', 'utf16_order', 'cases.rs'),
    utf16OrderCases([
      ['\u{1F600}', '\uFFFF'],
      ['\u{10000}', '\uE000'],
      ['\uE000', '\u{10000}'],
      ['ab', 'b'],
      ['b', 'ab'],
      ['same', 'same'],
    ]),
    { flag: 'wx' }
  );
  const positions = listPosition();
  assert.equal(positions.status, 'produced', JSON.stringify(positions.diagnostics));
  writeFileSync(join(crate, 'tests', 'list_position', 'cases.rs'), listPositionRust(), {
    flag: 'wx',
  });
  const tabsFile = 'context-owned-async-tabs.proto.ts.txt';
  const tabsOwner = authoredSource(tabsFile, 'AsyncTabsOwner', 'default');
  const tabsPanel = authoredSource(tabsFile, 'AsyncTabPanel', 'AsyncTabPanel');
  const compileC45 = (rules, publicName, exportName) => {
    const dir = join(crate, `c45-src-${randomUUID()}`);
    mkdirSync(dir, { recursive: true });
    try {
      const { appPath } = materializeC45AppSources(dir, { rules });
      const program = createProtoProgram({
        rootNames: [appPath],
        currentDirectory: dir,
        compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
      });
      const produced = produceComponentIR(program, { fileName: appPath, exportName, publicName });
      assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
      return produced.component;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const c45Workspace = compileC45(C45_RULES_V1, 'RecordsWorkspace', 'default');
  const c45EditorV1 = compileC45(C45_RULES_V1, 'RecordEditor', 'RecordEditor');
  const c45EditorV2 = compileC45(C45_RULES_V2, 'RecordEditor', 'RecordEditor');
  for (const input of [tabsOwner, tabsPanel]) {
    assert.equal(input.status, 'produced', JSON.stringify(input.diagnostics));
    const unit = input.component;
    const declaration = unit.externs.find((item) => item.name === 'authoring.load-tab');
    const panel = [unit, ...unit.components].find((body) => body.name === 'AsyncTabPanel');
    const load = panel.behaviors.find((fn) =>
      panel.tasks.some((task) => task.fn === fn.binding.id)
    );
    let boundary;
    walkStmts(load.body, (stmt) => {
      if (!boundary && stmt.kind === 'await' && stmt.extern === declaration.binding.id)
        boundary = stmt;
    });
    assert.ok(boundary, 'the original task must reach the declared loader');
    assert.throws(
      () => emitGpui(unit),
      (error) => {
        assert.equal(error.code, 'extern-unbound');
        assert.ok(error.bindings.includes(panel.id));
        assert.ok(error.bindings.includes(load.binding.id));
        assert.equal(error.bindings.at(-1), declaration.binding.id);
        assert.deepEqual(error.source, boundary.source);
        return true;
      }
    );
  }
  if (retainedRoot) {
    writeFileSync(join(crate, 'authored-source.json'), JSON.stringify(authoredInput));
    writeFileSync(join(crate, 'controlled-source.json'), JSON.stringify(toggle));
    writeFileSync(join(crate, 'context-source.json'), JSON.stringify(contextOwner));
    writeFileSync(join(crate, 'keyed-task-source.json'), JSON.stringify(keyedOwner));
    writeFileSync(join(crate, 'pair-source.json'), JSON.stringify(pairReader));
    writeFileSync(join(crate, 'pair-direct-ir.json'), JSON.stringify(directPairReader));
    writeFileSync(join(crate, 'resumed-failure-ir.json'), JSON.stringify(failureReader));
    writeFileSync(join(crate, 'task-policy-source.json'), JSON.stringify(policyReader));
    writeFileSync(join(crate, 'sync-retirement-source.json'), JSON.stringify(syncTree));
    writeFileSync(join(crate, 'tabs-owner-source.json'), JSON.stringify(tabsOwner));
    writeFileSync(join(crate, 'tabs-panel-source.json'), JSON.stringify(tabsPanel));
  }
  const keyedFileBinding = {
    'fixture.load-keyed-item': { path: 'crate::keyed_loader::load_keyed_item' },
  };
  // Keep binding ids and public names. These spellings would capture the dispatch
  // closures or match imported enum variants if copied to Rust argument patterns.
  const values = returnedValues(true),
    pair = capturedPair();
  for (const [action, name] of [
    ['increment', 'owner'],
    ['snapshot', 'cx'],
    ['announce', 'reply'],
    ['echo', 'Committed'],
  ]) {
    const { fn } = values.actions.find((entry) => entry.name === action);
    values.behaviors.find((entry) => entry.binding.id === fn).params[0].name = name;
  }
  const [left, right] = pair.behaviors.find((fn) => fn.binding.id === 'begin').params;
  left.name = '__pui_v';
  right.name = '__pui_c';
  const focused = readonlyBadge();
  focused.capabilities = [{ kind: 'focus', inputs: [], source: focused.source }];
  const blurOnly = readonlyBadge();
  blurOnly.capabilities = [
    {
      kind: 'focus',
      inputs: [],
      meta: { blurCommand: 'blurSelf' },
      source: blurOnly.source,
    },
  ];
  const blurOnlyRust = emitGpui(blurOnly);
  assert.match(blurOnlyRust, /pub struct \w+Actions/);
  assert.match(blurOnlyRust, /pub fn blurSelf\(&mut self, window: &mut g::Window\)/);
  const emptyBox = {
    ...readonlyBadge(),
    id: 'empty-box',
    name: 'EmptyBox',
    props: [],
    projections: [],
    behaviors: [],
    view: { kind: 'element', tag: 'span', children: [], source: readonlyBadge().source },
  };
  const emptyGpui = emitGpui(emptyBox);
  assert.doesNotMatch(
    emptyGpui,
    /proto_ui_gpui_support/,
    'generated GPUI EmptyBox must emit zero proto_ui_gpui_support imports'
  );
  // Native buttons from the corpus (NativeLocal is driven; the others compile) and a probe
  // with a failing press entry, two presses, tabIndex, focus and a nested disabled element.
  const corpus = async (id) => (await loadProgram(MANIFEST.find((e) => e.id === id))).component;
  const labelled = (name) =>
    authoredSource(
      new URL('./fixtures/authoring-native-traits/traits.proto.ts.txt', import.meta.url),
      name,
      name
    ).component;
  const programs = [
    ['native_local', await corpus('override/local-only-web/NativeLocal-d16d9049')],
    ['native_counter', await corpus('virtual/react-ast/Counter-f2dec403')],
    ['native_panel', await corpus('override/producer-fail-closed/Panel-4351cbeb')],
    ['native_panel_b', await corpus('override/producer-fail-closed/Panel-08be8989')],
    ['native_local_counter', await corpus('virtual/local-only-react/LocalCounter-106ce5ad')],
    ['native_inc_panel', await corpus('virtual/middle-end/Panel-753c5a83')],
    ['native_styled_panel', await corpus('virtual/producer/Panel-5d2ddeaa')],
    ['press_probe', pressProbe()],
    ['labelled_button', labelled('LabelledButton')],
    ['field_label', labelled('FieldLabel')],
    ['native_control_target', labelled('NativeControlTarget')],
    ['observer_probe', observerProbe()],
    ['lifecycle_probe', lifecycle.lifecycleProbe()],
    ['lifecycle_tree', lifecycle.lifecycleTree()],
    ['native_inputs', withSameScopeResponses(nativeInputs())],
    ['native_global_inputs', withSameScopeResponses(nativeGlobalInputs())],
    ['performance_key', performanceKeyProbe()],
    ['returned_values', values],
    ['scoped_effects', scopedEffects.component],
    ['context_reader', contextReader()],
    ['context_relay', contextRelay()],
    ['context_provider', contextProvider()],
    ['styled_context_reader', styledContextReader()],
    [
      'slot_wrapper',
      authoredSource(
        new URL('./fixtures/authoring-feedback/feedback.proto.ts.txt', import.meta.url),
        'Wrapper',
        'Wrapper'
      ).component,
    ],
    ['lifecycle_counter', lifecycleCounter()],
    ['confirmed_counter', lifecycle.confirmedLifecycleCounter()],
    [
      'conditional_task_flow',
      conditionalTaskFlow(),
      { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } },
    ],
    [
      'structured_task_flow',
      structuredTaskFlow(20),
      { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } },
    ],
    [
      'observer_task',
      observedTask(),
      { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } },
    ],
    [
      'captured_pair',
      pair,
      { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } },
    ],
    ['delivery_badge', readonlyBadge()],
    ['focused_badge', focused],
    ['generated_empty', emptyBox],
    ['geometry_exact', geometryExact.component],
    ['fade', fade.component],
    ['geometry_later', geometryLater.component],
    ['view_axis_both', viewAxisBoth.component],
    [
      'placed',
      authoredSource(
        new URL('./fixtures/authoring-overlay/placed.proto.ts.txt', import.meta.url),
        'Placed',
        'Placed'
      ).component,
    ],
    ['view_axis_surface', axisGestureSurfaceProbe()],
    ['view_axis_vertical', verticalAxisProbe()],
    ['scroll_box', scrollBox.component],
    ['scroll_rows', scrollRows.component],
    ['horizontal_scroll', horizontalScroll.component],
    ['dual_scroll', dualScroll.component],
    ['selection_control', controlledSelection()],
    ['dynamic_selection', dynamicSelection()],
    ['failure_reader', failureReader, keyedFileBinding],
    ['fallback_probe', fallbackProbe()],
    ['authoring_badge', authoredInput.component],
    ['controlled_toggle', toggle.component],
    ['accessible_toggle', accessibleToggle],
    ['context_owner', contextOwner.component],
    ['keyed_task_owner', keyedOwner.component, keyedFileBinding],
    ['pair_reader', pairReader.component, keyedFileBinding],
    ['direct_pair_reader', directPairReader.component, keyedFileBinding],
    ['policy_reader', policyReader.component, keyedFileBinding],
    ['sync_tree', syncTree.component],
    ['equals_parity', equalsParity.component],
    ['utf16_order', utf16Order.component],
    ['list_position', positions.component],
    ['bidi_text', bidiText.component],
    ['literal_values', literal.component],
    [
      'tabs_owner',
      tabsOwner.component,
      { 'authoring.load-tab': { path: 'crate::tabs_loader::load_owner_tab' } },
    ],
    [
      'async_tab_panel',
      tabsPanel.component,
      { 'authoring.load-tab': { path: 'crate::tabs_loader::load_panel_tab' } },
    ],
    [
      'records_workspace',
      c45Workspace,
      {
        'app.load-tab': { path: 'crate::record_store::load_workspace_tab' },
        'app.load-record': { path: 'crate::record_store::load_workspace_record' },
        'app.save-record': { path: 'crate::record_store::save_workspace_record' },
      },
    ],
    [
      'record_editor',
      c45EditorV1,
      {
        'app.load-record': { path: 'crate::record_store::load_editor_record' },
        'app.save-record': { path: 'crate::record_store::save_editor_record' },
      },
    ],
    [
      'record_editor_v2',
      c45EditorV2,
      {
        'app.load-record': { path: 'crate::record_store::load_editor_v2_record' },
        'app.save-record': { path: 'crate::record_store::save_editor_v2_record' },
      },
    ],
    ...[
      'RovingList',
      'RovingItem',
      'RovingManualList',
      'RovingSelectedList',
      'RovingActiveList',
      'RovingNoArrowList',
      'RovingTabList',
    ].map((name) => [name.replace(/(?!^)[A-Z]/g, '_$&').toLowerCase(), roving(name)]),
    ...['Picture', 'Picker'].map((name) => [
      name.toLowerCase(),
      authoredSource(
        new URL('./fixtures/authoring-native-controls/controls.proto.ts.txt', import.meta.url),
        name,
        name
      ).component,
    ]),
    [
      'text_single',
      authoredSource(
        new URL('./fixtures/authoring-native-controls/controls.proto.ts.txt', import.meta.url),
        'Single',
        'Single'
      ).component,
    ],
    [
      'text_multi',
      authoredSource(
        new URL('./fixtures/authoring-native-controls/controls.proto.ts.txt', import.meta.url),
        'Multi',
        'Multi'
      ).component,
    ],
  ];
  const svgStatic = svgGeometryConsumerProbe(false);
  const svgDynamic = svgGeometryConsumerProbe(true);
  writeFileSync(
    join(crate, 'src', 'svg.rs'),
    [
      ['static_svg', svgStatic],
      ['dynamic_svg', svgDynamic],
    ]
      .map(([name, program]) => `pub mod ${name} {\n${emitGpui(program)}\n}\n`)
      .join('\n'),
    { flag: 'wx' }
  );
  writeFileSync(
    join(crate, 'src', 'host_bindings.rs'),
    [
      'AsyncRegion',
      'BusyPanel',
      'Choice',
      'Shortcut',
      'PressWatch',
      'Popup',
      'PlainPress',
      'PressFacts',
      'Region',
      'Sheet',
    ]
      .map((name) => {
        const produced = authoredHostBinding(name);
        assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
        const module = name.replace(/(?!^)[A-Z]/g, '_$&').toLowerCase();
        return `pub mod ${module} {\n${emitGpui(produced.component)}\n}\n`;
      })
      .join('\n'),
    { flag: 'wx' }
  );
  // A list and its rows, from separate modules that share the family and from one module.
  const [list, row, rows, motion, measured, button] = [
    'List',
    'Row',
    'default',
    'MotionList',
    'MeasuredList',
    'ButtonRow',
  ].map((name) => {
    const produced = authoredParts(name);
    assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
    return produced.component;
  });
  const [{ id: family }] = list.families;
  const shared = new Map([[family, 'crate::ordered_parts::family']]);
  writeFileSync(
    join(crate, 'src', 'ordered_parts.rs'),
    Object.entries({
      family: emitGpuiDeclaration(row, family),
      list_part: emitGpui(list, { shared }),
      row_part: emitGpui(row, { shared }),
      rows: emitGpui(rows),
      motion: emitGpui(motion),
      measured: emitGpui(measured, { shared }),
      button_row: emitGpui(button, { shared }),
    })
      .map(([name, code]) => `pub mod ${name} {\n${code}\n}\n`)
      .join('\n'),
    { flag: 'wx' }
  );
  // An owner and its choices ask each other for actions and the focus.
  const [group, choice, selector] = ['Group', 'Choice', 'default'].map((name) => {
    const produced = authoredRequests(name);
    assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
    return produced.component;
  });
  const commands = {
    family: group.families[0].id,
    selection: group.keys[0].binding.id,
  };
  const commandModules = new Map(
    Object.entries(commands).map(([name, id]) => [id, `crate::part_commands::${name}`])
  );
  writeFileSync(
    join(crate, 'src', 'part_commands.rs'),
    Object.entries({
      family: emitGpuiDeclaration(choice, commands.family),
      selection: emitGpuiDeclaration(choice, commands.selection),
      group_part: emitGpui(group, { shared: commandModules }),
      choice_part: emitGpui(choice, { shared: commandModules }),
      selector: emitGpui(selector),
    })
      .map(([name, code]) => `pub mod ${name} {\n${code}\n}\n`)
      .join('\n'),
    { flag: 'wx' }
  );
  // One file per component and per shared declaration, named as the project build names them.
  const separate = join(crate, 'src', 'separate_modules');
  const separateFiles = new Map();
  for (const [name, { component, diagnostics, declarations }] of [
    ['LevelOwner', authoredContextSource()],
    ['LevelReader', authoredContextSource('LevelReader', 'LevelReader')],
    ['List', authoredParts('List')],
    ...['Frame', 'Caption', 'Entry'].map((name) => [name, authoredCaption(name)]),
    ...['Bubble', 'Pin', 'Panel'].map((name) => [name, authoredBubble(name)]),
    ['Watcher', authoredWatcher()],
    ...['Falls', 'Slides'].map((name) => [name, authoredPath(name)]),
    ['SelectRoot', officialPart('base/select/root')],
    ['SelectItem', officialPart('base/select/item')],
    ['RadioRoot', officialPart('base/radio-group/root')],
    ['RadioItem', officialPart('base/radio-group/item')],
    ['CollapsibleRoot', officialPart('base/collapsible/root')],
    ['CollapsibleContent', officialPart('base/collapsible/content')],
    ['TabsRoot', officialPart('base/tabs/root')],
    ['TabsIndicator', officialPart('base/tabs/indicator')],
    ['TabsList', officialPart('base/tabs/list')],
    ['TabsTrigger', officialPart('base/tabs/trigger')],
    ['TabsContent', officialPart('base/tabs/content')],
    ['FieldsetRoot', officialPart('base/fieldset/root')],
    ['FieldsetLegend', officialPart('base/fieldset/legend')],
    ['FieldsetDescription', officialPart('base/fieldset/description')],
    ['HoverCardRoot', officialPart('base/hover-card/root')],
    ['ToastRoot', officialPart('base/toast/root')],
    ['ToastViewport', officialPart('base/toast/viewport')],
    ['HoverCardTrigger', officialPart('base/hover-card/trigger')],
    ['HoverCardContent', officialPart('base/hover-card/content')],
    ['PopoverRoot', officialPart('base/popover/root')],
    ['PopoverTrigger', officialPart('base/popover/trigger')],
    ['PopoverContent', officialPart('base/popover/content')],
    ['AlertDialogCancel', officialPart('base/alert-dialog/cancel')],
    ['SliderRoot', officialPart('base/slider/root')],
    ['SelectableRow', officialPart('base/selectable-row/root')],
    ['GlassSliderTrack', officialPart('liquid-glass/slider/track')],
    ['ProgressRoot', officialPart('base/progress/root')],
    ['ProgressLabel', officialPart('base/progress/label')],
    ['DialogTitle', officialPart('base/dialog/title')],
    ['DialogRoot', officialPart('base/dialog/root')],
    ['DialogTrigger', officialPart('base/dialog/trigger')],
    ['DialogOverlay', officialPart('base/dialog/overlay')],
    ['DialogContent', officialPart('base/dialog/content')],
    ['DrawerRoot', officialPart('base/drawer/root')],
    ['DrawerHandle', officialPart('base/drawer/handle')],
    ['DrawerContent', officialPart('brutalist/drawer/content')],
    ['TreeRoot', officialPart('base/tree/root')],
    ['TreeItem', officialPart('base/tree/item')],
    ['SwitchRoot', officialPart('base/switch/root')],
    ['SwitchThumb', officialPart('base/switch/thumb')],
    ['ToggleGroupRoot', officialPart('brutalist/toggle-group/root')],
    ['ToolbarRoot', officialPart('duostrap/toolbar/root')],
  ]) {
    assert.deepEqual(diagnostics, [], name);
    const shared = new Map();
    for (const [id, { name: constant }] of declarations) {
      const module = targetDeclarationModule('gpui', `${constant}-1a2b3c4d`);
      const text = emitGpuiDeclaration(component, id);
      assert.equal(separateFiles.get(module.name) ?? text, text, 'users print one module');
      separateFiles.set(module.name, text);
      shared.set(id, module.specifier);
    }
    const missing = [];
    const onWarning = ({ message }) => missing.push(message.match(/without its (.*?)\./)[1]);
    separateFiles.set(name, emitGpui(component, { shared, onWarning }));
    assert.deepEqual(
      missing,
      {
        TreeItem: ['accessible setSize', 'accessible controls'],
        TabsTrigger: ['accessible controls'],
        PopoverTrigger: ['accessible controls'],
        DialogTrigger: ['accessible controls'],
        DrawerHandle: ['accessible controls'],
      }[name] ?? [],
      name
    );
  }
  mkdirSync(separate);
  for (const [name, text] of separateFiles) writeFileSync(join(separate, `${name}.rs`), text);
  writeFileSync(
    join(separate, 'mod.rs'),
    `#![allow(non_snake_case)]\n${[...separateFiles.keys()].map((name) => `pub mod ${name};\n`).join('')}`
  );
  // The official parts, from their unchanged sources. The tests drive some; the others compile.
  const repository = new URL('../../../', import.meta.url);
  const parts = ['base', 'brutalist', 'duostrap', 'shadcn']
    .flatMap((library) => [`${library}/button`, `${library}/toggle`])
    .map((part) => {
      const [library, name] = part.split('/');
      const file = `packages/prototypes/${library}/src/${name}/${name}.proto.ts`;
      return {
        module: library === 'base' ? name : `${library}_${name}`,
        publicName: name[0].toUpperCase() + name.slice(1),
        fileName: fileURLToPath(new URL(file, repository)),
      };
    })
    .concat(
      [
        'base/separator',
        'base/live-region',
        'base/native-file-input',
        'base/checkbox',
        'brutalist/skeleton',
        'brutalist/spinner',
      ].map((part) => {
        const [library, name] = part.split('/');
        return {
          module: name.replaceAll('-', '_'),
          publicName: name.replace(/(?:^|-)(\w)/g, (_, letter) => letter.toUpperCase()),
          fileName: fileURLToPath(
            new URL(`packages/prototypes/${library}/src/${name}/root.proto.ts`, repository)
          ),
        };
      })
    );
  parts.push({
    module: 'glass_button',
    publicName: 'Button',
    fileName: fileURLToPath(
      new URL('packages/prototypes/liquid-glass/src/button/button.proto.ts', repository)
    ),
  });
  for (const part of ['brutalist/meter/indicator', 'shadcn/progress/indicator']) {
    const [library, family, leaf] = part.split('/');
    parts.push({
      module: `${library}_${family}_${leaf}`,
      publicName: 'Part',
      fileName: fileURLToPath(
        new URL(`packages/prototypes/${library}/src/${family}/${leaf}.proto.ts`, repository)
      ),
    });
  }
  const officialProgram = createProtoProgram({
    rootNames: parts.map((part) => part.fileName),
    project: fileURLToPath(new URL('tsconfig.json', repository)),
  });
  const warned = [];
  writeFileSync(
    join(crate, 'src', 'official.rs'),
    parts
      .map(({ module, ...source }) => {
        const produced = produceComponentIR(officialProgram, source);
        assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
        const onWarning = ({ message }) =>
          warned.push(`${module}: ${message.split('without ')[1]}`);
        return `pub mod ${module} {\n${emitGpui(produced.component, { onWarning })}\n}\n`;
      })
      .join('\n'),
    { flag: 'wx' }
  );
  assert.deepEqual(warned, [
    'glass_button: its grow. GPUI paints the root at the size of its layout.',
    'glass_button: its pull. GPUI keeps a held root in place.',
    'glass_button: its light. GPUI keeps the fill of a held root.',
  ]);
  // The native printer opens the module with a wrapped attribute; the old emitter cannot.
  assert.ok(emitGpui(pressProbe()).startsWith('#[allow(\n'), 'the press probe prints natively');
  for (const [module, program, bindings] of programs) {
    const rust = emitGpui(program, bindings ? { bindings } : undefined);
    writeFileSync(join(crate, 'src', `${module}.rs`), rust, { flag: 'wx' });
  }
  for (const [module, partId] of [
    ['official_input', 'base/input/root'],
    ['official_textarea', 'base/textarea/root'],
  ]) {
    const rust = emitGpui(officialPart(partId).component);
    writeFileSync(join(crate, 'src', `${module}.rs`), rust, { flag: 'wx' });
  }
  for (const [module, fixture] of [
    ['handwritten_empty', './benchmarks/handwritten-gpui-empty.rs.in'],
    ['handwritten_toggle', './benchmarks/handwritten-gpui-toggle.rs.in'],
    ['handwritten_badge', './benchmarks/handwritten-gpui-badge.rs.in'],
  ]) {
    const source = readFileSync(new URL(fixture, import.meta.url), 'utf8');
    assert.doesNotMatch(
      source,
      /proto_ui_gpui_support/,
      `${module} handwritten GPUI baseline must not import proto_ui_gpui_support`
    );
    writeFileSync(join(crate, 'src', `${module}.rs`), source, { flag: 'wx' });
  }
  // The other scoped corpus programs print natively and compile.
  const scoped = [];
  for (const library of ['brutalist', 'duostrap', 'liquid-glass']) {
    for (const control of ['input', 'textarea']) {
      const part = officialPart(`${library}/${control}/root`);
      assert.equal(part.status, 'produced', JSON.stringify(part.diagnostics));
      scoped.push(`pub mod m${scoped.length} {\n${emitGpui(part.component)}\n}\n`);
    }
  }
  for (const id of [
    'override/producer-fail-closed/Panel-60e95c14',
    'override/react-value-readers/Readers-93fecc60',
    'override/react-value-readers/SharedReaders-0b7ea32c',
    'override/react-value-readers/SharedReaders-489a47c6',
    'override/react-value-readers/SharedReaders-ef8159b3',
    'override/producer-context-read-order/default-9f654c05',
    'override/producer-context-read-order/default-e8589f55',
    'override/producer-context-read-order/default-f1b56837',
    'source/authoring-created/created.SynchronousCreated',
    'source/authoring-flutter-boundaries/boundaries.CleanupOwner',
    'source/authoring-flutter-boundaries/boundaries.StateEditor',
    'virtual/authored-action-retirement-web-components/Created-48c36649',
    'virtual/producer/Panel-0dd2bb6a',
    'virtual/react-ast/Lifecycle-9709b1af',
    'virtual/react-ast/Reader-a5737087',
    'virtual/source-cli/default-66c972db',
    'virtual/source-cli/HTMLDivElement-f15ee0bf',
    'virtual/source-cli/Observed-113e3f73',
  ]) {
    const rust = emitGpui(await corpus(id));
    assert.ok(rust.startsWith('#[allow(\n'), `${id} prints natively`);
    scoped.push(`pub mod m${scoped.length} {\n${rust}}\n`);
  }
  writeFileSync(join(crate, 'src', 'scoped_corpus.rs'), scoped.join(''), { flag: 'wx' });

  const result = spawnSync(
    'cargo',
    [
      'test',
      '--manifest-path',
      cargoToml,
      '--test',
      'native',
      '--',
      '--format',
      'pretty',
      '--color',
      'never',
    ],
    {
      cwd: crate,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }
  );
  if (result.stdout) t.diagnostic(result.stdout.trimEnd());
  assert.ifError(result.error);
  assert.equal(
    result.status,
    0,
    `cargo test failed (${result.signal ?? result.status}) in ${crate}`
  );
  const summary =
    /^test result: ok\. (\d+) passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;/m.exec(
      result.stdout
    );
  assert.ok(summary, 'Cargo must execute the native tests without ignored or filtered cases');
  assert.match(
    result.stdout,
    /^test controlled_source::uncontrolled_pointer_commit_survives_default_changes_and_reattachment \.\.\. ok\r?$/m
  );
  assert.match(
    result.stdout,
    /^test authoring_badge::retained_authoring_badge_paints_its_label_chip_and_nested_dot_as_inputs_change \.\.\. ok\r?$/m
  );
  for (const passedCase of [
    /^test badge_focus_follows_pointer_and_survives_repaint \.\.\. ok\r?$/m,
    /^test controlled_source::accesskit_pressed_follows_accepted_input_and_preserves_disabled_naming \.\.\. ok\r?$/m,
    /^test observer_probe::state_observers_follow_effects_and_ignore_failed_or_equal_publications \.\.\. ok\r?$/m,
    /^test observer_probe::input_and_context_observers_keep_committed_baselines_across_rebinding \.\.\. ok\r?$/m,
    /^test observer_probe::observer_segments_follow_implicit_reentry_after_all_commit_effects \.\.\. ok\r?$/m,
    /^test observer_probe::task_segments_publish_one_observation_at_each_await \.\.\. ok\r?$/m,
    /^test observer_probe::observed_task_unmount_cancels_queued_publication \.\.\. ok\r?$/m,
    /^test observer_probe::observed_task_cancel_suppresses_the_next_segment \.\.\. ok\r?$/m,
    /^test observer_probe::later_native_submissions_cannot_overtake_reserved_change_observers \.\.\. ok\r?$/m,
    /^test lifecycle_probe::view_epochs_cleanup_detach_and_remount_without_recreation_or_move_cleanup \.\.\. ok\r?$/m,
    /^test lifecycle_probe::keyed_retirement_runs_cleanup_after_parent_effects_before_withdrawing_context \.\.\. ok\r?$/m,
    /^test scoped_mount::context_reader_requires_its_provider_and_repaints_on_publication_and_rebind \.\.\. ok\r?$/m,
    /^test scoped_mount::a_style_rule_follows_the_context_it_reads \.\.\. ok\r?$/m,
    /^test scoped_mount::context_relay_publishes_its_own_value_to_the_scope_it_hands_children \.\.\. ok\r?$/m,
    /^test scoped_mount::mounted_after_paint_once_per_epoch \.\.\. ok\r?$/m,
    /^test scoped_mount::created_and_unmounted_hooks_bracket_the_view_and_outlive_the_last_handle \.\.\. ok\r?$/m,
    /^test slot_content::content_keeps_its_element_state_through_an_input_change_and_a_style_rule \.\.\. ok\r?$/m,
    /^test slot_content::a_root_slot_draws_the_current_content_and_releases_what_it_replaced \.\.\. ok\r?$/m,
    /^test control_label::a_label_names_its_button_and_runs_its_action \.\.\. ok\r?$/m,
    /^test control_label::a_label_names_a_root_that_declares_no_role \.\.\. ok\r?$/m,
    /^test control_label::an_association_follows_its_only_mounted_pair \.\.\. ok\r?$/m,
    /^test ordered_parts::official_toggle_group_normalizes_text_list_defaults \.\.\. ok\r?$/m,
    ...['separate_modules', 'one_module'].flatMap((form) =>
      [
        'lookups_follow_the_drawn_order_and_the_committed_states',
        'identity_follows_the_drawn_entity_through_filter_reorder_and_replacement',
        'a_part_belongs_to_the_nearest_root_and_follows_a_new_scope',
        'a_failed_lookup_ends_the_action_without_a_commit',
        'a_new_part_among_cached_views_gets_its_own_place',
        'an_observed_input_reads_the_order_of_the_frame_it_changes_with',
      ].map((name) => new RegExp(`^test ordered_parts::${form}::${name} \\.\\.\\. ok\\r?$`, 'm'))
    ),
    ...[
      'plain_cached_list_and_deferred_rows_follow_the_tree',
      'a_part_that_moves_past_reused_views_gets_its_new_place',
      'a_hidden_row_stays_and_a_measured_row_never_joins',
      'every_window_keeps_its_own_places',
      'a_preference_that_arrives_with_a_frame_reads_the_order_of_that_frame',
      'a_geometry_sample_and_a_literal_state_follow_the_parts_of_the_frame',
      'a_part_that_is_a_button_reads_its_place_on_focus_and_keeps_it_through_a_press',
    ].map((name) => new RegExp(`^test ordered_parts::places::${name} \\.\\.\\. ok\\r?$`, 'm')),
    ...['separate_modules', 'one_module'].flatMap((form) =>
      [
        'a_key_reaches_the_owner_which_marks_and_focuses_the_next_choice',
        'a_command_follows_the_event_before_it_and_skips_a_disabled_focus',
        'a_choice_takes_the_focus_itself_unless_it_is_disabled',
        'a_part_that_retires_first_neither_asks_nor_answers',
        'a_request_brings_back_the_value_of_the_action_or_says_that_the_part_was_gone',
      ].map((name) => new RegExp(`^test part_commands::${form}::${name} \\.\\.\\. ok\\r?$`, 'm'))
    ),
    /^test separate_modules::a_reader_follows_the_owner_that_another_file_holds \.\.\. ok\r?$/m,
    ...[
      'a_fieldset_takes_its_name_and_description_from_its_parts',
      'a_progress_bar_reports_its_range_and_takes_the_name_of_its_label',
      'a_glass_root_points_at_the_accessible_text_inside_its_part',
      'a_title_shows_its_text_and_has_no_name_of_its_own',
      'tree_items_place_themselves_and_a_letter_finds_one',
    ].map((name) => new RegExp(`^test accessible_parts::${name} \\.\\.\\. ok\\r?$`, 'm')),
    /^test separate_modules::collapsible_content_leaves_when_it_closes_and_starts_anew \.\.\. ok\r?$/m,
    /^test separate_modules::a_reader_without_an_owner_names_the_missing_key \.\.\. ok\r?$/m,
    /^test native_button::press_commits_run_the_value_entry_until_the_button_disables_itself \.\.\. ok\r?$/m,
    /^test official_button::it_presses_by_pointer_and_key_and_prevents_only_its_own_space \.\.\. ok\r?$/m,
    /^test official_button::it_styles_for_reduced_motion_before_it_paints \.\.\. ok\r?$/m,
    /^test official_button::it_moves_to_its_pressed_style_unless_motion_is_reduced \.\.\. ok\r?$/m,
    /^test official_button::it_leaves_the_tab_order_while_disabled_and_the_keyboard_once_unmounted \.\.\. ok\r?$/m,
    /^test host_bindings::a_sheet_slides_with_its_content_and_follows_a_hand \.\.\. ok\r?$/m,
    /^test host_bindings::a_hidden_button_takes_no_space_input_or_focus \.\.\. ok\r?$/m,
    /^test host_bindings::a_press_that_ends_early_keeps_focus_and_a_disabled_region_its_place \.\.\. ok\r?$/m,
    /^test host_bindings::busy_state_reaches_the_accessibility_node_of_a_named_and_an_unnamed_root \.\.\. ok\r?$/m,
    /^test host_bindings::accessible_activation_toggles_a_named_checkbox_until_it_is_disabled \.\.\. ok\r?$/m,
    /^test host_bindings::press_commits_carry_click_keys_and_mouse_release_modifiers \.\.\. ok\r?$/m,
    /^test official_checkbox::base_checkbox_ignores_enter_and_commits_space_and_modified_clicks \.\.\. ok\r?$/m,
    /^test host_bindings::input_around_a_bare_or_portalled_root_reaches_its_listeners \.\.\. ok\r?$/m,
    /^test official_button::it_forgets_a_press_that_a_drag_or_its_window_or_disabling_took \.\.\. ok\r?$/m,
    /^test official_button::it_shows_focus_after_a_key_and_loses_it_with_its_window \.\.\. ok\r?$/m,
    /^test official_button::it_draws_each_focus_change \.\.\. ok\r?$/m,
    /^test official_button::it_reports_no_focus_while_it_is_hidden \.\.\. ok\r?$/m,
    /^test official_button::it_takes_its_name_from_bare_text_in_the_slot \.\.\. ok\r?$/m,
    /^test native_inputs::native_input_deadlines_use_entry_state_and_pointer_facts_are_honest \.\.\. ok\r?$/m,
    /^test native_inputs::global_pointer_input_observes_its_window_outside_the_root_and_retires_with_the_view \.\.\. ok\r?$/m,
    /^test native_inputs::performance_key_local_key_down_up_facts_and_prevent_default \.\.\. ok\r?$/m,
    /^test public_action_values::public_actions_preserve_scalar_text_record_and_early_return_values \.\.\. ok\r?$/m,
    /^test public_action_values::queued_typed_results_resolve_in_order_and_wake_their_futures \.\.\. ok\r?$/m,
    /^test public_action_values::queued_typed_results_become_disposed_when_their_owner_is_released \.\.\. ok\r?$/m,
    /^test public_action_values::another_owners_signal_queues_a_typed_public_result \.\.\. ok\r?$/m,
    /^test staged_failure::a_failed_entry_publishes_nothing_and_a_reentrant_request_waits_for_the_publication \.\.\. ok\r?$/m,
    /^test structured_flow::helper_exit_preserves_caller_suffix_and_operand_snapshots \.\.\. ok\r?$/m,
    /^test structured_flow::converging_calls_preserve_each_branch_and_the_caller_suffix \.\.\. ok\r?$/m,
    /^test structured_flow::conditional_await_joins_consume_each_prepared_site_once \.\.\. ok\r?$/m,
    /^test structured_flow::zero_operand_cancel_is_guarded_and_failed_work_does_not_cancel \.\.\. ok\r?$/m,
    /^test structured_flow::nested_joins_preserve_pending_values_without_early_publication \.\.\. ok\r?$/m,
    /^test captured_pair::distinct_parameters_survive_two_awaits \.\.\. ok\r?$/m,
    /^test sync_retirement::host_drop::independent_leaf_release_drops_host_resources_while_another_owner_is_live \.\.\. ok\r?$/m,
    /^test sync_retirement::host_drop::host_appearance_on_an_unstyled_reader_releases_after_the_window_drops_it \.\.\. ok\r?$/m,
    /^test sync_retirement::host_drop::key_removal_releases_host_captures_after_logical_withdrawal \.\.\. ok\r?$/m,
    /^test sync_retirement::host_drop::live_replacement_releases_old_appearance_and_resolver_captures \.\.\. ok\r?$/m,
    /^test sync_retirement::removing_a_synchronous_keyed_branch_retires_actions_and_descendant_observers \.\.\. ok\r?$/m,
    /^test sync_retirement::withdrawn_style_binding_rejects_mount_and_rebind_before_mutation \.\.\. ok\r?$/m,
    /^test keyed_task_source::reorder_removal_and_physical_move_preserve_the_correct_owned_task \.\.\. ok\r?$/m,
    /^test keyed_task_source::releasing_the_parent_ends_retained_keyed_tasks_before_their_files_can_publish \.\.\. ok\r?$/m,
    /^test direct_pair::original_parameter_is_first_read_after_two_awaits_and_a_jump \.\.\. ok\r?$/m,
    /^test equals_parity::generated_equals_matches_runtime_equals_for_composites \.\.\. ok\r?$/m,
    /^test utf16_order::string_relations_order_by_utf16_code_unit_like_javascript \.\.\. ok\r?$/m,
    /^test list_position::list_operations_by_position_report_what_every_target_reports \.\.\. ok\r?$/m,
    /^test literal_values::a_literal_type_reaches_states_events_context_and_results \.\.\. ok\r?$/m,
    /^test bidi_text::bidi_controls_in_authored_text_compile_and_render_unchanged \.\.\. ok\r?$/m,
    /^test bidi_text::a_search_ignores_case_width_ligatures_and_accents \.\.\. ok\r?$/m,
    /^test direct_pair::superseded_second_read_cannot_publish_its_prefix_on_the_same_reader \.\.\. ok\r?$/m,
    /^test pair_source::two_file_awaits_publish_each_stage_and_read_current_context \.\.\. ok\r?$/m,
    /^test pair_source::ending_the_owner_during_the_second_await_isolates_its_replacement \.\.\. ok\r?$/m,
    /^test resumed_failure::failed_action_discards_task_cancellation_and_both_serial_reads_complete \.\.\. ok\r?$/m,
    /^test resumed_failure::failed_action_discards_task_start_before_any_receipt_or_file_request \.\.\. ok\r?$/m,
    /^test resumed_failure::failed_resumed_writes_stay_unpublished_and_the_next_read_commits \.\.\. ok\r?$/m,
    /^test resumed_failure::queued_read_starts_with_current_context_after_the_active_read_fails \.\.\. ok\r?$/m,
    /^test task_policy_source::cancelling_serial_reads_keeps_parallel_work_live_and_allows_a_fresh_read \.\.\. ok\r?$/m,
    /^test task_policy_source::declared_serial_and_parallel_tasks_capture_context_at_their_own_start \.\.\. ok\r?$/m,
    /^test task_policy_source::disposing_a_reader_retires_its_active_and_queued_serial_submissions \.\.\. ok\r?$/m,
    /^test task_policy_source::restarting_serial_reads_in_one_action_cancels_the_old_reads_and_starts_the_replacement \.\.\. ok\r?$/m,
    /^test context_source::authored_owner_keeps_the_keyed_reader_and_supplies_a_reader_in_another_window \.\.\. ok\r?$/m,
    /^test context_source::required_reader_rejects_absence_and_the_other_key_with_the_same_label \.\.\. ok\r?$/m,
    /^test context_source::equal_replacement_withdraws_the_old_provider_and_a_physical_move_retains_the_reader \.\.\. ok\r?$/m,
    /^test tabs_source::default_owner_keeps_its_pending_panel_through_select_and_physical_reattachment \.\.\. ok\r?$/m,
    /^test tabs_source::ready_file_and_business_error_publish_after_the_loading_commit \.\.\. ok\r?$/m,
    /^test tabs_source::pending_panel_reads_the_current_provider_after_an_equal_rebind \.\.\. ok\r?$/m,
    /^test tabs_source::latest_reload_and_explicit_cancel_have_distinct_terminal_outcomes \.\.\. ok\r?$/m,
    /^test tabs_source::released_panel_cannot_submit_a_late_file_result_to_its_replacement \.\.\. ok\r?$/m,
    /^test svg_geometry::circle_ellipse_and_rounded_rect_record_exact_cubic_arguments \.\.\. ok\r?$/m,
    /^test glass::glass_reads_the_stated_scene_at_its_own_place_and_keeps_its_picture \.\.\. ok\r?$/m,
    /^test glass::a_part_that_cannot_be_glass_keeps_its_background_and_says_why \.\.\. ok\r?$/m,
    /^test glass::glass_is_shown_by_default_when_preferences_are_unknown \.\.\. ok\r?$/m,
    /^test glass::an_official_button_shows_the_glass_that_its_rules_ask_for \.\.\. ok\r?$/m,
    /^test glass::tinted_glass_paints_its_style_fill_and_keeps_its_opaque_fallback \.\.\. ok\r?$/m,
    /^test glass::the_lens_draws_the_colours_and_shifts_measured_on_the_simulator \.\.\. ok\r?$/m,
    /^test svg_geometry::gpui_paints_svg_shapes_with_their_transform_stroke_and_fill_rule \.\.\. ok\r?$/m,
    /^test svg_geometry::generated_static_and_dynamic_svg_components_render_in_headless_gpui \.\.\. ok\r?$/m,
    /^test handwritten_baseline::gpui_generated_and_handwritten_toggle_match_independent_uncontrolled_and_controlled_traces \.\.\. ok\r?$/m,
    /^test handwritten_baseline::gpui_toggle_baseline_harness_rejects_broken_negative_control \.\.\. ok\r?$/m,
    /^test handwritten_baseline::gpui_generated_and_handwritten_empty_views_mount_and_render_identically \.\.\. ok\r?$/m,
    /^test handwritten_baseline::gpui_generated_and_handwritten_readonly_badge_match_independent_trace \.\.\. ok\r?$/m,
    /^test view_presence::content_stays_until_its_phase_is_over \.\.\. ok\r?$/m,
    /^test view_presence::a_root_follows_its_path_and_turns_back_on_it \.\.\. ok\r?$/m,
    /^test view_presence::a_new_target_waits_for_the_phase_or_ends_it \.\.\. ok\r?$/m,
    /^test view_presence::a_hover_card_opens_beside_its_trigger_and_leaves_after_its_time \.\.\. ok\r?$/m,
    /^test view_geometry::exact_revision_returns_real_laid_out_gpui_bounds_after_frame_commit \.\.\. ok\r?$/m,
    /^test view_geometry::exact_v1_is_superseded_while_at_least_resolves_with_v2_on_coalesced_commit \.\.\. ok\r?$/m,
    /^test view_geometry::no_duplicate_commit_on_unrelated_parent_rerender_or_window_refresh \.\.\. ok\r?$/m,
    /^test view_geometry::disposed_and_unmounted_owner_cancels_pending_geometry_requests_cleanly \.\.\. ok\r?$/m,
    /^test view_geometry::detached_geometry_lease_clears_pending_requests_before_remount \.\.\. ok\r?$/m,
    /^test view_geometry::rapid_detach_and_remount_before_executor_flush_clears_pending_and_advances_generation \.\.\. ok\r?$/m,
    /^test positioning::a_panel_follows_a_part_of_its_family \.\.\. ok\r?$/m,
    /^test positioning::a_press_outside_and_escape_close_the_layer_on_top \.\.\. ok\r?$/m,
    /^test positioning::a_layer_inside_another_is_asked_first \.\.\. ok\r?$/m,
    /^test dialog::it_covers_the_window_and_stands_in_its_middle \.\.\. ok\r?$/m,
    /^test dialog::a_mask_can_let_presses_through \.\.\. ok\r?$/m,
    /^test dialog::the_focus_stays_in_and_comes_back \.\.\. ok\r?$/m,
    /^test dialog::a_layer_that_opens_with_its_dialog_is_above_it \.\.\. ok\r?$/m,
    /^test dialog::a_layer_stands_over_those_before_it \.\.\. ok\r?$/m,
    /^test drawer::it_comes_in_from_the_edge_that_it_lies_on \.\.\. ok\r?$/m,
    /^test drawer::a_hand_moves_it_and_a_spring_ends_the_way \.\.\. ok\r?$/m,
    /^test drawer::it_leaves_from_the_hand \.\.\. ok\r?$/m,
    /^test popover::the_focus_goes_in_and_comes_back \.\.\. ok\r?$/m,
    /^test popover::the_focus_goes_to_the_part_that_asks_for_it \.\.\. ok\r?$/m,
    /^test popover::a_focus_elsewhere_closes_and_stays_there \.\.\. ok\r?$/m,
    /^test popover::a_press_closes_once \.\.\. ok\r?$/m,
    /^test focus_watch::the_root_hears_of_each_focus_that_goes_elsewhere \.\.\. ok\r?$/m,
    /^test radio_group::a_pressed_item_asks_the_root_and_takes_its_answer \.\.\. ok\r?$/m,
    /^test select::a_pressed_item_asks_the_root_and_takes_its_answer \.\.\. ok\r?$/m,
    /^test selectable_row::a_double_click_activates_once \.\.\. ok\r?$/m,
    /^test decoration::the_rail_reaches_past_its_track_and_moves_no_content \.\.\. ok\r?$/m,
    /^test positioning::a_panel_stands_beside_its_anchor_and_flips_or_stays_inside_at_the_edges \.\.\. ok\r?$/m,
    /^test positioning::a_surface_over_its_anchor_starts_at_the_edge_with_more_room \.\.\. ok\r?$/m,
    /^test positioning::the_arrow_points_at_the_anchor_or_stays_away_from_the_corners \.\.\. ok\r?$/m,
    /^test view_axis::both_axis_captured_drag_matches_canonical_ratios_deltas_and_outside_bounds_capture \.\.\. ok\r?$/m,
    /^test view_axis::the_innermost_gesture_takes_the_mouse_and_a_lost_release_ends_it \.\.\. ok\r?$/m,
    /^test view_axis::contact_facts_are_physical_pixels_with_keys_and_press_count_for_mouse_and_touch \.\.\. ok\r?$/m,
    /^test view_axis::disabled_read_only_rtl_and_epoch_cancel_active_drag_and_directional_activation_recognizes_axis \.\.\. ok\r?$/m,
    /^test view_axis::vertical_axis_hidden_geometry_window_blur_and_detach_remount_generation \.\.\. ok\r?$/m,
    /^test scroll::equal_height_rows_compensate_only_for_prepend \.\.\. ok\r?$/m,
    /^test scroll::hidden_ancestor_keeps_position_request_pending_until_prepaint \.\.\. ok\r?$/m,
    /^test scroll::appending_below_the_viewport_does_not_trigger_anchor_compensation \.\.\. ok\r?$/m,
    /^test scroll::vertical_position_revision_preserve_anchor_and_detach_remount_generation \.\.\. ok\r?$/m,
    /^test scroll::user_scroll_event_updates_offset_and_emits_a_position_sample \.\.\. ok\r?$/m,
    /^test scroll::both_axes_report_their_facts_and_take_the_scroll_keys \.\.\. ok\r?$/m,
    /^test scroll::horizontal_position_uses_x_axis_and_samples_viewport_ratio \.\.\. ok\r?$/m,
    /^test list_detail_edit::workspace_list_detail_tabs_and_leave_during_pending_request \.\.\. ok\r?$/m,
    /^test list_detail_edit::record_editor_validation_failure_recovery_retry_and_retire_cancel \.\.\. ok\r?$/m,
    /^test list_detail_edit::shared_rule_edit_propagates_to_gpui_compiled_editor \.\.\. ok\r?$/m,
    ...[
      'keyboard_navigation_follows_orientation_looping_and_disabled_members',
      'explicit_focus_actions_follow_selected_active_and_loop',
      'entry_policies_choose_initial_tab_stops_and_focus_selected',
      'focus_selected_prefers_selected_and_only_manual_never_falls_back',
      'tab_order_has_one_roving_stop_and_skips_a_manual_group_without_entry',
      'deferred_entry_requests_wait_for_members_and_the_latest_request_wins',
      'pending_entry_applies_when_a_disabled_member_becomes_eligible',
      'keyboard_navigation_ignores_other_policies_and_focus_outside_members',
      'unmounted_members_leave_the_navigation_order',
      'entry_policies_can_observe_a_focus_traversal_with_one_stop',
    ].map((name) => new RegExp(`^test roving_focus::${name} \\.\\.\\. ok\\r?$`, 'm')),
    /^test media::image_tracks_source_validity_and_physical_mount \.\.\. ok\r?$/m,
    /^test media::picker_reports_metadata_and_retires_pending_dialogs \.\.\. ok\r?$/m,
    ...[
      'uncontrolled_input_edits_blur_change_and_reset_value',
      'controlled_input_restores_rejected_edits_and_accepts_owner_updates',
      'read_only_disabled_and_max_length_gating',
      'multiline_textarea_preserves_newlines_and_reports_multiline_role',
      'authoring_native_controls_single_and_multi_report_text_edit_facts',
      'controlled_ime_composition_defers_and_never_reverts_accepted_candidates',
    ].map((name) => new RegExp(`^test text_control::${name} \\.\\.\\. ok\\r?$`, 'm')),
  ]) {
    assert.match(result.stdout, passedCase);
  }
  // Real GPUI library packaging verification via Cargo (`cargo build --lib`).
  const pkgBuild = spawnSync(
    'cargo',
    ['build', '--lib', '--manifest-path', cargoToml, '--message-format=json'],
    {
      cwd: crate,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }
  );
  assert.ifError(pkgBuild.error);
  assert.equal(
    pkgBuild.status,
    0,
    `cargo build --lib failed (${pkgBuild.signal ?? pkgBuild.status}) in ${crate}`
  );
  const rlibArtifacts = pkgBuild.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(
      (msg) =>
        msg?.reason === 'compiler-artifact' &&
        msg.target?.name === 'generated_gpui_consumer' &&
        Array.isArray(msg.filenames)
    )
    .flatMap((msg) => msg.filenames)
    .filter((file) => file.endsWith('.rlib'));
  assert.ok(
    rlibArtifacts.length >= 1 && rlibArtifacts.every((file) => existsSync(file)),
    `Expected compiled GPUI .rlib package artifact, got: ${JSON.stringify(rlibArtifacts)}`
  );
  const resolved = packageTables(readFileSync(cargoLock, 'utf8'));
  assert.deepEqual(
    packageSources(resolved, packageName),
    ['(path)'],
    'Cargo must resolve this unique consumer'
  );
  assert.deepEqual(packageSources(resolved, 'gpui'), [sdkSource]);
  t.diagnostic(`Resolved GPUI: ${sdkSource}#gpui@${gpuiVersion}`);
  if (!retainedRoot) rmSync(crate, { recursive: true });
});

test('an action before disposal is refused as soon as something outside the part can see it', () => {
  const ir = structuredClone(authoredWatcher().component);
  const count = ir.behaviors.find(({ binding }) => binding.name === 'count');
  ir.beforeDispose = [count.binding.id];
  ir.capabilities = ir.capabilities.filter(({ kind }) => kind !== 'boundary');
  const onWarning = () => {};
  const shared = new Map(ir.families.map(({ id }) => [id, 'super::family']));
  for (const emit of [emitGpui, emitFlutter]) assert.ok(emit(ir, { onWarning, shared }));

  const told = { ...count.binding, id: 'told', name: 'told', type: 'number' };
  ir.signals = [...ir.signals, told];
  count.body = [
    { kind: 'emit', target: 'told', value: { kind: 'state', id: ir.fields.at(-1).binding.id } },
  ].map((stmt) => ({ ...stmt, source: count.binding.source }));
  for (const [name, emit] of [
    ['GPUI', emitGpui],
    ['Flutter', emitFlutter],
  ])
    assert.throws(() => emit(ir, { onWarning, shared }), {
      code: 'host-lowering',
      message: new RegExp(`${name} does not lower def\\.lifecycle\\.onBeforeDispose yet`),
      source: count.binding.source,
    });
});
