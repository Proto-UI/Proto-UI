// Bounded typed small-model check of async task planning, cancellation, owner/view
// disposal, late results, and multi-await carried values.
//
// The independent model below is a finite deterministic transition system for one
// component owner with three tasks over a shared string field `log`:
//  - `latest` (instance lifetime): a new start supersedes the active run;
//  - `serial` (view lifetime): starts queue FIFO and only the head runs;
//  - `parallel` (instance lifetime): every start runs independently.
// Each task has two awaits. Before the first await it snapshots the committed log
// into a local and writes a start marker. After the first await it carries the
// resolved value and the start snapshot into a derived local and writes a first
// marker. After the second await it writes an end marker with both carried values.
// Expected logs, rendered text, pending request labels, and abort flags come only
// from this model, never from compiler IR or an emitter.
//
// Properties checked against the model:
//  - latest supersedes a pending run and drops its late await result;
//  - serial starts only its head, queues later starts without issuing requests,
//    advances after natural completion, and drops queued runs on cancellation;
//  - parallel runs resolve in completion order and cancellation aborts every run;
//  - cancellation aborts the current await and drops its late result;
//  - owner and view disposal abort pending requests, drop queued work, and a
//    replacement owner never receives the disposed owner's late results;
//  - multi-await carried locals and committed segment writes survive later awaits.
//
// Exact bounds:
//  - four fixed scenarios (latest, serial, parallel, replacement-disposal) run
//    on the independent reference lowering and the generated React, Vue 3, Vue 2
//    and Web Components modules, checking every prefix step.
//  - every sequence of length 0..2 over {startLatest(A), startSerial(A),
//    startParallel(A), resolve(A:1='r1')} (1 + 4 + 16 = 21 traces) runs on the
//    same five runtimes in a fresh owner.
//  - negative controls: the same trace checker rejects a late result delivered to
//    a replacement owner and a rolled-back committed segment publication.
//
// Limits: this is a bounded subset check over one component and short schedules.
// It does not establish arbitrary-program soundness, host input delivery, or
// garbage collection behavior.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { createReferenceDomain } from './reference/execute.mjs';
import { lowerReference } from './reference/lower.mjs';

const require = createRequire(import.meta.url);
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

const EXTERN_NAME = 'fixture.task-late-result-load';
const PUBLIC_NAME = 'TaskLateModel';

const SOURCE = `import { declareExtern, definePrototype } from '@proto.ui/core/authoring';

const load = declareExtern<[id: string], string>({
  name: '${EXTERN_NAME}',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react', 'vue2', 'vue3', 'web-components'],
});

export default definePrototype({
  name: 'task-late-model',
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

    const startLatest = def.action<[id: string], void>('startLatest', (run, id) => {
      run.start(latest, id);
    });
    const startSerial = def.action<[id: string], void>('startSerial', (run, id) => {
      run.start(serial, id);
    });
    const startParallel = def.action<[id: string], void>('startParallel', (run, id) => {
      run.start(parallel, id);
    });
    const cancelLatest = def.action<[], void>('cancelLatest', (run) => {
      run.cancel(latest);
    });
    const cancelSerial = def.action<[], void>('cancelSerial', (run) => {
      run.cancel(serial);
    });
    const cancelParallel = def.action<[], void>('cancelParallel', (run) => {
      run.cancel(parallel);
    });

    def.expose.state('log', log);
    def.expose.action('startLatest', startLatest);
    def.expose.action('startSerial', startSerial);
    def.expose.action('startParallel', startParallel);
    def.expose.action('cancelLatest', cancelLatest);
    def.expose.action('cancelSerial', cancelSerial);
    def.expose.action('cancelParallel', cancelParallel);
    return (view) => view.el('span', {}, [view.get(log)]);
  },
});
`;

const START_ACTIONS = Object.freeze({
  latest: 'startLatest',
  serial: 'startSerial',
  parallel: 'startParallel',
});
const CANCEL_ACTIONS = Object.freeze({
  latest: 'cancelLatest',
  serial: 'cancelSerial',
  parallel: 'cancelParallel',
});

