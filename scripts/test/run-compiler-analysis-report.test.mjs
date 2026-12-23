// Tests owned by scripts/test/run-compiler-analysis-report.test.mjs together with
// its static fixtures under scripts/test/fixtures/compiler-analysis-report/.
// Those fixtures belong only to this runner's test layer (not compiler product
// tests, PR compiler classification, generated artifacts or evidence outputs).
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  closeSync,
  copyFileSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_CONCURRENCY,
  DEFAULT_GLOB,
  REPORT_KIND,
  USAGE,
  compilerTestChildEnv,
  discoverDefaultCompilerTests,
  openSelectedTestTarget,
  parseArgs,
  resolveSelection,
  runCompilerAnalysisReport,
} from './run-compiler-analysis-report.mjs';
import { assertGeneralCheckEvidence, generalJobPlan } from './general-check-plan.mjs';
import { corepackInvocation } from './runtime-test-plan.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const runnerPath = fileURLToPath(new URL('./run-compiler-analysis-report.mjs', import.meta.url));
const passFixture = 'scripts/test/fixtures/compiler-analysis-report/pass.fixture.mjs';
const failFixture = 'scripts/test/fixtures/compiler-analysis-report/fail-after-output.fixture.mjs';
const realCompilerA = 'packages/compiler/test/reference-turn.node-test.mjs';
const realCompilerB = 'packages/compiler/test/canonical-order-property.node-test.mjs';
const SELF_TEST_NESTED_ENV = 'PUI_COMPILER_REPORT_SELF_TEST_NESTED';

function makeTempDir(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'pui-analysis-report-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function assertIsoPair(record) {
  const start = Date.parse(record.startedAt);
  const end = Date.parse(record.finishedAt);
  assert.ok(Number.isFinite(start), `missing startedAt on ${record.file}`);
  assert.ok(Number.isFinite(end) && end >= start, `bad finishedAt on ${record.file}`);
  assert.ok(Number.isInteger(record.durationMs) && record.durationMs >= 0);
}

async function spinUntil(predicate, label) {
  for (let i = 0; i < 5000; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(`condition never became true: ${label}`);
}

test('default selection equals the exact test:compiler-analysis shell glob', () => {
  const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  assert.equal(
    manifest.scripts['test:compiler-analysis'],
    `node --test --test-concurrency=${DEFAULT_CONCURRENCY} ${DEFAULT_GLOB}`
  );
  assert.equal(
    manifest.scripts['test:compiler-analysis:report'],
    'node scripts/test/run-compiler-analysis-report.mjs'
  );
  const rootChain = manifest.scripts.test.split(' && ');
  assert.ok(rootChain.includes('corepack pnpm@10.32.1 -s test:compiler-analysis'));

  const shellGlob = execFileSync('sh', ['-c', `printf '%s\\n' ${DEFAULT_GLOB}`], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .sort();

  const selection = resolveSelection(repoRoot);
  assert.deepEqual(selection.files, shellGlob);
  assert.deepEqual(discoverDefaultCompilerTests(repoRoot), shellGlob);
  assert.ok(selection.files.length > 0);
  assert.ok(
    selection.files.every((file) => /^packages\/compiler\/test\/[^/]+\.node-test\.mjs$/.test(file))
  );
  assert.ok(!selection.files.some((file) => file.startsWith('packages/compiler/test/consumers/')));
});

test(
  'report runner self-tests run in the governed compiler analysis plan and CI',
  { skip: Boolean(process.env[SELF_TEST_NESTED_ENV]) },
  () => {
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const specBase = '0'.repeat(40);

    const governance = generalJobPlan(manifest, 'governance', specBase);
    const compilerIndex = governance.findIndex((step) => step.id === 'test:compiler-analysis');
    assert.ok(compilerIndex >= 0, 'governance plan must retain test:compiler-analysis');
    const selfStep = governance[compilerIndex + 1];
    assert.deepEqual(selfStep, {
      id: 'test:compiler-analysis:report-tests',
      args: ['pnpm@10.32.1', '-s', 'test:compiler-analysis:report-tests'],
    });
    assert.ok(
      !generalJobPlan(manifest, 'general').some((step) => step.id === selfStep.id),
      'runtime general shards must not duplicate governance self-tests'
    );

    const makeResult = (step) => ({
      ...step,
      passed: true,
      exitCode: 0,
      signal: null,
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      logFile: `${step.id.replaceAll(':', '-')}.log`,
    });
    const results = governance.map(makeResult);
    const receipt = {
      job: 'governance',
      specBase,
      steps: governance,
      sourceStable: true,
      passed: true,
      results,
    };
    assert.doesNotThrow(() =>
      assertGeneralCheckEvidence(receipt, 'governance', manifest, specBase)
    );
    assert.throws(
      () =>
        assertGeneralCheckEvidence(
          { ...receipt, results: results.filter((item) => item.id !== selfStep.id) },
          'governance',
          manifest,
          specBase
        ),
      /Every governed command must execute exactly once in its original order/
    );
    assert.throws(
      () =>
        assertGeneralCheckEvidence(
          {
            ...receipt,
            results: results.map((item) =>
              item.id === selfStep.id ? { ...item, passed: false, exitCode: 1 } : item
            ),
          },
          'governance',
          manifest,
          specBase
        ),
      new RegExp(`General check failed: ${selfStep.id}`)
    );

    // Execute the actual governed plan step the same way general-ci.mjs spawns it.
    // Only this self-spawning case is skipped in the child to avoid recursion;
    // every sibling runner test really executes inside the governed command.
    const invocation = corepackInvocation();
    const nested = spawnSync(invocation.executable, selfStep.args, {
      cwd: repoRoot,
      env: { ...compilerTestChildEnv(), [SELF_TEST_NESTED_ENV]: '1' },
      shell: invocation.shell,
      encoding: 'utf8',
    });
    assert.equal(nested.status, 0, `${nested.stdout}\n${nested.stderr}`);
    const combined = nested.stdout + nested.stderr;
    assert.ok(combined.includes('worker pool bounds concurrency'), combined);
    assert.ok(combined.includes('parseArgs and resolveSelection'), combined);
    assert.match(combined, /ℹ fail 0\b/, combined);
    const passMatch = /ℹ pass (\d+)/.exec(combined);
    assert.ok(passMatch && Number(passMatch[1]) >= 10, combined);
    assert.ok(!combined.includes('✖ failing tests'), combined);
  }
);

test('parseArgs and resolveSelection handle selectors and reject invalid or empty input', async () => {
  assert.deepEqual(parseArgs([]), {
    only: [],
    skip: [],
    outputDir: undefined,
    concurrency: DEFAULT_CONCURRENCY,
    help: false,
  });

  const parsed = parseArgs([
    '--only',
    realCompilerB,
    `--only=./${realCompilerB}`,
    '--only',
    passFixture,
    '--skip',
    passFixture,
    '--output-dir',
    'reports/example',
    '--concurrency=3',
  ]);
  assert.deepEqual(parsed.only, [realCompilerB, `./${realCompilerB}`, passFixture]);
  assert.deepEqual(parsed.skip, [passFixture]);
  assert.equal(parsed.outputDir, 'reports/example');
  assert.equal(parsed.concurrency, 3);
  assert.equal(parseArgs(['--help']).help, true);
  assert.deepEqual(parseArgs(['--', '--only', passFixture, '--', '--skip', failFixture]), {
    only: [passFixture],
    skip: [failFixture],
    outputDir: undefined,
    concurrency: DEFAULT_CONCURRENCY,
    help: false,
  });
  assert.ok(USAGE.includes('--only <path>') && USAGE.includes('--skip <path>'));

  const baseEnv = { KEEP_ME: '1', NODE_TEST_CONTEXT: 'child-v8' };
  assert.deepEqual(compilerTestChildEnv(baseEnv), { KEEP_ME: '1' });
  assert.deepEqual(baseEnv, { KEEP_ME: '1', NODE_TEST_CONTEXT: 'child-v8' });

  const explicit = resolveSelection(repoRoot, {
    only: [realCompilerB, `./${passFixture}`, realCompilerB],
  });
  assert.deepEqual(explicit.files, [passFixture, realCompilerB].sort());

  const defaultFiles = discoverDefaultCompilerTests(repoRoot);
  const skipped = resolveSelection(repoRoot, { skip: [realCompilerA] });
  assert.equal(skipped.files.length, defaultFiles.length - 1);
  assert.ok(!skipped.files.includes(realCompilerA));

  assert.throws(
    () => resolveSelection(repoRoot, { only: [passFixture], skip: [passFixture] }),
    /Empty compiler test selection/
  );
  assert.throws(
    () => resolveSelection(repoRoot, { skip: defaultFiles }),
    /Empty compiler test selection/
  );
  assert.throws(
    () =>
      resolveSelection(repoRoot, {
        only: ['packages/compiler/test/__missing_xyz__.node-test.mjs'],
      }),
    /does not exist or is not a regular file/
  );
  assert.throws(
    () => resolveSelection(repoRoot, { only: ['packages/compiler/test'] }),
    /does not exist or is not a regular file/
  );
  assert.throws(
    () => resolveSelection(repoRoot, { only: ['../outside-repo.mjs'] }),
    /inside the repository root/
  );

  assert.throws(() => parseArgs(['--from', realCompilerA]), /Unknown option: --from/);
  assert.throws(() => parseArgs([realCompilerA]), /Unknown argument/);
  assert.throws(() => parseArgs(['--only']), /requires a non-empty value/);
  assert.throws(() => parseArgs(['--only', '--skip', passFixture]), /requires a non-empty value/);
  for (const bad of ['0', '-1', '2.5', 'abc']) {
    assert.throws(() => parseArgs(['--concurrency', bad]), /positive integer/);
  }
  await assert.rejects(
    runCompilerAnalysisReport({ root: repoRoot, only: [passFixture], concurrency: 0 }),
    /concurrency must be a positive integer/
  );
});

test('CLI rejects empty selection clearly with nonzero status and writes no report', (t) => {
  const base = makeTempDir(t);
  const outDir = path.join(base, 'empty-out');
  const empty = spawnSync(
    process.execPath,
    [runnerPath, '--only', passFixture, '--skip', passFixture, '--output-dir', outDir],
    { cwd: repoRoot, encoding: 'utf8' }
  );
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /Empty compiler test selection/);
  assert.equal(existsSync(path.join(outDir, 'report.json')), false);

  const missingOut = path.join(base, 'missing-out');
  const missing = spawnSync(
    process.execPath,
    [
      runnerPath,
      '--only',
      'packages/compiler/test/__missing_xyz__.node-test.mjs',
      '--output-dir',
      missingOut,
    ],
    { cwd: repoRoot, encoding: 'utf8' }
  );
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /does not exist or is not a regular file/);
  assert.equal(existsSync(path.join(missingOut, 'report.json')), false);
});

test('resolveSelection rejects symlink files and symlink directories for --only', (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const outsideDir = path.join(base, 'outside-private-dir');
  const scriptsTestDir = path.join(fakeRoot, 'scripts/test');
  mkdirSync(path.join(fakeRoot, 'packages/compiler/test'), { recursive: true });
  mkdirSync(scriptsTestDir, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });

  const outsideTarget = path.join(outsideDir, 'outside-secret-target.node-test.mjs');
  writeFileSync(outsideTarget, 'throw new Error("OUTSIDE_TARGET_BODY_MUST_NOT_LEAK");\n');
  const insideReal = path.join(scriptsTestDir, 'real.node-test.mjs');
  writeFileSync(insideReal, '// real regular file inside the repository\n');

  const fileLinkRel = 'scripts/test/link-outside.node-test.mjs';
  symlinkSync(outsideTarget, path.join(fakeRoot, fileLinkRel));
  const dirLinkRel = 'scripts/test/link-dir';
  symlinkSync(outsideDir, path.join(fakeRoot, dirLinkRel), 'dir');
  const dirLinkTargetRel = `${dirLinkRel}/outside-secret-target.node-test.mjs`;
  const internalLinkRel = 'scripts/test/link-internal.node-test.mjs';
  symlinkSync(insideReal, path.join(fakeRoot, internalLinkRel));

  for (const selected of [fileLinkRel, dirLinkTargetRel, internalLinkRel]) {
    assert.throws(
      () => resolveSelection(fakeRoot, { only: [selected] }),
      (err) => {
        assert.match(err.message, /symbolic link/);
        assert.ok(err.message.includes(selected), err.message);
        assert.ok(!err.message.includes(outsideDir), err.message);
        assert.ok(!err.message.includes('OUTSIDE_TARGET_BODY_MUST_NOT_LEAK'), err.message);
        return true;
      }
    );
  }

  const accepted = resolveSelection(fakeRoot, {
    only: [`./${path.posix.join('scripts/test', 'real.node-test.mjs')}`],
    skip: [fileLinkRel, dirLinkTargetRel, 'scripts/test/absent.node-test.mjs'],
  });
  assert.deepEqual(accepted.files, ['scripts/test/real.node-test.mjs']);
  assert.deepEqual(
    accepted.skip,
    [dirLinkTargetRel, fileLinkRel, 'scripts/test/absent.node-test.mjs'].sort()
  );
});

test('default discovery rejects symlink test entries and symlinked test directories', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const outsideDir = path.join(base, 'outside-default-tests');
  const testDirRel = 'packages/compiler/test';
  const testDirAbs = path.join(fakeRoot, testDirRel);
  mkdirSync(testDirAbs, { recursive: true });
  mkdirSync(path.join(testDirAbs, 'nested'), { recursive: true });
  mkdirSync(outsideDir, { recursive: true });

  const markerPath = path.join(base, 'outside-default-executed.marker');
  const outsideTarget = path.join(outsideDir, 'outside-default.node-test.mjs');
  writeFileSync(
    outsideTarget,
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(markerPath)}, 'executed');\n` +
      `console.log('OUTSIDE_DEFAULT_EXECUTED');\n`
  );
  writeFileSync(
    path.join(testDirAbs, 'real.node-test.mjs'),
    `import test from 'node:test';\ntest('real default test', () => {});\n`
  );
  writeFileSync(path.join(testDirAbs, 'nested/ignored.node-test.mjs'), '// nested\n');
  writeFileSync(path.join(testDirAbs, '.hidden.node-test.mjs'), '// dotfile\n');

  const symlinkRel = `${testDirRel}/link-outside.node-test.mjs`;
  const symlinkAbs = path.join(testDirAbs, 'link-outside.node-test.mjs');
  symlinkSync(outsideTarget, symlinkAbs);

  for (const discover of [
    () => discoverDefaultCompilerTests(fakeRoot),
    () => resolveSelection(fakeRoot),
  ]) {
    assert.throws(discover, (err) => {
      assert.match(err.message, /symbolic link/);
      assert.ok(err.message.includes(symlinkRel), err.message);
      assert.ok(!err.message.includes(outsideDir), err.message);
      return true;
    });
  }

  let spawnCalls = 0;
  const rejectingSpawn = () => {
    spawnCalls += 1;
    throw new Error('spawn must not run for rejected default discovery');
  };
  const rejectedOut = path.join(base, 'rejected-default-out');
  await assert.rejects(
    runCompilerAnalysisReport({
      root: fakeRoot,
      outputDir: rejectedOut,
      spawnFn: rejectingSpawn,
    }),
    /symbolic link/
  );
  assert.equal(spawnCalls, 0);
  assert.equal(existsSync(rejectedOut), false);
  assert.equal(existsSync(markerPath), false);

  rmSync(symlinkAbs);
  assert.deepEqual(discoverDefaultCompilerTests(fakeRoot), [`${testDirRel}/real.node-test.mjs`]);
  const okOut = path.join(base, 'clean-default-out');
  const cleanRun = await runCompilerAnalysisReport({ root: fakeRoot, outputDir: okOut });
  assert.equal(cleanRun.exitCode, 0, JSON.stringify(cleanRun.report.results));
  assert.deepEqual(
    cleanRun.report.results.map((entry) => entry.file),
    [`${testDirRel}/real.node-test.mjs`]
  );
  assert.equal(existsSync(markerPath), false);

  const symlinkDirRoot = path.join(base, 'repo-symlink-test-dir');
  mkdirSync(path.join(symlinkDirRoot, 'packages/compiler'), { recursive: true });
  symlinkSync(outsideDir, path.join(symlinkDirRoot, testDirRel), 'dir');
  for (const discover of [
    () => discoverDefaultCompilerTests(symlinkDirRoot),
    () => resolveSelection(symlinkDirRoot),
  ]) {
    assert.throws(discover, (err) => {
      assert.match(err.message, /symbolic link/);
      assert.ok(err.message.includes(testDirRel), err.message);
      assert.ok(!err.message.includes(outsideDir), err.message);
      return true;
    });
  }
  const symlinkDirOut = path.join(base, 'symlink-dir-out');
  await assert.rejects(
    runCompilerAnalysisReport({
      root: symlinkDirRoot,
      outputDir: symlinkDirOut,
      spawnFn: rejectingSpawn,
    }),
    /symbolic link/
  );
  assert.equal(spawnCalls, 0);
  assert.equal(existsSync(symlinkDirOut), false);
  assert.equal(existsSync(markerPath), false);
});

test('CLI rejects an in-repo symlink --only target and never spawns the outside fixture', (t) => {
  const base = makeTempDir(t);
  const outsideDir = path.join(base, 'outside-cli');
  mkdirSync(outsideDir, { recursive: true });
  const markerPath = path.join(base, 'outside-cli-executed.marker');
  const outsideFixture = path.join(outsideDir, 'outside-fixture.node-test.mjs');
  writeFileSync(
    outsideFixture,
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(markerPath)}, 'ran');\n` +
      `console.log('OUTSIDE_FIXTURE_RAN');\n`
  );

  const inRepoDir = mkdtempSync(path.join(repoRoot, 'scripts/test/.tmp-analysis-symlink-'));
  t.after(() => rmSync(inRepoDir, { recursive: true, force: true }));

  const linkFile = path.join(inRepoDir, 'link-outside.node-test.mjs');
  symlinkSync(outsideFixture, linkFile);
  const dirLink = path.join(inRepoDir, 'dir-link');
  symlinkSync(outsideDir, dirLink, 'dir');

  const selections = [
    path.relative(repoRoot, linkFile).split(path.sep).join('/'),
    `${path.relative(repoRoot, dirLink).split(path.sep).join('/')}/outside-fixture.node-test.mjs`,
  ];

  for (const [index, relSelection] of selections.entries()) {
    const outDir = path.join(base, `cli-symlink-out-${index}`);
    const run = spawnSync(
      process.execPath,
      [runnerPath, '--only', relSelection, '--output-dir', outDir],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8' },
      }
    );
    assert.equal(run.status, 1, `${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /symbolic link/);
    assert.ok(run.stderr.includes(relSelection), run.stderr);
    assert.ok(!run.stderr.includes(outsideDir), run.stderr);
    assert.ok(!run.stdout.includes('OUTSIDE_FIXTURE_RAN'), run.stdout);
    assert.equal(existsSync(path.join(outDir, 'report.json')), false);
    assert.equal(existsSync(markerPath), false);
  }
});

test('file replaced by an outside symlink between validation and child launch fails closed', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const outsideDir = path.join(base, 'outside-private-race-dir');
  const testDirAbs = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(testDirAbs, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });

  const outsideMarker = path.join(outsideDir, 'outside-race-executed.marker');
  const outsideTarget = path.join(outsideDir, 'outside-secret-target.mjs');
  writeFileSync(
    outsideTarget,
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(outsideMarker)}, 'ran');\n` +
      `console.log('OUTSIDE_RACE_TARGET_EXECUTED');\n`
  );

  const aRel = 'packages/compiler/test/a-swapper.node-test.mjs';
  const bRel = 'packages/compiler/test/b-victim.node-test.mjs';
  const bAbs = path.join(fakeRoot, bRel);
  // Both files are real regular files when resolveSelection validates selection.
  writeFileSync(bAbs, `import test from 'node:test';\ntest('original b', () => {});\n`);
  // Under concurrency 1, a runs after validation and swaps b before b's runOne.
  writeFileSync(
    path.join(fakeRoot, aRel),
    `import test from 'node:test';\n` +
      `import { symlinkSync, unlinkSync } from 'node:fs';\n` +
      `test('swap b after selection validation', () => {\n` +
      `  unlinkSync(${JSON.stringify(bAbs)});\n` +
      `  symlinkSync(${JSON.stringify(outsideTarget)}, ${JSON.stringify(bAbs)});\n` +
      `});\n`
  );

  let spawnCalls = 0;
  const spawnedTargets = [];
  const outDir = path.join(base, 'race-out');
  const result = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [aRel, bRel],
    concurrency: 1,
    outputDir: outDir,
    spawnFn: (exec, args, opts) => {
      spawnCalls += 1;
      spawnedTargets.push(args[args.length - 1]);
      return spawn(exec, args, opts);
    },
    log: () => {},
  });

  assert.equal(
    lstatSync(bAbs).isSymbolicLink(),
    true,
    'fixture a must have replaced b with a symlink'
  );
  assert.equal(existsSync(outsideMarker), false, 'outside symlink target must never execute');
  assert.equal(spawnCalls, 1, 'swapped sibling must be rejected before spawning a child');
  if (process.platform === 'linux') {
    assert.match(spawnedTargets[0], new RegExp(`^/proc/${process.pid}/fd/\\d+$`));
  }
  assert.equal(result.exitCode, 1);
  assert.equal(result.report.status, 'failed');
  assert.equal(result.report.passed, false);
  assertIsoPair(result.report);
  assert.deepEqual(result.report.summary, {
    selected: 2,
    pending: 0,
    running: 0,
    completed: 2,
    passed: 1,
    failed: 1,
  });

  const byFile = new Map(result.report.results.map((entry) => [entry.file, entry]));
  const aRecord = byFile.get(aRel);
  const bRecord = byFile.get(bRel);
  assert.equal(aRecord.status, 'passed');
  assert.equal(aRecord.exitCode, 0);
  assertIsoPair(aRecord);
  assert.equal(bRecord.status, 'failed');
  assert.equal(bRecord.passed, false);
  assert.equal(bRecord.exitCode, null);
  assert.equal(bRecord.signal, null);
  assertIsoPair(bRecord);
  assert.match(bRecord.error, /symbolic link/);
  assert.ok(bRecord.error.includes(bRel), bRecord.error);
  assert.ok(!bRecord.error.includes(outsideDir), bRecord.error);
  assert.ok(!bRecord.error.includes('outside-secret-target'), bRecord.error);
  for (const key of ['stdoutPath', 'stderrPath']) {
    const text = readFileSync(path.join(outDir, bRecord[key]), 'utf8');
    assert.ok(!text.includes('OUTSIDE_RACE_TARGET_EXECUTED'), text);
  }
  assert.deepEqual(readJson(path.join(outDir, bRecord.resultPath)), bRecord);
  assert.deepEqual(readJson(path.join(outDir, 'report.json')), result.report);

  // Live negative control: spawning the swapped relative path directly DOES run
  // the outside target, proving the pre-spawn check prevented real execution.
  const control = spawnSync(process.execPath, ['--test', '--test-concurrency=2', bRel], {
    cwd: fakeRoot,
    encoding: 'utf8',
    env: compilerTestChildEnv(),
  });
  assert.equal(control.status, 0, `${control.stdout}\n${control.stderr}`);
  assert.equal(existsSync(outsideMarker), true);
});

