import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { lowerReference } from './reference/lower.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'task-plan-policies.proto.ts', start: 0, end: 1 };
const bind = (id, type, name = id) => ({ id, name, type, source });
const ref = (id) => ({ kind: 'ref', id });
const state = (id) => ({ kind: 'state', id });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const cat = (...parts) =>
  parts.reduce((left, right) => ({ kind: 'bin', op: 'concat', left, right }));
const field = (value, name) => ({ kind: 'field', value, field: name });
const stmt = (kind, fields = {}) => ({ kind, ...fields, source });
const set = (target, value) => stmt('set', { target, value });
const ret = () => stmt('return');
const call = (fn, effect, args = []) => stmt('call', { fn, effect, args });
const behavior = (id, type, phase, body, params = []) => ({
  binding: bind(id, type),
  type,
  phase,
  body,
  params,
  dependencies: [],
});
const ok = (value) => ({ kind: 'ok', value });
const err = (error) => ({ kind: 'err', error });

function policyProgram(policy) {
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: `policy-probe-${policy}`,
    name: 'PolicyProbe',
    source,
    types: [
      { kind: 'record', fields: [{ name: 'value', type: 'text', source }], source },
      { kind: 'record', fields: [{ name: 'error', type: 'text', source }], source },
      {
        kind: 'tagged',
        discriminant: 'kind',
        cases: [
          { tag: 'ok', payload: 'data:0', source },
          { tag: 'err', payload: 'data:1', source },
        ],
        source,
      },
    ],
    keys: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    capabilities: [],
    created: [],
    fields: [{ kind: 'state', binding: bind('log', 'text'), init: 'empty' }],
    signals: [],
    projections: [{ name: 'log', fn: 'readLog' }],
    actions: [
      { name: 'beginWork', fn: 'beginWork' },
      { name: 'cancelWork', fn: 'cancelWork' },
    ],
    tasks: [{ fn: 'work', policy, source }],
    externs: [
      {
        binding: bind('load', 'data:2'),
        name: 'fixture.policy-load',
        params: [bind('label', 'text')],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['react', 'vue2', 'vue3', 'web-components'],
      },
    ],
    behaviors: [
      behavior('empty', 'text', 'init', [stmt('return', { value: text('') })]),
      behavior('readLog', 'text', 'pure', [stmt('return', { value: state('log') })], [], ['log']),
      behavior(
        'beginWork',
        'unit',
        'action',
        [call('work', 'start', [ref('beginLabel')]), ret()],
        [bind('beginLabel', 'text')]
      ),
      behavior('cancelWork', 'unit', 'action', [call('work', 'cancel'), ret()]),
      behavior(
        'work',
        'unit',
        'task',
        [
          stmt('await', {
            extern: 'load',
            args: [cat(ref('taskLabel'), text(':1'))],
            binding: bind('first', 'data:2'),
          }),
          {
            kind: 'match',
            mode: 'tagged',
            discriminant: 'kind',
            value: ref('first'),
            source,
            cases: [
              {
                tag: 'ok',
                binding: bind('firstOk', 'data:0'),
                body: [
                  set(
                    'log',
                    cat(
                      state('log'),
                      ref('taskLabel'),
                      text(':ok1:'),
                      field(ref('firstOk'), 'value'),
                      text(';')
                    )
                  ),
                ],
              },
              {
                tag: 'err',
                binding: bind('firstErr', 'data:1'),
                body: [
                  set(
                    'log',
                    cat(
                      state('log'),
                      ref('taskLabel'),
                      text(':err1:'),
                      field(ref('firstErr'), 'error'),
                      text(';')
                    )
                  ),
                ],
              },
            ],
          },
          stmt('await', {
            extern: 'load',
            args: [cat(ref('taskLabel'), text(':2'))],
            binding: bind('second', 'data:2'),
          }),
          {
            kind: 'match',
            mode: 'tagged',
            discriminant: 'kind',
            value: ref('second'),
            source,
            cases: [
              {
                tag: 'ok',
                binding: bind('secondOk', 'data:0'),
                body: [
                  set(
                    'log',
                    cat(
                      state('log'),
                      ref('taskLabel'),
                      text(':ok2:'),
                      field(ref('secondOk'), 'value'),
                      text(';')
                    )
                  ),
                ],
              },
              {
                tag: 'err',
                binding: bind('secondErr', 'data:1'),
                body: [
                  set(
                    'log',
                    cat(
                      state('log'),
                      ref('taskLabel'),
                      text(':err2:'),
                      field(ref('secondErr'), 'error'),
                      text(';')
                    )
                  ),
                ],
              },
            ],
          },
          ret(),
        ],
        [bind('taskLabel', 'text')]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'readLog', source }],
      source,
    },
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function loadGenerated(code, load) {
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === './policy-loader' ? { load } : require(name)),
    module,
    module.exports
  );
  return module.exports.PolicyProbe;
}