const mount = (owner) => Object.freeze({ type: 'mount', owner });
const start = (owner, group, id) => Object.freeze({ type: 'start', owner, group, id });
const cancel = (owner, group) => Object.freeze({ type: 'cancel', owner, group });
const resolve = (label, value) => Object.freeze({ type: 'resolve', label, value });
const dispose = (owner) => Object.freeze({ type: 'dispose', owner });

function describeOp(op) {
  if (op.type === 'mount') return `mount(${op.owner})`;
  if (op.type === 'dispose') return `dispose(${op.owner})`;
  if (op.type === 'start') return `start ${op.group}(${op.id})@${op.owner}`;
  if (op.type === 'cancel') return `cancel ${op.group}@${op.owner}`;
  if (op.type === 'resolve') return `resolve ${op.label}='${op.value}'`;
  return `unknown ${op.type}`;
}

// Independent transition model -------------------------------------------------
function createGroup(policy, lifetime) {
  return { policy, lifetime, entries: [] };
}

function createInvocation(ownerId, owner, groupName, id) {
  return {
    ownerId,
    owner,
    groupName,
    policy: owner.groups[groupName].policy,
    id,
    phase: 'queued',
    start: '',
    carried: '',
    pending: null,
  };
}

function mountOwner(world, ownerId) {
  assert.equal(world.owners.has(ownerId), false, `model: duplicate owner ${ownerId}`);
  world.owners.set(ownerId, {
    log: '',
    disposed: false,
    groups: {
      latest: createGroup('latest', 'instance'),
      serial: createGroup('serial', 'view'),
      parallel: createGroup('parallel', 'instance'),
    },
  });
}

function issueRequest(world, inv, label) {
  const request = {
    label,
    ownerId: inv.ownerId,
    invocation: inv,
    aborted: false,
    resolved: false,
  };
  inv.pending = request;
  world.requests.push(request);
}

function beginInvocation(world, inv) {
  const owner = inv.owner;
  inv.start = owner.log;
  owner.log = owner.log + inv.id + ':s@' + inv.start + ';';
  inv.phase = 'await1';
  issueRequest(world, inv, inv.id + ':1');
}

function endInvocation(inv) {
  if (inv.phase === 'complete') return;
  if (inv.pending && !inv.pending.resolved) inv.pending.aborted = true;
  inv.pending = null;
  inv.phase = 'complete';
}

function startTask(world, ownerId, groupName, id) {
  const owner = world.owners.get(ownerId);
  if (!owner || owner.disposed) return;
  const group = owner.groups[groupName];
  if (group.policy === 'latest') {
    for (const inv of group.entries) endInvocation(inv);
    group.entries = [];
    const inv = createInvocation(ownerId, owner, groupName, id);
    group.entries.push(inv);
    beginInvocation(world, inv);
    return;
  }
  if (group.policy === 'parallel') {
    const inv = createInvocation(ownerId, owner, groupName, id);
    group.entries.push(inv);
    beginInvocation(world, inv);
    return;
  }
  const inv = createInvocation(ownerId, owner, groupName, id);
  group.entries.push(inv);
  if (group.entries.length === 1) beginInvocation(world, inv);
}

function cancelGroup(world, ownerId, groupName) {
  const owner = world.owners.get(ownerId);
  if (!owner || owner.disposed) return;
  const group = owner.groups[groupName];
  for (const inv of group.entries) endInvocation(inv);
  group.entries = [];
}

function finishInvocation(world, inv) {
  inv.phase = 'complete';
  inv.pending = null;
  const group = inv.owner.groups[inv.groupName];
  const index = group.entries.indexOf(inv);
  if (index >= 0) group.entries.splice(index, 1);
  if (group.policy === 'serial' && group.entries.length > 0)
    beginInvocation(world, group.entries[0]);
}

