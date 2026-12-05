import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import Vue2 from 'vue2';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import {
  analyzeBody,
  CAPABILITIES,
  TARGETS,
  lower,
  simplifyControlFlow,
  structureBehavior,
} from '@proto.ui/compiler/middle';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { emitFlutter } from '../src/probes/flutter.ts';
import { PROBES } from '../src/probes/hosts.ts';
import { emitQtQuick } from '../src/probes/qt-quick.ts';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { authoredSource, authoredTransitionSource } from './fixtures/authoring-source.mjs';
import {
  controlledSelection,
  readonlyBadge,
  resumedFailure,
  settledLedger,
} from './fixtures/backend-programs.ts';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

async function produce(t, source) {
  const root = await mkdtemp(path.join(tmpdir(), 'proto-middle-end-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ type: 'module' }));
  await mkdir(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  await symlink(compiler, path.join(root, 'node_modules/@proto.ui/compiler'), 'dir');
  for (const name of ['react', 'react-dom']) {
    await symlink(
      path.dirname(require.resolve(`${name}/package.json`)),
      path.join(root, 'node_modules', name),
      'dir'
    );
  }
  await writeFile(path.join(root, 'entry.ts'), source);
  const program = createProtoProgram({
    currentDirectory: root,
    rootNames: ['entry.ts'],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName: 'entry.ts', publicName: 'Panel' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return {
    ir: result.component,
    async render(name, options, props, ir = result.component) {
      const target = path.join(root, name);
      await writeFile(target, emitReact(ir, options));
      const { Panel } = await import(pathToFileURL(target).href);
      return renderToStaticMarkup(createElement(Panel, props));
    },
  };
}

const chip = `
  import { definePrototype, tw } from '@proto.ui/core/authoring';
  type Level = { kind: 'idle' } | { kind: 'busy'; label: string };
  function chipStyle(tone: string) {
    if (tone === 'online') return tw('chip chip-online');
    if (tone === 'away') return tw('chip chip-away');
    return tw('chip');
  }
  function levelOf(label: string): Level {
    if (label === '') return { kind: 'idle' };
    return { kind: 'busy', label };
  }
  function describe(level: Level, fallback: string): string {
    switch (level.kind) {
      case 'idle': return fallback;
      case 'busy': return level.label;
    }
  }
  export default definePrototype({ name: 'chip', setup(def) {
    const props = def.props.define({
      label: { type: 'string', default: '' },
      tone: { type: 'string', default: 'offline' },
      fallback: { type: 'string', default: 'Idle' },
    });
    const style = def.derive('style', read => chipStyle(read.get(props.tone)));
    const text = def.derive('text', read => describe(levelOf(read.get(props.label)), read.get(props.fallback)));
    return view => view.el('span', { style: view.get(style) }, [view.get(text)]);
  } });`;

const toggle = `
  import { definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ name: 'toggle', setup(def) {
    const props = def.props.define({
      active: { type: 'boolean', optional: true, controlMode: 'fixed-instance' },
      defaultActive: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
    });
    const local = def.state.define<boolean>('local', { initialize: read => read.get(props.defaultActive) });
    const active = def.derive('active', read => {
      const input = read.get(props.active);
      return input.kind === 'present' ? input.value : read.get(local);
    });
    const change = def.expose.event<{ active: boolean }>('activeChange');
    const activate = def.action('activate', run => {
      if (run.get(props.disabled)) return;
      const next = !run.get(active);
      if (run.get(props.active).kind === 'omitted') run.set(local, next);
      run.emit(change, { active: next });
    });
    def.expose.action('activate', activate);
    def.event.on('press.commit', activate);
    return view => view.el('button', {}, [view.get(active) ? 'On' : 'Off']);
  } });`;

const banner = `
  import { definePrototype } from '@proto.ui/core/authoring';
  function banner(a: string, b: string, c: string): string {
    return a + ' / ' + b + ' / ' + c + ' / ' + a;
  }
  function shout(a: string): string { return a + '!'; }
  export default definePrototype({ name: 'banner', setup(def) {
    const props = def.props.define({
      first: { type: 'string', default: '' },
      second: { type: 'string', default: '' },
    });
    const forward = def.derive('forward', read =>
      banner(read.get(props.first), read.get(props.second), shout(read.get(props.first))));
    const backward = def.derive('backward', read =>
      banner(read.get(props.second), read.get(props.first), shout(read.get(props.second))));
    return view => view.el('span', {}, [view.get(forward), view.get(backward)]);
  } });`;

const names = (body) => body.behaviors.map((fn) => fn.binding.name);
const callsTo = (body, name) => {
  const target = body.behaviors.find((fn) => fn.binding.name === name)?.binding.id;
  return (
    JSON.stringify(body.behaviors).split(`"kind":"call","fn":${JSON.stringify(target)}`).length - 1
  );
};

test('normalization inlines a call chain and drops what nothing reaches, as valid IR for every backend', async (t) => {
  const { ir } = await produce(t, chip);
  const snapshot = JSON.stringify(ir);
  // The Rust generator consumes only the normalized semantic IR.
  const lowered = lower(ir, TARGETS.gpui);
  assert.deepEqual(lowered.applied, ['inline-expression-calls', 'drop-unreached-behaviors']);
  assert.ok(lowered.ir.behaviors.length < ir.behaviors.length);
  assert.equal(names(lowered.ir).filter((name) => name === 'chipStyle').length, 1);
  assert.equal(
    lowered.behaviors.get(ir.id).get(lowered.ir.behaviors[0].binding.id).structured,
    undefined
  );
  assert.doesNotThrow(() => validateComponent(lowered.ir));
  // A pass returns new IR; the authored IR stays what the producer made.
  assert.equal(JSON.stringify(ir), snapshot);
  const reference = lower(ir, TARGETS.gpui, { reference: true });
  assert.deepEqual(reference.applied, []);
  assert.equal(reference.ir, ir);

  // A short helper prints at its uses. A long one keeps the name its author gave
  // it, however often it is called.
  const authored = (await produce(t, banner)).ir;
  assert.equal(callsTo(authored, 'banner'), 2);
  const kept = lower(authored, TARGETS.gpui).ir;
  assert.equal(callsTo(kept, 'banner'), 2);
  assert.ok(names(authored).includes('shout'));
  assert.ok(!names(kept).includes('shout'));
});

test('inlining a call chain keeps a computed argument that the chain would repeat', async (t) => {
  const { ir, render } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    function echo(label: string): string { return label + label; }
    function forward(label: string): string { return echo(label); }
    export default definePrototype({ name: 'label', setup(def) {
      const props = def.props.define({ label: { type: 'string', default: 'Hi' } });
      const text = def.derive('text', read => forward(read.get(props.label) + '!'));
      const repeated = def.derive('repeated', read => forward(read.get(props.label)));
      return view => view.el('span', {}, [view.get(text), view.get(repeated)]);
    } });`
  );

  const lowered = lower(ir, TARGETS.react).ir;
  assert.equal(callsTo(lowered, 'forward'), 1);
  assert.ok(!names(lowered).includes('echo'));
  assert.equal(await render('optimized.ts'), '<span>Hi!Hi!HiHi</span>');
});

test('control-flow simplification folds a literal branch and merges the block it leaves behind', async (t) => {
  const { ir } = await produce(t, chip);
  const index = ir.behaviors.findIndex((fn) => fn.binding.name === 'chipStyle');
  const original = ir.behaviors[index];
  const entry = original.blocks.find((block) => block.id === original.entry);
  assert.equal(entry.end.kind, 'branch');
  const forced = {
    ...original,
    blocks: original.blocks.map((block) =>
      block === entry
        ? { ...block, end: { ...entry.end, condition: { kind: 'bool', value: true } } }
        : block
    ),
  };
  const behaviors = ir.behaviors.map((fn, i) => (i === index ? forced : fn));
  const simplified = simplifyControlFlow({ ...ir, behaviors });
  const result = simplified.behaviors[index];
  assert.equal(result.blocks.length, 1);
  assert.equal(result.blocks[0].end.kind, 'return');
  assert.doesNotThrow(() => validateComponent(simplified));
});

test('block-local bindings survive both jump merging and branch structuring', async (t) => {
  const { ir, render } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'label', setup(def) {
      const props = def.props.define({ preferred: { type: 'boolean', default: false } });
      const text = def.derive('text', () => 'unused');
      return view => view.el('span', {}, [view.get(text)]);
    } });`
  );
  const textId = ir.view.children[0].value;
  const original = ir.behaviors.find((fn) => fn.binding.id === textId);
  const source = original.binding.source;
  const binding = (id) => ({ id, name: id, type: 'text', source });
  const local = (id) => ({ kind: 'local', id });
  const text = (value) => ({ kind: 'text', value });
  const letValue = (id, value) => ({ kind: 'let', source, binding: binding(id), value });
  const block = (id, end, instructions = [], params = []) => ({ id, end, instructions, params });
  const ret = (value) => ({ kind: 'return', source, value });
  const withBlocks = (blocks, dependencies = []) => ({
    ...ir,
    behaviors: ir.behaviors.map((fn) =>
      fn === original ? { ...fn, entry: 'entry', dependencies, blocks } : fn
    ),
  });
  const jump = withBlocks([
    block('entry', { kind: 'jump', source, to: { block: 'next', args: [local('label')] } }, [
      letValue('label', text('first')),
    ]),
    block(
      'next',
      ret({ kind: 'binary', op: 'concat', left: local('label#0'), right: local('label') }),
      [letValue('label', text(' second'))],
      [binding('label#0')]
    ),
  ]);
  const preferred = ir.props.find((prop) => prop.name === 'preferred').id;
  const branch = withBlocks(
    [
      block('entry', {
        kind: 'branch',
        source,
        condition: { kind: 'prop', id: preferred },
        yes: { block: 'yes', args: [] },
        no: { block: 'no', args: [] },
      }),
      block('yes', ret(local('label')), [
        letValue('first', text('yes')),
        letValue('label', local('first')),
      ]),
      block('no', ret(local('label')), [
        letValue('second', text('no')),
        letValue('label', local('second')),
      ]),
    ],
    [preferred]
  );
  const cases = [
    ['jump', jump, {}, 'first second'],
    ['yes branch', branch, { preferred: true }, 'yes'],
    ['no branch', branch, { preferred: false }, 'no'],
  ];
  for (const [index, [name, component, props, expected]] of cases.entries()) {
    await t.test(name, async () => {
      assert.doesNotThrow(() => validateComponent(component));
      assert.equal(
        await render(`local-reference-${index}.ts`, { reference: true }, props, component),
        `<span>${expected}</span>`
      );
      assert.equal(
        await render(`local-optimized-${index}.ts`, {}, props, component),
        `<span>${expected}</span>`
      );
    });
  }
  const merged = lower(jump, TARGETS.gpui).ir.behaviors.find((fn) => fn.binding.id === textId);
  assert.equal(merged.blocks.length, 1);
});

test('structuring recovers early returns and a match, and removes copies that only crossed a block', async (t) => {
  const { ir } = await produce(t, toggle);
  const kinds = (statements) => statements.map((item) => item.kind);
  const activate = structureBehavior(ir.behaviors.find((fn) => fn.phase === 'action'));
  assert.deepEqual(activate.joins, []);
  assert.deepEqual(kinds(activate.statements), ['if', 'let', 'if', 'emit']);
  assert.deepEqual(kinds(activate.statements[0].then), ['return']);
  assert.deepEqual(kinds(activate.statements[2].then), ['write']);
  assert.deepEqual(activate.statements[2].else, []);

  const chipIr = (await produce(t, chip)).ir;
  const describe = structureBehavior(chipIr.behaviors.find((fn) => fn.binding.name === 'describe'));
  assert.deepEqual(kinds(describe.statements), ['match']);
  // Arms keep the order of the IR's match, which is canonical and not the author's.
  assert.deepEqual(
    Object.fromEntries(describe.statements[0].cases.map((arm) => [arm.tag, kinds(arm.body)])),
    { idle: ['return'], busy: ['return'] }
  );

  // Falling back to the block form is silent in the output, so it is loud here:
  // every behavior that does not suspend structures, and a suspending one waits
  // for task structuring.
  const forms = ['structured-bodies'];
  for (const component of [ir, chipIr, controlledSelection(), readonlyBadge(), resumedFailure()]) {
    const lowered = lower(component, TARGETS.react, { forms });
    for (const body of [lowered.ir, ...lowered.ir.components]) {
      for (const fn of body.behaviors) {
        const suspends = fn.blocks.some((block) => block.end.kind === 'await');
        const structured = lowered.behaviors.get(body.id).get(fn.binding.id).structured;
        assert.equal(structured === undefined, suspends, `${component.name} ${fn.binding.name}`);
      }
    }
  }
});

test('optimized React output renders like the reference lowering and reads as structured source', async (t) => {
  const component = await produce(t, chip);
  const inputs = [
    {},
    { label: 'Ada', tone: 'online' },
    { label: '', tone: 'away', fallback: 'Nobody' },
    { label: '新🙂', tone: 'unknown' },
  ];
  for (const [index, props] of inputs.entries()) {
    const reference = await component.render(`reference-${index}.ts`, { reference: true }, props);
    const optimized = await component.render(`optimized-${index}.ts`, {}, props);
    assert.equal(optimized, reference);
  }
  const labeled = /^\s*[\w$]+:\s*\{$/m;
  const reference = emitReact(component.ir, { reference: true });
  const optimized = emitReact(component.ir);
  assert.match(reference, labeled);
  assert.doesNotMatch(optimized, labeled);
  assert.match(optimized, /if \(tone(_\d+)? === "online"\) \{/);
  const declared = (source) => source.match(/^function /gm).length;
  assert.ok(declared(optimized) < declared(reference));

  const toggled = await produce(t, toggle);
  const presences = [
    {},
    { defaultActive: true },
    { active: true },
    { active: false, defaultActive: true },
  ];
  for (const [index, props] of presences.entries()) {
    assert.equal(
      await toggled.render(`toggle-optimized-${index}.ts`, {}, props),
      await toggled.render(`toggle-reference-${index}.ts`, { reference: true }, props)
    );
  }
});

test('analysis reports what a behavior does through the helpers it calls', () => {
  const ir = controlledSelection();
  const facts = analyzeBody(ir);
  const of = (name) => facts.behaviors.get(name);
  // `activate` only branches and invokes `update`, which writes and emits.
  assert.deepEqual([...of('activate').calls].sort(), ['locked', 'update']);
  assert.equal(of('activate').writes, true);
  assert.equal(of('activate').emits, true);
  assert.equal(of('activate').schedulesTasks, false);
  // Its own reads come first, then those of its callees.
  assert.deepEqual([...of('activate').reads], ['candidate', 'disabled', 'controlled', 'editCount']);
  // A pure chain reads what its callees read and touches no input it does not use.
  assert.deepEqual([...of('label').reads], ['controlled', 'accepted', 'chosen', 'capturedPrefix']);
  assert.equal(of('label').writes, false);
  assert.equal(of('locked').touchesFields, false);
  assert.deepEqual([...facts.written].sort(), ['chosen', 'editCount']);
  assert.deepEqual([...facts.emitted], ['requested']);

  // A task is reached once something starts it, and only then.
  const tasks = resumedFailure();
  const started = analyzeBody(tasks);
  assert.ok(started.behaviors.has(tasks.tasks[0].fn));
  const idle = analyzeBody({ ...tasks, actions: [], created: [] });
  assert.ok(!idle.behaviors.has(tasks.tasks[0].fn));
});

test('a segment settles its writes and its effect at compile time, or says why it cannot', () => {
  const kinds = (list) =>
    list.map((item) =>
      item.kind === 'if' ? ['if', kinds(item.then), kinds(item.else)] : item.kind
    );
  const resolve = (ir) => {
    const lowered = lower(ir, TARGETS.react, { forms: ['resolved-segments'] });
    return (name) => lowered.segments.get(ir.id).get(name);
  };
  const ledger = resolve(settledLedger());

  // A failure can follow both writes, so they stay in working copies until the
  // path that succeeds publishes them together, before its effect.
  const apply = ledger('apply').segment;
  assert.deepEqual(apply.staged, ['value', 'count']);
  assert.deepEqual(kinds(apply.statements), [
    'stage',
    'stage',
    ['if', ['commit', 'emit'], []],
    'fail',
  ]);
  assert.deepEqual(apply.statements[2].then[0].fields, ['value', 'count']);

  // Nothing can fail after these writes, so each publishes where it stands. The
  // helper shares the segment, so its statements join the caller's.
  const bump = ledger('bump').segment;
  assert.deepEqual(bump.staged, []);
  assert.deepEqual(kinds(bump.statements), ['let', 'publish', 'publish', 'emit']);

  // A write that only a failure follows is never published, so it is not there.
  assert.deepEqual(kinds(ledger('reset').segment.statements), ['fail']);
  assert.deepEqual(kinds(ledger('silent').segment.statements), ['publish']);
  assert.deepEqual(kinds(ledger('guarded').segment.statements), [
    ['if', ['return'], []],
    'publish',
    'emit',
  ]);

  // An effect a write follows is deferred: it waits for the commit at the exit.
  const reshaped = (instructions) => {
    const ir = settledLedger();
    const behaviors = ir.behaviors.map((fn) =>
      fn.binding.id === 'silent'
        ? {
            ...fn,
            blocks: [{ ...fn.blocks[0], instructions: instructions(fn.blocks[0].instructions[0]) }],
          }
        : fn
    );
    return resolve({ ...ir, behaviors })('silent');
  };
  const source = settledLedger().source;
  const emit = { kind: 'emit', target: 'changed', value: { kind: 'text', value: 'x' }, source };
  const followingWrite = reshaped((write) => [emit, write]);
  assert.equal(followingWrite.kind, 'ordered-effects');
  assert.deepEqual(kinds(followingWrite.segment.statements), ['stage', 'post-commit']);
  assert.deepEqual(followingWrite.segment.statements[1].effects, [emit]);
  const tasks = resumedFailure();
  const begin = resolve(tasks)(tasks.actions[0].fn);
  assert.equal(begin.kind, 'ordered-effects');
  assert.deepEqual(
    begin.segment.statements.at(-1).effects.map((effect) => effect.kind),
    ['start']
  );
});

test('a host that notifies inside a write gets publication cells and one publication per path', async (t) => {
  const { ir } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'publication-cells', setup(def) {
      const low = def.state.define<number>('low', { initialize: () => 0 });
      const high = def.state.define<number>('high', { initialize: () => 0 });
      const lone = def.state.define<number>('lone', { initialize: () => 0 });
      const hidden = def.state.define<number>('hidden', { initialize: () => 0 });
      const span = def.derive('span', read => read.get(high) + read.get(low));
      const widen = def.action('widen', run => {
        run.set(low, 1);
        run.set(hidden, 2);
        run.set(high, 3);
      });
      const settle = def.action('settle', run => {
        run.set(lone, run.get(lone) + 1);
        run.set(lone, run.get(lone) + 1);
      });
      const touch = def.action('touch', run => {
        run.set(lone, 4);
        run.set(hidden, 5);
      });
      def.expose.state('span', span);
      def.expose.state('lone', lone);
      def.expose.action('widen', widen);
      def.expose.action('settle', settle);
      def.expose.action('touch', touch);
      return view => view.el('span', {}, ['publication cells']);
    } });`
  );
  const name = (id) => ir.fields.find((field) => field.binding.id === id).binding.name;
  const staged = (lowered, action) => {
    const { fn } = ir.actions.find((candidate) => candidate.name === action);
    return lowered.segments.get(ir.id).get(fn).segment.staged.map(name);
  };
  for (const target of [TARGETS.vue3, TARGETS.vue2]) {
    const lowered = lower(ir, target, { forms: ['resolved-segments'] });
    // One action writes both fields the projection reads through its derivation.
    // No projection reads `hidden`, and no segment writes `lone` beside another.
    assert.deepEqual(
      lowered.cells.get(ir.id).map((cell) => cell.map(name)),
      [['low', 'high']]
    );
    // Published in place, the second write would show a state nothing committed.
    assert.deepEqual(staged(lowered, 'widen'), ['low', 'hidden', 'high']);
    assert.deepEqual(staged(lowered, 'settle'), ['lone']);
    assert.deepEqual(staged(lowered, 'touch'), []);
  }
  // A host that defers its observers has nothing to group and nothing more to stage.
  for (const target of [TARGETS.react, TARGETS['web-components'], TARGETS.gpui, PROBES.flutter]) {
    const lowered = lower(ir, target, { forms: ['resolved-segments'] });
    assert.equal(lowered.cells.size, 0, target.name);
    for (const action of ['widen', 'settle', 'touch'])
      assert.deepEqual(staged(lowered, action), [], target.name);
  }
});

test('terminal signal groups retain their payloads and commit only on the successful path', () => {
  const ledger = settledLedger();
  const behaviors = ledger.behaviors.map((fn) => {
    if (fn.binding.id !== 'apply') return fn;
    const blocks = fn.blocks.map((block) => ({
      ...block,
      instructions: block.instructions.flatMap((instruction) =>
        instruction.kind === 'emit'
          ? [instruction, { ...instruction, value: { kind: 'text', value: 'second' } }]
          : [instruction]
      ),
    }));
    return { ...fn, blocks };
  });
  const source = { ...ledger, behaviors };
  const lowered = lower(source, TARGETS.vue3, { forms: ['resolved-segments'] });
  const resolution = lowered.segments.get(source.id).get('apply');
  assert.equal(resolution.kind, 'ordered-effects');
  assert.equal(resolution.taskEffects, false);
  assert.deepEqual(resolution.segment.staged, ['value', 'count']);
  const [valueWrite, countWrite, success, failure] = resolution.segment.statements;
  assert.deepEqual(
    [valueWrite.kind, countWrite.kind, success.kind, failure.kind],
    ['stage', 'stage', 'if', 'fail']
  );
  const [group] = success.then;
  assert.equal(group.kind, 'post-commit');
  assert.deepEqual(group.fields, ['value', 'count']);
  assert.deepEqual(
    group.effects.map((effect) => effect.kind),
    ['emit', 'emit']
  );
  assert.deepEqual(group.effects[1].value, { kind: 'text', value: 'second' });
  assert.deepEqual(success.else, []);
  for (const emit of [emitVue2, emitVue3, emitWebComponents, emitReact, emitFlutter]) {
    const generated = emit(source);
    assert.match(generated, /return sendSignals\(/);
    assert.doesNotMatch(generated, /FieldDraft|SignalQueue/);
  }
  assert.throws(
    () => emitQtQuick(source),
    (error) =>
      error.category === 'backend-missing' && /ordered post-commit effects/.test(error.message)
  );
});

test('an early return between two effects delivers the effects its path holds', async (t) => {
  const { ir } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'split-delivery', setup(def) {
      const props = def.props.define({ stop: { type: 'boolean', default: false } });
      const first = def.expose.event<string>('first');
      const second = def.expose.event<string>('second');
      const publish = def.action('publish', run => {
        run.emit(first, 'first');
        if (run.get(props.stop)) return;
        run.emit(second, 'second');
      });
      def.expose.action('publish', publish);
      return view => view.el('span', {}, ['split delivery']);
    } });`
  );
  const lowered = lower(ir, TARGETS.vue3, { forms: ['resolved-segments'] });
  const plan = lowered.segments.get(ir.id).get(ir.actions[0].fn);
  assert.equal(plan.kind, 'ordered-effects');
  const [early, late] = plan.segment.statements;
  const delivered = (exit) => exit.effects.map((effect) => effect.value.value);
  assert.deepEqual(delivered(early.then[0]), ['first']);
  assert.deepEqual(delivered(late), ['first', 'second']);
});

test('native signal payloads retain bindings used only in a prepared batch', async (t) => {
  const { ir } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'captured-delivery', setup(def) {
      const props = def.props.define({ text: { type: 'string', optional: true } });
      const first = def.expose.event<string>('first');
      const second = def.expose.event<string>('second');
      const publish = def.action('publish', run => {
        const current = run.get(props.text);
        if (current.kind === 'present') {
          run.emit(first, 'ready');
          run.emit(second, current.value);
        }
      });
      def.expose.action('publish', publish);
      return view => view.el('span', {}, ['captured delivery']);
    } });`
  );
  for (const emit of [emitVue2, emitVue3, emitWebComponents]) {
    const printed = emit(ir).replace(/^\s*\/\/.*\n/gm, '');
    assert.match(
      printed,
      /const (\w+) = \w+\.value;\n\s+const \w+ = "ready";\n\s+const \w+ = \1;\n\s+return sendSignals\(/
    );
  }
});

test('the authored Transition publishes before ordered task starts and cancellations', () => {
  const source = authoredTransitionSource();
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  const ir = source.component;
  const lowered = lower(ir, TARGETS.vue3, { forms: ['resolved-segments'] });
  const resolution = (name) =>
    lowered.segments
      .get(ir.id)
      .get(ir.behaviors.find((fn) => fn.phase === 'action' && fn.binding.name === name).binding.id);
  const generation = ir.fields.find((field) => field.binding.name === 'generation').binding.id;
  const phase = ir.fields.find((field) => field.binding.name === 'phase').binding.id;
  for (const [name, target, direction, fields] of [
    ['bootstrap', 'beforeEnter', 'enter', []],
    ['enter', 'beforeEnter', 'enter', [generation, phase]],
    ['leave', 'beforeLeave', 'leave', [generation, phase]],
  ]) {
    const plan = resolution(name);
    assert.equal(plan.kind, 'ordered-effects');
    assert.equal(plan.taskEffects, true);
    const group = plan.segment.statements.at(-1);
    assert.equal(group.kind, 'post-commit');
    assert.deepEqual(group.fields, fields);
    const [signal, task] = group.effects;
    assert.equal(signal.kind, 'emit');
    assert.equal(signal.target, ir.signals.find((binding) => binding.name === target).id);
    assert.equal(task.kind, 'start');
    assert.equal(task.task, ir.tasks[0].fn);
    assert.deepEqual(task.args, [signal.value.fields[0].value, { kind: 'text', value: direction }]);
  }
  const complete = resolution('complete');
  assert.equal(complete.kind, 'ordered-effects');
  assert.equal(complete.taskEffects, true);
  assert.deepEqual(complete.segment.staged, [phase]);
  const completionGroups = (statements) =>
    statements.flatMap((statement, index) => {
      if (statement.kind === 'if') {
        return [...completionGroups(statement.then), ...completionGroups(statement.else)];
      }
      return statement.kind === 'post-commit' ? [[statements[index - 1], statement]] : [];
    });
  const groups = completionGroups(complete.segment.statements);
  assert.equal(groups.length, 2);
  const completions = [
    ['entered', 'afterEnter'],
    ['closed', 'afterLeave'],
  ];
  for (const [index, [write, group]] of groups.entries()) {
    const [phaseValue, event] = completions[index];
    assert.equal(write.kind, 'stage');
    assert.equal(write.target, phase);
    assert.deepEqual(write.value, { kind: 'text', value: phaseValue });
    assert.deepEqual(group.fields, [phase]);
    assert.deepEqual(
      group.effects.map((effect) => effect.kind),
      ['cancel', 'emit']
    );
    assert.equal(group.effects[0].task, ir.tasks[0].fn);
    assert.equal(group.effects[1].target, ir.signals.find((binding) => binding.name === event).id);
  }
  assert.throws(
    () => emitWebComponents(ir),
    (error) =>
      error.category === 'extern-unbound' && /fixture\.transition-timer/.test(error.message)
  );
  const emitted = emitWebComponents(ir, {
    bindings: {
      'fixture.transition-timer': { module: './transition-timer', export: 'waitTransitionTimer' },
    },
  });
  const { statements } = ts.createSourceFile('transition.ts', emitted, ts.ScriptTarget.ES2022);
  const timerImport = statements.find(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === './transition-timer'
  );
  const names = timerImport?.importClause?.namedBindings;
  assert.ok(names && ts.isNamedImports(names));
  assert.deepEqual(
    names.elements.map(({ name, propertyName }) => (propertyName ?? name).text),
    ['waitTransitionTimer']
  );
});

test('effects deferred in presence and match arms and a task start keep their operands', async (t) => {
  const { ir } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    type Phase = { kind: 'idle' } | { kind: 'busy'; label: string };
    export default definePrototype({ name: 'deferred-arms', setup(def) {
      const props = def.props.define({ text: { type: 'string', optional: true } });
      const phase = def.state.define<Phase>('phase', { initialize: () => ({ kind: 'idle' }) });
      const label = def.state.define<string>('label', { initialize: () => 'first' });
      const seen = def.expose.event<string>('seen');
      const check = def.task<[id: string], void>('check', { policy: 'latest' }, async (task, id) => {});
      const step = def.action('step', run => {
        const current = run.get(props.text);
        if (current.kind === 'present') run.emit(seen, current.value);
        const now = run.get(phase);
        switch (now.kind) {
          case 'idle': run.emit(seen, 'idle'); break;
          case 'busy': run.emit(seen, now.label); break;
        }
        run.start(check, run.get(label));
        run.set(label, 'second');
        run.set(phase, { kind: 'busy', label: run.get(label) });
      });
      def.expose.action('step', step);
      return view => view.el('span', {}, ['deferred arms']);
    } });`
  );
  const lowered = lower(ir, TARGETS.vue3, { forms: ['resolved-segments'] });
  const plan = lowered.segments.get(ir.id).get(ir.actions[0].fn);
  assert.equal(plan.kind, 'ordered-effects', plan.reason);
  // Every exit publishes both fields, then delivers what its path held, in order.
  const exits = [];
  const walk = (list) => {
    for (const item of list) {
      if (item.kind === 'post-commit') exits.push(item);
      if (item.kind === 'if') (walk(item.then), walk(item.else));
      if (item.kind === 'presence') (walk(item.present), walk(item.omitted));
      if (item.kind === 'match') item.cases.forEach((arm) => walk(arm.body));
    }
  };
  walk(plan.segment.statements);
  assert.equal(exits.length, 4);
  for (const exit of exits) {
    assert.equal(exit.fields.length, 2);
    assert.deepEqual(exit.effects.at(-1).kind, 'start');
  }
  assert.deepEqual(exits.map((exit) => exit.effects.map((effect) => effect.kind)).sort(), [
    ['emit', 'emit', 'start'],
    ['emit', 'emit', 'start'],
    ['emit', 'start'],
    ['emit', 'start'],
  ]);
  // The task argument is captured before the write to the field it reads.
  const printed = emitVue3(ir).replace(/^\s*\/\/.*\n/gm, '');
  assert.match(printed, /const (argument\w*) = label;\n\s+label = "second";/);

  const vm = constructVue2(ir, { propsData: { text: 'given' } });
  t.after(() => vm.$destroy());
  const log = [];
  // Vue 2 boxes a field only where its printer needs a stable cell.
  const label = () => (typeof vm.$data.label === 'string' ? vm.$data.label : vm.$data.label.value);
  vm.$on('seen', (value) => log.push([value, label()]));
  vm.step();
  vm.step();
  assert.deepEqual(log, [
    ['given', 'second'],
    ['idle', 'second'],
    ['given', 'second'],
    ['second', 'second'],
  ]);
});