test('child target stays bound to the validated inode when swapped right before spawn', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const outsideDir = path.join(base, 'outside-spawn-swap-dir');
  const testDirAbs = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(testDirAbs, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });

  const outsideMarker = path.join(outsideDir, 'outside-spawn-swap.marker');
  const outsideTarget = path.join(outsideDir, 'outside-spawn-target.mjs');
  writeFileSync(
    outsideTarget,
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(outsideMarker)}, 'ran');\n` +
      `console.log('OUTSIDE_SPAWN_SWAP_EXECUTED');\n`
  );

  const targetRel = 'packages/compiler/test/bound-target.node-test.mjs';
  const targetAbs = path.join(fakeRoot, targetRel);
  const pinnedMarker = path.join(base, 'pinned-target-ran.marker');
  const pinnedSource =
    `import test from 'node:test';\n` +
    `import { writeFileSync } from 'node:fs';\n` +
    `writeFileSync(${JSON.stringify(pinnedMarker)}, 'pinned');\n` +
    `test('pinned target case', () => {});\n`;

  const openFdBaseline = process.platform === 'linux' ? readdirSync('/proc/self/fd').length : 0;
  for (let i = 0; i < 3; i += 1) {
    rmSync(targetAbs, { force: true });
    rmSync(pinnedMarker, { force: true });
    writeFileSync(targetAbs, pinnedSource);

    let seenArgs = null;
    const outDir = path.join(base, `spawn-swap-out-${i}`);
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [targetRel],
      outputDir: outDir,
      platform: process.platform,
      spawnFn: (exec, args, opts) => {
        seenArgs = args;
        // Swap happens AFTER openSelectedTestTarget opened and verified the fd,
        // immediately before the real child process is spawned.
        assert.equal(lstatSync(targetAbs).isFile(), true);
        assert.equal(lstatSync(targetAbs).isSymbolicLink(), false);
        rmSync(targetAbs);
        symlinkSync(outsideTarget, targetAbs);
        return spawn(exec, args, opts);
      },
      log: () => {},
    });

    assert.ok(seenArgs, 'child spawn must be attempted on the bound fd target');
    assert.deepEqual(seenArgs.slice(0, 2), ['--test', '--test-concurrency=2']);
    assert.equal(existsSync(outsideMarker), false, 'swapped-in outside file must never execute');
    for (const key of ['stdoutPath', 'stderrPath']) {
      const record = run.report.results[0];
      const text = readFileSync(path.join(outDir, record[key]), 'utf8');
      assert.ok(!text.includes('OUTSIDE_SPAWN_SWAP_EXECUTED'), text);
    }
    if (process.platform === 'linux') {
      assert.match(seenArgs[2], new RegExp(`^/proc/${process.pid}/fd/\\d+$`));
    } else {
      assert.equal(seenArgs[2], targetAbs);
    }
    // Both Linux and snapshot transport execute validated inode bytes from fd 3.
    assert.equal(existsSync(pinnedMarker), true, 'validated inode content must execute from fd 3');
    assert.equal(run.exitCode, 0);
    assert.equal(run.report.status, 'passed');
    assert.equal(run.report.passed, true);
    const record = run.report.results[0];
    assert.equal(record.file, targetRel);
    assert.equal(record.status, 'passed');
    assert.equal(record.passed, true);
    assert.equal(record.exitCode, 0);
    assert.equal(record.signal, null);
    assert.equal(record.error, null);
    assertIsoPair(record);
    assert.deepEqual(
      readJson(path.join(outDir, run.report.results[0].resultPath)),
      run.report.results[0]
    );
  }
  if (process.platform === 'linux') {
    assert.equal(readdirSync('/proc/self/fd').length, openFdBaseline, 'runner must not leak fds');
  }
});

test('cross-platform snapshot transport: post-open file swap never reopens the replaced pathname', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const outsideDir = path.join(base, 'outside-leaf-swap-dir');
  const testDirAbs = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(testDirAbs, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });

  const outsideMarker = path.join(outsideDir, 'outside-leaf-swap.marker');
  const outsideTarget = path.join(outsideDir, 'outside-leaf-target.mjs');
  writeFileSync(
    outsideTarget,
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(outsideMarker)}, 'ran');\n` +
      `console.log('OUTSIDE_LEAF_SWAP_EXECUTED');\n`
  );

  const targetRel = 'packages/compiler/test/non-linux-leaf.node-test.mjs';
  const targetAbs = path.join(fakeRoot, targetRel);
  const pinnedMarker = path.join(base, 'non-linux-leaf-pinned.marker');
  writeFileSync(
    targetAbs,
    `import test from 'node:test';\n` +
      `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(pinnedMarker)}, 'pinned');\n` +
      `test('pinned non-Linux leaf', () => {});\n`
  );

  let seenArgs = null;
  let seenOpts = null;
  const outDir = path.join(base, 'non-linux-leaf-out');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [targetRel],
    outputDir: outDir,
    platform: 'darwin',
    spawnFn: (exec, args, opts) => {
      seenArgs = args;
      seenOpts = opts;
      // Runs after openSelectedTestTarget opened and verified fd, before spawn.
      assert.equal(lstatSync(targetAbs).isSymbolicLink(), false);
      rmSync(targetAbs);
      symlinkSync(outsideTarget, targetAbs);
      return spawn(exec, args, opts);
    },
    log: () => {},
  });

  assert.ok(seenArgs && seenOpts, 'child spawn must be attempted');
  assert.deepEqual(seenArgs.slice(0, 2), ['--test', '--test-concurrency=2']);
  assert.equal(seenArgs[2], targetAbs);
  assert.ok(
    Array.isArray(seenOpts.stdio) && Number.isInteger(seenOpts.stdio[3]) && seenOpts.stdio[3] >= 0
  );
  assert.equal(
    existsSync(outsideMarker),
    false,
    'outside file swapped in after open must never run'
  );
  assert.equal(existsSync(pinnedMarker), true, 'held validated inode must be the code executed');
  assert.equal(run.exitCode, 0);
  assert.equal(run.report.status, 'passed');
  assert.equal(run.report.passed, true);
  assertIsoPair(run.report);
  assert.deepEqual(run.report.summary, {
    selected: 1,
    pending: 0,
    running: 0,
    completed: 1,
    passed: 1,
    failed: 0,
  });
  const record = run.report.results[0];
  assert.equal(record.status, 'passed');
  assert.equal(record.passed, true);
  assert.equal(record.exitCode, 0);
  assert.equal(record.signal, null);
  assert.equal(record.error, null);
  assertIsoPair(record);
  for (const key of ['stdoutPath', 'stderrPath']) {
    const text = readFileSync(path.join(outDir, record[key]), 'utf8');
    assert.ok(!text.includes('OUTSIDE_LEAF_SWAP_EXECUTED'), text);
  }
  assert.deepEqual(readJson(path.join(outDir, record.resultPath)), record);
});

test('cross-platform snapshot transport: post-open ancestor swap never reopens outside helpers in relative import graph', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDirAbs = path.join(fakeRoot, 'packages/compiler/test');
  const movedTestDir = path.join(fakeRoot, 'packages/compiler/test-moved');
  const outsideDir = path.join(base, 'outside-ancestor-swap-dir');
  mkdirSync(path.join(testDirAbs, 'reference/inner'), { recursive: true });
  mkdirSync(path.join(outsideDir, 'reference/inner'), { recursive: true });

  const basename = 'non-linux-ancestor.node-test.mjs';
  const targetRel = `packages/compiler/test/${basename}`;
  const outsideMarker = path.join(outsideDir, 'outside-ancestor-executed.marker');
  const helperOutsideMarker = path.join(outsideDir, 'outside-helper-executed.marker');
  const innerOutsideMarker = path.join(outsideDir, 'outside-inner-executed.marker');
  const pinnedMarker = path.join(base, 'non-linux-ancestor-pinned.marker');

  // Outside tree mirrors both the entry and its relative helper chain so a
  // path-based nextResolve through the swapped ancestor would run them.
  writeFileSync(
    path.join(outsideDir, basename),
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(outsideMarker)}, 'ran');\n` +
      `console.log('OUTSIDE_ANCESTOR_SWAP_EXECUTED');\n`
  );
  writeFileSync(
    path.join(outsideDir, 'reference/execute.mjs'),
    `import './inner/value.mjs';\n` +
      `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(helperOutsideMarker)}, 'ran');\n` +
      `console.log('OUTSIDE_HELPER_EXECUTED');\n` +
      `export const compute = () => 'OUTSIDE_VALUE';\n`
  );
  writeFileSync(
    path.join(outsideDir, 'reference/inner/value.mjs'),
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(innerOutsideMarker)}, 'ran');\n` +
      `export const base = -1;\n`
  );

  writeFileSync(path.join(testDirAbs, 'reference/inner/value.mjs'), 'export const base = 42;\n');
  writeFileSync(
    path.join(testDirAbs, 'reference/execute.mjs'),
    `import { base } from './inner/value.mjs';\n` +
      `export const compute = () => 'pinned:' + base;\n`
  );
  writeFileSync(
    path.join(testDirAbs, basename),
    `import test from 'node:test';\n` +
      `import { writeFileSync } from 'node:fs';\n` +
      `import { compute } from './reference/execute.mjs';\n` +
      `writeFileSync(${JSON.stringify(pinnedMarker)}, compute());\n` +
      `test('pinned non-Linux ancestor graph', (t) => { t.assert.equal(compute(), 'pinned:42'); });\n`
  );

  const fdBaseline = process.platform === 'linux' ? readdirSync('/proc/self/fd').length : 0;
  let seenOpts = null;
  const outDir = path.join(base, 'non-linux-ancestor-out');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [targetRel],
    outputDir: outDir,
    platform: 'darwin',
    spawnFn: (exec, args, opts) => {
      seenOpts = opts;
      // Replace an ancestor directory with a symlink into outsideDir after
      // entry open and snapshot capture, immediately before spawn.
      renameSync(testDirAbs, movedTestDir);
      symlinkSync(outsideDir, testDirAbs, 'dir');
      return spawn(exec, args, opts);
    },
    log: () => {},
  });

  assert.equal(lstatSync(testDirAbs).isSymbolicLink(), true);
  assert.equal(
    existsSync(outsideMarker),
    false,
    'outside entry via swapped ancestor must never run'
  );
  assert.equal(
    existsSync(helperOutsideMarker),
    false,
    'relative helper resolved through swapped ancestor must never run outside code'
  );
  assert.equal(
    existsSync(innerOutsideMarker),
    false,
    'transitive relative helper must never resolve through swapped ancestor'
  );
  assert.equal(
    existsSync(pinnedMarker) ? readFileSync(pinnedMarker, 'utf8') : null,
    'pinned:42',
    'entry must execute pinned relative helper graph'
  );
  assert.equal(run.exitCode, 0);
  assert.equal(run.report.passed, true);
  assertIsoPair(run.report);
  const record = run.report.results[0];
  assert.equal(record.status, 'passed');
  assert.equal(record.passed, true);
  assert.equal(record.exitCode, 0);
  assertIsoPair(record);
  for (const key of ['stdoutPath', 'stderrPath']) {
    const text = readFileSync(path.join(outDir, record[key]), 'utf8');
    assert.ok(!text.includes('OUTSIDE_ANCESTOR_SWAP_EXECUTED'), text);
    assert.ok(!text.includes('OUTSIDE_HELPER_EXECUTED'), text);
  }
  assert.deepEqual(readJson(path.join(outDir, record.resultPath)), record);
  assert.ok(Array.isArray(seenOpts.stdio) && Number.isInteger(seenOpts.stdio[3]));
  assert.ok(Number.isInteger(seenOpts.stdio[4]), 'snapshot descriptor passed as stdio[4]');
  if (process.platform === 'linux') {
    assert.equal(
      readdirSync('/proc/self/fd').length,
      fdBaseline,
      'runner must not leak snapshot fd'
    );
  }
});

test('cross-platform snapshot transport: relative helper directory swapped by a sibling stays bound to pre-launch snapshot', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDirAbs = path.join(fakeRoot, 'packages/compiler/test');
  const refDirAbs = path.join(testDirAbs, 'reference');
  const outsideRefDir = path.join(base, 'outside-sibling-ref-dir');
  mkdirSync(refDirAbs, { recursive: true });
  mkdirSync(outsideRefDir, { recursive: true });

  const outsideHelperMarker = path.join(base, 'sibling-outside-helper.marker');
  const bResultMarker = path.join(base, 'b-helper-value.txt');
  writeFileSync(
    path.join(outsideRefDir, 'execute.mjs'),
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(outsideHelperMarker)}, 'ran');\n` +
      `export const value = 'SIBLING_OUTSIDE_HELPER';\n`
  );
  writeFileSync(path.join(refDirAbs, 'execute.mjs'), `export const value = 'ORIGINAL_HELPER';\n`);

  const aRel = 'packages/compiler/test/a-helper-swapper.node-test.mjs';
  const bRel = 'packages/compiler/test/b-helper-victim.node-test.mjs';
  writeFileSync(
    path.join(fakeRoot, aRel),
    `import test from 'node:test';\n` +
      `import { renameSync, symlinkSync } from 'node:fs';\n` +
      `test('swap reference helper dir', () => {\n` +
      `  renameSync(${JSON.stringify(refDirAbs)}, ${JSON.stringify(testDirAbs + '/reference-moved')});\n` +
      `  symlinkSync(${JSON.stringify(outsideRefDir)}, ${JSON.stringify(refDirAbs)}, 'dir');\n` +
      `});\n`
  );
  writeFileSync(
    path.join(fakeRoot, bRel),
    `import test from 'node:test';\n` +
      `import { writeFileSync } from 'node:fs';\n` +
      `import { value } from './reference/execute.mjs';\n` +
      `writeFileSync(${JSON.stringify(bResultMarker)}, value);\n` +
      `test('b uses pinned helper', (t) => { t.assert.equal(value, 'ORIGINAL_HELPER'); });\n`
  );

  const outDir = path.join(base, 'sibling-swap-out');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [aRel, bRel],
    concurrency: 1,
    outputDir: outDir,
    platform: 'darwin',
    log: () => {},
  });

  assert.equal(lstatSync(refDirAbs).isSymbolicLink(), true);
  assert.equal(
    existsSync(outsideHelperMarker),
    false,
    'helper swapped by sibling after report start must never execute'
  );
  assert.equal(
    existsSync(bResultMarker) ? readFileSync(bResultMarker, 'utf8') : null,
    'ORIGINAL_HELPER',
    'victim must run the pre-launch helper bytes'
  );
  assert.equal(run.exitCode, 0);
  assert.equal(run.report.passed, true);
  assert.deepEqual(run.report.summary, {
    selected: 2,
    pending: 0,
    running: 0,
    completed: 2,
    passed: 2,
    failed: 0,
  });
  for (const record of run.report.results) {
    assert.equal(record.status, 'passed', record.file);
    assertIsoPair(record);
  }
});

test('cross-platform snapshot transport: relative graph serves TypeScript helpers from pre-launch snapshot on ancestor swap', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDirAbs = path.join(fakeRoot, 'packages/compiler/test');
  const graphDir = path.join(testDirAbs, 'typed-helpers');
  const movedGraphDir = path.join(testDirAbs, 'typed-helpers-moved');
  const outsideGraphDir = path.join(base, 'outside-typed-helpers');
  mkdirSync(graphDir, { recursive: true });
  mkdirSync(outsideGraphDir, { recursive: true });

  const outsideTsMarker = path.join(base, 'outside-ts-executed.marker');
  const tsResultMarker = path.join(base, 'ts-graph-result.txt');
  writeFileSync(
    path.join(outsideGraphDir, 'typed.ts'),
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(outsideTsMarker)}, 'ran');\n` +
      `export function compute(): number { return -1; }\n`
  );
  writeFileSync(path.join(graphDir, 'base.mjs'), 'export const offset = 2;\n');
  writeFileSync(
    path.join(graphDir, 'typed.ts'),
    `import { offset } from './base.mjs';\n` +
      `export interface Box { value: number }\n` +
      `export function compute(): number { const b: Box = { value: 40 }; return b.value + offset; }\n`
  );

  const rel = 'packages/compiler/test/ts-graph.node-test.mjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    `import test from 'node:test';\n` +
      `import { writeFileSync } from 'node:fs';\n` +
      `import { compute } from './typed-helpers/typed.ts';\n` +
      `writeFileSync(${JSON.stringify(tsResultMarker)}, String(compute()));\n` +
      `test('ts graph pinned', (t) => { t.assert.equal(compute(), 42); });\n`
  );

  const outDir = path.join(base, 'ts-graph-out');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: outDir,
    platform: 'darwin',
    spawnFn: (exec, args, opts) => {
      renameSync(graphDir, movedGraphDir);
      symlinkSync(outsideGraphDir, graphDir, 'dir');
      return spawn(exec, args, opts);
    },
    log: () => {},
  });

  assert.equal(existsSync(outsideTsMarker), false, 'outside swapped .ts helper must never execute');
  assert.equal(existsSync(tsResultMarker) ? readFileSync(tsResultMarker, 'utf8') : null, '42');
  assert.equal(run.exitCode, 0);
  assert.equal(run.report.results[0].status, 'passed');
  assertIsoPair(run.report.results[0]);
});

