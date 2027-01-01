import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { createProtoProgram, PROTO_TARGETS } from '@proto.ui/compiler/frontend';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import { affectedObservers, liveStorage } from '../src/middle/body-facts.ts';
import { passiveSelection } from './fixtures/backend-programs.ts';
import {
  analyzeComponent,
  expandActionHelpers,
  lowerControlledInputs,
  planTask,
  publicationCells,
  TARGET_DESCRIPTIONS,
} from '@proto.ui/compiler/middle';
import { walkStmts } from '@proto.ui/compiler/ir';
import {
  createTestTsContext,
  emitBehavior,
  emitDataDecls,
  emitView,
  printStmts,
} from './fixtures/emit-behavior.mjs';
import { capturedPair } from './fixtures/native-semantics.ts';

async function produce(t, source) {
  const root = await mkdtemp(path.join(tmpdir(), 'proto-middle-end-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'entry.ts'), source);
  const program = createProtoProgram({
    currentDirectory: root,
    rootNames: ['entry.ts'],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName: 'entry.ts', publicName: 'Panel' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const span = { file: 'test.ts', start: 0, end: 1 };

test('TARGET_DESCRIPTIONS covers all six targets', () => {
  assert.deepEqual(Object.keys(TARGET_DESCRIPTIONS).sort(), [...PROTO_TARGETS].sort());
  assert.equal(TARGET_DESCRIPTIONS.flutter.events, 'listener-props');
  assert.equal(TARGET_DESCRIPTIONS.vue3.publication, 'synchronous');
  assert.equal(TARGET_DESCRIPTIONS.vue2.publication, 'synchronous');
  assert.equal(TARGET_DESCRIPTIONS.react.publication, 'deferred');
});

test('a consumer cannot change the root inputs or nested policy of a subsequent lowering', () => {
  const { react, gpui, flutter } = TARGET_DESCRIPTIONS;
  assert.throws(() => react.rootProps.push('outside'), TypeError);
  assert.throws(() => gpui.realizations.focusRoving.policies.navigation.pop(), TypeError);
  assert.throws(() => {
    flutter.realizations.accessible.unexpressed[0].reason = 'outside';
  }, TypeError);
});

test('text style cases retain authored order and merge only co-active groups', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'style-cases', setup(def) {
      const props = def.props.define({ tone: { type: 'string', default: 'b' } });
      def.rule({ when: read => read.get(props.tone) === 'b', style: tw('p-1 text-sm p-2') });
      def.rule({ when: read => 'a' === read.get(props.tone), style: tw('p-3') });
      def.rule({ when: read => read.get(props.tone) === 'c', style: tw('p-4') });
      def.rule({ when: read => read.get(props.tone) === 'b', style: tw('p-5') });
      return view => view.el('span', {}, []);
    } });`
  );
  const unique = { ...ir, capabilities: ir.capabilities.slice(0, 3) };
  const plan = analyzeComponent(unique).bodies.get(ir.id).styleRulePlan;
  assert.equal(plan.needsMerge, false);
  assert.deepEqual(plan.nodes[0].switchOn.cases, [
    { key: 'b', tokens: ['p-2', 'text-sm'] },
    { key: 'a', tokens: ['p-3'] },
    { key: 'c', tokens: ['p-4'] },
  ]);
  const repeated = analyzeComponent(ir).bodies.get(ir.id).styleRulePlan;
  assert.equal(repeated.needsMerge, true);
  assert.equal(repeated.nodes.length, 2);
});

test('exclusive style branches may still contain co-active rules after factoring', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from "@proto.ui/core/authoring";
    export default definePrototype({ name: "nested-styles", setup(def) {
      const props = def.props.define({
        strong: { type: "boolean", default: false },
        active: { type: "boolean", default: false },
      });
      def.rule({ when: read => read.get(props.strong), style: tw("p-2 text-sm") });
      def.rule({ when: read => read.get(props.strong) && read.get(props.active), style: tw("p-4 text-lg") });
      def.rule({ when: read => !read.get(props.strong), style: tw("p-6 text-xs") });
      return view => view.el("span", {}, []);
    } });`
  );
  const plan = (body) => analyzeComponent(body).bodies.get(body.id).styleRulePlan;
  const nested = plan(ir);
  assert.equal(nested.nodes.length, 1);
  assert.equal(nested.nodes[0].kind, 'exclusive');
  assert.equal(nested.needsMerge, true);
  const [strong, , weak] = ir.capabilities;
  const flat = plan({ ...ir, capabilities: [strong, weak] });
  assert.equal(flat.nodes[0].kind, 'exclusive');
  assert.equal(flat.needsMerge, false);
});

test('pay-only-for-what-you-use needsSyncRecord is false for simple counter and true when required', async (t) => {
  const simple = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'counter', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const inc = def.action('inc', run => { run.set(count, run.get(count) + 1); });
      def.expose.action('inc', inc);
      def.expose.state('count', count);
      return view => view.el('button', {}, [view.get(count) > 0 ? 'Positive' : 'Zero']);
    } });`
  );
  for (const target of PROTO_TARGETS) {
    const unit = analyzeComponent(simple, target);
    const body = unit.bodies.get('Panel');
    assert.equal(body.needsSyncRecord, false, target);
    assert.equal(body.observedFields.size, 1, target);
    assert.deepEqual(body.publicationCells, [], target);
  }

  const paired = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'paired', setup(def) {
      const a = def.state.define<number>('a', { initialize: () => 0 });
      const b = def.state.define<number>('b', { initialize: () => 0 });
      const bump = def.action('bump', run => {
        run.set(a, run.get(a) + 1);
        run.set(b, run.get(b) + 1);
      });
      def.expose.action('bump', bump);
      def.expose.state('a', a);
      def.expose.state('b', b);
      return view => view.el('span', {}, ['ok']);
    } });`
  );
  const reactBody = analyzeComponent(paired, 'react').bodies.get('Panel');
  const vue3Body = analyzeComponent(paired, 'vue3').bodies.get('Panel');
  assert.equal(reactBody.needsSyncRecord, true);
  assert.deepEqual(reactBody.publicationCells, []);
  assert.equal(vue3Body.needsSyncRecord, true);
  assert.equal(vue3Body.publicationCells.length, 1);
  assert.equal(vue3Body.publicationCells[0].length, 2);
});

