import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_LIMITS,
  DEFAULT_FILENAME_RULES,
  evaluateChanges,
  collectChangesFromGit,
  isGeneratedContent,
} from '../check-change-budgets.mjs';

const SCRIPT = fileURLToPath(new URL('../check-change-budgets.mjs', import.meta.url));
const rec = (filePath, extra = {}) => ({
  path: filePath,
  status: 'added',
  lines: 10,
  bytes: 100,
  ...extra,
});
const run = (files, extra = {}) => evaluateChanges({ files, ...extra });
const linesOf = (count) =>
  `${Array.from({ length: count }, (_, i) => `row ${i + 1}`).join('\n')}\n`;

function makeTempDir(t, prefix = 'change-budgets-') {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
    assert.equal(fs.existsSync(tmp), false);
  });
  return tmp;
}

function makeRepo(t) {
  const tmp = makeTempDir(t, 'change-budgets-git-');
  const git = (...args) => {
    const res = spawnSync('git', args, { cwd: tmp, encoding: 'utf8' });
    assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
    return res.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Budget Test');
  git('config', 'user.email', 'budget-test@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  const write = (rel, content) => {
    const abs = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  };
  const writeLines = (rel, count) => write(rel, linesOf(count));
  const commitAll = (message) => {
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  const runCli = (args, env = {}) =>
    spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: tmp,
      encoding: 'utf8',
      env: { ...process.env, PR_TARGET_REF: '', ...env },
    });
  return { tmp, git, write, writeLines, commitAll, runCli };
}

test('DEFAULT_LIMITS values and partial overrides validate positive integer keys only', () => {
  assert.deepEqual(DEFAULT_LIMITS, {
    sourceMaxLines: 2500,
    generatedMaxLines: 8000,
    generatedMaxBytes: 1048576,
    generatedWarnLines: 6000,
    prGeneratedGrowthMaxLines: 20000,
    testMaxLines: 1500,
  });
  assert.ok(Object.isFrozen(DEFAULT_LIMITS));
  assert.deepEqual(DEFAULT_FILENAME_RULES.allowedWords, []);
  assert.deepEqual(DEFAULT_FILENAME_RULES.allowedPaths, []);
  const partial = run([rec('a.ts', { lines: 300 })], {
    limits: { sourceMaxLines: 200 },
  });
  assert.equal(partial.ok, false);
  assert.equal(partial.summary.limitsUsed.sourceMaxLines, 200);
  assert.equal(partial.summary.limitsUsed.testMaxLines, 1500);
  for (const bad of [
    { sourceMaxLines: 0 },
    { sourceMaxLines: -5 },
    { testMaxLines: 2.5 },
    { generatedMaxBytes: '100' },
    { prGeneratedGrowthMaxLines: Number.NaN },
    { unknownLimit: 10 },
  ]) {
    assert.throws(() => run([], { limits: bad }), Error);
  }
});

test('source category flags new source over limit; .d.ts and tests are not source', () => {
  const over = run([rec('src/app.ts', { lines: 2501 })]);
  assert.equal(over.ok, false);
  assert.equal(over.categoryCounts.source, 1);
  assert.equal(over.violations[0].category, 'source');
  assert.equal(over.violations[0].rule, 'sourceMaxLines');
  assert.equal(run([rec('src/app.ts', { lines: 2500 })]).ok, true);
  for (const ext of [
    'ts',
    'tsx',
    'mts',
    'cts',
    'js',
    'mjs',
    'cjs',
    'rs',
    'go',
    'dart',
    'swift',
    'kt',
  ]) {
    assert.equal(
      run([rec(`src/f.${ext}`, { lines: 99 })], { limits: { sourceMaxLines: 50 } }).ok,
      false
    );
  }
  for (const name of [
    'types.d.ts',
    'pkg/types.d.ts',
    'x.test.ts',
    'y.spec.tsx',
    'z.node-test.mjs',
  ]) {
    const result = run([rec(name, { lines: 6000 })], {
      limits: { sourceMaxLines: 50, testMaxLines: 7000 },
    });
    assert.equal(result.categoryCounts.source, 0, name);
    assert.equal(result.ok, true, name);
  }
});

