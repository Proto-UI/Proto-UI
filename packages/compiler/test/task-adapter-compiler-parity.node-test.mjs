// Shared trajectory parity between Adapter (both native async without AST lowering
// and authoringTasks-lowered) and Compiler (reference + emitted React) paths for BF-3.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import { authoringTasks } from '../../adapters/base/src/authoring-tasks.ts';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { createReferenceDomain } from './reference/execute.mjs';
import { lowerReference } from './reference/lower.mjs';
import { loadGenerated as evalCommonJs } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const React = require('react');
const { flushSync } = require('react-dom');
const { createRoot } = require('react-dom/client');
const repoRoot = path.resolve(import.meta.dirname, '../../..');

// Bundle adapter-react from workspace source in-memory so PR CI does not require
// prebuilt dist/ directories outside @proto.ui/compiler's direct dependencies.
let cachedCreateReactAdapter;
async function loadCreateReactAdapter() {
  if (cachedCreateReactAdapter) return cachedCreateReactAdapter;
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    entryPoints: [path.join(repoRoot, 'packages/adapters/react/src/index.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', '@proto.ui/core/authoring', '@proto.ui/core/internal'],
  });
  const mod = { exports: {} };
  const deps = {
    react: React,
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  };
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(
    (name) => (Object.hasOwn(deps, name) ? deps[name] : require(name)),
    mod,
    mod.exports
  );
  cachedCreateReactAdapter = mod.exports.createReactAdapter;
  return cachedCreateReactAdapter;
}

const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'Event',
  'EventTarget',
  'CustomEvent',
  'Node',
  'navigator',
  'MutationObserver',
])
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const flush = () => new Promise((resolve) => setImmediate(resolve));
const EXTERN_NAME = 'fixture.bf3-task-parity-load';

const SOURCE = `import { declareExtern, definePrototype } from '@proto.ui/core/authoring';

const load = declareExtern<[id: string], string>({
  name: '${EXTERN_NAME}',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react'],
});

export default definePrototype({
  name: 'bf3-task-parity',
  setup(def) {
    const log = def.state.define<string>('log', { initialize: () => '' });

    const latest = def.task<[id: string], void>(
      'latest',
      { policy: 'latest' },
      async (task, id) => {
        const start = task.get(log);
        task.set(log, task.get(log) + id + ':s@' + start + ';');
        const first = await task.await(load, id + ':1');
        const carried = first + '/' + start;
        task.set(log, task.get(log) + id + ':f=' + carried + ';');
        const second = await task.await(load, id + ':2');
        task.set(log, task.get(log) + id + ':e=' + second + '@' + carried + ';');
      }
    );

    const serial = def.task<[id: string], void>(
      'serial',
      { policy: 'serial', lifetime: 'view' },
      async (task, id) => {
        const start = task.get(log);
        task.set(log, task.get(log) + id + ':s@' + start + ';');
        const first = await task.await(load, id + ':1');
        const carried = first + '/' + start;
        task.set(log, task.get(log) + id + ':f=' + carried + ';');
        const second = await task.await(load, id + ':2');
        task.set(log, task.get(log) + id + ':e=' + second + '@' + carried + ';');
      }
    );

    const parallel = def.task<[id: string], void>(
      'parallel',
      { policy: 'parallel' },
      async (task, id) => {
        const start = task.get(log);
        task.set(log, task.get(log) + id + ':s@' + start + ';');
        const first = await task.await(load, id + ':1');
        const carried = first + '/' + start;
        task.set(log, task.get(log) + id + ':f=' + carried + ';');
        const second = await task.await(load, id + ':2');
        task.set(log, task.get(log) + id + ':e=' + second + '@' + carried + ';');
      }
    );

    def.expose.state('log', log);
    def.expose.action('startLatest', def.action<[id: string], void>('startLatest', (run, id) => run.start(latest, id)));
    def.expose.action('startSerial', def.action<[id: string], void>('startSerial', (run, id) => run.start(serial, id)));
    def.expose.action('startParallel', def.action<[id: string], void>('startParallel', (run, id) => run.start(parallel, id)));
    def.expose.action('cancelLatest', def.action<[], void>('cancelLatest', (run) => run.cancel(latest)));
    def.expose.action('cancelSerial', def.action<[], void>('cancelSerial', (run) => run.cancel(serial)));
    def.expose.action('cancelParallel', def.action<[], void>('cancelParallel', (run) => run.cancel(parallel)));
    return (view) => view.el('span', {}, [view.get(log)]);
  },
});
`;