test('expandActionHelpers inlines asHook actions atomically without duplicating computed arguments', async (t) => {
  const ir = await produce(
    t,
    `
    import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
    const usePair = defineAsHook({
      name: 'use-pair',
      setup(def) {
        const first = def.state.define<number>('first', { initialize: () => 0 });
        const second = def.state.define<number>('second', { initialize: () => 0 });
        const setBoth = def.action<[n: number], void>('setBoth', (run, n) => {
          run.set(first, n);
          run.set(second, n + 1);
        });
        def.expose.state('first', first);
        def.expose.state('second', second);
        return setBoth;
      },
    });
    export default definePrototype({ name: 'hook-host', setup(def) {
      const setBoth = usePair();
      const props = def.props.define({ base: { type: 'number', default: 1 } });
      const apply = def.action('apply', run => { setBoth(run.get(props.base) + 5); });
      def.expose.action('apply', apply);
      return view => view.el('span', {}, ['ok']);
    } });`
  );

  const expanded = expandActionHelpers(ir);
  const applyId = expanded.actions.find((a) => a.name === 'apply').fn;
  const applyFn = expanded.behaviors.find((b) => b.binding.id === applyId);
  assert.equal(applyFn.body[0].kind, 'let', 'computed argument bound once before inlined writes');
  assert.equal(applyFn.body.filter((s) => s.kind === 'set').length, 2);
  const vueBody = analyzeComponent(ir, 'vue3').bodies.get('Panel');
  assert.equal(vueBody.needsSyncRecord, true);
  assert.equal(vueBody.publicationCells.length, 1);
});