function request(snapshot, label) {
  return snapshot.requests.find(([current]) => current === label);
}

function step(trace, name) {
  const found = trace.find((entry) => entry.name === name);
  assert.ok(found, `missing trace step ${name}`);
  return found;
}

function assertLatest(trace) {
  const afterB = step(trace, 'begin B');
  assert.deepEqual(request(afterB, 'A:1'), ['A:1', true, 'pending']);
  assert.deepEqual(request(afterB, 'B:1'), ['B:1', false, 'pending']);
  const afterBFirst = step(trace, 'resolve B:1 err');
  assert.equal(afterBFirst.log, 'B:err1:badB1;');
  assert.deepEqual(request(afterBFirst, 'B:2'), ['B:2', false, 'pending']);
  const afterC = step(trace, 'begin C');
  assert.deepEqual(request(afterC, 'B:2'), ['B:2', true, 'pending']);
  assert.deepEqual(request(afterC, 'C:1'), ['C:1', false, 'pending']);
  assert.equal(step(trace, 'resolve stale B:2').log, afterC.log);
  const cancelled = step(trace, 'cancelWork');
  assert.deepEqual(request(cancelled, 'C:2'), ['C:2', true, 'pending']);
  assert.equal(step(trace, 'resolve late C:2').log, cancelled.log);
  const afterE = step(trace, 'begin E');
  assert.deepEqual(request(afterE, 'D:1'), ['D:1', true, 'pending']);
  assert.deepEqual(request(afterE, 'E:1'), ['E:1', false, 'pending']);
  assert.equal(step(trace, 'resolve E:2 err').log, 'B:err1:badB1;C:ok1:c1;E:ok1:e1;E:err2:badE2;');
}

function assertSerial(trace) {
  const afterB = step(trace, 'begin B');
  assert.deepEqual(
    afterB.requests.map(([label]) => label),
    ['A:1'],
    'the second serial call must wait before issuing its first await'
  );
  const afterA = step(trace, 'resolve A:1 ok');
  assert.equal(afterA.log, 'A:ok1:a1;');
  assert.deepEqual(request(afterA, 'A:2'), ['A:2', false, 'pending']);
  assert.equal(request(afterA, 'B:1'), undefined);
  const cancelled = step(trace, 'cancelWork');
  assert.deepEqual(request(cancelled, 'A:2'), ['A:2', true, 'pending']);
  assert.equal(request(cancelled, 'B:1'), undefined);
  assert.equal(step(trace, 'resolve late A:2').log, 'A:ok1:a1;');
  const afterD = step(trace, 'begin D');
  assert.equal(request(afterD, 'D:1'), undefined);
  assert.deepEqual(request(afterD, 'C:1'), ['C:1', false, 'pending']);
  const afterC = step(trace, 'resolve C:2 ok');
  assert.equal(afterC.log, 'A:ok1:a1;C:err1:c1bad;C:ok2:c2;');
  assert.deepEqual(request(afterC, 'D:1'), ['D:1', false, 'pending']);
  assert.equal(
    step(trace, 'resolve D:2 err').log,
    'A:ok1:a1;C:err1:c1bad;C:ok2:c2;D:ok1:d1;D:err2:d2bad;'
  );
}

