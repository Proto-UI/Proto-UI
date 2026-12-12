import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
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

test('React Toggle has an independently implemented host baseline with equivalent behavior and measured cost', async (t) => {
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
  await writeFile(path.join(directory, 'generated-toggle.tsx'), generated);
  await copyFile(
    new URL('handwritten-toggle.tsx.in', benchmark),
    path.join(directory, 'handwritten-toggle.tsx')
  );
  await copyFile(new URL('toggle-client.tsx.in', benchmark), path.join(directory, 'client.tsx'));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const observations = {};
  const measurements = {};

  for (const implementation of ['generated', 'handwritten']) {
    const entry = path.join(directory, `${implementation}-toggle.tsx`);
    await writeFile(
      path.join(directory, 'selected-toggle.ts'),
      `export { ControlledToggle } from './${implementation}-toggle';\n`
    );
    const diagnostics = ts.getPreEmitDiagnostics(
      ts.createProgram([path.join(directory, 'client.tsx'), entry], {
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
    const artifact = await build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      format: 'esm',
      target: 'es2022',
      write: false,
      metafile: true,
      jsx: 'automatic',
      external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    const bytes = artifact.outputFiles[0].contents;
    const retained = Object.values(artifact.metafile.outputs).flatMap((output) =>
      Object.entries(output.inputs)
        .filter(([, value]) => value.bytesInOutput > 0)
        .map(([file, value]) => ({
          file: path.relative(root, path.resolve(file)),
          bytes: value.bytesInOutput,
        }))
    );
    const support = retained.filter(({ file }) =>
      /packages\/(compiler\/src\/support|modules\/base\/src\/web\/actions)/.test(file)
    );
    if (implementation === 'handwritten')
      assert.deepEqual(
        support,
        [],
        'The handwritten host must not reuse compiler runtime support.'
      );
    const consumer = await build({
      entryPoints: [path.join(directory, 'client.tsx')],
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
      await page.setContent('<main id="app"></main>');
      await page.addScriptTag({ content: consumer.outputFiles[0].text });
      await page.evaluate(() => window.toggleCost.prepareNativeClick());
      await page.getByRole('button', { name: 'Off', exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.toggleCost.nativeClickResult()), {
        state: state(true),
        events: [['native', true, true, true]],
        trustedClicks: 1,
      });
      const trace = await page.evaluate(() => window.toggleCost.trace());
      assertContract(trace);
      observations[implementation] = trace;
      const runtime = await page.evaluate(() => window.toggleCost.runtime());
      for (const sample of runtime.samples) {
        assert.equal(sample.mountRenders, 1);
        assert.equal(sample.actionRenders, 1);
      }
      measurements[implementation] = {
        sourceBytes: Buffer.byteLength(await readFile(entry)),
        minifiedBytes: bytes.length,
        gzipBytes: gzipSync(bytes, { level: 9 }).length,
        brotliBytes: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
          .length,
        retainedSupportBytes: support.reduce((total, item) => total + item.bytes, 0),
        retainedSupport: support,
        medianMountMs: median(runtime.samples.map((sample) => sample.mountMs)),
        medianActionMs: median(runtime.samples.map((sample) => sample.actionMs)),
        runtime,
      };
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(observations.generated, observations.handwritten);
  const report = {
    schemaVersion: 1,
    scope:
      'One authored fixed-instance Toggle, React 19.2+, trusted host types; not the full official Toggle family or application acceptance.',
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
    measurements,
    limitations: [
      'Allocation counts and whole-library cost are unmeasured.',
      'Wall-clock samples are informational; no timing threshold or zero-overhead claim.',
      'Host render counts use the shared appearance callback; compositor paint counts are unmeasured.',
    ],
  };
  if (process.env.PUI_COMPILER_COST_REPORT)
    await writeFile(process.env.PUI_COMPILER_COST_REPORT, `${JSON.stringify(report, null, 2)}\n`);
  for (const [name, value] of Object.entries(measurements))
    t.diagnostic(
      `${name}: minified=${value.minifiedBytes} B gzip=${value.gzipBytes} B brotli=${value.brotliBytes} B retained-support=${value.retainedSupportBytes} B mount=${value.medianMountMs.toFixed(4)} ms action=${value.medianActionMs.toFixed(4)} ms`
    );
  t.diagnostic(
    `compile fresh-program=${freshProgramMs.toFixed(2)} ms shared-program-median=${report.compilation.sharedProgramMedianMs.toFixed(2)} ms; both hosts render once per measured mount/action`
  );
});
