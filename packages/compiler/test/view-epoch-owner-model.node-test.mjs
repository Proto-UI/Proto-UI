import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { analyzeComponent } from '../src/middle.ts';
import { webComponentsBlocker } from '../src/hosts/web-components.ts';
import {
  bindReattachableViewEpoch,
  bindViewEpoch,
  withMountConfirmation,
} from '../src/support/elements.ts';
import { ViewGeometry } from '@proto.ui/compiler/support/view-geometry';
import { loadGenerated as loadModule } from './fixtures/load-generated.mjs';

const EPOCH_PROBE_SOURCE = `
import { declareExtern, definePrototype } from '@proto.ui/core/authoring';

const waitEpoch = declareExtern<[id: string], string>({
  name: 'fixture.wait-epoch',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['web-components'],
});

export default definePrototype({
  name: 'epoch-probe',
  setup(def) {
    const label = def.state.define<string>('label', { initialize: () => 'idle' });
    const entry = def.expose.event<string>('entry');
    const load = def.task<[id: string], void>('load', { policy: 'latest' }, async (task, id) => {
      task.set<string>(label, 'running:' + id);
      const result = await task.await(waitEpoch, id);
      task.set<string>(label, 'done:' + result);
    });
    const startTask = def.action('startTask', run => { run.start(load, 'click'); });
    const created = def.action('created', run => { run.emit(entry, 'created'); });
    const unmounted = def.action('unmounted', run => { run.emit(entry, 'unmounted'); });
    def.lifecycle.onCreated(created);
    def.lifecycle.onMounted(def.action('mounted', run => { run.emit(entry, 'mounted'); }));
    def.lifecycle.onUnmounted(unmounted);
    def.event.on('press.commit', startTask);
    def.expose.state('label', label);
    return view => view.el('button', {}, [view.get(label)]);
  },
});
`;

function snapshotMismatches(actual, expected, label) {
  if (isDeepStrictEqual(actual, expected)) return [];
  if (
    actual &&
    expected &&
    typeof actual === 'object' &&
    typeof expected === 'object' &&
    !Array.isArray(actual) &&
    !Array.isArray(expected)
  ) {
    const out = [];
    for (const key of new Set([...Object.keys(actual), ...Object.keys(expected)]))
      if (!isDeepStrictEqual(actual[key], expected[key]))
        out.push({ label, field: key, actual: actual[key], expected: expected[key] });
    return out;
  }
  return [{ label, actual, expected }];
}

function compareTraces(actual, expected, label) {
  const out = [];
  if (actual.length !== expected.length)
    out.push({ label, kind: 'length', actual: actual.length, expected: expected.length });
  for (let i = 0; i < Math.min(actual.length, expected.length); i++)
    out.push(...snapshotMismatches(actual[i], expected[i], `${label}@${i}`));
  return out;
}

function boundedSequences(alphabet, maxLength) {
  const out = [[]];
  let layer = [[]];
  for (let length = 1; length <= maxLength; length++) {
    const next = [];
    for (const prefix of layer)
      for (const op of alphabet) {
        const sequence = [...prefix, op];
        out.push(sequence);
        next.push(sequence);
      }
    layer = next;
  }
  return out;
}

function opLabel(op) {
  if (typeof op === 'string') return op;
  if (op.type === 'resolve') return `resolve:${op.value}`;
  return op.type;
}

test('reattachment before retirement confirms a pending view exactly once', async () => {
  const log = [];
  const binding = withMountConfirmation(bindReattachableViewEpoch)(
    undefined,
    () => log.push('ended'),
    [() => log.push('mounted')]
  );
  const node = { isConnected: true };
  binding.view(node);
  queueMicrotask(() => binding.view(node));
  binding.view(null);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(log, ['mounted']);
  binding.view(node);
  binding.view(null);
  queueMicrotask(() => binding.view(node));
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(log, ['mounted', 'ended', 'mounted']);
  binding(null);
  assert.deepEqual(log, ['mounted', 'ended', 'mounted', 'ended']);
});

test('pending reattachment only resumes unfinished confirmation actions', async () => {
  const log = [],
    node = { isConnected: true };
  const binding = withMountConfirmation(bindReattachableViewEpoch)(
    undefined,
    () => log.push('ended'),
    [
      () => {
        log.push('first');
        queueMicrotask(() => binding.view(node));
        binding.view(null);
      },
      () => log.push('second'),
    ]
  );
  binding.view(node);
  await Promise.resolve();
  assert.deepEqual(log, ['first']);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(log, ['first', 'second']);
  binding(null);
  assert.deepEqual(log, ['first', 'second', 'ended']);
});

