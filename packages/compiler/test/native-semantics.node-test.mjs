import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { walkStmts } from '../src/ir.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { capturedPair } from './fixtures/native-semantics.ts';

function localComponent() {
  const component = capturedPair();
  component.tasks = [];
  component.externs = [];
  component.behaviors = component.behaviors.filter(
    (fn) => fn.phase === 'pure' || fn.phase === 'init'
  );
  component.behaviors.push({
    binding: { id: 'noop', name: 'noop', type: 'unit', source: component.source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [{ kind: 'return', source: component.source }],
  });
  component.actions = [{ name: 'noop', fn: 'noop' }];
  return component;
}

function missingHost(error) {
  assert.equal(error.code, 'host-lowering');
  assert.equal(error.category, 'backend-missing');
  assert.equal(error.source.file, 'native-semantics.proto.ts');
  return true;
}

test('GPUI realizes view cleanup and committed observer publication', () => {
  const unmounted = localComponent();
  unmounted.unmounted = ['noop'];
  assert.match(emitGpui(unmounted), /view_epoch::view_epoch/);
  const observed = localComponent();
  observed.observers = [{ watched: ['readFirst'], fn: 'noop', source: observed.source }];
  assert.match(emitGpui(observed), /observer_value_0/);
});

test('GPUI refuses Unicode search folding instead of silently substituting lowercase', () => {
  for (const [input, expected] of [
    ['é', 'e'],
    ['İ', 'i'],
    ['ﬁ', 'fi'],
    ['Ａ', 'a'],
  ]) {
    assert.notEqual(
      input.toLowerCase(),
      expected,
      'the input must distinguish lowercase from folding'
    );
    const component = localComponent();
    const source = { file: 'unicode-search.proto.ts', start: 31, end: 48 };
    component.behaviors.find((fn) => fn.binding.id === 'readFirst').body = [
      {
        kind: 'return',
        value: {
          kind: 'capOp',
          cap: 'text',
          op: 'fold',
          args: [{ kind: 'lit', value: { kind: 'text', value: input } }],
          source,
        },
        source,
      },
    ];
    assert.throws(
      () => emitGpui(component),
      (error) => {
        assert.equal(error.code, 'host-lowering');
        assert.equal(error.category, 'backend-missing');
        assert.deepEqual(error.source, source);
        assert.match(error.message, /text\.fold.*NFKD.*Mark/);
        return true;
      }
    );
  }
});

test('GPUI keeps ordinary setup lowercase and substring operations distinct from search folding', () => {
  const fileName = fileURLToPath(new URL('./fixtures/native-lowercase.proto.ts', import.meta.url));
  const input = 'ÉİﬁＡ';
  const program = createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: {
      [fileName]: `
      import { definePrototype, text } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'case-label', setup(def) {
        const label: string = ${JSON.stringify(input)}.toLowerCase();
        const value = def.derive('value', (): string => label);
        const matches = def.derive('matches', (read): boolean => text.contains(read.get(value), 'é'));
        def.expose.state('value', value);
        def.expose.state('matches', matches);
        return view => view.el('span', {}, [view.get(value)]);
      } });
    `,
    },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'CaseLabel' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const source = emitGpui(result.component);
  assert.ok(source.includes(JSON.stringify(input.toLowerCase())));
  assert.match(source, /\.contains\(/);
});

test('GPUI rejects event realizations it does not implement', () => {
  for (const connection of [
    { event: 'press.start' },
    { event: 'press.end' },
    { event: 'press.commit', scope: 'global' },
    { event: 'press.cancel', scope: 'global' },
    { event: 'key.up', scope: 'global' },
    { event: 'pointer.leave', scope: 'global' },
    { event: 'pointer.cancel', scope: 'global' },
  ]) {
    const component = localComponent();
    component.connections = [{ ...connection, fn: 'noop', source: component.source }];
    assert.throws(() => emitGpui(component), missingHost, JSON.stringify(connection));
  }
  const supported = localComponent();
  supported.connections = [{ event: 'press.commit', fn: 'noop', source: supported.source }];
  assert.match(emitGpui(supported), /node = p::on_press\(/);
  for (const [event, listener] of [
    ['key.up', 'on_key_up'],
    ['pointer.down', 'on_any_mouse_down'],
    ['press.cancel', 'press_interruption'],
    ['pointer.cancel', 'Interruption::Dragged'],
  ]) {
    supported.connections = [{ event, fn: 'noop', source: supported.source }];
    assert.ok(emitGpui(supported).includes(listener));
  }
  for (const event of ['pointer.down', 'pointer.move', 'pointer.up']) {
    supported.connections = [{ event, scope: 'global', fn: 'noop', source: supported.source }];
    assert.match(emitGpui(supported), /global_pointer_input/);
  }
  supported.connections = [
    { event: 'key.down', scope: 'global', fn: 'noop', source: supported.source },
  ];
  assert.match(emitGpui(supported), /input_boundary::global_keys/);

  const boundary = localComponent();
  boundary.behaviors.push({
    binding: { id: 'allowEscape', name: 'allowEscape', type: 'bool', source: boundary.source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'return',
        value: { kind: 'lit', value: { kind: 'bool', value: true } },
        source: boundary.source,
      },
    ],
  });
  boundary.capabilities = [
    {
      kind: 'boundary',
      inputs: [{ name: 'closeOnEscape', fn: 'allowEscape', source: boundary.source }],
      callback: 'noop',
      source: boundary.source,
    },
  ];
  const boundaryOnly = emitGpui(boundary);
  assert.doesNotMatch(boundaryOnly, /__pui_close_escape/);

  boundary.connections = [{ event: 'key.down', fn: 'noop', source: boundary.source }];
  const checkEscapeOrdering = (rust) => {
    const keyDown = rust.indexOf('on_key_down');
    const snap = rust.indexOf('let __pui_close_escape =', keyDown);
    const dispatch = rust.indexOf('p::dispatch_action(', keyDown);
    const guard = rust.indexOf('ev.keystroke.key == "escape" && __pui_close_escape', keyDown);
    assert.ok(
      keyDown >= 0 && snap > keyDown && snap < dispatch && dispatch < guard,
      'closeOnEscape must be sampled before key.down actions run'
    );
  };
  const keyedBoundary = emitGpui(boundary);
  checkEscapeOrdering(keyedBoundary);

  // Negative control: reverting closeOnEscape to post-action evaluation must fail.
  const mutated = keyedBoundary.replace(/let __pui_close_escape = [^;]+;\s+/, '');
  assert.notEqual(mutated, keyedBoundary);
  assert.throws(
    () => checkEscapeOrdering(mutated),
    /closeOnEscape must be sampled before key\.down actions run/
  );
});

test('GPUI carry bindings do not shadow the continuation parameters they read', () => {
  const rust = emitGpui(capturedPair(), {
    bindings: { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } },
  });
  assert.match(rust, /cap_0: String,\s+cap_1: String/);
  assert.doesNotMatch(rust, /let cap_[01]:/);
  assert.match(rust, /let carry_\d+: String = cap_0;/);
  assert.match(rust, /let carry_\d+: String = cap_1;/);
  // The native captured_pair test executes both await resumptions and checks left/right.
});

test('Flutter probe declines capabilities without native lowering', () => {
  const component = localComponent();
  component.capabilities = [
    {
      kind: 'positioning',
      inputs: [],
      callback: 'noop',
      source: component.source,
    },
  ];
  assert.throws(() => emitFlutter(component), missingHost);
});

test('Flutter realizes effectful transactions through the shared commit boundary', () => {
  const component = localComponent();
  component.signals = [{ id: 'changed', name: 'changed', type: 'text', source: component.source }];
  component.behaviors.find((fn) => fn.binding.id === 'noop').body = [
    {
      kind: 'emit',
      target: 'changed',
      value: { kind: 'lit', value: { kind: 'text', value: 'event' } },
      source: component.source,
    },
    {
      kind: 'set',
      target: 'first',
      value: { kind: 'lit', value: { kind: 'text', value: 'next' } },
      source: component.source,
    },
  ];
  const dart = emitFlutter(component);
  assert.match(dart, /ProtoActionDispatch/);
  // The staged write becomes visible before the signal goes out.
  const write = dart.search(/_first = (pending_)?first;/);
  assert.ok(write >= 0 && write < dart.indexOf('widget.onChanged?.call'), dart);
});

// Execute the small realized-IR subset used here against independently stated outcomes.
// Generated host execution is exercised separately; this checks the shared transformation.
function runAction(unit, values) {
  const action = unit.ir.behaviors.find((fn) => fn.binding.id === 'noop');
  const locals = new Map(action.params.map((param, index) => [param.id, values[index]]));
  const state = { first: '', second: '' },
    working = { ...state };
  const value = (expr) => {
    if (expr.kind === 'ref') return locals.get(expr.id);
    if (expr.kind === 'state') return working[expr.id];
    if (expr.kind === 'lit') return expr.value.value;
    throw new Error(`Unexpected expression ${expr.kind}`);
  };
  const execute = (statements) => {
    for (const statement of statements) {
      if (statement.kind === 'let') locals.set(statement.binding.id, value(statement.value));
      else if (statement.kind === 'set') working[statement.target] = value(statement.value);
      else if (statement.kind === 'commit')
        for (const field of statement.fields) state[field] = working[field];
      else if (statement.kind === 'return') return 'committed';
      else if (statement.kind === 'exit') return { exit: statement.label };
      else if (statement.kind === 'scope') {
        const result = execute(statement.body);
        if (result && result.exit !== statement.label) return result;
      } else if (statement.kind === 'fail') return 'failed';
      else if (statement.kind === 'if') {
        const exit = execute(value(statement.test) ? statement.then : statement.else);
        if (exit) return exit;
      } else if (statement.kind === 'match') {
        const input = value(statement.value);
        const arm = statement.cases.find((item) => item.tag === input.kind);
        if (arm?.binding) locals.set(arm.binding.id, input.value);
        const exit = execute(arm?.body ?? []);
        if (exit) return exit;
      } else throw new Error(`Unexpected unresolved statement ${statement.kind}`);
    }
  };
  return { status: execute(action.body), ...state };
}

test('incomplete presence and tagged matches preserve their fallthrough continuation', () => {
  for (const mode of ['presence', 'tagged']) {
    const component = localComponent(),
      source = component.source;
    component.types =
      mode === 'presence'
        ? [{ kind: 'presence', value: 'text', source }]
        : [
            { kind: 'record', fields: [], source },
            {
              kind: 'tagged',
              discriminant: 'kind',
              cases: [
                { tag: 'first', payload: 'data:0', source },
                { tag: 'second', payload: 'data:0', source },
              ],
              source,
            },
          ];
    const action = component.behaviors.find((fn) => fn.binding.id === 'noop');
    action.params = [
      { id: 'input', name: 'input', type: mode === 'presence' ? 'data:0' : 'data:1', source },
    ];
    action.body = [
      {
        kind: 'match',
        mode,
        value: { kind: 'ref', id: 'input' },
        cases: [{ tag: mode === 'presence' ? 'present' : 'first', body: [] }],
        source,
      },
      {
        kind: 'set',
        target: 'first',
        value: { kind: 'lit', value: { kind: 'text', value: 'after' } },
        source,
      },
    ];
    const unit = analyzeComponent(component, 'gpui');
    for (const kind of mode === 'presence' ? ['present', 'omitted'] : ['first', 'second']) {
      assert.deepEqual(runAction(unit, [{ kind, value: 'input' }]), {
        status: 'committed',
        first: 'after',
        second: '',
      });
    }
  }
});

test('large helpers and early returns retain caller continuation and transaction failure', () => {
  for (const padding of [0, 9]) {
    for (const fail of [false, true]) {
      const component = localComponent(),
        source = component.source;
      const binding = (id, type) => ({ id, name: id, type, source });
      const text = (text) => ({ kind: 'lit', value: { kind: 'text', value: text } });
      const helper = {
        binding: binding('helper', 'unit'),
        phase: 'action',
        dependencies: [],
        params: [binding('payload', 'text'), binding('stop', 'bool')],
        body: [
          ...Array.from({ length: padding }, (_, index) => ({
            kind: 'let',
            binding: binding(`unused${index}`, 'text'),
            value: text('padding'),
            source,
          })),
          {
            kind: 'if',
            test: { kind: 'ref', id: 'stop' },
            then: [{ kind: 'return', source }],
            else: [],
            source,
          },
          { kind: 'set', target: 'first', value: { kind: 'ref', id: 'payload' }, source },
          ...(fail ? [{ kind: 'fail', reason: 'no', source }] : []),
        ],
      };
      component.behaviors.push(helper);
      const action = component.behaviors.find((fn) => fn.binding.id === 'noop');
      action.params = [binding('value', 'text'), binding('early', 'bool')];
      action.body = [
        {
          kind: 'call',
          fn: 'helper',
          args: [
            { kind: 'ref', id: 'value' },
            { kind: 'ref', id: 'early' },
          ],
          source,
        },
        { kind: 'set', target: 'second', value: text('after'), source },
      ];
      const unit = analyzeComponent(component, 'gpui');
      assert.deepEqual(runAction(unit, ['given', true]), {
        status: 'committed',
        first: '',
        second: 'after',
      });
      assert.deepEqual(
        runAction(unit, ['given', false]),
        fail
          ? { status: 'failed', first: '', second: '' }
          : { status: 'committed', first: 'given', second: 'after' }
      );
    }
  }
});

function aliasedReferences() {
  const component = localComponent(),
    source = component.source;
  const shared = { kind: 'ref', id: 'owned' };
  component.behaviors.push({
    binding: { id: 'doubleText', name: 'doubleText', type: 'text', source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'let',
        binding: { id: 'owned', name: 'owned', type: 'text', source },
        value: { kind: 'lit', value: { kind: 'text', value: 'copy' } },
        source,
      },
      { kind: 'return', value: { kind: 'bin', op: 'concat', left: shared, right: shared }, source },
    ],
  });
  component.view.children = [{ kind: 'text', value: 'doubleText', source }];
  const action = component.behaviors.find((fn) => fn.binding.id === 'noop');
  action.params = [{ id: 'input', name: 'input', type: 'text', source }];
  const sharedAction = { kind: 'ref', id: 'input' };
  action.body = ['first', 'second'].map((target) => ({
    kind: 'set',
    target,
    value: sharedAction,
    source,
  }));
  return component;
}

