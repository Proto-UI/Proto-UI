import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { inspectPackedTarball } from '../inspect-packed-tarball.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'proto-inspection-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'package'));
  const manifest = { name: 'inspection-fixture', version: '1.2.3' };
  writeFileSync(join(root, 'package/package.json'), JSON.stringify(manifest));
  const bytes = childProcess.execFileSync('tar', ['-czf', '-', '-C', root, 'package/package.json']);
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  return { bytes, expected: { ...manifest, integrity } };
}

test('inspection disables update checks and isolates the installed npm parser', (t) => {
  const { bytes, expected } = fixture(t);
  const exec = childProcess.execFileSync;
  const npm = t.mock.method(childProcess, 'execFileSync', (command, args, options) => {
    assert.equal(command, 'npm');
    assert.deepEqual(args.slice(0, 2), ['pack', './archive.tgz']);
    for (const flag of [
      '--json',
      '--dry-run',
      '--offline',
      '--ignore-scripts',
      '--no-update-notifier',
    ]) {
      assert.ok(args.includes(flag), flag);
    }
    assert.deepEqual(options.env, {
      PATH: process.env.PATH,
      HOME: options.cwd,
      NODE_OPTIONS: '--jitless',
    });
    assert.deepEqual(options.stdio, ['ignore', 'pipe', 'pipe']);
    for (const flag of ['--cache', '--userconfig', '--globalconfig']) {
      const index = args.indexOf(flag);
      assert.notEqual(index, -1, flag);
      const path = args[index + 1];
      assert.equal(dirname(path), options.cwd);
      if (flag !== '--cache') assert.equal(readFileSync(path, 'utf8'), '');
    }
    return exec(command, args, options);
  });
  syncBuiltinESMExports();
  try {
    assert.deepEqual(inspectPackedTarball(bytes), expected);
    assert.equal(npm.mock.callCount(), 1);
  } finally {
    npm.mock.restore();
    syncBuiltinESMExports();
  }
});

test('concurrent inspections return the embedded identity and digest', async (t) => {
  const { bytes, expected } = fixture(t);
  const inspector = new URL('../inspect-packed-tarball.mjs', import.meta.url).href;
  const script = `import { inspectPackedTarball } from ${JSON.stringify(inspector)};
    console.log(JSON.stringify(inspectPackedTarball(Buffer.from(process.argv[1], 'base64'))));`;
  const args = ['--input-type=module', '-e', script, bytes.toString('base64')];
  const exec = promisify(childProcess.execFile);
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      const { stdout } = await exec(process.execPath, args, { timeout: 30000 });
      assert.deepEqual(JSON.parse(stdout), expected);
    })
  );
});
