import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { commandEnv } from '../compiler-04-hosted.mjs';
import {
  DEFAULT_MANIFEST_PATH,
  auditCompilerPrTestManifest,
  discoverCompilerTests,
  loadCompilerPrTestManifest,
  runCompilerPrTests,
} from '../compiler-pr-tests.mjs';
import {
  REQUIRE_RUST_TOOLS_ENV,
  isRustToolsRequired,
  resolveRustTools,
} from '../../../packages/compiler/test/fixtures/rust-tools.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

function tempFixture(t, files) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pui-compiler-pr-tests-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = path.join(root, relativePath);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content);
  }
  return root;
}

function baseManifest(overrides = {}) {
  return {
    schemaVersion: 1,
    testDir: 'packages/compiler/test',
    testSuffix: '.node-test.mjs',
    selected: [
      {
        file: 'packages/compiler/test/core.node-test.mjs',
        required: true,
        reason: 'Fixed core test.',
      },
    ],
    prGates: [
      {
        file: 'packages/compiler/test/gate.node-test.mjs',
        runner: 'scripts/ci/compiler-gates.mjs',
        reason: 'Covered by compiler gates.',
      },
    ],
    fullOnly: [
      {
        file: 'packages/compiler/test/full.node-test.mjs',
        reason: 'Deferred to full compiler suite.',
      },
    ],
    ...overrides,
  };
}

function fakeTestContext() {
  const diagnostics = [];
  const skips = [];
  return {
    diagnostics,
    skips,
    diagnostic(message) {
      diagnostics.push(message);
    },
    skip(message) {
      skips.push(message);
    },
  };
}

test('live compiler PR test manifest classifies every compiler node-test and matches gates', () => {
  const manifest = loadCompilerPrTestManifest(repoRoot, DEFAULT_MANIFEST_PATH);
  const discovered = discoverCompilerTests(repoRoot, {
    testDir: manifest.testDir,
    testSuffix: manifest.testSuffix,
  });
  const plan = auditCompilerPrTestManifest(manifest, discovered);

  assert.equal(plan.discoveredCount, discovered.length);
  const selectedPresentFiles = plan.selectedPresent.map((entry) => entry.file);
  for (const coreFile of [
    'packages/compiler/test/canonical-order-property.node-test.mjs',
    'packages/compiler/test/reference-lowering.node-test.mjs',
    'packages/compiler/test/native-no-legacy-guard.node-test.mjs',
  ]) {
    assert.ok(selectedPresentFiles.includes(coreFile), `Missing fixed core test: ${coreFile}`);
  }
  for (const draftFile of [
    'packages/compiler/test/wc-controlled-input-publication.node-test.mjs',
    'packages/compiler/test/web-extern-unbound-before-legacy.node-test.mjs',
  ]) {
    const entry = manifest.selected.find((item) => item.file === draftFile);
    assert.ok(entry, `Missing registered focused test: ${draftFile}`);
    assert.equal(entry.required, false, `${draftFile} must be optional while absent on main`);
  }
  assert.equal(plan.invocations.length, 1);
  assert.deepEqual(plan.invocations[0].args, ['--test', ...selectedPresentFiles]);

  const gatesSource = readFileSync(path.join(repoRoot, 'scripts/ci/compiler-gates.mjs'), 'utf8');
  for (const entry of plan.prGates) {
    const stem = path.basename(entry.file, '.node-test.mjs');
    assert.ok(
      gatesSource.includes(`'${stem}'`),
      `prGates entry ${entry.file} is not listed in scripts/ci/compiler-gates.mjs`
    );
  }
});

test('unclassified root or nested compiler test files fail closed', (t) => {
  const root = tempFixture(t, {
    'packages/compiler/test/core.node-test.mjs': '// core\n',
    'packages/compiler/test/gate.node-test.mjs': '// gate\n',
    'packages/compiler/test/full.node-test.mjs': '// full\n',
    'packages/compiler/test/nested/extra.node-test.mjs': '// nested\n',
  });
  const discovered = discoverCompilerTests(root);
  assert.deepEqual(discovered, [
    'packages/compiler/test/core.node-test.mjs',
    'packages/compiler/test/full.node-test.mjs',
    'packages/compiler/test/gate.node-test.mjs',
    'packages/compiler/test/nested/extra.node-test.mjs',
  ]);
  assert.throws(
    () => auditCompilerPrTestManifest(baseManifest(), discovered),
    /Unclassified compiler test file[\s\S]*packages\/compiler\/test\/nested\/extra\.node-test\.mjs/
  );
  const classified = baseManifest({
    fullOnly: [
      ...baseManifest().fullOnly,
      {
        file: 'packages/compiler/test/nested/extra.node-test.mjs',
        reason: 'Deferred nested test.',
      },
    ],
  });
  const plan = auditCompilerPrTestManifest(classified, discovered);
  assert.equal(plan.discoveredCount, 4);
});

