import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { authoredContextSource, authoredSource } from './fixtures/authoring-source.mjs';
import { controlledSelection } from './fixtures/backend-programs.ts';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../../../', import.meta.url));
const compiler = fileURLToPath(new URL('../', import.meta.url));
const benchmark = new URL('./benchmarks/', import.meta.url);
const source = path.join(root, 'internal/compiler/examples/controlled-toggle.proto.ts.txt');
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const state = (active, disabled = false) => ({
  active,
  disabled,
  text: active ? 'On' : 'Off',
  width: active ? '3px' : '1px',
});

function assertContract(trace) {
  assert.deepEqual(trace.initial, state(true));
  assert.deepEqual(trace.defaultUpdate, state(true));
  assert.deepEqual(trace.localAction, ['committed', state(false)]);
  assert.deepEqual(trace.disabled, ['committed', state(false, true), 0]);
  assert.deepEqual(trace.reentry, {
    outer: 'committed',
    completion: 'committed',
    state: state(false),
    order: [
      ['first-effect', true],
      ['reentry-return', 'queued', true],
      ['second-effect', false],
    ],
  });
  assert.deepEqual(trace.effectFailure, {
    status: 'effect-failed',
    state: state(true),
    errors: ['listener rejected'],
  });
  assert.deepEqual(trace.hiddenAction, ['committed', false]);
  assert.deepEqual(trace.reveal, [true, state(false)]);
  assert.deepEqual(trace.presenceRejected, [state(false), ['ControlledToggle.active']]);
  assert.deepEqual(trace.recovered, ['committed', state(true)]);
  assert.deepEqual(trace.localEvents, [
    ['local', false, false, true],
    ['local', true, true, true],
    ['local', false, false, true],
    ['local', true, true, true],
    ['replacement', false, false, true],
    ['replacement', true, true, true],
  ]);
  assert.equal(trace.oldOwner, 'disposed');
  assert.deepEqual(trace.controlledInitial, state(false));
  assert.deepEqual(trace.controlledRequest, ['committed', state(false)]);
  assert.deepEqual(trace.controlledRejected, ['committed', state(false)]);
  assert.deepEqual(trace.controlledAccepted, state(true));
  assert.deepEqual(trace.controlledDisabled, ['committed', 0]);
  assert.deepEqual(trace.controlledEvents, [
    ['controlled', true, false, true],
    ['controlled', true, false, true],
  ]);
  assert.deepEqual(trace.removal, {
    outer: 'committed',
    queued: 'disposed',
    action: 'disposed',
    projection: 'disposed',
    children: 0,
  });
}

function assertCases({ transaction, composition, tasks }) {
  assert.deepEqual(transaction, {
    initial: ['A', 0, 'old:A', false],
    chosen: ['committed', ['B', 1, 'old:B', false]],
    requests: [
      ['B', 'B', 1, 'old:A'],
      ['D', 'C', 2, 'old:C'],
    ],
    nested: ['queued', 'failed', 'selection-refused'],
    rollback: ['failed', 'selection-refused', ['B', 1, 'old:B', false], 0],
    disabled: ['committed', ['C', 1, 'old:C', true]],
    delivery: ['effect-failed', ['listener'], ['C', 2, 'old:C', false]],
    retired: ['disposed', 'disposed'],
  });
  assert.deepEqual(composition, {
    initial: ['first', 'first / first'],
    inside: ['committed', 'second', 'first / first'],
    published: ['second', 'first / second'],
    retained: [true, true, 'second', 'first / second'],
    hidden: ['committed', 'third'],
    revealed: [true, true, 'third', 'first / third'],
    replacement: [false, 'disposed', 'disposed', 'new', 'new / new'],
  });
  assert.deepEqual(tasks, {
    initial: [0, 0, 'waiting', '0'],
    starts: [
      ['old', true],
      ['new', false],
      ['left', false],
      ['right', false],
    ],
    superseded: [0, 0, 'waiting', '0'],
    right: [0, 5, 'waiting', '5'],
    left: [0, 2, 'waiting', '2'],
    immediate: [0, 2, 'waiting', '2'],
    resumed: [7, 2, 'loaded', '9'],
    cancelled: [7, 2, 'loaded', '9'],
    hidden: [11, 2],
    revealed: [true, 11, 2, 'loaded', '13'],
    retirement: [false, 'disposed', 'disposed', 0, 0, 'waiting', '0'],
    late: [0, 0, 'waiting', '0'],
    replacement: [3, 0, 'loaded', '3'],
    history: [
      ['old', true, true],
      ['new', false, true],
      ['left', false, true],
      ['right', false, true],
      ['cancel', true, true],
      ['hidden', false, true],
      ['pending', true, true],
      ['returning', true, true],
      ['replacement', false, true],
    ],
  });
}

