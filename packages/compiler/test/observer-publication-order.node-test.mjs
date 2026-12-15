import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import {
  flutterRecordObserverProbe,
  flutterTransactionProbe,
} from './fixtures/flutter-segment-programs.ts';
import { createReferenceDomain } from './reference/execute.mjs';
import { lowerReference } from './reference/lower.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const sharedTargets = {
  react: emitReact,
  vue2: emitVue2,
  vue3: emitVue3,
};
const targets = {
  ...sharedTargets,
  'web-components': emitWebComponents,
};
const mounts = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(callbacks) {
      const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host);
      flushSync(() => root.render(createElement(FlutterTransactionProbe, { ref, ...callbacks })));
      return { handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } };
    }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount(callbacks) {
      const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const app = createApp({ render: () => h(FlutterTransactionProbe, { ref: handle, ...callbacks }) });
      app.mount(host);
      return { handle: handle.value, dispose() { app.unmount(); host.remove(); } };
    }`,
  vue2: `import Vue from 'vue';
    function mount(callbacks) {
      const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ render: h => h(FlutterTransactionProbe, {
        ref: 'probe', on: Object.fromEntries(Object.entries(callbacks).map(([key, fn]) =>
          [key[2].toLowerCase() + key.slice(3), fn])),
      }) }).$mount();
      host.append(vm.$el);
      return { handle: vm.$refs.probe.handle, dispose() { vm.$destroy(); host.remove(); } };
    }`,
  'web-components': `customElements.define('observer-order-probe', FlutterTransactionProbe);
    function mount(callbacks) {
      const element = new FlutterTransactionProbe();
      for (const name of ['first', 'second', 'watched'])
        element.addEventListener(name, event => callbacks['on' + name[0].toUpperCase() + name.slice(1)](event.detail));
      document.body.append(element);
      return { handle: element, dispose() { element.remove(); } };
    }`,
};

function transactionProbe() {
  const probe = flutterTransactionProbe();
  const { source } = probe;
  const binding = (id, type) => ({ id, type, name: id, source });
  const marker = { kind: 'state', id: 'marker' };
  const signal = (target) => ({ kind: 'emit', target, value: marker, source });
  probe.behaviors.push({
    binding: binding('send', 'number'),
    phase: 'action',
    params: [binding('again', 'bool')],
    dependencies: ['marker'],
    body: [
      { kind: 'call', fn: 'mark', effect: 'invoke', args: [], source },
      signal('first'),
      {
        kind: 'if',
        test: { kind: 'ref', id: 'again' },
        then: [signal('second')],
        else: [],
        source,
      },
      { kind: 'return', value: marker, source },
    ],
  });
  probe.actions.push({ name: 'send', fn: 'send' });
  return probe;
}

function fieldOnlyProbe() {
  const probe = transactionProbe();
  probe.observers = probe.observers.filter(({ watched }) => !watched.includes('read_input'));
  assert.deepEqual(
    probe.observers.map(({ watched }) => watched),
    [['sum']]
  );
  return probe;
}

function delayReservation(generated) {
  // Evaluate delivery first, moving only this observer's queue reservation past both listeners.
  let replacements = 0;
  const changed = generated.replace(
    /(if \([\w$]+\)\s*observeCallback\([\w$]+\(\)\);)\s*return (actionValue\(sendSignals\([\s\S]*?\}\), [\w$]+\));/g,
    (_, reservation, delivery) => {
      replacements++;
      return `const delayedResult = ${delivery};\n${reservation}\nreturn delayedResult;`;
    }
  );
  assert.equal(replacements, 1, 'expected one observer reservation adjacent to signal delivery');
  return changed;
}

async function observeOrderMutation(target, generated, browser, expected) {
  const bundle = await bundled(target, delayReservation(generated));
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const observed = await page.evaluate(() => window.observePublicationOrder());
    assert.deepEqual(errors, []);
    assert.deepEqual(observed, {
      ...expected,
      trace: [...expected.trace.slice(0, 2), ['watched', 3, 1, 7]],
    });
  } finally {
    await page.close();
  }
}

function excludeCodeWriter(t) {
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('Fell back to the legacy action emitter');
    });
}

async function receivers(mount) {
  const trace = [],
    queued = [];
  const a = mount({
    onFirst(value) {
      queued.push(b.handle.run(9, true), b.handle.run(5, false), a.handle.mark());
      trace.push(['a:first', value, a.handle.sum, b.handle.sum, ...queued.map((r) => r.status)]);
    },
    onSecond(value) {
      trace.push(['a:second', value, b.handle.sum]);
    },
    onWatched(value) {
      trace.push(['a:watch', value, a.handle.marker, b.handle.sum]);
    },
  });
  const b = mount({
    onFirst(value) {
      trace.push(['b:first', value, b.handle.sum, a.handle.observed, a.handle.marker]);
    },
    onSecond(value) {
      trace.push(['b:second', value, a.handle.sum]);
    },
    onWatched(value) {
      trace.push(['b:watch', value, b.handle.observed, a.handle.marker]);
    },
  });
  try {
    const failed = a.handle.run(10, true);
    const before = [a.handle.sum, a.handle.observed, b.handle.sum, trace.length];
    const returned = a.handle.run(2, false);
    const completions = await Promise.all(queued.map((r) => r.completion));
    return {
      failed: [failed.status, failed.reason],
      before,
      returned,
      trace,
      outcomes: completions.map((r) => [r.status, r.value ?? r.reason ?? null]),
      final: [
        a.handle.sum,
        a.handle.marker,
        a.handle.observed,
        a.handle.inputSeen,
        b.handle.sum,
        b.handle.marker,
        b.handle.observed,
        b.handle.inputSeen,
      ],
    };
  } finally {
    a.dispose();
    b.dispose();
  }
}

function retire(mount, again) {
  const trace = [];
  const owner = mount({
    onFirst(value) {
      trace.push(['first', value, owner.handle.marker]);
      owner.dispose();
    },
    onSecond(value) {
      trace.push(['second', value]);
    },
  });
  const result = owner.handle.send(again);
  return [result.status, result.value, result.errors?.map((e) => e.code) ?? [], trace];
}

const client = `import { FlutterTransactionProbe } from 'generated:ObserverOrder';
  window.receivers = () => (${receivers})(mount);
  window.retire = (again) => (${retire})(mount, again);
  window.observePublicationOrder = () => {
    const trace = [];
    let handle;
    const instance = mount({
      onFirst(value) {
        trace.push(['first', value, handle.left, handle.right, handle.marker]);
        const invocation = handle.mark();
        if (invocation.status !== 'queued') throw new Error('Signal reentry bypassed the active segment.');
      },
      onSecond(value) { trace.push(['second', value, handle.left, handle.right, handle.marker]); },
      onWatched(value) { trace.push(['watched', value, handle.observed, handle.marker]); },
    });
    handle = instance.handle;
    try {
      const returned = handle.run(1, false);
      return { trace, returned, final: [handle.left, handle.right, handle.observed, handle.marker, handle.inputSeen] };
    } finally { instance.dispose(); }
  };