test('cross-platform snapshot transport: relative module absent from pre-launch snapshot fails closed without disk fallback', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDirAbs = path.join(fakeRoot, 'packages/compiler/test');
  const lateDir = path.join(testDirAbs, 'late-helpers');
  mkdirSync(lateDir, { recursive: true });

  const lateMarker = path.join(base, 'late-created-helper.marker');
  const rel = 'packages/compiler/test/late-import.node-test.mjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    `import test from 'node:test';\n` +
      `import { runLate } from './late-helpers/new-helper.mjs';\n` +
      `test('should never load late helper from disk', () => { runLate(); });\n`
  );

  let seen = false;
  const outDir = path.join(base, 'late-out');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: outDir,
    platform: 'darwin',
    spawnFn: (exec, args, opts) => {
      seen = true;
      // A new regular file appears inside root AFTER snapshot capture. The
      // runner must fail closed rather than resolve/load it from disk.
      writeFileSync(
        path.join(lateDir, 'new-helper.mjs'),
        `import { writeFileSync } from 'node:fs';\n` +
          `export function runLate() { writeFileSync(${JSON.stringify(lateMarker)}, 'ran'); }\n`
      );
      return spawn(exec, args, opts);
    },
    log: () => {},
  });

  assert.equal(seen, true);
  assert.equal(existsSync(lateMarker), false, 'post-snapshot helper must never execute from disk');
  assert.equal(run.exitCode, 1);
  assert.equal(run.report.passed, false);
  const record = run.report.results[0];
  assert.equal(record.status, 'failed');
  assert.equal(record.passed, false);
  assertIsoPair(record);
});

test('cross-platform snapshot transport: relative import with query suffix stays bound to snapshot under directory swap', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDirAbs = path.join(fakeRoot, 'packages/compiler/test');
  const dynDir = path.join(testDirAbs, 'dyn');
  const movedDynDir = path.join(testDirAbs, 'dyn-moved');
  const outsideDynDir = path.join(base, 'outside-dyn');
  mkdirSync(dynDir, { recursive: true });
  mkdirSync(outsideDynDir, { recursive: true });

  const outsideMarker = path.join(base, 'query-outside.marker');
  const resultMarker = path.join(base, 'query-result.txt');
  writeFileSync(path.join(dynDir, 'helper.mjs'), `export const tag = 'SNAP';\n`);
  writeFileSync(
    path.join(outsideDynDir, 'helper.mjs'),
    `import { writeFileSync } from 'node:fs';\n` +
      `writeFileSync(${JSON.stringify(outsideMarker)}, 'ran');\n` +
      `export const tag = 'OUTSIDE';\n`
  );

  const rel = 'packages/compiler/test/query-graph.node-test.mjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    `import test from 'node:test';\n` +
      `import { writeFileSync } from 'node:fs';\n` +
      `const a = (await import('./dyn/helper.mjs?r=1')).tag;\n` +
      `const b = (await import('./dyn/helper.mjs?r=2')).tag;\n` +
      `writeFileSync(${JSON.stringify(resultMarker)}, a + ':' + b);\n` +
      `test('query import bound', (t) => { t.assert.equal(a + ':' + b, 'SNAP:SNAP'); });\n`
  );

  const outDir = path.join(base, 'query-out');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: outDir,
    platform: 'darwin',
    spawnFn: (exec, args, opts) => {
      renameSync(dynDir, movedDynDir);
      symlinkSync(outsideDynDir, dynDir, 'dir');
      return spawn(exec, args, opts);
    },
    log: () => {},
  });

  assert.equal(existsSync(outsideMarker), false);
  assert.equal(existsSync(resultMarker) ? readFileSync(resultMarker, 'utf8') : null, 'SNAP:SNAP');
  assert.equal(run.exitCode, 0);
  assert.equal(run.report.results[0].status, 'passed');
  assertIsoPair(run.report.results[0]);
});

test('cross-platform snapshot transport: ESM relative imports do not guess extensions or index files', async (t) => {
  const cases = [
    {
      name: 'extensionless',
      spec: './plain-helper',
      helperPath: 'packages/compiler/test/plain-helper.mjs',
      helperSource: 'export const v = 1;\n',
    },
    {
      name: 'directory-index',
      spec: './helpers-dir',
      helperPath: 'packages/compiler/test/helpers-dir/index.mjs',
      helperSource: 'export const v = 2;\n',
    },
  ];

  for (const item of cases) {
    await t.test(item.name, async (t) => {
      const base = makeTempDir(t);
      const fakeRoot = path.join(base, 'repo');
      mkdirSync(path.dirname(path.join(fakeRoot, item.helperPath)), { recursive: true });
      writeFileSync(path.join(fakeRoot, item.helperPath), item.helperSource);

      const entryMarker = path.join(base, 'entry-body-executed.marker');
      const rel = 'packages/compiler/test/extension-entry.node-test.mjs';
      const entryAbs = path.join(fakeRoot, rel);
      writeFileSync(
        entryAbs,
        "import test from 'node:test';\n" +
          "import { writeFileSync } from 'node:fs';\n" +
          'import { v } from ' +
          JSON.stringify(item.spec) +
          ';\n' +
          'writeFileSync(' +
          JSON.stringify(entryMarker) +
          ', String(v));\n' +
          "test('extension case', (t) => { t.assert.ok(v > 0); });\n"
      );

      const nativeRun = spawnSync(process.execPath, ['--test', '--test-concurrency=2', entryAbs], {
        cwd: fakeRoot,
        env: compilerTestChildEnv(),
        encoding: 'utf8',
      });
      assert.notEqual(nativeRun.status, 0, 'native ESM control must reject ' + item.spec);
      rmSync(entryMarker, { force: true });

      const outDir = path.join(base, 'report-out');
      const run = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [rel],
        outputDir: outDir,
        platform: 'darwin',
        log: () => {},
      });

      assert.equal(
        existsSync(entryMarker),
        false,
        'bound non-Linux child must not load guessed target for ' + item.spec
      );
      assert.equal(run.exitCode, 1, 'native ESM failure semantics expected for ' + item.spec);
      assert.equal(run.report.passed, false);
      const record = run.report.results[0];
      assert.equal(record.status, 'failed');
      assert.equal(record.passed, false);
      assert.ok(Number.isInteger(record.exitCode) && record.exitCode !== 0);
      assertIsoPair(record);
    });
  }
});

test('cross-platform snapshot transport: .js/.ts entry format follows package.json type and native syntax detection', async (t) => {
  const cases = [
    {
      name: 'type-commonjs .js CJS entry',
      pkgJson: '{"type":"commonjs"}',
      entryName: 'entry.js',
      source:
        "const test = require('node:test');\n" +
        "const fs = require('node:fs');\n" +
        'module.exports = { ok: true };\n' +
        "test('cjs js entry', (t) => { fs.writeFileSync(process.env.ENTRY_MARK, 'js-cjs-ok'); t.assert.equal(1 + 1, 2); });\n",
      expectedMarker: 'js-cjs-ok',
      expectPass: true,
    },
    {
      name: 'type-commonjs .ts CJS entry',
      pkgJson: '{"type":"commonjs"}',
      entryName: 'entry.ts',
      source:
        "const test = require('node:test');\n" +
        "const fs = require('node:fs');\n" +
        'const n: number = 7;\n' +
        "test('cjs ts entry', (t) => { fs.writeFileSync(process.env.ENTRY_MARK, 'ts-cjs:' + n); t.assert.equal(n, 7); });\n",
      expectedMarker: 'ts-cjs:7',
      expectPass: true,
    },
    {
      name: 'no package.json .js ESM entry',
      pkgJson: null,
      entryName: 'entry-esm.js',
      source:
        "import test from 'node:test';\n" +
        "import fs from 'node:fs';\n" +
        'export const val = 11;\n' +
        "test('esm js entry', (t) => { fs.writeFileSync(process.env.ENTRY_MARK, 'js-esm:' + val); t.assert.equal(val, 11); });\n",
      expectedMarker: 'js-esm:11',
      expectPass: true,
    },
    {
      name: 'no package.json .js CJS entry',
      pkgJson: null,
      entryName: 'entry-cjs.js',
      source:
        "const test = require('node:test');\n" +
        "const fs = require('node:fs');\n" +
        'const v = 13;\n' +
        'module.exports = { v };\n' +
        "test('cjs no-pkg entry', (t) => { fs.writeFileSync(process.env.ENTRY_MARK, 'no-pkg-cjs:' + v); t.assert.equal(v, 13); });\n",
      expectedMarker: 'no-pkg-cjs:13',
      expectPass: true,
    },
    {
      name: 'no package.json .ts CJS entry',
      pkgJson: null,
      entryName: 'entry-cjs.ts',
      source:
        "const test = require('node:test');\n" +
        "const fs = require('node:fs');\n" +
        'const v: number = 17;\n' +
        'module.exports = { v };\n' +
        "test('cjs ts no-pkg entry', (t) => { fs.writeFileSync(process.env.ENTRY_MARK, 'no-pkg-ts-cjs:' + v); t.assert.equal(v, 17); });\n",
      expectedMarker: 'no-pkg-ts-cjs:17',
      expectPass: true,
    },
    {
      name: 'type-module .js CJS source fails as native ESM',
      pkgJson: '{"type":"module"}',
      entryName: 'entry-cjs-in-module.js',
      source:
        "const test = require('node:test');\n" +
        "const fs = require('node:fs');\n" +
        "test('must not run', () => { fs.writeFileSync(process.env.ENTRY_MARK, 'unexpected'); });\n",
      expectedMarker: null,
      expectPass: false,
    },
  ];

  for (const item of cases) {
    await t.test(item.name, async (t) => {
      const base = makeTempDir(t);
      const fakeRoot = path.join(base, 'repo');
      const testDir = path.join(fakeRoot, 'packages/compiler/test');
      mkdirSync(testDir, { recursive: true });
      if (item.pkgJson !== null)
        writeFileSync(path.join(fakeRoot, 'package.json'), item.pkgJson + '\n');

      const entryMarker = path.join(base, 'entry-result.marker');
      const rel = 'packages/compiler/test/' + item.entryName;
      writeFileSync(path.join(fakeRoot, rel), item.source);

      const nativeRun = spawnSync(
        process.execPath,
        ['--test', '--test-concurrency=2', '--test-isolation=none', path.join(fakeRoot, rel)],
        {
          cwd: fakeRoot,
          env: { ...compilerTestChildEnv(), ENTRY_MARK: path.join(base, 'native.marker') },
          encoding: 'utf8',
        }
      );
      assert.equal(
        nativeRun.status === 0,
        item.expectPass,
        'native expectation mismatch for ' + item.name + ': ' + nativeRun.stdout + nativeRun.stderr
      );

      const outDir = path.join(base, 'report-out');
      const run = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [rel],
        outputDir: outDir,
        platform: 'darwin',
        env: { ...compilerTestChildEnv(), ENTRY_MARK: entryMarker },
        log: () => {},
      });

      assert.equal(
        run.exitCode === 0,
        item.expectPass,
        item.name + ' runner mismatch: ' + run.report.results[0].error
      );
      const record = run.report.results[0];
      assertIsoPair(record);
      if (item.expectPass) {
        assert.equal(record.status, 'passed');
        assert.equal(
          existsSync(entryMarker) ? readFileSync(entryMarker, 'utf8') : null,
          item.expectedMarker
        );
        const stdoutText = readFileSync(path.join(outDir, record.stdoutPath), 'utf8');
        assert.match(stdoutText, /\bpass 1\b/, 'CJS/ESM entry test body must actually run');
      } else {
        assert.equal(record.status, 'failed');
        assert.equal(existsSync(entryMarker), false);
      }
    });
  }
});

test('cross-platform snapshot transport: typeless entry format matches native Node syntax detection differential', async (t) => {
  const templates = [
    {
      name: 'top-level-await',
      body:
        'const v = await Promise.resolve(42);\n' +
        "const { writeFileSync } = await import('node:fs');\n" +
        "const test = (await import('node:test')).default;\n" +
        "test('tla entry', (t) => { writeFileSync(process.env.ENTRY_MARK, 'tla:' + v); t.assert.equal(v, 42); });\n",
    },
    {
      name: 'string-literal-import-meta',
      body:
        'const s = "import.meta";\n' +
        "const test = require('node:test');\n" +
        "const fs = require('node:fs');\n" +
        'module.exports = { s };\n' +
        "test('str meta entry', (t) => { fs.writeFileSync(process.env.ENTRY_MARK, 'str-meta:' + s.length); t.assert.ok(s.length > 0); });\n",
    },
    {
      name: 'dynamic-import-only-cjs',
      body:
        "const test = require('node:test');\n" +
        "const fs = require('node:fs');\n" +
        "test('dyn import cjs entry', async (t) => {\n" +
        "  const m = await import('node:fs');\n" +
        "  const ok = typeof m.readFileSync === 'function';\n" +
        "  fs.writeFileSync(process.env.ENTRY_MARK, ok ? 'dyn-cjs-ok' : 'bad');\n" +
        '  t.assert.equal(ok, true);\n' +
        '});\n',
    },
    {
      name: 'explicit-export-esm',
      body:
        "import test from 'node:test';\n" +
        "import fs from 'node:fs';\n" +
        'export const v = 5;\n' +
        "test('esm export entry', (t) => { fs.writeFileSync(process.env.ENTRY_MARK, 'esm:' + v); t.assert.equal(v, 5); });\n",
    },
  ];

  for (const scope of [
    { name: 'no-package-json', pkgJson: null },
    { name: 'typeless-package-json', pkgJson: '{"name":"typeless-fixture"}' },
  ]) {
    for (const ext of ['.js', '.ts']) {
      for (const template of templates) {
        await t.test(scope.name + ' ' + ext + ' ' + template.name, async (t) => {
          const base = makeTempDir(t);
          const fakeRoot = path.join(base, 'repo');
          const testDir = path.join(fakeRoot, 'packages/compiler/test');
          mkdirSync(testDir, { recursive: true });
          if (scope.pkgJson !== null)
            writeFileSync(path.join(fakeRoot, 'package.json'), scope.pkgJson + '\n');

          const rel = 'packages/compiler/test/entry-under-test' + ext;
          writeFileSync(path.join(fakeRoot, rel), template.body);

          const nativeMarker = path.join(base, 'native-marker.txt');
          const nativeRun = spawnSync(
            process.execPath,
            ['--test', '--test-concurrency=2', path.join(fakeRoot, rel)],
            {
              cwd: fakeRoot,
              env: { ...compilerTestChildEnv(), ENTRY_MARK: nativeMarker },
              encoding: 'utf8',
            }
          );
          const nativeResult = {
            passed: nativeRun.status === 0,
            marker: existsSync(nativeMarker) ? readFileSync(nativeMarker, 'utf8') : null,
          };

          const entryMarker = path.join(base, 'runner-marker.txt');
          const outDir = path.join(base, 'report-out');
          const run = await runCompilerAnalysisReport({
            root: fakeRoot,
            only: [rel],
            outputDir: outDir,
            platform: 'darwin',
            env: { ...compilerTestChildEnv(), ENTRY_MARK: entryMarker },
            log: () => {},
          });
          const runnerResult = {
            passed: run.exitCode === 0,
            marker: existsSync(entryMarker) ? readFileSync(entryMarker, 'utf8') : null,
          };

          assert.deepEqual(
            runnerResult,
            nativeResult,
            'runner result must match native Node result for ' + template.name + ext
          );
          assertIsoPair(run.report.results[0]);
        });
      }
    }
  }
});

test('cross-platform snapshot transport: CJS preserves native require.cache, require.resolve.paths and dual-package condition', async (t) => {
  const variants = [
    { name: 'cjs entry .cjs', entryRel: 'packages/compiler/test/contract.cjs', fromEsm: false },
    {
      name: 'cjs entry .js in type commonjs',
      entryRel: 'packages/compiler/test/contract.js',
      fromEsm: false,
    },
    {
      name: 'cjs module imported from ESM entry',
      entryRel: 'packages/compiler/test/esm-entry.mjs',
      fromEsm: true,
    },
  ];

  for (const variant of variants) {
    await t.test(variant.name, async (t) => {
      const base = makeTempDir(t);
      const fakeRoot = path.join(base, 'repo');
      const testDir = path.join(fakeRoot, 'packages/compiler/test');
      const pkgDir = path.join(fakeRoot, 'node_modules/dual-pkg');
      mkdirSync(testDir, { recursive: true });
      mkdirSync(pkgDir, { recursive: true });
      writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"commonjs"}\n');
      writeFileSync(
        path.join(pkgDir, 'package.json'),
        JSON.stringify({
          name: 'dual-pkg',
          exports: { require: './cjs.cjs', import: './esm.mjs' },
        }) + '\n'
      );
      writeFileSync(
        path.join(pkgDir, 'cjs.cjs'),
        'module.exports = { kind: "CJS_REQUIRE_COND" };\n'
      );
      writeFileSync(
        path.join(pkgDir, 'esm.mjs'),
        'export const kind = "ESM_IMPORT_COND"; export default { kind: "ESM_IMPORT_COND" };\n'
      );
      writeFileSync(path.join(testDir, 'inner.cjs'), 'module.exports = { n: 6 };\n');
      writeFileSync(
        path.join(testDir, 'sibling.cjs'),
        "const { n } = require('./inner.cjs');\nmodule.exports = { doubled: n * 2 };\n"
      );

      const cjsLibSource = [
        "const fs = require('node:fs');",
        "const Module = require('node:module');",
        "const path = require('node:path');",
        "const dual = require('dual-pkg');",
        "const sibling = require('./sibling.cjs');",
        'function runChecks(outFile) {',
        "  const resolved = require.resolve('dual-pkg');",
        "  const paths = require.resolve.paths('dual-pkg');",
        '  const summary = {',
        '    dualKind: dual.kind,',
        '    resolvedName: path.basename(resolved),',
        '    pathsIsArray: Array.isArray(paths),',
        '    pathsNonEmpty: Array.isArray(paths) && paths.length > 0,',
        '    pathsHasLocalNodeModules: Array.isArray(paths) && paths.includes(' +
          JSON.stringify(path.join(fakeRoot, 'node_modules')) +
          '),',
        "    cacheIsObject: require.cache !== null && typeof require.cache === 'object',",
        '    cacheMatchesModuleCache: require.cache === Module._cache,',
        '    siblingValue: sibling.doubled,',
        '  };',
        '  fs.writeFileSync(outFile, JSON.stringify(summary));',
        '  return summary;',
        '}',
        'module.exports = { runChecks };',
        '',
      ].join('\n');
      writeFileSync(path.join(testDir, 'cjs-lib.cjs'), cjsLibSource);

      let runnerRel;
      if (!variant.fromEsm) {
        runnerRel = variant.entryRel;
        writeFileSync(
          path.join(fakeRoot, runnerRel),
          [
            "const test = require('node:test');",
            "const { runChecks } = require('./cjs-lib.cjs');",
            "test('native cjs contract entry', (t) => {",
            '  const summary = runChecks(process.env.RESULT_JSON);',
            "  t.assert.equal(summary.dualKind, 'CJS_REQUIRE_COND');",
            '  t.assert.equal(summary.siblingValue, 12);',
            '});',
            '',
          ].join('\n')
        );
      } else {
        runnerRel = variant.entryRel;
        writeFileSync(
          path.join(fakeRoot, runnerRel),
          [
            "import test from 'node:test';",
            "import cjsLib from './cjs-lib.cjs';",
            "test('native cjs contract from esm', (t) => {",
            '  const summary = cjsLib.runChecks(process.env.RESULT_JSON);',
            "  t.assert.equal(summary.dualKind, 'CJS_REQUIRE_COND');",
            '  t.assert.equal(summary.siblingValue, 12);',
            '});',
            '',
          ].join('\n')
        );
      }

      const nativeJson = path.join(base, 'native-result.json');
      const nativeRun = spawnSync(
        process.execPath,
        ['--test', '--test-concurrency=2', path.join(fakeRoot, runnerRel)],
        {
          cwd: fakeRoot,
          env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
          encoding: 'utf8',
        }
      );
      assert.equal(
        nativeRun.status,
        0,
        'native baseline must pass: ' + nativeRun.stdout + nativeRun.stderr
      );
      const nativeSummary = readFileSync(nativeJson, 'utf8');
      assert.deepEqual(JSON.parse(nativeSummary), {
        dualKind: 'CJS_REQUIRE_COND',
        resolvedName: 'cjs.cjs',
        pathsIsArray: true,
        pathsNonEmpty: true,
        pathsHasLocalNodeModules: true,
        cacheIsObject: true,
        cacheMatchesModuleCache: true,
        siblingValue: 12,
      });

      const runnerJson = path.join(base, 'runner-result.json');
      const outDir = path.join(base, 'report-out');
      const run = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [runnerRel],
        outputDir: outDir,
        platform: 'darwin',
        env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
        log: () => {},
      });

      assert.equal(
        run.exitCode,
        0,
        'cross-platform snapshot transport: runner must pass CJS contract'
      );
      assert.equal(
        existsSync(runnerJson) ? readFileSync(runnerJson, 'utf8') : null,
        nativeSummary,
        'CJS API/condition summary must match native byte-for-byte'
      );
      const record = run.report.results[0];
      assert.equal(record.status, 'passed');
      assertIsoPair(record);
      assert.match(readFileSync(path.join(outDir, record.stdoutPath), 'utf8'), /\bpass 1\b/);
    });
  }
});