test('deferring effects past many branches is blocked instead of copying without bound', async (t) => {
  const branches = (count) =>
    Array.from(
      { length: count },
      (_, index) => `if (run.get(props.flag)) run.emit(seen, ${index}); run.set(count, ${index});`
    ).join('\n');
  const plan = async (count) => {
    const { ir } = await produce(
      t,
      `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'many-branches', setup(def) {
        const props = def.props.define({ flag: { type: 'boolean', default: false } });
        const count = def.state.define<number>('count', { initialize: () => 0 });
        const seen = def.expose.event<number>('seen');
        const step = def.action('step', run => { ${branches(count)} });
        def.expose.action('step', step);
        return view => view.el('span', {}, ['many branches']);
      } });`
    );
    return lower(ir, TARGETS.vue3, { forms: ['resolved-segments'] })
      .segments.get(ir.id)
      .get(ir.actions[0].fn);
  };
  const few = await plan(2);
  assert.equal(few.kind, 'ordered-effects', few.reason);
  const many = await plan(24);
  assert.deepEqual(
    [many.kind, many.reason],
    ['blocked', 'deferring its effects would copy too much of the segment']
  );
});

test('a deferred signal keeps its payload and is delivered after the writes that follow it', async (t) => {
  const { ir } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'signal-before-write', setup(def) {
      const props = def.props.define({ stop: { type: 'boolean', default: false } });
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const observed = def.expose.event<number>('observed');
      const done = def.expose.event<number>('done');
      const update = def.action('update', run => {
        run.emit(observed, run.get(count));
        run.set(count, run.get(count) + 1);
        if (run.get(props.stop)) return;
        run.emit(done, run.get(count));
        run.set(count, run.get(count) + 1);
      });
      def.expose.action('update', update);
      return view => view.el('span', {}, ['signal before write']);
    } });`
  );
  const lowered = lower(ir, TARGETS.vue3, { forms: ['resolved-segments'] });
  assert.equal(lowered.segments.get(ir.id).get(ir.actions[0].fn).kind, 'ordered-effects');
  // A listener sees the payload from where its signal stands and every write of the segment.
  const vm = constructVue2(ir);
  t.after(() => vm.$destroy());
  const log = [];
  // Vue 2 holds a state field in a box, so a read inside a listener sees what was committed.
  const count = () => vm.$data.count.value;
  vm.$on('observed', (value) => log.push(['observed', value, count()]));
  vm.$on('done', (value) => log.push(['done', value, count()]));
  vm.update();
  assert.deepEqual(log, [
    ['observed', 0, 2],
    ['done', 1, 2],
  ]);
  log.length = 0;
  vm.stop = true;
  vm.update();
  assert.deepEqual(log, [['observed', 2, 3]]);
});

test('shipped strings name components and bindings, not source positions', () => {
  const bindings = { 'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' } };
  const panel = authoredSource(
    'context-owned-async-tabs.proto.ts.txt',
    'AsyncTabPanel',
    'AsyncTabPanel'
  );
  for (const emit of [emitReact, emitVue2, emitVue3, emitWebComponents]) {
    const printed = emit(panel.component, { bindings });
    const strings = [];
    const visit = (node) => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        strings.push(node.text);
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile('panel.ts', printed, ts.ScriptTarget.Latest, true));
    assert.deepEqual(
      strings.filter((text) => /:\d+-\d+/.test(text)),
      [],
      emit.name
    );
    assert.ok(strings.includes('authoring.load-tab result'), emit.name);
  }
});

test('every target realizes every capability and explains what its host lacks', () => {
  // A probe host is described by the same rule as a target.
  for (const target of [...Object.values(TARGETS), ...Object.values(PROBES)]) {
    assert.deepEqual(
      Object.keys(target.realizations).sort(),
      [...CAPABILITIES].sort(),
      target.name
    );
    for (const [capability, realization] of Object.entries(target.realizations)) {
      assert.ok(realization.mechanism, `${target.name} ${capability}`);
      assert.equal(
        realization.kind === 'native',
        realization.reason === undefined,
        `${target.name} ${capability} must give a reason exactly when it is not native`
      );
    }
  }
  assert.equal(TARGETS.gpui.language.memory, 'ownership');
  assert.equal(TARGETS.vue3.framework.update, 'push');
});

test('a signal takes the event spelling of its host, and two signals cannot share one', () => {
  const named = (...names) => {
    const ledger = settledLedger();
    const [changed] = ledger.signals;
    const signals = names.map((name, index) => ({
      ...changed,
      id: index ? `extra_${index}` : changed.id,
      name,
    }));
    return { ...ledger, signals };
  };
  // The description says how a host spells an event; a printer does not decide it.
  const one = named('valueChanged');
  assert.match(emitVue3(one), /\$emit\("valueChanged"/);
  assert.match(emitVue2(one), /\$emit\("value-changed"/);
  assert.match(emitWebComponents(one), /new CustomEvent\("valueChanged"/);
  assert.match(emitWebComponents(named('valuechanged')), /new CustomEvent\("valuechanged"/);
  assert.doesNotThrow(() => emitWebComponents(named('valueChanged', 'valuechanged')));
  assert.throws(
    () => emitVue2(named('valueChanged', 'value-changed')),
    (error) => error.code === 'host-name' && /event name "value-changed"/.test(error.message)
  );
});

test('Vue prop diagnostics use the spelling that the host actually reads', async (t) => {
  const component = (props) => `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'panel', setup(def) {
      def.props.define(${props});
      return view => view.el('span', {}, []);
    } });
  `;
  const duplicate = await produce(
    t,
    component(`{ 'visible-label': { type: 'string' }, visibleLabel: { type: 'string' } }`)
  );
  for (const emit of [emitVue2, emitVue3]) {
    assert.throws(
      () => emit(duplicate.ir),
      (error) =>
        error.code === 'host-name' &&
        error.source.file.endsWith('entry.ts') &&
        error.bindings.length === 2
    );
  }

  const reserved = await produce(t, component(`{ '$label': { type: 'string' } }`));
  assert.throws(
    () => emitVue3(reserved.ir),
    (error) =>
      error.code === 'host-name' &&
      error.source.file.endsWith('entry.ts') &&
      /\$label/.test(error.message)
  );
  assert.doesNotThrow(() => emitVue2(reserved.ir));

  const hook = await produce(t, component(`{ 'on-vnode-mounted': { type: 'string' } }`));
  assert.throws(() => emitVue3(hook.ir), {
    code: 'host-name',
    source: hook.ir.props[0].source,
  });

  const unstable = await produce(t, component(`{ 'visible--label': { type: 'string' } }`));
  for (const emit of [emitVue2, emitVue3]) {
    assert.throws(() => emit(unstable.ir), {
      code: 'host-name',
      source: unstable.ir.props[0].source,
    });
  }
});

function constructVue2(ir, options) {
  const { outputText } = ts.transpileModule(emitVue2(ir), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === 'vue' ? Vue2 : require(name)),
    module,
    module.exports
  );
  return new module.exports.Panel(options);
}

test('Vue 2 keeps distinct text keys in its native child lookup', async (t) => {
  const badge = await readFile(
    new URL('../../../internal/compiler/examples/readonly-badge.proto.ts.txt', import.meta.url),
    'utf8'
  );
  const child = badge.replace(
    'export default definePrototype',
    'export const ChildBadge = definePrototype'
  );
  const { ir } = await produce(
    t,
    `${child}
    export default definePrototype({ name: 'keyed-badges', setup(def) {
      const props = def.props.define({
        first: { type: 'string', default: '__proto__' },
        second: { type: 'string', default: ':__proto__' },
      });
      return view => view.el('div', {}, [
        view.child(ChildBadge, { key: view.get(props.first), props: { label: view.get(props.first) } }),
        view.child(ChildBadge, { key: view.get(props.second), props: { label: view.get(props.second) } }),
      ]);
    } });
  `
  );
  const vm = constructVue2(ir);
  t.after(() => vm.$destroy());
  const read = () => vm._render().children.map((vnode) => vnode.key);
  const initial = read();
  const index = {};
  initial.forEach((key, position) => {
    index[key] = position;
  });
  assert.deepEqual(
    initial.map((key) => index[key]),
    [0, 1]
  );
  vm.first = ':__proto__';
  vm.second = '__proto__';
  assert.deepEqual(read(), [initial[1], initial[0]]);
});

test('Vue 2 forwards a normalized child input through its native VNode', async (t) => {
  const badge = await readFile(
    new URL('../../../internal/compiler/examples/readonly-badge.proto.ts.txt', import.meta.url),
    'utf8'
  );
  const child = badge
    .replace('export default definePrototype', 'export const ChildBadge = definePrototype')
    .replace(
      "label: { type: 'string', default: '' }",
      "'label-1': { type: 'string', default: 'fallback' }"
    )
    .replace(/\bprops\.label\b/g, "props['label-1']");
  const { ir } = await produce(
    t,
    `${child}
    export default definePrototype({ name: 'nested-badge', setup(def) {
      const props = def.props.define({ text: { type: 'string', default: 'initial' } });
      return view => view.el('div', {}, [
        view.child(ChildBadge, { key: 'badge', props: { 'label-1': view.get(props.text) } }),
      ]);
    } });
  `
  );
  const vm = constructVue2(ir, { propsData: { text: 'initial' } });
  t.after(() => vm.$destroy());
  const read = () => vm._render().children[0].componentOptions.propsData.label1;
  assert.equal(read(), 'initial');
  vm.text = 'changed';
  assert.equal(read(), 'changed');
});

test('Vue 2 action aliases stay on the handle without replacing native events', async (t) => {
  for (const alias of ['shadow', '$emit']) {
    await t.test(alias, async (t) => {
      const { ir } = await produce(
        t,
        `
        import { definePrototype } from '@proto.ui/core/authoring';
        export default definePrototype({ name: 'panel', setup(def) {
          const shadowed = def.state.define<boolean>('shadowed', { initialize: () => false });
          const normal = def.state.define<boolean>('normal', { initialize: () => false });
          const requested = def.expose.event<string>('requested');
          const trap = def.action('trap', run => { run.set(shadowed, true); });
          const ordinary = def.action('ordinary', run => { run.set(normal, true); });
          const publish = def.action('publish', run => { run.emit(requested, 'native request'); });
          def.expose.action(${JSON.stringify(alias)}, trap);
          def.expose.action('member_$emit', ordinary);
          def.expose.action('publish', publish);
          def.expose.state('shadowed', shadowed);
          def.expose.state('normal', normal);
          return view => view.el('span', {}, []);
        } });
      `
      );
      assert.equal(Vue2.version, '2.6.14');
      const vm = constructVue2(ir);
      t.after(() => vm.$destroy());
      const events = [];
      vm.$on('requested', (value) => events.push(value));
      assert.equal(vm.handle.publish().status, 'committed');
      assert.deepEqual(events, ['native request']);
      assert.equal(vm.$emit, Vue2.prototype.$emit);
      assert.equal(vm.handle.shadowed, false);
      assert.equal(vm.member_$emit().status, 'committed');
      assert.equal(vm.handle.normal, true);
      assert.equal(vm.handle[alias]().status, 'committed');
      assert.equal(vm.handle.shadowed, true);
    });
  }
});

test('Vue 2 proxies reserved state names and runs a hidden creation action without taking its native name', async (t) => {
  const { ir } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'panel', setup(def) {
      const ready = def.state.define<boolean>('_watchers', { initialize: () => false });
      const count = def.state.define<number>('$count', { initialize: () => 0 });
      const label = def.state.define<string>('constructor', { initialize: () => 'ready' });
      const created = def.action('$off', run => {
        run.set(ready, true);
        run.set(count, 1);
      });
      def.lifecycle.onCreated(created);
      def.expose.state('ready', ready);
      def.expose.state('count', count);
      def.expose.state('label', label);
      return view => view.el('span', {}, []);
    } });
  `
  );
  const vm = constructVue2(ir);
  t.after(() => vm.$destroy());
  assert.equal(vm.$off, Vue2.prototype.$off);
  assert.equal(vm.constructor, Object.getPrototypeOf(vm).constructor);
  assert.equal(vm.handle.ready, false);
  assert.equal(vm.handle.count, 0);
  assert.equal(vm.handle.label, 'ready');
  vm.$mount();
  assert.equal(vm.handle.ready, true);
  assert.equal(vm.handle.count, 1);
});