test('expandActionHelpers reads a state argument before the inlined body writes it', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'swap', setup(def) {
      const n = def.state.define<number>('n', { initialize: () => 1 });
      const m = def.state.define<number>('m', { initialize: () => 0 });
      const store = def.action('store', (run, old: number) => { run.set(n, 0); run.set(m, old); });
      const go = def.action('go', (run) => { store(run.get(n)); });
      def.expose.action('go', go);
      return view => view.el('span', {}, ['ok']);
    } });`
  );

  const expanded = expandActionHelpers(ir);
  const goId = expanded.actions.find((a) => a.name === 'go').fn;
  const [read, writeN, writeM] = expanded.behaviors.find((b) => b.binding.id === goId).body;
  // m receives n as it was when go called store, not n after store wrote it.
  assert.equal(read.kind, 'let');
  assert.equal(read.value.kind, 'state');
  assert.deepEqual([writeN.kind, writeM.kind], ['set', 'set']);
  assert.deepEqual(writeM.value, { kind: 'ref', id: read.binding.id });
});

test('planTask splits branches that await and carries the locals each continuation reads', () => {
  const ref = (id) => ({ kind: 'ref', id });
  const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
  const bind = (id) => ({ id, name: id, type: 'text', source: span });
  const set = (target, value) => ({ kind: 'set', target, value, source: span });
  const when = (value, then) => ({
    kind: 'if',
    test: { kind: 'lit', value: { kind: 'bool', value } },
    then,
    else: [],
    source: span,
  });
  const wait = { kind: 'await', extern: 'x', args: [ref('a')], binding: bind('r'), source: span };
  const inner = when(true, [
    wait,
    set('f', { kind: 'bin', op: 'concat', left: ref('r'), right: ref('b') }),
  ]);
  const outer = when(true, [inner, set('g', ref('a'))]);
  const plain = when(false, [set('h', text('z'))]);
  const plan = planTask([
    { kind: 'let', binding: bind('a'), value: text('a'), source: span },
    { kind: 'let', binding: bind('b'), value: text('b'), source: span },
    outer,
    plain,
    set('k', { kind: 'bin', op: 'concat', left: ref('a'), right: ref('b') }),
  ]);
  assert.deepEqual([...plan.splits.keys()], [outer, inner]);
  assert.equal(plan.splits.has(plain), false);
  // First-use order: the await's own rest (b) comes before the enclosing tails (a), not sorted and not tail-first; r is bound by the await.
  assert.deepEqual(plan.resumes.get(wait).locals, ['b', 'a']);

  // A final nested branch forwards both arms to the outer join. Its final await must
  // still resume before entering that join, carrying the outer read across suspension.
  const nested = when(true, [wait]);
  const enclosing = when(true, [nested]);
  const publish = set('g', ref('b'));
  const forwarded = planTask([enclosing, plain, publish]);
  assert.deepEqual(forwarded.splits.get(enclosing).body, [plain, publish]);
  assert.equal(forwarded.splits.get(nested), null);
  assert.deepEqual(forwarded.resumes.get(wait).body, []);
  assert.deepEqual(forwarded.resumes.get(wait).locals, ['b']);
  assert.deepEqual(forwarded.splits.get(enclosing).locals, ['b']);
});

test('task segment storage stops at suspension and retains unpublished writes on failed paths', () => {
  const set = (target) => ({
    kind: 'set',
    target,
    value: { kind: 'lit', value: { kind: 'bool', value: true } },
    source: span,
  });
  const commit = (...fields) => ({ kind: 'commit', fields, effects: [], source: span });
  const wait = () => ({ kind: 'await', extern: 'load', args: [], source: span });
  const first = set('first'),
    discarded = set('discarded'),
    middle = set('middle'),
    last = set('last');
  const firstWait = wait(),
    secondWait = wait();
  const branch = {
    kind: 'if',
    test: { kind: 'lit', value: { kind: 'bool', value: true } },
    then: [discarded, { kind: 'fail', reason: 'stop', source: span }],
    else: [
      middle,
      commit('middle'),
      secondWait,
      last,
      commit('last'),
      { kind: 'return', source: span },
    ],
    source: span,
  };
  const plan = planTask([first, commit('first'), firstWait, branch]);
  assert.deepEqual(plan.segmentFields.get(first), ['first']);
  assert.deepEqual(plan.segmentFields.get(firstWait), []);
  assert.deepEqual(plan.segmentFields.get(branch), ['discarded', 'middle']);
  assert.deepEqual(plan.segmentFields.get(discarded), ['discarded']);
  assert.deepEqual(plan.segmentFields.get(middle), ['middle']);
  assert.deepEqual(plan.segmentFields.get(secondWait), []);
  assert.deepEqual(plan.segmentFields.get(last), ['last']);
});

test('analysis reaches both branches of a call graph and their shared helper once', () => {
  const ir = capturedPair();
  const read = ir.behaviors.find((fn) => fn.binding.id === 'readFirst');
  const call = (fn) => ({ kind: 'call', fn, args: [] });
  const helper = (id, value) => ({
    ...read,
    binding: { ...read.binding, id, name: id },
    body: [{ kind: 'return', value, source: ir.source }],
  });
  ir.behaviors.push(
    helper('unused', call('shared')),
    helper('shared', { kind: 'state', id: 'first' }),
    helper('tail', call('shared')),
    helper('head', call('shared'))
  );
  read.body[0].value = { kind: 'bin', op: 'concat', left: call('head'), right: call('tail') };

  const body = analyzeComponent(ir, 'gpui').bodies.get(ir.id);
  const ids = ['begin', 'readFirst', 'readSecond', 'empty', 'capture', 'head', 'tail', 'shared'];
  assert.deepEqual([...body.reachedBehaviors], ids);
  assert.deepEqual([...body.behaviors.keys()], ids);
  assert.deepEqual([...body.behaviors.get('readFirst').reads], ['first']);
});

test('synchronous publication can reenter on one projected write and stages repeated writes', () => {
  const ir = capturedPair();
  ir.tasks = [];
  ir.externs = [];
  ir.behaviors = ir.behaviors.filter((fn) => fn.phase !== 'task');
  ir.projections = ir.projections.filter((p) => p.fn === 'readFirst');
  const begin = ir.behaviors.find((fn) => fn.binding.id === 'begin');

  for (const target of ['vue2', 'vue3', 'react']) {
    for (const field of ['first', 'second']) {
      for (const count of [1, 2]) {
        begin.body = ['left', 'right'].slice(0, count).map((id) => ({
          kind: 'set',
          target: field,
          value: { kind: 'ref', id },
          source: ir.source,
        }));
        const body = analyzeComponent(ir, target).bodies.get(ir.id);
        const { stageWrites, reenter } = body.behaviors.get('begin').execution;
        const visible = target !== 'react' && field === 'first';
        const label = `${target} ${field} x${count}`;
        assert.equal(reenter, visible, label);
        assert.equal(stageWrites, visible && count === 2, label);
      }
    }
  }
});

test('analysis distinguishes successful publication from failed-only writes', () => {
  const ir = capturedPair();
  const task = ir.behaviors.find((behavior) => behavior.binding.id === 'capture');
  const source = ir.source;
  task.body = [
    {
      kind: 'if',
      test: {
        kind: 'bin',
        op: 'eq',
        left: { kind: 'ref', id: 'a' },
        right: { kind: 'lit', value: { kind: 'text', value: 'accepted' } },
      },
      then: [
        { kind: 'set', target: 'first', value: { kind: 'ref', id: 'a' }, source },
        { kind: 'return', source },
      ],
      else: [
        { kind: 'set', target: 'second', value: { kind: 'ref', id: 'b' }, source },
        { kind: 'fail', reason: 'declined', source },
      ],
      source,
    },
  ];
  const unit = analyzeComponent(ir, 'gpui');
  const facts = unit.bodies.get(ir.id).behaviors.get('capture');
  assert.deepEqual([...facts.writes], ['first', 'second']);
  assert.deepEqual([...facts.publishedFields], ['first']);
  assert.deepEqual([...facts.reads], []);
});

test('liveStorage drops fields and locals read only in an unselected constant conditional arm', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'live-cond', setup(def) {
      const kept = def.state.define<number>('kept', { initialize: () => 0 });
      const dead = def.state.define<number>('dead', { initialize: () => 0 });
      const other = def.state.define<number>('other', { initialize: () => 0 });
      const flag = def.state.define<boolean>('flag', { initialize: () => false });
      const constant = def.action('constant', run => {
        const liveLocal = run.get(kept);
        const deadLocal = 1;
        run.set(kept, !false ? liveLocal : run.get(dead) + deadLocal);
      });
      const dynamic = def.action('dynamic', run => {
        run.set(kept, run.get(flag) ? run.get(kept) : run.get(other));
      });
      def.expose.action('constant', constant);
      def.expose.action('dynamic', dynamic);
      return view => view.el('span', {}, []);
    } });`
  );
  const unit = analyzeComponent(ir, 'flutter');
  const body = unit.ir;
  const analysis = unit.bodies.get(body.id);
  const { liveFields, liveLocals } = liveStorage(body, analysis);
  const fieldId = (name) => body.fields.find((field) => field.binding.name === name).binding.id;
  assert.deepEqual([...liveFields].sort(), ['flag', 'kept', 'other'].map(fieldId).sort());
  const actionId = (name) => body.actions.find((action) => action.name === name).fn;
  const constantId = actionId('constant');
  const constantBody = body.behaviors.find((fn) => fn.binding.id === constantId).body;
  assert.equal(constantBody[0].kind, 'let');
  assert.equal(constantBody[0].binding.name, 'liveLocal');
  assert.deepEqual([...liveLocals.get(constantId)], [constantBody[0].binding.id]);
  assert.deepEqual([...liveLocals.get(actionId('dynamic'))], []);
});