test('a stale confirmation cannot commit a replacement on the same node', async () => {
  for (const make of [bindViewEpoch, bindReattachableViewEpoch].map(withMountConfirmation)) {
    let calls = 0;
    const bind = make(undefined, undefined, [() => calls++]);
    const ref = bind.view ?? bind;
    const node = { isConnected: true };
    ref(node);
    bind(null);
    queueMicrotask(() => bind(null));
    ref(node);
    await Promise.resolve();
    assert.equal(calls, 0);
    ref(node);
    await Promise.resolve();
    assert.equal(calls, 1);
    bind(null);
  }
});

test('replacement during confirmation stops the remaining actions of that view', async () => {
  for (const make of [bindViewEpoch, bindReattachableViewEpoch].map(withMountConfirmation)) {
    const log = [];
    const node = { isConnected: true };
    const binding = make(undefined, undefined, [
      () => {
        log.push('first');
        if (log.length === 1) {
          binding(null);
          ref(node);
        }
      },
      () => log.push('last'),
    ]);
    const ref = binding.view ?? binding;
    ref(node);
    await Promise.resolve();
    assert.deepEqual(log, ['first']);
    await Promise.resolve();
    assert.deepEqual(log, ['first', 'first', 'last']);
    binding(null);
  }
});

test('mount confirmation skips withdrawn views and synchronous ref replay', async () => {
  for (const make of [bindViewEpoch, bindReattachableViewEpoch].map(withMountConfirmation)) {
    const log = [];
    const binding = make(undefined, undefined, [() => log.push('mounted')], true);
    const ref = binding.view ?? binding;
    const node = { isConnected: true };
    ref(node);
    ref(null);
    await Promise.resolve();
    binding.created();
    await Promise.resolve();
    assert.deepEqual(log, []);
    ref(node);
    ref(node);
    await Promise.resolve();
    assert.deepEqual(log, ['mounted']);
    if (binding.view) {
      ref(null);
      ref(node);
      await Promise.resolve();
      assert.equal(log.length, 1);
    }
    ref(null);
    await Promise.resolve();
    ref(node);
    await Promise.resolve();
    assert.deepEqual(log, ['mounted', 'mounted']);
    binding(null);
  }
});

test('view epoch binding retires a live epoch before a synchronous re-entrant successor and releases it once', () => {
  const log = [];
  let active = null;
  let bind;
  const attach = (root, signal) => {
    active = root;
    log.push(`attach:${root}`);
    signal.addEventListener(
      'abort',
      () => {
        log.push(`abort:${root}`);
        if (root === 'A') bind('C');
      },
      { once: true }
    );
  };
  const cleanup = () => {
    log.push(`cleanup:${active}`);
    if (active === 'A') bind('D');
  };
  bind = bindViewEpoch(attach, cleanup);

  bind('A');
  assert.deepEqual(log, ['attach:A']);
  bind('B');
  // Abort listener requests C, cleanup re-entrantly requests D; the retiring view
  // must finish before D is acquired, and neither transient request is attached.
  assert.deepEqual(log, ['attach:A', 'abort:A', 'cleanup:A', 'attach:D']);
  bind('D');
  assert.deepEqual(log, ['attach:A', 'abort:A', 'cleanup:A', 'attach:D']);
  bind(null);
  assert.deepEqual(log, ['attach:A', 'abort:A', 'cleanup:A', 'attach:D', 'abort:D', 'cleanup:D']);
  bind('D');
  assert.deepEqual(log, [
    'attach:A',
    'abort:A',
    'cleanup:A',
    'attach:D',
    'abort:D',
    'cleanup:D',
    'attach:D',
  ]);
  bind(null);
  assert.deepEqual(log, [
    'attach:A',
    'abort:A',
    'cleanup:A',
    'attach:D',
    'abort:D',
    'cleanup:D',
    'attach:D',
    'abort:D',
    'cleanup:D',
  ]);

  const faulty = ['attach:A', 'attach:B', 'cleanup:A', 'attach:D'];
  assert.ok(compareTraces(faulty, log.slice(0, 4), 'faulty-epoch-order').length > 0);
});