const START_ACTIONS = { latest: 'startLatest', serial: 'startSerial', parallel: 'startParallel' };
const CANCEL_ACTIONS = {
  latest: 'cancelLatest',
  serial: 'cancelSerial',
  parallel: 'cancelParallel',
};

const SCENARIOS = [
  {
    name: 'latest',
    ops: [
      { type: 'mount', owner: 'main' },
      { type: 'start', owner: 'main', group: 'latest', id: 'A' },
      { type: 'start', owner: 'main', group: 'latest', id: 'B' },
      { type: 'resolve', label: 'A:1', value: 'lateA1' },
      { type: 'resolve', label: 'B:1', value: 'b1' },
      { type: 'cancel', owner: 'main', group: 'latest' },
      { type: 'resolve', label: 'B:2', value: 'lateB2' },
      { type: 'start', owner: 'main', group: 'latest', id: 'C' },
      { type: 'resolve', label: 'C:1', value: 'c1' },
      { type: 'resolve', label: 'C:2', value: 'c2' },
    ],
  },
  {
    name: 'serial',
    ops: [
      { type: 'mount', owner: 'main' },
      { type: 'start', owner: 'main', group: 'serial', id: 'A' },
      { type: 'start', owner: 'main', group: 'serial', id: 'B' },
      { type: 'resolve', label: 'B:1', value: 'neverIssued' },
      { type: 'resolve', label: 'A:1', value: 'a1' },
      { type: 'cancel', owner: 'main', group: 'serial' },
      { type: 'resolve', label: 'A:2', value: 'lateA2' },
      { type: 'start', owner: 'main', group: 'serial', id: 'D' },
      { type: 'resolve', label: 'D:1', value: 'd1' },
      { type: 'start', owner: 'main', group: 'serial', id: 'E' },
      { type: 'resolve', label: 'D:2', value: 'd2' },
      { type: 'resolve', label: 'E:1', value: 'e1' },
      { type: 'resolve', label: 'E:2', value: 'e2' },
    ],
  },
  {
    name: 'parallel',
    ops: [
      { type: 'mount', owner: 'main' },
      { type: 'start', owner: 'main', group: 'parallel', id: 'A' },
      { type: 'start', owner: 'main', group: 'parallel', id: 'B' },
      { type: 'resolve', label: 'B:1', value: 'b1' },
      { type: 'resolve', label: 'A:1', value: 'a1' },
      { type: 'cancel', owner: 'main', group: 'parallel' },
      { type: 'resolve', label: 'A:2', value: 'lateA2' },
      { type: 'resolve', label: 'B:2', value: 'lateB2' },
      { type: 'start', owner: 'main', group: 'parallel', id: 'C' },
      { type: 'resolve', label: 'C:1', value: 'c1' },
      { type: 'resolve', label: 'C:2', value: 'c2' },
    ],
  },
  {
    name: 'replacement-disposal',
    ops: [
      { type: 'mount', owner: 'first' },
      { type: 'start', owner: 'first', group: 'latest', id: 'A' },
      { type: 'start', owner: 'first', group: 'serial', id: 'B' },
      { type: 'start', owner: 'first', group: 'parallel', id: 'C' },
      { type: 'resolve', label: 'B:1', value: 'b1' },
      { type: 'dispose', owner: 'first' },
      { type: 'mount', owner: 'second' },
      { type: 'start', owner: 'second', group: 'latest', id: 'E' },
      { type: 'resolve', label: 'A:1', value: 'lateA1' },
      { type: 'resolve', label: 'B:2', value: 'lateB2' },
      { type: 'resolve', label: 'C:1', value: 'lateC1' },
      { type: 'resolve', label: 'E:1', value: 'e1' },
      { type: 'resolve', label: 'E:2', value: 'e2' },
    ],
  },
];