test('source ratchet allows non-growing oversized legacy files and blocks growth', () => {
  const legacy = (lines, extra = {}) =>
    rec('src/legacy.ts', { status: 'modified', lines, baseLines: 3000, ...extra });
  assert.equal(run([legacy(3000)]).ok, true);
  assert.equal(run([legacy(2600)]).ok, true);
  assert.equal(run([legacy(1200)]).ok, true);
  assert.equal(run([legacy(3001)]).categoryCounts.source, 1);
  assert.equal(
    run([rec('src/legacy.ts', { lines: 2501, baseLines: 3000 })]).categoryCounts.source,
    1
  );
  assert.equal(run([legacy(2501, { baseLines: 200 })]).categoryCounts.source, 1);
  assert.equal(run([legacy(2601, { baseLines: 2600 })]).categoryCounts.source, 1);
  assert.equal(run([legacy(201, { baseLines: 200 })]).ok, true);
});

test('test category matches .test/.spec/-test names and applies its own ratchet', () => {
  const names = ['foo.test.mjs', 'foo.test.ts', 'foo.node-test.mjs', 'foo.spec.ts', 'foo.test.tsx'];
  const result = run(names.map((n) => rec(n, { lines: 1510 })));
  assert.equal(result.categoryCounts.test, names.length);
  assert.equal(result.categoryCounts.source, 0);
  assert.ok(result.violations.every((v) => v.category === 'test' && v.rule === 'testMaxLines'));
  const legacy = (lines) =>
    rec('legacy/node.test.mjs', { status: 'modified', baseLines: 1800, lines });
  assert.equal(run([legacy(1750)]).ok, true);
  assert.equal(run([legacy(1801)]).categoryCounts.test, 1);
  const nearMiss = run([rec('contest.ts', { lines: 30 }), rec('attest.mjs', { lines: 30 })], {
    limits: { sourceMaxLines: 20, testMaxLines: 1000 },
  });
  assert.equal(nearMiss.categoryCounts.source, 2);
  assert.equal(nearMiss.categoryCounts.test, 0);
});

test('generated category enforces single-file lines and bytes with pre-existing ratchet', () => {
  const small = { generatedMaxLines: 100, generatedMaxBytes: 500 };
  const overLines = run([rec('src/gen/a.json', { generated: true, lines: 101, bytes: 200 })], {
    limits: small,
  });
  assert.equal(overLines.categoryCounts.generated, 1);
  assert.equal(overLines.violations[0].rule, 'generatedMaxLines');
  const overBytes = run([rec('src/gen/a.json', { generated: true, lines: 50, bytes: 501 })], {
    limits: small,
  });
  assert.equal(overBytes.categoryCounts.generated, 1);
  assert.equal(overBytes.violations[0].rule, 'generatedMaxBytes');
  const shrunk = rec('dist/bundle.gen.js', {
    status: 'modified',
    generated: true,
    lines: 8100,
    baseLines: 9000,
    bytes: 1100000,
    baseBytes: 2000000,
  });
  assert.equal(run([shrunk]).ok, true);
  assert.equal(run([{ ...shrunk, lines: 9001 }]).categoryCounts.generated, 1);
  assert.equal(run([{ ...shrunk, bytes: 2000001 }]).categoryCounts.generated, 1);
  assert.equal(
    run([rec('src/gen.ts', { generated: false, lines: 9000 })]).categoryCounts.source,
    1
  );
});

test('pr-generated-growth sums positive generated deltas only, ignoring source growth', () => {
  const limits = { generatedMaxLines: 500, prGeneratedGrowthMaxLines: 700, sourceMaxLines: 5000 };
  const files = [
    rec('a/generated/one.json', { generated: true, lines: 450, baseLines: 100 }),
    rec('b.gen.json', { generated: true, lines: 450, baseLines: 100 }),
    rec('src/huge.ts', { generated: false, lines: 2000, baseLines: 10 }),
    rec('shrink.gen.json', { generated: true, status: 'modified', lines: 20, baseLines: 900 }),
  ];
  const atBudget = run(files, { limits });
  assert.equal(atBudget.generatedGrowthLines, 700);
  assert.equal(atBudget.ok, true);
  const over = run(
    files.map((f, i) => (i === 1 ? { ...f, lines: 460 } : f)),
    { limits }
  );
  assert.equal(over.generatedGrowthLines, 710);
  assert.equal(over.categoryCounts['pr-generated-growth'], 1);
  assert.equal(over.categoryCounts.generated, 0);
  assert.equal(over.categoryCounts.source, 0);
  const newGen = run([rec('fresh.gen.json', { generated: true, lines: 701 })], {
    limits: { generatedMaxLines: 1000, prGeneratedGrowthMaxLines: 700 },
  });
  assert.equal(newGen.generatedGrowthLines, 701);
  assert.equal(newGen.categoryCounts['pr-generated-growth'], 1);
});