test('a host ref that reattaches the same root synchronously suspends listeners without ending the view epoch', async () => {
  const log = [];
  const settle = () => new Promise((resolve) => queueMicrotask(resolve));
  let refuse = false;
  const bind = bindReattachableViewEpoch(
    (root, signal) => {
      log.push(`attach:${root}`);
      signal.addEventListener('abort', () => log.push(`abort:${root}`));
      if (refuse) throw new Error(`refused:${root}`);
    },
    () => log.push('cleanup')
  );
  // React StrictMode replays a detach and reattaches the same root before yielding.
  bind.view('A');
  bind.view(null);
  bind.view('A');
  await settle();
  assert.deepEqual(log, ['attach:A', 'abort:A', 'attach:A']);
  // A hidden Activity stays detached past the microtask: the epoch ends once.
  bind.view(null);
  await settle();
  assert.deepEqual(log.splice(0), ['attach:A', 'abort:A', 'attach:A', 'abort:A', 'cleanup']);
  // Instance end while a detach is pending runs cleanup synchronously, exactly once.
  bind.view('A');
  bind.view(null);
  bind(null);
  assert.deepEqual(log.splice(0), ['attach:A', 'abort:A', 'cleanup']);
  await settle();
  assert.deepEqual(log, []);
  // A different root while a detach is pending ends the old epoch before attaching.
  bind.view('A');
  bind.view(null);
  bind.view('B');
  assert.deepEqual(log.splice(0), ['attach:A', 'abort:A', 'cleanup', 'attach:B']);
  await settle();
  assert.deepEqual(log, []);
  // A failed reattach stays detached, so the pending settle still ends the epoch.
  bind.view(null);
  refuse = true;
  assert.throws(() => bind.view('B'), /refused:B/);
  await settle();
  assert.deepEqual(log.splice(0), ['abort:B', 'attach:B', 'abort:B', 'cleanup']);
});

function initialLifecycleState() {
  return {
    connected: true,
    hidden: false,
    ownerAlive: true,
    ownerGeneration: 1,
    rootCounter: 1,
    rootId: 1,
    label: 'idle',
    events: ['created', 'mounted'],
    requests: [],
    activeRequest: null,
  };
}

function lifecycleSnapshot(state) {
  return {
    connected: state.connected,
    hidden: state.hidden,
    rootId: state.rootId,
    label: state.ownerAlive ? state.label : 'disposed',
    rootText: state.ownerAlive ? state.label : '',
    events: [...state.events],
    requests: state.requests.map((request) => [
      request.id,
      request.aborted,
      request.reason,
      request.resolved,
      request.abortCount,
    ]),
  };
}

function startLifecycleTask(state, id) {
  if (!state.connected || !state.ownerAlive) return;
  if (state.activeRequest) {
    const previous = state.activeRequest;
    previous.aborted = true;
    previous.reason = 'superseded';
    previous.abortCount += 1;
    state.activeRequest = null;
  }
  state.label = `running:${id}`;
  const request = { id, aborted: false, reason: null, resolved: false, abortCount: 0 };
  state.requests.push(request);
  state.activeRequest = request;
}

function applyLifecycleModel(state, op) {
  switch (op.type) {
    case 'click':
      startLifecycleTask(state, 'click');
      break;
    case 'clickOld':
      break;
    case 'resolve': {
      const request = state.requests.find((item) => !item.resolved);
      if (!request) break;
      request.resolved = true;
      if (!request.aborted && state.activeRequest === request && state.ownerAlive) {
        state.label = `done:${op.value}`;
        state.activeRequest = null;
      }
      break;
    }
    case 'moveSync':
      break;
    case 'toggleHidden':
      state.hidden = !state.hidden;
      break;
    case 'detach': {
      if (!state.connected) break;
      state.connected = false;
      if (!state.ownerAlive) break;
      if (state.activeRequest) {
        state.activeRequest.aborted = true;
        state.activeRequest.reason = 'owner-ended';
        state.activeRequest.abortCount += 1;
        state.activeRequest = null;
      }
      state.events.push('unmounted');
      state.ownerAlive = false;
      state.rootId = null;
      break;
    }
    case 'reattach': {
      if (state.connected) break;
      state.connected = true;
      state.ownerGeneration += 1;
      state.ownerAlive = true;
      state.label = 'idle';
      state.rootCounter += 1;
      state.rootId = state.rootCounter;
      state.events.push('created', 'mounted');
      state.activeRequest = null;
      break;
    }
    default:
      throw new Error(`Unknown lifecycle model op: ${op.type}`);
  }
}

