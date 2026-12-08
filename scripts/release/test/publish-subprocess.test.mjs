import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { buildPrerequisitePackages, ROOT_DIR, stagePackage, stagePackages } from '../lib.mjs';

const posixOnly = { skip: process.platform === 'win32' };

function nativeFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'proto-ui-release-subprocess-'));
  const previousPath = process.env.PATH;
  t.after(() => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    rmSync(root, { recursive: true, force: true });
  });
  const bin = join(root, 'bin');
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, 'node'));
  process.env.PATH = bin;

  const dir = join(root, 'package');
  mkdirSync(join(dir, 'dist'), { recursive: true });
  writeFileSync(join(dir, 'dist/index.js'), 'export const value = 42;\n');
  const pkg = {
    name: '@proto.ui/native-release-fixture',
    version: '0.0.0-native-test.0',
    dir,
    relDir: 'private-native-release-fixture',
    distExport: true,
    manifest: {
      name: '@proto.ui/native-release-fixture',
      type: 'module',
      scripts: { build: 'not executed by this fixture' },
      exports: { '.': './dist/index.js' },
    },
  };
  return {
    root,
    pkg,
    options: { outDir: join(root, 'stage'), version: pkg.version, dryRun: true },
    command(name, body) {
      writeFileSync(join(bin, name), `#!${process.execPath}\n${body}\n`, { mode: 0o700 });
    },
  };
}

test('staging rejects an entry consisting only of self re-exports', posixOnly, (t) => {
  const { pkg, options } = nativeFixture(t);
  for (const entry of [
    'export * from "./index.js";\n',
    '"use strict";\n/* generated barrel */\nexport *\n  from "./nested/../index.js";\n',
  ]) {
    writeFileSync(join(pkg.dir, 'dist/index.js'), entry);
    assert.throws(() => stagePackage(pkg, { ...options, dryRun: false }), /self-referencing stub/);
  }
});

test('staging retains useful exports beside a redundant self re-export', posixOnly, async (t) => {
  const { pkg, options } = nativeFixture(t);
  writeFileSync(
    join(pkg.dir, 'dist/index.js'),
    "export * from './index.js'; export const value = 42;\n"
  );
  const staged = stagePackage(pkg, { ...options, dryRun: false });
  const entry = await import(pathToFileURL(join(staged.stageDir, 'dist/index.js')).href);
  assert.equal(entry.value, 42);
});

test('missing prerequisite executable fails before release staging', posixOnly, (t) => {
  const fixture = nativeFixture(t);
  const [build] = buildPrerequisitePackages([fixture.pkg]);
  assert.notEqual(build.code, 0);
  assert.match(build.diagnostics.join('\n'), /ENOENT/);

  const outDir = join(fixture.root, 'must-not-stage');
  const result = spawnSync(
    process.execPath,
    [
      join(ROOT_DIR, 'scripts/release/publish.mjs'),
      '--dry-run',
      '--only',
      '@proto.ui/core',
      '--out-dir',
      outDir,
    ],
    { encoding: 'utf8', timeout: 10000 }
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ENOENT/);
  assert.equal(existsSync(outDir), false);
});