test('Vue 2 refuses props that would replace native instance members', async (t) => {
  const protectedNames = ['$emit', '_data', '$destroy', '-_data'];
  for (const name of [...protectedNames, 'text', '$name', '_name', 'some-prop']) {
    await t.test(name, async (t) => {
      const prop = JSON.stringify(name);
      const { ir } = await produce(
        t,
        `
        import { definePrototype } from '@proto.ui/core/authoring';
        export default definePrototype({ name: 'panel', setup(def) {
          const props = def.props.define({ ${prop}: { type: 'string', default: 'authored default' } });
          const state = def.state.define<string>('someProp', { initialize: () => 'own state' });
          const requested = def.expose.event<string>('requested');
          const publish = def.action('publish', run => { run.emit(requested, run.get(props[${prop}])); });
          def.expose.action('publish', publish);
          def.expose.state('input', props[${prop}]);
          def.expose.state('state', state);
          return view => view.el('span', {}, []);
        } });
      `
      );
      const [binding] = ir.props;
      assert.equal(binding.name, name);
      if (protectedNames.includes(name)) {
        assert.throws(() => emitVue2(ir), {
          code: 'host-name',
          category: 'backend-missing',
          source: binding.source,
          bindings: [binding.id],
        });
        return;
      }
      const hostName = name === 'some-prop' ? 'someProp' : name;
      const vm = constructVue2(ir, { propsData: { [hostName]: 'consumer input' } });
      t.after(() => vm.$destroy());
      const signals = [];
      vm.$on('requested', (value) => signals.push(value));
      assert.equal(vm.handle.input, 'consumer input');
      assert.equal(vm.handle.state, 'own state');
      assert.equal(vm.handle.publish().status, 'committed');
      assert.deepEqual(signals, ['consumer input']);
    });
  }
});

