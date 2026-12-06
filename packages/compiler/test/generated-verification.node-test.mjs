import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import {
  GeneratedVerificationError,
  validateComponent,
  verifyGenerated,
} from '../src/targets/validate.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));

async function produce(t, source) {
  const root = await mkdtemp(path.join(tmpdir(), 'proto-generated-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ type: 'module' }));
  await mkdir(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  await symlink(compiler, path.join(root, 'node_modules/@proto.ui/compiler'), 'dir');
  await writeFile(path.join(root, 'entry.ts'), source);
  const program = createProtoProgram({
    currentDirectory: root,
    rootNames: ['entry.ts'],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName: 'entry.ts', publicName: 'Generated' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const summary = (verification) =>
  verification.findings.map(({ kind, severity }) => ({ kind, severity }));

test('authored examples verify without findings', () => {
  const examples = [
    ['readonly-badge.proto.ts.txt', 'AuthoringBadge', 'default'],
    ['controlled-toggle.proto.ts.txt', 'ControlledToggle', 'default'],
    ['context-owned-async-tabs.proto.ts.txt', 'AuthoringTabs', 'default'],
    ['context-owned-async-tabs.proto.ts.txt', 'AsyncTabPanel', 'AsyncTabPanel'],
  ];
  for (const [file, name, exportName] of examples) {
    const result = authoredSource(file, name, exportName);
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.deepEqual(verifyGenerated(result.component).findings, [], file);
    assert.doesNotThrow(() => validateComponent(result.component, { verifyGenerated: true }));
  }
});

test('a control without a consequence on any path is rejected with its chain', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'orders-refresh', setup(def) {
      const refreshed = def.state.define<boolean>('refreshed', { initialize: () => false });
      const refresh = def.action('refresh', (run) => { run.set(refreshed, true); });
      def.event.on('press.commit', refresh);
      return (renderer) => renderer.el('button', { style: tw('refresh') }, ['Refresh']);
    } });`
  );
  const verification = verifyGenerated(ir);
  assert.deepEqual(summary(verification), [
    { kind: 'dead-control', severity: 'error' },
    { kind: 'dead-store', severity: 'warning' },
  ]);
  assert.match(
    verification.findings[0].witness.join('\n'),
    /button activates "refresh"[\s\S]*return without consequence/
  );
  assert.deepEqual(verification.findings[1].witness, ['refresh writes refreshed']);
  assert.throws(() => validateComponent(ir, { verifyGenerated: true }), GeneratedVerificationError);
  assert.doesNotThrow(() => validateComponent(ir));
});

test('a branch without a consequence is located unless a visible condition explains it', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    function describe(count: number): string {
      if (count === 0) return 'Idle';
      return 'Counted';
    }
    export default definePrototype({ name: 'guarded-counter', setup(def) {
      const props = def.props.define({ locked: { type: 'boolean', default: false } });
      const armed = def.state.define<boolean>('armed', { initialize: () => true });
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const label = def.derive('label', (read) => describe(read.get(count)));
      const press = def.action('press', (run) => {
        if (run.get(props.locked)) return;
        if (run.get(armed)) run.set(count, run.get(count) + 1);
      });
      def.event.on('press.commit', press);
      def.expose.state('locked', props.locked);
      return (renderer) => renderer.el('button', { style: tw('counter') }, [renderer.get(label)]);
    } });`
  );
  const verification = verifyGenerated(ir);
  assert.deepEqual(summary(verification), [{ kind: 'unobserved-branch', severity: 'warning' }]);
  const witness = verification.findings[0].witness.join('\n');
  assert.match(witness, /branch\[false\]/);
  assert.doesNotThrow(() => validateComponent(ir, { verifyGenerated: true }));
});

test('dead stores and creation-time snapshots are reported without rejecting', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'snapshot-total', setup(def) {
      const props = def.props.define({ total: { type: 'string', default: '0' } });
      const shown = def.state.define<string>('shown', { initialize: (read) => read.get(props.total) });
      const clicks = def.state.define<number>('clicks', { initialize: () => 0 });
      const note = def.state.define<string>('note', { initialize: () => '' });
      const press = def.action('press', (run) => {
        run.set(clicks, run.get(clicks) + 1);
        run.set(note, 'pressed');
      });
      def.event.on('press.commit', press);
      return (renderer) => renderer.el('button', { style: tw('total') }, [renderer.get(shown), renderer.get(note)]);
    } });`
  );
  const verification = verifyGenerated(ir);
  assert.deepEqual(summary(verification), [
    { kind: 'dead-store', severity: 'warning' },
    { kind: 'snapshot-read', severity: 'info' },
  ]);
  assert.deepEqual(verification.findings[0].witness, ['press writes clicks']);
  assert.equal(verification.rejected, false);
});

test('an unconnected root button is dead and a nested button is a compiler gap', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'toolbar', setup(def) {
      return (renderer) => renderer.el('button', { style: tw('toolbar') }, [
        renderer.el('button', { style: tw('export') }, ['Export']),
      ]);
    } });`
  );
  const verification = verifyGenerated(ir);
  assert.deepEqual(summary(verification), [
    { kind: 'dead-control', severity: 'error' },
    { kind: 'unconnectable-control', severity: 'info' },
  ]);
  assert.equal(verification.rejected, true);
  assert.match(
    verification.findings[1].message,
    /press\.commit currently attaches only to a root button/
  );
  assert.match(verification.findings[1].message, /ChildView/);
});

