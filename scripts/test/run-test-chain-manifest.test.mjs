import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ENTRY_TAGS, selectManifestSteps } from './run-test-manifest.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const wrapperPath = fileURLToPath(new URL('./run-test-manifest.mjs', import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const pkg = readJson(path.join(repoRoot, 'package.json'));
const manifest = readJson(fileURLToPath(new URL('./test-chain-manifest.json', import.meta.url)));

const LAYERS = [
  'unit',
  'contract',
  'integration',
  'browser',
  'compiler',
  'app',
  'runtime',
  'consumer',
  'release',
];
const LAYER_SCRIPT_TO_LAYER = {
  'test:unit': 'unit',
  'test:contract': 'contract',
  'test:integration': 'integration',
  'test:browser': 'browser',
  'test:compiler': 'compiler',
  'test:consumer': 'consumer',
};

const entrySteps = (tag) => selectManifestSteps(manifest, tag);
const scriptRefs = (steps) =>
  steps
    .filter((s) => Array.isArray(s.args) && s.args.includes('-s'))
    .map((s) => s.args[s.args.indexOf('-s') + 1]);

function assertAcyclic(steps) {
  const ids = new Set(steps.map((s) => s.id));
  const done = new Set();
  let progress = true;
  while (progress && done.size < steps.length) {
    progress = false;
    for (const s of steps) {
      if (done.has(s.id)) continue;
      const deps = (s.dependsOn ?? []).filter((d) => ids.has(d));
      if (deps.every((d) => done.has(d))) {
        done.add(s.id);
        progress = true;
      }
    }
  }
  assert.equal(done.size, steps.length, 'dependency graph must be acyclic');
}

test('manifest is a non-empty top-level array with unique ids and fail-closed step schemas', () => {
  assert.ok(Array.isArray(manifest) && manifest.length > 0);
  const ids = manifest.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'step ids must be unique');
  const idSet = new Set(ids);
  for (const s of manifest) {
    assert.equal(s.shell, false, `${s.id} must set shell:false`);
    assert.equal(typeof s.command, 'string');
    assert.match(s.command, /^\S+$/, `${s.id} command must be one binary`);
    assert.ok(Array.isArray(s.args) && s.args.every((a) => typeof a === 'string'));
    for (const token of [s.command, ...s.args]) {
      assert.ok(
        !token.includes('&&') && !/[|>;]/.test(token),
        `${s.id} has shell syntax: ${token}`
      );
    }
    assert.ok(Array.isArray(s.layers));
    assert.ok(
      s.layers.every((l) => LAYERS.includes(l)),
      `${s.id} invalid layer`
    );
    assert.equal(new Set(s.layers).size, s.layers.length);
    assert.ok(Number.isSafeInteger(s.estimatedDurationMs) && s.estimatedDurationMs > 0);
    assert.equal(typeof s.network, 'boolean');
    assert.equal(typeof s.browser, 'boolean');
    assert.equal(typeof s.prAllowed, 'boolean');
    assert.ok(Array.isArray(s.dependsOn));
    assert.equal(new Set(s.dependsOn).size, s.dependsOn.length);
    for (const d of s.dependsOn) {
      assert.ok(idSet.has(d) && d !== s.id, `${s.id} bad dependsOn ${d}`);
    }
    assert.ok(
      Number.isSafeInteger(s.timeoutMs) && s.timeoutMs >= 3 * s.estimatedDurationMs,
      `${s.id} timeoutMs must leave >=3x measured margin`
    );
    assert.ok(Array.isArray(s.entry) && s.entry.length > 0, `${s.id} needs entry tags`);
    assert.ok(s.entry.every((e) => ENTRY_TAGS.includes(e)));
    assert.equal(new Set(s.entry).size, s.entry.length);
  }
});

test('dependency graph is acyclic and entry selections prune cleanly without duplicate checks', () => {
  assertAcyclic(manifest);
  for (const tag of ENTRY_TAGS) {
    const steps = entrySteps(tag);
    assert.ok(steps.length > 0, `${tag} entry must be non-empty`);
    const ids = new Set(steps.map((s) => s.id));
    assert.equal(ids.size, steps.length);
    const signatures = new Set(steps.map((s) => JSON.stringify([s.command, s.args])));
    assert.equal(signatures.size, steps.length, `${tag} runs a check twice`);
    for (const s of steps) {
      assert.ok(
        s.dependsOn.every((d) => ids.has(d)),
        `${tag} dangling pruned dep on ${s.id}`
      );
    }
    assertAcyclic(steps);
  }
});

