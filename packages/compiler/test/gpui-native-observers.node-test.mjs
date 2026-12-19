// Focused tests for native GPUI Rust lowering of change observers (rust-local.ts + hosts/gpui.ts).
// Traps emit/gpui.ts and CodeWriter to ensure admitted observer components print from the Rust AST
// alone, preserve observer ordering/baseline semantics, stay rustfmt-clean, and keep out-of-cohort
// observer shapes on the legacy fallback.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readBaseline } from './golden/archive.mjs';

const legacy = new URL('../src/emit/gpui.ts', import.meta.url).href;
const writer = new URL('../src/emit/code-writer.ts', import.meta.url).href;
const target = new URL('../src/targets/gpui.ts', import.meta.url).href;
let targetWired = false;
const trap = (name, body) =>
  'data:text/javascript,' +
  encodeURIComponent(
    `export let calls = 0;\n${body.replace('TRAP', `calls++; throw new Error('unexpected ${name}');`)}`
  );
const shims = new Map([
  [legacy, trap('legacy GPUI emission', 'export function emitGpuiModule() { TRAP }')],
  [
    writer,
    trap(
      'CodeWriter',
      `export * from ${JSON.stringify(`${writer}?real`)};\nexport class CodeWriter { constructor() { TRAP } }`
    ),
  ],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    const shim = shims.get(result.url);
    if (shim && ![...shims.values()].includes(context.parentURL)) {
      if (context.parentURL === target) targetWired = true;
      return { url: shim, shortCircuit: true };
    }
    if (result.url === `${writer}?real`) return { ...result, url: writer, shortCircuit: true };
    return result;
  },
});

const old = await import(legacy);
const { emitGpui } = await import('@proto.ui/compiler/targets/gpui');
const { loadProgram } = await import('./golden/harness.mjs');
const { MANIFEST } = await import('./golden/manifest.mjs');
const { observerProbe, observedTask } = await import('./fixtures/native-observers.mjs');
const { nativeTaskCounter } = await import('./fixtures/backend-programs.ts');

const source = {
  file: 'packages/compiler/test/gpui-native-observers.node-test.mjs',
  start: 0,
  end: 0,
};
const bind = (id, type, name = id) => ({ id, name, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const num = (bits) => ({ kind: 'lit', value: { kind: 'number', bits } });
const ref = (kind, id) => ({ kind, id });
const bin = (op, left, right) => ({ kind: 'bin', op, left, right });
const ret = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const set = (targetId, value) => ({ kind: 'set', target: targetId, value, source });
const emit = (targetId, value) => ({ kind: 'emit', target: targetId, value, source });
const fail = (reason) => ({ kind: 'fail', reason, source });
const beh = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  dependencies,
  body,
  params,
});

function base(id, name) {
  return {
    version: 6,
    id,
    name,
    source,
    consumes: [],
    provides: [],
    keys: [],
    externs: [],
    tasks: [],
    created: [],
    components: [],
    capabilities: [],
    types: [],
  };
}