test('filename blacklist flags every codename and filler pattern on added names', () => {
  const cases = [
    ['wave2.test.mjs', 'wave', 'wave2'],
    ['wave2a-helper.ts', 'wave', 'wave2a'],
    ['wave11/foo.ts', 'wave', 'wave11'],
    ['shadow-s2.test.ts', 'shadow-s', 'shadow-s2'],
    ['pkg/shadow-s4/run.ts', 'shadow-s', 'shadow-s4'],
    ['finf-components.test.ts', 'finf', 'finf'],
    ['ashook.ts', 'ashook', 'ashook'],
    ['as-hook.ts', 'ashook', 'as-hook'],
    ['my-ashook-helper.mjs', 'ashook', 'ashook'],
    ['temporary-x.ts', 'filler', 'temporary'],
    ['old-helper.ts', 'filler', 'old'],
    ['new.test.ts', 'filler', 'new'],
    ['final.ts', 'filler', 'final'],
    ['final2.ts', 'filler', 'final2'],
  ];
  for (const [name, rule, token] of cases) {
    const result = run([rec(name)]);
    assert.equal(result.ok, false, name);
    assert.equal(result.categoryCounts.filename, 1, name);
    assert.equal(result.violationCount, 1, name);
    const v = result.violations[0];
    assert.equal(v.category, 'filename');
    assert.equal(v.path, name);
    assert.equal(v.filePath, name);
    assert.equal(v.rule, rule, name);
    assert.equal(v.matchedToken, token, name);
    assert.equal(typeof v.segment, 'string');
    assert.equal(typeof v.reason, 'string');
    assert.equal(typeof v.message, 'string');
  }
  const dirHit = run([rec('wave11/foo.ts')]).violations[0];
  assert.equal(dirHit.segment, 'wave11');
});

test('filename blacklist does not flag non-token substrings on added files', () => {
  const clean = [
    'renew.ts',
    'news.test.ts',
    'finalize.ts',
    'folder.ts',
    'inflow.ts',
    'microwave.ts',
    'shadows2.ts',
    'shadow-s.ts',
    'hook.ts',
    'hooks.ts',
    'fine.ts',
  ];
  const result = run(clean.map((name) => rec(name)));
  assert.equal(result.ok, true);
  assert.equal(result.categoryCounts.filename, 0);
  assert.equal(result.summary.checkedNewNames, clean.length);
});

test('grandfathered modified names pass; rename checks destination and copied is new', () => {
  const modified = run([
    rec('scripts/analysis/wave2.test.mjs', { status: 'modified' }),
    rec('legacy/old-helper.ts', { status: 'modified' }),
    rec('legacy/finf-box.ts', { status: 'modified' }),
  ]);
  assert.equal(modified.ok, true);
  assert.equal(modified.summary.checkedNewNames, 0);

  const renamedBad = run([
    rec('lib/finf-utils.ts', {
      status: 'renamed',
      oldPath: 'lib/utils.ts',
      lines: 3000,
      baseLines: 3100,
    }),
  ]);
  assert.equal(renamedBad.categoryCounts.filename, 1);
  assert.equal(renamedBad.categoryCounts.source, 0);

  const renamedClean = run([
    rec('lib/utils.ts', {
      status: 'renamed',
      oldPath: 'lib/old-utils.ts',
      lines: 2500,
      baseLines: 2800,
    }),
  ]);
  assert.equal(renamedClean.ok, true);
  assert.equal(run([rec('lib/copy-of.ts', { status: 'copied', oldPath: 'lib/a.ts' })]).ok, true);
  assert.equal(run([rec('lib/new.ts', { status: 'copied', oldPath: 'lib/a.ts' })]).ok, false);
});