test('required package.json scripts exist and entry point command sets are pairwise distinct', () => {
  const required = [
    'test',
    'test:governance',
    'test:all',
    'test:app',
    'test:runtime',
    'test:release',
    ...Object.keys(LAYER_SCRIPT_TO_LAYER),
    'dev:test',
    'check:pr',
    'check:release',
    'format:check',
  ];
  for (const name of required) {
    assert.equal(typeof pkg.scripts[name], 'string', `missing script ${name}`);
    assert.ok(pkg.scripts[name].length > 0, `empty script ${name}`);
    assert.ok(!/\becho\b/.test(pkg.scripts[name]), `${name} must not be an echo placeholder`);
  }
  assert.equal(pkg.scripts['test:app'], 'node --test packages/app/test/*.node-test.mjs');
  assert.equal(pkg.scripts['test:release'], 'node --test scripts/release/test/*.test.mjs');

  assert.notEqual(pkg.scripts.test, pkg.scripts['test:all']);
  assert.notDeepEqual(
    entrySteps('default').map((s) => s.id),
    entrySteps('all').map((s) => s.id)
  );

  const loops = ['dev:test', 'check:pr', 'check:release'].map((name) => pkg.scripts[name]);
  assert.equal(new Set(loops).size, 3, 'dev/pr/release script strings must differ');
  const sets = ['dev', 'pr', 'release', 'default', 'all'].map((tag) =>
    entrySteps(tag)
      .map((s) => s.id)
      .sort()
      .join('|')
  );
  assert.equal(new Set(sets).size, sets.length, 'every entry must select a distinct step set');

  const layerCommands = Object.keys(LAYER_SCRIPT_TO_LAYER).map((name) => pkg.scripts[name]);
  assert.equal(new Set(layerCommands).size, 6, 'six layer scripts must be distinct');
});

test('every -s script and file reference resolves and every runner invocation passes --steps-json', () => {
  const directLoopScripts = new Set(['test', 'dev:test', 'check:pr', 'check:release']);
  for (const s of manifest) {
    if (s.args.includes('-s')) {
      const name = s.args[s.args.indexOf('-s') + 1];
      assert.ok(Object.hasOwn(pkg.scripts, name), `${s.id} references missing script ${name}`);
      assert.ok(!directLoopScripts.has(name), `${s.id} must not recurse into loop ${name}`);
      if (name === 'test:all') {
        assert.equal(
          s.id,
          'test:all',
          'only the explicit test:all release bridge may call test:all'
        );
        assert.deepEqual(s.entry, ['release'], 'test:all bridge only runs in check:release');
      }
    }
    for (const arg of s.args) {
      if (/^(?:scripts|packages|internal|apps)\//.test(arg)) {
        assert.ok(existsSync(path.resolve(repoRoot, arg)), `${s.id} missing path ${arg}`);
      }
    }
  }
  const runnerInvocations = Object.entries(pkg.scripts).filter(
    ([, cmd]) => cmd.includes('run-test-chain.mjs') || cmd.includes('run-test-manifest.mjs')
  );
  assert.ok(runnerInvocations.length >= 5);
  for (const [name, cmd] of runnerInvocations) {
    const m = /(?:^|\s)--steps-json(?:=|\s+)(\S+)/.exec(cmd);
    assert.ok(m, `${name} runner invocation must pass --steps-json`);
    const target = path.resolve(repoRoot, m[1]);
    assert.ok(existsSync(target), `${name} --steps-json file must exist`);
    const parsed = readJson(target);
    assert.ok(Array.isArray(parsed) && parsed.length > 0, `${name} --steps-json must be an array`);
    assert.doesNotMatch(cmd, /\bpnpm(?:@[\w.]+)?\s+(?:-s\s+)?test(?:\s|$)/);
  }
});

