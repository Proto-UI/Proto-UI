import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { capturedPair } from './fixtures/native-semantics.ts';
import { conditionalTaskFlow } from './fixtures/structured-task-flow.ts';

test('GPUI optional awaits have shared linear continuations, including nested pending effects', (t) => {
  const bindings = { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } };
  for (const nested of [false, true]) {
    const sizes = [];
    for (const count of [4, 8, 12]) {
      const ir = conditionalTaskFlow(count, nested);
      const unit = analyzeComponent(ir, 'gpui');
      const plan = unit.bodies.get(ir.id).behaviors.get('capture').task;
      assert.equal(plan.splits.size, count * (nested ? 2 : 1) + Number(nested));
      const source = emitGpui(ir, { bindings });
      const resumes = [...source.matchAll(/fn __pui_task_\d+_seg_\d+\(/g)].length;
      const joins = [...source.matchAll(/fn __pui_task_\d+_join_\d+\(/g)].length;
      assert.equal(resumes, count, 'each authored await has one resume method');
      assert.equal(joins, count * (nested ? 2 : 1), 'each common suffix has one join');
      assert.match(source, /join_write_\d+ = pending_\d+\.finish\(\)/);
      assert.match(source, /write_\d+: Option<String>/);
      assert.match(source, /Option<\(String,\)>/);
      sizes.push(source.length);
      t.diagnostic(
        `${nested ? 'nested' : 'flat'}: ${count} conditions, ${resumes} resumes, ${joins} joins, ${source.length} characters`
      );
    }
    const firstIncrement = sizes[1] - sizes[0];
    const secondIncrement = sizes[2] - sizes[1];
    assert.ok(
      secondIncrement < firstIncrement * 1.1,
      'equal source increments retain linear output growth'
    );
    assert.ok(sizes[2] < sizes[0] * 3, 'twelve branches do not duplicate their suffix');
  }
});

function taggedTypes(source) {
  return [
    { kind: 'record', fields: [{ name: 'label', type: 'text', source }], source },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'other', payload: 'data:0', source },
        { tag: 'ready', payload: 'data:0', source },
      ],
      source,
    },
  ];
}

function splitNarrowedJoin() {
  const ir = capturedPair(),
    source = ir.source;
  ir.id = 'split-narrowed-join';
  ir.name = 'SplitNarrowed';
  ir.types = taggedTypes(source);
  const binding = (id, type) => ({ id, name: id, type, source });
  const ref = (id) => ({ kind: 'ref', id });
  const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  const makeChoice = (tag, label) => ({
    kind: 'tagged',
    type: 'data:1',
    tag,
    payload: { kind: 'record', type: 'data:0', fields: [{ name: 'label', value: text(label) }] },
  });
  const begin = ir.behaviors.find((fn) => fn.binding.id === 'begin');
  begin.params = [binding('useOther', 'bool')];
  begin.body = [{ kind: 'call', fn: 'capture', effect: 'start', args: [ref('useOther')], source }];
  const task = ir.behaviors.find((fn) => fn.binding.id === 'capture');
  task.params = [binding('useOther', 'bool')];
  task.body = [
    {
      kind: 'let',
      binding: binding('choice', 'data:1'),
      value: {
        kind: 'cond',
        test: ref('useOther'),
        then: makeChoice('other', 'ignored'),
        else: makeChoice('ready', 'match-ready'),
      },
      source,
    },
    {
      kind: 'match',
      mode: 'tagged',
      value: ref('choice'),
      source,
      cases: [
        { tag: 'other', body: [{ kind: 'return', source }] },
        { tag: 'ready', body: [{ kind: 'await', extern: 'load', args: [], source }] },
      ],
    },
    {
      kind: 'set',
      target: 'first',
      value: { kind: 'field', value: ref('choice'), field: 'label' },
      source,
    },
    {
      kind: 'let',
      binding: binding('secondChoice', 'data:1'),
      value: makeChoice('ready', 'if-ready'),
      source,
    },
    {
      kind: 'if',
      test: {
        kind: 'bin',
        op: 'eq',
        left: { kind: 'tag', value: ref('secondChoice') },
        right: text('other'),
      },
      then: [
        { kind: 'await', extern: 'load', args: [], source },
        { kind: 'return', source },
      ],
      else: [],
      source,
    },
    {
      kind: 'set',
      target: 'second',
      value: { kind: 'field', value: ref('secondChoice'), field: 'label' },
      source,
    },
    { kind: 'return', source },
  ];
  return ir;
}

