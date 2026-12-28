// node packages/runtime/test/benchmark-authoring.mjs [checkout]
// Bundle the selected checkout from source. Measure only mounted, in-memory runtime work.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const checkout = resolve(process.argv[2] ?? root);
const { build } = createRequire(resolve(root, 'package.json'))('esbuild');
const { outputFiles } = await build({
  absWorkingDir: checkout,
  tsconfig: 'tsconfig.json',
  stdin: {
    resolveDir: checkout,
    contents: `export { bindAuthoring, definePrototype } from '@proto.ui/core/authoring';
      export { createRuntimeSession } from '@proto.ui/runtime';`,
  },
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { bindAuthoring, definePrototype, createRuntimeSession } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);

const depth = 18;
const probe = definePrototype({
  name: 'shared-reads',
  setup(def) {
    const count = def.state.define('count', { initialize: () => 1 });
    def.expose.action(
      'bump',
      def.action('bump', (run) => run.set(count, run.get(count) + 1))
    );
    let level = count;
    for (let i = 0; i < depth; i++) {
      const prior = level;
      const doubled = def.derive(`doubled${i}`, (read) => read.get(prior) + read.get(prior));
      level = def.derive(`level${i}`, (read) => read.get(doubled));
    }
    return (view) => view.el('div', {}, [String(view.get(level))]);
  },
});
const session = createRuntimeSession(bindAuthoring(probe, { target: 'react' }), {
  prototypeName: probe.name,
  getRawProps: () => ({}),
  schedule: queueMicrotask,
  commit: (_, signal) => signal?.done(),
});

function measure(name, run, expected) {
  let calls = 0;
  for (let i = 0; i < 5; i++) assert.equal(run(), String(expected(++calls)));
  const samples = [];
  for (let i = 0; i < 7; i++) {
    let result, elapsed;
    let iterations = 0;
    const start = performance.now();
    do {
      result = run();
      iterations++;
      elapsed = performance.now() - start;
    } while (elapsed < 150);
    samples.push((elapsed * 1000) / iterations);
    calls += iterations;
    assert.equal(result, String(expected(calls)));
  }
  console.log(`${name} median ${samples.sort((a, b) => a - b)[3].toFixed(2)} us/op`);
}

try {
  await session.mount();
  const bump = session.caps.getPort('expose').get('bump');
  measure(
    'render',
    () => session.kernel.renderOnce(),
    () => 2 ** depth
  );
  measure(
    'bump + commit',
    () => {
      session.invokeInCallbackScope(bump);
      return session.children;
    },
    (calls) => (1 + calls) * 2 ** depth
  );
} finally {
  await session.dispose();
}

// A read followed by a write to the same input must invalidate. A write to an
// independent counter can reuse the entire graph throughout the action.
for (const related of [false, true]) {
  const workload = definePrototype({
    name: 'interleaved-reads',
    setup(def) {
      const value = def.state.define('value', { initialize: () => 1 });
      const scratch = def.state.define('scratch', { initialize: () => 0 });
      let total = value;
      for (let i = 0; i < 8; i++) {
        const prior = total;
        total = def.derive('double' + i, (read) => read.get(prior) + read.get(prior));
      }
      const counter = related ? value : scratch;
      def.expose.action(
        'step',
        def.action('step', (run) => {
          let sum = run.get(total);
          for (let i = 0; i < 16; i++) {
            run.set(counter, run.get(counter) + 1);
            sum += run.get(total);
          }
          return String(sum);
        })
      );
      return (view) => view.el('div', {}, []);
    },
  });
  const mounted = createRuntimeSession(bindAuthoring(workload, { target: 'react' }), {
    prototypeName: workload.name,
    getRawProps: () => ({}),
    schedule: queueMicrotask,
    commit: (_, signal) => signal?.done(),
  });
  try {
    await mounted.mount();
    const step = mounted.caps.getPort('expose').get('step');
    let result;
    const invoke = () => {
      result = step();
    };
    measure(
      related ? 'related writes' : 'unrelated writes',
      () => {
        mounted.invokeInCallbackScope(invoke);
        return result;
      },
      (calls) => 256 * 17 * (related ? 16 * calls - 7 : 1)
    );
  } finally {
    await mounted.dispose();
  }
}