test('carried state across await keeps the writer control live without dead-store', async (t) => {
  const ir = await produce(
    t,
    `
    import { declareExtern, definePrototype, tw } from '@proto.ui/core/authoring';
    const ping = declareExtern<[], string>({
      name: 'demo.ping',
      effect: 'after-state-commit',
      lifetime: 'task',
      async: true,
      targets: ['react'],
    });
    export default definePrototype({ name: 'carry-across-await', setup(def) {
      const pending = def.state.define<string>('pending', { initialize: () => 'idle' });
      const shown = def.state.define<string>('shown', { initialize: () => 'empty' });
      const queue = def.action('queue', (run) => { run.set(pending, 'queued'); });
      const flush = def.task<[], void>('flush', { policy: 'latest' }, async (task) => {
        const saved = task.get(pending);
        await task.await(ping);
        task.set(shown, saved);
      });
      const trigger = def.action('trigger', (run) => { run.start(flush); });
      def.event.on('press.commit', queue);
      def.expose.action('trigger', trigger);
      return (renderer) => renderer.el('button', { style: tw('queue') }, [renderer.get(shown)]);
    } });`
  );
  // Confirm the produced IR genuinely carries `saved` in await resume.args.
  const taskFn = ir.behaviors.find((fn) => fn.phase === 'task');
  assert.ok(taskFn);
  const awaitBlock = taskFn.blocks.find((block) => block.end.kind === 'await');
  assert.ok(awaitBlock && awaitBlock.end.kind === 'await');
  assert.equal(awaitBlock.end.resume.args.length, 1);

  assert.deepEqual(verifyGenerated(ir).findings, []);
  assert.doesNotThrow(() => validateComponent(ir, { verifyGenerated: true }));
});