test('optional pending tests are allowed absent and run automatically when present', () => {
  const pendingA = 'packages/compiler/test/wc-controlled-input-publication.node-test.mjs';
  const pendingB = 'packages/compiler/test/web-extern-unbound-before-legacy.node-test.mjs';
  const manifest = baseManifest({
    selected: [
      ...baseManifest().selected,
      { file: pendingA, required: false, reason: 'Pending draft branch test A.' },
      { file: pendingB, required: false, reason: 'Pending draft branch test B.' },
    ],
  });
  const baseDiscovered = [
    'packages/compiler/test/core.node-test.mjs',
    'packages/compiler/test/full.node-test.mjs',
    'packages/compiler/test/gate.node-test.mjs',
  ];
  const absentPlan = auditCompilerPrTestManifest(manifest, baseDiscovered);
  assert.deepEqual(
    absentPlan.selectedPresent.map((entry) => entry.file),
    ['packages/compiler/test/core.node-test.mjs']
  );
  assert.deepEqual(
    absentPlan.selectedAbsentOptional.map((entry) => entry.file),
    [pendingA, pendingB]
  );
  assert.deepEqual(absentPlan.invocations, [
    {
      args: ['--test', 'packages/compiler/test/core.node-test.mjs'],
      files: ['packages/compiler/test/core.node-test.mjs'],
      namePattern: null,
    },
  ]);

  const presentPlan = auditCompilerPrTestManifest(manifest, [...baseDiscovered, pendingA]);
  assert.deepEqual(
    presentPlan.selectedPresent.map((entry) => entry.file),
    ['packages/compiler/test/core.node-test.mjs', pendingA]
  );
  assert.deepEqual(
    presentPlan.selectedAbsentOptional.map((entry) => entry.file),
    [pendingB]
  );
  assert.deepEqual(presentPlan.invocations, [
    {
      args: ['--test', 'packages/compiler/test/core.node-test.mjs', pendingA],
      files: ['packages/compiler/test/core.node-test.mjs', pendingA],
      namePattern: null,
    },
  ]);
});

test('missing required, stale full-only, duplicate, empty-reason, and invalid entries fail', () => {
  const discovered = [
    'packages/compiler/test/core.node-test.mjs',
    'packages/compiler/test/full.node-test.mjs',
    'packages/compiler/test/gate.node-test.mjs',
  ];
  assert.throws(
    () => auditCompilerPrTestManifest(baseManifest(), discovered.slice(1)),
    /Missing required focused PR compiler test/
  );
  assert.throws(
    () =>
      auditCompilerPrTestManifest(
        baseManifest({
          prGates: [
            ...baseManifest().prGates,
            {
              file: 'packages/compiler/test/missing-gate.node-test.mjs',
              runner: 'scripts/ci/compiler-gates.mjs',
              reason: 'Stale gate.',
            },
          ],
        }),
        discovered
      ),
    /Missing PR-gate compiler test/
  );
  assert.throws(
    () =>
      auditCompilerPrTestManifest(
        baseManifest({
          fullOnly: [
            ...baseManifest().fullOnly,
            {
              file: 'packages/compiler/test/stale.node-test.mjs',
              reason: 'Removed test.',
            },
          ],
        }),
        discovered
      ),
    /Missing full-only compiler test/
  );
  assert.throws(
    () =>
      auditCompilerPrTestManifest(
        baseManifest({
          fullOnly: [
            ...baseManifest().fullOnly,
            {
              file: 'packages/compiler/test/core.node-test.mjs',
              reason: 'Duplicate.',
            },
          ],
        }),
        discovered
      ),
    /duplicate classification/
  );
  assert.throws(
    () =>
      auditCompilerPrTestManifest(
        baseManifest({
          fullOnly: [
            {
              file: 'packages/compiler/test/full.node-test.mjs',
              reason: '   ',
            },
          ],
        }),
        discovered
      ),
    /missing non-empty "reason"/
  );
  assert.throws(
    () =>
      auditCompilerPrTestManifest(
        baseManifest({
          fullOnly: [
            {
              file: 'packages/compiler/test/full.node-test.mjs',
              reason: 'Valid reason.',
              extra: true,
            },
          ],
        }),
        discovered
      ),
    /unknown field "extra"/
  );
  assert.throws(
    () =>
      auditCompilerPrTestManifest(
        baseManifest({
          fullOnly: [
            {
              file: 'packages/compiler/test/../escape.node-test.mjs',
              reason: 'Traversal.',
            },
          ],
        }),
        discovered
      ),
    /invalid test file/
  );
  assert.throws(
    () =>
      auditCompilerPrTestManifest(
        baseManifest({
          selected: [
            {
              file: 'packages/compiler/test/absent-only.node-test.mjs',
              required: false,
              reason: 'Absent.',
            },
          ],
        }),
        ['packages/compiler/test/full.node-test.mjs', 'packages/compiler/test/gate.node-test.mjs']
      ),
    /Zero focused PR compiler tests are present/
  );
});

