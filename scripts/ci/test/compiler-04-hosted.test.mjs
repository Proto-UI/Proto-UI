import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertExactSource,
  commandArgs,
  commandEnv,
  copyConsumerSources,
  validateExecution,
  validateFlutterSources,
  validateNodeEvents,
  validatePublicBuild,
  validateWorkflowSteps,
} from '../compiler-04-hosted.mjs';
import { regressionArchive } from '../compiler-04-regressions.mjs';
import { runtimeSourceSnapshot } from '../../test/runtime-observation.mjs';

const reporter = fileURLToPath(new URL('../compiler-04-hosted.mjs', import.meta.url));
function temporary(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'compiler-04-receipt-control-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}
function nodeObservation(t, second) {
  const root = temporary(t);
  const files = ['first.node-test.mjs', 'second.node-test.mjs'];
  writeFileSync(
    path.join(root, files[0]),
    "import test from 'node:test'; test('first actual case', () => {});\n"
  );
  writeFileSync(path.join(root, files[1]), second);
  const env = { ...process.env };
  // These controls start an independent runner, not another IPC worker of this one.
  delete env.NODE_TEST_CONTEXT;
  const outcome = spawnSync(process.execPath, commandArgs('compiler', { files }, root), {
    cwd: root,
    env,
    encoding: 'utf8',
  });
  assert.ifError(outcome.error);
  assert.ok(outcome.stdout.trim(), outcome.stderr || 'Node emitted no structured events');
  const events = readFileSync(path.join(root, 'node-events.ndjson'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  return { root, files, events, exitCode: outcome.status };
}

test('actual Node terminal events account for both original selected files', (t) => {
  const observation = nodeObservation(
    t,
    "import test from 'node:test'; test('second actual case', () => {});\n"
  );
  assert.equal(observation.exitCode, 0);
  const result = validateNodeEvents(observation.events, observation.files, observation.root);
  assert.equal(result.counts.tests, 2);
  assert.equal(result.counts.passed, 2);
  assert.equal(result.files.length, 2);
});

test('regressions require a unique execution at the original source, independent of file totals', (t) => {
  const observe = (line) =>
    nodeObservation(
      t,
      `import test from 'node:test';
    import assert from 'node:assert/strict';
    ${line}\n`
    );
  const group = {
    id: 'zero-transition',
    file: 'second.node-test.mjs',
    cases: ['signed zero'],
    expected: 'The sign of zero is observable on division.',
  };
  const run = (source) => {
    const { events, root } = observe(source);
    return regressionArchive(events, root, [group]);
  };
  const positive = `test('signed zero', () => assert.equal(1 / -0, -Infinity));`;
  const [record] = run(positive);
  assert.deepEqual(record.cases, [{ name: 'signed zero', line: 3, column: 5 }]);
  assert.throws(() => run(positive.replace('-Infinity', 'Infinity')), /did not run successfully/);
  assert.throws(() => run(positive.replace('test(', 'test.skip(')), /did not run successfully/);
  assert.throws(() => run(positive.replace('test(', 'test.todo(')), /did not run successfully/);
  assert.throws(() => run(positive + positive), /Ambiguous regression/);
  assert.throws(
    () => run(`test('group', async (t) => { await t.${positive} });`),
    /Missing regression/
  );
  const other = observe(positive);
  assert.throws(
    () => regressionArchive(other.events, other.root, [{ ...group, file: 'first.node-test.mjs' }]),
    /Missing regression/
  );
});

test('Node terminal events resolve the selected root alias and reject outside files', (t) => {
  const second = "import test from 'node:test'; test('second actual case', () => {});\n";
  const observation = nodeObservation(t, second);
  const alias = path.join(temporary(t), 'selected-root');
  symlinkSync(observation.root, alias, 'dir');
  assert.equal(observation.exitCode, 0);
  const result = validateNodeEvents(observation.events, observation.files, alias);
  assert.equal(result.counts.passed, 2);

  const outside = nodeObservation(t, second);
  assert.equal(outside.exitCode, 0);
  assert.throws(
    () => validateNodeEvents(outside.events, observation.files, alias),
    /Every selected file must report exactly once/
  );
});

test('the hosted command dispatches when launched through a script alias', (t) => {
  const root = temporary(t);
  const script = path.join(root, 'driver.mjs');
  symlinkSync(reporter, script, 'file');
  const outcome = spawnSync(process.execPath, [script, 'unknown', root, root], {
    encoding: 'utf8',
  });
  assert.ifError(outcome.error);
  assert.equal(outcome.status, 1);
  assert.match(outcome.stderr, /Unknown command: unknown/);
});

test('an actual skipped case cannot pass even when Node exits zero', (t) => {
  const observation = nodeObservation(
    t,
    "import test from 'node:test'; test('previous peer unavailable', t => t.skip('missing historical peer'));\n"
  );
  assert.equal(observation.exitCode, 0);
  assert.throws(() => validateNodeEvents(observation.events, observation.files, observation.root));
});

test('an actual failing case remains a failing receipt', (t) => {
  const observation = nodeObservation(
    t,
    "import test from 'node:test'; test('failed consumer', () => { throw new Error('original failure'); });\n"
  );
  assert.equal(observation.exitCode, 1);
  assert.ok(
    observation.events.some(
      (event) => event.type === 'test:fail' && event.data.details?.error?.message
    )
  );
  assert.throws(() => validateNodeEvents(observation.events, observation.files, observation.root));
});

test('missing, duplicated, foreign and truncated file summaries fail closed', (t) => {
  const observation = nodeObservation(
    t,
    "import test from 'node:test'; test('second actual case', () => {});\n"
  );
  const summary = observation.events.find(
    (event) => event.type === 'test:summary' && event.data.file
  );
  const without = observation.events.filter((event) => event !== summary);
  assert.throws(() => validateNodeEvents(without, observation.files, observation.root));
  const duplicated = [...observation.events.slice(0, -1), summary, observation.events.at(-1)];
  assert.throws(() => validateNodeEvents(duplicated, observation.files, observation.root));
  const foreign = structuredClone(observation.events);
  foreign.find((event) => event.type === 'test:summary' && event.data.file).data.file = path.join(
    observation.root,
    'foreign.node-test.mjs'
  );
  assert.throws(() => validateNodeEvents(foreign, observation.files, observation.root));
  assert.throws(() =>
    validateNodeEvents(observation.events.slice(0, -1), observation.files, observation.root)
  );
});

test('an empty test file cannot substitute for a real consumer case', (t) => {
  const observation = nodeObservation(t, '// no registered cases\n');
  assert.equal(observation.exitCode, 0);
  assert.throws(() => validateNodeEvents(observation.events, observation.files, observation.root));
});

test('dirty, unbound and wrong source revisions are rejected', () => {
  const sha = 'a'.repeat(40);
  assertExactSource({ checkoutSha: sha, dirty: false }, sha);
  assert.throws(() => assertExactSource({ checkoutSha: sha, dirty: true }, sha));
  assert.throws(() => assertExactSource({ checkoutSha: 'b'.repeat(40), dirty: false }, sha));
  assert.throws(() => assertExactSource({ checkoutSha: sha, dirty: false }, 'main'));
});

test('stale, filtered, interrupted and differently bound process receipts fail closed', () => {
  const plan = {
    session: 'current-run',
    candidate: { checkoutSha: 'a'.repeat(40) },
    driver: { checkoutSha: 'b'.repeat(40) },
  };
  const args = ['--test', 'first.node-test.mjs', 'second.node-test.mjs'];
  const execution = {
    session: plan.session,
    candidateSha: plan.candidate.checkoutSha,
    driverSha: plan.driver.checkoutSha,
    executable: process.execPath,
    args,
    startedAt: '2026-11-26T00:00:00.000Z',
    finishedAt: '2026-11-26T00:00:01.000Z',
    exitCode: 0,
    signal: null,
    error: null,
  };
  validateExecution(execution, plan, args);
  for (const changed of [
    { session: 'old-run' },
    { candidateSha: 'c'.repeat(40) },
    { driverSha: 'c'.repeat(40) },
    { executable: '/different/node' },
    { args: args.slice(0, -1) },
    { args: [...args, '--test-name-pattern=one'] },
    { exitCode: 1 },
    { signal: 'SIGTERM' },
    { error: 'spawn failed' },
    { startedAt: 'invalid' },
    { finishedAt: '2026-11-25T00:00:00.000Z' },
  ])
    assert.throws(() => validateExecution({ ...execution, ...changed }, plan, args));
  const docsArgs = ['pnpm@10.32.1', '-s', 'docs:build'];
  const docs = { ...execution, executable: 'corepack', args: docsArgs };
  validateExecution(docs, plan, docsArgs, 'corepack');
  assert.throws(() => validateExecution(docs, plan, args));
  assert.throws(() => validateExecution({ ...docs, exitCode: 1 }, plan, docsArgs, 'corepack'));
});

test('complete consumers require Flutter and both Website production stages', () => {
  const steps = Object.fromEntries(
    [
      'source',
      'controls',
      'dependencies',
      'flutter',
      'toolchain',
      'environment',
      'build',
      'compiler',
      'docs',
      'website',
    ].map((name) => [name, { outcome: 'success' }])
  );
  validateWorkflowSteps(steps);
  for (const name of ['flutter', 'docs', 'website']) {
    for (const outcome of ['failure', 'skipped', 'cancelled']) {
      assert.throws(() =>
        validateWorkflowSteps({
          ...steps,
          [name]: { outcome, conclusion: 'success' },
        })
      );
    }
    const missing = { ...steps };
    delete missing[name];
    assert.throws(() => validateWorkflowSteps(missing));
  }
});

test('the public build receipt requires the full ordered producer inventory', () => {
  const plan = { packageCount: 2, selectedCount: 2, packages: ['a', 'b'] };
  const result = {
    packageCount: 2,
    selectedCount: 2,
    results: [
      { name: 'a', files: 2, bytes: 10 },
      { name: 'b', files: 1, bytes: 5 },
    ],
  };
  validatePublicBuild(plan, result);
  assert.throws(() => validatePublicBuild({ ...plan, selectedCount: 1 }, result));
  assert.throws(() =>
    validatePublicBuild(plan, { ...result, results: result.results.slice(0, 1) })
  );
  assert.throws(() =>
    validatePublicBuild(plan, { ...result, results: [...result.results].reverse() })
  );
  assert.throws(() =>
    validatePublicBuild(plan, { ...result, results: [result.results[0], result.results[0]] })
  );
});

test('a failed hosted run preserves the original workflow outcome before conclusion mapping', (t) => {
  const directory = temporary(t);
  const steps = Object.fromEntries(
    [
      'source',
      'controls',
      'dependencies',
      'flutter',
      'toolchain',
      'environment',
      'build',
      'compiler',
      'docs',
      'website',
    ].map((name) => [name, { outcome: 'success', conclusion: 'success' }])
  );
  steps.compiler.outcome = 'failure';
  const result = spawnSync(process.execPath, [reporter, 'finish', directory, directory], {
    env: { ...process.env, WORKFLOW_STEP_OUTCOMES: JSON.stringify(steps) },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  const terminal = JSON.parse(readFileSync(path.join(directory, 'terminal.json'), 'utf8'));
  assert.equal(terminal.passed, false);
  assert.deepEqual(terminal.workflowSteps, steps);
  assert.ok(
    terminal.problems.some((problem) =>
      problem.startsWith('workflow steps: compiler did not succeed')
    )
  );
});

test('a command run beside another keeps its own receipt and its own failure', (t) => {
  const root = temporary(t);
  const evidence = temporary(t);
  const git = (...args) => execFileSync('git', args, { cwd: root });
  for (const [file, source] of [
    [
      'scripts/build/public-packages.mjs',
      `console.log('built'); process.exit(process.argv.includes('--plan') ? 0 : 3);`,
    ],
    ['scripts/coverage-matrices/check-website-production-bundle.mjs', `console.log('checked');`],
  ]) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), source + '\n');
  }
  git('init', '--quiet');
  git('add', '.');
  git(
    '-c',
    'user.name=control',
    '-c',
    'user.email=control@localhost',
    'commit',
    '--quiet',
    '-m',
    'control'
  );
  const driverRoot = fileURLToPath(new URL('../../../', import.meta.url));
  writeFileSync(
    path.join(evidence, 'plan.json'),
    JSON.stringify({
      session: 'control',
      root,
      candidate: runtimeSourceSnapshot(root),
      driver: runtimeSourceSnapshot(driverRoot),
    })
  );
  const hosted = (command, ...kinds) =>
    spawnSync(process.execPath, [reporter, command, root, evidence, ...kinds], {
      encoding: 'utf8',
    });

  const missing = hosted('receipt', 'build');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /ENOENT/);
  const outcome = hosted('run', 'website', 'build');
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(outcome.stdout, 'checked\n');
  const website = hosted('receipt', 'website');
  assert.equal(website.status, 0, website.stderr);
  const build = hosted('receipt', 'build');
  assert.equal(build.status, 1);
  assert.equal(build.stdout, 'built\n');
  assert.match(build.stderr, /3 !== 0/);
});

test('a Flutter consumer cannot borrow the other project’s lockfile or generated ledger', () => {
  const files = [
    'segments/test/segments_test.dart',
    'segments/test/ledger-trace.json',
    'segments/lib/transaction.dart',
    'segments/lib/ledger.dart',
    'segments/pubspec.yaml',
    'segments/pubspec.lock',
    'probe/test/probe_test.dart',
    'probe/lib/remainder_probe.dart',
    'probe/lib/record_summary.dart',
    'probe/pubspec.yaml',
    'probe/pubspec.lock',
  ].map((path) => ({ path, bytes: 10 }));
  validateFlutterSources(files);
  const without = (name) => files.filter((file) => file.path !== name);
  assert.throws(() => validateFlutterSources(without('probe/pubspec.lock')), /pubspec.lock/);
  assert.throws(
    () =>
      validateFlutterSources([
        ...without('segments/lib/ledger.dart'),
        { path: 'probe/lib/ledger.dart', bytes: 10 },
      ]),
    /ledger.dart/
  );
  assert.throws(
    () => validateFlutterSources(without('segments/test/segments_test.dart')),
    /segments/
  );
});

test('generated-source collection excludes dependency trees and refuses source symlinks', (t) => {
  const directory = temporary(t);
  const input = path.join(directory, 'generated');
  const output = path.join(directory, 'evidence');
  const outside = path.join(directory, 'outside');
  mkdirSync(input);
  mkdirSync(outside);
  writeFileSync(path.join(input, 'app.tsx'), 'export const value = 1;\n');
  writeFileSync(path.join(input, 'widget.dart'), 'void main() {}\n');
  writeFileSync(path.join(input, 'pubspec.yaml'), 'name: generated_consumer\n');
  writeFileSync(path.join(outside, 'private.ts'), 'must not enter the artifact');
  symlinkSync(outside, path.join(input, 'node_modules'), 'dir');
  const files = copyConsumerSources(input, output);
  assert.deepEqual(
    files.map((file) => file.path),
    ['app.tsx', 'pubspec.yaml', 'widget.dart']
  );
  assert.equal(readFileSync(path.join(output, 'app.tsx'), 'utf8'), 'export const value = 1;\n');
  symlinkSync(path.join(outside, 'private.ts'), path.join(input, 'escape.ts'));
  assert.throws(() => copyConsumerSources(input, path.join(directory, 'rejected')), /symlink/);
});

test('hosted compiler execution requires Rust tools without mutating other stages', () => {
  const base = { PATH: '/usr/bin' };
  assert.deepEqual(commandEnv('compiler', base), {
    PATH: '/usr/bin',
    PROTO_UI_REQUIRE_RUST_TOOLS: '1',
  });
  assert.equal(base.PROTO_UI_REQUIRE_RUST_TOOLS, undefined);
  for (const kind of ['build', 'docs', 'website']) {
    assert.equal(commandEnv(kind, base).PROTO_UI_REQUIRE_RUST_TOOLS, undefined);
  }
});