test('manifest runner wrapper runs run-test-chain.mjs non-short-circuit and fails closed on CLI errors', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'manifest-chain-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ranMarker = path.join(dir, 'later.ran');
  const blockedMarker = path.join(dir, 'dependent.ran');
  const excludedMarker = path.join(dir, 'excluded.ran');
  const fixture = [
    {
      id: 'first',
      command: process.execPath,
      args: ['-e', 'process.exit(7)'],
      shell: false,
      dependsOn: [],
      entry: ['default'],
    },
    {
      id: 'independent-later',
      command: process.execPath,
      args: ['-e', `require("fs").writeFileSync(${JSON.stringify(ranMarker)}, "1")`],
      shell: false,
      dependsOn: [],
      entry: ['default'],
    },
    {
      id: 'blocked-dependent',
      command: process.execPath,
      args: ['-e', `require("fs").writeFileSync(${JSON.stringify(blockedMarker)}, "1")`],
      shell: false,
      dependsOn: ['first'],
      entry: ['default'],
    },
    {
      id: 'other-entry-only',
      command: process.execPath,
      args: ['-e', `require("fs").writeFileSync(${JSON.stringify(excludedMarker)}, "1")`],
      shell: false,
      dependsOn: [],
      entry: ['pr'],
    },
  ];
  const fixturePath = path.join(dir, 'steps.json');
  writeFileSync(fixturePath, JSON.stringify(fixture));
  const okRun = spawnSync(
    process.execPath,
    [wrapperPath, '--steps-json', fixturePath, '--entry', 'default'],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30000,
    }
  );
  assert.equal(okRun.status, 1, okRun.stderr || okRun.stdout);
  assert.equal(existsSync(ranMarker), true, 'unrelated later step must still run after failure');
  assert.equal(existsSync(blockedMarker), false, 'dependent of failed step must not run');
  assert.equal(existsSync(excludedMarker), false, 'step tagged for another entry must not run');
  assert.match(okRun.stdout, /\[3\/3\] blocked-dependent:/);
  assert.doesNotMatch(okRun.stdout, /\[\d+\/4\]/, 'runner must receive filtered steps only');
  const cliDupJson = spawnSync(
    process.execPath,
    [wrapperPath, '--steps-json', fixturePath, '--steps-json', fixturePath, '--entry', 'default'],
    { cwd: repoRoot, encoding: 'utf8', timeout: 30000 }
  );
  assert.equal(cliDupJson.status, 64, 'duplicate --steps-json must fail closed with exit 64');

  for (const badArgs of [
    ['--entry', 'default'],
    ['--steps-json', fixturePath],
    ['--steps-json', fixturePath, '--entry', 'default', '--bogus'],
    ['--steps-json', fixturePath, '--entry', 'missing-entry'],
  ]) {
    const bad = spawnSync(process.execPath, [wrapperPath, ...badArgs], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(bad.status, 64, `expected exit 64 for ${badArgs.join(' ')}`);
  }

  assert.throws(() => selectManifestSteps(fixture, 'missing-entry'), /No steps/);
  assert.throws(
    () =>
      selectManifestSteps(
        [fixture[0], { ...fixture[0], id: 'other', dependsOn: ['ghost'] }],
        'default'
      ),
    /Unknown dependency/
  );
  assert.throws(
    () => selectManifestSteps([fixture[0], { ...fixture[0], id: 'dup-cmd' }], 'default'),
    /Duplicate check in entry/
  );
});