`;

function referenceOrder(probe) {
  const trace = [];
  let handle;
  const instance = lowerReference(probe)({
    listeners: {
      first(value) {
        trace.push(['first', value, handle.left, handle.right, handle.marker]);
        assert.equal(handle.mark().status, 'queued');
      },
      second(value) {
        trace.push(['second', value, handle.left, handle.right, handle.marker]);
      },
      watched(value) {
        trace.push(['watched', value, handle.observed, handle.marker]);
      },
    },
  });
  handle = instance.handle;
  try {
    const returned = handle.run(1, false);
    return {
      trace,
      returned,
      final: [handle.left, handle.right, handle.observed, handle.marker, handle.inputSeen],
    };
  } finally {
    instance.dispose();
  }
}

async function bundled(target, generated, entry = client) {
  return build({
    stdin: { contents: mounts[target] + entry, resolveDir: compiler },
    bundle: true,
    write: false,
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
    },
    ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
    plugins: [
      {
        name: 'observer-order-source',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path,
            namespace: 'observer-order',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'observer-order' }, () => ({
            contents: generated,
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
}

test('shared public actions publish an atomic pair before guarded deliveries and retain captured operands', async (t) => {
  const probe = transactionProbe();
  probe.observers = [];
  const instantiate = lowerReference(probe);
  const expected = referenceOrder(probe);
  assert.deepEqual(expected, {
    trace: [
      ['first', 1, 1, 2, 0],
      ['second', 3, 1, 2, 0],
    ],
    returned: { status: 'committed', value: 3 },
    final: [1, 2, 0, 7, 0],
  });
  const single = retire(
    ({ onFirst, onSecond }) => instantiate({ listeners: { first: onFirst, second: onSecond } }),
    false
  );
  assert.deepEqual(single, ['committed', 7, [], [['first', 7, 7]]]);
  excludeCodeWriter(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(sharedTargets))
    await t.test(target, async () => {
      const generated = emit(probe);
      async function trace(source) {
        const bundle = await bundled(target, source),
          page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        try {
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          const result = await page.evaluate(() => [
            window.observePublicationOrder(),
            window.retire(false),
          ]);
          assert.deepEqual(errors, []);
          return result;
        } finally {
          await page.close();
        }
      }
      assert.deepEqual(await trace(generated), [expected, single]);
      // Removing a guard would try to deliver to the owner retired by the first signal.
      const unguarded = generated.replace(
        /\bpendingEffect\w* === undefined \? undefined : (?=\((?:\$inputs\w*)?\) =>|\$inputs\w* =>)/g,
        ''
      );
      assert.notEqual(unguarded, generated);
      const [order, signal] = await trace(unguarded);
      assert.notDeepEqual(signal, single);
      assert.equal(signal[0], 'effect-failed');
      assert.deepEqual(signal[2], ['disposed']);
      assert.equal(order.returned.value, expected.returned.value);
    });
});

test('publication reserves observer order before effect-triggered reentry across Web hosts', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  await t.test('mixed field and input dependencies', (t) =>
    checkPublicationOrder(t, browser, transactionProbe, targets, flutterTransactionProbe())
  );
  await t.test('field-only dependencies through the shared emitter', (t) => {
    excludeCodeWriter(t);
    return checkPublicationOrder(t, browser, fieldOnlyProbe, sharedTargets, fieldOnlyProbe());
  });
});

async function checkPublicationOrder(t, browser, createProbe, hosts, orderProbe) {
  const domain = createReferenceDomain();
  const instantiate = lowerReference(createProbe());
  const referenceMount = ({ onFirst, onSecond, onWatched }) =>
    instantiate({
      domain,
      listeners: { first: onFirst, second: onSecond, watched: onWatched },
    });
  const expected = {
    failed: ['failed', 'rejected-segment'],
    before: [0, 0, 0, 0],
    returned: { status: 'committed', value: 5 },
    trace: [
      ['a:first', 2, 5, 0, 'queued', 'queued', 'queued'],
      ['a:second', 5, 0],
      ['a:watch', 5, 0, 0],
      ['b:first', 5, 11, 1, 0],
      ['b:second', 11, 5],
      ['b:watch', 11, 1, 7],
    ],
    outcomes: [
      ['failed', 'rejected-segment'],
      ['committed', 11],
      ['committed', null],
    ],
    final: [5, 7, 1, 0, 11, 0, 1, 0],
  };
  const last = ['committed', 7, [], [['first', 7, 7]]];
  const interrupted = ['effect-failed', 7, ['disposed'], [['first', 7, 7]]];
  assert.deepEqual(await receivers(referenceMount), expected);
  assert.deepEqual(retire(referenceMount, false), last);
  assert.deepEqual(retire(referenceMount, true), interrupted);
  const reference = referenceOrder(orderProbe);
  assert.deepEqual(reference, {
    trace: [
      ['first', 1, 1, 2, 0],
      ['second', 3, 1, 2, 0],
      ['watched', 3, 1, 0],
    ],
    returned: { status: 'committed', value: 3 },
    final: [1, 2, 1, 7, 0],
  });
  for (const [target, emit] of Object.entries(hosts)) {
    await t.test(target, async () => {
      const generated = emit(createProbe());
      if (createProbe === fieldOnlyProbe)
        await observeOrderMutation(target, generated, browser, reference);
      const bundle = await bundled(target, generated);
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        // TRANSACTIONS reserves observers with the atomic publication. REENTRY delays both
        // that notification and the signal listener's later action until all effects finish.
        assert.deepEqual(await page.evaluate(() => window.observePublicationOrder()), reference);
        assert.deepEqual(await page.evaluate(() => window.receivers()), expected);
        assert.deepEqual(await page.evaluate(() => window.retire(false)), last);
        // Custom elements allow synchronous DOM moves. Removal retires their lease in a microtask.
        const afterRemoval =
          target === 'web-components'
            ? [
                'committed',
                7,
                [],
                [
                  ['first', 7, 7],
                  ['second', 7],
                ],
              ]
            : interrupted;
        assert.deepEqual(await page.evaluate(() => window.retire(true)), afterRemoval);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
  }
}

function authoredFixture(file, name) {
  const result = authoredSource(
    new URL(`./fixtures/${file}.proto.ts.txt`, import.meta.url),
    name,
    name
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function traceCountdown(mount) {
  const events = [];
  const { promise, resolve } = Promise.withResolvers();
  const owner = mount({
    onElapsed(value) {
      events.push([owner.handle.status, value === owner.handle.fired, value > 0]);
      resolve();
    },
  });
  const h = owner.handle;
  try {
    h.start(0);
    const waiting = [h.status, h.fired, events.length];
    h.stop();
    const stopped = [h.status, h.fired, events.length];
    h.start(-1);
    await new Promise((done) => setTimeout(done, 0));
    const rejected = [h.status, h.fired, events.length];
    h.start(0);
    let timer;
    try {
      await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('missing elapsed notification')), 3000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    return { waiting, stopped, rejected, events };
  } finally {
    owner.dispose();
  }
}

function traceScoped(mount) {
  const events = [];
  const owner = mount({
    onNotice: (value) => events.push(['notice', value, owner.handle.value]),
    onObserved: (value) => events.push(['observed', value, owner.handle.value]),
  });
  try {
    owner.handle.run(2, true, true);
    owner.handle.run(2, true, false);
    return events;
  } finally {
    owner.dispose();
  }
}

function recordObserver() {
  const probe = flutterRecordObserverProbe();
  // One nullary observer can also be called publicly and by the cleanup dispatcher.
  probe.actions.push({ name: 'notify', fn: 'observe' });
  probe.unmounted = ['observe'];
  probe.behaviors.find(({ binding }) => binding.id === 'apply').params[0].name = 'observeCallback';
  return probe;
}

function traceRecords(mount) {
  const owner = mount({});
  try {
    const changes = [-0, 0, 0, -0].map((value) => {
      owner.handle.apply(value);
      return owner.handle.changes;
    });
    owner.handle.notify();
    return [...changes, owner.handle.changes];
  } finally {
    owner.dispose();
  }
}

test('field observers see only successful changed publications of their own segment', async (t) => {
  const cases = [
    [
      authoredFixture('authoring-native-controls/controls', 'Countdown'),
      traceCountdown,
      {
        waiting: ['waiting', 0, 0],
        stopped: ['stopped', 0, 0],
        rejected: ['invalid-duration', 0, 0],
        events: [['finished', true, true]],
      },
    ],
    [
      authoredFixture('authoring-flutter-boundaries/boundaries', 'ScopedEffects'),
      traceScoped,
      [
        ['notice', -1, 3],
        ['notice', 2, 3],
        ['notice', 102, 3],
        ['notice', 3, 3],
        ['observed', 3, 3],
        ['notice', -1, 3],
        ['notice', 2, 3],
        ['notice', 3, 3],
      ],
    ],
    [recordObserver(), traceRecords, [0, 1, 1, 2, 3]],
  ];
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  excludeCodeWriter(t);
  for (const [target, emit] of Object.entries(sharedTargets)) {
    const sources = cases.map(([ir]) => emit(ir));
    typecheckNativeModule(sources, target);
    for (const [index, [ir, trace, expected]] of cases.entries()) {
      await t.test(`${target} ${ir.name}`, async () => {
        const entry = `import { ${ir.name} as FlutterTransactionProbe } from 'generated:ObserverOrder';
          window.sample = () => (${trace})(mount);`;
        const bundle = await bundled(target, sources[index], entry);
        const page = await browser.newPage(),
          errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          assert.deepEqual(await page.evaluate(() => window.sample()), expected);
          assert.deepEqual(errors, []);
        } finally {
          await page.close();
        }
      });
    }
  }
});