test('the release command validates the batch and preserves earlier staging', posixOnly, (t) => {
  const fixture = nativeFixture(t);
  for (const path of [
    'scripts/release/publish.mjs',
    'scripts/release/lib.mjs',
    'scripts/release/governance.mjs',
    'scripts/release/version-utils.mjs',
    'scripts/release/check-release-tag.mjs',
    'scripts/release/npm-cli-preflight.mjs',
    'scripts/release/npm-registry-adapter.mjs',
    'scripts/release/promotion-store.mjs',
    'scripts/release/registry-readback.mjs',
    'scripts/release/stage-release-tarballs.mjs',
    'scripts/release/inspect-packed-tarball.mjs',
    'scripts/release/stored-tag-promotion.mjs',
    'scripts/release/tag-promotion.mjs',
    'scripts/release/two-phase-publish.mjs',
    'scripts/build/proto-source.mjs',
  ]) {
    const target = join(fixture.root, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(ROOT_DIR, path), target);
  }
  writeFileSync(join(fixture.root, 'package.json'), '{"packageManager":"pnpm@10.32.1"}');
  writeFileSync(join(fixture.root, 'VERSION'), '1.0.0\n');
  const modules = join(fixture.root, 'node_modules');
  mkdirSync(modules);
  symlinkSync(join(ROOT_DIR, 'node_modules/typescript'), join(modules, 'typescript'), 'dir');
  for (const name of ['first', 'second']) {
    const dir = join(fixture.root, 'packages', name);
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(join(dir, 'dist/index.js'), 'export const value = 42;\n');
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        name: `@proto.ui/${name}`,
        version: '1.0.0',
        type: 'module',
        license: 'MIT',
        exports: { '.': name === 'first' ? './dist/index.js' : './dist/late.js' },
      })
    );
  }

  const attempts = join(fixture.root, 'attempts');
  fixture.command(
    'npm',
    `import { appendFileSync, readFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(attempts)}, JSON.parse(readFileSync('package.json')).name + '\\n');`
  );
  const run = (outDir) =>
    spawnSync(process.execPath, ['scripts/release/publish.mjs', '--dry-run', '--out-dir', outDir], {
      cwd: fixture.root,
      encoding: 'utf8',
      timeout: 10000,
    });

  const failed = run(join(fixture.root, 'failed'));
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /Stage export validation failed for @proto\.ui\/second/);
  assert.equal(existsSync(attempts), false);

  writeFileSync(join(fixture.root, 'packages/second/dist/late.js'), 'export {};\n');
  const retained = join(fixture.root, 'retained');
  mkdirSync(retained);
  const ready = run(retained);
  assert.equal(ready.status, 0, ready.stderr);
  assert.equal(readFileSync(attempts, 'utf8'), '@proto.ui/first\n@proto.ui/second\n');

  const receipt = join(retained, 'previous-receipt.json');
  writeFileSync(receipt, '{"stage":"earlier"}\n');
  const refused = run(retained);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Release staging directory must be empty/);
  assert.equal(readFileSync(receipt, 'utf8'), '{"stage":"earlier"}\n');
  assert.equal(readFileSync(attempts, 'utf8'), '@proto.ui/first\n@proto.ui/second\n');
});

test('a terminated prerequisite cannot report a successful build', posixOnly, (t) => {
  const fixture = nativeFixture(t);
  fixture.command('corepack', "process.kill(process.pid, 'SIGTERM');");

  const [build] = buildPrerequisitePackages([fixture.pkg]);
  assert.notEqual(build.code, 0);
  assert.match(build.diagnostics.join('\n'), /SIGTERM/);
});

for (const code of [0, 7]) {
  test(`a prerequisite retains its normal exit ${code}`, posixOnly, (t) => {
    const fixture = nativeFixture(t);
    fixture.command('corepack', `process.exit(${code});`);

    const [build] = buildPrerequisitePackages([fixture.pkg]);
    assert.equal(build.code, code);
    assert.deepEqual(build.diagnostics, []);
  });
}

test('missing npm executable rejects the staged publication', posixOnly, (t) => {
  const fixture = nativeFixture(t);

  assert.throws(() => stagePackage(fixture.pkg, fixture.options), /ENOENT/);
});

test(
  'publication termination precedes dry-run exemptions and rate-limit retries',
  posixOnly,
  (t) => {
    const fixture = nativeFixture(t);
    const attempts = join(fixture.root, 'attempts');
    fixture.command(
      'npm',
      `import { appendFileSync, writeSync } from 'node:fs';
appendFileSync(${JSON.stringify(attempts)}, 'publish\\n');
writeSync(2, 'cannot publish over the previously published versions; 429 rate limit\\n');
process.kill(process.pid, 'SIGTERM');`
    );

    assert.throws(
      () =>
        stagePackage(fixture.pkg, {
          ...fixture.options,
          maxPublishRetries: 2,
          retryDelayMs: 0,
        }),
      /SIGTERM/
    );
    assert.equal(readFileSync(attempts, 'utf8'), 'publish\n');
  }
);

test('a normal zero publication exit completes exactly one owned child', posixOnly, (t) => {
  const fixture = nativeFixture(t);
  const attempts = join(fixture.root, 'attempts');
  fixture.command(
    'npm',
    `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(attempts)}, JSON.stringify(process.argv.slice(2)) + '\\n');`
  );

  const result = stagePackage(fixture.pkg, fixture.options);
  assert.equal(result.publishResult.code, 0);
  assert.equal(result.publishResult.attempt, 1);
  assert.equal(result.publishResult.alreadyPublished, false);
  assert.deepEqual(JSON.parse(readFileSync(attempts, 'utf8')), [
    'publish',
    '--access',
    'public',
    '--tag',
    'latest',
    '--dry-run',
  ]);
});