test('allowedWords exempts exact tokens case-insensitively without hiding other tokens', () => {
  assert.equal(run([rec('new-helper.ts')], { filenamePolicy: { allowedWords: ['new'] } }).ok, true);
  assert.equal(run([rec('NEW-helper.ts')], { filenamePolicy: { allowedWords: ['new'] } }).ok, true);
  const mixed = run([rec('wave2-new.ts')], { filenamePolicy: { allowedWords: ['new'] } });
  assert.equal(mixed.ok, false);
  assert.equal(mixed.violations.length, 1);
  assert.equal(mixed.violations[0].rule, 'wave');
  assert.equal(mixed.violations[0].matchedToken, 'wave2');
  assert.throws(() => run([], { filenamePolicy: { allowedWords: [''] } }), Error);
  assert.throws(() => run([], { filenamePolicy: { allowedWords: ['a/b'] } }), Error);
  assert.throws(() => run([], { filenamePolicy: { allowedWords: ['two words'] } }), Error);
});

test('allowedPaths exempts exact paths from filename rules only, never size budgets', () => {
  const policy = { allowedPaths: ['src/new.ts'] };
  assert.equal(run([rec('src/new.ts')], { filenamePolicy: policy }).ok, true);
  assert.equal(run([rec('src/new.ts')], { filenamePolicy: policy }).summary.checkedNewNames, 0);
  assert.equal(run([rec('src/sub/new.ts')], { filenamePolicy: policy }).ok, false);
  assert.equal(run([rec('src/old.ts')], { filenamePolicy: policy }).ok, false);
  assert.equal(run([rec('src/new.ts', { lines: 9999 })], { filenamePolicy: policy }).ok, false);
  assert.throws(() => run([], { filenamePolicy: { allowedPaths: [''] } }), Error);
  assert.throws(() => run([], { filenamePolicy: { allowedPaths: 'src/new.ts' } }), Error);
});

test('evaluateChanges is deterministic under shuffling, pure, and summarizes counts', () => {
  const files = [
    rec('z/new.ts'),
    rec('a/too-big.ts', { lines: 3000 }),
    rec('m/a.gen.ts', { generated: true, lines: 9000 }),
    rec('m/b.gen.ts', { generated: true, lines: 9000 }),
    rec('t/sample.test.ts', { lines: 1600 }),
    rec('legacy/wave3.ts', { status: 'modified' }),
  ];
  const snapshot = structuredClone(files);
  const first = run(files);
  const shuffled = run([...files].reverse());
  const rotated = run([...files.slice(2), ...files.slice(0, 2)]);
  assert.deepEqual(shuffled, first);
  assert.deepEqual(rotated, first);
  assert.deepEqual(files, snapshot);
  assert.equal(
    first.violationCount,
    Object.values(first.categoryCounts).reduce((a, b) => a + b, 0)
  );
  assert.equal(first.summary.checkedFiles, 6);
  assert.equal(first.summary.checkedNewNames, 5);
  assert.deepEqual(first.summary.limitsUsed, { ...DEFAULT_LIMITS });
});

test('evaluateChanges rejects malformed file records and options', () => {
  assert.throws(() => evaluateChanges(), Error);
  assert.throws(() => run('not-array'), Error);
  assert.throws(() => run([rec('a.ts', { status: 'deleted' })]), Error);
  assert.throws(() => run([rec('a.ts', { lines: -1 })]), Error);
  assert.throws(() => run([rec('a.ts', { lines: 1.5 })]), Error);
  assert.throws(() => run([rec('a.ts', { bytes: undefined })]), Error);
  assert.throws(() => run([rec('a.ts', { baseLines: '3' })]), Error);
  assert.throws(() => run([rec('a.ts', { generated: 'yes' })]), Error);
  assert.throws(() => run([rec('')]), Error);
  assert.throws(() => run([null]), Error);
});

test('CLI --files-json, --limits, --limits-file, --allow-word, atomic --report, --help', (t) => {
  const tmp = makeTempDir(t, 'change-budgets-cli-');
  const filesPath = path.join(tmp, 'files.json');
  const limitsPath = path.join(tmp, 'limits.json');
  const reportPath = path.join(tmp, 'nested', 'out', 'report.json');
  fs.writeFileSync(filesPath, JSON.stringify([rec('src/new-helper.ts', { lines: 30 })]));
  fs.writeFileSync(limitsPath, JSON.stringify({ sourceMaxLines: 50 }));
  const runCli = (args) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { cwd: tmp, encoding: 'utf8' });

  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--base/);

  const failed = runCli([
    '--files-json',
    filesPath,
    '--limits-file',
    limitsPath,
    '--report',
    reportPath,
  ]);
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stdout, /\[filename\] src\/new-helper\.ts:/);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.ok, false);
  assert.equal(report.summary.limitsUsed.sourceMaxLines, 50);

  const allowed = runCli([
    '--files-json',
    filesPath,
    '--limits-file',
    limitsPath,
    '--allow-word',
    'new',
    '--report-only',
  ]);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.match(allowed.stdout, /ok=true/);

  const inline = runCli(['--files-json', filesPath, '--limits', '{"sourceMaxLines":20}']);
  assert.equal(inline.status, 1);
  assert.match(inline.stdout, /\[source\] src\/new-helper\.ts:/);
});