test('lowerControlledInputs normalizes fixed-instance and generates presence-match init for dynamic controlled pairs', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'ctrl', setup(def) {
      const props = def.props.define({
        value: { type: 'string', optional: true, controlMode: 'dynamic' },
        fallback: { type: 'string', default: 'init' },
      });
      const local = def.state.define<string>('local', { initialize: read => read.get(props.fallback) });
      const change = def.expose.event<string>('change');
      def.expose.controlled(props.value, change, local);
      return view => view.el('span', {}, [view.get(local)]);
    } });`
  );

  const lowered = lowerControlledInputs(ir);
  const localField = lowered.fields.find((f) => f.binding.name === 'local');
  assert.equal(localField.init, 'prop:value:initialize');
  const initFn = lowered.behaviors.find((b) => b.binding.id === localField.init);
  assert.equal(initFn.phase, 'init');
  assert.equal(initFn.body[0].kind, 'match');
  assert.equal(initFn.body[0].mode, 'presence');
  const value = ir.props.find((p) => p.name === 'value').id;
  const fallback = ir.props.find((p) => p.name === 'fallback').id;
  const local = localField.binding.id;
  for (const target of PROTO_TARGETS) {
    const analysis = analyzeComponent(ir, target).bodies.get('Panel');
    assert.equal(analysis.needsSyncRecord, true, target);
    assert.deepEqual(analysis.writtenFields, new Set([local]), target);
    for (const facts of analysis.behaviors.values()) {
      assert.equal(facts.writes.size, 0, target);
      assert.equal(facts.publishedFields.size, 0, target);
    }
    assert.deepEqual(analysis.observers.inputDependencies, [value], target);
    assert.deepEqual(analysis.inputPublication.bindings, [value, local], target);
  }
});

test('a controlled initializer cannot shadow an authored fallback', () => {
  const ir = passiveSelection();
  const fallback = ir.behaviors.find((fn) => fn.binding.id === 'initial');
  fallback.binding.id = 'selection:initialize';
  ir.fields[0].init = fallback.binding.id;
  const signal = ir.signals[0];
  signal.id = 'selection:initialize:1:accepted';
  ir.controlled[0].signal = signal.id;
  const lowered = analyzeComponent(ir).ir;
  const init = lowered.behaviors.find((fn) => fn.binding.id === lowered.fields[0].init);
  const omitted = init.body[0].cases.find((arm) => arm.tag === 'omitted');
  const present = init.body[0].cases.find((arm) => arm.tag === 'present');
  assert.notEqual(present.binding.id, signal.id);
  assert.equal(present.body[0].value.id, present.binding.id);
  assert.notEqual(init.binding.id, fallback.binding.id);
  assert.equal(omitted.body[0].value.fn, fallback.binding.id);
});

test('affectedObservers filters observers by published field dependencies and lastUse marks final local reads', () => {
  const refFirst = { kind: 'ref', id: 'v1' };
  const refSecond = { kind: 'ref', id: 'v1' };
  const refBranchA = { kind: 'ref', id: 'v2' };
  const refBranchB = { kind: 'ref', id: 'v2' };
  const ir = {
    version: 6,
    id: 'Move',
    name: 'Move',
    source: span,
    props: [],
    consumes: [],
    provides: [],
    fields: [
      { kind: 'state', binding: { id: 'f1', name: 'f1', type: 'text', source: span }, init: 'i1' },
      { kind: 'state', binding: { id: 'f2', name: 'f2', type: 'text', source: span }, init: 'i2' },
    ],
    signals: [],
    capabilities: [],
    tasks: [],
    created: ['act'],
    observers: [{ watched: ['w1', 'w2'], fn: 'obs', source: span }],
    projections: [
      { name: 'f1', fn: 'w1' },
      { name: 'f2', fn: 'w2' },
    ],
    actions: [{ name: 'act', fn: 'act' }],
    behaviors: [
      {
        binding: { id: 'i1', name: 'i1', type: 'text', source: span },
        phase: 'init',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'text', value: '' } },
            source: span,
          },
        ],
      },
      {
        binding: { id: 'i2', name: 'i2', type: 'text', source: span },
        phase: 'init',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'text', value: '' } },
            source: span,
          },
        ],
      },
      {
        binding: { id: 'w1', name: 'w1', type: 'text', source: span },
        phase: 'pure',
        params: [],
        dependencies: ['f1'],
        body: [{ kind: 'return', value: { kind: 'state', id: 'f1' }, source: span }],
      },
      {
        binding: { id: 'w2', name: 'w2', type: 'text', source: span },
        phase: 'pure',
        params: [],
        dependencies: ['f2'],
        body: [{ kind: 'return', value: { kind: 'state', id: 'f2' }, source: span }],
      },
      {
        binding: { id: 'obs', name: 'obs', type: 'unit', source: span },
        phase: 'action',
        params: [],
        dependencies: [],
        body: [],
      },
      {
        binding: { id: 'act', name: 'act', type: 'unit', source: span },
        phase: 'action',
        params: [],
        dependencies: ['f1', 'f2'],
        body: [
          {
            kind: 'let',
            binding: { id: 'v1', name: 'v1', type: 'text', source: span },
            value: { kind: 'state', id: 'f1' },
            source: span,
          },
          {
            kind: 'let',
            binding: { id: 'v2', name: 'v2', type: 'text', source: span },
            value: { kind: 'state', id: 'f2' },
            source: span,
          },
          {
            kind: 'set',
            target: 'f1',
            value: { kind: 'bin', op: 'concat', left: refFirst, right: refSecond },
            source: span,
          },
          {
            kind: 'if',
            test: {
              kind: 'bin',
              op: 'eq',
              left: { kind: 'state', id: 'f1' },
              right: { kind: 'lit', value: { kind: 'text', value: '' } },
            },
            source: span,
            then: [{ kind: 'set', target: 'f2', value: refBranchA, source: span }],
            else: [{ kind: 'set', target: 'f2', value: refBranchB, source: span }],
          },
        ],
      },
    ],
    view: { kind: 'element', tag: 'span', children: [], source: span },
    types: [],
    keys: [],
    externs: [],
    components: [],
  };

  const unit = analyzeComponent(ir, 'gpui');
  const body = unit.bodies.get('Move');
  const lastUse = body.behaviors.get('act').lastUse;
  const references = [];
  walkStmts(unit.ir.behaviors.find((fn) => fn.binding.id === 'act').body, (statement) => {
    if (statement.kind !== 'set') return;
    const expression = statement.value;
    if (expression.kind === 'ref') references.push(expression);
    else if (expression.kind === 'bin') references.push(expression.left, expression.right);
  });
  assert.equal(references.length, 4);
  assert.notEqual(references[0], references[1], 'each use has its own occurrence identity');
  assert.deepEqual(
    references.map((reference) => lastUse.has(reference)),
    [false, true, true, true]
  );
  assert.deepEqual(affectedObservers(body.observers, ['f1']), [
    { watched: ['w1'], fn: 'obs', source: span },
  ]);
  assert.deepEqual(affectedObservers(body.observers, ['f2']), [
    { watched: ['w2'], fn: 'obs', source: span },
  ]);
  assert.deepEqual(publicationCells(ir, body.behaviors, body.observedFields), [['f1', 'f2']]);
});

test('emitted TypeScript from orthogonal AST executes analyzed behaviors and tagged matches accurately', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    type Level = { kind: 'idle' } | { kind: 'busy'; label: string };
    function levelOf(label: string): Level { return label === '' ? { kind: 'idle' } : { kind: 'busy', label }; }
    function describe(level: Level, fallback: string): string {
      switch (level.kind) { case 'idle': return fallback; case 'busy': return level.label; }
    }
    export default definePrototype({ name: 'chip', setup(def) {
      const props = def.props.define({ label: { type: 'string', default: '' }, fallback: { type: 'string', default: 'Idle' } });
      const text = def.derive('text', read => describe(levelOf(read.get(props.label)), read.get(props.fallback)));
      return view => view.el('span', { style: tw('chip') }, [view.get(text)]);
    } });`
  );

  const unit = analyzeComponent(ir, 'react');
  const ctx = createTestTsContext(unit, unit.ir, {
    readProp: (p) =>
      ts.factory.createElementAccessExpression(
        ts.factory.createIdentifier('props'),
        ts.factory.createStringLiteral(p.name)
      ),
    readState: (field) =>
      ts.factory.createElementAccessExpression(
        ts.factory.createIdentifier('state'),
        ts.factory.createStringLiteral(field.binding.id)
      ),
    readCapture: (field) =>
      ts.factory.createElementAccessExpression(
        ts.factory.createIdentifier('state'),
        ts.factory.createStringLiteral(field.binding.id)
      ),
    readContext: () => ts.factory.createIdentifier('undefined'),
    writePlace: (id) =>
      ts.factory.createElementAccessExpression(
        ts.factory.createIdentifier('state'),
        ts.factory.createStringLiteral(id)
      ),
  });
  const viewBindings = {
    read: (id) => `${ctx.fnNames.get(id) ?? id}()`,
    action: (id) => ctx.fnNames.get(id) ?? id,
    renderElement: (n, attrs, children) =>
      `({ tag: ${JSON.stringify(n.tag)}, style: ${attrs().style ?? '[]'}, children: [${children().join(', ')}] })`,
    renderSvg: () => 'null',
    renderText: (e) => e,
    renderSlot: () => 'null',
    renderChild: () => 'null',
  };
  const fnsText = printStmts(unit.ir.behaviors.map((fn) => emitBehavior(ctx, fn)));
  assert.doesNotMatch(fnsText, /\bbreak\b/, 'both tagged cases return directly');
  const viewExpr = emitView(unit.ir.view, viewBindings);
  const declsText = printStmts(emitDataDecls(ctx));
  const js = ts.transpileModule(
    `export function run(props: Record<string, any>) {\nconst state: Record<string, any> = {};\n${declsText}${fnsText}return ${viewExpr};\n}`,
    {
      compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
    }
  ).outputText;
  const run = new Function(
    'props',
    js.replace('export function run(props) {', '').replace(/\}\s*$/, '')
  );
  assert.deepEqual(run({ label: '', fallback: 'Idle' }), {
    tag: 'span',
    style: ['chip'],
    children: ['Idle'],
  });
  assert.deepEqual(run({ label: 'Active', fallback: 'Idle' }), {
    tag: 'span',
    style: ['chip'],
    children: ['Active'],
  });
});