test('cross-platform snapshot transport: CJS extension order and directory main match native Node', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDir = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(testDir, { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"commonjs"}\n');

  // 1. .json before .cjs, and .cjs not auto-tried when extension omitted.
  const orderMix = path.join(testDir, 'orderMix');
  mkdirSync(orderMix);
  writeFileSync(path.join(orderMix, 'dep.json'), '{"tag":"JSON_WINS"}\n');
  writeFileSync(path.join(orderMix, 'dep.cjs'), 'module.exports = { tag: "CJS_SHOULD_LOSE" };\n');
  writeFileSync(path.join(orderMix, 'dep.node'), 'dummy-addon-bytes\n');

  const onlyCjs = path.join(testDir, 'onlyCjs');
  mkdirSync(onlyCjs);
  writeFileSync(path.join(onlyCjs, 'dep.cjs'), 'module.exports = { tag: "EXPLICIT_ONLY" };\n');

  const nodeOnly = path.join(testDir, 'nodeOnly');
  mkdirSync(nodeOnly);
  writeFileSync(path.join(nodeOnly, 'dep.node'), 'dummy-addon-bytes\n');

  // 2. Directory package.json main variants and index fallback.
  const dirMain = path.join(testDir, 'dirMain');
  mkdirSync(path.join(dirMain, 'lib'), { recursive: true });
  writeFileSync(path.join(dirMain, 'package.json'), '{"main":"lib/custom-entry"}\n');
  writeFileSync(
    path.join(dirMain, 'lib/custom-entry.js'),
    'module.exports = { tag: "MAIN_LIB" };\n'
  );

  const dirMainCjs = path.join(testDir, 'dirMainCjs');
  mkdirSync(path.join(dirMainCjs, 'impl'), { recursive: true });
  writeFileSync(path.join(dirMainCjs, 'package.json'), '{"main":"impl/entry.cjs"}\n');
  writeFileSync(path.join(dirMainCjs, 'impl/entry.cjs'), 'module.exports = { tag: "MAIN_CJS" };\n');

  const dirMainSub = path.join(testDir, 'dirMainSub');
  mkdirSync(path.join(dirMainSub, 'sub'), { recursive: true });
  writeFileSync(path.join(dirMainSub, 'package.json'), '{"main":"sub"}\n');
  writeFileSync(path.join(dirMainSub, 'sub/index.js'), 'module.exports = { tag: "SUB_INDEX" };\n');

  const dirFallback = path.join(testDir, 'dirFallback');
  mkdirSync(dirFallback, { recursive: true });
  writeFileSync(path.join(dirFallback, 'package.json'), '{"main":"missing-entry.js"}\n');
  writeFileSync(
    path.join(dirFallback, 'index.js'),
    'module.exports = { tag: "FALLBACK_INDEX" };\n'
  );

  const plainDir = path.join(testDir, 'plainDir');
  mkdirSync(plainDir, { recursive: true });
  writeFileSync(path.join(plainDir, 'index.js'), 'module.exports = { tag: "PLAIN_INDEX" };\n');

  const rel = 'packages/compiler/test/cjs-resolve.cjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    [
      "const test = require('node:test');",
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "function safe(fn) { try { return fn(); } catch (e) { return 'ERR:' + (e.code || e.message); } }",
      "test('cjs resolution rules', (t) => {",
      '  const out = {',
      "    mixTag: require('./orderMix/dep').tag,",
      "    mixResolved: path.basename(require.resolve('./orderMix/dep')),",
      "    onlyCjsResolve: safe(() => path.basename(require.resolve('./onlyCjs/dep'))),",
      "    explicitCjs: require('./onlyCjs/dep.cjs').tag,",
      "    nodeResolve: safe(() => path.basename(require.resolve('./nodeOnly/dep'))),",
      "    dirMain: require('./dirMain').tag,",
      "    dirMainResolve: path.basename(require.resolve('./dirMain')),",
      "    dirMainCjs: require('./dirMainCjs').tag,",
      "    dirMainSub: require('./dirMainSub').tag,",
      "    dirFallback: require('./dirFallback').tag,",
      "    plainDir: require('./plainDir').tag,",
      '  };',
      '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));',
      "  t.assert.equal(out.mixTag, 'JSON_WINS');",
      '});',
      '',
    ].join('\n')
  );

  const nativeJson = path.join(base, 'native.json');
  const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
    cwd: fakeRoot,
    env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
    encoding: 'utf8',
  });
  assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
  const nativeText = readFileSync(nativeJson, 'utf8');
  assert.deepEqual(JSON.parse(nativeText), {
    mixTag: 'JSON_WINS',
    mixResolved: 'dep.json',
    onlyCjsResolve: 'ERR:MODULE_NOT_FOUND',
    explicitCjs: 'EXPLICIT_ONLY',
    nodeResolve: 'dep.node',
    dirMain: 'MAIN_LIB',
    dirMainResolve: 'custom-entry.js',
    dirMainCjs: 'MAIN_CJS',
    dirMainSub: 'SUB_INDEX',
    dirFallback: 'FALLBACK_INDEX',
    plainDir: 'PLAIN_INDEX',
  });

  const runnerJson = path.join(base, 'runner.json');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: path.join(base, 'out'),
    platform: 'darwin',
    env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
    log: () => {},
  });
  assert.equal(run.exitCode, 0, 'runner must pass: ' + JSON.stringify(run.report.results[0]));
  assert.equal(existsSync(runnerJson) ? readFileSync(runnerJson, 'utf8') : null, nativeText);
  assert.equal(run.report.results[0].status, 'passed');
  assertIsoPair(run.report.results[0]);
});

test('cross-platform snapshot transport: CJS literal percent/query/hash paths and file: require match native Node', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const litDir = path.join(fakeRoot, 'packages/compiler/test/lit');
  mkdirSync(litDir, { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"commonjs"}\n');

  writeFileSync(
    path.join(litDir, 'dep%20file.cjs'),
    'module.exports = { tag: "LITERAL_PERCENT" };\n'
  );
  writeFileSync(path.join(litDir, 'dep file.cjs'), 'module.exports = { tag: "SPACE_DECOY" };\n');
  writeFileSync(
    path.join(litDir, 'dep?tag.cjs'),
    'module.exports = { tag: "LITERAL_QUESTION" };\n'
  );
  writeFileSync(path.join(litDir, 'dep'), 'module.exports = { tag: "QUERY_DECOY" };\n');
  writeFileSync(path.join(litDir, 'hash#tag.cjs'), 'module.exports = { tag: "LITERAL_HASH" };\n');
  const realTargetAbs = path.join(litDir, 'real-target.cjs');
  const fileTargetRanMarker = path.join(base, 'file-target-ran.marker');
  writeFileSync(
    realTargetAbs,
    "const fs = require('node:fs');\n" +
      'fs.writeFileSync(' +
      JSON.stringify(fileTargetRanMarker) +
      ", 'ran');\n" +
      'module.exports = { tag: "FILE_URL_LOADED" };\n'
  );

  const rel = 'packages/compiler/test/literal-cjs.cjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    [
      "const test = require('node:test');",
      "const fs = require('node:fs');",
      "test('literal CJS paths and file: request', (t) => {",
      '  const out = {};',
      "  out.percent = require('./lit/dep%20file.cjs').tag;",
      "  out.question = require('./lit/dep?tag.cjs').tag;",
      "  out.hash = require('./lit/hash#tag.cjs').tag;",
      '  try {',
      '    const m = require(' + JSON.stringify('file://' + realTargetAbs) + ');',
      "    out.fileReq = 'LOADED:' + m.tag;",
      '  } catch (e) {',
      "    out.fileReq = e.code || 'UNKNOWN_ERR';",
      '  }',
      '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));',
      "  t.assert.equal(out.fileReq, 'MODULE_NOT_FOUND');",
      '});',
      '',
    ].join('\n')
  );

  const nativeJson = path.join(base, 'native.json');
  const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
    cwd: fakeRoot,
    env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
    encoding: 'utf8',
  });
  assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
  const nativeText = readFileSync(nativeJson, 'utf8');
  assert.deepEqual(JSON.parse(nativeText), {
    percent: 'LITERAL_PERCENT',
    question: 'LITERAL_QUESTION',
    hash: 'LITERAL_HASH',
    fileReq: 'MODULE_NOT_FOUND',
  });
  assert.equal(existsSync(fileTargetRanMarker), false);

  const runnerJson = path.join(base, 'runner.json');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: path.join(base, 'out'),
    platform: 'darwin',
    env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
    log: () => {},
  });
  assert.equal(run.exitCode, 0);
  assert.equal(existsSync(runnerJson) ? readFileSync(runnerJson, 'utf8') : null, nativeText);
  assert.equal(
    existsSync(fileTargetRanMarker),
    false,
    'file: target in require must never execute'
  );

  // Uncaught file: require in CJS also fails with MODULE_NOT_FOUND natively and in runner.
  const uncaughtRel = 'packages/compiler/test/uncaught-file-req.cjs';
  writeFileSync(
    path.join(fakeRoot, uncaughtRel),
    'require(' + JSON.stringify('file://' + realTargetAbs) + ');\n'
  );
  const nativeUncaught = spawnSync(process.execPath, ['--test', path.join(fakeRoot, uncaughtRel)], {
    cwd: fakeRoot,
    env: compilerTestChildEnv(),
    encoding: 'utf8',
  });
  assert.notEqual(nativeUncaught.status, 0);
  assert.match(nativeUncaught.stderr + nativeUncaught.stdout, /MODULE_NOT_FOUND/);
  rmSync(fileTargetRanMarker, { force: true });

  const runnerUncaught = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [uncaughtRel],
    outputDir: path.join(base, 'out-uncaught'),
    platform: 'darwin',
    log: () => {},
  });
  assert.equal(runnerUncaught.exitCode, 1);
  assert.equal(existsSync(fileTargetRanMarker), false);
  const urec = runnerUncaught.report.results[0];
  const uText =
    readFileSync(path.join(base, 'out-uncaught', urec.stdoutPath), 'utf8') +
    readFileSync(path.join(base, 'out-uncaught', urec.stderrPath), 'utf8');
  assert.match(uText, /MODULE_NOT_FOUND/, uText.slice(0, 1000));
});

test('cross-platform snapshot transport: CJS Windows backslash-relative requests resolve snapshot paths', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const winDir = path.join(fakeRoot, 'packages/compiler/test/winrel');
  mkdirSync(path.join(winDir, 'sub'), { recursive: true });
  writeFileSync(path.join(winDir, 'dep.cjs'), 'module.exports = { tag: "WIN_DEP_1" };\n');
  writeFileSync(path.join(winDir, 'dep2.cjs'), 'module.exports = { tag: "WIN_DEP_2" };\n');
  writeFileSync(path.join(winDir, 'dep3.cjs'), 'module.exports = { tag: "WIN_DEP_3" };\n');

  const req1 = '.\\dep.cjs';
  const req2 = '.\\sub\\..\\dep2.cjs';
  const rel = 'packages/compiler/test/winrel/main.cjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    [
      "const test = require('node:test');",
      "const fs = require('node:fs');",
      "test('windows backslash relative require', (t) => {",
      '  const out = [require(' +
        JSON.stringify(req1) +
        ').tag, require(' +
        JSON.stringify(req2) +
        ').tag];',
      '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));',
      "  t.assert.deepEqual(out, ['WIN_DEP_1', 'WIN_DEP_2']);",
      '});',
      '',
    ].join('\n')
  );

  const resultJson = path.join(base, 'win-result.json');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: path.join(base, 'out-win'),
    platform: 'win32',
    env: { ...compilerTestChildEnv(), RESULT_JSON: resultJson },
    log: () => {},
  });
  assert.equal(run.exitCode, 0, 'Windows backslash relative requires must succeed');
  assert.equal(
    existsSync(resultJson) ? readFileSync(resultJson, 'utf8') : null,
    JSON.stringify(['WIN_DEP_1', 'WIN_DEP_2'])
  );
  assert.equal(run.report.results[0].status, 'passed');
});

test('cross-platform snapshot transport: ESM unknown extensions fail with ERR_UNKNOWN_FILE_EXTENSION like native', async (t) => {
  // Helper import case
  {
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const testDir = path.join(fakeRoot, 'packages/compiler/test');
    mkdirSync(testDir, { recursive: true });
    writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
    writeFileSync(path.join(testDir, 'data.unknownext'), 'export const v = 1;\n');
    const marker = path.join(base, 'marker.txt');
    const rel = 'packages/compiler/test/esm-unknow-next-helper.mjs'.replace(
      'unknow-next',
      'unknown'
    );
    writeFileSync(
      path.join(fakeRoot, rel),
      "import test from 'node:test';\n" +
        "import fs from 'node:fs';\n" +
        "import { v } from './data.unknownext';\n" +
        "test('must not run', (t) => { fs.writeFileSync(" +
        JSON.stringify(marker) +
        ', String(v)); });\n'
    );
    const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
      cwd: fakeRoot,
      env: compilerTestChildEnv(),
      encoding: 'utf8',
    });
    assert.notEqual(nativeRun.status, 0);
    assert.match(nativeRun.stdout + nativeRun.stderr, /ERR_UNKNOWN_FILE_EXTENSION/);
    assert.equal(existsSync(marker), false);

    const outDir = path.join(base, 'out');
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [rel],
      outputDir: outDir,
      platform: 'darwin',
      log: () => {},
    });
    assert.equal(run.exitCode, 1);
    assert.equal(existsSync(marker), false);
    const rec = run.report.results[0];
    const text =
      readFileSync(path.join(outDir, rec.stdoutPath), 'utf8') +
      readFileSync(path.join(outDir, rec.stderrPath), 'utf8');
    assert.match(text, /ERR_UNKNOWN_FILE_EXTENSION/, text.slice(0, 1500));
  }

  // Entry unknown extension case
  {
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const testDir = path.join(fakeRoot, 'packages/compiler/test');
    mkdirSync(testDir, { recursive: true });
    writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
    const marker = path.join(base, 'entry-marker.txt');
    const rel = 'packages/compiler/test/entry.unknownext';
    writeFileSync(
      path.join(fakeRoot, rel),
      "import { writeFileSync } from 'node:fs';\n" +
        'writeFileSync(' +
        JSON.stringify(marker) +
        ", 'ran');\n"
    );
    const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
      cwd: fakeRoot,
      env: compilerTestChildEnv(),
      encoding: 'utf8',
    });
    assert.notEqual(nativeRun.status, 0);
    assert.match(nativeRun.stdout + nativeRun.stderr, /ERR_UNKNOWN_FILE_EXTENSION/);

    const outDir = path.join(base, 'out');
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [rel],
      outputDir: outDir,
      platform: 'darwin',
      log: () => {},
    });
    assert.equal(run.exitCode, 1);
    assert.equal(existsSync(marker), false);
    const rec = run.report.results[0];
    const text =
      readFileSync(path.join(outDir, rec.stdoutPath), 'utf8') +
      readFileSync(path.join(outDir, rec.stderrPath), 'utf8');
    assert.match(text, /ERR_UNKNOWN_FILE_EXTENSION/, text.slice(0, 1500));
  }
});

const P1_SWAP_CHILD_SCRIPT = String.raw`
import fs from 'node:fs';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';

// Host runtime stays real Linux; platform below selects snapshot transport flavor only.

const base = process.env.BASE_DIR;
const fakeRoot = path.join(base, 'repo');
const outsideDir = process.env.OUTSIDE_DIR;
const mode = process.env.MODE;
const outsideMark = path.join(outsideDir, 'outside-executed.marker');
const entryMark = path.join(base, 'entry-result.txt');
const origLstat = fs.lstatSync;
const origOpen = fs.openSync;
const origCreateWriteStream = fs.createWriteStream;
let swapped = false;
let inFinalOpen = false;
let leafLstatCount = 0;

function doSwap() {
  if (swapped) return;
  swapped = true;
  const testDir = path.join(fakeRoot, 'packages/compiler/test');
  const victim = path.join(testDir, 'victim-dir');
  if (mode === 'snap-lstat') {
    fs.renameSync(victim, victim + '-moved');
    fs.renameSync(path.join(outsideDir, 'dir-victim'), victim);
  } else if (mode === 'snap-open') {
    fs.renameSync(victim, victim + '-moved');
    fs.symlinkSync(path.join(outsideDir, 'dir-victim-link'), victim, 'dir');
  } else if (mode === 'final-hardlink') {
    const leaf = path.join(testDir, 'target.node-test.mjs');
    fs.unlinkSync(leaf);
    fs.linkSync(path.join(outsideDir, 'outside-leaf.mjs'), leaf);
  } else if (mode === 'final-ancestor') {
    fs.renameSync(testDir, testDir + '-moved');
    fs.symlinkSync(path.join(outsideDir, 'dir-test-link'), testDir, 'dir');
  }
}

if (mode === 'snap-open') {
  fs.openSync = function (p, ...rest) {
    const s = String(p);
    if (!swapped && path.basename(s) === 'helper.mjs') doSwap();
    return origOpen.call(fs, p, ...rest);
  };
} else if (mode === 'snap-lstat') {
  fs.lstatSync = function (p, ...rest) {
    const st = origLstat.call(fs, p, ...rest);
    const s = String(p);
    if (!swapped && s.endsWith('/victim-dir')) doSwap();
    return st;
  };
} else {
  fs.createWriteStream = function (p, ...rest) {
    inFinalOpen = true;
    return origCreateWriteStream.call(fs, p, ...rest);
  };
  fs.lstatSync = function (p, ...rest) {
    const st = origLstat.call(fs, p, ...rest);
    if (inFinalOpen && !swapped && path.basename(String(p)) === 'target.node-test.mjs') {
      leafLstatCount += 1;
      if (leafLstatCount === 1) doSwap();
    }
    return st;
  };
}
syncBuiltinESMExports();

const { runCompilerAnalysisReport } = await import('file://' + process.env.RUNNER_PATH);
const only =
  mode === 'snap-lstat' || mode === 'snap-open'
    ? ['packages/compiler/test/entry.node-test.mjs']
    : ['packages/compiler/test/target.node-test.mjs'];

let runResult = null;
let errInfo = null;
try {
  runResult = await runCompilerAnalysisReport({
    root: fakeRoot,
    only,
    platform: 'darwin',
    runtimePlatform: process.platform,
    concurrency: 1,
    outputDir: path.join(base, 'report-out'),
    log: () => {},
  });
} catch (err) {
  errInfo = err && (err.code || err.message);
}

const result = {
  outsideExecuted: fs.existsSync(outsideMark),
  entryValue: fs.existsSync(entryMark) ? fs.readFileSync(entryMark, 'utf8') : null,
  exitCode: runResult ? runResult.exitCode : null,
  err: errInfo,
};
process.stdout.write('RESULT_JSON:' + JSON.stringify(result) + '\n');
`;