function lowerSourceWithAuthoringTasks(sourceText) {
  const entry = path.join(import.meta.dirname, '__bf3_parity_entry.ts');
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    verbatimModuleSyntax: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const origExists = host.fileExists.bind(host);
  const origGet = host.getSourceFile.bind(host);
  host.fileExists = (file) => file === entry || origExists(file);
  host.getSourceFile = (file, ...args) =>
    file === entry ? ts.createSourceFile(file, sourceText, args[0], true) : origGet(file, ...args);
  const program = ts.createProgram([entry], options, host);
  let output;
  const result = program.emit(
    program.getSourceFile(entry),
    (_file, text) => {
      output = text;
    },
    undefined,
    false,
    { before: [authoringTasks(ts, program)] }
  );
  assert.equal(result.emitSkipped, false);
  assert.ok(output);
  return output;
}

function createLoader() {
  const requests = [];
  const load = (label, signal) =>
    new Promise((resolve) => {
      requests.push({ label, signal, settle: resolve, resolved: false });
    });
  const resolveRequest = (label, value) => {
    const request = requests.find((entry) => !entry.resolved && entry.label === label);
    if (!request) return false;
    request.resolved = true;
    request.settle(value);
    return true;
  };
  return { requests, load, resolveRequest };
}

function snapshot(units, requests) {
  const logs = {};
  const texts = {};
  for (const [owner, unit] of units) {
    logs[owner] = unit.log();
    texts[owner] = unit.text();
  }
  return {
    logs,
    texts,
    requests: requests.map((r) => [
      r.label,
      r.resolved ? false : r.signal.aborted,
      r.resolved ? 'resolved' : 'pending',
    ]),
  };
}

function createAdapterRuntime(name, proto, createReactAdapter) {
  const adapt = createReactAdapter(React);
  return {
    name,
    async mount(loader) {
      const bound = coreAuthoring.bindAuthoring(proto, {
        target: 'react',
        bind: coreAuthoring.bindTaskExtern(EXTERN_NAME, (signal, label) =>
          loader.load(label, signal)
        ),
      });
      const Component = adapt(bound);
      const host = window.document.body.appendChild(window.document.createElement('main'));
      const root = createRoot(host);
      const ref = React.createRef();
      await React.act(async () => {
        root.render(React.createElement(Component, { ref }));
      });
      await flush();
      return {
        call: (action, ...args) => ref.current.getExposes()[action](...args),
        log: () => ref.current.getExposes().log.get(),
        text: () => host.firstElementChild?.textContent ?? '',
        async dispose() {
          await React.act(() => root.unmount());
          host.remove();
          await flush();
          await flush();
        },
      };
    },
    async act(fn) {
      let result;
      await React.act(async () => {
        result = await fn();
        await flush();
        await flush();
      });
      await flush();
      return result;
    },
  };
}

function createCompilerReactRuntime(ir) {
  const generated = emitReact(ir, {
    bindings: { [EXTERN_NAME]: { module: './loader', export: 'load' } },
  });
  let activeLoad = () => Promise.reject(new Error('loader not installed'));
  const mod = evalCommonJs(generated, {
    './loader': { load: (label, signal) => activeLoad(label, signal) },
  });
  const Component = mod.Bf3TaskParity;
  return {
    name: 'compiler-react',
    async mount(loader) {
      activeLoad = loader.load;
      const host = window.document.body.appendChild(window.document.createElement('main'));
      const root = createRoot(host);
      const ref = React.createRef();
      await React.act(async () => {
        root.render(React.createElement(Component, { ref }));
      });
      await flush();
      return {
        call: (action, ...args) => ref.current[action](...args),
        log: () => ref.current.log,
        text: () => host.firstElementChild?.textContent ?? '',
        async dispose() {
          await React.act(() => root.unmount());
          host.remove();
          await flush();
          await flush();
        },
      };
    },
    async act(fn) {
      let result;
      await React.act(async () => {
        result = await fn();
        await flush();
        await flush();
      });
      await flush();
      return result;
    },
  };
}