test('git CLI default base from PR_TARGET_REF ignores dirty worktree and passes clean branch', (t) => {
  const repo = makeRepo(t);
  repo.writeLines('src/big.ts', 10);
  repo.writeLines('wave1.test.mjs', 50);
  repo.commitAll('base');
  repo.git('checkout', '-q', '-b', 'feature');
  repo.writeLines('src/big.ts', 12);
  repo.writeLines('src/added.ts', 5);
  repo.commitAll('clean feature commit');
  // Uncommitted local growth must NOT affect results because git show HEAD:path is used.
  repo.writeLines('src/big.ts', 500);

  const reportPath = path.join(repo.tmp, 'out', 'report.json');
  const res = repo.runCli(['--limits', '{"sourceMaxLines":20}', '--report', reportPath], {
    PR_TARGET_REF: 'main',
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /\[check-change-budgets\] ok=true/);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.ok, true);
  assert.equal(report.violationCount, 0);
  assert.equal(report.summary.checkedFiles, 2);
});

test('git CLI fails added blacklisted filename with exit 1 and report-only exits 0', (t) => {
  const repo = makeRepo(t);
  repo.writeLines('README.md', 3);
  repo.commitAll('base');
  repo.git('checkout', '-q', '-b', 'feature');
  repo.writeLines('wave2-test.mjs', 5);
  repo.commitAll('add wave2 file');

  const reportPath = path.join(repo.tmp, 'report.json');
  const strict = repo.runCli(['--base', 'main', '--report', reportPath]);
  assert.equal(strict.status, 1, strict.stderr);
  assert.match(strict.stdout, /\[filename\] wave2-test\.mjs:/);
  assert.match(strict.stdout, /ok=false/);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.ok, false);
  assert.ok(report.categoryCounts.filename >= 1);

  const advisory = repo.runCli(['--base', 'main', '--report', reportPath, '--report-only']);
  assert.equal(advisory.status, 0, advisory.stderr);
  assert.match(advisory.stdout, /\[filename\] wave2-test\.mjs:/);
  assert.equal(JSON.parse(fs.readFileSync(reportPath, 'utf8')).ok, false);
});

test('git CLI ratchets committed baseLines for source files and grandfathers wave1 name', (t) => {
  const repo = makeRepo(t);
  repo.writeLines('src/big.ts', 10);
  repo.writeLines('src/legacy-big.ts', 40);
  repo.writeLines('wave1.test.mjs', 50);
  repo.commitAll('base');
  repo.git('checkout', '-q', '-b', 'feature');
  const limits = '{"sourceMaxLines":20,"testMaxLines":100}';

  repo.writeLines('src/big.ts', 25);
  repo.writeLines('src/legacy-big.ts', 38);
  repo.writeLines('wave1.test.mjs', 52);
  repo.commitAll('grow small file and shrink legacy');
  const failRes = repo.runCli(['--base', 'main', '--limits', limits]);
  assert.equal(failRes.status, 1, failRes.stderr);
  assert.match(failRes.stdout, /\[source\] src\/big\.ts:/);
  assert.doesNotMatch(failRes.stdout, /\[source\] src\/legacy-big\.ts:/);
  assert.doesNotMatch(failRes.stdout, /filename.*wave1/);

  repo.writeLines('src/big.ts', 15);
  repo.writeLines('src/legacy-big.ts', 41);
  repo.commitAll('shrink big and grow oversized legacy');
  const legacyFail = repo.runCli(['--base', 'main', '--limits', limits]);
  assert.equal(legacyFail.status, 1, legacyFail.stderr);
  assert.doesNotMatch(legacyFail.stdout, /\[source\] src\/big\.ts:/);
  assert.match(legacyFail.stdout, /\[source\] src\/legacy-big\.ts:.*ratchet baseline 40/);
});