test('presence and match terminators bind implicit param[0] and shifted explicit edge args', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    type Status =
      | { kind: 'ready'; label: string; enabled: boolean }
      | { kind: 'idle' };
    export default definePrototype({ name: 'presence-and-match-slots', setup(def) {
      const props = def.props.define({
        maybeText: { type: 'string', optional: true },
        maybeFlag: { type: 'boolean', optional: true },
      });
      const status = def.state.define<Status>('status', {
        initialize: () => ({ kind: 'ready', label: 'go', enabled: true }),
      });
      const pendingPresence = def.state.define<string>('pendingPresence', { initialize: () => 'a' });
      const pendingMatch = def.state.define<string>('pendingMatch', { initialize: () => 'b' });
      const shown = def.state.define<string>('shown', { initialize: () => '' });

      // Root button writes pendingPresence and pendingMatch, and guards on unwrapped presence/match payloads.
      const press = def.action('press', (run) => {
        const flag = run.get(props.maybeFlag);
        if (flag.kind === 'present') {
          if (flag.value) {
            const s = run.get(status);
            if (s.kind === 'ready') {
              if (s.enabled) {
                run.set(pendingPresence, 'p');
                run.set(pendingMatch, 'm');
              }
            }
          }
        }
      });
      // Exposed actions carry pendingPresence across presence[present] and pendingMatch across match[ready].
      const applyPresence = def.action('applyPresence', (run) => {
        const saved = run.get(pendingPresence);
        const text = run.get(props.maybeText);
        if (text.kind === 'present') {
          run.set(shown, saved + text.value);
        }
      });
      const applyMatch = def.action('applyMatch', (run) => {
        const saved = run.get(pendingMatch);
        const s = run.get(status);
        if (s.kind === 'ready') {
          run.set(shown, saved + s.label);
        }
      });
      def.event.on('press.commit', press);
      def.expose.state('maybeFlag', props.maybeFlag);
      def.expose.state('status', status);
      def.expose.action('applyPresence', applyPresence);
      def.expose.action('applyMatch', applyMatch);
      return (renderer) => renderer.el('button', { style: tw('apply') }, [renderer.get(shown)]);
    } });`
  );
  // Verify presence[present] and match[ready] actually carry explicit shifted args.
  const presenceFn = ir.behaviors.find((fn) => fn.binding.name === 'applyPresence');
  const presenceBlock = presenceFn?.blocks.find((block) => block.end.kind === 'presence');
  assert.ok(presenceBlock && presenceBlock.end.kind === 'presence');
  assert.equal(presenceBlock.end.present.args.length, 1);

  const matchFn = ir.behaviors.find((fn) => fn.binding.name === 'applyMatch');
  const matchBlock = matchFn?.blocks.find((block) => block.end.kind === 'match');
  assert.ok(matchBlock && matchBlock.end.kind === 'match');
  const readyArm = matchBlock.end.cases.find((arm) => arm.tag === 'ready');
  assert.ok(readyArm && readyArm.to.args.length === 1);

  assert.deepEqual(verifyGenerated(ir).findings, []);
  assert.doesNotThrow(() => validateComponent(ir, { verifyGenerated: true }));
});

test('a cancel-only button for an unstartable task is rejected as dead-control', async (t) => {
  const unstartable = await produce(
    t,
    `
    import { declareExtern, definePrototype, tw } from '@proto.ui/core/authoring';
    const fetchItem = declareExtern<[], string>({
      name: 'demo.fetch',
      effect: 'after-state-commit',
      lifetime: 'task',
      async: true,
      targets: ['react'],
    });
    export default definePrototype({ name: 'cancel-unstartable', setup(def) {
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const load = def.task<[], void>('load', { policy: 'latest' }, async (task) => {
        const value = await task.await(fetchItem);
        task.set(shown, value);
      });
      // Declared but neither exposed nor connected, so it can never start the task.
      def.action('deadStarter', (run) => { run.start(load); });
      const cancel = def.action('cancel', (run) => { run.cancel(load); });
      def.event.on('press.commit', cancel);
      return (renderer) => renderer.el('button', { style: tw('cancel') }, [renderer.get(shown)]);
    } });`
  );
  const verification = verifyGenerated(unstartable);
  assert.deepEqual(summary(verification), [{ kind: 'dead-control', severity: 'error' }]);
  assert.equal(verification.rejected, true);
  assert.throws(
    () => validateComponent(unstartable, { verifyGenerated: true }),
    GeneratedVerificationError
  );

  // Control: once a reachable action starts the task, cancel has an observable consequence.
  const startable = await produce(
    t,
    `
    import { declareExtern, definePrototype, tw } from '@proto.ui/core/authoring';
    const fetchItem = declareExtern<[], string>({
      name: 'demo.fetch',
      effect: 'after-state-commit',
      lifetime: 'task',
      async: true,
      targets: ['react'],
    });
    export default definePrototype({ name: 'cancel-startable', setup(def) {
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const load = def.task<[], void>('load', { policy: 'latest' }, async (task) => {
        const value = await task.await(fetchItem);
        task.set(shown, value);
      });
      const start = def.action('start', (run) => { run.start(load); });
      const cancel = def.action('cancel', (run) => { run.cancel(load); });
      def.lifecycle.onCreated(start);
      def.event.on('press.commit', cancel);
      return (renderer) => renderer.el('button', { style: tw('cancel') }, [renderer.get(shown)]);
    } });`
  );
  assert.deepEqual(verifyGenerated(startable).findings, []);
  assert.doesNotThrow(() => validateComponent(startable, { verifyGenerated: true }));
});

test('unreachable helper blocks are ignored when summarizing effects and writes', async (t) => {
  const base = await produce(
    t,
    `
    import { definePrototype, tw, type ActionContext, type StateHandle } from '@proto.ui/core/authoring';
    function writeLabel(run: ActionContext, target: StateHandle<string>): void {
      run.set(target, 'updated');
    }
    export default definePrototype({ name: 'unreachable-helper-block', setup(def) {
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const press = def.action('press', (run) => { writeLabel(run, shown); });
      def.event.on('press.commit', press);
      return (renderer) => renderer.el('button', { style: tw('btn') }, [renderer.get(shown)]);
    } });`
  );
  // Make the helper's entry block return immediately and keep its write block unreachable.
  const helper = base.behaviors.find((fn) => fn.binding.name === 'writeLabel');
  assert.ok(helper);
  const originalBlock = helper.blocks[0];
  const emptyEntry = {
    id: `${originalBlock.id}:empty-entry`,
    params: [],
    instructions: [],
    end: { kind: 'return', source: helper.binding.source },
  };
  const mutated = {
    ...base,
    behaviors: base.behaviors.map((fn) =>
      fn.binding.id === helper.binding.id
        ? { ...fn, entry: emptyEntry.id, blocks: [emptyEntry, ...fn.blocks] }
        : fn
    ),
  };
  // Still well-formed IR (receiver validates dead blocks separately), but verifier must reject it.
  assert.doesNotThrow(() => validateComponent(mutated));
  const verification = verifyGenerated(mutated);
  assert.deepEqual(summary(verification), [{ kind: 'dead-control', severity: 'error' }]);
  assert.equal(verification.rejected, true);
  assert.throws(
    () => validateComponent(mutated, { verifyGenerated: true }),
    GeneratedVerificationError
  );
});

test('partial invoke helpers preserve the unobserved-branch witness unless guarded visibly or followed by a must-act effect', async (t) => {
  const partialHidden = await produce(
    t,
    `
    import { definePrototype, tw, type ActionContext, type StateHandle } from '@proto.ui/core/authoring';
    function maybeWrite(run: ActionContext, armed: StateHandle<boolean>, shown: StateHandle<string>): void {
      if (run.get(armed)) {
        run.set(shown, 'done');
      }
    }
    export default definePrototype({ name: 'partial-invoke', setup(def) {
      const armed = def.state.define<boolean>('armed', { initialize: () => true });
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const press = def.action('press', (run) => { maybeWrite(run, armed, shown); });
      def.event.on('press.commit', press);
      return (renderer) => renderer.el('button', { style: tw('go') }, [renderer.get(shown)]);
    } });`
  );
  // Confirm `press` lowers to an `invoke` instruction into `maybeWrite`.
  const pressFn = partialHidden.behaviors.find((fn) => fn.binding.name === 'press');
  assert.ok(
    pressFn?.blocks.some((block) =>
      block.instructions.some((instruction) => instruction.kind === 'invoke')
    )
  );
  const hiddenResult = verifyGenerated(partialHidden);
  assert.deepEqual(summary(hiddenResult), [{ kind: 'unobserved-branch', severity: 'warning' }]);
  const witness = hiddenResult.findings[0].witness.join('\n');
  assert.match(witness, /invoke "maybeWrite"/);
  assert.match(witness, /branch\[false\]/);

  // Control 1: visible guard inside the invoked helper explains the no-op branch.
  const partialVisible = await produce(
    t,
    `
    import { definePrototype, tw, type ActionContext, type PropHandle, type StateHandle } from '@proto.ui/core/authoring';
    function maybeWrite(run: ActionContext, locked: PropHandle<boolean>, shown: StateHandle<string>): void {
      if (run.get(locked)) return;
      run.set(shown, 'done');
    }
    export default definePrototype({ name: 'partial-invoke-visible', setup(def) {
      const props = def.props.define({ locked: { type: 'boolean', default: false } });
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const press = def.action('press', (run) => { maybeWrite(run, props.locked, shown); });
      def.event.on('press.commit', press);
      def.expose.state('locked', props.locked);
      return (renderer) => renderer.el('button', { style: tw('go') }, [renderer.get(shown)]);
    } });`
  );
  assert.deepEqual(verifyGenerated(partialVisible).findings, []);

  // Control 2: an unconditional write after the partial invoke makes all paths act.
  const followedByMustAct = await produce(
    t,
    `
    import { definePrototype, tw, type ActionContext, type StateHandle } from '@proto.ui/core/authoring';
    function maybeWrite(run: ActionContext, armed: StateHandle<boolean>, shown: StateHandle<string>): void {
      if (run.get(armed)) run.set(shown, 'armed');
    }
    export default definePrototype({ name: 'partial-then-act', setup(def) {
      const armed = def.state.define<boolean>('armed', { initialize: () => true });
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const press = def.action('press', (run) => {
        maybeWrite(run, armed, shown);
        run.set(shown, 'always');
      });
      def.event.on('press.commit', press);
      return (renderer) => renderer.el('button', { style: tw('go') }, [renderer.get(shown)]);
    } });`
  );
  assert.deepEqual(verifyGenerated(followedByMustAct).findings, []);
});

test('snapshot-read propagates provenance across chained unwritten initializers', async (t) => {
  const ir = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'chained-snapshot', setup(def) {
      const props = def.props.define({ total: { type: 'string', default: '0' } });
      const first = def.state.define<string>('first', { initialize: (read) => read.get(props.total) });
      const shown = def.state.define<string>('shown', { initialize: (read) => read.get(first) });
      return (renderer) => renderer.el('span', { style: tw('total') }, [renderer.get(shown)]);
    } });`
  );
  const verification = verifyGenerated(ir);
  assert.deepEqual(summary(verification), [{ kind: 'snapshot-read', severity: 'info' }]);
  assert.equal(verification.rejected, false);
  const witness = verification.findings[0].witness.join('\n');
  assert.match(witness, /shown initialized from first/);
  assert.match(witness, /first initialized from /);
});