test('shared expression objects become distinct occurrences before native last-use analysis', () => {
  const unit = analyzeComponent(aliasedReferences(), 'gpui');
  const pure = unit.ir.behaviors.find((fn) => fn.binding.id === 'doubleText');
  const returned = pure.body.at(-1).value;
  const pureFacts = unit.bodies.get(unit.ir.id).behaviors.get('doubleText');
  assert.notEqual(returned.left, returned.right);
  assert.equal(pureFacts.lastUse.has(returned.left), false);
  assert.equal(pureFacts.lastUse.has(returned.right), true);
  const writes = [];
  const action = unit.ir.behaviors.find((fn) => fn.binding.id === 'noop');
  walkStmts(action.body, (statement) => {
    if (statement.kind === 'set') writes.push(statement.value);
  });
  assert.notEqual(writes[0], writes[1]);
  const actionFacts = unit.bodies.get(unit.ir.id).behaviors.get('noop');
  assert.equal(actionFacts.lastUse.has(writes[0]), false);
  assert.equal(actionFacts.lastUse.has(writes[1]), true);
});

function rustFunction(source, name) {
  const start = source.indexOf(`fn ${name}(`);
  assert.notEqual(start, -1, name);
  let cursor = source.indexOf('{', start),
    depth = 1;
  for (cursor++; depth && cursor < source.length; cursor++) {
    if (source[cursor] === '{') depth++;
    else if (source[cursor] === '}') depth--;
  }
  return source.slice(start, cursor);
}