function createReferenceRuntime(ir) {
  const instantiate = lowerReference(ir);
  const domain = createReferenceDomain();
  const extern = ir.externs.find((e) => e.name === EXTERN_NAME);
  return {
    name: 'compiler-reference',
    async mount(loader) {
      const root = instantiate({ domain, externs: { [extern.binding.id]: loader.load } });
      await flush();
      return {
        call: (action, ...args) => root.handle[action](...args),
        log: () => root.handle.log,
        text: () => root.text,
        async dispose() {
          root.dispose();
          await flush();
          await flush();
        },
      };
    },
    async act(fn) {
      const result = await fn();
      await flush();
      await flush();
      return result;
    },
  };
}

async function runTrajectory(runtime, ops) {
  const loader = createLoader();
  const units = new Map();
  const trace = [];
  try {
    for (const op of ops) {
      if (op.type === 'mount') {
        units.set(op.owner, await runtime.mount(loader));
      } else if (op.type === 'start') {
        const res = await runtime.act(() =>
          units.get(op.owner).call(START_ACTIONS[op.group], op.id)
        );
        assert.equal(res.status, 'committed', `${runtime.name}: start ${op.group}(${op.id})`);
      } else if (op.type === 'cancel') {
        const res = await runtime.act(() => units.get(op.owner).call(CANCEL_ACTIONS[op.group]));
        assert.equal(res.status, 'committed', `${runtime.name}: cancel ${op.group}`);
      } else if (op.type === 'resolve') {
        await runtime.act(() => loader.resolveRequest(op.label, op.value));
      } else if (op.type === 'dispose') {
        await units.get(op.owner).dispose();
        units.delete(op.owner);
      }
      trace.push(snapshot(units, loader.requests));
    }
  } finally {
    for (const unit of units.values()) await unit.dispose();
  }
  return trace;
}