function assertParallel(trace) {
  const afterB = step(trace, 'begin B');
  assert.deepEqual(request(afterB, 'A:1'), ['A:1', false, 'pending']);
  assert.deepEqual(request(afterB, 'B:1'), ['B:1', false, 'pending']);
  const afterBFirst = step(trace, 'resolve B:1 ok');
  assert.equal(afterBFirst.log, 'B:ok1:b1;');
  assert.deepEqual(request(afterBFirst, 'B:2'), ['B:2', false, 'pending']);
  const afterAFirst = step(trace, 'resolve A:1 err');
  assert.equal(afterAFirst.log, 'B:ok1:b1;A:err1:a1bad;');
  assert.deepEqual(request(afterAFirst, 'A:2'), ['A:2', false, 'pending']);
  const cancelled = step(trace, 'cancelWork');
  assert.deepEqual(request(cancelled, 'A:2'), ['A:2', true, 'pending']);
  assert.deepEqual(request(cancelled, 'B:2'), ['B:2', true, 'pending']);
  assert.equal(step(trace, 'resolve late B:2').log, afterAFirst.log);
  assert.equal(step(trace, 'resolve late A:2').log, afterAFirst.log);
  const afterD = step(trace, 'begin D');
  assert.deepEqual(request(afterD, 'C:1'), ['C:1', false, 'pending']);
  assert.deepEqual(request(afterD, 'D:1'), ['D:1', false, 'pending']);
  assert.equal(
    step(trace, 'resolve D:2 ok').log,
    'B:ok1:b1;A:err1:a1bad;D:err1:d1bad;C:ok1:c1;C:ok2:c2;D:ok2:d2;'
  );
}

const checks = { latest: assertLatest, serial: assertSerial, parallel: assertParallel };

function selectedPolicy(trace) {
  const actions = trace.filter((entry) => /^(begin|cancel)/.test(entry.name));
  assert.ok(actions.length > 0);
  for (const entry of actions) assert.equal(entry.status, 'committed', entry.name);
}

async function referenceTrace(ir, policy) {
  const requests = [];
  const instance = lowerReference(ir)({
    externs: {
      load: (label, signal) =>
        new Promise((resolve) => requests.push({ label, signal, resolve, resolved: false })),
    },
  });
  const handle = instance.handle;
  const trace = [];
  const record = async (name, action) => {
    const result = action();
    await flush();
    trace.push({
      name,
      status: result?.status ?? null,
      log: handle.log,
      requests: requests.map(({ label, signal, resolved }) => [
        label,
        resolved ? false : signal.aborted,
        resolved ? 'resolved' : 'pending',
      ]),
    });
  };
  try {
    await runPolicy(policy, handle, requests, record);
    return trace;
  } finally {
    instance.dispose();
    await flush();
  }
}

async function generatedTrace(sourceCode, policy, tag) {
  const requests = [];
  const load = (label, signal) =>
    new Promise((resolve) => requests.push({ label, signal, resolve, resolved: false }));
  const Probe = loadGenerated(sourceCode, load);
  window.customElements.define(tag, Probe);
  const handle = window.document.createElement(tag);
  window.document.body.append(handle);
  const trace = [];
  const record = async (name, action) => {
    const result = action();
    await flush();
    trace.push({
      name,
      status: result?.status ?? null,
      log: handle.log,
      requests: requests.map(({ label, signal, resolved }) => [
        label,
        resolved ? false : signal.aborted,
        resolved ? 'resolved' : 'pending',
      ]),
    });
  };
  try {
    await runPolicy(policy, handle, requests, record);
    return trace;
  } finally {
    handle.remove();
    await flush();
  }
}