test('runner batches plain selected tests into one call and isolates namePattern entries', (t) => {
  const manifest = baseManifest({
    selected: [
      { file: 'packages/compiler/test/a.node-test.mjs', required: true, reason: 'Plain A.' },
      { file: 'packages/compiler/test/b.node-test.mjs', required: true, reason: 'Plain B.' },
      {
        file: 'packages/compiler/test/c.node-test.mjs',
        required: true,
        reason: 'Patterned C.',
        namePattern: '^focused case$',
      },
      {
        file: 'packages/compiler/test/pending.node-test.mjs',
        required: false,
        reason: 'Absent optional test.',
      },
    ],
  });
  const root = tempFixture(t, {
    [DEFAULT_MANIFEST_PATH]: JSON.stringify(manifest, null, 2),
    'packages/compiler/test/a.node-test.mjs': '// a\n',
    'packages/compiler/test/b.node-test.mjs': '// b\n',
    'packages/compiler/test/c.node-test.mjs': '// c\n',
    'packages/compiler/test/gate.node-test.mjs': '// gate\n',
    'packages/compiler/test/full.node-test.mjs': '// full\n',
  });

  const calls = [];
  const logs = [];
  const checked = runCompilerPrTests({
    root,
    checkOnly: true,
    spawnFn: (...args) => {
      calls.push(args);
      return { status: 0, signal: null, error: null };
    },
    log: (line) => logs.push(line),
  });
  assert.equal(checked.status, 0);
  assert.equal(calls.length, 0);
  assert.ok(logs.some((line) => line.includes('packages/compiler/test/pending.node-test.mjs')));

  const executed = runCompilerPrTests({
    root,
    spawnFn: (executable, args) => {
      calls.push({ executable, args });
      return { status: 0, signal: null, error: null };
    },
    log: () => {},
  });
  assert.equal(executed.status, 0);
  assert.deepEqual(
    calls.map((call) => call.args),
    [
      [
        '--test',
        'packages/compiler/test/a.node-test.mjs',
        'packages/compiler/test/b.node-test.mjs',
      ],
      [
        '--test',
        '--test-name-pattern=^focused case$',
        'packages/compiler/test/c.node-test.mjs',
      ],
    ]
  );

  let stopCount = 0;
  const failed = runCompilerPrTests({
    root,
    spawnFn: () => {
      stopCount++;
      return { status: 1, signal: null, error: null };
    },
    log: () => {},
  });
  assert.equal(failed.status, 1);
  assert.equal(stopCount, 1);
});

