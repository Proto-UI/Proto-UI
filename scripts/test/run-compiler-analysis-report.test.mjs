// Tests owned by scripts/test/run-compiler-analysis-report.test.mjs together with
// its static fixtures under scripts/test/fixtures/compiler-analysis-report/.
// Those fixtures belong only to this runner's test layer (not compiler product
// tests, PR compiler classification, generated artifacts or evidence outputs).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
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
  parseArgs,
  resolveSelection,
  runCompilerAnalysisReport,
} from './run-compiler-analysis-report.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const runnerPath = fileURLToPath(new URL('./run-compiler-analysis-report.mjs', import.meta.url));
const passFixture = 'scripts/test/fixtures/compiler-analysis-report/pass.fixture.mjs';
const failFixture = 'scripts/test/fixtures/compiler-analysis-report/fail-after-output.fixture.mjs';
const realCompilerA = 'packages/compiler/test/reference-turn.node-test.mjs';
const realCompilerB = 'packages/compiler/test/canonical-order-property.node-test.mjs';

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
  assert.ok(!rootChain.some((part) => part.includes('test:compiler-analysis:report')));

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
  assert.ok(failedStdout.includes('FIXTURE_FAIL_STDOUT_BEFORE_EXIT'));
  assert.ok(failedStdout.includes('FIXTURE_FAIL_STDERR_BEFORE_EXIT'));
  const outMarker = failedStdout.indexOf('FIXTURE_FAIL_STDOUT_BEFORE_EXIT');
  const failureSummary = failedStdout.indexOf('✖');
  assert.ok(outMarker >= 0 && failureSummary > outMarker, 'child output precedes failure report');
  assert.equal(typeof readFileSync(path.join(outDir, failed.stderrPath), 'utf8'), 'string');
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
    controls.push({ file: args[args.length - 1], child, finish });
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