test('cross-block local ID collision does not conflate an unused await resume slot with a later block let', async (t) => {
  const base = await produce(
    t,
    `
    import { declareExtern, definePrototype, tw } from '@proto.ui/core/authoring';
    const fetchText = declareExtern<[], string>({
      name: 'demo.fetchText',
      effect: 'after-state-commit',
      lifetime: 'task',
      async: true,
      targets: ['react'],
    });
    export default definePrototype({ name: 'block-local-collision', setup(def) {
      const pending = def.state.define<string>('pending', { initialize: () => 'init' });
      const shown = def.state.define<string>('shown', { initialize: () => 'none' });
      const worker = def.task<[], void>('worker', { policy: 'latest' }, async (task) => {
        const saved = task.get(pending);
        const remote = await task.await(fetchText);
        task.set(shown, saved === remote ? saved : remote);
      });
      const boot = def.action('boot', (run) => { run.start(worker); });
      def.lifecycle.onCreated(boot);
      const stage = def.action('stage', (run) => { run.set(pending, 'next'); });
      def.event.on('press.commit', stage);
      return (renderer) => renderer.el('button', { style: tw('go') }, [renderer.get(shown)]);
    } });`
  );
  const shownId = base.fields.find((f) => f.binding.name === 'shown').binding.id;
  const pendingId = base.fields.find((f) => f.binding.name === 'pending').binding.id;
  const taskId = base.tasks[0].fn;
  const extId = base.externs[0].binding.id;
  const span = base.behaviors.find((fn) => fn.binding.id === taskId).binding.source;

  // Negative: `resume` carries `saved` from `pending` but never reads it; a separate `after`
  // block defines an unrelated `let saved = 'always'` and writes it to `shown`.
  const collidingIr = structuredClone(base);
  const collidingTask = collidingIr.behaviors.find((fn) => fn.binding.id === taskId);
  collidingTask.entry = 'entry';
  collidingTask.blocks = [
    {
      id: 'entry',
      params: [],
      instructions: [
        {
          kind: 'let',
          source: span,
          binding: { id: 'saved', name: 'saved', type: 'text', source: span },
          value: { kind: 'state', id: pendingId },
        },
      ],
      end: {
        kind: 'await',
        source: span,
        extern: extId,
        args: [],
        resume: { block: 'resume', args: [{ kind: 'local', id: 'saved' }] },
      },
    },
    {
      id: 'resume',
      params: [
        { id: 'remote', name: 'remote', type: 'text', source: span },
        { id: 'saved', name: 'saved', type: 'text', source: span },
      ],
      instructions: [],
      end: { kind: 'jump', source: span, to: { block: 'after', args: [] } },
    },
    {
      id: 'after',
      params: [],
      instructions: [
        {
          kind: 'let',
          source: span,
          binding: { id: 'saved', name: 'saved', type: 'text', source: span },
          value: { kind: 'text', value: 'always' },
        },
        { kind: 'write', source: span, target: shownId, value: { kind: 'local', id: 'saved' } },
      ],
      end: { kind: 'return', source: span },
    },
  ];
  validateComponent(collidingIr);
  const collidingResult = verifyGenerated(collidingIr);
  assert.equal(collidingResult.rejected, true);
  assert.deepEqual(summary(collidingResult), [
    { kind: 'dead-control', severity: 'error' },
    { kind: 'dead-store', severity: 'warning' },
  ]);
  assert.throws(
    () => validateComponent(collidingIr, { verifyGenerated: true }),
    GeneratedVerificationError
  );

  // Positive control: `resume` forwards its `saved` slot to `after` via edge args.
  const forwardedIr = structuredClone(collidingIr);
  const forwardedTask = forwardedIr.behaviors.find((fn) => fn.binding.id === taskId);
  forwardedTask.blocks[1].end = {
    kind: 'jump',
    source: span,
    to: { block: 'after', args: [{ kind: 'local', id: 'saved' }] },
  };
  forwardedTask.blocks[2] = {
    id: 'after',
    params: [{ id: 'saved', name: 'saved', type: 'text', source: span }],
    instructions: [
      { kind: 'write', source: span, target: shownId, value: { kind: 'local', id: 'saved' } },
    ],
    end: { kind: 'return', source: span },
  };
  validateComponent(forwardedIr);
  assert.deepEqual(verifyGenerated(forwardedIr).findings, []);
});