test('React Toggle, transactions, composition and tasks have independent host baselines', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-handwritten-cost-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, target] of [
    ['@proto.ui/compiler', compiler],
    ...['react', 'react-dom', '@types/react', '@types/react-dom'].map((name) => [
      name,
      path.dirname(require.resolve(`${name}/package.json`)),
    ]),
  ]) {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(target, destination, 'dir');
  }

  const began = performance.now();
  const program = createProtoProgram({ rootNames: [source], currentDirectory: root });
  const produce = () =>
    produceComponentIR(program, {
      fileName: source,
      exportName: 'default',
      publicName: 'ControlledToggle',
    });
  const result = produce();
  assert.equal(result.status, 'produced');
  const options = { trustedHostTypes: true, minimumReact: '19.2' };
  const generated = emitReact(result.component, options);
  const freshProgramMs = performance.now() - began;
  const sharedProgramSamples = [];
  for (let iteration = 0; iteration < 7; iteration++) {
    const start = performance.now();
    const next = produce();
    assert.equal(next.status, 'produced');
    emitReact(next.component, options);
    sharedProgramSamples.push(performance.now() - start);
  }
  const context = authoredContextSource();
  const tasks = authoredSource(
    new URL('./fixtures/authoring-target-symbols/owner.proto.ts.txt', import.meta.url).href,
    'TaskNames',
    'TaskNames'
  );
  for (const unit of [context, tasks])
    assert.equal(unit.status, 'produced', JSON.stringify(unit.diagnostics));
  const programs = {
    toggle: ['ControlledToggle', generated],
    transaction: ['SelectionControl', emitReact(controlledSelection(), options)],
    composition: ['LevelOwner', emitReact(context.component, options)],
    tasks: [
      'TaskNames',
      emitReact(tasks.component, {
        ...options,
        bindings: { 'fixture.named-load': { module: './named-task-loader', export: 'loadNamed' } },
      }),
    ],
  };
  for (const [id, [, code]] of Object.entries(programs)) {
    await writeFile(path.join(directory, `generated-${id}.tsx`), code);
    await copyFile(
      new URL(`handwritten-${id}.tsx.in`, benchmark),
      path.join(directory, `handwritten-${id}.tsx`)
    );
  }
  for (const file of ['handwritten-actions.ts', 'cases-client.tsx'])
    await copyFile(new URL(`${file}.in`, benchmark), path.join(directory, file));
  await copyFile(
    new URL('./consumers/react/named-task-loader.ts.in', import.meta.url),
    path.join(directory, 'named-task-loader.ts')
  );
  await copyFile(new URL('toggle-client.tsx.in', benchmark), path.join(directory, 'client.tsx'));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const observations = {};
  const measurements = Object.fromEntries(Object.keys(programs).map((id) => [id, {}]));
  const client = path.join(directory, 'cases-client.tsx');

  for (const implementation of ['generated', 'handwritten']) {
    // Compare only the root consumed by the application. In particular,
    // the Context fixture's standalone reader and key exports are outside this workload.
    for (const [id, [name]] of Object.entries(programs))
      await writeFile(
        path.join(directory, `selected-${id}.ts`),
        `export { ${name} } from './${implementation}-${id}';\n`
      );
    const diagnostics = ts.getPreEmitDiagnostics(
      ts.createProgram([client], {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        jsx: ts.JsxEmit.ReactJSX,
        strict: true,
        types: [],
        noEmit: true,
        allowImportingTsExtensions: true,
      })
    );
    assert.equal(
      diagnostics.length,
      0,
      ts.formatDiagnostics(diagnostics, {
        getCanonicalFileName: (value) => value,
        getCurrentDirectory: () => directory,
        getNewLine: () => '\n',
      })
    );
    const consumer = await build({
      entryPoints: [client],
      bundle: true,
      minify: true,
      write: false,
      jsx: 'automatic',
      target: 'es2022',
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.setContent('<main id="app"></main><aside id="cases"></aside>');
      await page.addScriptTag({ content: consumer.outputFiles[0].text });
      await page.evaluate(() => window.toggleCost.prepareNativeClick());
      await page.getByRole('button', { name: 'Off', exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.toggleCost.nativeClickResult()), {
        state: state(true),
        events: [['native', true, true, true]],
        trustedClicks: 1,
      });
      await page.evaluate(() => window.toggleCost.prepareNativeClick(true));
      await page.getByRole('button', { name: 'Off', exact: true }).click();
      const request = { events: [['native', true, false, true]], trustedClicks: 1 };
      assert.deepEqual(await page.evaluate(() => window.toggleCost.nativeClickResult()), {
        ...request,
        state: state(false),
      });
      assert.deepEqual(await page.evaluate(() => window.toggleCost.acceptNativeRequest()), {
        ...request,
        state: state(true),
      });
      assert.deepEqual(await page.evaluate(() => window.toggleCost.acceptNativeRequest(true)), {
        ...request,
        state: state(true, true),
      });
      await page.getByRole('button', { name: 'On', exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.toggleCost.nativeClickResult()), {
        ...request,
        state: state(true, true),
        trustedClicks: 2,
      });
      const trace = await page.evaluate(() => window.toggleCost.trace());
      assertContract(trace);
      const cases = await page.evaluate(() => window.caseCost.trace());
      assertCases(cases);
      observations[implementation] = { toggle: trace, ...cases };
      const runtimes = await page.evaluate(async () => ({
        toggle: await window.toggleCost.runtime(),
        ...(await window.caseCost.runtime()),
      }));
      for (const id of Object.keys(programs)) {
        const runtime = runtimes[id];
        for (const sample of runtime.samples) {
          assert.equal(sample.mountRenders, 1, `${implementation}/${id} mount`);
          assert.equal(sample.actionRenders, 1, `${implementation}/${id} action`);
        }
        measurements[id][implementation] = await cost(directory, implementation, id, runtime);
      }
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('HeapProfiler.collectGarbage');
      const usedBefore = (await cdp.send('Runtime.getHeapUsage')).usedSize;
      await page.evaluate(() => window.toggleCost.churn(60));
      await cdp.send('HeapProfiler.collectGarbage');
      const usedAfter = (await cdp.send('Runtime.getHeapUsage')).usedSize;
      measurements.toggle[implementation].memory = {
        cycles: 60,
        usedBeforeBytes: usedBefore,
        usedAfterBytes: usedAfter,
        retainedDeltaBytes: usedAfter - usedBefore,
      };
      assert.ok(Number.isFinite(measurements.toggle[implementation].memory.retainedDeltaBytes));
      assert.ok(
        measurements.toggle[implementation].memory.retainedDeltaBytes < 32 * 1024 * 1024,
        `${implementation} retained more than 32 MiB after forced GC`
      );
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(observations.generated, observations.handwritten);
  const report = {
    schemaVersion: 1,
    scope:
      'React 19.2+ trusted host types. Standalone root exports. Compilation and top-level measurements cover ControlledToggle.',
    environment: {
      node: process.version,
      browser: browser.version(),
      react: require('react/package.json').version,
    },
    configuration: {
      format: 'esm',
      target: 'es2022',
      minify: true,
      externalHost: true,
      gzipLevel: 9,
      brotliQuality: 11,
      ...options,
    },
    compilation: {
      freshProgramMs,
      sharedProgramMedianMs: median(sharedProgramSamples),
      sharedProgramSamples,
      coldProcessMs: null,
      incrementalMs: null,
      note: 'Fresh Program and shared Program are measured in one process. Cold process and edit-incremental compilation are not measured.',
    },
    measurements: measurements.toggle,
    comparators: {
      transaction: {
        component: 'SelectionControl',
        workload: 'Direct IR, individually flushed local choose with request delivery',
        measurements: measurements.transaction,
      },
      composition: {
        component: 'LevelOwner',
        workload: 'Authored owner select through Context to a retained keyed reader',
        measurements: measurements.composition,
      },
      tasks: {
        component: 'TaskNames',
        workload:
          'Authored latest load through controlled host resolution and observed DOM commit, including driver overhead',
        measurements: measurements.tasks,
      },
    },
    limitations: [
      'The shared task loader is external to both artifacts. Handwritten source sizes include the shared helper file.',
      'Allocation counts and whole-library cost are unmeasured.',
      'Wall-clock samples are informational; no timing threshold or zero-overhead claim.',
      'Host render counts use the shared appearance callback; compositor paint counts are unmeasured.',
      'Memory is one forced-GC retained-heap delta after 60 toggle mount/unmount cycles, not an allocation profile or a whole-application bound.',
      'Task measurement covers task publication and observed DOM commit; fixtures without mutable inputs do not report an update sample.',
    ],
  };
  if (process.env.PUI_COMPILER_COST_REPORT)
    await writeFile(process.env.PUI_COMPILER_COST_REPORT, `${JSON.stringify(report, null, 2)}\n`);
  for (const [id, pair] of Object.entries(measurements))
    for (const [name, value] of Object.entries(pair))
      t.diagnostic(
        `${id}/${name}: minified=${value.minifiedBytes} B gzip=${value.gzipBytes} B brotli=${value.brotliBytes} B retained-support=${value.retainedSupportBytes} B mount=${value.medianMountMs.toFixed(4)} ms${value.medianUpdateMs === undefined ? '' : ` update=${value.medianUpdateMs.toFixed(4)} ms`} action=${value.medianActionMs.toFixed(4)} ms${value.memory ? ` retained=${value.memory.retainedDeltaBytes} B after ${value.memory.cycles} cycles` : ''}`
      );
  t.diagnostic(
    `Toggle compile fresh-program=${freshProgramMs.toFixed(2)} ms shared-program-median=${report.compilation.sharedProgramMedianMs.toFixed(2)} ms`
  );
});

async function cost(directory, implementation, id, runtime) {
  const entry = `${implementation}-${id}.tsx`;
  const selected = `selected-${id}.ts`;
  const helper = 'handwritten-actions.ts';
  const artifact = await build({
    absWorkingDir: directory,
    entryPoints: [selected],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    metafile: true,
    jsx: 'automatic',
    external: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      './named-task-loader',
    ],
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const bytes = artifact.outputFiles[0].contents;
  const { inputs, outputs } = artifact.metafile;
  const output = Object.values(outputs)[0];
  assert.ok(output.inputs[entry]?.bytesInOutput > 0, `${entry} must contribute executable code`);
  assert.equal(Object.hasOwn(inputs, 'named-task-loader.ts'), false);
  if (id === 'tasks')
    assert.ok(output.imports.some((item) => item.external && item.path === './named-task-loader'));
  const own = new Set([selected, entry]);
  if (implementation === 'handwritten') {
    own.add(helper);
    assert.deepEqual(
      Object.keys(inputs).filter((file) => !own.has(file)),
      [],
      'Only handwritten code and external host imports may implement the comparator'
    );
  }
  // Count every retained dependency, including package exports resolved through dist/.
  const support = Object.entries(output.inputs)
    .filter(([file, value]) => !own.has(file) && value.bytesInOutput > 0)
    .map(([file, value]) => ({
      file: path.relative(root, path.resolve(directory, file)),
      bytes: value.bytesInOutput,
    }));
  return {
    sourceBytes: inputs[entry].bytes + (inputs[helper]?.bytes ?? 0),
    minifiedBytes: bytes.length,
    gzipBytes: gzipSync(bytes, { level: 9 }).length,
    brotliBytes: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
      .length,
    retainedSupportBytes: support.reduce((total, item) => total + item.bytes, 0),
    retainedSupport: support,
    retainedHandwrittenHelperBytes: output.inputs[helper]?.bytesInOutput ?? 0,
    medianMountMs: median(runtime.samples.map((sample) => sample.mountMs)),
    medianUpdateMs:
      runtime.samples[0]?.updateMs === undefined
        ? undefined
        : median(runtime.samples.map((sample) => sample.updateMs)),
    medianActionMs: median(runtime.samples.map((sample) => sample.actionMs)),
    runtime,
  };
}
