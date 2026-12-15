import assert from 'node:assert/strict';
import test from 'node:test';
import { readBaseline } from './golden/archive.mjs';
import { lowerReference } from './reference/lower.mjs';
import { EXPECTED, SELECTED_SNAPSHOTS } from './reference/semantic-expectations.mjs';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { openTabsServer } from './consumers/react/tabs-server.mjs';

const golden = readBaseline();

function entry(snapshot, name) {
  const text = golden.get(`${snapshot}/${name}`);
  assert.notEqual(text, undefined, `${snapshot} has no golden ${name}`);
  return text;
}

function componentIR(snapshot) {
  const text = entry(snapshot, 'ir.json.golden');
  const ir = JSON.parse(text);
  assert.equal(ir.version, 6, `${snapshot}: unexpected ComponentIR version`);
  assert.equal(typeof ir.id, 'string', `${snapshot}: ComponentIR has no id`);
  return ir;
}

function named(list, name, what) {
  const item = list.find((candidate) => candidate.name === name);
  assert.ok(item, `missing ${what} ${name}`);
  return item;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function deferredExtern() {
  const calls = [];
  return {
    calls,
    load(id, signal) {
      return new Promise((resolve) => calls.push({ id, signal, resolve }));
    },
  };
}

async function settle(calls, id, value) {
  const index = calls.findIndex((call) => call.id === id);
  assert.notEqual(index, -1, `no pending external call for ${id}`);
  const [call] = calls.splice(index, 1);
  call.resolve(value);
  await tick();
}

test('golden semantics: conditional text and press dispatch on a React local counter', (t) => {
  const snapshot = SELECTED_SNAPSHOTS.reactLocalCounter;
  const root = lowerReference(componentIR(snapshot))();
  t.after(() => root.dispose());

  assert.equal(root.text, EXPECTED.localCounterText[0]);
  for (const [index, status] of EXPECTED.localCounterStatuses.entries()) {
    const receipt = root.dispatch('press.commit');
    assert.equal(receipt.status, status);
    assert.equal(root.text, EXPECTED.localCounterText[index + 1]);
  }
});

test('golden semantics: an action updates the projected state it owns', (t) => {
  const snapshot = SELECTED_SNAPSHOTS.backendLocalCounter;
  const ir = componentIR(snapshot);
  const initial = named(ir.props, 'initial', 'prop').id;
  const root = lowerReference(ir)({ props: { [initial]: EXPECTED.backendCounter[0] } });
  t.after(() => root.dispose());

  assert.equal(root.handle.count, EXPECTED.backendCounter[0]);
  for (const expected of EXPECTED.backendCounter.slice(1)) {
    assert.deepEqual(root.handle.increment(), { status: 'committed' });
    assert.equal(root.handle.count, expected);
  }
});

test('golden semantics: keyed children keep identity and state across reorder and removal', async (t) => {
  const snapshot = SELECTED_SNAPSHOTS.keyedTaskIdentity;
  const ir = componentIR(snapshot);
  const first = named(ir.props, 'first', 'prop').id;
  const second = named(ir.props, 'second', 'prop').id;
  const zone = ir.keys.find((key) => key.debugName === 'keyed-item-zone').binding.id;
  const load = ir.externs.find((item) => item.name === 'fixture.load-keyed-item').binding.id;
  const deferred = deferredExtern();
  const root = lowerReference(ir)({
    props: { [first]: 'A', [second]: 'B' },
    context: { [zone]: 'Z1' },
    externs: { [load]: deferred.load },
  });
  t.after(() => root.dispose());

  assert.equal(root.text, EXPECTED.keyed.mount);
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['A', 'B']
  );
  const a = root.child('A');
  const b = root.child('B');
  assert.ok(a, 'A child is mounted');
  assert.ok(b, 'B child is mounted');

  await settle(deferred.calls, 'A', 'a1');
  await settle(deferred.calls, 'B', 'b1');
  assert.equal(root.text, EXPECTED.keyed.answered);
  assert.equal(a.handle.answer, EXPECTED.keyed.answers.A);
  assert.equal(b.handle.answer, EXPECTED.keyed.answers.B);

  root.updateProps({ [first]: 'B', [second]: 'A' });
  assert.equal(root.child('A'), a);
  assert.equal(root.child('B'), b);
  assert.equal(root.text, EXPECTED.keyed.reordered);

  root.updateProps({ [first]: 'C', [second]: 'B' });
  assert.equal(root.child('A'), undefined);
  assert.equal(root.child('B'), b);
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['C']
  );
  assert.equal(root.text, EXPECTED.keyed.removed);

  await settle(deferred.calls, 'C', 'c1');
  assert.equal(root.text, EXPECTED.keyed.answeredC);
  assert.equal(b.handle.answer, EXPECTED.keyed.answers.B);

  root.bindContext({ [zone]: 'Z2' });
  assert.equal(root.text, EXPECTED.keyed.contextual);
});