test('invoke binds formal parameters to call-site argument sources for guard observability', async (t) => {
  const base = await produce(
    t,
    `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'invoke-arg-guard', setup(def) {
      const props = def.props.define({ locked: { type: 'boolean', default: false } });
      const hidden = def.state.define<boolean>('hidden', { initialize: () => false });
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const press = def.action('press', (run) => {
        if (run.get(props.locked)) return;
        run.set(shown, 'done');
      });
      const toggleHidden = def.action('toggleHidden', (run) => {
        run.set(hidden, !run.get(hidden));
      });
      def.expose.action('toggleHidden', toggleHidden);
      def.event.on('press.commit', press);
      return (renderer) =>
        renderer.el('button', { style: tw('go'), disabled: renderer.get(props.locked) }, [
          renderer.get(shown),
        ]);
    } });`
  );
  const lockedId = base.props.find((p) => p.name === 'locked').id;
  const hiddenId = base.fields.find((f) => f.binding.name === 'hidden').binding.id;
  const shownId = base.fields.find((f) => f.binding.name === 'shown').binding.id;
  const pressId = base.view.activate;
  const span = base.behaviors.find((fn) => fn.binding.id === pressId).binding.source;

  const makeWithInvoke = (argValue, twoHop = false) => {
    const ir = structuredClone(base);
    const maybeWriteId = 'helper:maybeWrite';
    const outerId = 'helper:outer';
    ir.behaviors.push({
      binding: { id: maybeWriteId, name: 'maybeWrite', type: 'unit', source: span },
      phase: 'action',
      params: [{ id: 'flag', name: 'flag', type: 'bool', source: span }],
      dependencies: [],
      entry: 'entry',
      blocks: [
        {
          id: 'entry',
          params: [],
          instructions: [],
          end: {
            kind: 'branch',
            source: span,
            condition: { kind: 'local', id: 'flag' },
            yes: { block: 'skip', args: [] },
            no: { block: 'act', args: [] },
          },
        },
        { id: 'skip', params: [], instructions: [], end: { kind: 'return', source: span } },
        {
          id: 'act',
          params: [],
          instructions: [
            {
              kind: 'write',
              source: span,
              target: shownId,
              value: { kind: 'text', value: 'done' },
            },
          ],
          end: { kind: 'return', source: span },
        },
      ],
    });
    if (twoHop) {
      ir.behaviors.push({
        binding: { id: outerId, name: 'outer', type: 'unit', source: span },
        phase: 'action',
        params: [{ id: 'f', name: 'f', type: 'bool', source: span }],
        dependencies: [],
        entry: 'entry',
        blocks: [
          {
            id: 'entry',
            params: [],
            instructions: [
              {
                kind: 'invoke',
                source: span,
                fn: maybeWriteId,
                args: [{ kind: 'local', id: 'f' }],
              },
            ],
            end: { kind: 'return', source: span },
          },
        ],
      });
    }
    const pressFn = ir.behaviors.find((fn) => fn.binding.id === pressId);
    pressFn.dependencies = [argValue.id];
    pressFn.entry = 'entry';
    pressFn.blocks = [
      {
        id: 'entry',
        params: [],
        instructions: [
          {
            kind: 'invoke',
            source: span,
            fn: twoHop ? outerId : maybeWriteId,
            args: [argValue],
          },
        ],
        end: { kind: 'return', source: span },
      },
    ];
    validateComponent(ir);
    return ir;
  };

  // Passing visible props.locked explains maybeWrite's no-op branch (1-hop and 2-hop).
  const visibleOneHop = makeWithInvoke({ kind: 'prop', id: lockedId }, false);
  assert.deepEqual(
    verifyGenerated(visibleOneHop).findings.filter((f) => f.kind !== 'dead-store'),
    []
  );
  const visibleTwoHop = makeWithInvoke({ kind: 'prop', id: lockedId }, true);
  assert.deepEqual(
    verifyGenerated(visibleTwoHop).findings.filter((f) => f.kind !== 'dead-store'),
    []
  );

  // Passing hidden state to the same helper still flags unobserved-branch.
  const hiddenOneHop = makeWithInvoke({ kind: 'state', id: hiddenId }, false);
  assert.deepEqual(summary(verifyGenerated(hiddenOneHop)), [
    { kind: 'unobserved-branch', severity: 'warning' },
  ]);

  // Real authored source helper passing a projected visible prop through an action helper.
  const authoredHelper = await produce(
    t,
    `
    import { definePrototype, tw, type ActionContext, type StateHandle } from '@proto.ui/core/authoring';
    function maybeWrite(run: ActionContext, flag: boolean, shown: StateHandle<string>): void {
      if (flag) return;
      run.set(shown, 'done');
    }
    export default definePrototype({ name: 'authored-invoke-guard', setup(def) {
      const props = def.props.define({ locked: { type: 'boolean', default: false } });
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const press = def.action('press', (run) => {
        maybeWrite(run, run.get(props.locked), shown);
      });
      def.event.on('press.commit', press);
      return (renderer) =>
        renderer.el('button', { style: tw('go'), disabled: renderer.get(props.locked) }, [
          renderer.get(shown),
        ]);
    } });`
  );
  assert.deepEqual(verifyGenerated(authoredHelper).findings, []);
});