function borrowedMatchCarry() {
  const ir = capturedPair(),
    source = ir.source;
  ir.id = 'borrowed-match-carry';
  ir.name = 'BorrowedCarry';
  ir.types = taggedTypes(source);
  const binding = (id, type) => ({ id, name: id, type, source });
  const ref = (id) => ({ kind: 'ref', id });
  const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  const begin = ir.behaviors.find((fn) => fn.binding.id === 'begin');
  begin.params = [binding('shouldWait', 'bool')];
  begin.body = [
    { kind: 'call', fn: 'capture', effect: 'start', args: [ref('shouldWait')], source },
  ];
  const task = ir.behaviors.find((fn) => fn.binding.id === 'capture');
  task.params = [binding('shouldWait', 'bool')];
  task.body = [
    {
      kind: 'let',
      binding: binding('choice', 'data:1'),
      value: {
        kind: 'tagged',
        type: 'data:1',
        tag: 'ready',
        payload: {
          kind: 'record',
          type: 'data:0',
          fields: [{ name: 'label', value: text('carried') }],
        },
      },
      source,
    },
    {
      kind: 'match',
      mode: 'tagged',
      value: ref('choice'),
      source,
      cases: [
        { tag: 'other', body: [{ kind: 'return', source }] },
        {
          tag: 'ready',
          binding: binding('payload', 'data:0'),
          body: [
            {
              kind: 'if',
              test: ref('shouldWait'),
              then: [{ kind: 'await', extern: 'load', args: [], source }],
              else: [],
              source,
            },
            {
              kind: 'set',
              target: 'first',
              value: {
                kind: 'bin',
                op: 'concat',
                left: { kind: 'field', value: ref('choice'), field: 'label' },
                right: {
                  kind: 'bin',
                  op: 'concat',
                  left: text(':'),
                  right: { kind: 'field', value: ref('payload'), field: 'label' },
                },
              },
              source,
            },
            { kind: 'return', source },
          ],
        },
      ],
    },
  ];
  return ir;
}