function multiObserverProbe() {
  return {
    ...base('multi-observer-probe', 'MultiObserverProbe'),
    types: [
      {
        kind: 'record',
        fields: [
          { name: 'sum', type: 'number', source },
          { name: 'label', type: 'text', source },
        ],
        source,
      },
    ],
    props: [
      {
        id: 'prop:threshold',
        name: 'threshold',
        type: 'number',
        default: { kind: 'number', bits: '0000000000000000' },
        source,
      },
      {
        id: 'prop:tag',
        name: 'tag',
        type: 'text',
        default: { kind: 'text', value: 'init' },
        source,
      },
    ],
    fields: [
      { kind: 'state', binding: bind('st:left', 'number', 'left'), init: 'init:left' },
      { kind: 'state', binding: bind('st:right', 'number', 'right'), init: 'init:right' },
      { kind: 'state', binding: bind('st:status', 'text', 'status'), init: 'init:status' },
    ],
    signals: [bind('sig:log', 'text', 'log')],
    behaviors: [
      beh('init:left', 'number', 'init', [], [ret(num('0000000000000000'))]),
      beh('init:right', 'number', 'init', [], [ret(num('0000000000000000'))]),
      beh('init:status', 'text', 'init', [], [ret(text(''))]),
      beh('watch:left', 'number', 'pure', ['st:left'], [ret(ref('state', 'st:left'))]),
      beh(
        'watch:pair',
        'data:0',
        'pure',
        ['st:left', 'st:right', 'prop:tag'],
        [
          ret({
            kind: 'record',
            type: 'data:0',
            fields: [
              { name: 'sum', value: bin('add', ref('state', 'st:left'), ref('state', 'st:right')) },
              { name: 'label', value: ref('prop', 'prop:tag') },
            ],
          }),
        ]
      ),
      beh(
        'watch:flag',
        'bool',
        'pure',
        ['st:left', 'prop:threshold'],
        [ret(bin('gt', ref('state', 'st:left'), ref('prop', 'prop:threshold')))]
      ),
      beh('proj:status', 'text', 'pure', ['st:status'], [ret(ref('state', 'st:status'))]),
      beh('obs:first', 'unit', 'action', [], [emit('sig:log', text('first'))]),
      beh('obs:second', 'unit', 'action', [], [emit('sig:log', text('second'))]),
      beh(
        'obs:chain',
        'unit',
        'action',
        ['st:left'],
        [
          {
            kind: 'if',
            test: bin('lt', ref('state', 'st:left'), num('0000000000000000')),
            then: [fail('negative-left')],
            else: [],
            source,
          },
          set('st:status', text('crossed')),
        ]
      ),
      beh(
        'act:bump',
        'unit',
        'action',
        ['st:left'],
        [set('st:left', bin('add', ref('state', 'st:left'), ref('ref', 'p:delta')))],
        [bind('p:delta', 'number', 'delta')]
      ),
      beh(
        'act:bumpWithSignal',
        'unit',
        'action',
        ['st:left'],
        [
          set('st:left', bin('add', ref('state', 'st:left'), ref('ref', 'p:delta2'))),
          emit('sig:log', text('action')),
        ],
        [bind('p:delta2', 'number', 'delta')]
      ),
      beh(
        'act:touchRight',
        'unit',
        'action',
        [],
        [set('st:right', ref('ref', 'p:next'))],
        [bind('p:next', 'number', 'next')]
      ),
      beh('view:text', 'text', 'pure', ['st:status'], [ret(ref('state', 'st:status'))]),
    ],
    observers: [
      { watched: ['watch:left', 'watch:pair'], fn: 'obs:first', source },
      { watched: ['watch:left'], fn: 'obs:second', source },
      { watched: ['watch:flag'], fn: 'obs:chain', source },
    ],
    projections: [{ name: 'status', fn: 'proj:status' }],
    actions: [
      { name: 'bump', fn: 'act:bump' },
      { name: 'bumpWithSignal', fn: 'act:bumpWithSignal' },
      { name: 'touchRight', fn: 'act:touchRight' },
    ],
    view: {
      kind: 'element',
      tag: 'span',
      source,
      children: [{ kind: 'text', value: 'view:text', source }],
    },
  };
}

function propOnlyObserver() {
  return {
    ...base('prop-only-observer', 'PropOnlyObserver'),
    props: [
      {
        id: 'prop:count',
        name: 'count',
        type: 'number',
        default: { kind: 'number', bits: '0000000000000000' },
        source,
      },
    ],
    fields: [],
    signals: [bind('sig:seen', 'number', 'seen')],
    behaviors: [
      beh('watch:count', 'number', 'pure', ['prop:count'], [ret(ref('prop', 'prop:count'))]),
      beh(
        'obs:seen',
        'unit',
        'action',
        ['prop:count'],
        [emit('sig:seen', ref('prop', 'prop:count'))]
      ),
      beh('view:label', 'text', 'pure', [], [ret(text('prop-only'))]),
    ],
    observers: [{ watched: ['watch:count'], fn: 'obs:seen', source }],
    projections: [],
    actions: [],
    view: {
      kind: 'element',
      tag: 'span',
      source,
      children: [{ kind: 'text', value: 'view:label', source }],
    },
  };
}

function sliceBetween(textSource, startToken, endToken) {
  const from = textSource.indexOf(startToken);
  assert.notEqual(from, -1, `missing ${startToken}`);
  const to = endToken ? textSource.indexOf(endToken, from + startToken.length) : textSource.length;
  assert.notEqual(to, -1, `missing ${endToken}`);
  return textSource.slice(from, to);
}

test('corpus observer programs print natively without legacy emitter and match goldens', async () => {
  assert.ok(targetWired, 'the guard intercepts the GPUI target import');
  const baseline = readBaseline();
  for (const id of [
    'source/authoring-flutter-boundaries/boundaries.ControlledNumber',
    'source/authoring-flutter-boundaries/boundaries.ScopedEffects',
  ]) {
    const entry = MANIFEST.find((item) => item.id === id);
    const produced = await loadProgram(entry);
    assert.equal(produced.status, 'produced', id);
    const before = old.calls;
    const rust = emitGpui(produced.component);
    assert.equal(old.calls, before, `${id} reached legacy emitter`);
    assert.ok(rust.startsWith('#[allow(\n'), `${id} did not use native Rust AST printer`);
    assert.equal(rust, baseline.get(`${id}/gpui.rs.golden`), `${id} golden mismatch`);
  }
});