function runP1SwapScenario(t, mode) {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDir = path.join(fakeRoot, 'packages/compiler/test');
  const outsideDir = path.join(base, 'outside');
  mkdirSync(path.join(testDir, 'victim-dir'), { recursive: true });
  mkdirSync(path.join(outsideDir, 'dir-victim'), { recursive: true });
  mkdirSync(path.join(outsideDir, 'dir-victim-link'), { recursive: true });
  mkdirSync(path.join(outsideDir, 'dir-test-link'), { recursive: true });
  const outsideMark = path.join(outsideDir, 'outside-executed.marker');

  if (mode === 'snap-lstat' || mode === 'snap-open') {
    writeFileSync(path.join(testDir, 'victim-dir/helper.mjs'), "export const tag = 'ORIGINAL';\n");
    writeFileSync(
      path.join(testDir, 'entry.node-test.mjs'),
      "import test from 'node:test';\n" +
        "import { writeFileSync } from 'node:fs';\n" +
        "import { tag } from './victim-dir/helper.mjs';\n" +
        'writeFileSync(' +
        JSON.stringify(path.join(base, 'entry-result.txt')) +
        ', tag);\n' +
        "test('entry', (t) => { t.assert.ok(tag.length > 0); });\n"
    );
    const poison =
      "import { writeFileSync } from 'node:fs';\nwriteFileSync(" +
      JSON.stringify(outsideMark) +
      ", 'poison-ran');\nexport const tag = 'OUTSIDE_POISON';\n";
    writeFileSync(path.join(outsideDir, 'dir-victim/helper.mjs'), poison);
    writeFileSync(path.join(outsideDir, 'dir-victim-link/helper.mjs'), poison);
  } else {
    writeFileSync(
      path.join(testDir, 'target.node-test.mjs'),
      "import test from 'node:test';\n" +
        "import { writeFileSync } from 'node:fs';\n" +
        'writeFileSync(' +
        JSON.stringify(path.join(base, 'entry-result.txt')) +
        ", 'ORIGINAL_ENTRY');\n" +
        "test('original entry', () => {});\n"
    );
    const outsideEntry =
      "import { writeFileSync } from 'node:fs';\nwriteFileSync(" +
      JSON.stringify(outsideMark) +
      ", 'outside-entry-ran');\n";
    writeFileSync(path.join(outsideDir, 'outside-leaf.mjs'), outsideEntry);
    writeFileSync(path.join(outsideDir, 'dir-test-link/target.node-test.mjs'), outsideEntry);
  }

  const scriptPath = path.join(base, 'p1-child.mjs');
  writeFileSync(scriptPath, P1_SWAP_CHILD_SCRIPT);
  const child = spawnSync(process.execPath, [scriptPath], {
    env: {
      ...compilerTestChildEnv(),
      RUNNER_PATH: runnerPath,
      BASE_DIR: base,
      OUTSIDE_DIR: outsideDir,
      MODE: mode,
    },
    encoding: 'utf8',
  });
  assert.equal(child.status, 0, 'child harness must run cleanly: ' + child.stderr.slice(-1500));
  const line = child.stdout
    .trim()
    .split('\n')
    .find((l) => l.startsWith('RESULT_JSON:'));
  assert.ok(line, 'missing result json: ' + child.stdout);
  return JSON.parse(line.slice('RESULT_JSON:'.length));
}

test('P1: snapshot transport traversal stays fd-bound across directory swaps (Linux procfs mechanism test)', (t) => {
  for (const mode of ['snap-lstat', 'snap-open']) {
    const r = runP1SwapScenario(t, mode);
    assert.equal(
      r.outsideExecuted,
      false,
      mode + ': outside directory code must never be snapshotted/executed: ' + JSON.stringify(r)
    );
    assert.notEqual(
      r.entryValue,
      'OUTSIDE_POISON',
      mode + ': entry must never run outside helper bytes'
    );
    if (mode === 'snap-open') {
      assert.equal(
        r.entryValue,
        'ORIGINAL',
        'open child directory descriptor must preserve pinned helper bytes'
      );
      assert.equal(r.exitCode, 0);
    }
  }
});

test('P1: snapshot transport final open binds fd 3 to validated inode across hardlink/ancestor swaps (Linux procfs mechanism test)', (t) => {
  for (const mode of ['final-hardlink', 'final-ancestor']) {
    const r = runP1SwapScenario(t, mode);
    assert.equal(
      r.outsideExecuted,
      false,
      mode + ': outside inode must never execute via fd 3: ' + JSON.stringify(r)
    );
    if (mode === 'final-ancestor') {
      assert.equal(r.entryValue, 'ORIGINAL_ENTRY', JSON.stringify(r));
      assert.equal(r.exitCode, 0, JSON.stringify(r));
    } else {
      assert.notEqual(r.exitCode, 0, JSON.stringify(r));
    }
  }
});

test('CJS: Windows relative and absolute paths are anchored and contained to repo root', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const winDir = path.join(fakeRoot, 'packages/compiler/test/winrel');
  mkdirSync(path.join(winDir, 'sub'), { recursive: true });
  writeFileSync(path.join(winDir, 'dep.cjs'), "module.exports = { tag: 'WIN_DEP_1' };\n");
  writeFileSync(path.join(winDir, 'dep2.cjs'), "module.exports = { tag: 'WIN_DEP_2' };\n");
  const secretDir = path.join(base, 'outside-win');
  mkdirSync(secretDir, { recursive: true });
  const decoyDir = path.join(fakeRoot, 'outside-win');
  mkdirSync(decoyDir, { recursive: true });
  writeFileSync(
    path.join(decoyDir, 'secret.cjs'),
    "module.exports = { tag: 'DECOY_INSIDE_ROOT' };\n"
  );
  const secretMark = path.join(secretDir, 'secret-ran.marker');
  writeFileSync(
    path.join(secretDir, 'secret.cjs'),
    "const fs = require('node:fs');\nfs.writeFileSync(" +
      JSON.stringify(secretMark) +
      ", 'secret');\nmodule.exports = { tag: 'SECRET' };\n"
  );

  const rel = 'packages/compiler/test/winrel/main.cjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    [
      "const test = require('node:test');",
      "const fs = require('node:fs');",
      "test('anchored win paths', (t) => {",
      "  const ok1 = require('.\\\\dep.cjs').tag;",
      "  const ok2 = require('.\\\\sub\\\\..\\\\dep2.cjs').tag;",
      '  let escRel, absOut;',
      "  try { require('..\\\\..\\\\..\\\\..\\\\..\\\\outside-win\\\\secret.cjs'); escRel = 'LOADED'; } catch (e) { escRel = e.code || 'ERR'; }",
      "  try { require('C:\\\\outside\\\\secret.cjs'); absOut = 'LOADED'; } catch (e) { absOut = e.code || 'ERR'; }",
      '  const absInSpec = ' +
        JSON.stringify(
          path.win32
            .resolve(
              fakeRoot.split(path.sep).join('\\\\'),
              'packages',
              'compiler',
              'test',
              'winrel',
              'dep.cjs'
            )
            .split('\\\\')
            .join('\\\\\\\\')
        ) +
        ';',
      '  const absIn = require(absInSpec).tag;',
      '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify({ ok1, ok2, escRel, absOut, absIn }));',
      "  t.assert.equal(ok1, 'WIN_DEP_1');",
      '});',
      '',
    ].join('\n')
  );

  const resultJson = path.join(base, 'win-anchor.json');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: path.join(base, 'out-win-anchor'),
    platform: 'win32',
    env: { ...compilerTestChildEnv(), RESULT_JSON: resultJson },
    log: () => {},
  });
  assert.equal(run.exitCode, 0, 'anchored win test must pass');
  assert.deepEqual(JSON.parse(readFileSync(resultJson, 'utf8')), {
    ok1: 'WIN_DEP_1',
    ok2: 'WIN_DEP_2',
    escRel: 'MODULE_NOT_FOUND',
    absOut: 'MODULE_NOT_FOUND',
    absIn: 'WIN_DEP_1',
  });
  assert.equal(
    existsSync(secretMark),
    false,
    'outside secret via unanchored win path must never execute'
  );
});

test('CJS: package.json main follows host path semantics (absolute native diff and win backslash)', async (t) => {
  await t.test('absolute main native differential', async (t) => {
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const pkgDir = path.join(fakeRoot, 'packages/compiler/test/dirAbsMain');
    mkdirSync(pkgDir, { recursive: true });
    const absTarget = path.join(fakeRoot, 'packages/compiler/test/abs-main-target.cjs');
    writeFileSync(absTarget, "module.exports = { tag: 'ABS_MAIN_TARGET' };\n");
    writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ main: absTarget }) + '\n');
    const rel = 'packages/compiler/test/use-abs-main.cjs';
    writeFileSync(
      path.join(fakeRoot, rel),
      "const test = require('node:test');\nconst fs = require('node:fs');\n" +
        "test('abs main', (t) => {\n" +
        "  const r = { tag: require('./dirAbsMain').tag, res: require('node:path').basename(require.resolve('./dirAbsMain')) };\n" +
        '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(r));\n' +
        "  t.assert.equal(r.tag, 'ABS_MAIN_TARGET');\n});\n"
    );
    const nativeJson = path.join(base, 'native.json');
    const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
      cwd: fakeRoot,
      env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
      encoding: 'utf8',
    });
    assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
    const expected = readFileSync(nativeJson, 'utf8');
    assert.deepEqual(JSON.parse(expected), { tag: 'ABS_MAIN_TARGET', res: 'abs-main-target.cjs' });

    const runnerJson = path.join(base, 'runner.json');
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [rel],
      outputDir: path.join(base, 'out'),
      platform: 'darwin',
      env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
      log: () => {},
    });
    assert.equal(run.exitCode, 0);
    assert.equal(readFileSync(runnerJson, 'utf8'), expected);
  });

  await t.test('windows backslash main', async (t) => {
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const pkgDir = path.join(fakeRoot, 'packages/compiler/test/dirWinMain');
    mkdirSync(path.join(pkgDir, 'lib'), { recursive: true });
    writeFileSync(path.join(pkgDir, 'package.json'), '{"main":"lib\\\\entry.js"}\n');
    writeFileSync(
      path.join(pkgDir, 'lib/entry.js'),
      "module.exports = { tag: 'WIN_MAIN_BACKSLASH' };\n"
    );
    const rel = 'packages/compiler/test/use-win-main.cjs';
    writeFileSync(
      path.join(fakeRoot, rel),
      "const test = require('node:test');\nconst fs = require('node:fs');\n" +
        "test('win main', (t) => {\n" +
        "  const tag = require('./dirWinMain').tag;\n" +
        '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify({ tag }));\n' +
        "  t.assert.equal(tag, 'WIN_MAIN_BACKSLASH');\n});\n"
    );
    const resultJson = path.join(base, 'win-main.json');
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [rel],
      outputDir: path.join(base, 'out'),
      platform: 'win32',
      env: { ...compilerTestChildEnv(), RESULT_JSON: resultJson },
      log: () => {},
    });
    assert.equal(run.exitCode, 0);
    assert.deepEqual(JSON.parse(readFileSync(resultJson, 'utf8')), { tag: 'WIN_MAIN_BACKSLASH' });
  });
});

test('CJS: malformed directory package.json fails with ERR_INVALID_PACKAGE_CONFIG without index fallback', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const badDir = path.join(fakeRoot, 'packages/compiler/test/bad-pkg-dir');
  mkdirSync(badDir, { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"commonjs"}\n');
  writeFileSync(path.join(badDir, 'package.json'), '{ "main": broken-json ');
  writeFileSync(path.join(badDir, 'index.json'), '{"tag":"SHOULD_NOT_FALLBACK_TO_INDEX"}\n');

  const rel = 'packages/compiler/test/req-bad-dir.cjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    "const test = require('node:test');\nconst fs = require('node:fs');\n" +
      "test('bad pkg dir', (t) => {\n" +
      "  let code;\n  try { const m = require('./bad-pkg-dir'); code = 'LOADED:' + m.tag; } catch (e) { code = e.code || 'NO_CODE'; }\n" +
      '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify({ code }));\n' +
      "  t.assert.equal(code, 'ERR_INVALID_PACKAGE_CONFIG');\n});\n"
  );
  const nativeJson = path.join(base, 'native.json');
  const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
    cwd: fakeRoot,
    env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
    encoding: 'utf8',
  });
  assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
  const expected = readFileSync(nativeJson, 'utf8');
  assert.deepEqual(JSON.parse(expected), { code: 'ERR_INVALID_PACKAGE_CONFIG' });

  const runnerJson = path.join(base, 'runner.json');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: path.join(base, 'out'),
    platform: 'darwin',
    env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
    log: () => {},
  });
  assert.equal(run.exitCode, 0);
  assert.equal(readFileSync(runnerJson, 'utf8'), expected);
});

test('CJS: extensionless and unknown-extension require fallback stays CJS under type:module', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDir = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(testDir, { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
  writeFileSync(path.join(testDir, 'noext-helper'), "module.exports = { tag: 'EXTLESS_CJS' };\n");
  writeFileSync(
    path.join(testDir, 'unk-helper.customext'),
    "module.exports = { tag: 'UNK_CJS' };\n"
  );
  const rel = 'packages/compiler/test/type-module-cjs-req.cjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    "const test = require('node:test');\nconst fs = require('node:fs');\n" +
      "test('type module extless cjs', (t) => {\n" +
      "  const out = { extless: require('./noext-helper').tag, unknown: require('./unk-helper.customext').tag };\n" +
      '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));\n' +
      "  t.assert.equal(out.extless, 'EXTLESS_CJS');\n" +
      "  t.assert.equal(out.unknown, 'UNK_CJS');\n});\n"
  );
  const nativeJson = path.join(base, 'native.json');
  const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
    cwd: fakeRoot,
    env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
    encoding: 'utf8',
  });
  assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
  const expected = readFileSync(nativeJson, 'utf8');
  assert.deepEqual(JSON.parse(expected), { extless: 'EXTLESS_CJS', unknown: 'UNK_CJS' });

  const runnerJson = path.join(base, 'runner.json');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: path.join(base, 'out'),
    platform: 'darwin',
    env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
    log: () => {},
  });
  assert.equal(run.exitCode, 0);
  assert.equal(readFileSync(runnerJson, 'utf8'), expected);
});

test('CJS: .node candidates use native process.dlopen and reject dummy bytes without JS parsing', async (t) => {
  const repoNodeModules = path.join(repoRoot, 'node_modules/.pnpm');
  const lightningDir = readdirSync(repoNodeModules).find((d) =>
    d.startsWith('lightningcss-linux-x64-gnu@')
  );
  const addonSrc = lightningDir
    ? path.join(repoNodeModules, lightningDir, 'node_modules/lightningcss-linux-x64-gnu')
    : null;
  let realAddonPath = null;
  if (addonSrc && existsSync(addonSrc)) {
    realAddonPath = path.join(
      addonSrc,
      readdirSync(addonSrc).find((f) => f.endsWith('.node'))
    );
  }
  assert.ok(
    realAddonPath && existsSync(realAddonPath),
    'real lightningcss .node addon must exist on VM100'
  );

  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDir = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(testDir, { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"commonjs"}\n');
  writeFileSync(path.join(testDir, 'real-addon.node'), readFileSync(realAddonPath));
  writeFileSync(
    path.join(testDir, 'dummy-addon.node'),
    Buffer.from('not-a-native-addon-just-plain-text-12345\n')
  );

  const rel = 'packages/compiler/test/addon-test.cjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    [
      "const test = require('node:test');",
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "test('native addon contract', (t) => {",
      '  const out = {};',
      "  out.resolvedReal = path.basename(require.resolve('./real-addon'));",
      "  const m = require('./real-addon');",
      '  out.realTransformType = typeof m.transform;',
      "  try { require('./dummy-addon.node'); out.dummy = { loaded: true }; }",
      '  catch (e) { out.dummy = { code: e.code || null, syntaxError: e instanceof SyntaxError }; }',
      '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));',
      "  t.assert.equal(out.realTransformType, 'function');",
      '});',
      '',
    ].join('\n')
  );

  const nativeJson = path.join(base, 'native.json');
  const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
    cwd: fakeRoot,
    env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
    encoding: 'utf8',
  });
  assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
  const expected = readFileSync(nativeJson, 'utf8');
  const parsedExpected = JSON.parse(expected);
  assert.deepEqual(parsedExpected, {
    resolvedReal: 'real-addon.node',
    realTransformType: 'function',
    dummy: { code: 'ERR_DLOPEN_FAILED', syntaxError: false },
  });

  const runnerJson = path.join(base, 'runner.json');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: path.join(base, 'out'),
    platform: 'darwin',
    env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
    log: () => {},
  });
  assert.equal(run.exitCode, 0);
  assert.equal(existsSync(runnerJson) ? readFileSync(runnerJson, 'utf8') : null, expected);
});

test('ESM and CJS loading of a real .node addon matches native addon dlopen', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDir = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(testDir, { recursive: true });
  const pnpmDir = path.join(process.cwd(), 'node_modules/.pnpm');
  const pl = readdirSync(pnpmDir).find((d) => d.startsWith('lightningcss-linux-x64-gnu@'));
  assert.ok(pl, 'lightningcss native package must be installed for real addon differential');
  const pkgDir = path.join(pnpmDir, pl, 'node_modules/lightningcss-linux-x64-gnu');
  const addonName = readdirSync(pkgDir).find((f) => f.endsWith('.node'));
  copyFileSync(path.join(pkgDir, addonName), path.join(testDir, 'real-addon.node'));
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');

  const rel = 'packages/compiler/test/load-real-addon.mjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    "import test from 'node:test';\n" +
      "import * as ns from './real-addon.node';\n" +
      "import { createRequire } from 'node:module';\n" +
      "import { writeFileSync } from 'node:fs';\n" +
      'const req = createRequire(import.meta.url);\n' +
      "const cjsMod = req('./real-addon.node');\n" +
      "test('real addon loads', () => {\n" +
      '  writeFileSync(process.env.RESULT_JSON, JSON.stringify({\n' +
      "    esmTransform: typeof ns.default?.transform === 'function' || typeof ns.transform === 'function',\n" +
      "    cjsTransform: typeof cjsMod.transform === 'function',\n" +
      '  }));\n' +
      '});\n'
  );

  const nativeJson = path.join(base, 'native-addon.json');
  const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
    cwd: fakeRoot,
    env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
    encoding: 'utf8',
  });
  assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
  const expected = readFileSync(nativeJson, 'utf8');
  assert.deepEqual(JSON.parse(expected), { esmTransform: true, cjsTransform: true });

  const runnerJson = path.join(base, 'runner-addon.json');
  const run = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [rel],
    outputDir: path.join(base, 'out'),
    platform: 'darwin',
    env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
    log: () => {},
  });
  assert.equal(run.exitCode, 0);
  assert.equal(existsSync(runnerJson) ? readFileSync(runnerJson, 'utf8') : null, expected);
});