function extractTaskMethods(source) {
  const methods = [];
  for (const match of source.matchAll(/fn (__pui_task_\d+_\w+)\(/g)) {
    const start = match.index;
    let cursor = source.indexOf('{', start),
      depth = 1;
    for (cursor++; depth && cursor < source.length; cursor++) {
      if (source[cursor] === '{') depth++;
      else if (source[cursor] === '}') depth--;
    }
    methods.push(source.slice(start, cursor));
  }
  return methods.join('\n');
}

function buildContinuationHarness(emitted, name, mainBody) {
  const support = readFileSync(new URL('../support/gpui/src/lib.rs', import.meta.url), 'utf8');
  const pendingWrite = support.match(/pub struct PendingWrite[\s\S]*?\n\}/)?.[0];
  const segmentFailure = support.match(
    /#\[derive\(Clone, Copy, Debug, PartialEq, Eq\)\]\npub struct SegmentFailure[\s\S]*?\n\}/
  )?.[0];
  assert.ok(pendingWrite && segmentFailure);
  const dataStart = emitted.search(
    new RegExp(`#\\[derive\\(Clone, Debug, PartialEq\\)\\]\\s+pub struct ${name}Data0`)
  );
  const dataEnd = emitted.search(
    /#\[derive\(Clone, Copy, Debug, PartialEq, Eq\)\]\s+pub struct MissingContext/
  );
  assert.ok(dataStart !== -1 && dataEnd > dataStart);
  return `#![allow(non_snake_case, non_camel_case_types, unused_variables, unused_mut, dead_code, unreachable_code, unreachable_patterns, unused_parens)]
mod p {
  ${pendingWrite}
  ${segmentFailure}
  pub fn begin_delivery<T>(_cx: &mut super::Cx<T>) {}
}
mod ot {
  use super::Cx;
  pub struct TaskOperation<A>(pub A);
  pub enum TaskStep<T, V, E> {
    Complete(V),
    Awaiting(Box<dyn FnOnce(&mut T, &mut Cx<T>) -> Result<TaskStep<T, V, E>, E>>),
  }
  impl<T: 'static, V: 'static, E: 'static> TaskStep<T, V, E> {
    pub fn complete(v: V) -> Self { Self::Complete(v) }
    pub fn awaiting<A: 'static>(
      start: impl FnOnce(&mut ()) -> TaskOperation<A> + 'static,
      resume: impl FnOnce(&mut T, &mut Cx<T>, A) -> Result<Self, E> + 'static,
    ) -> Self {
      let op = start(&mut ());
      Self::Awaiting(Box::new(move |owner, cx| resume(owner, cx, op.0)))
    }
  }
}
struct Cx<T> { notifications: usize, owner: std::marker::PhantomData<T> }
impl<T> Cx<T> { fn notify(&mut self) { self.notifications += 1; } }
struct Pub;
impl Pub { fn mark<T>(&mut self, _: &mut Cx<T>, _: bool, _: fn(&mut T, &mut Cx<T>)) {} }
fn __pui_ext_0(_cx: &mut ()) -> ot::TaskOperation<String> { ot::TaskOperation(String::from("loaded")) }
${emitted.slice(dataStart, dataEnd)}
struct Probe { field_0: String, field_1: String, publication: Pub }
impl Probe {
  fn __pui_refresh(&mut self, _: bool, _: &mut Cx<Self>) {}
  fn __pui_resume(&mut self, _: &mut Cx<Self>) {}
  ${extractTaskMethods(emitted)}
}
fn main() { ${mainBody} }`;
}

