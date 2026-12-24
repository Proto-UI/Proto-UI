import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  UsageError,
  parseTestChainArgs,
  runTestChain,
  splitShellChain,
  stepsFromShellCommands,
} from './run-test-chain.mjs';

const scriptPath = fileURLToPath(new URL('./run-test-chain.mjs', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function scratch(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'run-test-chain-'));
  t.after(() => {
    for (const f of (existsSync(dir) ? readdirSync(dir) : []).filter((n) => n.endsWith('.pid'))) {
      for (const tok of readFileSync(path.join(dir, f), 'utf8').split(/\s+/)) {
        const pid = Number(tok);
        if (pid > 1) {
          spawnSync('/bin/kill', ['-9', `-${pid}`]);
          spawnSync('/bin/kill', ['-9', String(pid)]);
        }
      }
    }
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

const js = (id, code, extra = {}) => ({
  id,
  command: process.execPath,
  args: ['-e', code],
  ...extra,
});
const mark = (id, file, extra = {}) =>
  js(id, 'require("fs").writeFileSync(process.env.M, "1")', { ...extra, env: { M: file } });
const ranMarkers = (dir) =>
  (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => f.endsWith('.ran'))
    .map((f) => f.replace(/\.ran$/, ''))
    .sort();

test('splitShellChain, stepsFromShellCommands, and module exports', async () => {
  assert.deepEqual(splitShellChain('a && b && c'), ['a', 'b', 'c']);
  assert.deepEqual(splitShellChain('echo "a && b" && echo \'x && y\''), [
    'echo "a && b"',
    "echo 'x && y'",
  ]);
  assert.deepEqual(splitShellChain(String.raw`echo \&& z && next`), [
    String.raw`echo \&& z`,
    'next',
  ]);
  for (const bad of ['a &&  && b', '&& a', 'a &&', '', 'a || b', 'a ; b', "echo 'open && b"]) {
    assert.throws(() => splitShellChain(bad), Error);
  }
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const raw = pkg.scripts['test:governance'];
  const segs = splitShellChain(raw);
  assert.equal(segs.length, 20);
  assert.equal(segs.join(' && '), raw);
  assert.ok(segs.every((s) => s.length > 0));
  const steps = stepsFromShellCommands(segs);
  assert.equal(new Set(steps.map((s) => s.id)).size, 20);
  assert.ok(steps.every((s) => s.shell === true && s.id));
  assert.deepEqual(
    steps.slice(16).map((s) => s.id),
    ['test:types', 'test:compiler-analysis', 'test:app', 'test:runtime']
  );

  // Root `test` and `test:all` invoke runner orchestration with an explicit --steps-json
  // manifest and never recurse into `pnpm test`. Full denominator lives in `test:all`.
  const readRunnerManifest = (scriptName) => {
    const command = pkg.scripts[scriptName];
    assert.equal(typeof command, 'string');
    assert.match(command, /scripts\/test\/run-test-(?:manifest|chain)\.mjs/);
    const m = /--steps-json(?:=|\s+)([^\s]+)/.exec(command);
    assert.ok(m, `${scriptName} must pass --steps-json explicitly`);
    assert.ok(!/(?:^|\s)pnpm(?:@[\w.]+)?\s+(?:-s\s+)?test(?:\s|$)/.test(command));
    const manifestPath = fileURLToPath(new URL(`../../${m[1]}`, import.meta.url));
    assert.ok(existsSync(manifestPath), `${scriptName} --steps-json file must exist`);
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
    assert.ok(Array.isArray(parsed) && parsed.length > 0);
    const entryFlag = /--entry(?:=|\s+)([^\s]+)/.exec(command)?.[1];
    return entryFlag
      ? parsed.filter((s) =>
          Array.isArray(s.entry) ? s.entry.includes(entryFlag) : s.entry === entryFlag
        )
      : parsed;
  };
  assert.ok(readRunnerManifest('test').length > 0);
  const governanceScripts = segs.map((s) => s.split(' ').at(-1));
  const allScripts = readRunnerManifest('test:all').map((s) => {
    assert.equal(s.shell, false);
    const script = s.args?.[s.args.indexOf('-s') + 1];
    assert.ok(s.args?.includes('-s') && script, `test:all step ${s.id} must run a -s script`);
    assert.notEqual(script, 'test');
    return script;
  });
  assert.deepEqual(allScripts, governanceScripts);
  assert.deepEqual(
    stepsFromShellCommands(['a', 'a']).map((s) => s.id),
    ['a', 'a-2']
  );
  const exported = Object.keys(await import('./run-test-chain.mjs')).sort();
  assert.deepEqual(exported, [
    'UsageError',
    'parseTestChainArgs',
    'runTestChain',
    'splitShellChain',
    'stepsFromShellCommands',
  ]);
});

test('non-short-circuit both directions: earlier fail never masks later run or pass', async (t) => {
  const dir = scratch(t);
  const m = path.join(dir, 'second.ran');
  const r1 = await runTestChain({
    steps: [js('s1', 'process.stderr.write("stage-one-boom\\n"); process.exit(7)'), mark('s2', m)],
  });
  assert.deepEqual(
    r1.steps.map((s) => s.status),
    ['failed', 'passed']
  );
  assert.equal(r1.steps[0].exitCode, 7);
  assert.match(r1.steps[0].stderrTail, /stage-one-boom/);
  assert.equal(existsSync(m), true);
  assert.equal(r1.summary.passed, 1);
  assert.equal(r1.summary.failed, 1);
  assert.equal(r1.ok, false);
  assert.equal(r1.exitCode, 1);

  const r2 = await runTestChain({
    steps: [js('s1', 'process.exit(0)'), js('s2', 'process.exit(5)')],
  });
  assert.deepEqual(
    r2.steps.map((s) => s.status),
    ['passed', 'failed']
  );
  assert.equal(r2.steps[1].exitCode, 5);
  assert.equal(r2.summary.passed, 1);
  assert.equal(r2.ok, false);
  assert.equal(r2.exitCode, 1);
});

test('dependsOn: failed deps block direct & transitive dependents only; --only ignores excluded dep', async (t) => {
  const dir = scratch(t);
  const mb = path.join(dir, 'b.ran');
  const mc = path.join(dir, 'c.ran');
  const md = path.join(dir, 'd.ran');
  const steps = [
    js('A', 'process.exit(1)'),
    mark('B', mb, { dependsOn: ['A'] }),
    mark('C', mc, { dependsOn: ['B'] }),
    mark('D', md),
  ];
  const r = await runTestChain({ steps, concurrency: 2 });
  assert.equal(r.steps[0].status, 'failed');
  assert.equal(r.steps[1].status, 'notRunDueToDependency');
  assert.deepEqual(r.steps[1].failedDependencies, ['A']);
  assert.equal(r.steps[2].status, 'notRunDueToDependency');
  assert.deepEqual(r.steps[2].failedDependencies, ['B']);
  assert.equal(r.steps[3].status, 'passed');
  assert.equal(existsSync(mb) || existsSync(mc), false);
  assert.equal(existsSync(md), true);
  assert.equal(r.ok, false);

  const rOnly = await runTestChain({ steps, only: ['B'] });
  assert.equal(rOnly.steps[0].status, 'skipped');
  assert.equal(rOnly.steps[0].skipReason, 'only');
  assert.equal(rOnly.steps[1].status, 'passed');
  assert.equal(existsSync(mb), true);
  assert.equal(rOnly.selectedSteps, 1);

  const cyc = [js('x', '0', { dependsOn: ['y'] }), js('y', '0', { dependsOn: ['x'] })];
  await assert.rejects(runTestChain({ steps: cyc }), UsageError);
  await assert.rejects(
    runTestChain({ steps: [js('x', '0', { dependsOn: ['nope'] })] }),
    UsageError
  );
});

test('selection --from/--only/--skip and CLI exit 64 with zero executed steps', async (t) => {
  const dir = scratch(t);
  const ids = ['s1', 's2', 's3', 's4', 's5'];
  const make = (sub) => ids.map((id) => mark(id, path.join(dir, sub, `${id}.ran`)));
  const runSel = async (argv, expected, reasons) => {
    const sub = `c${(runSel.n = (runSel.n || 0) + 1)}`;
    mkdirSync(path.join(dir, sub), { recursive: true });
    const r = await runTestChain({ ...parseTestChainArgs(argv), steps: make(sub) });
    assert.deepEqual(ranMarkers(path.join(dir, sub)), expected);
    assert.deepEqual(
      r.steps.map((s) => s.skipReason || null),
      reasons
    );
    assert.equal(r.summary.passed, expected.length);
    assert.equal(r.ok, true);
  };
  await runSel(['--from', '3'], ['s3', 's4', 's5'], ['from', 'from', null, null, null]);
  await runSel(['--only', 's2,s4'], ['s2', 's4'], ['only', null, 'only', null, 'only']);
  await runSel(['--only=s1', '--only', 's5'], ['s1', 's5'], [null, 'only', 'only', 'only', null]);
  await runSel(['--skip', 's2,s3'], ['s1', 's4', 's5'], [null, 'skip', 'skip', null, null]);
  await runSel(
    ['--from', '2', '--skip', 's4'],
    ['s2', 's3', 's5'],
    ['from', null, null, 'skip', null]
  );

  for (const bad of [['--bogus'], ['--concurrency', '0'], ['positional']]) {
    assert.throws(() => parseTestChainArgs(bad), UsageError);
  }
  const cliDir = path.join(dir, 'cli');
  mkdirSync(cliDir, { recursive: true });
  const jsonPath = path.join(cliDir, 'steps.json');
  writeFileSync(
    jsonPath,
    JSON.stringify(ids.map((id) => mark(id, path.join(cliDir, `${id}.ran`))))
  );
  for (const extra of [
    ['--only', 'no-such-id'],
    ['--from', '99'],
  ]) {
    const p = spawnSync(process.execPath, [scriptPath, '--steps-json', jsonPath, ...extra], {
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(p.status, 64);
    assert.ok(p.stderr.trim().length > 0);
  }
  assert.deepEqual(ranMarkers(cliDir), []);
});

test('concurrency=3 overlaps sleeps, concurrency=1 serializes, report order is input order', async (t) => {
  scratch(t);
  const steps = [1, 2, 3].map((i) => js(`s${i}`, 'setTimeout(() => process.exit(0), 400)'));
  const par = await runTestChain({ steps, concurrency: 3 });
  assert.ok(par.durationMs < 1100, `parallel durationMs=${par.durationMs}`);
  assert.equal(par.summary.passed, 3);
  assert.deepEqual(
    par.steps.map((s) => s.index),
    [1, 2, 3]
  );
  assert.deepEqual(
    par.steps.map((s) => s.id),
    ['s1', 's2', 's3']
  );
  const seq = await runTestChain({ steps, concurrency: 1 });
  assert.ok(seq.durationMs >= 1150 && seq.durationMs < 4000, `seq durationMs=${seq.durationMs}`);
});

test('timeout kills whole process group including non-detached grandchild', async (t) => {
  const dir = scratch(t);
  const marker = path.join(dir, 'late-marker');
  const gsrc =
    'const fs=require("fs");fs.writeFileSync(process.env.GPID,String(process.pid));setTimeout(()=>fs.writeFileSync(process.env.M,"late"),1100);setInterval(()=>{},1000);';
  const parent =
    'const{spawn}=require("child_process");spawn(process.execPath,["-e",process.env.GSRC],{env:process.env,stdio:"ignore"});setInterval(()=>{},1000);';
  const r = await runTestChain({
    steps: [
      js('tree', parent, {
        timeoutMs: 250,
        env: { M: marker, GSRC: gsrc, GPID: path.join(dir, 'grand.pid') },
      }),
    ],
  });
  assert.equal(r.steps[0].status, 'timedOut');
  assert.equal(r.steps[0].timedOut, true);
  assert.notEqual(r.steps[0].exitCode, 0);
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 1);
  await sleep(1350);
  assert.equal(existsSync(marker), false, 'grandchild survived group kill');
});

test('budgetMs blocks new steps after budget expires while running step finishes and passes', async (t) => {
  const dir = scratch(t);
  const m2 = path.join(dir, 'b2.ran');
  const m3 = path.join(dir, 'b3.ran');
  const r = await runTestChain({
    budgetMs: 100,
    steps: [js('s1', 'setTimeout(() => process.exit(0), 300)'), mark('s2', m2), mark('s3', m3)],
  });
  assert.deepEqual(
    r.steps.map((s) => s.status),
    ['passed', 'notRunDueToBudget', 'notRunDueToBudget']
  );
  assert.equal(existsSync(m2) || existsSync(m3), false);
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 2);
  assert.equal(r.summary.passed, 1);
  assert.equal(r.summary.notRunDueToBudget, 2);
  assert.equal(r.selectedSteps, 3);
});

test(
  'reportPath atomic write preserves sentinel; spawn ENOENT fails fast without hanging',
  { timeout: 10000 },
  async (t) => {
    const dir = scratch(t);
    const sub = path.join(dir, 'reports');
    mkdirSync(sub, { recursive: true });
    const sentinel = path.join(sub, 'sentinel.txt');
    writeFileSync(sentinel, 'keep-me');
    const reportPath = path.join(sub, 'nested', 'report.json');
    const r = await runTestChain({ reportPath, steps: [js('ok', 'console.log("hello")')] });
    assert.equal(r.ok, true);
    const disk = JSON.parse(readFileSync(reportPath, 'utf8'));
    assert.deepEqual(disk.summary, r.summary);
    assert.equal(disk.ok, true);
    assert.equal(readFileSync(sentinel, 'utf8'), 'keep-me');
    assert.deepEqual(
      readdirSync(path.dirname(reportPath)).filter((f) => f.endsWith('.tmp')),
      []
    );

    const r2 = await runTestChain({ steps: [{ id: 'missing', command: '/nonexistent-cmd-test' }] });
    assert.equal(r2.steps[0].status, 'failed');
    assert.ok(r2.steps[0].failureReason);
    assert.equal(r2.ok, false);
    assert.equal(r2.exitCode, 1);
  }
);

test('shell:false default never interprets shell operators; shell:true runs explicit shell', async (t) => {
  scratch(t);
  const r = await runTestChain({
    steps: [
      {
        id: 'literal-args',
        command: process.execPath,
        args: ['-e', 'console.log("a && b")'],
        shell: false,
      },
      {
        id: 'no-metachar-exec',
        command: process.execPath,
        args: ['-e', 'process.exit(0)', '&&', 'exit 1'],
      },
      { id: 'explicit-shell', command: 'printf ok', shell: true },
    ],
  });
  assert.deepEqual(
    r.steps.map((s) => s.status),
    ['passed', 'passed', 'passed']
  );
  assert.equal(r.steps[0].stdoutTail.trim(), 'a && b');
  assert.equal(r.steps[2].stdoutTail, 'ok');
  assert.equal(r.ok, true);
  assert.equal(r.exitCode, 0);
});

test('concurrency=2 never double-launches a slower in-flight step when a faster step finishes first', async (t) => {
  const dir = scratch(t);
  const c1 = path.join(dir, 's1.count');
  const c2 = path.join(dir, 's2.count');
  const c3 = path.join(dir, 's3.count');
  const countStep = (id, ms, file) =>
    js(
      id,
      `require("fs").appendFileSync(process.env.C,"1\\n");setTimeout(()=>process.exit(0),${ms})`,
      { env: { C: file } }
    );
  const r = await runTestChain({
    concurrency: 2,
    steps: [countStep('s1', 300, c1), countStep('s2', 40, c2), countStep('s3', 40, c3)],
  });
  assert.equal(r.ok, true);
  assert.equal(r.exitCode, 0);
  assert.deepEqual(
    r.steps.map((s) => s.status),
    ['passed', 'passed', 'passed']
  );
  assert.equal(readFileSync(c1, 'utf8'), '1\n');
  assert.equal(readFileSync(c2, 'utf8'), '1\n');
  assert.equal(readFileSync(c3, 'utf8'), '1\n');
});

test('concurrency=2 with budgetMs lets in-flight step finish as passed while blocking only unstarted steps', async (t) => {
  const dir = scratch(t);
  const s1Done = path.join(dir, 's1.done');
  const s3Ran = path.join(dir, 's3.ran');
  const s1Code =
    'setTimeout(() => { require("fs").writeFileSync(process.env.M, "1"); process.exit(0); }, 320)';
  const r = await runTestChain({
    concurrency: 2,
    budgetMs: 80,
    steps: [
      js('s1', s1Code, { env: { M: s1Done } }),
      js('s2', 'setTimeout(() => process.exit(0), 130)'),
      mark('s3', s3Ran),
    ],
  });
  assert.deepEqual(
    r.steps.map((s) => s.status),
    ['passed', 'passed', 'notRunDueToBudget']
  );
  assert.equal(existsSync(s1Done), true);
  assert.equal(existsSync(s3Ran), false);
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 2);
  assert.equal(r.summary.passed, 2);
  assert.equal(r.summary.notRunDueToBudget, 1);
});