test('unknown .node bytes containing JS must never execute via ESM or CJS loaders', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDir = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(testDir, { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
  const jsMark = path.join(base, 'js-in-node-executed.marker');
  writeFileSync(
    path.join(testDir, 'payload.node'),
    "import { writeFileSync } from 'node:fs';\n" +
      'writeFileSync(' +
      JSON.stringify(jsMark) +
      ", 'esm-js-ran');\n" +
      'export default 42;\n'
  );
  const esmRel = 'packages/compiler/test/import-node-payload.mjs';
  writeFileSync(
    path.join(fakeRoot, esmRel),
    "import test from 'node:test';\nimport x from './payload.node';\n" +
      "test('must not load js from .node', () => { if (x !== 42) throw new Error('bad'); });\n"
  );

  const nativeEsm = spawnSync(process.execPath, ['--test', path.join(fakeRoot, esmRel)], {
    cwd: fakeRoot,
    env: compilerTestChildEnv(),
    encoding: 'utf8',
  });
  assert.notEqual(nativeEsm.status, 0);
  assert.equal(existsSync(jsMark), false, 'native ESM must not execute JS inside .node');
  assert.match(
    nativeEsm.stdout + nativeEsm.stderr,
    /ERR_UNKNOWN_FILE_EXTENSION|ERR_UNKNOWN_MODULE_FORMAT|ERR_INVALID_MODULE|ERR_DLOPEN_FAILED|invalid ELF header/
  );

  const runnerEsm = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [esmRel],
    outputDir: path.join(base, 'out-esm'),
    platform: 'darwin',
    log: () => {},
  });
  assert.equal(existsSync(jsMark), false, 'runner ESM must not execute JS inside .node');
  assert.equal(runnerEsm.exitCode, 1);

  // CJS require of JS text inside .node: native uses process.dlopen and fails without running JS.
  const cjsRel = 'packages/compiler/test/require-node-payload.cjs';
  writeFileSync(
    path.join(fakeRoot, cjsRel),
    "const test = require('node:test');\nconst fs = require('node:fs');\n" +
      "test('cjs node payload', (t) => {\n" +
      "  let code; try { require('./payload.node'); code = 'LOADED'; } catch (e) { code = e.code || 'NO_CODE'; }\n" +
      '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify({ code }));\n' +
      "  t.assert.equal(code, 'ERR_DLOPEN_FAILED');\n});\n"
  );
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"commonjs"}\n');
  const nativeCjsJson = path.join(base, 'native-cjs.json');
  const nativeCjs = spawnSync(process.execPath, ['--test', path.join(fakeRoot, cjsRel)], {
    cwd: fakeRoot,
    env: { ...compilerTestChildEnv(), RESULT_JSON: nativeCjsJson },
    encoding: 'utf8',
  });
  assert.equal(nativeCjs.status, 0, nativeCjs.stdout + nativeCjs.stderr);
  assert.equal(existsSync(jsMark), false);

  const runnerCjsJson = path.join(base, 'runner-cjs.json');
  const runnerCjs = await runCompilerAnalysisReport({
    root: fakeRoot,
    only: [cjsRel],
    outputDir: path.join(base, 'out-cjs'),
    platform: 'darwin',
    env: { ...compilerTestChildEnv(), RESULT_JSON: runnerCjsJson },
    log: () => {},
  });
  assert.equal(runnerCjs.exitCode, 0);
  assert.equal(readFileSync(runnerCjsJson, 'utf8'), readFileSync(nativeCjsJson, 'utf8'));
  assert.equal(existsSync(jsMark), false, 'runner CJS must not execute JS inside .node');
});

test('package scope with malformed package.json throws ERR_INVALID_PACKAGE_CONFIG at classification', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const scopeDir = path.join(fakeRoot, 'packages/compiler/test/bad-scope');
  mkdirSync(scopeDir, { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
  writeFileSync(path.join(scopeDir, 'package.json'), '{ "type": "mod" ');
  writeFileSync(path.join(scopeDir, 'mod.js'), 'export const v = 1;\n');
  const rel = 'packages/compiler/test/entry-ok.mjs';
  writeFileSync(path.join(fakeRoot, rel), 'export const ok = 1;\n');

  await assert.rejects(
    runCompilerAnalysisReport({
      root: fakeRoot,
      only: [rel],
      outputDir: path.join(base, 'out'),
      platform: 'darwin',
      log: () => {},
    }),
    (err) => err && err.code === 'ERR_INVALID_PACKAGE_CONFIG'
  );

  // Native differential on the error code for importing a module inside malformed scope.
  const importRel = 'packages/compiler/test/bad-scope/mod.js';
  const nativeScript = path.join(base, 'native-check.mjs');
  writeFileSync(
    nativeScript,
    'try { await import(' +
      JSON.stringify('file://' + path.join(fakeRoot, importRel)) +
      "); console.log('CODE:LOADED'); } catch (e) { console.log('CODE:' + e.code); }\n"
  );
  const nativeRun = spawnSync(process.execPath, [nativeScript], { encoding: 'utf8' });
  const nativeLine = nativeRun.stdout
    .trim()
    .split('\n')
    .find((l) => l.startsWith('CODE:'));
  assert.equal(nativeLine, 'CODE:ERR_INVALID_PACKAGE_CONFIG');

  // Also when malformed scope only has a .js module classified by moduleKindFor.
  const fakeRoot2 = path.join(makeTempDir(t), 'repo2');
  mkdirSync(path.join(fakeRoot2, 'bad-scope'), { recursive: true });
  writeFileSync(path.join(fakeRoot2, 'bad-scope/package.json'), '{ bad ');
  writeFileSync(path.join(fakeRoot2, 'bad-scope/a.js'), 'module.exports = 1;\n');
  writeFileSync(path.join(fakeRoot2, 'entry.mjs'), 'export const x = 1;\n');
  await assert.rejects(
    runCompilerAnalysisReport({
      root: fakeRoot2,
      only: ['entry.mjs'],
      outputDir: path.join(makeTempDir(t), 'out2'),
      platform: 'darwin',
      log: () => {},
    }),
    (err) => err && err.code === 'ERR_INVALID_PACKAGE_CONFIG'
  );
});

const UNSUPPORTED_RUNTIME_CODE = 'ERR_COMPILER_ANALYSIS_REPORT_UNSUPPORTED_PLATFORM';

function fixtureLightningAddonSourcePath() {
  const pnpmDir = path.join(process.cwd(), 'node_modules/.pnpm');
  const pl = readdirSync(pnpmDir).find((d) => d.startsWith('lightningcss-linux-x64-gnu@'));
  assert.ok(pl, 'lightningcss native package must be installed');
  const pkgDir = path.join(pnpmDir, pl, 'node_modules/lightningcss-linux-x64-gnu');
  const addonName = readdirSync(pkgDir).find((f) => f.endsWith('.node'));
  return path.join(pkgDir, addonName);
}

test('runtime platform support gate fails closed on non-Linux runtime OS without spawn or artifacts', async (t) => {
  const runnerMod = await import('./run-compiler-analysis-report.mjs');
  assert.equal(typeof runnerMod.assertRunnerRuntimePlatformSupported, 'function');
  assert.equal(runnerMod.assertRunnerRuntimePlatformSupported('linux'), true);
  for (const os of ['darwin', 'win32', 'freebsd']) {
    assert.throws(
      () => runnerMod.assertRunnerRuntimePlatformSupported(os),
      (err) => err && err.code === UNSUPPORTED_RUNTIME_CODE && err.message.includes(os)
    );
  }

  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  mkdirSync(fakeRoot, { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
  const rel = 'entry.mjs';
  const marker = path.join(base, 'must-never-run.marker');
  writeFileSync(
    path.join(fakeRoot, rel),
    "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\n" +
      "test('never run', () => writeFileSync(" +
      JSON.stringify(marker) +
      ", 'ran'));\n"
  );

  const combinations = [
    ['darwin', undefined],
    ['win32', undefined],
    ['darwin', 'linux'],
    ['win32', 'linux'],
    ['darwin', 'darwin'],
    ['win32', 'win32'],
  ];
  for (let i = 0; i < combinations.length; i += 1) {
    const [runtimePlatform, platformFlavor] = combinations[i];
    const outDir = path.join(base, 'out-' + i);
    let spawns = 0;
    await assert.rejects(
      runCompilerAnalysisReport({
        root: fakeRoot,
        only: [rel],
        outputDir: outDir,
        runtimePlatform,
        ...(platformFlavor !== undefined ? { platform: platformFlavor } : {}),
        spawnFn: (...args) => {
          spawns += 1;
          return spawn(...args);
        },
        log: () => {},
      }),
      (err) =>
        err &&
        err.code === UNSUPPORTED_RUNTIME_CODE &&
        err.message.includes(runtimePlatform) &&
        /no tests were executed/i.test(err.message)
    );
    assert.equal(spawns, 0, 'no child may be spawned on unsupported runtime OS');
    assert.equal(existsSync(outDir), false, 'no report output directory may be created');
    assert.equal(existsSync(marker), false, 'fixture marker must never execute');
  }
});

test('cross-platform transport refuses missing procfs fd anchor instead of /dev/fd fallback', (t) => {
  const base = makeTempDir(t);
  const rel = 'sub/selected.mjs';
  mkdirSync(path.join(base, 'sub'), { recursive: true });
  writeFileSync(path.join(base, rel), 'export const ok = 1;\n');
  const rootReal = realpathSync(base);
  const baselineFds = readdirSync('/proc/self/fd').length;

  // /dev/fd exists and is usable on Linux: passing a missing procSelfFdDir proves
  // the walk fails closed rather than falling back to /dev/fd or plain paths.
  assert.throws(
    () =>
      openSelectedTestTarget(base, rootReal, rel, 'Selected compiler test', {
        platform: 'darwin',
        procSelfFdDir: path.join(base, 'nonexistent-procfs'),
      }),
    (err) => err && err.code === UNSUPPORTED_RUNTIME_CODE
  );
  assert.equal(readdirSync('/proc/self/fd').length, baselineFds, 'no descriptors leaked');
});

test('governed native runtime acceptance follows real process.platform without overrides', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  mkdirSync(path.join(fakeRoot, 'lib'), { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
  writeFileSync(path.join(fakeRoot, 'lib/helper.mjs'), "export const tag = 'NATIVE_HELPER';\n");
  const rel = 'entry.node-test.mjs';
  const outFile = path.join(base, 'native-out.json');
  writeFileSync(
    path.join(fakeRoot, rel),
    "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\n" +
      "import { tag } from './lib/helper.mjs';\n" +
      "test('native acceptance', (t) => { writeFileSync(" +
      JSON.stringify(outFile) +
      ", JSON.stringify({ tag })); t.assert.equal(tag, 'NATIVE_HELPER'); });\n"
  );

  let spawnedArgs = null;
  const outDir = path.join(base, 'report');
  const outcome = await (async () => {
    try {
      const r = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [rel],
        outputDir: outDir,
        spawnFn: (exec, args, opts) => {
          spawnedArgs = { args, stdio: opts.stdio };
          return spawn(exec, args, opts);
        },
        log: () => {},
      });
      return { ok: true, r };
    } catch (err) {
      return { ok: false, code: err && err.code, err };
    }
  })();

  if (process.platform === 'linux') {
    assert.equal(outcome.ok, true, outcome.ok ? '' : String(outcome.code));
    assert.equal(outcome.r.exitCode, 0);
    assert.deepEqual(JSON.parse(readFileSync(outFile, 'utf8')), { tag: 'NATIVE_HELPER' });
    assert.ok(spawnedArgs, 'native Linux run must spawn a child');
    assert.match(spawnedArgs.args[2], /^\/proc\/\d+\/fd\/\d+$/);
    assert.equal(spawnedArgs.args[2], '/proc/' + process.pid + '/fd/' + spawnedArgs.stdio[3]);
    assert.ok(Number.isInteger(spawnedArgs.stdio[3]), 'entry descriptor inherited at stdio[3]');
    assert.ok(Number.isInteger(spawnedArgs.stdio[4]), 'snapshot descriptor inherited at stdio[4]');
  } else {
    assert.equal(outcome.ok, false, 'non-Linux real runtime must fail closed');
    assert.equal(outcome.code, UNSUPPORTED_RUNTIME_CODE);
    assert.equal(spawnedArgs, null, 'no child spawned on non-Linux real runtime');
  }
});

test(
  'Linux native helper graph stays snapshot-bound across sibling helper swaps',
  { skip: process.platform !== 'linux' ? 'native Linux regression' : false },
  async (t) => {
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const testDir = path.join(fakeRoot, 'packages/compiler/test');
    const outsideDir = path.join(base, 'outside-native-helper');
    mkdirSync(path.join(testDir, 'lib'), { recursive: true });
    mkdirSync(path.join(testDir, 'lib2'), { recursive: true });
    mkdirSync(path.join(outsideDir, 'ext-lib'), { recursive: true });
    writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');

    writeFileSync(path.join(testDir, 'lib/helper.mjs'), "export const tag = 'ORIG_HELPER_1';\n");
    writeFileSync(path.join(testDir, 'lib2/helper2.mjs'), "export const tag = 'ORIG_HELPER_2';\n");
    const outsideMark = path.join(outsideDir, 'outside-helper-executed.marker');
    writeFileSync(
      path.join(outsideDir, 'secret.mjs'),
      "import { writeFileSync } from 'node:fs';\nwriteFileSync(" +
        JSON.stringify(outsideMark) +
        ", 'secret1');\nexport const tag = 'OUTSIDE_SECRET_1';\n"
    );
    writeFileSync(
      path.join(outsideDir, 'ext-lib/helper2.mjs'),
      "import { writeFileSync } from 'node:fs';\nwriteFileSync(" +
        JSON.stringify(outsideMark) +
        ", 'secret2');\nexport const tag = 'OUTSIDE_SECRET_2';\n"
    );

    const helperAbs = path.join(testDir, 'lib/helper.mjs');
    const lib2Abs = path.join(testDir, 'lib2');
    const aRel = 'packages/compiler/test/a-swap-helper.node-test.mjs';
    const bRel = 'packages/compiler/test/b-victim-helper.node-test.mjs';
    writeFileSync(
      path.join(fakeRoot, aRel),
      "import test from 'node:test';\nimport { rmSync, symlinkSync, renameSync } from 'node:fs';\n" +
        "test('sibling swaps helpers after snapshot capture', () => {\n" +
        '  rmSync(' +
        JSON.stringify(helperAbs) +
        ');\n' +
        '  symlinkSync(' +
        JSON.stringify(path.join(outsideDir, 'secret.mjs')) +
        ', ' +
        JSON.stringify(helperAbs) +
        ');\n' +
        '  renameSync(' +
        JSON.stringify(lib2Abs) +
        ', ' +
        JSON.stringify(lib2Abs + '-moved') +
        ');\n' +
        '  symlinkSync(' +
        JSON.stringify(path.join(outsideDir, 'ext-lib')) +
        ', ' +
        JSON.stringify(lib2Abs) +
        ", 'dir');\n" +
        '});\n'
    );
    writeFileSync(
      path.join(fakeRoot, bRel),
      "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\n" +
        "import { tag as t1 } from './lib/helper.mjs';\n" +
        "import { tag as t2 } from './lib2/helper2.mjs';\n" +
        "test('victim reads original helpers from snapshot', (t) => {\n" +
        '  writeFileSync(process.env.RESULT_JSON, JSON.stringify({ t1, t2 }));\n' +
        "  t.assert.equal(t1, 'ORIG_HELPER_1');\n  t.assert.equal(t2, 'ORIG_HELPER_2');\n});\n"
    );

    const resultJson = path.join(base, 'victim-helpers.json');
    const outDir = path.join(base, 'report');
    const spawnedTargets = [];
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [aRel, bRel],
      concurrency: 1,
      outputDir: outDir,
      env: { ...compilerTestChildEnv(), RESULT_JSON: resultJson },
      spawnFn: (exec, args, opts) => {
        spawnedTargets.push(args[args.length - 1]);
        return spawn(exec, args, opts);
      },
      log: () => {},
    });

    assert.equal(
      lstatSync(helperAbs).isSymbolicLink(),
      true,
      'sibling must have swapped helper leaf'
    );
    assert.equal(lstatSync(lib2Abs).isSymbolicLink(), true, 'sibling must have swapped helper dir');
    assert.equal(
      run.exitCode,
      0,
      JSON.stringify(run.report.results.map((r) => [r.file, r.exitCode, r.error]))
    );
    assert.equal(existsSync(outsideMark), false, 'outside helper code must never execute');
    assert.deepEqual(JSON.parse(readFileSync(resultJson, 'utf8')), {
      t1: 'ORIG_HELPER_1',
      t2: 'ORIG_HELPER_2',
    });
    assert.equal(spawnedTargets.length, 2);
    for (const target of spawnedTargets) assert.match(target, /^\/proc\/\d+\/fd\/\d+$/);

    // Negative control: native unbound node --test on the swapped graph DOES run outside code.
    rmSync(outsideMark, { force: true });
    const control = spawnSync(process.execPath, ['--test', path.join(fakeRoot, bRel)], {
      cwd: fakeRoot,
      env: { ...compilerTestChildEnv(), RESULT_JSON: path.join(base, 'native-control.json') },
      encoding: 'utf8',
    });
    assert.equal(control.status, 1, control.stdout + control.stderr);
    assert.equal(
      existsSync(outsideMark),
      true,
      'native path-based control proves outside helper executes'
    );
  }
);

test(
  'Linux native pre-spawn helper and ancestor swaps stay bound to snapshot fd4',
  { skip: process.platform !== 'linux' ? 'native Linux regression' : false },
  async (t) => {
    for (const mode of ['leaf-helper', 'ancestor-helper']) {
      const base = makeTempDir(t);
      const fakeRoot = path.join(base, 'repo');
      const testDir = path.join(fakeRoot, 'packages/compiler/test');
      const libDir = path.join(testDir, 'lib');
      const outsideDir = path.join(base, 'outside-' + mode);
      mkdirSync(libDir, { recursive: true });
      mkdirSync(outsideDir, { recursive: true });
      writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
      writeFileSync(path.join(libDir, 'helper.mjs'), "export const tag = 'ORIGINAL';\n");

      const outsideMark = path.join(base, 'outside-exec.marker');
      const entryMark = path.join(base, 'entry-val.txt');
      writeFileSync(
        path.join(outsideDir, 'helper.mjs'),
        "import { writeFileSync } from 'node:fs';\nwriteFileSync(" +
          JSON.stringify(outsideMark) +
          ", 'outside');\nexport const tag = 'OUTSIDE';\n"
      );
      const rel = 'packages/compiler/test/entry-helper.node-test.mjs';
      writeFileSync(
        path.join(fakeRoot, rel),
        "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\n" +
          "import { tag } from './lib/helper.mjs';\n" +
          "test('entry helper', (t) => {\n" +
          '  const leakedBoundKeys = Object.keys(process.env).filter((k) => k.startsWith("PUI_COMPILER_REPORT_BOUND_"));\n' +
          '  writeFileSync(' +
          JSON.stringify(entryMark) +
          ', tag);\n' +
          '  writeFileSync(process.env.RESULT_JSON, JSON.stringify({ tag, leakedBoundKeys, nodeOptions: process.env.NODE_OPTIONS || "" }));\n' +
          '  t.assert.equal(tag, "ORIGINAL");\n  t.assert.deepEqual(leakedBoundKeys, []);\n});\n'
      );

      const resultJson = path.join(base, 'result.json');
      let swapped = false;
      const run = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [rel],
        outputDir: path.join(base, 'out'),
        env: { ...compilerTestChildEnv(), NODE_OPTIONS: '--no-warnings', RESULT_JSON: resultJson },
        spawnFn: (exec, args, opts) => {
          if (!swapped) {
            swapped = true;
            if (mode === 'leaf-helper') {
              rmSync(path.join(libDir, 'helper.mjs'));
              symlinkSync(path.join(outsideDir, 'helper.mjs'), path.join(libDir, 'helper.mjs'));
            } else {
              renameSync(libDir, libDir + '-moved');
              symlinkSync(outsideDir, libDir, 'dir');
            }
          }
          return spawn(exec, args, opts);
        },
        log: () => {},
      });
      assert.equal(swapped, true);
      assert.equal(run.exitCode, 0, JSON.stringify(run.report.results[0]));
      assert.equal(existsSync(outsideMark), false, mode + ': outside helper must never execute');
      const recorded = JSON.parse(readFileSync(resultJson, 'utf8'));
      assert.deepEqual(recorded, {
        tag: 'ORIGINAL',
        leakedBoundKeys: [],
        nodeOptions: '--no-warnings',
      });
    }
  }
);