test('ControlledNumber and ScopedEffects reserve observers before repaint and signal effects', async () => {
  const controlledEntry = MANIFEST.find(
    (item) => item.id === 'source/authoring-flutter-boundaries/boundaries.ControlledNumber'
  );
  const controlled = emitGpui((await loadProgram(controlledEntry)).component);
  const propsArm = sliceBetween(
    controlled,
    'ControlledNumberCommand::Props(props) => {',
    'ControlledNumberCommand::Action4(arg_0)'
  );
  assert.ok(
    propsArm.indexOf('self.field_0 = *value;') < propsArm.indexOf('let observer_changed_0 = {'),
    'accepted controlled inputs update local storage before comparing observer baselines'
  );
  assert.ok(
    propsArm.indexOf('ControlledNumberCommand::Action1') < propsArm.indexOf('cx.notify();'),
    'input observers reserve before repaint notification'
  );
  const action4 = sliceBetween(controlled, 'fn __pui_action_4(', 'fn __pui_action_1(');
  assert.ok(
    action4.indexOf('pending_0.finish()') < action4.indexOf('let observer_changed_0 = {'),
    'staged writes commit before comparing observer baselines'
  );
  assert.ok(
    action4.indexOf('ControlledNumberCommand::Action1') < action4.indexOf('cx.notify();'),
    'state observers reserve before repaint notification'
  );
  assert.ok(
    action4.indexOf('ControlledNumberCommand::Action1') <
      action4.indexOf('ControlledNumberSignal::request('),
    'state observers reserve before committed signal effects deliver'
  );

  const scopedEntry = MANIFEST.find(
    (item) => item.id === 'source/authoring-flutter-boundaries/boundaries.ScopedEffects'
  );
  const scoped = emitGpui((await loadProgram(scopedEntry)).component);
  const value5 = sliceBetween(scoped, 'fn __pui_value_5(', 'fn __pui_submit_value_5(');
  assert.ok(
    value5.indexOf('ScopedEffectsCommand::Action1') < value5.indexOf('cx.notify();'),
    'ScopedEffects reserves its observer before repaint'
  );
  assert.ok(
    value5.indexOf('ScopedEffectsCommand::Action1') <
      value5.indexOf('ScopedEffectsSignal::notice('),
    'ScopedEffects reserves its observer before delivering notice effects'
  );
});