test('a normal non-rate-limit failure does not retry', posixOnly, (t) => {
  const fixture = nativeFixture(t);
  const attempts = join(fixture.root, 'attempts');
  fixture.command(
    'npm',
    `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(attempts)}, 'publish\\n');
console.error('owned child exit 7');
process.exit(7);`
  );

  assert.throws(
    () => stagePackage(fixture.pkg, { ...fixture.options, retryDelayMs: 0 }),
    /owned child exit 7/
  );
  assert.equal(readFileSync(attempts, 'utf8'), 'publish\n');
});

test(
  'dry-run treats already-published as ok while stagePackages rejects direct publish',
  posixOnly,
  (t) => {
    const fixture = nativeFixture(t);
    const attempts = join(fixture.root, 'attempts');
    fixture.command(
      'npm',
      `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(attempts)}, JSON.stringify(process.argv.slice(2)) + '\\n');
console.error('cannot publish over the previously published versions');
process.exit(7);`
    );

    const result = stagePackage(fixture.pkg, {
      ...fixture.options,
      dryRun: true,
      publish: false,
      retryDelayMs: 0,
    });
    assert.equal(result.publishResult.code, 0);
    assert.equal(result.publishResult.alreadyPublished, true);
    assert.equal(result.publishResult.attempt, 1);
    const args = JSON.parse(readFileSync(attempts, 'utf8'));
    assert.equal(args.includes('--dry-run'), true);

    assert.throws(
      () =>
        stagePackage(fixture.pkg, {
          ...fixture.options,
          dryRun: false,
          publish: true,
          retryDelayMs: 0,
        }),
      /Direct consumer-tag publish in stagePackages has been removed/
    );
  }
);

test('a normal rate-limit failure can recover on its next owned child', posixOnly, (t) => {
  const fixture = nativeFixture(t);
  const attempts = join(fixture.root, 'attempts');
  fixture.command(
    'npm',
    `import { appendFileSync, existsSync } from 'node:fs';
const first = !existsSync(${JSON.stringify(attempts)});
appendFileSync(${JSON.stringify(attempts)}, 'publish\\n');
if (first) {
  console.error('429 rate limit');
  process.exit(1);
}`
  );

  const result = stagePackage(fixture.pkg, { ...fixture.options, retryDelayMs: 0 });
  assert.equal(result.publishResult.code, 0);
  assert.equal(result.publishResult.attempt, 2);
  assert.equal(readFileSync(attempts, 'utf8'), 'publish\npublish\n');
});

test('normal rate-limit failures stop at the configured retry bound', posixOnly, (t) => {
  const fixture = nativeFixture(t);
  const attempts = join(fixture.root, 'attempts');
  fixture.command(
    'npm',
    `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(attempts)}, 'publish\\n');
console.error('429 rate limit');
process.exit(1);`
  );

  assert.throws(
    () =>
      stagePackage(fixture.pkg, {
        ...fixture.options,
        maxPublishRetries: 2,
        retryDelayMs: 0,
      }),
    /npm publish failed/
  );
  assert.equal(readFileSync(attempts, 'utf8'), 'publish\npublish\npublish\n');
});

for (const { args, error } of [
  { args: ['--publish', '--profile', 'launch'], error: /requires --profile workspace/ },
  { args: ['--publish', '--only', '@proto.ui/core'], error: /does not allow package-local/ },
  { args: ['--publish', '--tag', 'candidate'], error: /derives npm dist-tag/ },
  { args: ['--resume-published'], error: /only valid with --publish/ },
  { args: ['--resume-promotion'], error: /only valid with --publish/ },
  {
    args: ['--publish', '--resume-promotion'],
    error: /--resume-promotion requires --promotion-state-dir/,
  },
]) {
  test(`release guard rejects ${args.join(' ')} before staging`, posixOnly, (t) => {
    const fixture = nativeFixture(t);
    const outDir = join(fixture.root, 'must-not-stage');
    const result = spawnSync(
      process.execPath,
      [join(ROOT_DIR, 'scripts/release/publish.mjs'), ...args, '--out-dir', outDir],
      { encoding: 'utf8', timeout: 10000 }
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, error);
    assert.equal(existsSync(outDir), false);
  });
}