test('git rename produces R status, flags new destination, and ratchets via oldPath', (t) => {
  const repo = makeRepo(t);
  repo.writeLines('lib/utils.ts', 30);
  repo.writeLines('src/legacy-big.ts', 40);
  repo.commitAll('base');
  repo.git('checkout', '-q', '-b', 'feature');
  repo.git('mv', 'lib/utils.ts', 'lib/old-utils.ts');
  repo.git('mv', 'src/legacy-big.ts', 'src/renamed-big.ts');
  repo.commitAll('rename files');

  const changes = collectChangesFromGit({ baseRef: 'main', cwd: repo.tmp });
  const renamed = changes.find((c) => c.path === 'src/renamed-big.ts');
  assert.equal(renamed.status, 'renamed');
  assert.equal(renamed.oldPath, 'src/legacy-big.ts');
  assert.equal(renamed.baseLines, 40);

  const passRatchet = repo.runCli(['--base', 'main', '--limits', '{"sourceMaxLines":20}']);
  assert.equal(passRatchet.status, 1, passRatchet.stderr); // lib/old-utils.ts triggers filename only
  assert.doesNotMatch(passRatchet.stdout, /\[source\]/);

  repo.writeLines('src/renamed-big.ts', 41);
  repo.commitAll('grow renamed legacy file');
  const grown = repo.runCli(['--base', 'main', '--limits', '{"sourceMaxLines":20}']);
  assert.equal(grown.status, 1);
  assert.match(grown.stdout, /\[source\] src\/renamed-big\.ts:.*ratchet baseline 40/);
});

test('git merge-base isolates branch from later base commits; CLI detects generated files', (t) => {
  const repo = makeRepo(t);
  repo.writeLines('src/keep.ts', 5);
  repo.commitAll('base');
  repo.git('checkout', '-q', '-b', 'feature');
  repo.writeLines('src/ok.ts', 5);
  repo.writeLines('src/api/types.gen.ts', 30);
  repo.write('src/client.ts', `// DO NOT EDIT generated\n${linesOf(29)}`);
  repo.writeLines('src/generated/schema.json', 25);
  repo.commitAll('feature clean source plus generated files');
  repo.git('checkout', '-q', 'main');
  repo.writeLines('wave99.ts', 10);
  repo.commitAll('advance main only');
  repo.git('checkout', '-q', 'feature');

  const collected = collectChangesFromGit({ baseRef: 'main', cwd: repo.tmp });
  assert.ok(!collected.some((c) => c.path === 'wave99.ts'));
  assert.equal(collected.find((c) => c.path === 'src/client.ts').generated, true);
  assert.equal(collected.find((c) => c.path === 'src/api/types.gen.ts').generated, true);
  assert.equal(collected.find((c) => c.path === 'src/generated/schema.json').generated, true);

  const limits = '{"generatedMaxLines":20,"prGeneratedGrowthMaxLines":200}';
  const featureRes = repo.runCli(['--base', 'main', '--limits', limits]);
  assert.equal(featureRes.status, 1, featureRes.stdout + featureRes.stderr);
  assert.doesNotMatch(featureRes.stdout, /wave99|\[source\]/);
  assert.match(featureRes.stdout, /generated=3/);
  assert.match(featureRes.stdout, /pr-generated-growth=0/);

  const growthCap = repo.runCli([
    '--base',
    'main',
    '--limits',
    '{"generatedMaxLines":20,"prGeneratedGrowthMaxLines":50}',
  ]);
  assert.equal(growthCap.status, 1);
  assert.match(growthCap.stdout, /\[pr-generated-growth\].*85/);
});