test('cancel-only button is dead when the task is only started on a segment that always rolls back', async (t) => {
  const base = await produce(
    t,
    `
    import { declareExtern, definePrototype, tw } from '@proto.ui/core/authoring';
    const fetchText = declareExtern<[], string>({
      name: 'demo.fetchText',
      effect: 'after-state-commit',
      lifetime: 'task',
      async: true,
      targets: ['react'],
    });
    export default definePrototype({ name: 'rollback-start-cancel', setup(def) {
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const worker = def.task<[], void>('worker', { policy: 'latest' }, async (task) => {
        const text = await task.await(fetchText);
        task.set(shown, text);
      });
      const startIt = def.action('startIt', (run) => { run.start(worker); });
      const cancelIt = def.action('cancelIt', (run) => { run.cancel(worker); });
      def.expose.action('startIt', startIt);
      def.event.on('press.commit', cancelIt);
      return (renderer) => renderer.el('button', { style: tw('stop') }, [renderer.get(shown)]);
    } });`
  );
  const startId = base.actions.find((a) => a.name === 'startIt').fn;
  const workerId = base.tasks[0].fn;
  const span = base.behaviors.find((fn) => fn.binding.id === startId).binding.source;

  // Direct fail on the only start segment -> task is never startable -> cancel button is dead.
  const directRollback = structuredClone(base);
  const directStart = directRollback.behaviors.find((fn) => fn.binding.id === startId);
  directStart.entry = 'entry';
  directStart.blocks = [
    {
      id: 'entry',
      params: [],
      instructions: [{ kind: 'start', source: span, task: workerId, args: [] }],
      end: { kind: 'fail', source: span, reason: 'always-rollback' },
    },
  ];
  validateComponent(directRollback);
  assert.deepEqual(summary(verifyGenerated(directRollback)), [
    { kind: 'dead-control', severity: 'error' },
  ]);

  // Helper starts task, but the only caller rolls back after invoking it -> cancel button is dead.
  const callerRollback = structuredClone(base);
  const startHelperId = 'helper:startWorker';
  callerRollback.behaviors.push({
    binding: { id: startHelperId, name: 'startWorker', type: 'unit', source: span },
    phase: 'action',
    params: [],
    dependencies: [],
    entry: 'entry',
    blocks: [
      {
        id: 'entry',
        params: [],
        instructions: [{ kind: 'start', source: span, task: workerId, args: [] }],
        end: { kind: 'return', source: span },
      },
    ],
  });
  const callerStart = callerRollback.behaviors.find((fn) => fn.binding.id === startId);
  callerStart.entry = 'entry';
  callerStart.blocks = [
    {
      id: 'entry',
      params: [],
      instructions: [{ kind: 'invoke', source: span, fn: startHelperId, args: [] }],
      end: { kind: 'fail', source: span, reason: 'caller-rollback' },
    },
  ];
  validateComponent(callerRollback);
  assert.deepEqual(summary(verifyGenerated(callerRollback)), [
    { kind: 'dead-control', severity: 'error' },
  ]);

  // Control: start commits before await even if the resume segment fails -> cancel button stays live.
  const preAwaitCommit = structuredClone(base);
  const extId = preAwaitCommit.externs[0].binding.id;
  const launcherId = 'task:launcher';
  preAwaitCommit.tasks.push({ fn: launcherId, policy: 'latest', source: span });
  preAwaitCommit.behaviors.push({
    binding: { id: launcherId, name: 'launcher', type: 'unit', source: span },
    phase: 'task',
    params: [],
    dependencies: [],
    entry: 'entry',
    blocks: [
      {
        id: 'entry',
        params: [],
        instructions: [{ kind: 'start', source: span, task: workerId, args: [] }],
        end: {
          kind: 'await',
          source: span,
          extern: extId,
          args: [],
          resume: { block: 'resume', args: [] },
        },
      },
      {
        id: 'resume',
        params: [{ id: 'res', name: 'res', type: 'text', source: span }],
        instructions: [],
        end: { kind: 'fail', source: span, reason: 'late-fail' },
      },
    ],
  });
  const bootStart = preAwaitCommit.behaviors.find((fn) => fn.binding.id === startId);
  bootStart.entry = 'entry';
  bootStart.blocks = [
    {
      id: 'entry',
      params: [],
      instructions: [{ kind: 'start', source: span, task: launcherId, args: [] }],
      end: { kind: 'return', source: span },
    },
  ];
  validateComponent(preAwaitCommit);
  assert.deepEqual(verifyGenerated(preAwaitCommit).findings, []);
});