test('layer coverage includes all nine layer dimensions plus default and loop contracts hold', () => {
  const layers = new Set(manifest.flatMap((s) => s.layers));
  for (const l of LAYERS) assert.ok(layers.has(l), `manifest missing layer ${l}`);
  const entries = new Set(manifest.flatMap((s) => s.entry));
  for (const e of ENTRY_TAGS) assert.ok(entries.has(e), `manifest missing entry ${e}`);
  assert.ok(entries.has('default'));

  for (const [scriptName, layer] of Object.entries(LAYER_SCRIPT_TO_LAYER)) {
    const matches = manifest.filter(
      (s) => scriptRefs([s])[0] === scriptName && s.layers.includes(layer)
    );
    assert.ok(matches.length > 0, `${scriptName} must have a manifest step in layer ${layer}`);
    assert.ok(
      matches.some((s) => s.entry.some((e) => e !== 'all')),
      `${scriptName} must be wired into a non-all entry`
    );
  }

  const defaultSteps = entrySteps('default');
  for (const s of defaultSteps) {
    assert.equal(s.prAllowed, true, `${s.id} in default test must be prAllowed`);
    assert.equal(s.network, false, `${s.id} in default test must be offline/local`);
  }
  const defaultRefs = scriptRefs(defaultSteps);
  for (const forbidden of [
    'check:website-production-bundle',
    'docs:build',
    'release:smoke:react',
    'release:smoke:cli',
    'test:runtime',
  ]) {
    assert.ok(!defaultRefs.includes(forbidden), `default test must exclude ${forbidden}`);
  }

  const devSteps = entrySteps('dev');
  const devRefs = scriptRefs(devSteps);
  assert.ok(devRefs.includes('test:unit'), 'dev:test includes fast package unit tests');
  assert.ok(devRefs.includes('check:types:workspace'), 'dev:test includes workspace type check');
  const devTypes = devSteps.find((s) => scriptRefs([s])[0] === 'check:types:workspace');
  assert.ok(devTypes.dependsOn.includes('prepare:styles'), 'dev types depends on style generation');
  assert.equal(devSteps.filter((s) => s.layers.includes('integration')).length, 1);

  const prSteps = entrySteps('pr');
  const prRefs = scriptRefs(prSteps);
  assert.ok(prRefs.includes('format:check'));
  assert.ok(pkg.scripts['format:check'].includes('--check'));
  assert.ok(!pkg.scripts['format:check'].includes('--write'));
  assert.ok(prRefs.includes('check:types:workspace'));
  const prTypes = prSteps.find((s) => scriptRefs([s])[0] === 'check:types:workspace');
  assert.ok(prTypes.dependsOn.includes('prepare:styles'), 'pr types depends on style generation');
  assert.ok(prRefs.includes('check:architecture-boundary'));
  assert.ok(prRefs.includes('check:public-docs') || prRefs.includes('check:repository-docs'));
  assert.ok(
    [
      'check:styles:preset',
      'check:component-presets',
      'check:styles:variant-order',
      'check:package-manifests',
    ].some((name) => prRefs.includes(name))
  );

  const govSegs = pkg.scripts['test:governance'].split(' && ');
  assert.equal(govSegs.length, 19);
  const govNames = govSegs.map((seg) => {
    const m = /^corepack pnpm@10\.32\.1 -s ([\w:-]+)$/.exec(seg);
    assert.ok(m, `unexpected governance segment: ${seg}`);
    return m[1];
  });
  assert.equal(govNames.at(-1), 'test:runtime');
  assert.equal(govNames.filter((n) => n === 'test:public-docs').length, 1);
  const allRefs = scriptRefs(entrySteps('all'));
  assert.deepEqual(allRefs, govNames);
  assert.equal(manifest.find((s) => s.id === 'test:runtime').timeoutMs, 21600000);

  const releaseSteps = entrySteps('release');
  const releaseRefs = scriptRefs(releaseSteps);
  // Full test denominator is referenced ONCE via test:all and none of its 19 steps
  // are duplicated as sibling steps inside check:release.
  assert.equal(releaseRefs.filter((n) => n === 'test:all').length, 1);
  for (const name of govNames) {
    assert.ok(!releaseRefs.includes(name), `check:release duplicates test:all step ${name}`);
  }
  // Release asset check, version governance and docs build execute inside that
  // single test:all denominator exactly once.
  assert.equal(allRefs.filter((n) => n === 'check:release-version').length, 1);
  assert.equal(allRefs.filter((n) => n === 'release:assets:check').length, 1);
  assert.ok(
    allRefs.includes('docs:build') ||
      (allRefs.includes('check:website-production-bundle') &&
        pkg.scripts['check:website-production-bundle'].includes('docs:build')),
    'test:all denominator must execute a real docs build'
  );
  for (const extra of [
    'build:packages',
    'check:package-budgets',
    'release:smoke:react',
    'release:smoke:cli',
  ]) {
    assert.equal(releaseRefs.filter((n) => n === extra).length, 1, `missing ${extra}`);
  }
});