test('emitted Rust ownership and continuation carry fragments compile and preserve distinct values', (t) => {
  const rustc = process.env.PUI_RUSTC ?? 'rustc';
  const available = spawnSync(rustc, ['--version'], { encoding: 'utf8' });
  if (available.error?.code === 'ENOENT') {
    t.skip('Rust compiler unavailable; full GPUI consumer covers the same values in native CI.');
    return;
  }
  assert.equal(available.status, 0, available.stderr);
  const root = mkdtempSync(path.join(tmpdir(), 'proto-native-fragment-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const component = aliasedReferences(),
    span = component.source;
  component.behaviors.push({
    binding: { id: 'stagedRead', name: 'stagedRead', type: 'unit', source: span },
    phase: 'action',
    dependencies: [],
    params: [
      { id: 'value', name: 'value', type: 'text', source: span },
      { id: 'shouldFail', name: 'shouldFail', type: 'bool', source: span },
    ],
    body: [
      { kind: 'set', target: 'first', value: { kind: 'ref', id: 'value' }, source: span },
      {
        kind: 'set',
        target: 'second',
        value: { kind: 'call', fn: 'readFirst', args: [] },
        source: span,
      },
      {
        kind: 'if',
        test: { kind: 'ref', id: 'shouldFail' },
        then: [{ kind: 'fail', reason: 'rollback', source: span }],
        else: [],
        source: span,
      },
    ],
  });
  component.actions.push({ name: 'stagedRead', fn: 'stagedRead' });
  const rust = emitGpui(component);
  const functionIndex = component.behaviors.findIndex((fn) => fn.binding.id === 'doubleText');
  const pure = rustFunction(rust, `__pui_fn_${functionIndex}`);
  const actionIndex = component.behaviors.findIndex((fn) => fn.binding.id === 'noop');
  const action = rustFunction(rust, `__pui_action_${actionIndex}`);
  // Native lowering inlines the field-reading pure helper as a staged read.
  assert.match(rust, /pending_1\.write\(String::from\(pending_0\.read\(\)\.as_str\(\)\)\)/);
  const stagedIndex = component.behaviors.findIndex((fn) => fn.binding.id === 'stagedRead');
  const staged = rustFunction(rust, `__pui_action_${stagedIndex}`);
  const support = readFileSync(new URL('../support/gpui/src/lib.rs', import.meta.url), 'utf8');
  const pendingWrite = support.match(/pub struct PendingWrite[\s\S]*?\n\}/)?.[0];
  assert.ok(pendingWrite);
  const outcomes = support.slice(
    support.indexOf('#[derive(Clone, Copy, Debug, PartialEq, Eq)]'),
    support.indexOf('use ActionOutcome::*;')
  );
  assert.match(outcomes, /pub struct SegmentFailure/);
  assert.match(outcomes, /pub enum ActionOutcome/);
  const task = emitGpui(capturedPair(), {
    bindings: { 'fixture.capture-step': { path: 'crate::load' } },
  });
  const resumed = [...task.matchAll(/fn (__pui_task_\d+_seg_\d+)\(/g)]
    .map((match) => rustFunction(task, match[1]))
    .find((body) => /let carry_\d+: String = cap_0;/.test(body));
  assert.ok(resumed, 'the second await retains both incoming parameters');
  const captures = [...resumed.matchAll(/let (carry_\d+): String = (cap_[01]);/g)];
  assert.equal(captures.length, 2);
  const source = `mod p { ${pendingWrite} ${outcomes} }
use p::{ActionOutcome, ActionOutcome::*};
struct Cx<T> { notifications: usize, owner: std::marker::PhantomData<T> }
impl<T> Cx<T> { fn notify(&mut self) { self.notifications += 1; } }
struct Probe { field_0: String, field_1: String }
impl Probe { ${pure} ${action} ${staged} }
fn carry(cap_0: String, cap_1: String) -> (String, String) {
  ${captures.map((match) => match[0]).join('\n')}
  (${captures[0][1]}, ${captures[1][1]})
}
fn main() {
  assert_eq!(Probe::__pui_fn_${functionIndex}(), "copycopy");
  let mut owner = Probe { field_0: String::new(), field_1: String::new() };
  let mut cx = Cx { notifications: 0, owner: std::marker::PhantomData };
  assert_eq!(owner.__pui_action_${actionIndex}(&mut cx, "given".into()), Committed);
  assert_eq!((&*owner.field_0, &*owner.field_1), ("given", "given"));
  assert_eq!(cx.notifications, 1);
  assert!(matches!(owner.__pui_action_${stagedIndex}(&mut cx, "rollback".into(), true), Failed(_)));
  assert_eq!((&*owner.field_0, &*owner.field_1), ("given", "given"));
  assert_eq!(cx.notifications, 1);
  assert_eq!(owner.__pui_action_${stagedIndex}(&mut cx, "next".into(), false), Committed);
  assert_eq!((&*owner.field_0, &*owner.field_1), ("next", "next"));
  assert_eq!(cx.notifications, 2);
  assert_eq!(carry("left".into(), "right".into()), ("left".to_owned(), "right".to_owned()));
}`;
  const file = path.join(root, 'probe.rs'),
    binary = path.join(root, 'probe');
  writeFileSync(file, source);
  const compiled = spawnSync(rustc, ['--edition=2021', file, '-o', binary], { encoding: 'utf8' });
  assert.equal(compiled.status, 0, compiled.stderr);
  const executed = spawnSync(binary, [], { encoding: 'utf8' });
  assert.equal(executed.status, 0, executed.stderr);
});

test('GPUI prints the view of a component once, whether it stays or leaves', () => {
  const fileName = fileURLToPath(new URL('./fixtures/native-press.proto.ts', import.meta.url));
  const program = createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: {
      [fileName]: `
      import { definePrototype, tw } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'press-area', setup(def) {
        const hovered = def.state.define('hovered', { initialize: () => false });
        const enter = def.action('enter', (run) => { run.set(hovered, true); });
        const leave = def.action('leave', (run) => { run.set(hovered, false); });
        def.event.on('pointer.enter', enter);
        def.event.on('pointer.leave', leave);
        def.lifecycle.onUnmounted(leave);
        def.rule({ when: (read) => read.get(hovered), style: tw('opacity-50') });
        return (renderer) => renderer.el('div', {}, [renderer.slot()]);
      } });
    `,
    },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'PressArea' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const rust = emitGpui(result.component);
  assert.match(rust, /if self\.retired \|\| self\.ending \{\s*view\.into_any_element\(\)/);
  assert.equal(rust.match(/input_boundary::pointer_boundary\(/g).length, 1);
});

test('GPUI keeps a control out of the tab order without taking its focus away', () => {
  const fileName = fileURLToPath(new URL('./fixtures/native-tab-order.proto.ts', import.meta.url));
  const source = (roving) => `
    import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'tab-order', setup(def) {
      const props = def.props.define({
        tabStop: { type: 'boolean', default: true },
        disabled: { type: 'boolean', default: false },
      });
      const focus = asFocusable();
      focus.configure({ disabled: props.disabled, participates: props.tabStop });
      ${roving ? 'focus.roving({ active: true });' : ''}
      return (renderer) => renderer.el('div', {}, [renderer.slot()]);
    } });
  `;
  const produce = (roving) => {
    const program = createProtoProgram({
      rootNames: [fileName],
      sourceOverrides: { [fileName]: source(roving) },
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    });
    const result = produceComponentIR(program, { fileName, publicName: 'TabOrder' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  };
  assert.match(
    emitGpui(produce(false)),
    /track_focus\(\s*&self\.focus_handle\.clone\(\)\.tab_stop\(self\.props\.tabStop\)/
  );
  assert.throws(() => emitGpui(produce(true)), /roving group alone decides/);
});
