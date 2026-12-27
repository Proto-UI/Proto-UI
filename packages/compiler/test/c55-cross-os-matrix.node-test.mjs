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
import { spawnSync } from 'node:child_process';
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
  EXPECTED_OFFICIAL_MATRIX_CELLS,
  EXPECTED_PROBE_MATRIX_CELLS,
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
  rootSurface: {resolution:{kind:'declared',tag:'button'},layout:{kind:'explicit',targets:{}}}, name: 'cross-os-counter',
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
    return view => view.get(summary);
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
  assert.match(String(versions.gpuiPin), /^\d+\.\d+\.\d+$/);
  for (const dir of [
    versions.reactCurrentDir,
    versions.reactPreviousDir,
    versions.reactDomPreviousDir,
  ]) {
    assert.ok(dir && existsSync(path.join(dir, 'package.json')), `Missing resolved dir: ${dir}`);
  }
});

test('all 5 official targets and Flutter probe emit byte-identical LF output across LF and CRLF sources', (t) => {
  assert.ok(
    !PRELUDE_PATH.includes('\\'),
    `PRELUDE_PATH must use TypeScript POSIX slashes: ${PRELUDE_PATH}`
  );
  assert.ok(
    !AUTHORING_DECLARATIONS.includes('\\'),
    `AUTHORING_DECLARATIONS must use TypeScript POSIX slashes: ${AUTHORING_DECLARATIONS}`
  );
  const lfComponent = compileFromSource(t, CROSS_OS_SOURCE_LF, ['src', 'unix']);
  const crlfComponent = compileFromSource(t, CROSS_OS_SOURCE_LF.replaceAll('\n', '\r\n'), [
    'src',
    'win',
    'nested',
  ]);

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
    assert.equal(fromCrlf, fromLf, `${name} emitted different bytes for CRLF vs LF source inputs`);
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
      rustc: 'rustc 1.100.1',
      gpuiPin: '0.3.0',
    },
    ...overrides,
  });

  // Single OS passing MUST NOT pass strict cross-OS matrix verification.
  const singleOs = aggregateMatrixReport(
    [mkCell({ cellId: 'linux-only-react', os: 'linux' })],
    { sourceSha: 'a'.repeat(40) },
    {
      requireAllOfficialOs: true,
      expectedOfficialCells: ['linux-only-react'],
      expectedProbeCells: null,
    }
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
    {
      requireAllOfficialOs: true,
      expectedOfficialCells: fullCells
        .filter((cell) => cell.category === 'official')
        .map((cell) => cell.cellId),
      expectedProbeCells: null,
    }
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
    {
      requireAllOfficialOs: true,
      expectedOfficialCells: fullCells
        .filter((cell) => cell.category === 'official')
        .map((cell) => cell.cellId),
      expectedProbeCells: null,
    }
  );
  assert.equal(windowsFailed.officialPassed, false);
  assert.ok(windowsFailed.strictViolations.some((msg) => /1 official matrix cell/.test(msg)));

  assert.deepEqual(REQUIRED_OFFICIAL_OS, ['linux', 'macos', 'windows']);
  assert.ok(OFFICIAL_TARGETS.includes('gpui'));
  assert.ok(!OFFICIAL_TARGETS.includes('flutter'));
  assert.deepEqual(PROBE_TARGETS, ['flutter', 'qt-cpp']);
});

const AUDITED_29_OFFICIAL_IDS = [
  'linux-node-ts-core',
  'linux-react-current',
  'linux-react-previous',
  'linux-vue3',
  'linux-vue2',
  'linux-web-components',
  'linux-gpui-rust-hygiene',
  'linux-gpui-headless-consumer',
  'linux-gpui-protocol-style',
  'linux-gpui-adapter-window',
  'macos-node-ts-core',
  'macos-react-current',
  'macos-react-previous',
  'macos-vue3',
  'macos-vue2',
  'macos-web-components',
  'macos-gpui-rust-hygiene',
  'macos-gpui-headless-consumer',
  'macos-gpui-workspace',
  'windows-node-ts-core',
  'windows-react-current',
  'windows-react-previous',
  'windows-vue3',
  'windows-vue2',
  'windows-web-components',
  'windows-gpui-rust-hygiene',
  'windows-gpui-headless-consumer',
  'windows-gpui-protocol-style',
  'windows-gpui-adapter-window',
];