test('unlowered Adapter, AST-lowered Adapter, compiler reference, and emitted React match on identical trajectories', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-bf3-parity-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fileName = 'bf3-task-parity.proto.ts';
  await writeFile(path.join(dir, fileName), SOURCE);
  const program = createProtoProgram({
    currentDirectory: dir,
    rootNames: [fileName],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const produced = produceComponentIR(program, { fileName, publicName: 'Bf3TaskParity' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));

  const deps = {
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  };
  const createReactAdapter = await loadCreateReactAdapter();
  const nativeProto = evalCommonJs(SOURCE, deps).default;
  const loweredEsm = lowerSourceWithAuthoringTasks(SOURCE);
  const loweredProto = evalCommonJs(loweredEsm, deps).default;

  const runtimes = [
    createReferenceRuntime(produced.component),
    createCompilerReactRuntime(produced.component),
    createAdapterRuntime('adapter-lowered', loweredProto, createReactAdapter),
    createAdapterRuntime('adapter-native', nativeProto, createReactAdapter),
  ];

  for (const scenario of SCENARIOS) {
    const traces = {};
    for (const rt of runtimes) {
      traces[rt.name] = await runTrajectory(rt, scenario.ops);
    }
    const baseline = traces['compiler-reference'];
    for (const name of ['compiler-react', 'adapter-lowered', 'adapter-native']) {
      assert.deepEqual(
        traces[name],
        baseline,
        `scenario ${scenario.name}: ${name} diverged from compiler-reference`
      );
    }
  }
});

test('unlowered React Adapter runs built-in delay without bindAuthoring, non-inline helpers, and enforces view/instance lifetimes & cross-owner isolation', async () => {
  const createReactAdapter = await loadCreateReactAdapter();
  const adapt = createReactAdapter(React);

  // 1. Built-in delay works directly without bindAuthoring or AST lowering
  const delayProto = coreAuthoring.definePrototype({
    name: 'bf3-unbound-delay',
    setup(def) {
      const status = def.state.define('status', { initialize: () => 'idle' });
      const work = def.task('wait', { policy: 'latest' }, async (task) => {
        const res = await task.await(coreAuthoring.delay, -1);
        task.set(status, res.kind === 'err' ? res.error : 'ok');
      });
      def.expose.state('status', status);
      def.expose.action(
        'go',
        def.action('go', (run) => run.start(work))
      );
      return (r) => r.el('span', {}, [r.get(status)]);
    },
  });
  const DelayComp = adapt(delayProto);
  const host1 = window.document.body.appendChild(window.document.createElement('main'));
  const root1 = createRoot(host1);
  const ref1 = React.createRef();
  await React.act(async () => {
    root1.render(React.createElement(DelayComp, { ref: ref1 }));
  });
  await flush();
  await React.act(async () => {
    ref1.current.getExposes().go();
    await flush();
    await flush();
  });
  assert.equal(ref1.current.getExposes().status.get(), 'invalid-duration');
  assert.equal(host1.firstElementChild?.textContent, 'invalid-duration');
  await React.act(() => root1.unmount());
  host1.remove();

  // 2. Non-inline async helper + cross-owner isolation across two live React Adapter owners
  const ext = coreAuthoring.declareExtern({
    name: 'bf3.cross-owner',
    effect: 'after-state-commit',
    lifetime: 'task',
    async: true,
    targets: ['react'],
  });
  let leakedTask;
  const crossErrors = [];
  const helper = async (task, tag, state) => {
    if (tag === 'A') {
      leakedTask = task;
      task.set(state, 'A:wait');
      const v = await task.await(ext, 'A');
      task.set(state, `A:${v}`);
      return;
    }
    task.set(state, 'B:wait');
    try {
      leakedTask.set(state, 'cross-owner');
    } catch (error) {
      crossErrors.push(error.message);
    }
    const v = await task.await(ext, 'B');
    task.set(state, `B:${v}`);
  };

  const crossProto = coreAuthoring.definePrototype({
    name: 'bf3-cross-owner',
    setup(def) {
      const value = def.state.define('value', { initialize: () => 'init' });
      const work = def.task('work', { policy: 'latest' }, (task, tag) => helper(task, tag, value));
      def.expose.state('value', value);
      def.expose.action(
        'start',
        def.action('start', (run, tag) => run.start(work, tag))
      );
      return (r) => r.el('span', {}, [r.get(value)]);
    },
  });
  const loader = createLoader();
  const CrossComp = adapt(
    coreAuthoring.bindAuthoring(crossProto, {
      target: 'react',
      bind: coreAuthoring.bindTaskExtern(ext, (signal, label) => loader.load(label, signal)),
    })
  );
  const host2 = window.document.body.appendChild(window.document.createElement('main'));
  const root2 = createRoot(host2);
  const refA = React.createRef();
  const refB = React.createRef();
  await React.act(async () => {
    root2.render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(CrossComp, { key: 'A', ref: refA }),
        React.createElement(CrossComp, { key: 'B', ref: refB })
      )
    );
  });
  await flush();
  await React.act(async () => {
    refA.current.getExposes().start('A');
    await flush();
  });
  await React.act(async () => {
    refB.current.getExposes().start('B');
    await flush();
  });
  assert.equal(crossErrors.length, 1);
  assert.match(crossErrors[0], /has no active task segment/);
  assert.equal(refA.current.getExposes().value.get(), 'A:wait');
  assert.equal(refB.current.getExposes().value.get(), 'B:wait');
  await React.act(async () => {
    loader.resolveRequest('B', 'okB');
    await flush();
    await flush();
  });
  assert.equal(refA.current.getExposes().value.get(), 'A:wait');
  assert.equal(refB.current.getExposes().value.get(), 'B:okB');
  await React.act(() => root2.unmount());
  // Late resolution of A after unmount must be dropped
  await React.act(async () => {
    loader.resolveRequest('A', 'lateA');
    await flush();
    await flush();
  });
  assert.equal(loader.requests.find((r) => r.label === 'A').signal.aborted, true);
  host2.remove();

  // 3. View hide/show (React.Activity) retires view-lifetime tasks while preserving instance-lifetime tasks
  const epochExt = coreAuthoring.declareExtern({
    name: 'bf3.view-epoch',
    effect: 'after-state-commit',
    lifetime: 'task',
    async: true,
    targets: ['react'],
  });
  const epochProto = coreAuthoring.definePrototype({
    name: 'bf3-view-epoch',
    setup(def) {
      const log = def.state.define('log', { initialize: () => '' });
      const viewTask = def.task(
        'viewTask',
        { policy: 'latest', lifetime: 'view' },
        async (task) => {
          const res = await task.await(epochExt, 'view');
          task.set(log, task.get(log) + `v:${res};`);
        }
      );
      const instTask = def.task(
        'instTask',
        { policy: 'latest', lifetime: 'instance' },
        async (task) => {
          const res = await task.await(epochExt, 'inst');
          task.set(log, task.get(log) + `i:${res};`);
        }
      );
      def.expose.state('log', log);
      def.expose.action(
        'startBoth',
        def.action('startBoth', (run) => {
          run.start(viewTask);
          run.start(instTask);
        })
      );
      return (r) => r.el('span', {}, [r.get(log)]);
    },
  });
  const epochLoader = createLoader();
  const EpochComp = adapt(
    coreAuthoring.bindAuthoring(epochProto, {
      target: 'react',
      bind: coreAuthoring.bindTaskExtern(epochExt, (signal, label) =>
        epochLoader.load(label, signal)
      ),
    })
  );
  const host3 = window.document.body.appendChild(window.document.createElement('main'));
  const root3 = createRoot(host3);
  const ref3 = React.createRef();
  const renderEpoch = (mode) =>
    flushSync(() => {
      root3.render(
        React.createElement(React.Activity, { mode }, React.createElement(EpochComp, { ref: ref3 }))
      );
    });
  await React.act(async () => {
    renderEpoch('visible');
    await flush();
  });
  const originalHandle = ref3.current;
  await React.act(async () => {
    ref3.current.getExposes().startBoth();
    await flush();
  });
  await React.act(async () => {
    renderEpoch('hidden');
    assert.equal(ref3.current, null);
    assert.equal(epochLoader.requests.find((r) => r.label === 'view').signal.aborted, true);
    assert.equal(epochLoader.requests.find((r) => r.label === 'inst').signal.aborted, false);
    renderEpoch('visible');
    await flush();
  });
  assert.equal(ref3.current, originalHandle);
  await React.act(async () => {
    epochLoader.resolveRequest('view', 'late-view');
    epochLoader.resolveRequest('inst', 'survived');
    await flush();
    await flush();
  });
  assert.equal(ref3.current.getExposes().log.get(), 'i:survived;');
  assert.equal(host3.firstElementChild?.textContent, 'i:survived;');
  await React.act(() => root3.unmount());
  host3.remove();
});