test('multi-observer baselines, selective commits, failing observers and prop-only owners lower natively', () => {
  const before = old.calls;
  const multi = emitGpui(multiObserverProbe());
  const propOnly = emitGpui(propOnlyObserver());
  assert.equal(old.calls, before, 'synthetic observer probes reached legacy emitter');

  // Deduplicated watched baselines: watch:left is shared by obs:first and obs:second.
  assert.match(multi, /observer_value_0: f64,/);
  assert.match(multi, /observer_value_1: MultiObserverProbeData0,/);
  assert.match(multi, /observer_value_2: bool,/);
  assert.doesNotMatch(multi, /observer_value_3/);
  // Failing observer callback enables SegmentFailure emission and resume handling.
  assert.match(multi, /impl g::EventEmitter<p::SegmentFailure> for MultiObserverProbe \{\}/);
  const resume = sliceBetween(multi, 'fn __pui_resume(', 'fn __pui_run(');
  assert.match(resume, /if let ActionOutcome::Failed\(f\) = self\.__pui_run\(cmd, cx\)/);

  // No-effect commit (act:bump) guards delivery on changed || observer flags in registration order.
  const bump = sliceBetween(multi, 'fn __pui_action_10(', 'fn __pui_action_11(');
  assert.match(
    bump,
    /if changed \|\| observer_changed_0 \|\| observer_changed_1 \|\| observer_changed_2 \{/
  );
  assert.match(bump, /if observer_changed_0 \|\| observer_changed_1 \{/);
  assert.ok(
    bump.indexOf('MultiObserverProbeCommand::Action7') <
      bump.indexOf('MultiObserverProbeCommand::Action8') &&
      bump.indexOf('MultiObserverProbeCommand::Action8') <
        bump.indexOf('MultiObserverProbeCommand::Action9'),
    'observer callbacks reserve in registration order'
  );
  assert.ok(
    bump.indexOf('MultiObserverProbeCommand::Action9') < bump.indexOf('cx.notify();'),
    'no-effect commit reserves observers before repaint'
  );

  // Effect commit (act:bumpWithSignal) reserves observers before repaint and signal delivery.
  const bumpSig = sliceBetween(multi, 'fn __pui_action_11(', 'fn __pui_action_12(');
  assert.ok(
    bumpSig.indexOf('MultiObserverProbeCommand::Action9') < bumpSig.indexOf('cx.notify();') &&
      bumpSig.indexOf('cx.notify();') < bumpSig.indexOf('MultiObserverProbeSignal::log('),
    'effect commit orders observer reservation, repaint, then signal emission'
  );

  // Selective commit (act:touchRight) evaluates only watch:pair (observer_changed_1) -> Action7.
  const touchRight = sliceBetween(multi, 'fn __pui_action_12(', 'fn __pui_action_7(');
  assert.match(touchRight, /let observer_changed_1 = \{/);
  assert.doesNotMatch(touchRight, /observer_changed_0|observer_changed_2/);
  assert.match(touchRight, /MultiObserverProbeCommand::Action7/);
  assert.doesNotMatch(touchRight, /Action8|Action9/);

  // Input publication (Props arm) evaluates only prop-dependent watchers (observer_changed_1 and 2).
  const multiProps = sliceBetween(
    multi,
    'MultiObserverProbeCommand::Props(props) => {',
    'MultiObserverProbeCommand::Action10('
  );
  assert.doesNotMatch(multiProps, /observer_changed_0/);
  assert.match(multiProps, /let observer_changed_1 = \{/);
  assert.match(multiProps, /let observer_changed_2 = \{/);
  assert.ok(
    multiProps.indexOf('MultiObserverProbeCommand::Action7') <
      multiProps.indexOf('MultiObserverProbeCommand::Action9') &&
      multiProps.indexOf('MultiObserverProbeCommand::Action9') < multiProps.indexOf('cx.notify();')
  );

  // Prop-only observer owner needs no Actions facade yet serializes set_props via PublicationQueue.
  assert.doesNotMatch(propOnly, /PropOnlyObserverActions/);
  assert.match(propOnly, /pub fn set_props\([\s\S]*?\) -> ActionOutcome/);
  assert.match(propOnly, /let observer_value_0 = props\.count;/);
  const propsStart = propOnly.indexOf('PropOnlyObserverCommand::Props(props) => {');
  const action = propOnly.indexOf('PropOnlyObserverCommand::Action1', propsStart);
  const notify = propOnly.indexOf('cx.notify();', propsStart);
  assert.ok(
    propsStart >= 0 && action >= 0 && notify >= 0 && action < notify,
    'prop-only observers reserve before repaint'
  );
});

test('generated native observer modules pass rustfmt --edition 2021 --check', (t) => {
  const rustfmt = spawnSync('rustfmt', ['--version']).status === 0 ? 'rustfmt' : undefined;
  if (!rustfmt) return t.skip('rustfmt not found');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gpui-native-observers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const samples = [
    ['multi_observer_probe.rs', emitGpui(multiObserverProbe())],
    ['prop_only_observer.rs', emitGpui(propOnlyObserver())],
  ];
  for (const [name, code] of samples) {
    const file = path.join(dir, name);
    writeFileSync(file, code);
    const res = spawnSync(rustfmt, ['--edition', '2021', '--check', file], { encoding: 'utf8' });
    assert.equal(res.status, 0, `${name}\n${res.stdout}${res.stderr}`);
  }
});

test('Context-keyed observerProbe and task observers lower natively while value-returning observers stay legacy', () => {
  for (const [label, ir, options, pattern] of [
    ['Context-keyed observerProbe', observerProbe(), undefined, /observer_value_0/],
    [
      'task + observer observedTask',
      observedTask(),
      { bindings: { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } } },
      /owned_task_0/,
    ],
    ['task control', nativeTaskCounter(), undefined, /owned_task_0/],
  ]) {
    const before = old.calls;
    assert.match(emitGpui(ir, options), pattern, label);
    assert.equal(old.calls, before, `${label} must lower natively`);
  }

  const valueReturning = propOnlyObserver();
  const callback = valueReturning.behaviors.find((fn) => fn.binding.id === 'obs:seen');
  callback.binding.type = 'number';
  callback.body.push(ret(num('3ff0000000000000')));
  const before = old.calls;
  assert.throws(
    () => emitGpui(valueReturning),
    /unexpected legacy GPUI emission/,
    'value-returning observer callback must stay on legacy fallback'
  );
  assert.equal(old.calls, before + 1);
});
