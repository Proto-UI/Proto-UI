import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { PROTO_TARGETS } from '../src/ir.ts';
import { COMPILER_STATUS } from '../src/index.ts';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));

test('availability distinguishes native targets from the experimental Flutter probe', () => {
  assert.equal(COMPILER_STATUS.legacyImplementation, 'retired');
  // Program-specific analysis can finish without establishing full authoring-language coverage.
  assert.deepEqual(COMPILER_STATUS.frontend, {
    implementation: 'partial',
    analysisComplete: false,
    languageVersion: '0.4',
  });
  assert.deepEqual(Object.keys(COMPILER_STATUS.targets), PROTO_TARGETS);
  assert.equal(COMPILER_STATUS.targets.flutter, 'probe');
  for (const target of PROTO_TARGETS) {
    if (target !== 'flutter') assert.equal(COMPILER_STATUS.targets[target], 'partial', target);
  }
  assert.ok(Object.isFrozen(PROTO_TARGETS));
  assert.ok(Object.isFrozen(COMPILER_STATUS));
  assert.ok(Object.isFrozen(COMPILER_STATUS.frontend));
  assert.ok(Object.isFrozen(COMPILER_STATUS.targets));
});

test('published Core accepts every compiler target for task externs and rejects unknown ids', async () => {
  const { PROTO_TARGETS: published } = await import('@proto.ui/core');
  const { declareExtern } = await import('@proto.ui/core/authoring');
  assert.deepEqual(published, PROTO_TARGETS);
  assert.ok(Object.isFrozen(published));
  const command = (targets) =>
    declareExtern({
      name: 'read',
      async: true,
      lifetime: 'task',
      effect: 'after-state-commit',
      targets,
    });
  assert.ok(command(PROTO_TARGETS));
  for (const targets of [[], [...PROTO_TARGETS, 'unknown']])
    assert.throws(() => command(targets), /Invalid extern targets/);
});

test('the CLI prints usage for --help and exits 64 on unknown commands', () => {
  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0, help.stderr);
  assert.equal(help.stderr, '');
  assert.match(help.stdout, /Usage: proto-compiler/);
  const unknown = spawnSync(process.execPath, [cli, 'nope'], { encoding: 'utf8' });
  assert.equal(unknown.status, 64);
  assert.equal(unknown.stdout, '');
  assert.match(unknown.stderr, /Unknown command: nope/);
});

test('the CLI exposes status without claiming compilation', () => {
  const result = spawnSync(process.execPath, [cli, '--status'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), COMPILER_STATUS);
});

test('an unavailable source never publishes a component', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-compiler-retired-'));
  try {
    const source = path.join(directory, 'missing.proto.ts');
    const output = path.join(directory, 'generated');
    const result = spawnSync(
      process.execPath,
      [cli, 'compile', source, '--target', 'react', '--out', output],
      {
        cwd: directory,
        encoding: 'utf8',
      }
    );
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /missing\.proto\.ts/);
    assert.equal(existsSync(output), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