function resolveRequest(world, label, value) {
  const request = world.requests.find((entry) => !entry.resolved && entry.label === label);
  if (!request) return;
  request.resolved = true;
  const inv = request.invocation;
  if (inv.phase === 'complete' || inv.pending !== request) return;
  inv.pending = null;
  if (inv.phase === 'await1') {
    const carried = value + '/' + inv.start;
    inv.carried = carried;
    inv.owner.log = inv.owner.log + inv.id + ':f=' + carried + ';';
    inv.phase = 'await2';
    issueRequest(world, inv, inv.id + ':2');
    return;
  }
  inv.owner.log = inv.owner.log + inv.id + ':e=' + value + '@' + inv.carried + ';';
  finishInvocation(world, inv);
}

function disposeOwner(world, ownerId) {
  const owner = world.owners.get(ownerId);
  if (!owner || owner.disposed) return;
  for (const group of Object.values(owner.groups)) {
    for (const inv of group.entries) endInvocation(inv);
    group.entries = [];
  }
  owner.disposed = true;
}

function applyModelOp(world, op) {
  if (op.type === 'mount') mountOwner(world, op.owner);
  else if (op.type === 'dispose') disposeOwner(world, op.owner);
  else if (op.type === 'start') startTask(world, op.owner, op.group, op.id);
  else if (op.type === 'cancel') cancelGroup(world, op.owner, op.group);
  else if (op.type === 'resolve') resolveRequest(world, op.label, op.value);
  else throw new Error(`model: unknown op ${op.type}`);
}

function snapshotModel(world) {
  const logs = {};
  const texts = {};
  for (const [ownerId, owner] of world.owners) {
    if (owner.disposed) continue;
    logs[ownerId] = owner.log;
    texts[ownerId] = owner.log;
  }
  return {
    logs,
    texts,
    requests: world.requests.map((request) => [
      request.label,
      request.resolved ? false : request.aborted,
      request.resolved ? 'resolved' : 'pending',
    ]),
  };
}

function runModel(ops) {
  const world = { owners: new Map(), requests: [] };
  return ops.map((op) => {
    applyModelOp(world, op);
    return snapshotModel(world);
  });
}

// Bounded scenarios -------------------------------------------------------------
const SCENARIOS = Object.freeze([
  Object.freeze({
    name: 'latest',
    ops: Object.freeze([
      mount('main'),
      start('main', 'latest', 'A'),
      start('main', 'latest', 'B'),
      resolve('A:1', 'lateA1'),
      resolve('B:1', 'b1'),
      cancel('main', 'latest'),
      resolve('B:2', 'lateB2'),
      start('main', 'latest', 'C'),
      resolve('C:1', 'c1'),
      resolve('C:2', 'c2'),
    ]),
  }),
  Object.freeze({
    name: 'serial',
    ops: Object.freeze([
      mount('main'),
      start('main', 'serial', 'A'),
      start('main', 'serial', 'B'),
      start('main', 'serial', 'C'),
      resolve('B:1', 'neverIssued'),
      resolve('A:1', 'a1'),
      cancel('main', 'serial'),
      resolve('A:2', 'lateA2'),
      start('main', 'serial', 'D'),
      resolve('D:1', 'd1'),
      resolve('D:2', 'd2'),
      start('main', 'serial', 'E'),
      resolve('E:1', 'e1'),
      start('main', 'serial', 'F'),
      resolve('E:2', 'e2'),
      resolve('F:1', 'f1'),
      resolve('F:2', 'f2'),
    ]),
  }),
  Object.freeze({
    name: 'parallel',
    ops: Object.freeze([
      mount('main'),
      start('main', 'parallel', 'A'),
      start('main', 'parallel', 'B'),
      resolve('B:1', 'b1'),
      resolve('A:1', 'a1'),
      cancel('main', 'parallel'),
      resolve('A:2', 'lateA2'),
      resolve('B:2', 'lateB2'),
      start('main', 'parallel', 'C'),
      start('main', 'parallel', 'D'),
      resolve('D:1', 'd1'),
      resolve('D:2', 'd2'),
      resolve('C:1', 'c1'),
      resolve('C:2', 'c2'),
    ]),
  }),
  Object.freeze({
    name: 'replacement-disposal',
    ops: Object.freeze([
      mount('first'),
      start('first', 'latest', 'A'),
      start('first', 'serial', 'B'),
      start('first', 'parallel', 'C'),
      start('first', 'serial', 'D'),
      resolve('B:1', 'b1'),
      dispose('first'),
      mount('second'),
      start('second', 'latest', 'E'),
      resolve('A:1', 'lateA1'),
      resolve('B:2', 'lateB2'),
      resolve('C:1', 'lateC1'),
      resolve('E:1', 'e1'),
      resolve('E:2', 'e2'),
      start('second', 'serial', 'F'),
      resolve('F:1', 'f1'),
      resolve('F:2', 'f2'),
    ]),
  }),
]);