test('lowered React Adapter keeps task ownership across nested async helper Promise reactions', async () => {
  const createReactAdapter = await loadCreateReactAdapter();
  const source = `import { declareExtern, definePrototype } from '@proto.ui/core/authoring';

const load = declareExtern<[id: string], string>({
  name: '${EXTERN_NAME}',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react'],
});

export default definePrototype({
  name: 'bf3-nested-helper',
  setup(def) {
    const log = def.state.define<string>('log', { initialize: () => '' });
    const work = def.task<[id: string], string>('work', { policy: 'latest' }, async (task, id) => {
      const before = task.get(log);
      task.set(log, before + id + ':s;');
      const arrow = async (value: string): Promise<string> => {
        const ready = await Promise.resolve('ready');
        return ready + ':' + value;
      };
      async function fetch(extra: string): Promise<string> {
        const value = await task.await(load, id + extra);
        return await arrow(value);
      }
      async function read(): Promise<string> {
        const first = await fetch(':1');
        task.set(log, task.get(log) + id + ':m=' + first + ';');
        const second = await task.await(load, id + ':2');
        return first + '|' + second;
      }
      const result = await read();
      task.set(log, task.get(log) + id + ':e=' + result + ';');
      return result;
    });
    def.expose.state('log', log);
    def.expose.action('start', def.action<[id: string], void>('start', (run, id) => run.start(work, id)));
    return (view) => view.el('span', {}, [view.get(log)]);
  },
});
`;
  const deps = {
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  };
  const loweredProto = evalCommonJs(lowerSourceWithAuthoringTasks(source), deps).default;
  const runtime = createAdapterRuntime('adapter-lowered-nested', loweredProto, createReactAdapter);
  const loader = createLoader();
  const unit = await runtime.mount(loader);
  try {
    const started = await runtime.act(() => unit.call('start', 'A'));
    assert.equal(started.status, 'committed');
    assert.equal(unit.log(), 'A:s;');
    await runtime.act(() => loader.resolveRequest('A:1', 'v1'));
    assert.equal(unit.log(), 'A:s;A:m=ready:v1;');
    await runtime.act(() => loader.resolveRequest('A:2', 'v2'));
    assert.equal(unit.log(), 'A:s;A:m=ready:v1;A:e=ready:v1|v2;');
    assert.equal(unit.text(), 'A:s;A:m=ready:v1;A:e=ready:v1|v2;');
    assert.deepEqual(
      loader.requests.map((request) => request.label),
      ['A:1', 'A:2']
    );
  } finally {
    await unit.dispose();
  }
});