test('golden semantics: a Context provider reaches the child and updates it live', (t) => {
  const snapshot = SELECTED_SNAPSHOTS.contextRead;
  const ir = componentIR(snapshot);
  const seed = named(ir.props, 'seed', 'prop').id;
  const root = lowerReference(ir)({ props: { [seed]: 'seed' } });
  t.after(() => root.dispose());

  const child = root.child('stable');
  assert.ok(child, 'context reader is mounted');
  assert.equal(root.text, EXPECTED.context.initialText);
  assert.equal(root.handle.value, 'seed');
  assert.equal(child.handle.initial, EXPECTED.context.initial);
  assert.equal(child.handle.current, EXPECTED.context.currentBefore);

  assert.deepEqual(root.handle.select('next'), { status: 'committed' });
  assert.equal(root.child('stable'), child);
  assert.equal(root.text, EXPECTED.context.selectedText);
  assert.equal(root.handle.value, 'next');
  assert.equal(child.handle.initial, EXPECTED.context.initial);
  assert.equal(child.handle.current, EXPECTED.context.currentAfter);
});

test('golden semantics: a serial child task captures Context before awaiting', async (t) => {
  const snapshot = SELECTED_SNAPSHOTS.contextTask;
  const ir = componentIR(snapshot);
  const wait = ir.externs.find((item) => item.name === 'fixture.context-turn').binding.id;
  const deferred = deferredExtern();
  const root = lowerReference(ir)({ externs: { [wait]: deferred.load } });
  t.after(() => root.dispose());

  const child = root.child('stable');
  assert.ok(child, 'task child is mounted');
  assert.equal(root.text, '');

  assert.deepEqual(child.handle.start(), { status: 'committed' });
  assert.deepEqual(child.handle.start(), { status: 'committed' });
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    [EXPECTED.contextTask.queuedCall]
  );

  await settle(deferred.calls, EXPECTED.contextTask.queuedCall, 'turn1');
  assert.equal(child.handle.log, EXPECTED.contextTask.firstLog);
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    [EXPECTED.contextTask.queuedCall]
  );

  assert.deepEqual(root.handle.select('second'), { status: 'committed' });
  await settle(deferred.calls, EXPECTED.contextTask.queuedCall, 'turn2');
  assert.equal(child.handle.log, EXPECTED.contextTask.secondLog);
  assert.equal(root.text, EXPECTED.contextTask.secondLog);
});

test('golden semantics: serial ordering, parallel concurrency and captured Context', async (t) => {
  const snapshot = SELECTED_SNAPSHOTS.taskPolicies;
  const ir = componentIR(snapshot);
  const zone = ir.keys.find((key) => key.debugName === 'policy-zone').binding.id;
  const load = ir.externs.find((item) => item.name === 'fixture.load-keyed-item').binding.id;
  const deferred = deferredExtern();
  const root = lowerReference(ir)({
    context: { [zone]: 'Z' },
    externs: { [load]: deferred.load },
  });
  t.after(() => root.dispose());

  assert.equal(root.handle.orderedLog, '');
  assert.equal(root.handle.parallelLog, '');

  assert.deepEqual(root.handle.queue('a'), { status: 'committed' });
  assert.deepEqual(root.handle.queue('b'), { status: 'committed' });
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['a']
  );
  assert.deepEqual(root.handle.submit('x'), { status: 'committed' });
  assert.deepEqual(root.handle.submit('y'), { status: 'committed' });
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['a', 'x', 'y']
  );

  await settle(deferred.calls, 'a', 'r-a');
  assert.equal(root.handle.orderedLog, 'a@Z>Z=r-a;');
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['x', 'y', 'b']
  );

  await settle(deferred.calls, 'y', 'r-y');
  assert.equal(root.handle.parallelLog, 'y@Z>Z=r-y;');
  await settle(deferred.calls, 'x', 'r-x');
  assert.equal(root.handle.parallelLog, EXPECTED.taskPolicies.parallelLog);

  await settle(deferred.calls, 'b', 'r-b');
  assert.equal(root.handle.orderedLog, EXPECTED.taskPolicies.serialLog);
  assert.equal(root.text, EXPECTED.taskPolicies.textAfterSerial);

  assert.deepEqual(root.handle.queue('d'), { status: 'committed' });
  assert.deepEqual(
    deferred.calls.map((call) => call.id),
    ['d']
  );
  root.updateContext({ [zone]: 'N' });
  await settle(deferred.calls, 'd', 'r-d');
  assert.equal(root.handle.orderedLog, EXPECTED.taskPolicies.serialWithContext);

  assert.deepEqual(root.handle.queue('c'), { status: 'committed' });
  await settle(deferred.calls, 'c', 'r-c');
  assert.equal(root.handle.orderedLog, EXPECTED.taskPolicies.serialFinal);
  assert.equal(root.text, EXPECTED.taskPolicies.textFinal);
});