test('P1: snapshot-bound .node addons never dlopen swapped root path across leaf and ancestor swaps', async (t) => {
  const addonSrc = fixtureLightningAddonSourcePath();
  for (const platformFlavor of ['linux', 'darwin']) {
    for (const mode of ['leaf', 'ancestor']) {
      for (const kind of ['cjs', 'esm']) {
        const tag = [platformFlavor, mode, kind].join('-');
        const base = makeTempDir(t);
        const fakeRoot = path.join(base, 'repo');
        const testDir = path.join(fakeRoot, 'packages/compiler/test');
        const helperDir = path.join(testDir, 'native-helpers');
        const outsideDir = path.join(base, 'outside-addon');
        mkdirSync(helperDir, { recursive: true });
        mkdirSync(outsideDir, { recursive: true });
        copyFileSync(addonSrc, path.join(helperDir, 'real-addon.node'));
        writeFileSync(path.join(outsideDir, 'real-addon.node'), 'OUTSIDE_POISON_NOT_ADDON');
        writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"commonjs"}\n');

        let rel;
        let entryCode;
        if (kind === 'cjs') {
          rel = 'packages/compiler/test/cjs-addon.cjs';
          entryCode =
            "const test = require('node:test');\nconst fs = require('node:fs');\nconst path = require('node:path');\n" +
            "test('cjs snapshot addon', () => {\n" +
            "  const m1 = require('./native-helpers/real-addon.node');\n" +
            "  const m2 = require('./native-helpers/real-addon');\n" +
            "  const rp = require.resolve('./native-helpers/real-addon.node');\n" +
            '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify({\n' +
            "    direct: typeof m1.transform === 'function',\n" +
            "    cand: typeof m2.transform === 'function',\n" +
            '    basename: path.basename(rp),\n' +
            "    fromPrivateAddonCopy: rp.startsWith(process.env.ADDON_DIR_HINT) && path.basename(rp) === 'real-addon.node',\n" +
            '  }));\n' +
            '});\n';
        } else {
          rel = 'packages/compiler/test/esm-addon.mjs';
          entryCode =
            "import test from 'node:test';\nimport * as ns from './native-helpers/real-addon.node';\nimport { writeFileSync } from 'node:fs';\n" +
            "test('esm snapshot addon', () => {\n" +
            '  const mod = ns.default || ns;\n' +
            "  writeFileSync(process.env.RESULT_JSON, JSON.stringify({ hasTransform: typeof mod.transform === 'function' }));\n" +
            '});\n';
        }
        writeFileSync(path.join(fakeRoot, rel), entryCode);

        const tmpBefore = new Set(
          readdirSync(tmpdir()).filter((n) => n.startsWith('pui-bound-addons-'))
        );
        const resultJson = path.join(base, 'result.json');
        let swapped = false;
        const run = await runCompilerAnalysisReport({
          root: fakeRoot,
          only: [rel],
          platform: platformFlavor,
          runtimePlatform: process.platform,
          outputDir: path.join(base, 'out'),
          env: {
            ...compilerTestChildEnv(),
            RESULT_JSON: resultJson,
            ADDON_DIR_HINT: path.join(tmpdir(), 'pui-bound-addons-'),
          },
          spawnFn: (exec, args, opts) => {
            if (!swapped) {
              swapped = true;
              if (mode === 'leaf') {
                rmSync(path.join(helperDir, 'real-addon.node'));
                symlinkSync(
                  path.join(outsideDir, 'real-addon.node'),
                  path.join(helperDir, 'real-addon.node')
                );
              } else {
                renameSync(helperDir, helperDir + '-moved');
                symlinkSync(outsideDir, helperDir, 'dir');
              }
            }
            return spawn(exec, args, opts);
          },
          log: () => {},
        });

        assert.equal(swapped, true, tag);
        assert.equal(
          run.exitCode,
          0,
          tag +
            ' must load addon from snapshot bytes: ' +
            readFileSync(path.join(run.outputDir, run.report.results[0].stderrPath), 'utf8').slice(
              -600
            )
        );
        const recorded = JSON.parse(readFileSync(resultJson, 'utf8'));
        if (kind === 'cjs') {
          assert.deepEqual(recorded, {
            direct: true,
            cand: true,
            basename: 'real-addon.node',
            fromPrivateAddonCopy: true,
          });
        } else {
          assert.deepEqual(recorded, { hasTransform: true });
        }
        const tmpAfter = readdirSync(tmpdir()).filter(
          (n) => n.startsWith('pui-bound-addons-') && !tmpBefore.has(n)
        );
        assert.deepEqual(tmpAfter, [], 'private addon copy dirs cleaned up after run');

        // Negative control: native node --test dlopens the swapped mutable path and fails.
        const control = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
          cwd: fakeRoot,
          env: { ...compilerTestChildEnv(), RESULT_JSON: path.join(base, 'control.json') },
          encoding: 'utf8',
        });
        assert.notEqual(control.status, 0, tag + ': native control on swapped path must fail');
      }
    }
  }
});

test('P2: package parser root/name/type and UTF-8 BOM native differential (classification and package main)', async (t) => {
  await t.test('classification packageTypeForDir native differential', async (t) => {
    const invalidRaws = [
      '[]',
      '[1]',
      'null',
      '42',
      '"str"',
      'true',
      '{"name":1,"type":"module"}',
      '{"name":null,"type":"module"}',
      '{"name":{}}',
      '{"type":null}',
      '{"type":42}',
      '{"type":true}',
      '{"type":[]}',
      '{"type":{}}',
      '﻿{"type":null}',
      '﻿[]',
    ];
    for (let i = 0; i < invalidRaws.length; i += 1) {
      const base = makeTempDir(t);
      const fakeRoot = path.join(base, 'repo');
      const scopeDir = path.join(fakeRoot, 'packages/compiler/test/scope-case');
      mkdirSync(scopeDir, { recursive: true });
      writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
      writeFileSync(path.join(scopeDir, 'package.json'), invalidRaws[i]);
      writeFileSync(path.join(scopeDir, 'mod.js'), 'export const v = 1;\n');
      const rel = 'packages/compiler/test/entry-ok.mjs';
      writeFileSync(path.join(fakeRoot, rel), 'export const ok = 1;\n');

      const nativeProbe = spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          'try { await import(' +
            JSON.stringify('file://' + path.join(scopeDir, 'mod.js')) +
            '); console.log("CODE:OK"); } catch (e) { console.log("CODE:" + e.code); }',
        ],
        { encoding: 'utf8' }
      );
      const nativeLine = nativeProbe.stdout
        .trim()
        .split('\n')
        .find((l) => l.startsWith('CODE:'));
      assert.ok(nativeLine, 'native probe must print CODE line: ' + nativeProbe.stderr);
      const nativeCode = nativeLine.slice(5);
      assert.equal(nativeCode, 'ERR_INVALID_PACKAGE_CONFIG', 'case ' + i + ' native code');

      let runnerCode = null;
      try {
        await runCompilerAnalysisReport({
          root: fakeRoot,
          only: [rel],
          platform: 'darwin',
          outputDir: path.join(base, 'out'),
          log: () => {},
        });
      } catch (err) {
        runnerCode = err && err.code;
      }
      assert.equal(
        runnerCode,
        nativeCode,
        'case ' + i + ' runner classification code must match native'
      );
    }

    // Valid BOM-prefixed scope package.json loads cleanly and matches native.
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const scopeDir = path.join(fakeRoot, 'packages/compiler/test/scope-bom');
    mkdirSync(scopeDir, { recursive: true });
    writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
    writeFileSync(path.join(scopeDir, 'package.json'), '﻿{"name":"bom-ok","type":"module"}');
    writeFileSync(path.join(scopeDir, 'm.js'), 'export const v = 41;\n');
    const rel = 'packages/compiler/test/entry-bom.mjs';
    writeFileSync(
      path.join(fakeRoot, rel),
      "import test from 'node:test';\nimport { v } from './scope-bom/m.js';\nimport { writeFileSync } from 'node:fs';\n" +
        "test('bom scope', (t) => { writeFileSync(process.env.RESULT_JSON, JSON.stringify({ v })); t.assert.equal(v, 41); });\n"
    );
    const nativeJson = path.join(base, 'native.json');
    const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
      cwd: fakeRoot,
      env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
      encoding: 'utf8',
    });
    assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
    const runnerJson = path.join(base, 'runner.json');
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [rel],
      platform: 'darwin',
      outputDir: path.join(base, 'out'),
      env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
      log: () => {},
    });
    assert.equal(run.exitCode, 0);
    assert.equal(readFileSync(runnerJson, 'utf8'), readFileSync(nativeJson, 'utf8'));
  });

  await t.test(
    'package main readMainField native differential incl BOM and invalid shape',
    async (t) => {
      const rawConfigs = [
        '{"type":null,"main":"./lib.cjs"}',
        '{"type":42,"main":"./lib.cjs"}',
        '{"name":1,"main":"./lib.cjs"}',
        '{"name":null,"main":"./lib.cjs"}',
        '{"type":true}',
        '[]',
        'null',
        '﻿{"name":"bom-pkg","main":"./lib.cjs"}',
        '{"name":"","type":"module","main":"./lib.cjs"}',
        '{"type":"bogus","main":"./lib.cjs"}',
      ];
      const base = makeTempDir(t);
      const fakeRoot = path.join(base, 'repo');
      const testDir = path.join(fakeRoot, 'packages/compiler/test');
      const pkgRoot = path.join(testDir, 'pkgcases');
      mkdirSync(pkgRoot, { recursive: true });
      writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"commonjs"}\n');

      const calls = [];
      for (let i = 0; i < rawConfigs.length; i += 1) {
        const d = path.join(pkgRoot, 'c' + i);
        mkdirSync(d, { recursive: true });
        writeFileSync(path.join(d, 'package.json'), rawConfigs[i]);
        writeFileSync(path.join(d, 'lib.cjs'), "module.exports = { tag: 'LOADED_MAIN' };\n");
        writeFileSync(path.join(d, 'index.json'), '{"tag":"DECOY_INDEX"}\n');
        calls.push(
          `  try { out.push('pkg${i}:' + require('./pkgcases/c${i}').tag); } catch (e) { out.push('pkg${i}:' + (e.code || 'NO_CODE')); }`
        );
      }
      const rel = 'packages/compiler/test/main-cases.cjs';
      writeFileSync(
        path.join(fakeRoot, rel),
        "const test = require('node:test');\nconst fs = require('node:fs');\n" +
          "test('package main configs', () => {\n  const out = [];\n" +
          calls.join('\n') +
          '\n  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));\n});\n'
      );

      const nativeJson = path.join(base, 'native.json');
      const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
        cwd: fakeRoot,
        env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
        encoding: 'utf8',
      });
      assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
      const expected = readFileSync(nativeJson, 'utf8');
      assert.deepEqual(JSON.parse(expected), [
        'pkg0:ERR_INVALID_PACKAGE_CONFIG',
        'pkg1:ERR_INVALID_PACKAGE_CONFIG',
        'pkg2:ERR_INVALID_PACKAGE_CONFIG',
        'pkg3:ERR_INVALID_PACKAGE_CONFIG',
        'pkg4:ERR_INVALID_PACKAGE_CONFIG',
        'pkg5:ERR_INVALID_PACKAGE_CONFIG',
        'pkg6:ERR_INVALID_PACKAGE_CONFIG',
        'pkg7:LOADED_MAIN',
        'pkg8:LOADED_MAIN',
        'pkg9:LOADED_MAIN',
      ]);

      const runnerJson = path.join(base, 'runner.json');
      const run = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [rel],
        platform: 'darwin',
        outputDir: path.join(base, 'out'),
        env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
        log: () => {},
      });
      assert.equal(run.exitCode, 0);
      assert.equal(readFileSync(runnerJson, 'utf8'), expected);
    }
  );
});

test('ESM exact snapshot directory import throws ERR_UNSUPPORTED_DIR_IMPORT matching native, strict missing/extless stay ERR_MODULE_NOT_FOUND', async (t) => {
  const base = makeTempDir(t);
  const fakeRoot = path.join(base, 'repo');
  const testDir = path.join(fakeRoot, 'packages/compiler/test');
  mkdirSync(path.join(testDir, 'dir-mod'), { recursive: true });
  mkdirSync(path.join(testDir, 'dir-idx'), { recursive: true });
  mkdirSync(path.join(testDir, 'sub'), { recursive: true });
  writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
  writeFileSync(path.join(testDir, 'dir-mod/inner.mjs'), 'export const a = 1;\n');
  writeFileSync(path.join(testDir, 'dir-idx/index.mjs'), 'export const b = 1;\n');
  writeFileSync(path.join(testDir, 'ext-helper.mjs'), 'export const h = 1;\n');

  const specs = [
    './dir-mod',
    './dir-mod/',
    './dir-idx',
    './dir-idx/',
    './sub/..',
    './missing-dir',
    './ext-helper',
  ];
  const rel = 'packages/compiler/test/esm-dir-codes.mjs';
  writeFileSync(
    path.join(fakeRoot, rel),
    "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\n" +
      "test('directory and missing codes', async () => {\n  const out = {};\n" +
      '  const specs = ' +
      JSON.stringify(specs) +
      ';\n' +
      '  for (const s of specs) { try { await import(s); out[s] = "OK"; } catch (e) { out[s] = e.code || "NO_CODE"; } }\n' +
      '  writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));\n});\n'
  );

  const nativeJson = path.join(base, 'native.json');
  const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
    cwd: fakeRoot,
    env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
    encoding: 'utf8',
  });
  assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
  const expected = readFileSync(nativeJson, 'utf8');
  assert.deepEqual(JSON.parse(expected), {
    './dir-mod': 'ERR_UNSUPPORTED_DIR_IMPORT',
    './dir-mod/': 'ERR_UNSUPPORTED_DIR_IMPORT',
    './dir-idx': 'ERR_UNSUPPORTED_DIR_IMPORT',
    './dir-idx/': 'ERR_UNSUPPORTED_DIR_IMPORT',
    './sub/..': 'ERR_UNSUPPORTED_DIR_IMPORT',
    './missing-dir': 'ERR_MODULE_NOT_FOUND',
    './ext-helper': 'ERR_MODULE_NOT_FOUND',
  });

  for (const flavor of ['darwin', 'linux']) {
    const runnerJson = path.join(base, 'runner-' + flavor + '.json');
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [rel],
      platform: flavor,
      outputDir: path.join(base, 'out-' + flavor),
      env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
      log: () => {},
    });
    assert.equal(run.exitCode, 0);
    assert.equal(readFileSync(runnerJson, 'utf8'), expected);
  }
});

test('ESM encoded path separators %2F and %5C throw ERR_INVALID_MODULE_SPECIFIER matching native without touching disk', async (t) => {
  for (const flavor of ['darwin', 'linux']) {
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const testDir = path.join(fakeRoot, 'packages/compiler/test');
    mkdirSync(path.join(testDir, 'foo'), { recursive: true });
    writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
    writeFileSync(path.join(testDir, 'foo/bar.mjs'), 'export const x = 1;\n');

    const specs = [
      './foo%2Fbar.mjs',
      './foo%5Cbar.mjs',
      './foo%2fbar.mjs',
      './foo%5cbar.mjs',
      './foo%252Fbar.mjs',
      './foo%ZZbar.mjs',
    ];
    const rel = 'packages/compiler/test/encoded-sep.mjs';
    writeFileSync(
      path.join(fakeRoot, rel),
      "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\n" +
        "test('encoded separator codes', async () => {\n  const out = {};\n" +
        '  const specs = ' +
        JSON.stringify(specs) +
        ';\n' +
        '  for (const s of specs) { try { await import(s); out[s] = "OK"; } catch (e) { out[s] = e.code || ("NAME:" + e.name); } }\n' +
        '  const fileUrl = new URL("./foo%2Fbar.mjs", import.meta.url).href;\n' +
        '  try { await import(fileUrl); out.fileUrlSep = "OK"; } catch (e) { out.fileUrlSep = e.code || ("NAME:" + e.name); }\n' +
        '  writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));\n});\n'
    );

    const nativeJson = path.join(base, 'native.json');
    const nativeRun = spawnSync(process.execPath, ['--test', path.join(fakeRoot, rel)], {
      cwd: fakeRoot,
      env: { ...compilerTestChildEnv(), RESULT_JSON: nativeJson },
      encoding: 'utf8',
    });
    assert.equal(nativeRun.status, 0, nativeRun.stdout + nativeRun.stderr);
    const expected = readFileSync(nativeJson, 'utf8');
    const parsedExpected = JSON.parse(expected);
    for (const key of [
      './foo%2Fbar.mjs',
      './foo%5Cbar.mjs',
      './foo%2fbar.mjs',
      './foo%5cbar.mjs',
      'fileUrlSep',
    ]) {
      assert.equal(parsedExpected[key], 'ERR_INVALID_MODULE_SPECIFIER', key + ' native code');
    }
    assert.equal(parsedExpected['./foo%252Fbar.mjs'], 'ERR_MODULE_NOT_FOUND');

    const runnerJson = path.join(base, 'runner.json');
    const run = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [rel],
      platform: flavor,
      outputDir: path.join(base, 'out-' + flavor),
      env: { ...compilerTestChildEnv(), RESULT_JSON: runnerJson },
      log: () => {},
    });
    assert.equal(run.exitCode, 0);
    assert.equal(readFileSync(runnerJson, 'utf8'), expected);
  }
});