const EXHAUSTIVE_ALPHABET = Object.freeze([
  Object.freeze({ type: 'start', owner: 'main', group: 'latest', id: 'A' }),
  Object.freeze({ type: 'start', owner: 'main', group: 'serial', id: 'A' }),
  Object.freeze({ type: 'start', owner: 'main', group: 'parallel', id: 'A' }),
  Object.freeze({ type: 'resolve', label: 'A:1', value: 'r1' }),
]);

function allSequences(alphabet, maxLength) {
  const traces = [];
  const visit = (prefix) => {
    traces.push(prefix);
    if (prefix.length === maxLength) return;
    for (const op of alphabet) visit([...prefix, op]);
  };
  visit([]);
  return traces;
}

function traceLabel(index, trace) {
  return `trace ${index} [${trace.map(describeOp).join(', ')}]`;
}

// Actual target harness ---------------------------------------------------------
async function compileFixture(t, source, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-task-late-model-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = 'task-late-model.proto.ts';
  await writeFile(path.join(directory, fileName), source);
  const program = createProtoProgram({
    currentDirectory: directory,
    rootNames: [fileName],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const produced = produceComponentIR(program, { fileName, publicName });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  // validateComponent throws on invalid IR and returns the externs the component reaches; this
  // model's only extern is the authored loader.
  assert.deepEqual(
    validateComponent(produced.component).map((reached) => reached.extern.name),
    [EXTERN_NAME]
  );
  return produced.component;
}

function loadModule(sourceText, dependencies) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    module,
    module.exports
  );
  return module.exports;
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

function requestSnapshots(requests) {
  return requests.map((request) => [
    request.label,
    request.resolved ? false : request.signal.aborted,
    request.resolved ? 'resolved' : 'pending',
  ]);
}

function actualSnapshot(units, requests) {
  const logs = {};
  const texts = {};
  for (const [ownerId, unit] of units) {
    logs[ownerId] = unit.handle().log;
    texts[ownerId] = unit.text();
  }
  return { logs, texts, requests: requestSnapshots(requests) };
}

function createReferenceRuntime(ir) {
  const instantiate = lowerReference(ir);
  const domain = createReferenceDomain();
  const extern = ir.externs.find((entry) => entry.name === EXTERN_NAME);
  assert.ok(extern, 'authored extern declaration is present');
  const bindingId = extern.binding.id;
  return {
    name: 'reference',
    async mount(ownerId, loader) {
      const root = instantiate({ domain, externs: { [bindingId]: loader.load } });
      await flush();
      return {
        handle: () => root.handle,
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

const EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

let tagIndex = 0;

function assertExport(target, Component, name, Vue, message) {
  if (target === 'react') {
    assert.equal(Component?.$$typeof, Symbol.for('react.forward_ref'), message);
    assert.deepEqual(Object.keys(Component).sort(), ['$$typeof', 'render'], message);
    assert.equal(typeof Component.render, 'function', message);
  } else if (target === 'vue3') {
    assert.equal(Object.getPrototypeOf(Component), Object.prototype, message);
    assert.deepEqual(Object.keys(Component).sort(), ['name', 'props', 'setup'], message);
    assert.equal(Component.name, name, message);
    assert.equal(typeof Component.setup, 'function', message);
  } else if (target === 'vue2') {
    assert.equal(typeof Component, 'function', message);
    assert.equal(Component.super, Vue, message);
  } else assert.equal(typeof Component, 'function', message);
}

function createTargetRuntime(target, ir, publicName) {
  const generated = EMITTERS[target](ir, {
    bindings: { [EXTERN_NAME]: { module: './loader', export: 'load' } },
  });
  assert.equal(typeof generated, 'string', `${target}: emitted module`);
  assert.ok(generated.length > 0, `${target}: emitted module must not be empty`);
  const Vue = target === 'vue3' ? require('vue') : target === 'vue2' ? require('vue2') : undefined;
  let activeLoad = () => Promise.reject(new Error('loader was not installed'));
  const loaderModule = {
    load: (label, signal) => activeLoad(label, signal),
  };
  const module = loadModule(generated, {
    ...(Vue ? { vue: Vue } : {}),
    './loader': loaderModule,
  });
  const Component = module[publicName];
  // The export's shape is per host: React exports a component with a handle through forwardRef
  // (default React floor), Vue 3 a defineComponent options object, Vue 2 and Web Components a
  // constructor.
  const exported = `${target}: emitted ${publicName} export`;
  assertExport(target, Component, publicName, Vue, exported);
  let tag;
  if (target === 'web-components') {
    tag = `task-late-model-probe-${tagIndex++}`;
    window.customElements.define(tag, Component);
  }
  const React = target === 'react' ? require('react') : undefined;
  const act = async (fn) => {
    if (target === 'react') {
      let result;
      await React.act(async () => {
        result = await fn();
        await flush();
        await flush();
      });
      await flush();
      return result;
    }
    const result = await fn();
    if (Vue) await Vue.nextTick();
    await flush();
    await flush();
    return result;
  };
  return {
    name: target,
    async mount(ownerId, loader) {
      activeLoad = loader.load;
      const host = window.document.body.appendChild(window.document.createElement('main'));
      if (target === 'react') {
        const { createRoot } = require('react-dom/client');
        const root = createRoot(host);
        const ref = React.createRef();
        await React.act(async () => {
          root.render(React.createElement(Component, { ref }));
        });
        await flush();
        return {
          handle: () => ref.current,
          text: () => host.firstElementChild?.textContent ?? '',
          async dispose() {
            await React.act(() => root.unmount());
            host.remove();
            await flush();
            await flush();
          },
        };
      }
      if (target === 'vue3') {
        const ref = Vue.ref();
        const app = Vue.createApp({ render: () => Vue.h(Component, { ref }) });
        app.mount(host);
        await Vue.nextTick();
        await flush();
        return {
          handle: () => ref.value,
          text: () => host.firstElementChild?.textContent ?? '',
          async dispose() {
            app.unmount();
            host.remove();
            await flush();
            await flush();
          },
        };
      }
      if (target === 'vue2') {
        const mountPoint = window.document.createElement('div');
        host.append(mountPoint);
        const vm = new Vue({
          render: (h) => h(Component, { ref: 'probe' }),
        }).$mount(mountPoint);
        await Vue.nextTick();
        await flush();
        return {
          handle: () => vm.$refs.probe.handle,
          text: () => vm.$el.textContent ?? '',
          async dispose() {
            vm.$destroy();
            host.remove();
            await flush();
            await flush();
          },
        };
      }
      const element = window.document.createElement(tag);
      host.append(element);
      await flush();
      return {
        handle: () => element,
        text: () => (element.shadowRoot ?? element).textContent ?? '',
        async dispose() {
          element.remove();
          host.remove();
          await flush();
          await flush();
        },
      };
    },
    act,
  };
}

async function applyActual(runtime, units, loader, op) {
  const label = `${runtime.name}: ${describeOp(op)}`;
  if (op.type === 'mount') {
    assert.equal(units.has(op.owner), false, `${label}: owner not mounted twice`);
    const unit = await runtime.mount(op.owner, loader);
    units.set(op.owner, unit);
    return;
  }
  if (op.type === 'start') {
    const unit = units.get(op.owner);
    assert.ok(unit, `${label}: owner must be mounted`);
    const receipt = await runtime.act(() => unit.handle()[START_ACTIONS[op.group]](op.id));
    assert.deepEqual(receipt, { status: 'committed' }, `${label}: action receipt`);
    return;
  }
  if (op.type === 'cancel') {
    const unit = units.get(op.owner);
    assert.ok(unit, `${label}: owner must be mounted`);
    const receipt = await runtime.act(() => unit.handle()[CANCEL_ACTIONS[op.group]]());
    assert.deepEqual(receipt, { status: 'committed' }, `${label}: action receipt`);
    return;
  }
  if (op.type === 'resolve') {
    await runtime.act(() => {
      loader.resolveRequest(op.label, op.value);
    });
    return;
  }
  if (op.type === 'dispose') {
    const unit = units.get(op.owner);
    assert.ok(unit, `${label}: owner must be mounted`);
    await unit.dispose();
    units.delete(op.owner);
    return;
  }
  throw new Error(`${label}: unknown operation`);
}

async function runActual(runtime, ops) {
  const loader = createLoader();
  const units = new Map();
  const trace = [];
  try {
    for (const op of ops) {
      await applyActual(runtime, units, loader, op);
      trace.push(actualSnapshot(units, loader.requests));
    }
  } finally {
    for (const unit of units.values()) await unit.dispose();
    units.clear();
  }
  return trace;
}

function compareSnapshots(actual, expected, label) {
  const mismatches = [];
  const owners = [...new Set([...Object.keys(expected.logs), ...Object.keys(actual.logs)])].sort();
  for (const owner of owners) {
    if (actual.logs[owner] !== expected.logs[owner]) {
      mismatches.push({
        label,
        field: `logs.${owner}`,
        actual: actual.logs[owner],
        expected: expected.logs[owner],
      });
    }
    if (actual.texts[owner] !== expected.texts[owner]) {
      mismatches.push({
        label,
        field: `texts.${owner}`,
        actual: actual.texts[owner],
        expected: expected.texts[owner],
      });
    }
  }
  if (!isDeepStrictEqual(actual.requests, expected.requests)) {
    mismatches.push({
      label,
      field: 'requests',
      actual: actual.requests,
      expected: expected.requests,
    });
  }
  return mismatches;
}

function compareTraces(actual, expected, label) {
  const mismatches = [];
  if (!Array.isArray(actual) || actual.length !== expected.length) {
    mismatches.push({
      label,
      field: 'trace.length',
      actual: actual?.length,
      expected: expected.length,
    });
    return mismatches;
  }
  for (let index = 0; index < expected.length; index += 1) {
    mismatches.push(...compareSnapshots(actual[index], expected[index], `${label} @${index}`));
  }
  return mismatches;
}

function assertTrace(actual, expected, label) {
  const mismatches = compareTraces(actual, expected, label);
  assert.deepEqual(mismatches, [], `${label}: ${JSON.stringify(mismatches)}`);
}

// Tests -------------------------------------------------------------------------
test('bounded task policy and late-result model matches reference and every target', async (t) => {
  const ir = await compileFixture(t, SOURCE, PUBLIC_NAME);

  for (const scenario of SCENARIOS) {
    await t.test(scenario.name, async (t) => {
      const expected = runModel(scenario.ops);
      await t.test('reference', async () => {
        const runtime = createReferenceRuntime(ir);
        const actual = await runActual(runtime, scenario.ops);
        assertTrace(actual, expected, `${scenario.name} reference`);
      });
      for (const target of Object.keys(EMITTERS)) {
        await t.test(target, async () => {
          const runtime = createTargetRuntime(target, ir, PUBLIC_NAME);
          const actual = await runActual(runtime, scenario.ops);
          assertTrace(actual, expected, `${scenario.name} ${target}`);
        });
      }
    });
  }

  await t.test('bounded exhaustive length <= 2 traces', async (t) => {
    const traces = allSequences(EXHAUSTIVE_ALPHABET, 2);
    assert.equal(traces.length, 21);
    const reference = createReferenceRuntime(ir);
    for (let index = 0; index < traces.length; index += 1) {
      const trace = traces[index];
      const ops = [mount('main'), ...trace];
      await t.test(`reference ${traceLabel(index, trace)}`, async () => {
        const expected = runModel(ops);
        const actual = await runActual(reference, ops);
        assertTrace(actual, expected, `reference ${traceLabel(index, trace)}`);
      });
    }
    for (const target of Object.keys(EMITTERS)) {
      await t.test(target, async (t) => {
        const runtime = createTargetRuntime(target, ir, PUBLIC_NAME);
        for (let index = 0; index < traces.length; index += 1) {
          const trace = traces[index];
          const ops = [mount('main'), ...trace];
          assert.equal(ops.length, trace.length + 1);
          const expected = runModel(ops);
          const actual = await runActual(runtime, ops);
          assertTrace(actual, expected, `${target} ${traceLabel(index, trace)}`);
        }
      });
    }
  });
});

test('negative controls reject late delivery to a replacement owner and a rolled-back segment', () => {
  const replacement = SCENARIOS.find((scenario) => scenario.name === 'replacement-disposal');
  assert.ok(replacement);
  const replacementExpected = runModel(replacement.ops);
  const lateIndex = replacement.ops.findIndex(
    (op) => op.type === 'resolve' && op.label === 'A:1' && op.value === 'lateA1'
  );
  assert.ok(lateIndex > 0, 'replacement scenario contains a late old-owner result');
  assert.equal(
    replacementExpected[lateIndex].logs.second,
    replacementExpected[lateIndex - 1].logs.second,
    'canonical late result must not change the replacement owner log'
  );
  const lateFault = structuredClone(replacementExpected);
  lateFault[lateIndex].logs.second = lateFault[lateIndex].logs.second + 'lateA1;';
  lateFault[lateIndex].texts.second = lateFault[lateIndex].texts.second + 'lateA1;';
  const lateMismatches = compareTraces(
    lateFault,
    replacementExpected,
    'late-delivery-to-replacement control'
  );
  assert.ok(
    lateMismatches.some(
      (item) => item.field === 'logs.second' && String(item.actual).includes('lateA1')
    ),
    'late result delivered to the replacement owner must be rejected'
  );
  assert.ok(
    lateMismatches.some(
      (item) => item.field === 'texts.second' && String(item.actual).includes('lateA1')
    ),
    'late result rendered into the replacement owner must be rejected'
  );

  const latest = SCENARIOS.find((scenario) => scenario.name === 'latest');
  assert.ok(latest);
  const latestExpected = runModel(latest.ops);
  const rollbackIndex = latest.ops.findIndex((op) => op.type === 'resolve' && op.label === 'B:1');
  assert.ok(rollbackIndex > 0, 'latest scenario contains a committed wait segment');
  const beforeSegment = latestExpected[rollbackIndex - 1];
  const afterSegment = latestExpected[rollbackIndex];
  assert.notEqual(
    afterSegment.logs.main,
    beforeSegment.logs.main,
    'the resolved wait must publish a committed segment write'
  );
  assert.ok(afterSegment.logs.main.includes(':f='), 'committed segment publishes its marker');
  const rollbackFault = structuredClone(latestExpected);
  rollbackFault[rollbackIndex].logs.main = beforeSegment.logs.main;
  rollbackFault[rollbackIndex].texts.main = beforeSegment.texts.main;
  const rollbackMismatches = compareTraces(
    rollbackFault,
    latestExpected,
    'rolled-back-committed-segment control'
  );
  assert.ok(
    rollbackMismatches.some(
      (item) => item.field === 'logs.main' && item.actual === beforeSegment.logs.main
    ),
    'rolling back a committed segment publication must be rejected'
  );
  assert.ok(
    rollbackMismatches.some(
      (item) => item.field === 'texts.main' && item.actual === beforeSegment.texts.main
    ),
    'rolling back the rendered committed segment must be rejected'
  );
});