const GPUI_ADAPTER_NA_REASON =
  'Real-window proto-ui-gpui adapter crate is pinned to macOS (ci.yml rust-macos & internal/records/2026-09-22-gpui-adapter-architecture-decision.md)';
const WINDOWS_FLUTTER_SKIP_REASON =
  'flutter-target/flutter-segments spawn PUI_FLUTTER directly without Windows .bat shell wrapping; full Flutter SDK probe runs on linux and macos';
const WINDOWS_QT_SKIP_REASON =
  'Qt6Widgets SDK not installed on GitHub-hosted windows-latest runner; Qt6 native compile/replay is executed on ubuntu-24.04';

function makeMatrixReceipt(spec, { status = 'passed', reason = null, ...rest } = {}) {
  const counts =
    status === 'passed'
      ? { tests: 5, passed: 5, failed: 0, skipped: 0, durationMs: 100 }
      : status === 'failed'
        ? { tests: 5, passed: 4, failed: 1, skipped: 0, durationMs: 100 }
        : { tests: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 };
  return {
    schemaVersion: MATRIX_SCHEMA_VERSION,
    cellId: spec.cellId,
    category: spec.category,
    os: spec.os,
    arch: spec.os === 'macos' ? 'arm64' : 'x64',
    runnerOs: spec.os === 'macos' ? 'macOS' : spec.os === 'windows' ? 'Windows' : 'Linux',
    target: spec.target,
    sdk: `${spec.target} matrix sdk`,
    sdkVersion: '1.0.0',
    status,
    skipOrNaReason: reason,
    note: null,
    command: status === 'passed' || status === 'failed' ? 'NODE --test' : null,
    exitCode: status === 'passed' ? 0 : status === 'failed' ? 1 : null,
    counts,
    startedAt: '2026-12-22T00:00:00.000Z',
    finishedAt: '2026-12-22T00:00:01.000Z',
    toolchainVersions: { node: 'v24.22.1' },
    ...rest,
  };
}

function buildFullOfficialReceipts() {
  return EXPECTED_OFFICIAL_MATRIX_CELLS.map((spec) =>
    spec.cellId === 'linux-gpui-adapter-window' || spec.cellId === 'windows-gpui-adapter-window'
      ? makeMatrixReceipt(spec, { status: 'not-applicable', reason: GPUI_ADAPTER_NA_REASON })
      : makeMatrixReceipt(spec)
  );
}

function buildFullProbeReceipts() {
  return EXPECTED_PROBE_MATRIX_CELLS.map((spec) => {
    if (spec.cellId === 'windows-probe-flutter-sdk') {
      return makeMatrixReceipt(spec, {
        status: 'skipped',
        reason: WINDOWS_FLUTTER_SKIP_REASON,
      });
    }
    if (spec.cellId === 'windows-probe-qt-native') {
      return makeMatrixReceipt(spec, {
        status: 'skipped',
        reason: WINDOWS_QT_SKIP_REASON,
      });
    }
    return makeMatrixReceipt(spec);
  });
}

// Exact composition of GitHub run 50982347775 (attempt 1, main b72c3c1e, artifact 17515852292):
// Official Native GPUI (macos) and Probe Qt6 macOS were cancelled after partial/no upload, so
// 3 official cells (macos-gpui-rust-hygiene, macos-gpui-headless-consumer, macos-gpui-workspace)
// and 2 non-official macOS Qt probe cells produced no JSON receipts.
function buildAudited26Of29Receipts() {
  const missingOfficial = new Set([
    'macos-gpui-headless-consumer',
    'macos-gpui-rust-hygiene',
    'macos-gpui-workspace',
  ]);
  const missingProbe = new Set(['macos-probe-qt-emit', 'macos-probe-qt-native']);
  return [
    ...buildFullOfficialReceipts().filter((cell) => !missingOfficial.has(cell.cellId)),
    ...buildFullProbeReceipts().filter((cell) => !missingProbe.has(cell.cellId)),
  ];
}