test('lowered React Adapter leaves a nested async helper with its Promise semantics', async () => {
  const createReactAdapter = await loadCreateReactAdapter();
  const deps = {
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  };
  const run = async (name, body, read = 'log') => {
    const source = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'bf3-${name}',
  setup(def) {
    const log = def.state.define<string>('log', { initialize: () => '' });
    const work = def.task<[], string>('work', { policy: 'latest' }, async (task) => {${body}});
    const seen = def.state.define<string>('seen', { initialize: () => '' });
    def.observe([log], def.action('see', (run) => run.set(seen, run.get(seen) + ';' + run.get(log))));
    def.expose.state('log', ${read});
    def.expose.action('start', def.action('start', (run) => run.start(work)));
    return (view) => view.el('span', {}, [view.get(log)]);
  },
});
`;
    const lowered = evalCommonJs(lowerSourceWithAuthoringTasks(source), deps).default;
    const runtime = createAdapterRuntime(name, lowered, createReactAdapter);
    const unit = await runtime.mount(createLoader());
    try {
      await runtime.act(() => unit.call('start'));
      return unit.log();
    } finally {
      await unit.dispose();
    }
  };
  assert.deepEqual(
    {
      recursion: await run(
        'recursion',
        `const h = async function recur(n: number): Promise<string> {
           return n === 0 ? 'done' : await recur(n - 1);
         };
         const out = await h(2); task.set(log, out); return out;`
      ),
      saved: await run(
        'saved',
        `async function h(): Promise<string> { return 'saved'; }
         const kept = { h }; await h();
         const out = await kept.h(); task.set(log, String(out)); return out;`
      ),
      'saved in a class heritage': await run(
        'heritage',
        `let kept: (() => Promise<string>) | undefined;
         const save = (fn: () => Promise<string>) => { kept = fn; return class {}; };
         async function h(): Promise<string> { return 'kept'; }
         class C extends save(h) {} void C; await h();
         const out = await kept!(); task.set(log, String(out)); return out;`
      ),
      'write before a throw': await run(
        'throw',
        `async function h(): Promise<string> { throw new Error('bad'); }
         task.set(log, 'loading');
         try { return await h(); } catch { task.set(log, 'caught'); return ''; }`,
        'seen'
      ),
      'return inside try': await run(
        'adopt',
        `const order: string[] = [];
         async function h(): Promise<string> {
           await Promise.resolve(); order.push('helper'); return order.join();
         }
         async function g(): Promise<string> {
           try { return h(); } finally { order.push('finally'); }
         }
         const out = await g(); task.set(log, out); return out;`
      ),
    },
    {
      recursion: 'done',
      saved: 'saved',
      'saved in a class heritage': 'kept',
      'write before a throw': ';loading;caught',
      'return inside try': 'finally,helper',
    }
  );
});