test('target descriptions classify carrier handle isolation across all hosts and probes', () => {
  assert.equal(TARGETS.react.framework.handle, 'exposed');
  assert.equal(TARGETS.vue3.framework.handle, 'exposed');
  assert.equal(TARGETS.gpui.framework.handle, 'exposed');
  assert.equal(TARGETS.vue2.framework.handle, 'carrier-handle');
  assert.equal(PROBES.flutter.framework.handle, 'carrier-handle');
  assert.equal(TARGETS['web-components'].framework.handle, 'carrier');
  assert.equal(PROBES['qt-quick'].framework.handle, 'carrier');
});

test('Vue 2 isolates public actions on instance.handle even when named after a prop, appearance or handle', async (t) => {
  const { ir } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'panel', setup(def) {
      const props = def.props.define({ open: { type: 'boolean', default: false } });
      const calls = def.state.define<number>('calls', { initialize: () => 0 });
      const openAction = def.action('open', run => { run.set(calls, run.get(calls) + 1); });
      const handleAction = def.action('handle', run => { run.set(calls, run.get(calls) + 10); });
      const appearanceAction = def.action('appearance', run => { run.set(calls, run.get(calls) + 100); });
      def.expose.state('isOpen', props.open);
      def.expose.state('calls', calls);
      def.expose.action('open', openAction);
      def.expose.action('handle', handleAction);
      def.expose.action('appearance', appearanceAction);
      return view => view.el('span', {}, []);
    } });
  `
  );
  const vm = constructVue2(ir, { propsData: { open: true } });
  t.after(() => vm.$destroy());
  assert.equal(vm.open, true);
  assert.equal(vm.handle.isOpen, true);
  assert.equal(vm.handle.calls, 0);
  assert.equal(vm.handle.open().status, 'committed');
  assert.equal(vm.handle.handle().status, 'committed');
  assert.equal(vm.handle.appearance().status, 'committed');
  assert.equal(vm.open, true);
  assert.equal(vm.handle.calls, 111);
});

test('controlled prop-signal pairs validate in IR and print v-model / model realizations on Vue 3 and Vue 2', async (t) => {
  const { ir } = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'switch', setup(def) {
      const props = def.props.define({
        active: { type: 'boolean', optional: true, controlMode: 'fixed-instance' },
        defaultActive: { type: 'boolean', default: false },
      });
      const local = def.state.define<boolean>('local', { initialize: read => read.get(props.defaultActive) });
      const current = def.derive('active', read => {
        const input = read.get(props.active);
        return input.kind === 'present' ? input.value : read.get(local);
      });
      const change = def.expose.event<boolean>('activeChange');
      const toggle = def.action('activate', run => {
        const next = !run.get(current);
        if (run.get(props.active).kind === 'omitted') run.set(local, next);
        run.emit(change, next);
      });
      def.expose.controlled(props.active, change);
      def.expose.state('active', current);
      def.expose.action('activate', toggle);
      return view => view.el('button', {}, [view.get(current) ? 'On' : 'Off']);
    } });
  `
  );
  assert.equal(ir.controlled?.length, 1);
  assert.equal(ir.controlled[0].prop, ir.props.find((p) => p.name === 'active').id);
  assert.equal(ir.controlled[0].signal, ir.signals[0].id);

  // Vue 3 emits both the declared request event and `update:active` for `v-model:active`.
  const vue3Code = emitVue3(ir);
  assert.match(vue3Code, /activeChange: \(_value: boolean\) => true/);
  assert.match(vue3Code, /"update:active": \(_value: boolean\) => true/);
  assert.match(vue3Code, /\$emit\("activeChange", value\)/);
  assert.match(vue3Code, /\$emit\("update:active", value\)/);

  // Vue 2 emits `model: { prop: "active", event: "active-change" }` and binds native VNode `model`.
  const vue2Code = emitVue2(ir);
  assert.match(vue2Code, /model: \{\s*prop: "active",\s*event: "active-change"\s*\}/);

  let ownerAccepts = false;
  const requests = [];
  const Switch = constructVue2Component(vue2Code);
  const child = new Switch({ propsData: { active: false } });
  t.after(() => child.$destroy());
  const root = new Vue2({
    data: () => ({ active: false }),
    render(h) {
      return h(Switch, {
        model: {
          value: this.active,
          callback: (next) => {
            requests.push([next, child.handle.active]);
            if (ownerAccepts) this.active = next;
          },
          expression: 'active',
        },
      });
    },
  });
  t.after(() => root.$destroy());
  // Vue 2's `transformModel` maps `model` onto the declared prop and event on the VNode.
  const vnode = root._render();
  assert.equal(vnode.componentOptions.propsData.active, false);
  assert.equal(typeof vnode.componentOptions.listeners['active-change'], 'function');
  child.$on('active-change', vnode.componentOptions.listeners['active-change']);
  assert.equal(child.handle.active, false);
  assert.equal(child.handle.activate().status, 'committed');
  assert.deepEqual(requests, [[true, false]]);
  assert.equal(child.handle.active, false);
  ownerAccepts = true;
  assert.equal(child.handle.activate().status, 'committed');
  assert.equal(root.active, true);
  assert.equal(root._render().componentOptions.propsData.active, true);

  // The GPUI Rust wire decoder and checker accept and validate `controlled` pairs too.
  const gpuiRust = await emitGpui(ir);
  assert.match(gpuiRust, /pub struct Panel/);

  // IR validation rejects empty `controlled`, non-presence props, payload mismatches and duplicates.
  assert.throws(
    () => validateComponent({ ...ir, controlled: [] }),
    /Omit controlled when a component has none/
  );
  const defaultProp = ir.props.find((p) => p.name === 'defaultActive').id;
  assert.throws(
    () => validateComponent({ ...ir, controlled: [{ ...ir.controlled[0], prop: defaultProp }] }),
    /optional presence input/
  );
  assert.throws(
    () => validateComponent({ ...ir, controlled: [ir.controlled[0], ir.controlled[0]] }),
    /already paired/
  );

  // Vue 3 supports multiple controlled pairs (`v-model:open` and `v-model:value`), while Vue 2's single `model` option refuses more than one.
  const multi = await produce(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'combo', setup(def) {
      const props = def.props.define({
        open: { type: 'boolean', optional: true },
        value: { type: 'string', optional: true },
      });
      const openChange = def.expose.event<boolean>('openChange');
      const valueChange = def.expose.event<string>('valueChange');
      def.expose.controlled(props.open, openChange);
      def.expose.controlled(props.value, valueChange);
      return view => view.el('div', {}, []);
    } });
  `
  );
  const multiVue3 = emitVue3(multi.ir);
  assert.match(multiVue3, /"update:open": \(_value: boolean\) => true/);
  assert.match(multiVue3, /"update:value": \(_value: string\) => true/);
  assert.throws(
    () => emitVue2(multi.ir),
    (error) => error.category === 'backend-missing' && /single model option/.test(error.message)
  );
});

function constructVue2Component(sourceText) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === 'vue' ? Vue2 : require(name)),
    module,
    module.exports
  );
  return module.exports.Panel;
}