test('GPUI task continuations preserve post-branch tag narrowing, borrowed match carries, and fail on mutated joins', (t) => {
  const rustc = process.env.PUI_RUSTC ?? 'rustc';
  const available = spawnSync(rustc, ['--version'], { encoding: 'utf8' });
  if (available.error?.code === 'ENOENT') {
    t.skip('Rust compiler unavailable');
    return;
  }
  assert.equal(available.status, 0, available.stderr);
  const bindings = { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } };
  const root = mkdtempSync(path.join(tmpdir(), 'proto-gpui-cont-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const compile = (tag, source) => {
    const file = path.join(root, `${tag}.rs`),
      binary = path.join(root, tag);
    writeFileSync(file, source);
    return {
      binary,
      result: spawnSync(rustc, ['--edition=2021', file, '-o', binary], { encoding: 'utf8' }),
    };
  };
  const runMain = (flag) => `
    let mut owner = Probe { field_0: String::new(), field_1: String::new(), publication: Pub };
    let mut cx = Cx { notifications: 0, owner: std::marker::PhantomData };
    let mut step = owner.__pui_task_4_entry(&mut cx, ${flag}).unwrap();
    let mut awaits = 0usize;
    while let ot::TaskStep::Awaiting(resume) = step { awaits += 1; step = resume(&mut owner, &mut cx).unwrap(); }
    assert!(matches!(step, ot::TaskStep::Complete(())));`;

  // 1. Post-match & post-if split join narrowing + pending write preservation across joins.
  const splitCode = emitGpui(splitNarrowedJoin(), { bindings });
  assert.doesNotMatch(splitCode, /\.as_other\(\)\.unwrap\(\)/);
  const splitMain = `{ ${runMain('true')} assert_eq!(awaits, 0); assert_eq!((owner.field_0.as_str(), owner.field_1.as_str()), ("", "")); }
    { ${runMain('false')} assert_eq!(awaits, 1); assert_eq!((owner.field_0.as_str(), owner.field_1.as_str()), ("match-ready", "if-ready")); }`;
  const splitOk = compile(
    'split_ok',
    buildContinuationHarness(splitCode, 'SplitNarrowed', splitMain)
  );
  assert.equal(splitOk.result.status, 0, splitOk.result.stderr);
  const splitExec = spawnSync(splitOk.binary, [], { encoding: 'utf8' });
  assert.equal(splitExec.status, 0, splitExec.stderr);

  // Negative control 1: dropping a join handoff compiles but fails the runtime assertion.
  const missingJoin = splitCode.replace(
    /return self\.__pui_task_4_join_\d+\([^;]+\);/,
    'return Ok(ot::TaskStep::complete(()));'
  );
  assert.notEqual(missingJoin, splitCode);
  const missingOk = compile(
    'missing_join',
    buildContinuationHarness(missingJoin, 'SplitNarrowed', splitMain)
  );
  assert.equal(missingOk.result.status, 0, missingOk.result.stderr);
  const missingExec = spawnSync(missingOk.binary, [], { encoding: 'utf8' });
  assert.notEqual(missingExec.status, 0, 'dropped join handoff must fail runtime check');

  // Negative control 2: reverting narrowed join access to Case0 (.as_other) panics at runtime.
  const wrongTag = splitCode.replace(/\.as_ready\(\)\.unwrap\(\)/g, '.as_other().unwrap()');
  assert.notEqual(wrongTag, splitCode);
  const wrongOk = compile(
    'wrong_tag',
    buildContinuationHarness(wrongTag, 'SplitNarrowed', splitMain)
  );
  assert.equal(wrongOk.result.status, 0, wrongOk.result.stderr);
  const wrongExec = spawnSync(wrongOk.binary, [], { encoding: 'utf8' });
  assert.notEqual(wrongExec.status, 0, 'un-narrowed join access must panic at runtime');
  assert.match(wrongExec.stderr, /unwrap|None/);

  // 2. Borrowed match arm binding + owned subject carried across both suspend and finish.
  const borrowedCode = emitGpui(borrowedMatchCarry(), { bindings });
  const borrowedMain = `{ ${runMain('true')} assert_eq!(awaits, 1); assert_eq!(owner.field_0, "carried:carried"); }
    { ${runMain('false')} assert_eq!(awaits, 0); assert_eq!(owner.field_0, "carried:carried"); }`;
  const borrowedOk = compile(
    'borrowed_ok',
    buildContinuationHarness(borrowedCode, 'BorrowedCarry', borrowedMain)
  );
  assert.equal(borrowedOk.result.status, 0, borrowedOk.result.stderr);
  const borrowedExec = spawnSync(borrowedOk.binary, [], { encoding: 'utf8' });
  assert.equal(borrowedExec.status, 0, borrowedExec.stderr);

  // Negative control 3: moving the matched subject before cloning its arm binding fails rustc (E0505).
  const swappedCarry = borrowedCode.replace(
    /(let carry_\d+: BorrowedCarryData0 = \(?arm_\d+\)?\.clone\(\);)\n(\s*)(let carry_\d+: BorrowedCarryData1 = local_\d+;)/,
    '$3\n$2$1'
  );
  assert.notEqual(swappedCarry, borrowedCode);
  const e0505 = compile(
    'borrowed_e0505',
    buildContinuationHarness(swappedCarry, 'BorrowedCarry', borrowedMain)
  );
  assert.notEqual(
    e0505.result.status,
    0,
    'moving owned match subject before cloning borrowed binding must fail rustc'
  );
  assert.match(e0505.result.stderr, /E0505|cannot move out of/);
});