function runLifecycleModel(ops) {
  const state = initialLifecycleState();
  const trace = [lifecycleSnapshot(state)];
  for (const op of ops) {
    applyLifecycleModel(state, op);
    trace.push(lifecycleSnapshot(state));
  }
  return trace;
}

let activeWait = () => {
  throw new Error('No active epoch runner');
};

function createLifecycleRunner(ElementCtor, window, tag) {
  const doc = window.document;
  const host = doc.createElement('main');
  const aside = doc.createElement('aside');
  doc.body.append(host, aside);
  const element = doc.createElement(tag);
  const events = [];
  const requests = [];
  const rootIds = new WeakMap();
  let nextRootId = 0;
  let lastOldRoot = null;

  element.addEventListener('entry', (event) => {
    events.push(event.detail);
  });

  const settle = async () => {
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  };

  const runner = {
    element,
    waitEpoch(id, signal) {
      const request = {
        id,
        signal,
        aborted: false,
        reason: null,
        resolved: false,
        abortCount: 0,
        complete: null,
      };
      const promise = new Promise((resolve) => {
        request.complete = resolve;
      });
      signal.addEventListener(
        'abort',
        () => {
          request.aborted = true;
          request.abortCount += 1;
          request.reason =
            signal.reason && typeof signal.reason === 'object' && 'status' in signal.reason
              ? signal.reason.status
              : String(signal.reason);
        },
        { once: true }
      );
      requests.push(request);
      return promise;
    },
    async mount() {
      activeWait = (id, signal) => runner.waitEpoch(id, signal);
      host.append(element);
      await settle();
    },
    async apply(op) {
      switch (op.type) {
        case 'click': {
          const root = element.firstElementChild;
          if (root)
            root.dispatchEvent(
              new window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
            );
          break;
        }
        case 'clickOld':
          if (lastOldRoot)
            lastOldRoot.dispatchEvent(
              new window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
            );
          break;
        case 'resolve': {
          const request = requests.find((item) => !item.resolved);
          if (request) {
            request.resolved = true;
            request.complete(op.value);
          }
          break;
        }
        case 'moveSync':
          if (element.isConnected) {
            aside.append(element);
            host.append(element);
          }
          break;
        case 'toggleHidden':
          element.hidden = !element.hidden;
          break;
        case 'detach':
          if (element.firstElementChild) lastOldRoot = element.firstElementChild;
          if (element.isConnected) element.remove();
          break;
        case 'reattach':
          if (!element.isConnected) host.append(element);
          break;
        default:
          throw new Error(`Unknown lifecycle op: ${op.type}`);
      }
      await settle();
    },
    snapshot() {
      const root = element.firstElementChild;
      let rootId = null;
      if (root) {
        if (!rootIds.has(root)) rootIds.set(root, ++nextRootId);
        rootId = rootIds.get(root);
      }
      let label;
      try {
        label = element.label;
      } catch (error) {
        if (error?.code === 'disposed') label = 'disposed';
        else throw error;
      }
      return {
        connected: element.isConnected,
        hidden: element.hidden,
        rootId,
        label,
        rootText: root ? root.textContent : '',
        events: [...events],
        requests: requests.map((request) => [
          request.id,
          request.aborted,
          request.reason,
          request.resolved,
          request.abortCount,
        ]),
      };
    },
    async cleanup() {
      if (element.firstElementChild) lastOldRoot = element.firstElementChild;
      if (element.isConnected) element.remove();
      await settle();
      host.remove();
      aside.remove();
    },
  };
  return runner;
}

async function runLifecycleActual(ElementCtor, window, tag, ops) {
  const runner = createLifecycleRunner(ElementCtor, window, tag);
  const trace = [];
  try {
    await runner.mount();
    trace.push(runner.snapshot());
    for (const op of ops) {
      await runner.apply(op);
      trace.push(runner.snapshot());
    }
  } finally {
    await runner.cleanup();
  }
  return trace;
}