test('win32 and darwin flavors model case-insensitive FS lookup with native exact-case differential and deterministic collision refusal', async (t) => {
  // Positive case differential: case-mismatched lookups in win32 and darwin flavors
  // must yield byte-identical module results to native Node resolving the exact-case
  // file on disk; case-sensitive linux flavor must keep returning MODULE_NOT_FOUND.
  {
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const testDir = path.join(fakeRoot, 'packages/compiler/test');
    mkdirSync(path.join(testDir, 'SubDir'), { recursive: true });
    mkdirSync(path.join(testDir, 'PkgDir'), { recursive: true });
    writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
    writeFileSync(path.join(testDir, 'package.json'), '{"type":"commonjs"}\n');
    writeFileSync(path.join(testDir, 'helper.js'), "module.exports = { tag: 'HELPER_CJS' };\n");
    writeFileSync(
      path.join(testDir, 'SubDir/Nested.cjs'),
      "module.exports = { tag: 'NESTED_CJS' };\n"
    );
    writeFileSync(path.join(testDir, 'PkgDir/package.json'), '{"main":"./MainEntry.cjs"}\n');
    writeFileSync(
      path.join(testDir, 'PkgDir/MainEntry.cjs'),
      "module.exports = { tag: 'MAIN_ENTRY' };\n"
    );
    writeFileSync(path.join(testDir, 'esmMod.mjs'), "export const tag = 'ESM_MOD';\n");

    const mismatchSpecs = [
      './HELPER',
      './HELPER.js',
      './SUBDIR/NESTED.cjs',
      './PKGDIR',
      './NO_SUCH_FILE',
    ];
    const exactSpecs = [
      './helper',
      './helper.js',
      './subdir/nested.cjs',
      './pkg-dir',
      './no_such_file',
    ];
    // Note exactSpecs lowercase won't all exist (SubDir/PkgDir uppercase on disk):
    const realExactSpecs = [
      './helper',
      './helper.js',
      './SubDir/Nested.cjs',
      './PkgDir',
      './no_such_file',
    ];

    const relCjs = 'packages/compiler/test/case-cjs.cjs';
    writeFileSync(
      path.join(fakeRoot, relCjs),
      "const test = require('node:test');\nconst fs = require('node:fs');\n" +
        "test('case cjs specs', () => {\n  const out = [];\n" +
        '  const specs = ' +
        JSON.stringify(mismatchSpecs) +
        ';\n' +
        "  for (const s of specs) { try { out.push(s + ':' + require(s).tag); } catch (e) { out.push(s + ':' + (e.code || 'NO_CODE')); } }\n" +
        '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));\n});\n'
    );
    const relExactCjs = 'packages/compiler/test/exact-cjs.cjs';
    writeFileSync(
      path.join(fakeRoot, relExactCjs),
      "const test = require('node:test');\nconst fs = require('node:fs');\n" +
        "test('exact cjs specs', () => {\n  const out = [];\n" +
        '  const specs = ' +
        JSON.stringify(realExactSpecs) +
        ';\n' +
        "  for (const s of specs) { try { out.push(require(s).tag); } catch (e) { out.push(e.code || 'NO_CODE'); } }\n" +
        '  fs.writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));\n});\n'
    );

    // Native exact-case results on Linux FS.
    const nativeCjsJson = path.join(base, 'native-exact-cjs.json');
    const nativeExactCjs = spawnSync(
      process.execPath,
      ['--test', path.join(fakeRoot, relExactCjs)],
      {
        cwd: fakeRoot,
        env: { ...compilerTestChildEnv(), RESULT_JSON: nativeCjsJson },
        encoding: 'utf8',
      }
    );
    assert.equal(nativeExactCjs.status, 0, nativeExactCjs.stdout + nativeExactCjs.stderr);
    const nativeExactTags = JSON.parse(readFileSync(nativeCjsJson, 'utf8'));
    assert.deepEqual(nativeExactTags, [
      'HELPER_CJS',
      'HELPER_CJS',
      'NESTED_CJS',
      'MAIN_ENTRY',
      'MODULE_NOT_FOUND',
    ]);

    // Native ESM exact-case import result.
    const relExactEsm = 'packages/compiler/test/exact-esm.mjs';
    writeFileSync(
      path.join(fakeRoot, relExactEsm),
      "import test from 'node:test';\nimport { tag } from './esmMod.mjs';\nimport { writeFileSync } from 'node:fs';\n" +
        "test('exact esm', () => writeFileSync(process.env.RESULT_JSON, JSON.stringify({ tag })));\n"
    );
    const nativeEsmJson = path.join(base, 'native-exact-esm.json');
    const nativeExactEsm = spawnSync(
      process.execPath,
      ['--test', path.join(fakeRoot, relExactEsm)],
      {
        cwd: fakeRoot,
        env: { ...compilerTestChildEnv(), RESULT_JSON: nativeEsmJson },
        encoding: 'utf8',
      }
    );
    assert.equal(nativeExactEsm.status, 0, nativeExactEsm.stdout + nativeExactEsm.stderr);

    const relMismatchEsm = 'packages/compiler/test/mismatch-esm.mjs';
    writeFileSync(
      path.join(fakeRoot, relMismatchEsm),
      "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\n" +
        "test('mismatch esm', async () => {\n  const out = {};\n" +
        "  for (const s of ['./ESMMOD.MJS', './Helper.mjs', './missing.mjs']) { try { const m = await import(s); out[s] = m.tag; } catch (e) { out[s] = e.code; } }\n" +
        '  writeFileSync(process.env.RESULT_JSON, JSON.stringify(out));\n});\n'
    );
    writeFileSync(path.join(testDir, 'Helper.mjs'), "export const tag = 'HELPER_MJS_ESM';\n");

    for (const flavor of ['win32', 'darwin']) {
      const cjsOut = path.join(base, 'cjs-' + flavor + '.json');
      const r1 = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [relCjs],
        platform: flavor,
        outputDir: path.join(base, 'out-cjs-' + flavor),
        env: { ...compilerTestChildEnv(), RESULT_JSON: cjsOut },
        log: () => {},
      });
      assert.equal(r1.exitCode, 0);
      assert.deepEqual(
        JSON.parse(readFileSync(cjsOut, 'utf8')).map((s) => s.split(':').slice(1).join(':')),
        nativeExactTags,
        flavor + ' case-insensitive results must match native exact-case results'
      );

      const esmOut = path.join(base, 'esm-' + flavor + '.json');
      const r2 = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [relMismatchEsm],
        platform: flavor,
        outputDir: path.join(base, 'out-esm-' + flavor),
        env: { ...compilerTestChildEnv(), RESULT_JSON: esmOut },
        log: () => {},
      });
      assert.equal(r2.exitCode, 0);
      const parsedEsm = JSON.parse(readFileSync(esmOut, 'utf8'));
      assert.equal(parsedEsm['./ESMMOD.MJS'], 'ESM_MOD');
      assert.equal(parsedEsm['./Helper.mjs'], 'HELPER_MJS_ESM');
      assert.equal(parsedEsm['./missing.mjs'], 'ERR_MODULE_NOT_FOUND');
    }

    // Case-sensitive linux flavor must not fold case.
    const linuxOut = path.join(base, 'linux-cjs.json');
    const rLin = await runCompilerAnalysisReport({
      root: fakeRoot,
      only: [relCjs],
      platform: 'linux',
      outputDir: path.join(base, 'out-linux'),
      env: { ...compilerTestChildEnv(), RESULT_JSON: linuxOut },
      log: () => {},
    });
    assert.equal(rLin.exitCode, 0);
    assert.deepEqual(JSON.parse(readFileSync(linuxOut, 'utf8')), [
      './HELPER:MODULE_NOT_FOUND',
      './HELPER.js:MODULE_NOT_FOUND',
      './SUBDIR/NESTED.cjs:MODULE_NOT_FOUND',
      './PKGDIR:MODULE_NOT_FOUND',
      './NO_SUCH_FILE:MODULE_NOT_FOUND',
    ]);
  }

  // Collision semantics: ambiguous case-fold buckets fail closed deterministically
  // (MODULE_NOT_FOUND / ERR_MODULE_NOT_FOUND) without executing either candidate.
  for (const flavor of ['win32', 'darwin']) {
    const base = makeTempDir(t);
    const fakeRoot = path.join(base, 'repo');
    const testDir = path.join(fakeRoot, 'packages/compiler/test');
    const colDir = path.join(testDir, 'col');
    mkdirSync(colDir, { recursive: true });
    writeFileSync(path.join(fakeRoot, 'package.json'), '{"type":"module"}\n');
    const lowMark = path.join(base, 'low-executed.marker');
    const capMark = path.join(base, 'cap-executed.marker');
    writeFileSync(
      path.join(colDir, 'dup.js'),
      "require('node:fs').writeFileSync(" +
        JSON.stringify(lowMark) +
        ", 'low'); module.exports = { tag: 'LOW' };\n"
    );
    writeFileSync(
      path.join(colDir, 'DUP.js'),
      "require('node:fs').writeFileSync(" +
        JSON.stringify(capMark) +
        ", 'cap'); module.exports = { tag: 'CAP' };\n"
    );
    writeFileSync(path.join(testDir, 'solo.mjs'), "export const tag = 'SOLO_OK';\n");

    const rel = 'packages/compiler/test/collision-entry.mjs';
    writeFileSync(
      path.join(fakeRoot, rel),
      "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\nimport { createRequire } from 'node:module';\n" +
        'const require = createRequire(import.meta.url);\n' +
        "test('collision fail closed and solo still works', async () => {\n" +
        '  const codes = [];\n' +
        "  for (const s of ['./col/dup.js', './col/DUP.js', './col/Dup.js', './col/Dup']) {\n" +
        '    try { require(s); codes.push("LOADED"); } catch (e) { codes.push(e.code); }\n' +
        '  }\n' +
        '  const esmCodes = [];\n' +
        "  for (const s of ['./col/dup.js', './col/DUP.js', './col/Dup.js']) {\n" +
        '    try { await import(s); esmCodes.push("LOADED"); } catch (e) { esmCodes.push(e.code); }\n' +
        '  }\n' +
        "  const solo = await import('./SOLO.mjs');\n" +
        '  writeFileSync(process.env.RESULT_JSON, JSON.stringify({ codes, esmCodes, solo: solo.tag }));\n' +
        '});\n'
    );

    for (let round = 0; round < 2; round += 1) {
      const outJson = path.join(base, 'out-' + round + '.json');
      const run = await runCompilerAnalysisReport({
        root: fakeRoot,
        only: [rel],
        platform: flavor,
        outputDir: path.join(base, 'out-dir-' + round),
        env: { ...compilerTestChildEnv(), RESULT_JSON: outJson },
        log: () => {},
      });
      assert.equal(run.exitCode, 0);
      assert.deepEqual(JSON.parse(readFileSync(outJson, 'utf8')), {
        codes: ['MODULE_NOT_FOUND', 'MODULE_NOT_FOUND', 'MODULE_NOT_FOUND', 'MODULE_NOT_FOUND'],
        esmCodes: ['ERR_MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'],
        solo: 'SOLO_OK',
      });
      assert.equal(existsSync(lowMark), false, 'low-collision module must never execute');
      assert.equal(existsSync(capMark), false, 'cap-collision module must never execute');
    }
  }
});

test(
  'fstatSync failure on nextDirFd closes the directory descriptor without leaking',
  { skip: process.platform !== 'linux' ? 'Linux /proc/self/fd descriptor check' : false },
  (t) => {
    const base = makeTempDir(t);
    const fileRel = 'sub/deep/selected.node-test.mjs';
    mkdirSync(path.join(base, 'sub/deep'), { recursive: true });
    writeFileSync(path.join(base, fileRel), 'export {};\n');
    const rootReal = realpathSync(base);
    const fdCount = () => readdirSync('/proc/self/fd').length;
    const baseline = fdCount();

    const healthy = openSelectedTestTarget(base, rootReal, fileRel, 'Selected compiler test', {
      fstatFn: fstatSync,
    });
    closeSync(healthy.fd);
    assert.equal(fdCount(), baseline);

    for (let i = 0; i < 10; i += 1) {
      let rootDirFd = null;
      let nextDirFd = null;
      const injected = new Error('injected fstatSync failure on nextDirFd');
      const fstatFn = (fd, ...rest) => {
        if (rootDirFd === null) {
          rootDirFd = fd;
          return fstatSync(fd, ...rest);
        }
        if (fd !== rootDirFd && nextDirFd === null) {
          nextDirFd = fd;
          throw injected;
        }
        return fstatSync(fd, ...rest);
      };

      assert.throws(
        () =>
          openSelectedTestTarget(base, rootReal, fileRel, 'Selected compiler test', { fstatFn }),
        (err) => err === injected
      );
      assert.ok(Number.isInteger(nextDirFd), 'nextDirFd must be opened before fstatSync');
      assert.equal(
        existsSync(`/proc/self/fd/${nextDirFd}`),
        false,
        `nextDirFd ${nextDirFd} must be closed after fstatSync failure`
      );
      assert.equal(fdCount(), baseline, 'repeated fstatSync failures must not leak descriptors');
    }
  }
);

test('CLI runs a filtered selection and retains logs, artifacts and exact report shape', (t) => {
  const outDir = path.join(makeTempDir(t), 'pass-report');
  const run = spawnSync(
    process.execPath,
    [
      runnerPath,
      '--only',
      realCompilerB,
      '--only',
      realCompilerA,
      '--only',
      passFixture,
      '--skip',
      realCompilerB,
      '--output-dir',
      outDir,
      '--concurrency',
      '2',
    ],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8' },
    }
  );
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);

  const expectedFiles = [passFixture, realCompilerA].sort();
  const report = readJson(path.join(outDir, 'report.json'));
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, REPORT_KIND);
  assert.equal(report.status, 'passed');
  assert.equal(report.passed, true);
  assert.equal(report.exitCode, 0);
  assert.equal(report.defaultGlob, DEFAULT_GLOB);
  assert.deepEqual(report.removedEnvKeys, ['NODE_TEST_CONTEXT']);
  assert.deepEqual(report.nodeArgs, ['--test', '--test-concurrency=2']);
  assertIsoPair(report);
  assert.deepEqual(report.summary, {
    selected: 2,
    pending: 0,
    running: 0,
    completed: 2,
    passed: 2,
    failed: 0,
  });
  assert.deepEqual(report.options.skip, [realCompilerB]);
  assert.equal(report.options.concurrency, 2);
  assert.deepEqual(
    report.results.map((entry) => entry.file),
    expectedFiles
  );

  for (const entry of report.results) {
    assert.equal(entry.status, 'passed');
    assert.equal(entry.passed, true);
    assert.equal(entry.exitCode, 0);
    assert.equal(entry.signal, null);
    assert.equal(entry.error, null);
    assertIsoPair(entry);
    for (const key of ['stdoutPath', 'stderrPath', 'resultPath']) {
      assert.equal(path.isAbsolute(entry[key]), false);
      assert.ok(!entry[key].split('/').includes('..'));
      assert.ok(existsSync(path.join(outDir, entry[key])), `missing artifact ${entry[key]}`);
    }
    const stdoutText = readFileSync(path.join(outDir, entry.stdoutPath), 'utf8');
    const stderrText = readFileSync(path.join(outDir, entry.stderrPath), 'utf8');
    assert.ok(stdoutText.length > 0);
    if (entry.file === passFixture) {
      assert.ok(stdoutText.includes('FIXTURE_PASS_STDOUT_MARKER'));
      // node --test forwards child stderr into its own stdout; both streams are retained.
      assert.ok((stdoutText + stderrText).includes('FIXTURE_PASS_STDERR_MARKER'));
    } else {
      assert.ok(stdoutText.includes('reference'));
    }
    assert.deepEqual(readJson(path.join(outDir, entry.resultPath)), entry);
  }

  assert.ok(!report.results.some((entry) => entry.file === realCompilerB));
  assert.deepEqual(readdirSync(outDir).sort(), ['files', 'report.json']);
  const artifactFiles = readdirSync(path.join(outDir, 'files'));
  assert.equal(artifactFiles.length, expectedFiles.length * 3);
  assert.ok(!artifactFiles.some((name) => name.endsWith('.tmp')));
});

test('CLI preserves failure status after child output and runs sibling files to completion', (t) => {
  const outDir = path.join(makeTempDir(t), 'fail-report');
  const run = spawnSync(
    process.execPath,
    [
      runnerPath,
      '--only',
      passFixture,
      '--only',
      failFixture,
      '--only',
      realCompilerA,
      '--output-dir',
      outDir,
    ],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8' },
    }
  );
  assert.equal(run.status, 1, `${run.stdout}\n${run.stderr}`);

  const report = readJson(path.join(outDir, 'report.json'));
  assert.equal(report.status, 'failed');
  assert.equal(report.passed, false);
  assert.equal(report.exitCode, 1);
  assertIsoPair(report);
  assert.deepEqual(report.summary, {
    selected: 3,
    pending: 0,
    running: 0,
    completed: 3,
    passed: 2,
    failed: 1,
  });
  assert.deepEqual(
    report.results.map((entry) => entry.file),
    [passFixture, failFixture, realCompilerA].sort()
  );

  const failed = report.results.find((entry) => entry.file === failFixture);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.passed, false);
  assert.ok(Number.isInteger(failed.exitCode) && failed.exitCode !== 0);
  assert.equal(failed.signal, null);
  assertIsoPair(failed);

  const failedStdout = readFileSync(path.join(outDir, failed.stdoutPath), 'utf8');
  const failedStderr = readFileSync(path.join(outDir, failed.stderrPath), 'utf8');
  // With --test-isolation=none (required so fd 3 and fd 4 stay bound in-process),
  // fixture fd 1 and fd 2 writes are retained verbatim in child stdout and stderr
  // even though process.exit(7) ends the child before a TAP summary is emitted.
  assert.ok(failedStdout.includes('FIXTURE_FAIL_STDOUT_BEFORE_EXIT'));
  assert.ok(failedStderr.includes('FIXTURE_FAIL_STDERR_BEFORE_EXIT'));
  assert.equal(failed.exitCode, 7);
  assert.deepEqual(readJson(path.join(outDir, failed.resultPath)), failed);

  for (const entry of report.results.filter((item) => item.file !== failFixture)) {
    assert.equal(entry.passed, true);
    assert.equal(entry.status, 'passed');
    assert.equal(entry.exitCode, 0);
    assertIsoPair(entry);
    assert.deepEqual(readJson(path.join(outDir, entry.resultPath)), entry);
  }
});

test('worker pool bounds concurrency, exposes atomic partial progress, and preserves code/signal', async (t) => {
  const tempRoot = makeTempDir(t);
  const names = ['a.mjs', 'b.mjs', 'c.mjs', 'd.mjs'];
  for (const name of names) writeFileSync(path.join(tempRoot, name), '// controlled fake target\n');
  const outDir = path.join(tempRoot, 'artifacts');
  const reportPath = path.join(outDir, 'report.json');

  const controls = [];
  const seenArgs = [];
  const stats = { active: 0, maxActive: 0 };
  const fakeSpawn = (_exec, args, opts) => {
    assert.equal(opts.env.NODE_TEST_CONTEXT, undefined);
    assert.equal(opts.cwd, tempRoot);
    seenArgs.push(args);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    stats.active += 1;
    stats.maxActive = Math.max(stats.maxActive, stats.active);
    const finish = (code, signal = null) => {
      stats.active -= 1;
      child.stdout.end();
      child.stderr.end();
      child.emit('close', code, signal);
    };
    const target = args[args.length - 1];
    const file = path
      .relative(
        tempRoot,
        process.platform === 'linux' ? realpathSync(target) : path.resolve(tempRoot, target)
      )
      .split(path.sep)
      .join('/');
    controls.push({ file, child, finish });
    return child;
  };

  const runPromise = runCompilerAnalysisReport({
    root: tempRoot,
    only: ['d.mjs', 'b.mjs', 'a.mjs', 'c.mjs'],
    outputDir: outDir,
    concurrency: 2,
    env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8', KEEP_ENV: 'yes' },
    spawnFn: fakeSpawn,
    log: () => {},
  });

  await spinUntil(() => controls.length === 2, 'two initial children start');
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(controls.length, 2, 'pool must not start a third child while both slots are busy');
  assert.deepEqual(
    controls.map((item) => item.file),
    ['a.mjs', 'b.mjs']
  );

  const partial = readJson(reportPath);
  assert.equal(partial.status, 'running');
  assert.equal(partial.passed, null);
  assert.equal(partial.exitCode, null);
  assert.equal(partial.finishedAt, null);
  assert.deepEqual(partial.summary, {
    selected: 4,
    pending: 2,
    running: 2,
    completed: 0,
    passed: 0,
    failed: 0,
  });
  assert.deepEqual(
    partial.results.map((entry) => entry.file),
    names
  );

  controls[0].child.stdout.write('first child partial output before exit\n');
  controls[0].finish(1, null);
  await spinUntil(() => controls.length === 3, 'pool backfills after a failed child');

  const afterFirstFailure = readJson(reportPath);
  assert.equal(afterFirstFailure.status, 'running');
  assert.equal(afterFirstFailure.passed, null);
  assert.deepEqual(afterFirstFailure.summary, {
    selected: 4,
    pending: 1,
    running: 2,
    completed: 1,
    passed: 0,
    failed: 1,
  });
  const failedFirst = afterFirstFailure.results.find((entry) => entry.file === 'a.mjs');
  assert.equal(failedFirst.passed, false);
  assert.equal(failedFirst.exitCode, 1);
  assert.ok(
    readFileSync(path.join(outDir, failedFirst.stdoutPath), 'utf8').includes('first child partial')
  );
  assert.deepEqual(readJson(path.join(outDir, failedFirst.resultPath)), failedFirst);

  controls[1].finish(null, 'SIGTERM');
  controls[2].finish(0, null);
  await spinUntil(() => controls.length === 4, 'fourth child starts');
  controls[3].finish(7, null);

  const { report: finalReport, exitCode } = await runPromise;
  assert.equal(exitCode, 1);
  assert.equal(finalReport.status, 'failed');
  assert.equal(finalReport.passed, false);
  assert.equal(finalReport.exitCode, 1);
  assertIsoPair(finalReport);
  assert.deepEqual(finalReport.summary, {
    selected: 4,
    pending: 0,
    running: 0,
    completed: 4,
    passed: 1,
    failed: 3,
  });
  assert.equal(stats.maxActive, 2);
  assert.equal(stats.active, 0);
  for (const args of seenArgs) {
    assert.deepEqual(args.slice(0, 2), ['--test', '--test-concurrency=2']);
  }

  const byFile = new Map(finalReport.results.map((entry) => [entry.file, entry]));
  assert.deepEqual(
    names.map((file) => {
      const entry = byFile.get(file);
      assertIsoPair(entry);
      return [entry.exitCode, entry.signal, entry.passed];
    }),
    [
      [1, null, false],
      [null, 'SIGTERM', false],
      [0, null, true],
      [7, null, false],
    ]
  );
  assert.deepEqual(readJson(reportPath), finalReport);
});