async function runPolicy(policy, handle, requests, record) {
  const resolve = (label, value) => {
    const pending = requests.find((request) => request.label === label && !request.resolved);
    // A negative-control mutant may never issue this request. Its divergence is already in
    // the trace, so keep walking the same scenario instead of masking it with a harness throw.
    if (!pending) return;
    pending.resolved = true;
    pending.resolve(value);
  };
  if (policy === 'latest') {
    await record('begin A', () => handle.beginWork('A'));
    await record('begin B', () => handle.beginWork('B'));
    await record('resolve stale A:1', () => resolve('A:1', ok('staleA1')));
    await record('resolve B:1 err', () => resolve('B:1', err('badB1')));
    await record('begin C', () => handle.beginWork('C'));
    await record('resolve stale B:2', () => resolve('B:2', ok('staleB2')));
    await record('resolve C:1 ok', () => resolve('C:1', ok('c1')));
    await record('cancelWork', () => handle.cancelWork());
    await record('resolve late C:2', () => resolve('C:2', ok('lateC2')));
    await record('begin D', () => handle.beginWork('D'));
    await record('begin E', () => handle.beginWork('E'));
    await record('resolve stale D:1', () => resolve('D:1', ok('staleD1')));
    await record('resolve E:1 ok', () => resolve('E:1', ok('e1')));
    await record('resolve E:2 err', () => resolve('E:2', err('badE2')));
  } else if (policy === 'serial') {
    await record('begin A', () => handle.beginWork('A'));
    await record('begin B', () => handle.beginWork('B'));
    await record('resolve A:1 ok', () => resolve('A:1', ok('a1')));
    await record('cancelWork', () => handle.cancelWork());
    await record('resolve late A:2', () => resolve('A:2', ok('lateA2')));
    await record('begin C', () => handle.beginWork('C'));
    await record('begin D', () => handle.beginWork('D'));
    await record('resolve C:1 err', () => resolve('C:1', err('c1bad')));
    await record('resolve C:2 ok', () => resolve('C:2', ok('c2')));
    await record('resolve D:1 ok', () => resolve('D:1', ok('d1')));
    await record('resolve D:2 err', () => resolve('D:2', err('d2bad')));
  } else {
    await record('begin A', () => handle.beginWork('A'));
    await record('begin B', () => handle.beginWork('B'));
    await record('resolve B:1 ok', () => resolve('B:1', ok('b1')));
    await record('resolve A:1 err', () => resolve('A:1', err('a1bad')));
    await record('cancelWork', () => handle.cancelWork());
    await record('resolve late B:2', () => resolve('B:2', ok('lateB2')));
    await record('resolve late A:2', () => resolve('A:2', err('lateA2')));
    await record('begin C', () => handle.beginWork('C'));
    await record('begin D', () => handle.beginWork('D'));
    await record('resolve D:1 err', () => resolve('D:1', err('d1bad')));
    await record('resolve C:1 ok', () => resolve('C:1', ok('c1')));
    await record('resolve C:2 ok', () => resolve('C:2', ok('c2')));
    await record('resolve D:2 ok', () => resolve('D:2', ok('d2')));
  }
}

function swapPolicy(code, policy) {
  const other = policy === 'parallel' ? 'serial' : 'parallel';
  const mutated = code.replace(
    new RegExp(`(new OwnedTaskGroup<[^>]+>\\()\\s*"${policy}"`),
    `$1"${other}"`
  );
  assert.notEqual(mutated, code, `${policy} generated task group policy missing`);
  return mutated;
}

function dropCancel(code) {
  const mutated = code.replace(/[\w$.#]+\.cancel\([^;]*\);/g, '/* dropped cancel */;');
  assert.notEqual(mutated, code, 'generated task cancellation call missing');
  return mutated;
}

test('task plans match the reference across policies, awaits, cancellation and typed results', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const globals = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'CustomEvent',
    'Node',
    'navigator',
  ];
  const previous = new Map(
    globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const name of globals)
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

  for (const policy of ['latest', 'serial', 'parallel']) {
    const ir = policyProgram(policy);
    const code = emitWebComponents(ir, {
      bindings: { 'fixture.policy-load': { module: './policy-loader', export: 'load' } },
    });
    const expected = await referenceTrace(ir, policy);
    const actual = await generatedTrace(code, policy, `task-policy-${policy}-native`);
    assert.deepEqual(actual, expected, `${policy} reference differential`);
    checks[policy](actual);
    selectedPolicy(actual);

    const policyMutant = await generatedTrace(
      swapPolicy(code, policy),
      policy,
      `task-policy-${policy}-policy-mutant`
    );
    assert.notDeepEqual(
      policyMutant,
      expected,
      `${policy} policy mutation must be caught by the differential`
    );

    const cancelMutant = await generatedTrace(
      dropCancel(code),
      policy,
      `task-policy-${policy}-cancel-mutant`
    );
    assert.notDeepEqual(
      cancelMutant,
      expected,
      `${policy} cancellation mutation must be caught by the differential`
    );
  }
});