async function compileEpochProbe(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-epoch-owner-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const entry = path.join(directory, 'epoch-probe.proto.ts');
  await writeFile(entry, EPOCH_PROBE_SOURCE);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const produced = produceComponentIR(program, {
    fileName: entry,
    exportName: 'default',
    publicName: 'EpochProbe',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  validateComponent(produced.component);
  assert.equal(
    webComponentsBlocker(analyzeComponent(produced.component, 'web-components')),
    undefined
  );
  return produced.component;
}

test('bounded lifecycle owner and physical view epoch model matches generated Web Components', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const names = [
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
  ];
  const previous = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  const component = await compileEpochProbe(t);
  const generated = emitWebComponents(component, {
    bindings: { 'fixture.wait-epoch': { module: './externs', export: 'waitEpoch' } },
  });
  const { EpochProbe } = loadModule(generated, {
    './externs': { waitEpoch: (id, signal) => activeWait(id, signal) },
  });
  const tag = 'epoch-probe-model';
  window.customElements.define(tag, EpochProbe);
  const withdrawn = window.document.createElement(tag);
  const trace = [];
  withdrawn.addEventListener('entry', (event) => trace.push(event.detail));
  await Promise.resolve();
  assert.deepEqual(trace, []);
  window.document.body.append(withdrawn);
  withdrawn.remove();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(trace.includes('mounted'), false);
  window.document.body.append(withdrawn);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(trace.slice(-2), ['created', 'mounted']);
  withdrawn.remove();
  await new Promise((resolve) => setImmediate(resolve));

  const alphabet = [
    { type: 'click' },
    { type: 'resolve', value: 'one' },
    { type: 'moveSync' },
    { type: 'toggleHidden' },
    { type: 'detach' },
    { type: 'reattach' },
    { type: 'clickOld' },
  ];
  for (const ops of boundedSequences(alphabet, 2)) {
    const label = ops.length ? ops.map(opLabel).join('>') : 'mount';
    const actual = await runLifecycleActual(EpochProbe, window, tag, ops);
    const expected = runLifecycleModel(ops);
    assert.deepEqual(compareTraces(actual, expected, label), [], label);
  }

  const replacementScenario = [
    { type: 'click' },
    { type: 'moveSync' },
    { type: 'toggleHidden' },
    { type: 'toggleHidden' },
    { type: 'resolve', value: 'after-move' },
    { type: 'click' },
    { type: 'detach' },
    { type: 'clickOld' },
    { type: 'reattach' },
    { type: 'resolve', value: 'late-old' },
    { type: 'clickOld' },
    { type: 'click' },
    { type: 'resolve', value: 'new' },
    { type: 'detach' },
  ];
  const actual = await runLifecycleActual(EpochProbe, window, tag, replacementScenario);
  const expected = runLifecycleModel(replacementScenario);
  assert.deepEqual(compareTraces(actual, expected, 'replacement-scenario'), []);

  // The concrete lifecycle invariants are visible in the fixed scenario.
  const afterMoveResolve = actual[5];
  assert.equal(afterMoveResolve.label, 'done:after-move');
  assert.equal(afterMoveResolve.rootText, 'done:after-move');
  const afterFirstDetach = actual[7];
  assert.equal(afterFirstDetach.label, 'disposed');
  assert.equal(afterFirstDetach.rootId, null);
  assert.deepEqual(afterFirstDetach.events, ['created', 'mounted', 'unmounted']);
  assert.deepEqual(afterFirstDetach.requests[1], ['click', true, 'owner-ended', false, 1]);
  const afterLateResolve = actual[10];
  assert.equal(afterLateResolve.label, 'idle');
  assert.equal(afterLateResolve.rootText, 'idle');
  assert.equal(afterLateResolve.requests[1][3], true);
  const final = actual.at(-1);
  assert.deepEqual(final.events, [
    'created',
    'mounted',
    'unmounted',
    'created',
    'mounted',
    'unmounted',
  ]);
  assert.equal(final.label, 'disposed');
  assert.equal(final.requests.length, 3);
  assert.deepEqual(final.requests[2], ['click', false, null, true, 0]);
});

function createGeometryHarness(mode) {
  const state = { observers: [], activeObserver: null, activeRoot: null };
  registry = state;
  const samples = [];
  const frames = [];
  const controllers = [];
  const geometry = new ViewGeometry(mode);

  const attachRoot = (width) => {
    const root = {
      isConnected: true,
      hidden: false,
      width,
      getClientRects() {
        return this.isConnected && !this.hidden ? [{}] : [];
      },
      getBoundingClientRect() {
        return { width: this.width, height: 20 };
      },
    };
    const controller = new AbortController();
    controllers.push({ controller, aborted: false });
    geometry.attach(root, controller.signal, (sample) => samples.push({ ...sample }));
    geometry.listen(controller.signal, (frame) =>
      frames.push({
        generation: frame.generation,
        revision: frame.revision,
        width: frame.bounds.width,
        measurable: frame.measurable,
      })
    );
    state.activeRoot = root;
    return root;
  };

  attachRoot(80);

  return {
    geometry,
    state,
    controllers,
    apply(op) {
      if (op.length > 1 && op[0] === 'p' && /^p\d+$/.test(op)) {
        geometry.publish(Number(op.slice(1)));
        return;
      }
      if (op.length > 1 && op[0] === 'c' && /^c\d+$/.test(op)) {
        geometry.commit(Number(op.slice(1)));
        return;
      }
      switch (op) {
        case 'replace':
          attachRoot(120);
          break;
        case 'resize':
          state.activeObserver?.fire();
          break;
        case 'grow':
          if (state.activeRoot) state.activeRoot.width += 40;
          state.activeObserver?.fire();
          break;
        case 'disconnect':
          if (state.activeRoot) state.activeRoot.isConnected = false;
          break;
        case 'reconnect':
          if (state.activeRoot) state.activeRoot.isConnected = true;
          break;
        case 'unavailable':
          geometry.unavailable();
          break;
        case 'abort': {
          const latest = controllers.at(-1);
          if (latest && !latest.aborted) {
            latest.aborted = true;
            latest.controller.abort();
          }
          break;
        }
        case 'abortOld': {
          const first = controllers[0];
          if (first && !first.aborted) {
            first.aborted = true;
            first.controller.abort();
          }
          break;
        }
        case 'staleResize':
          state.observers[0]?.fire();
          break;
        default:
          throw new Error(`Unknown geometry op: ${op}`);
      }
    },
    snapshot() {
      const current = geometry.current();
      return {
        current: current
          ? {
              generation: current.generation,
              revision: current.revision,
              width: current.bounds.width,
              measurable: current.measurable,
            }
          : null,
        samples: samples.map((sample) => ({ ...sample })),
        frames: frames.map((frame) => ({ ...frame })),
      };
    },
  };
}

let registry = { observers: [], activeObserver: null, activeRoot: null };

class FakeResizeObserver {
  constructor(callback) {
    this.callback = callback;
    this.disconnected = false;
    registry.observers.push(this);
  }
  observe(root) {
    this.root = root;
    registry.activeObserver = this;
  }
  disconnect() {
    this.disconnected = true;
    if (registry.activeObserver === this) registry.activeObserver = null;
  }
  fire() {
    this.callback();
  }
}

function createGeometryModel(mode) {
  const model = {
    mode,
    generation: 1,
    disposed: false,
    published: -1,
    committed: -1,
    lastQueued: -1,
    pending: [],
    root: null,
    frame: null,
    lastAck: null,
    samples: [],
    frames: [],
    listenerEpoch: null,
    observerEpoch: null,
    controllers: [],
    lastController: null,
  };

  const dispose = () => {
    if (model.disposed) return;
    model.disposed = true;
    model.generation += 1;
    model.root = null;
    model.frame = null;
    model.lastAck = null;
    model.committed = -1;
    model.published = -1;
    model.lastQueued = -1;
    model.pending = [];
    model.listenerEpoch = null;
    model.observerEpoch = null;
  };

  const current = () =>
    model.frame && model.root && model.root.connected && model.frame.revision === model.published
      ? model.frame
      : undefined;

  const unavailable = () => {
    if (model.disposed || model.root?.connected) return;
    model.frame = null;
    model.lastAck = null;
    const generation = model.generation;
    const revision = Math.max(0, model.committed);
    for (const requested of model.pending.splice(0)) {
      if (model.disposed || generation !== model.generation) break;
      model.samples.push({
        generation,
        revision,
        requested,
        status: 'host-unavailable',
        measurable: false,
        width: 0,
        height: 0,
      });
    }
  };

  const deliver = (frame, ready) => {
    const { generation, revision, width, height, measurable } = frame;
    for (const requested of ready) {
      if (model.disposed || generation !== model.generation) return;
      const status = !model.root?.connected
        ? 'host-unavailable'
        : model.mode === 'exact' && requested !== revision
          ? 'superseded'
          : 'acknowledged';
      const ack = status === 'acknowledged';
      const facts = {
        generation,
        revision,
        requested,
        status,
        measurable: ack && measurable,
        width: ack && measurable ? width : 0,
        height: ack && measurable ? height : 0,
      };
      if (ack && model.frame === frame) model.lastAck = facts;
      model.samples.push(facts);
    }
    if (model.listenerEpoch === frame.generation && current() === frame)
      model.frames.push({
        generation,
        revision,
        width: frame.width,
        measurable: frame.measurable,
      });
  };

  const measure = (revision, resized) => {
    const root = model.root;
    const generation = model.generation;
    const width = root.width;
    const height = 20;
    const measurable = true;
    model.committed = revision;
    const ready = [];
    if (!resized) {
      let kept = 0;
      for (const request of model.pending) {
        if (request <= revision) ready.push(request);
        else model.pending[kept++] = request;
      }
      model.pending.length = kept;
    }
    const frame = { generation, revision, width, height, measurable };
    model.frame = frame;
    const last = model.lastAck;
    if (
      resized &&
      last?.revision === revision &&
      (last.measurable !== measurable || last.width !== width || last.height !== height)
    )
      ready.push(last.requested);
    deliver(frame, ready);
  };

  const fireObserver = (epoch) => {
    if (model.disposed || epoch !== model.generation) return;
    if (model.committed !== model.published || model.committed < 0) return;
    if (!model.root?.connected) {
      unavailable();
      return;
    }
    measure(model.committed, true);
  };

  const abortController = (entry) => {
    if (!entry || entry.aborted) return;
    entry.aborted = true;
    if (!model.disposed && entry.epoch === model.generation) dispose();
  };

  const attach = (width) => {
    if (model.root) dispose();
    model.disposed = false;
    const epoch = model.generation;
    model.root = { connected: true, width };
    model.pending = [];
    model.frame = null;
    model.lastAck = null;
    model.listenerEpoch = epoch;
    model.observerEpoch = epoch;
    const controller = { epoch, aborted: false };
    model.controllers.push(controller);
    model.lastController = controller;
  };

  attach(80);

  return {
    apply(op) {
      if (/^p\d+$/.test(op)) {
        const revision = Number(op.slice(1));
        if (model.disposed || revision < model.published) return;
        model.published = revision;
        if (revision !== model.lastQueued) {
          model.lastQueued = revision;
          model.pending.push(revision);
        }
        return;
      }
      if (/^c\d+$/.test(op)) {
        const revision = Number(op.slice(1));
        if (model.disposed || revision < model.committed || revision > model.published) return;
        if (!model.root?.connected) {
          unavailable();
          return;
        }
        measure(revision, false);
        return;
      }
      switch (op) {
        case 'replace':
          attach(120);
          break;
        case 'resize':
          if (!model.disposed && model.observerEpoch !== null) fireObserver(model.observerEpoch);
          break;
        case 'grow':
          if (model.root) model.root.width += 40;
          if (!model.disposed && model.observerEpoch !== null) fireObserver(model.observerEpoch);
          break;
        case 'disconnect':
          if (model.root) model.root.connected = false;
          break;
        case 'reconnect':
          if (model.root) model.root.connected = true;
          break;
        case 'unavailable':
          unavailable();
          break;
        case 'abort':
          abortController(model.lastController);
          break;
        case 'abortOld':
          abortController(model.controllers[0]);
          break;
        case 'staleResize':
          fireObserver(1);
          break;
        default:
          throw new Error(`Unknown geometry op: ${op}`);
      }
    },
    snapshot() {
      const frame = current();
      return {
        current: frame
          ? {
              generation: frame.generation,
              revision: frame.revision,
              width: frame.width,
              measurable: frame.measurable,
            }
          : null,
        samples: model.samples.map((sample) => ({ ...sample })),
        frames: model.frames.map((entry) => ({ ...entry })),
      };
    },
  };
}

function runGeometryTrace(mode, ops) {
  const harness = createGeometryHarness(mode);
  const model = createGeometryModel(mode);
  const actual = [harness.snapshot()];
  const expected = [model.snapshot()];
  for (const op of ops) {
    harness.apply(op);
    model.apply(op);
    actual.push(harness.snapshot());
    expected.push(model.snapshot());
  }
  return { actual, expected };
}

test('bounded view geometry model matches superseded revisions, generations and late acknowledgements', (t) => {
  const previous = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeResizeObserver;
  t.after(() => {
    if (previous) globalThis.ResizeObserver = previous;
    else delete globalThis.ResizeObserver;
  });

  const alphabet = ['p1', 'p2', 'c1', 'c2', 'resize', 'replace', 'abort'];
  for (const mode of ['exact', 'at-least']) {
    for (const ops of boundedSequences(alphabet, 2)) {
      const label = `${mode}:${ops.length ? ops.join('>') : 'mount'}`;
      const { actual, expected } = runGeometryTrace(mode, ops);
      assert.deepEqual(compareTraces(actual, expected, label), [], label);
    }
  }

  const fixedOps = [
    'p1',
    'p2',
    'c2',
    'c1',
    'grow',
    'disconnect',
    'p3',
    'c3',
    'reconnect',
    'resize',
    'replace',
    'p1',
    'p2',
    'c2',
    'abortOld',
    'staleResize',
    'abort',
    'p1',
    'c1',
    'replace',
    'p1',
    'c1',
    'abortOld',
  ];
  for (const mode of ['exact', 'at-least']) {
    const { actual, expected } = runGeometryTrace(mode, fixedOps);
    assert.deepEqual(compareTraces(actual, expected, `${mode}:fixed`), [], mode);
    const final = actual.at(-1);
    assert.equal(final.current.generation, 3);
    assert.equal(final.current.revision, 1);
    assert.equal(final.current.width, 120);
    const gen1 = actual
      .flatMap((snapshot) => snapshot.samples)
      .filter((sample) => sample.generation === 1);
    assert.ok(gen1.some((sample) => sample.requested === 1 && sample.revision === 2));
    assert.equal(
      gen1.find((sample) => sample.requested === 1).status,
      mode === 'exact' ? 'superseded' : 'acknowledged'
    );
    assert.ok(
      gen1.some((sample) => sample.status === 'host-unavailable' && sample.requested === 3)
    );
  }
});

test('negative controls reject stale lifecycle writes, duplicate cleanup and superseded/old-generation acknowledgements', (t) => {
  const previous = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeResizeObserver;
  t.after(() => {
    if (previous) globalThis.ResizeObserver = previous;
    else delete globalThis.ResizeObserver;
  });

  const lifecycleOps = [
    { type: 'click' },
    { type: 'moveSync' },
    { type: 'toggleHidden' },
    { type: 'toggleHidden' },
    { type: 'resolve', value: 'after-move' },
    { type: 'click' },
    { type: 'detach' },
    { type: 'clickOld' },
    { type: 'reattach' },
    { type: 'resolve', value: 'late-old' },
    { type: 'clickOld' },
    { type: 'click' },
    { type: 'resolve', value: 'new' },
    { type: 'detach' },
  ];
  const expectedLifecycle = runLifecycleModel(lifecycleOps);

  const staleWrite = structuredClone(expectedLifecycle);
  staleWrite[10].label = 'done:late-old';
  staleWrite[10].rootText = 'done:late-old';
  assert.ok(compareTraces(staleWrite, expectedLifecycle, 'stale-lifecycle-write').length > 0);

  const duplicateCleanup = structuredClone(expectedLifecycle);
  duplicateCleanup[7].events.push('unmounted');
  assert.ok(compareTraces(duplicateCleanup, expectedLifecycle, 'duplicate-cleanup').length > 0);

  const leakedOldTask = structuredClone(expectedLifecycle);
  leakedOldTask[11].requests.push(['click', false, null, false, 0]);
  assert.ok(compareTraces(leakedOldTask, expectedLifecycle, 'leaked-old-task').length > 0);

  const geometryOps = [
    'p1',
    'p2',
    'c2',
    'c1',
    'grow',
    'disconnect',
    'p3',
    'c3',
    'reconnect',
    'resize',
    'replace',
    'p1',
    'p2',
    'c2',
    'abortOld',
    'staleResize',
    'abort',
    'p1',
    'c1',
    'replace',
    'p1',
    'c1',
    'abortOld',
  ];
  const { expected: expectedGeometry } = runGeometryTrace('exact', geometryOps);

  const acceptedSuperseded = structuredClone(expectedGeometry);
  acceptedSuperseded[3].samples[0].status = 'acknowledged';
  acceptedSuperseded[3].samples[0].measurable = true;
  acceptedSuperseded[3].samples[0].width = 80;
  acceptedSuperseded[3].samples[0].height = 20;
  assert.ok(compareTraces(acceptedSuperseded, expectedGeometry, 'accepted-superseded').length > 0);

  const staleObserver = structuredClone(expectedGeometry);
  staleObserver[16].samples.push({
    generation: 1,
    revision: 2,
    requested: 2,
    status: 'acknowledged',
    measurable: true,
    width: 120,
    height: 20,
  });
  assert.ok(compareTraces(staleObserver, expectedGeometry, 'stale-observer').length > 0);

  const oldGeneration = structuredClone(expectedGeometry);
  oldGeneration.at(-1).current.generation = 1;
  oldGeneration.at(-1).samples.at(-1).generation = 1;
  assert.ok(compareTraces(oldGeneration, expectedGeometry, 'old-generation').length > 0);
});