test('matrix aggregator enforces exact 29 official-cell manifest (C58 F02 26/29 denominator shrink)', () => {
  assert.equal(EXPECTED_OFFICIAL_MATRIX_CELLS.length, 29);
  assert.deepEqual(
    EXPECTED_OFFICIAL_MATRIX_CELLS.map((cell) => cell.cellId).sort(),
    [...AUDITED_29_OFFICIAL_IDS].sort()
  );
  assert.equal(EXPECTED_PROBE_MATRIX_CELLS.length, 11);
  for (const spec of EXPECTED_OFFICIAL_MATRIX_CELLS) {
    assert.equal(spec.category, 'official');
    assert.ok(spec.cellId.startsWith(`${spec.os}-`), `${spec.cellId} must belong to ${spec.os}`);
  }

  const auditedCells = buildAudited26Of29Receipts();
  assert.equal(auditedCells.filter((c) => c.category === 'official').length, 26);
  assert.equal(auditedCells.filter((c) => c.category === 'probe').length, 9);
  const metadata = {
    sourceSha: 'b72c3c1e9d48d56573f145823ea9f64cfe0aa834',
    sourceRef: 'refs/heads/main',
    runId: '50982347775',
    generatedAt: '2026-12-22T00:00:00.000Z',
  };

  // Exact options used by aggregate --strict and by the C58 minimal reproduction.
  const strictReport = aggregateMatrixReport(auditedCells, metadata, {
    requireAllOfficialOs: true,
  });
  assert.equal(strictReport.officialPassed, false);
  assert.equal(strictReport.summary.official.totalCells, 29);
  assert.equal(strictReport.summary.official.expectedCells, 29);
  assert.equal(strictReport.summary.official.receivedCells, 26);
  assert.equal(strictReport.summary.official.passed, 24);
  assert.equal(strictReport.summary.official.failed, 0);
  assert.equal(strictReport.summary.official.skipped, 0);
  assert.equal(strictReport.summary.official.notApplicable, 2);
  assert.equal(strictReport.summary.official.missing, 3);
  assert.deepEqual(strictReport.missingOfficialCellIds, [
    'macos-gpui-headless-consumer',
    'macos-gpui-rust-hygiene',
    'macos-gpui-workspace',
  ]);
  // OS-level presence check alone cannot detect this partial cancellation: macOS still has 6 web cells.
  assert.deepEqual(strictReport.missingOfficialOs, []);
  assert.ok(
    strictReport.strictViolations.some(
      (msg) =>
        msg.includes('Missing official matrix cell receipts') &&
        msg.includes('macos-gpui-workspace') &&
        msg.includes('macos-gpui-rust-hygiene') &&
        msg.includes('macos-gpui-headless-consumer')
    )
  );

  // Missing official cells also fail without requireAllOfficialOs; officialPassed cannot be true.
  const defaultReport = aggregateMatrixReport(auditedCells, metadata);
  assert.equal(defaultReport.officialPassed, false);
  assert.equal(defaultReport.summary.official.totalCells, 29);
  assert.deepEqual(defaultReport.missingOfficialCellIds, strictReport.missingOfficialCellIds);

  // Intentional probe skips and official N/A cells keep their explicit reasons and statuses.
  assert.equal(strictReport.summary.probes.passed, 7);
  assert.equal(strictReport.summary.probes.skipped, 2);
  assert.equal(strictReport.summary.probes.missing, 2);
  assert.deepEqual(strictReport.missingProbeCellIds, [
    'macos-probe-qt-emit',
    'macos-probe-qt-native',
  ]);
  const skippedById = new Map(strictReport.skippedOrNaCells.map((item) => [item.cellId, item]));
  assert.equal(skippedById.size, 4);
  assert.equal(skippedById.get('linux-gpui-adapter-window')?.status, 'not-applicable');
  assert.equal(skippedById.get('linux-gpui-adapter-window')?.reason, GPUI_ADAPTER_NA_REASON);
  assert.equal(skippedById.get('windows-gpui-adapter-window')?.status, 'not-applicable');
  assert.equal(skippedById.get('windows-probe-flutter-sdk')?.status, 'skipped');
  assert.equal(skippedById.get('windows-probe-flutter-sdk')?.reason, WINDOWS_FLUTTER_SKIP_REASON);
  assert.equal(skippedById.get('windows-probe-qt-native')?.status, 'skipped');
  assert.equal(skippedById.get('windows-probe-qt-native')?.reason, WINDOWS_QT_SKIP_REASON);

  const md = renderMatrixMarkdown(strictReport);
  assert.match(md, /\*\*Official Matrix Verdict:\*\* FAIL/);
  assert.match(
    md,
    /\*\*Missing Official Cells \(3\):\*\* macos-gpui-headless-consumer, macos-gpui-rust-hygiene, macos-gpui-workspace/
  );
  assert.match(md, /24 passed, 0 failed, 0 skipped, 2 N\/A, 3 missing/);
  assert.match(md, /## Missing Official Cells/);
  assert.ok(md.includes(GPUI_ADAPTER_NA_REASON));
  assert.ok(md.includes(WINDOWS_FLUTTER_SKIP_REASON));

  // Deterministic regardless of input cell order or wall-clock when metadata is fixed.
  const reversedReport = aggregateMatrixReport([...auditedCells].reverse(), metadata, {
    requireAllOfficialOs: true,
  });
  assert.equal(JSON.stringify(reversedReport), JSON.stringify(strictReport));
});

test('matrix aggregator admits complete 29 official cells and rejects single omissions, spoofs, and extras', () => {
  const fullOfficial = buildFullOfficialReceipts();
  const fullProbes = buildFullProbeReceipts();
  const fullReport = aggregateMatrixReport(fullOfficial, {
    sourceSha: 'c'.repeat(40),
    generatedAt: '2026-12-22T00:00:00.000Z',
  });
  assert.equal(fullReport.officialPassed, true);
  assert.deepEqual(fullReport.strictViolations, []);
  assert.deepEqual(fullReport.missingOfficialCellIds, []);
  assert.equal(fullReport.summary.official.totalCells, 29);
  assert.equal(fullReport.summary.official.passed, 27);
  assert.equal(fullReport.summary.official.notApplicable, 2);
  assert.equal(fullReport.summary.official.missing, 0);
  assert.equal(fullReport.summary.official.executedTests, 27 * 5);
  assert.equal(fullReport.summary.official.passedTests, 27 * 5);
  assert.match(renderMatrixMarkdown(fullReport), /\*\*Official Matrix Verdict:\*\* PASS/);

  // Non-official probe failures and missing probe receipts do not block or shrink official results.
  const probesFailedOrMissing = aggregateMatrixReport(
    [
      ...fullOfficial,
      makeMatrixReceipt(
        EXPECTED_PROBE_MATRIX_CELLS.find((c) => c.cellId === 'linux-probe-flutter-admission'),
        { status: 'failed' }
      ),
    ],
    { sourceSha: 'c'.repeat(40) },
    { requireAllOfficialOs: true }
  );
  assert.equal(probesFailedOrMissing.officialPassed, true);
  assert.equal(probesFailedOrMissing.summary.probes.failed, 1);
  assert.equal(probesFailedOrMissing.summary.probes.totalCells, 1);
  assert.equal(probesFailedOrMissing.missingProbeCellIds.length, 10);

  // Every one of the 29 expected official cellIds is individually required (incl. N/A receipts).
  for (const spec of EXPECTED_OFFICIAL_MATRIX_CELLS) {
    const withoutOne = fullOfficial.filter((cell) => cell.cellId !== spec.cellId);
    const report = aggregateMatrixReport(withoutOne, {}, { requireAllOfficialOs: true });
    assert.equal(report.officialPassed, false, `omitting ${spec.cellId} must fail official gate`);
    assert.equal(report.summary.official.totalCells, 29);
    assert.equal(report.summary.official.missing, 1);
    assert.deepEqual(report.missingOfficialCellIds, [spec.cellId]);
  }

  // A receipt cannot fill another OS/target's slot by borrowing its cellId.
  const spoofedOs = fullOfficial.map((cell) =>
    cell.cellId === 'macos-gpui-workspace' ? { ...cell, os: 'linux' } : cell
  );
  const spoofedReport = aggregateMatrixReport(spoofedOs, {}, { requireAllOfficialOs: true });
  assert.equal(spoofedReport.officialPassed, false);
  assert.deepEqual(spoofedReport.missingOfficialCellIds, ['macos-gpui-workspace']);
  assert.equal(spoofedReport.mismatchedOfficialCells.length, 1);
  assert.equal(spoofedReport.mismatchedOfficialCells[0].cellId, 'macos-gpui-workspace');

  const spoofedTarget = fullOfficial.map((cell) =>
    cell.cellId === 'macos-gpui-workspace' ? { ...cell, target: 'react' } : cell
  );
  assert.equal(
    aggregateMatrixReport(spoofedTarget, {}, { requireAllOfficialOs: true }).officialPassed,
    false
  );

  // Extra official cells outside the manifest are rejected under admission.
  const extraOfficial = aggregateMatrixReport(
    [
      ...fullOfficial,
      makeMatrixReceipt({
        cellId: 'linux-unexpected-extra-official',
        category: 'official',
        os: 'linux',
        target: 'react',
      }),
    ],
    {},
    { requireAllOfficialOs: true }
  );
  assert.equal(extraOfficial.officialPassed, false);
  assert.deepEqual(extraOfficial.unexpectedOfficialCellIds, ['linux-unexpected-extra-official']);
});

test('aggregate CLI exits non-zero on 26/29 official cells and passes on 29-cell re-run recovery', (t) => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), 'proto-c55-f02-cli-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const inputDir = path.join(workspace, 'c55-cells');
  const scriptFile = path.join(repoRoot, 'scripts/ci/compiler-matrix-report.mjs');

  const writeReceipts = (subdir, receipts) => {
    const dir = path.join(inputDir, subdir);
    mkdirSync(dir, { recursive: true });
    for (const cell of receipts) {
      writeFileSync(path.join(dir, `${cell.cellId}.json`), JSON.stringify(cell, null, 2) + '\n');
    }
  };

  const runAggregate = (label, extraArgs = []) => {
    const outJson = path.join(workspace, `${label}.json`);
    const outMd = path.join(workspace, `${label}.md`);
    const result = spawnSync(
      process.execPath,
      [
        scriptFile,
        'aggregate',
        '--input-dir',
        inputDir,
        '--out-json',
        outJson,
        '--out-md',
        outMd,
        '--source-sha',
        'b72c3c1e9d48d56573f145823ea9f64cfe0aa834',
        '--source-ref',
        'refs/heads/main',
        '--run-id',
        '50982347775',
        ...extraArgs,
      ],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
      }
    );
    assert.equal(result.error, undefined, result.error?.message);
    assert.ok(existsSync(outJson), `Expected report JSON to be written: ${result.stderr}`);
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      report: JSON.parse(readFileSync(outJson, 'utf8')),
      markdown: readFileSync(outMd, 'utf8'),
    };
  };

  const audited = buildAudited26Of29Receipts();
  writeReceipts(
    'c55-cells-web-all',
    audited.filter((cell) => cell.category === 'official')
  );
  writeReceipts(
    'c55-cells-probe-all',
    audited.filter((cell) => cell.category === 'probe')
  );

  const strictPartial = runAggregate('partial-strict', ['--strict']);
  assert.equal(strictPartial.status, 1, strictPartial.stdout + strictPartial.stderr);
  assert.equal(strictPartial.report.officialPassed, false);
  assert.equal(strictPartial.report.summary.official.totalCells, 29);
  assert.equal(strictPartial.report.summary.official.passed, 24);
  assert.equal(strictPartial.report.summary.official.notApplicable, 2);
  assert.equal(strictPartial.report.summary.official.missing, 3);
  assert.match(strictPartial.stderr, /\[c55-matrix\] FAIL:/);
  assert.match(strictPartial.stderr, /Missing official matrix cell receipts \(3 of 29 expected/);
  assert.match(strictPartial.markdown, /macos-gpui-workspace/);

  // Even non-strict aggregate writes officialPassed=false when official receipts are missing.
  const nonStrictPartial = runAggregate('partial-nonstrict');
  assert.equal(nonStrictPartial.status, 0);
  assert.equal(nonStrictPartial.report.officialPassed, false);
  assert.equal(nonStrictPartial.report.summary.official.totalCells, 29);

  // Re-run supplies the cancelled macOS GPUI official cells; strict aggregate recomputes 29 and passes.
  const recoveredOfficial = buildFullOfficialReceipts().filter((cell) =>
    ['macos-gpui-headless-consumer', 'macos-gpui-rust-hygiene', 'macos-gpui-workspace'].includes(
      cell.cellId
    )
  );
  writeReceipts('c55-cells-gpui-macos-rerun', recoveredOfficial);
  const strictRecovered = runAggregate('recovered-strict', ['--strict']);
  assert.equal(strictRecovered.status, 0, strictRecovered.stdout + strictRecovered.stderr);
  assert.equal(strictRecovered.report.officialPassed, true);
  assert.deepEqual(strictRecovered.report.strictViolations, []);
  assert.equal(strictRecovered.report.summary.official.totalCells, 29);
  assert.equal(strictRecovered.report.summary.official.passed, 27);
  assert.equal(strictRecovered.report.summary.official.notApplicable, 2);
  assert.equal(strictRecovered.report.summary.official.missing, 0);
  // Probe receipts from cancelled macOS Qt job remain reported as missing probes; Windows skips stay skipped.
  assert.deepEqual(strictRecovered.report.missingProbeCellIds, [
    'macos-probe-qt-emit',
    'macos-probe-qt-native',
  ]);
  assert.equal(strictRecovered.report.summary.probes.skipped, 2);
  assert.equal(strictRecovered.report.skippedOrNaCells.length, 4);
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

  // Bind the report's expected manifests 1:1 to the workflow's declared matrix --cell-id templates.
  const extractExpandedCellIds = (jobNames) => {
    const ids = new Set();
    for (const jobName of jobNames) {
      for (const step of doc.jobs[jobName].steps ?? []) {
        const run = String(step.run ?? '');
        for (const match of run.matchAll(/--cell-id\s+"([^"]+)"/g)) {
          const template = match[1];
          if (template.includes('${{ matrix.os }}')) {
            for (const osName of REQUIRED_OFFICIAL_OS) {
              ids.add(template.replaceAll('${{ matrix.os }}', osName));
            }
          } else {
            assert.ok(!template.includes('${{'), `Unexpected expression in --cell-id: ${template}`);
            ids.add(template);
          }
        }
      }
    }
    return [...ids].sort();
  };

  const workflowOfficialIds = extractExpandedCellIds([
    'official-web-matrix',
    'official-native-gpui',
  ]);
  const manifestOfficialIds = EXPECTED_OFFICIAL_MATRIX_CELLS.map((cell) => cell.cellId).sort();
  for (const id of manifestOfficialIds) {
    assert.ok(
      workflowOfficialIds.includes(id),
      `Manifest official cell ${id} missing from workflow`
    );
  }
  // Only the non-selected branch alternatives may appear as extra workflow templates:
  // macos runs macos-gpui-workspace, while linux/windows run *-gpui-protocol-style + N/A adapter-window.
  assert.deepEqual(
    workflowOfficialIds.filter((id) => !manifestOfficialIds.includes(id)),
    ['macos-gpui-adapter-window', 'macos-gpui-protocol-style']
  );
  for (const osName of REQUIRED_OFFICIAL_OS) {
    const count = EXPECTED_OFFICIAL_MATRIX_CELLS.filter((cell) => cell.os === osName).length;
    assert.equal(count, osName === 'macos' ? 9 : 10);
  }

  const workflowProbeIds = extractExpandedCellIds(['probe-flutter-dart', 'probe-qt-cpp']);
  const manifestProbeIds = EXPECTED_PROBE_MATRIX_CELLS.map((cell) => cell.cellId).sort();
  for (const id of manifestProbeIds) {
    assert.ok(workflowProbeIds.includes(id), `Manifest probe cell ${id} missing from workflow`);
  }
  assert.deepEqual(
    workflowProbeIds.filter((id) => !manifestProbeIds.includes(id)),
    ['linux-probe-qt-emit', 'linux-probe-qt-native']
  );
});