test('CLI usage and input errors exit 64 on stderr without writing report or scanning git', (t) => {
  const tmp = makeTempDir(t, 'change-budgets-usage-'); // non-git directory: any git call would be wrong
  const reportPath = path.join(tmp, 'report.json');
  const filesJson = path.join(tmp, 'files.json');
  const badRecordsJson = path.join(tmp, 'bad-records.json');
  const limitsJson = path.join(tmp, 'limits.json');
  fs.writeFileSync(filesJson, JSON.stringify([rec('ok.ts')]));
  fs.writeFileSync(badRecordsJson, JSON.stringify([rec('bad.ts', { lines: -1 })]));
  fs.writeFileSync(limitsJson, JSON.stringify({ sourceMaxLines: 10 }));

  const badArgv = [
    ['--bogus', '--report', reportPath],
    ['--base', 'main', '--files-json', filesJson, '--report', reportPath],
    ['--limits', '{"sourceMaxLines":0}', '--report', reportPath],
    ['--limits', 'not-json', '--report', reportPath],
    ['--limits', '{"sourceMaxLines":10}', '--limits-file', limitsJson, '--report', reportPath],
    ['--limits', '{"nope":1}', '--report', reportPath],
    ['--limits', '{"sourceMaxLines":1.5}', '--report', reportPath],
    ['--base', '--report', reportPath],
    ['--base', '', '--report', reportPath],
    ['--allow-word', 'bad/word', '--report', reportPath],
    ['--files-json', badRecordsJson, '--report', reportPath],
    ['--files-json', path.join(tmp, 'missing.json'), '--report', reportPath],
  ];
  for (const args of badArgv) {
    const res = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: tmp, encoding: 'utf8' });
    assert.equal(res.status, 64, `${args.join(' ')} -> ${res.status}: ${res.stderr}`);
    assert.ok(res.stderr.length > 0, args.join(' '));
    assert.equal(fs.existsSync(reportPath), false, args.join(' '));
  }
  assert.ok(!fs.readdirSync(tmp).some((name) => name.endsWith('.tmp')));
});
test('CLI --size-mode report blocks filename violations while reporting size budget overflows', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'change-budgets-size-mode-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const reportPath = path.join(dir, 'report.json');
  const sizeOverflowFiles = [
    { path: 'packages/sample/test/oversized.test.mjs', status: 'added', lines: 4000, bytes: 40000 },
  ];
  const sizeJson = path.join(dir, 'size-only.json');
  fs.writeFileSync(sizeJson, JSON.stringify(sizeOverflowFiles), 'utf8');

  const reportSize = spawnSync(
    process.execPath,
    [SCRIPT, '--files-json', sizeJson, '--size-mode', 'report', '--report', reportPath],
    { encoding: 'utf8' }
  );
  assert.equal(reportSize.status, 0, reportSize.stderr);
  assert.match(reportSize.stdout, /test=1/);
  const savedReport = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(savedReport.categoryCounts.test, 1);

  const enforceSize = spawnSync(
    process.execPath,
    [SCRIPT, '--files-json', sizeJson, '--size-mode', 'enforce'],
    { encoding: 'utf8' }
  );
  assert.equal(enforceSize.status, 1, 'enforce mode still fails size overflow');

  const badNameFiles = [
    { path: 'scripts/wave9-helper.mjs', status: 'added', lines: 10, bytes: 100 },
  ];
  const nameJson = path.join(dir, 'name.json');
  fs.writeFileSync(nameJson, JSON.stringify(badNameFiles), 'utf8');
  const blockedName = spawnSync(
    process.execPath,
    [SCRIPT, '--files-json', nameJson, '--size-mode', 'report'],
    { encoding: 'utf8' }
  );
  assert.equal(blockedName.status, 1, 'report size mode must still block blacklisted filenames');
  assert.match(blockedName.stdout, /filename=1/);
});

test('CLI --size-mode rejects unknown values and repeated flags with exit 64', () => {
  const badValue = spawnSync(process.execPath, [SCRIPT, '--size-mode', 'warn'], {
    encoding: 'utf8',
  });
  assert.equal(badValue.status, 64);
  const repeated = spawnSync(
    process.execPath,
    [SCRIPT, '--size-mode', 'report', '--size-mode', 'enforce'],
    { encoding: 'utf8' }
  );
  assert.equal(repeated.status, 64);
});

test('generatedWarnLines warns above warning ceiling without failing enforce or report modes', (t) => {
  const bigGenerated = rec('src/generated/large-index.ts', {
    generated: true,
    lines: 6500,
    bytes: 200_000,
    baseLines: 0,
    baseBytes: 0,
  });
  const res = run([bigGenerated]);
  assert.equal(res.ok, true);
  assert.equal(res.violationCount, 0);
  assert.equal(res.warningCount, 1);
  assert.equal(res.warnings[0].rule, 'generatedWarnLines');
  assert.equal(res.warnings[0].limit, 6000);

  assert.equal(run([bigGenerated], { limits: { generatedWarnLines: 7000 } }).warningCount, 0);
  assert.throws(() => run([], { limits: { generatedWarnLines: 0 } }), Error);

  const tmp = makeTempDir(t, 'change-budgets-warn-cli-');
  const filesJson = path.join(tmp, 'files.json');
  const reportPath = path.join(tmp, 'report.json');
  fs.writeFileSync(filesJson, JSON.stringify([bigGenerated]));
  const args = [
    SCRIPT,
    '--files-json',
    filesJson,
    '--limits',
    '{"generatedWarnLines":100}',
    '--report',
    reportPath,
  ];
  for (const extra of [[], ['--size-mode', 'report']]) {
    const proc = spawnSync(process.execPath, [...args, ...extra], { encoding: 'utf8' });
    assert.equal(proc.status, 0, proc.stderr);
    assert.ok(proc.stdout.includes('[warn:generated] src/generated/large-index.ts'));
    assert.ok(proc.stdout.includes('warnings=1'));
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    assert.equal(report.ok, true);
    assert.equal(report.warningCount, 1);
  }
});

