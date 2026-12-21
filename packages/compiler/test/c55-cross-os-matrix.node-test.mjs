// Cross-OS & framework/SDK version matrix verification (#2519 Stage 5 · C55).
//
// Validates:
//  1. Live locked workspace framework/SDK resolution (React 19 current vs React 18 previous,
//     Vue 3, Vue 2, TypeScript, happy-dom, esbuild, playwright-core, pinned GPUI revision).
//  2. Cross-OS determinism across LF vs CRLF inputs and nested path normalization for all 5
//     official targets (React, Vue 3, Vue 2, Web Components, GPUI) plus the Flutter probe.
//  3. Structured matrix reporter invariants: probe separation, fail-closed missing-reason
//     rejection for skipped/not-applicable cells, anti-substitution guard across OSes, and
//     deterministic JSON + Markdown output.
//  4. Dedicated .github/workflows/compiler-04-cross-os-matrix.yml workflow governance and
//     3-OS official + separated probe coverage.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { COMPILER_STATUS } from '../src/index.ts';
import { AUTHORING_DECLARATIONS, PRELUDE_PATH, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { collectViolations } from '../../../scripts/ci/check-ci-schedule.mjs';
import {
  MATRIX_SCHEMA_VERSION,
  OFFICIAL_TARGETS,
  PROBE_TARGETS,
  REQUIRED_OFFICIAL_OS,
  aggregateMatrixReport,
  parseCargoTestSummary,
  parseTapSummary,
  renderMatrixMarkdown,
  resolveWorkspaceFrameworkVersions,
  validateMatrixCell,
} from '../../../scripts/ci/compiler-matrix-report.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const rootRequire = createRequire(path.join(repoRoot, 'package.json'));
const { parse: parseYaml } = rootRequire('yaml');

const CROSS_OS_SOURCE_LF = `import { definePrototype } from '@proto.ui/core/authoring';

export const CrossOsCounter = definePrototype({
  name: 'cross-os-counter',
  setup(def) {
    const props = def.props.define({
      caption: { type: 'string', default: 'count' },
      step: { type: 'number', default: 1 },
    });
    const value = def.state.define<number>('value', { initialize: () => 0 });
    const summary = def.derive(
      'summary',
      (read) => read.get(props.caption) + ':' + (read.get(value) > 0 ? 'pos' : 'zero')
    );
    const bump = def.action('bump', (run) => {
      run.set(value, run.get(value) + run.get(props.step));
    });
    def.expose.state('value', value);
    def.expose.action('bump', bump);
    def.event.on('press.commit', bump);
    return (view) => view.el('button', {}, [view.get(summary)]);
  },
});
`;

function compileFromSource(t, sourceText, subdir) {
  const workspace = mkdtempSync(path.join(os.tmpdir(), 'proto-c55-cross-os-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const nestedDir = path.join(workspace, ...subdir);
  mkdirSync(nestedDir, { recursive: true });
  const entry = path.join(nestedDir, 'counter.proto.ts');
  const tsconfig = path.join(workspace, 'tsconfig.json');
  writeFileSync(entry, sourceText, 'utf8');
  writeFileSync(
    tsconfig,
    JSON.stringify(
      {
        compilerOptions: {
          paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] },
        },
        files: [path.posix.join(...subdir, 'counter.proto.ts')],
      },
      null,
      2
    )
  );
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: workspace,
    project: tsconfig,
  });
  const produced = produceComponentIR(program, {
    fileName: entry,
    exportName: 'CrossOsCounter',
    publicName: 'CrossOsCounter',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

test('locked workspace exposes distinct real React current/previous, Vue 3, Vue 2, TypeScript, and GPUI pin', () => {
  const versions = resolveWorkspaceFrameworkVersions(repoRoot);
  assert.match(String(versions.typescript), /^5\.\d+\.\d+$/);
  assert.match(String(versions.reactCurrent), /^19\.\d+\.\d+$/);
  assert.equal(versions.reactCurrent, versions.reactDomCurrent);
  assert.match(String(versions.reactPrevious), /^(?:18\.3|19\.[01])\.\d+$/);
  assert.equal(versions.reactPrevious, versions.reactDomPrevious);
  assert.notEqual(
    versions.reactCurrent,
    versions.reactPrevious,
    'Current and previous React installations must be distinct locked peers'
  );
  assert.match(String(versions.vue3), /^3\.\d+\.\d+$/);
  assert.match(String(versions.vue2), /^2\.\d+\.\d+$/);
  assert.match(String(versions.happyDom), /^\d+\.\d+\.\d+$/);
  assert.match(String(versions.esbuild), /^\d+\.\d+\.\d+$/);
  assert.match(String(versions.playwright), /^\d+\.\d+\.\d+$/);
  assert.match(String(versions.gpuiPin), /^0\.2\.2@[0-9a-f]{12}$/);
  for (const dir of [
    versions.reactCurrentDir,
    versions.reactPreviousDir,
    versions.reactDomPreviousDir,
  ]) {
    assert.ok(dir && existsSync(path.join(dir, 'package.json')), `Missing resolved dir: ${dir}`);
  }
});

test('all 5 official targets and Flutter probe emit byte-identical LF output across LF and CRLF sources', (t) => {
  assert.ok(!PRELUDE_PATH.includes('\\'), `PRELUDE_PATH must use TypeScript POSIX slashes: ${PRELUDE_PATH}`);
  assert.ok(
    !AUTHORING_DECLARATIONS.includes('\\'),
    `AUTHORING_DECLARATIONS must use TypeScript POSIX slashes: ${AUTHORING_DECLARATIONS}`
  );
  const lfComponent = compileFromSource(t, CROSS_OS_SOURCE_LF, ['src', 'unix']);
  const crlfComponent = compileFromSource(
    t,
    CROSS_OS_SOURCE_LF.replaceAll('\n', '\r\n'),
    ['src', 'win', 'nested']
  );

  assert.equal(COMPILER_STATUS.targets.flutter, 'probe');
  const targets = [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
    ['gpui', emitGpui],
    ['flutter', emitFlutter],
  ];

  for (const [name, emit] of targets) {
    const fromLf = emit(lfComponent);
    const fromCrlf = emit(crlfComponent);
    assert.equal(
      fromCrlf,
      fromLf,
      `${name} emitted different bytes for CRLF vs LF source inputs`
    );
    assert.ok(!fromLf.includes('\r'), `${name} emitted stray CR characters`);
    assert.ok(
      !/from\s+["'][^"']*\\[^"']*["']/.test(fromLf),
      `${name} emitted Windows backslash in import specifier`
    );
  }
});

test('matrix reporter parses TAP, spec, and Cargo outputs and enforces fail-closed cell validation', () => {
  assert.deepEqual(
    parseTapSummary(
      'TAP version 13\nok 1 - example\n1..3\n# tests 3\n# suites 0\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 1\n# todo 0\n'
    ),
    { tests: 3, passed: 2, failed: 0, skipped: 1 }
  );
  assert.deepEqual(
    parseTapSummary('ℹ tests 5\nℹ pass 4\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\n'),
    { tests: 5, passed: 4, failed: 1, skipped: 0 }
  );
  assert.deepEqual(
    parseCargoTestSummary(
      [
        'running 12 tests',
        'test result: ok. 12 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.01s',
        'running 4 tests',
        'test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.02s',
      ].join('\n')
    ),
    { tests: 17, passed: 16, failed: 0, skipped: 1 }
  );

  const validPassed = {
    schemaVersion: MATRIX_SCHEMA_VERSION,
    cellId: 'linux-react-current',
    category: 'official',
    os: 'linux',
    arch: 'x64',
    target: 'react',
    sdk: 'React current',
    sdkVersion: 'reactCurrent=19.2.6',
    status: 'passed',
    skipOrNaReason: null,
    command: 'NODE --test react-target.node-test.mjs',
    exitCode: 0,
    counts: { tests: 4, passed: 4, failed: 0, skipped: 0, durationMs: 120 },
    toolchainVersions: { node: 'v24.0.0', reactCurrent: '19.2.6' },
  };
  assert.equal(validateMatrixCell(validPassed).cellId, 'linux-react-current');

  // Probe target cannot masquerade as an official cell.
  assert.throws(
    () => validateMatrixCell({ ...validPassed, cellId: 'bad-probe', target: 'flutter' }),
    /not an official target/
  );
  // Official target cannot be hidden inside probe category.
  assert.throws(
    () =>
      validateMatrixCell({
        ...validPassed,
        cellId: 'bad-official',
        category: 'probe',
        target: 'react',
      }),
    /not a known probe target/
  );
  // Skipped or N/A cells must carry an explicit non-empty reason.
  for (const status of ['skipped', 'not-applicable']) {
    assert.throws(
      () =>
        validateMatrixCell({
          ...validPassed,
          cellId: `missing-reason-${status}`,
          status,
          skipOrNaReason: '   ',
          exitCode: null,
          counts: { tests: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 },
        }),
      /requires a non-empty skipOrNaReason/
    );
  }
  // Zero-test or non-zero-exit cells cannot be marked passed.
  assert.throws(
    () =>
      validateMatrixCell({
        ...validPassed,
        cellId: 'zero-passed',
        counts: { tests: 0, passed: 0, failed: 0, skipped: 0, durationMs: 1 },
      }),
    /counts\.passed > 0/
  );
  assert.throws(
    () => validateMatrixCell({ ...validPassed, cellId: 'nonzero-exit', exitCode: 1 }),
    /exitCode === 0/
  );
});

test('matrix aggregator prevents single-OS substitution, separates probes, and renders full version report', () => {
  const mkCell = (overrides) => ({
    schemaVersion: MATRIX_SCHEMA_VERSION,
    category: 'official',
    os: 'linux',
    arch: 'x64',
    target: 'react',
    sdk: 'React current',
    sdkVersion: '19.2.6',
    status: 'passed',
    skipOrNaReason: null,
    command: 'NODE --test',
    exitCode: 0,
    counts: { tests: 3, passed: 3, failed: 0, skipped: 0, durationMs: 50 },
    toolchainVersions: {
      arch: 'x64',
      node: 'v24.11.0',
      pnpm: '10.32.1',
      typescript: '5.9.3',
      reactCurrent: '19.2.6',
      reactPrevious: '18.3.1',
      vue3: '3.5.31',
      vue2: '2.6.14',
      chromium: 'Chromium 135',
      rustc: 'rustc 1.98.1',
      gpuiPin: '0.2.2@62e5991dd0f0',
    },
    ...overrides,
  });

  // Single OS passing MUST NOT pass strict cross-OS matrix verification.
  const singleOs = aggregateMatrixReport(
    [mkCell({ cellId: 'linux-only-react', os: 'linux' })],
    { sourceSha: 'a'.repeat(40) },
    { requireAllOfficialOs: true }
  );
  assert.equal(singleOs.officialPassed, false);
  assert.deepEqual(singleOs.missingOfficialOs, ['macos', 'windows']);

  // Full 3-OS official matrix + separated probes (including an explicit skipped Qt6 cell).
  const fullCells = [
    mkCell({ cellId: 'linux-react-19', os: 'linux', target: 'react' }),
    mkCell({ cellId: 'macos-react-19', os: 'macos', arch: 'arm64', target: 'react' }),
    mkCell({ cellId: 'windows-react-19', os: 'windows', target: 'react' }),
    mkCell({
      cellId: 'linux-gpui-window',
      os: 'linux',
      target: 'gpui',
      status: 'not-applicable',
      exitCode: null,
      counts: { tests: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 },
      skipOrNaReason: 'Real-window proto-ui-gpui fixture is pinned to macOS.',
    }),
    mkCell({
      cellId: 'linux-probe-flutter',
      category: 'probe',
      os: 'linux',
      target: 'flutter',
      sdk: 'Flutter / Dart probe',
      sdkVersion: 'Flutter 3.44.9',
      counts: { tests: 5, passed: 5, failed: 0, skipped: 0, durationMs: 900 },
      toolchainVersions: { flutter: 'Flutter 3.44.9', dart: 'Dart 3.11.0' },
    }),
    mkCell({
      cellId: 'windows-probe-qt',
      category: 'probe',
      os: 'windows',
      target: 'qt-cpp',
      sdk: 'Qt6 / C++ probe',
      sdkVersion: null,
      status: 'skipped',
      exitCode: null,
      counts: { tests: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 },
      skipOrNaReason: 'Qt6Widgets SDK not installed on windows-latest runner.',
      toolchainVersions: {},
    }),
  ];
  const fullReport = aggregateMatrixReport(
    fullCells,
    { sourceSha: 'b'.repeat(40), sourceRef: 'refs/heads/main', runId: '12345' },
    { requireAllOfficialOs: true }
  );
  assert.equal(fullReport.officialPassed, true);
  assert.deepEqual(fullReport.missingOfficialOs, []);
  assert.equal(fullReport.officialCells.length, 4);
  assert.equal(fullReport.probeCells.length, 2);
  assert.equal(fullReport.summary.official.passed, 3);
  assert.equal(fullReport.summary.official.notApplicable, 1);
  assert.equal(fullReport.summary.probes.passed, 1);
  assert.equal(fullReport.summary.probes.skipped, 1);
  assert.equal(fullReport.skippedOrNaCells.length, 2);

  const md = renderMatrixMarkdown(fullReport);
  assert.match(md, /## Official Targets Matrix/);
  assert.match(md, /## Probes Matrix \(Non-Official — Kept Separate\)/);
  assert.match(md, /## Skipped & Not-Applicable Cells \(Explicit Reasons\)/);
  assert.match(md, /Qt6Widgets SDK not installed on windows-latest runner/);
  assert.match(md, /Real-window proto-ui-gpui fixture is pinned to macOS/);
  assert.match(md, /19\.2\.6/);
  assert.match(md, /18\.3\.1/);
  assert.match(md, /3\.5\.31/);
  assert.match(md, /2\.6\.14/);

  // A failure on one official OS fails the entire official matrix even when other OSes pass.
  const windowsFailed = aggregateMatrixReport(
    [
      ...fullCells.slice(0, 2),
      mkCell({
        cellId: 'windows-react-19',
        os: 'windows',
        status: 'failed',
        exitCode: 1,
        counts: { tests: 3, passed: 2, failed: 1, skipped: 0, durationMs: 40 },
      }),
    ],
    { sourceSha: 'c'.repeat(40) },
    { requireAllOfficialOs: true }
  );
  assert.equal(windowsFailed.officialPassed, false);
  assert.ok(windowsFailed.strictViolations.some((msg) => /1 official matrix cell/.test(msg)));

  assert.deepEqual(REQUIRED_OFFICIAL_OS, ['linux', 'macos', 'windows']);
  assert.ok(OFFICIAL_TARGETS.includes('gpui'));
  assert.ok(!OFFICIAL_TARGETS.includes('flutter'));
  assert.deepEqual(PROBE_TARGETS, ['flutter', 'qt-cpp']);
});

test('compiler-04-cross-os-matrix workflow complies with CI policy and separates official OS matrix from probes', () => {
  const workflowPath = path.join(repoRoot, '.github/workflows/compiler-04-cross-os-matrix.yml');
  assert.ok(existsSync(workflowPath), 'Missing .github/workflows/compiler-04-cross-os-matrix.yml');
  const violations = collectViolations();
  assert.deepEqual(
    violations,
    [],
    `CI schedule/workflow policy violations: ${JSON.stringify(violations, null, 2)}`
  );

  const doc = parseYaml(readFileSync(workflowPath, 'utf8'));
  assert.deepEqual(Object.keys(doc.on), ['workflow_dispatch']);
  assert.deepEqual(doc.permissions, { contents: 'read' });
  assert.equal(doc.concurrency?.['cancel-in-progress'], false);

  for (const officialJobName of ['official-web-matrix', 'official-native-gpui']) {
    const job = doc.jobs[officialJobName];
    assert.ok(job, `Missing job ${officialJobName}`);
    assert.equal(job.strategy?.['fail-fast'], false);
    const runners = (job.strategy?.matrix?.include ?? []).map((entry) => entry.runner);
    assert.deepEqual(runners, ['ubuntu-24.04', 'macos-latest', 'windows-latest']);
  }

  for (const probeJobName of ['probe-flutter-dart', 'probe-qt-cpp']) {
    assert.ok(doc.jobs[probeJobName], `Missing separated probe job ${probeJobName}`);
  }
  assert.ok(doc.jobs['matrix-report'], 'Missing matrix-report aggregator job');
  assert.equal(doc.jobs['matrix-report'].if, 'always()');
  const aggregateRun = (doc.jobs['matrix-report'].steps ?? [])
    .map((step) => String(step.run ?? ''))
    .join('\n');
  assert.match(aggregateRun, /compiler-matrix-report\.mjs aggregate/);
  assert.match(aggregateRun, /--strict/);
});