// Load the actual captured modules. Only the counter mutation changes their text.
// The same hand-computed outcomes above must hold in a native browser consumer.
test('the six captured React consumers execute the reference scenarios', async (t) => {
  const sources = new Map(
    Object.entries(SELECTED_SNAPSHOTS).map(([id, snapshot]) => [
      `./${id}`,
      entry(snapshot, 'react.tsx.golden'),
    ])
  );
  const counter = sources.get('./backendLocalCounter');
  sources.set('./mutatedCounter', counter.replace(/\+ 1\b/, '+ 2'));
  sources.set(
    './keyed-loader',
    readFileSync(new URL('./consumers/react/keyed-loader.ts.in', import.meta.url), 'utf8')
  );
  sources.set(
    './externs',
    `export {loadKeyedItem as fixtureLoadKeyedItem, loadKeyedItem as fixtureContextTurn} from './keyed-loader'`
  );
  const resolveDir = fileURLToPath(new URL('.', import.meta.url));
  const bundle = await build({
    stdin: {
      contents: `import {createElement as h, createRef} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {LocalCounter as Press} from './reactLocalCounter';
import {LocalCounter as Counter} from './backendLocalCounter';
import {LocalCounter as Mutant} from './mutatedCounter';
import {KeyedTaskOwner, ITEM_ZONE} from './keyedTaskIdentity';
import {LevelOwner} from './contextRead';
import {LevelTaskOwner} from './contextTask';
import {PolicyReader, POLICY_ZONE} from './taskPolicies';
import {enqueue, loadHistory} from './keyed-loader';
const container=document.querySelector('main'), root=createRoot(container), ref=createRef();
let provider;
function mount(view) { flushSync(()=>root.render(view)); }
function keyed(first, second) {
  provider ??= ITEM_ZONE.createProvider('Z1');
  mount(h(ITEM_ZONE.Provider,{value:provider},h(KeyedTaskOwner,{first,second})));
}
window.capture={
  text:()=>container.textContent,
  press:()=>mount(h(Press)),
  counter(mutant) {
    mount(h(mutant ? Mutant : Counter,{initial:7, ref}));
    const handle=ref.current, values=[handle.count], statuses=[];
    for(let n=0;n<2;n++) {statuses.push(handle.increment().status); values.push(handle.count)}
    return {values,statuses};
  },
  selectOwner:()=>mount(h(LevelOwner,{ref, seed:'seed'})),
  selectTask:()=>mount(h(LevelTaskOwner,{ref})),
  policy(){provider=POLICY_ZONE.createProvider('Z');mount(h(POLICY_ZONE.Provider,{value:provider},h(PolicyReader,{ref})))},
  publish(value){flushSync(()=>provider.publish(value))},
  keyed,
  action(method, value) { let status;flushSync(()=>{status=ref.current[method](value).status});return status; },
  parallel:()=>ref.current.parallelLog,
  enqueue,loadHistory,
  dispose(){flushSync(()=>root.unmount())}
};`,
      resolveDir,
    },
    bundle: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [
      {
        name: 'react-captures',
        setup(esbuild) {
          esbuild.onResolve({ filter: /^\.\// }, ({ path, namespace, importer }) =>
            (!importer || importer === '<stdin>' || namespace === 'capture') && sources.has(path)
              ? { path, namespace: 'capture' }
              : undefined
          );
          esbuild.onLoad({ filter: /.*/, namespace: 'capture' }, ({ path }) => ({
            loader: 'tsx',
            contents: sources.get(path),
            resolveDir,
          }));
        },
      },
    ],
  });
  const server = await openTabsServer(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage(),
    errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(server.origin);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const invoke = (method, ...args) =>
    page.evaluate(([key, ...args]) => window.capture[key](...args), [method, ...args]);
  const text = async (expected) => {
    await page.waitForFunction((value) => window.capture.text() === value, expected);
    assert.equal(await invoke('text'), expected);
  };
  const action = async (method, arg) =>
    assert.equal(await invoke('action', method, arg), 'committed');
  const schedule = async (id, answer) => {
    const resource = server.resource(id, answer);
    await invoke('enqueue', id, resource.path, true);
    return resource;
  };
  const finish = async (resource, id) => {
    assert.equal(await resource.requested(), id);
    resource.release();
    assert.deepEqual(await resource.closed(), { finished: true });
  };
  await invoke('press');
  const button = page.getByRole('button');
  const labels = [await button.innerText()];
  for (let step = 0; step < EXPECTED.localCounterStatuses.length; step++) {
    await button.click();
    labels.push(await button.innerText());
  }
  assert.deepEqual(labels, EXPECTED.localCounterText);
  const statuses = ['committed', 'committed'];
  assert.deepEqual(await invoke('counter', false), { values: EXPECTED.backendCounter, statuses });
  assert.deepEqual(await invoke('counter', true), { values: [7, 9, 11], statuses });
  await invoke('selectOwner');
  await text(EXPECTED.context.initialText);
  const child = await page.locator('main span').first().elementHandle();
  await action('select', 'next');
  await text(EXPECTED.context.selectedText);
  assert.equal(await child.evaluate((node) => node.isConnected), true);
  const a = await schedule('A', 'a1'),
    b = await schedule('B', 'b1');
  await invoke('keyed', 'A', 'B');
  await text(EXPECTED.keyed.mount);
  const rows = await page.locator('main span').elementHandles();
  assert.equal(rows.length, 2);
  await finish(a, 'A');
  await finish(b, 'B');
  await text(EXPECTED.keyed.answered);
  await invoke('keyed', 'B', 'A');
  await text(EXPECTED.keyed.reordered);
  assert.equal(await rows[1].evaluate((row) => row === document.querySelector('main span')), true);
  const c = await schedule('C', 'c1');
  await invoke('keyed', 'C', 'B');
  await text(EXPECTED.keyed.removed);
  assert.equal(await rows[0].evaluate((row) => row.isConnected), false);
  await finish(c, 'C');
  await text(EXPECTED.keyed.answeredC);
  await invoke('publish', 'Z2');
  await text(EXPECTED.keyed.contextual);
  await invoke('selectTask');
  const first = await schedule('first', 'turn1'),
    second = await schedule('first', 'turn2');
  await button.click();
  await button.click();
  assert.equal(await first.requested(), EXPECTED.contextTask.queuedCall);
  assert.equal(second.requests, 0);
  await finish(first, 'first');
  await text(EXPECTED.contextTask.firstLog);
  assert.equal(await second.requested(), EXPECTED.contextTask.queuedCall);
  await action('select', 'second');
  await finish(second, 'first');
  await text(EXPECTED.contextTask.secondLog);
  await invoke('policy');
  const resources = new Map();
  for (const id of ['a', 'b', 'x', 'y', 'd', 'c']) resources.set(id, await schedule(id, `r-${id}`));
  for (const id of ['a', 'b']) await action('queue', id);
  for (const id of ['x', 'y']) await action('submit', id);
  for (const id of ['a', 'x', 'y']) assert.equal(await resources.get(id).requested(), id);
  assert.equal(resources.get('b').requests, 0);
  await finish(resources.get('a'), 'a');
  assert.equal(await resources.get('b').requested(), 'b');
  await finish(resources.get('y'), 'y');
  await page.waitForFunction(() => window.capture.parallel() === 'y@Z>Z=r-y;');
  await finish(resources.get('x'), 'x');
  await page.waitForFunction(
    (log) => window.capture.parallel() === log,
    EXPECTED.taskPolicies.parallelLog
  );
  await finish(resources.get('b'), 'b');
  await text(EXPECTED.taskPolicies.textAfterSerial);
  await action('queue', 'd');
  assert.equal(await resources.get('d').requested(), 'd');
  await invoke('publish', 'N');
  await finish(resources.get('d'), 'd');
  await text(`${EXPECTED.taskPolicies.serialWithContext} | ${EXPECTED.taskPolicies.parallelLog}`);
  await action('queue', 'c');
  await finish(resources.get('c'), 'c');
  await text(EXPECTED.taskPolicies.textFinal);
  const history = await invoke('loadHistory');
  assert.deepEqual(history.unexpected, []);
  assert.deepEqual(
    history.requests.map(({ key }) => key),
    ['A', 'B', 'C', 'first', 'first', 'a', 'x', 'y', 'b', 'd', 'c']
  );
  await invoke('dispose');
  assert.deepEqual(errors, []);
});