test('isGeneratedContent classifies src/generated paths and self-declared JSON manifests as generated', () => {
  assert.equal(
    isGeneratedContent('packages/x/src/generated/loader.ts', 'export const x = 1;\n'),
    true
  );
  assert.equal(
    isGeneratedContent(
      'packages/x/data/manifest.json',
      '{\n  "generated": true,\n  "count": 1\n}\n'
    ),
    true
  );
  assert.equal(isGeneratedContent('packages/x/src/manual.ts', 'export const x = 1;\n'), false);
});

test('isGeneratedContent ignores auto-generated strings embedded in code literals but honors comment headers', () => {
  assert.equal(
    isGeneratedContent(
      'scripts/release/smoke-host.mjs',
      "const PREFIX = '/* This file is auto-generated by tool. */\n';\n"
    ),
    false
  );
  assert.equal(
    isGeneratedContent(
      'scripts/release/smoke-host.mjs',
      '// Generated host. DO NOT EDIT by hand.\nexport const x = 1;\n'
    ),
    true
  );
  assert.equal(isGeneratedContent('data/items.json', '{"generated":true,"items":[]}\n'), true);
  assert.equal(isGeneratedContent('data/items.json', '{"generated":false}\n'), false);
});

test('noNewInternalRecords blocks added and renamed-into records paths in both size modes with allow-path escape hatch', (t) => {
  for (const mode of ['enforce', 'report']) {
    const added = run([rec('internal/records/2026-12-24-one-off-debug.md')], { sizeMode: mode });
    assert.equal(added.ok, false, mode);
    assert.equal(added.categoryCounts['records-policy'], 1, mode);
    assert.equal(added.violations[0].rule, 'noNewInternalRecords');

    const renamed = run(
      [rec('internal/records/moved.md', { status: 'renamed', oldPath: 'docs/moved.md' })],
      { sizeMode: mode }
    );
    assert.equal(renamed.categoryCounts['records-policy'], 1, mode);
  }

  // Modified existing records and files outside internal/records are unaffected.
  assert.equal(run([rec('internal/records/README.md', { status: 'modified' })]).ok, true);
  assert.equal(run([rec('internal/governance/intake-rule-doc.md')]).ok, true);

  // Explicit allow-path review hatch permits a reviewed ADR record.
  const allowed = run([rec('internal/records/2026-12-24-reviewed-adr.md')], {
    filenamePolicy: { allowedPaths: ['internal/records/2026-12-24-reviewed-adr.md'] },
  });
  assert.equal(allowed.ok, true, JSON.stringify(allowed.violations));

  // End-to-end CLI in --size-mode report must exit 1 on new records (matches CI Step 8 usage).
  const tmp = makeTempDir(t, 'cb-records-intake-');
  const goodJson = path.join(tmp, 'good.json');
  const badJson = path.join(tmp, 'bad.json');
  fs.writeFileSync(goodJson, JSON.stringify([rec('internal/governance/intake-rule-doc.md')]));
  fs.writeFileSync(badJson, JSON.stringify([rec('internal/records/2026-12-24-debug.md')]));
  const goodCli = spawnSync(
    process.execPath,
    [SCRIPT, '--files-json', goodJson, '--size-mode', 'report'],
    { encoding: 'utf8' }
  );
  assert.equal(goodCli.status, 0, goodCli.stderr + goodCli.stdout);
  const badCli = spawnSync(
    process.execPath,
    [SCRIPT, '--files-json', badJson, '--size-mode', 'report'],
    { encoding: 'utf8' }
  );
  assert.equal(badCli.status, 1, badCli.stderr + badCli.stdout);
  assert.match(badCli.stdout, /noNewInternalRecords/);
});
