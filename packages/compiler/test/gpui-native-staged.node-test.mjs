// Native GPUI Rust lowering of staged-write transactional actions via PendingWrite.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const legacy = new URL('../src/emit/gpui.ts', import.meta.url).href;
const writer = new URL('../src/emit/code-writer.ts', import.meta.url).href;
const target = new URL('../src/targets/gpui.ts', import.meta.url).href;
let targetWired = false;
const trap = (name, body) => {
  const fail = `calls++; throw new Error('unexpected ${name}');`;
  const source = `export let calls = 0;\n${body.replace('TRAP', fail)}`;
  return `data:text/javascript,${encodeURIComponent(source)}`;
};
const shims = new Map([
  [legacy, trap('legacy GPUI emission', 'export function emitGpuiModule() { TRAP }')],
  [
    writer,
    trap(
      'CodeWriter',
      [
        `export * from ${JSON.stringify(`${writer}?real`)};`,
        'export class CodeWriter { constructor() { TRAP } }',
      ].join('\n')
    ),
  ],
]);
const hooks = registerHooks({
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
after(() => hooks.deregister());

const old = await import(legacy);
const { emitGpui } = await import('@proto.ui/compiler/targets/gpui');
const { analyzeComponent } = await import('../src/middle.ts');
const { supportsRustModule } = await import('../src/emit/rust-local.ts');
const { mixedLedger, settledLedger } = await import('./fixtures/gpui-v6-programs.ts');

const source = { file: 'staged-native.proto.ts', start: 0, end: 1 };
const binding = (id, type) => ({ id, name: id, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const num = (bits) => ({ kind: 'lit', value: { kind: 'number', bits } });
const ref = (id) => ({ kind: 'ref', id });
const state = (id) => ({ kind: 'state', id });
const ret = (value) => ({ kind: 'return', ...(value ? { value } : {}), source });
const concat = (left, right) => ({ kind: 'bin', op: 'concat', left, right });

function stagedTransactions() {
  const zero = '0000000000000000';
  const one = '3ff0000000000000';
  return {
    version: 6,
    id: 'staged-probe',
    name: 'StagedProbe',
    source,
    types: [
      {
        kind: 'record',
        fields: [
          { name: 'tag', type: 'text', source },
          { name: 'score', type: 'number', source },
        ],
        source,
      },
    ],
    keys: [],
    externs: [],
    components: [],
    consumes: [],
    provides: [],
    props: [],
    capabilities: [],
    signals: [],
    created: [],
    fields: [
      { kind: 'state', binding: binding('label', 'text'), init: 'initLabel' },
      { kind: 'state', binding: binding('count', 'number'), init: 'initCount' },
      { kind: 'state', binding: binding('entry', 'data:0'), init: 'initEntry' },
      { kind: 'state', binding: binding('hidden', 'text'), init: 'initHidden' },
    ],
    projections: [
      { name: 'label', fn: 'readLabel' },
      { name: 'count', fn: 'readCount' },
      { name: 'entry', fn: 'readEntry' },
    ],
    actions: [
      { name: 'commitOrRollback', fn: 'commitOrRollback' },
      { name: 'branchAndReturn', fn: 'branchAndReturn' },
      { name: 'hiddenOnly', fn: 'hiddenOnly' },
      { name: 'directBump', fn: 'directBump' },
    ],
    connections: [{ event: 'press.commit', fn: 'pressRollback', source }],
    tasks: [],
    behaviors: [
      {
        binding: binding('initLabel', 'text'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret(text('init'))],
      },
      {
        binding: binding('initCount', 'number'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret(num(zero))],
      },
      {
        binding: binding('initEntry', 'data:0'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [
          ret({
            kind: 'record',
            type: 'data:0',
            fields: [
              { name: 'tag', value: text('seed') },
              { name: 'score', value: num(zero) },
            ],
          }),
        ],
      },
      {
        binding: binding('initHidden', 'text'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret(text('secret'))],
      },
      {
        binding: binding('readLabel', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['label'],
        body: [ret(state('label'))],
      },
      {
        binding: binding('readCount', 'number'),
        phase: 'pure',
        params: [],
        dependencies: ['count'],
        body: [ret(state('count'))],
      },
      {
        binding: binding('readEntry', 'data:0'),
        phase: 'pure',
        params: [],
        dependencies: ['entry'],
        body: [ret(state('entry'))],
      },
      {
        binding: binding('formatBanner', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['label', 'entry'],
        body: [
          ret(
            concat(
              state('label'),
              concat(text(':'), { kind: 'field', value: state('entry'), field: 'tag' })
            )
          ),
        ],
      },
      {
        binding: binding('commitOrRollback', 'unit'),
        phase: 'action',
        params: [
          binding('nextLabel', 'text'),
          binding('nextCount', 'number'),
          binding('nextTag', 'text'),
          binding('failAfter', 'bool'),
        ],
        dependencies: [],
        body: [
          { kind: 'set', target: 'label', value: ref('nextLabel'), source },
          { kind: 'set', target: 'count', value: ref('nextCount'), source },
          {
            kind: 'set',
            target: 'entry',
            value: {
              kind: 'record',
              type: 'data:0',
              fields: [
                { name: 'tag', value: ref('nextTag') },
                { name: 'score', value: state('count') },
              ],
            },
            source,
          },
          {
            kind: 'set',
            target: 'hidden',
            value: { kind: 'call', fn: 'formatBanner', args: [] },
            source,
          },
          {
            kind: 'if',
            test: ref('failAfter'),
            then: [{ kind: 'fail', reason: 'aborted', source }],
            else: [],
            source,
          },
          ret(),
        ],
      },
      {
        binding: binding('branchAndReturn', 'text'),
        phase: 'action',
        params: [binding('early', 'bool'), binding('failLate', 'bool')],
        dependencies: [],
        body: [
          { kind: 'set', target: 'label', value: text('branch'), source },
          {
            kind: 'if',
            test: ref('early'),
            then: [ret({ kind: 'call', fn: 'formatBanner', args: [] })],
            else: [],
            source,
          },
          { kind: 'set', target: 'hidden', value: text('updated-hidden'), source },
          {
            kind: 'if',
            test: ref('failLate'),
            then: [{ kind: 'fail', reason: 'late-fail', source }],
            else: [],
            source,
          },
          {
            kind: 'let',
            binding: binding('banner', 'text'),
            value: { kind: 'call', fn: 'formatBanner', args: [] },
            source,
          },
          ret(concat(ref('banner'), concat(text('/'), state('hidden')))),
        ],
      },
      {
        binding: binding('hiddenOnly', 'unit'),
        phase: 'action',
        params: [binding('nextHidden', 'text'), binding('shouldFail', 'bool')],
        dependencies: [],
        body: [
          { kind: 'set', target: 'hidden', value: ref('nextHidden'), source },
          {
            kind: 'if',
            test: ref('shouldFail'),
            then: [{ kind: 'fail', reason: 'hidden-fail', source }],
            else: [],
            source,
          },
          ret(),
        ],
      },
      {
        binding: binding('directBump', 'unit'),
        phase: 'action',
        params: [binding('delta', 'number')],
        dependencies: [],
        body: [
          {
            kind: 'set',
            target: 'count',
            value: { kind: 'bin', op: 'add', left: state('count'), right: ref('delta') },
            source,
          },
          ret(),
        ],
      },
      {
        binding: binding('pressRollback', 'unit'),
        phase: 'action',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'set',
            target: 'count',
            value: { kind: 'bin', op: 'add', left: state('count'), right: num(one) },
            source,
          },
          {
            kind: 'if',
            test: { kind: 'bin', op: 'gt', left: state('count'), right: num(one) },
            then: [{ kind: 'fail', reason: 'press-limit', source }],
            else: [],
            source,
          },
          ret(),
        ],
      },
    ],
    view: {
      kind: 'element',
      tag: 'button',
      children: [{ kind: 'text', value: 'readLabel', source }],
      source,
    },
  };
}

function extractBlock(text, needle) {
  const start = text.indexOf(needle);
  assert.notEqual(start, -1, `missing ${needle}`);
  let cursor = text.indexOf('{', start);
  assert.notEqual(cursor, -1, `missing body for ${needle}`);
  let depth = 1;
  for (cursor++; depth && cursor < text.length; cursor++) {
    if (text[cursor] === '{') depth++;
    else if (text[cursor] === '}') depth--;
  }
  return text.slice(start, cursor);
}

test('staged transactional actions lower natively without the old emitter or CodeWriter', () => {
  assert.ok(targetWired, 'the guard intercepts the GPUI target import');
  const ir = stagedTransactions();
  const unit = analyzeComponent(ir, 'gpui');
  const bodyFacts = unit.bodies.get(ir.id);
  assert.equal(bodyFacts.behaviors.get('commitOrRollback').execution.stageWrites, true);
  assert.equal(bodyFacts.behaviors.get('branchAndReturn').execution.stageWrites, true);
  assert.equal(bodyFacts.behaviors.get('hiddenOnly').execution.stageWrites, true);
  assert.equal(bodyFacts.behaviors.get('pressRollback').execution.stageWrites, true);
  assert.equal(bodyFacts.behaviors.get('directBump').execution.stageWrites, false);
  assert.equal(supportsRustModule(unit), true);

  const before = old.calls;
  const rust = emitGpui(ir);
  assert.equal(old.calls, before, 'staged component must not enter the old emitter');
  assert.ok(rust.startsWith('#[allow(\n'), 'the staged program prints via the native Rust AST');
  assert.match(rust, /impl g::EventEmitter<p::SegmentFailure> for StagedProbe \{\}/);

  const commitFn = extractBlock(rust, 'fn __pui_action_8(');
  assert.match(commitFn, /let mut pending_0 = p::PendingWrite::new\(&self\.field_0\);/);
  assert.match(commitFn, /let mut pending_1 = p::PendingWrite::new\(&self\.field_1\);/);
  assert.match(commitFn, /let mut pending_2 = p::PendingWrite::new\(&self\.field_2\);/);
  assert.match(commitFn, /let mut pending_3 = p::PendingWrite::new\(&self\.field_3\);/);
  assert.match(
    commitFn,
    /Self::__pui_fn_7\(\s*pending_0\.read\(\)\.as_str\(\),\s*pending_2\.read\(\),?\s*\)/
  );
  assert.match(commitFn, /changed \|= p::diff_f64\(self\.field_1, next\);/);
  assert.match(commitFn, /changed \|= __pui_changed_0\(&self\.field_2, &next\);/);
  assert.doesNotMatch(commitFn, /changed \|= self\.field_3/);

  const valueFn = extractBlock(rust, 'fn __pui_value_9(');
  assert.match(valueFn, /let mut pending_0 = p::PendingWrite::new\(&self\.field_0\);/);
  assert.match(valueFn, /let mut pending_3 = p::PendingWrite::new\(&self\.field_3\);/);
  assert.match(
    valueFn,
    /Self::__pui_fn_7\(\s*pending_0\.read\(\)\.as_str\(\),\s*&self\.field_2,?\s*\)/
  );
  assert.match(valueFn, /p::ValueCompletion::Committed\(/);
  assert.match(valueFn, /p::ValueCompletion::Failed\(/);

  const hiddenFn = extractBlock(rust, 'fn __pui_action_10(');
  assert.match(hiddenFn, /let mut pending_3 = p::PendingWrite::new\(&self\.field_3\);/);
  assert.doesNotMatch(hiddenFn, /changed|notify/);

  const directFn = extractBlock(rust, 'fn __pui_action_11(');
  assert.doesNotMatch(directFn, /PendingWrite|pending_/);
  assert.match(directFn, /let __prev_1 = self\.field_1;/);

  // Negative controls: components with committed effects / reentry stay on legacy fallback.
  for (const fallback of [mixedLedger(), settledLedger()]) {
    assert.equal(supportsRustModule(analyzeComponent(fallback, 'gpui')), false);
    assert.throws(() => emitGpui(fallback), /unexpected legacy GPUI emission/);
  }
  assert.equal(old.calls, before + 2);
});

test('emitted native staged module is rustfmt --edition 2021 --check clean', (t) => {
  const rustfmt = spawnSync('rustfmt', ['--version']).status === 0 ? 'rustfmt' : undefined;
  if (!rustfmt) return t.skip('rustfmt not found');
  const dir = mkdtempSync(path.join(tmpdir(), 'gpui-staged-fmt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'staged.rs');
  writeFileSync(file, emitGpui(stagedTransactions()));
  const check = spawnSync(rustfmt, ['--edition', '2021', '--check', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, `${check.stdout}${check.stderr}`);
});

test('native staged actions compile under rustc and preserve rollback and diffing', (t) => {
  const rustc = process.env.PUI_RUSTC ?? 'rustc';
  const available = spawnSync(rustc, ['--version'], { encoding: 'utf8' });
  if (available.error?.code === 'ENOENT') {
    t.skip('Rust compiler unavailable; native CI compiles and executes the same fragments.');
    return;
  }
  assert.equal(available.status, 0, available.stderr);

  const dir = mkdtempSync(path.join(tmpdir(), 'gpui-staged-run-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const rust = emitGpui(stagedTransactions());
  const dataStruct = [
    '#[derive(Clone, Debug, PartialEq)]',
    extractBlock(rust, 'pub struct StagedProbeData0'),
  ].join('\n');
  const changedFn = extractBlock(rust, 'fn __pui_changed_0(');
  const helperFn = extractBlock(rust, 'fn __pui_fn_7(');
  const action8 = extractBlock(rust, 'fn __pui_action_8(');
  const value9 = extractBlock(rust, 'fn __pui_value_9(');
  const action10 = extractBlock(rust, 'fn __pui_action_10(');
  const action11 = extractBlock(rust, 'fn __pui_action_11(');
  const action12 = extractBlock(rust, 'fn __pui_action_12(');

  const support = readFileSync(new URL('../support/gpui/src/lib.rs', import.meta.url), 'utf8');
  const diffF64 = support.match(/pub fn diff_f64[\s\S]*?\n\}/)?.[0];
  const pendingWrite = support.match(/pub struct PendingWrite[\s\S]*?\n\}/)?.[0];
  const outcomes = support.slice(
    support.indexOf('#[derive(Clone, Copy, Debug, PartialEq, Eq)]'),
    support.indexOf('use ActionOutcome::*;')
  );
  const actionValues = readFileSync(
    new URL('../support/gpui/src/action_values.rs', import.meta.url),
    'utf8'
  );
  const valueCompletion = actionValues.match(
    /#\[derive\(Clone, Debug, PartialEq\)\]\npub enum ValueCompletion<T> \{[\s\S]*?\n\}/
  )?.[0];
  assert.ok(diffF64 && pendingWrite && outcomes && valueCompletion);

  const buildHarness = (hiddenAction) => `#[allow(dead_code, unused_mut, unused_variables)]
mod p {
    ${diffF64}
    ${pendingWrite}
    ${outcomes}
    ${valueCompletion}
}
use p::ActionOutcome;
struct Cx<T> {
    notifications: usize,
    owner: std::marker::PhantomData<T>,
}
impl<T> Cx<T> {
    fn notify(&mut self) {
        self.notifications += 1;
    }
}
${dataStruct}
${changedFn}
struct StagedProbe {
    field_0: String,
    field_1: f64,
    field_2: StagedProbeData0,
    field_3: String,
}
#[allow(dead_code, unused_mut, unused_variables)]
impl StagedProbe {
    ${helperFn}
    ${action8}
    ${value9}
    ${hiddenAction}
    ${action11}
    ${action12}
}
fn main() {
    let mut owner = StagedProbe {
        field_0: String::from("init"),
        field_1: 0.0,
        field_2: StagedProbeData0 { tag: String::from("seed"), score: 0.0 },
        field_3: String::from("secret"),
    };
    let mut cx = Cx { notifications: 0, owner: std::marker::PhantomData };

    assert!(matches!(
        owner.__pui_action_8(&mut cx, "bad".into(), 9.0, "bad-tag".into(), true),
        ActionOutcome::Failed(f) if f.reason == "aborted"
    ));
    assert_eq!(owner.field_0, "init");
    assert_eq!(owner.field_1.to_bits(), 0.0_f64.to_bits());
    assert_eq!(owner.field_2.tag, "seed");
    assert_eq!(owner.field_2.score, 0.0);
    assert_eq!(owner.field_3, "secret");
    assert_eq!(cx.notifications, 0);

    assert_eq!(
        owner.__pui_action_8(&mut cx, "ok".into(), 4.0, "fresh".into(), false),
        ActionOutcome::Committed
    );
    assert_eq!(owner.field_0, "ok");
    assert_eq!(owner.field_1, 4.0);
    assert_eq!(owner.field_2.tag, "fresh");
    assert_eq!(owner.field_2.score, 4.0);
    assert_eq!(owner.field_3, "ok:fresh");
    assert_eq!(cx.notifications, 1);

    assert_eq!(
        owner.__pui_action_8(&mut cx, "ok".into(), 4.0, "fresh".into(), false),
        ActionOutcome::Committed
    );
    assert_eq!(cx.notifications, 1);

    assert_eq!(
        owner.__pui_action_8(&mut cx, "ok".into(), 0.0, "fresh".into(), false),
        ActionOutcome::Committed
    );
    assert_eq!(cx.notifications, 2);
    assert_eq!(
        owner.__pui_action_8(&mut cx, "ok".into(), -0.0, "fresh".into(), false),
        ActionOutcome::Committed
    );
    assert_eq!(cx.notifications, 3);
    assert_eq!(
        owner.__pui_action_8(&mut cx, "ok".into(), f64::NAN, "fresh".into(), false),
        ActionOutcome::Committed
    );
    assert_eq!(cx.notifications, 4);
    assert_eq!(
        owner.__pui_action_8(&mut cx, "ok".into(), f64::NAN, "fresh".into(), false),
        ActionOutcome::Committed
    );
    assert_eq!(cx.notifications, 4);

    assert_eq!(
        owner.__pui_value_9(&mut cx, true, true),
        p::ValueCompletion::Committed(String::from("branch:fresh"))
    );
    assert_eq!(owner.field_0, "branch");
    assert_eq!(owner.field_3, "ok:fresh");
    assert_eq!(cx.notifications, 5);

    owner.field_0 = String::from("before-late");
    assert!(matches!(
        owner.__pui_value_9(&mut cx, false, true),
        p::ValueCompletion::Failed(f) if f.reason == "late-fail"
    ));
    assert_eq!(owner.field_0, "before-late");
    assert_eq!(owner.field_3, "ok:fresh");
    assert_eq!(cx.notifications, 5);

    assert_eq!(
        owner.__pui_value_9(&mut cx, false, false),
        p::ValueCompletion::Committed(String::from("branch:fresh/updated-hidden"))
    );
    assert_eq!(owner.field_0, "branch");
    assert_eq!(owner.field_3, "updated-hidden");
    assert_eq!(cx.notifications, 6);

    assert_eq!(
        owner.__pui_value_9(&mut cx, false, false),
        p::ValueCompletion::Committed(String::from("branch:fresh/updated-hidden"))
    );
    assert_eq!(cx.notifications, 6);

    assert!(matches!(
        owner.__pui_action_10(&mut cx, "rolled-back".into(), true),
        ActionOutcome::Failed(f) if f.reason == "hidden-fail"
    ));
    assert_eq!(owner.field_3, "updated-hidden");
    assert_eq!(cx.notifications, 6);
    assert_eq!(
        owner.__pui_action_10(&mut cx, "quiet".into(), false),
        ActionOutcome::Committed
    );
    assert_eq!(owner.field_3, "quiet");
    assert_eq!(cx.notifications, 6);

    owner.field_1 = 0.0;
    assert_eq!(owner.__pui_action_11(&mut cx, 1.0), ActionOutcome::Committed);
    assert_eq!(owner.field_1, 1.0);
    assert_eq!(cx.notifications, 7);

    assert!(matches!(
        owner.__pui_action_12(&mut cx),
        ActionOutcome::Failed(f) if f.reason == "press-limit"
    ));
    assert_eq!(owner.field_1, 1.0);
    assert_eq!(cx.notifications, 7);
    owner.field_1 = 0.0;
    assert_eq!(owner.__pui_action_12(&mut cx), ActionOutcome::Committed);
    assert_eq!(owner.field_1, 1.0);
    assert_eq!(cx.notifications, 8);
}
`;

  const compileAndRun = (name, sourceCode) => {
    const file = path.join(dir, `${name}.rs`);
    const binary = path.join(dir, name);
    writeFileSync(file, sourceCode);
    const compiled = spawnSync(rustc, ['--edition=2021', file, '-o', binary], { encoding: 'utf8' });
    assert.equal(compiled.status, 0, compiled.stderr);
    return spawnSync(binary, [], { encoding: 'utf8' });
  };

  const ok = compileAndRun('staged_ok', buildHarness(action10));
  assert.equal(ok.status, 0, ok.stderr);

  // Negative control: bypassing PendingWrite staging with a direct write before failure must fail.
  const mutatedHidden = action10
    .replace(/\s*let mut pending_3 = p::PendingWrite::new\(&self\.field_3\);/, '')
    .replace(/pending_3\.write\(arg_0\);/, 'self.field_3 = arg_0;')
    .replace(/\s*if let Some\(next\) = pending_3\.finish\(\) \{\s*self\.field_3 = next;\s*\}/, '');
  assert.notEqual(mutatedHidden, action10, 'mutation must rewrite the staged write');
  assert.doesNotMatch(mutatedHidden, /pending_3/, 'mutant must remove PendingWrite');
  const bad = compileAndRun('staged_mutant', buildHarness(mutatedHidden));
  assert.notEqual(bad.status, 0, 'unstaged write before failure must fail rollback assertion');
});