test('rust-tools fails closed under PROTO_UI_REQUIRE_RUST_TOOLS=1 and skips locally', () => {
  assert.equal(REQUIRE_RUST_TOOLS_ENV, 'PROTO_UI_REQUIRE_RUST_TOOLS');
  assert.equal(isRustToolsRequired({}), false);
  assert.equal(isRustToolsRequired({ PROTO_UI_REQUIRE_RUST_TOOLS: '0' }), false);
  assert.equal(isRustToolsRequired({ PROTO_UI_REQUIRE_RUST_TOOLS: '1' }), true);
  assert.throws(
    () => isRustToolsRequired({ PROTO_UI_REQUIRE_RUST_TOOLS: 'maybe' }),
    /Invalid PROTO_UI_REQUIRE_RUST_TOOLS/
  );

  const missingRustfmt = () => ({
    status: 1,
    signal: null,
    error: null,
    stdout: '',
    stderr: "error: 'rustfmt' is not installed for the toolchain\n",
  });
  const missingEnoent = () => ({
    status: null,
    signal: null,
    error: { code: 'ENOENT', message: 'spawn ENOENT' },
    stdout: '',
    stderr: '',
  });

  const requiredCtx = fakeTestContext();
  assert.throws(
    () =>
      resolveRustTools(requiredCtx, ['rustfmt'], 'golden stability check', {
        env: { PROTO_UI_REQUIRE_RUST_TOOLS: '1' },
        homedir: '',
        probe: missingRustfmt,
      }),
    /Missing required Rust tool\(s\): rustfmt[\s\S]*PROTO_UI_REQUIRE_RUST_TOOLS=1/
  );
  assert.deepEqual(requiredCtx.skips, []);

  const requiredBothCtx = fakeTestContext();
  assert.throws(
    () =>
      resolveRustTools(requiredBothCtx, ['rustfmt', 'rustc'], 'sample module', {
        env: { PROTO_UI_REQUIRE_RUST_TOOLS: '1' },
        homedir: '',
        probe: missingEnoent,
      }),
    /Missing required Rust tool\(s\): rustfmt, rustc/
  );
  assert.deepEqual(requiredBothCtx.skips, []);

  const optionalCtx = fakeTestContext();
  const skipped = resolveRustTools(optionalCtx, ['rustc'], 'runtime check', {
    env: {},
    homedir: '',
    probe: missingEnoent,
  });
  assert.equal(skipped, null);
  assert.equal(optionalCtx.diagnostics.length, 1);
  assert.equal(optionalCtx.skips.length, 1);
  assert.match(optionalCtx.diagnostics[0], /rustc/);
  assert.match(optionalCtx.diagnostics[0], /not verification evidence/i);
  assert.match(optionalCtx.diagnostics[0], /PROTO_UI_REQUIRE_RUST_TOOLS=1/);
  assert.equal(optionalCtx.skips[0], optionalCtx.diagnostics[0]);

  const invalidEnvCtx = fakeTestContext();
  assert.throws(
    () =>
      resolveRustTools(invalidEnvCtx, ['rustc'], '', {
        env: { PROTO_UI_REQUIRE_RUST_TOOLS: 'maybe' },
        homedir: '',
        probe: () => ({
          status: 0,
          signal: null,
          error: null,
          stdout: 'rustc 1.98.1\n',
          stderr: '',
        }),
      }),
    /Invalid PROTO_UI_REQUIRE_RUST_TOOLS/
  );

  const presentCtx = fakeTestContext();
  const found = resolveRustTools(presentCtx, ['rustc', 'rustfmt'], '', {
    env: {
      PROTO_UI_REQUIRE_RUST_TOOLS: '1',
      PUI_RUSTC: '/opt/rust/bin/rustc',
      PUI_RUSTFMT: '/opt/rust/bin/rustfmt',
    },
    homedir: '',
    probe: () => ({ status: 0, signal: null, error: null, stdout: '1.98.1\n', stderr: '' }),
  });
  assert.deepEqual(found, {
    rustc: '/opt/rust/bin/rustc',
    rustfmt: '/opt/rust/bin/rustfmt',
  });
  assert.deepEqual(presentCtx.skips, []);
  assert.deepEqual(presentCtx.diagnostics, []);
});

test('CI workflows wire focused PR compiler runner and require Rust tools in full lanes', () => {
  const ci = parse(readFileSync(path.join(repoRoot, '.github/workflows/ci.yml'), 'utf8'));
  const prSteps = ci.jobs['pr-typecheck'].steps ?? [];
  assert.ok(
    prSteps.some((step) =>
      String(step.run ?? '').includes('node scripts/ci/compiler-pr-tests.mjs')
    ),
    'pr-typecheck must invoke scripts/ci/compiler-pr-tests.mjs'
  );
  assert.ok(
    prSteps.every((step) => !String(step.run ?? '').includes('packages/compiler/test/')),
    'pr-typecheck must not maintain a hardcoded inline packages/compiler/test/* list'
  );
  assert.equal(
    ci.jobs['test-governance'].env?.PROTO_UI_REQUIRE_RUST_TOOLS,
    '1',
    'test-governance must require Rust tools when running test:compiler-analysis'
  );
  assert.equal(
    commandEnv('compiler', {}).PROTO_UI_REQUIRE_RUST_TOOLS,
    '1',
    'compiler-04-hosted compiler stage must require Rust tools'
  );
  assert.equal(commandEnv('build', {}).PROTO_UI_REQUIRE_RUST_TOOLS, undefined);
});
