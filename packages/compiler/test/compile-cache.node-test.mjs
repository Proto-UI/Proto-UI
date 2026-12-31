import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CompileCache,
  computeCompilerFingerprint,
  normalizeCompileRequest,
} from '../src/entry/compile-cache.ts';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function tempDir(t, prefix = 'proto-compile-cache-') {
  const directory = mkdtempSync(path.join(realpathSync(tmpdir()), prefix));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function write(cwd, name, contents) {
  const file = path.join(cwd, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, contents);
  return file;
}

function requestFor(cwd, overrides = {}) {
  return normalizeCompileRequest({
    cwd,
    file: 'entry.proto.ts',
    target: 'react',
    ...overrides,
  });
}

function observeFile(file, sourceKind = 'disk') {
  return { path: file, sha256: sha256(readFileSync(file)), sourceKind };
}

function fixtureObservation(files, extra = {}) {
  const { files: explicitFiles, ...rest } = extra;
  return {
    digest: 'a'.repeat(64),
    configurationHash: 'b'.repeat(64),
    complete: true,
    files: explicitFiles ?? files.map((file) => observeFile(file)),
    resolutionFiles: [],
    probes: [],
    inputs: files,
    ...rest,
  };
}

test('normalizeCompileRequest canonicalizes paths, overrides and compiler options', (t) => {
  const cwd = tempDir(t);
  const first = normalizeCompileRequest({
    cwd,
    file: 'entry.proto.ts',
    target: 'react',
    sourceOverrides: { 'b.ts': 'B', 'a.ts': 'A' },
    compilerOptions: { paths: { x: ['y'] }, strict: true },
  });
  const second = normalizeCompileRequest({
    cwd,
    file: path.join(cwd, 'entry.proto.ts'),
    target: 'react',
    sourceOverrides: { 'a.ts': 'A', 'b.ts': 'B' },
    compilerOptions: { strict: true, paths: { x: ['y'] } },
  });
  assert.equal(first.file, path.join(cwd, 'entry.proto.ts'));
  assert.equal(first.cwd, cwd);
  assert.equal(first.sourceOverridesDigest, second.sourceOverridesDigest);
  assert.equal(first.compilerOptionsDigest, second.compilerOptionsDigest);
  assert.deepEqual([...first.sourceOverrides.entries()].sort(), [
    [path.join(cwd, 'a.ts'), 'A'],
    [path.join(cwd, 'b.ts'), 'B'],
  ]);

  const changed = normalizeCompileRequest({
    cwd,
    file: 'entry.proto.ts',
    target: 'react',
    sourceOverrides: { 'a.ts': 'A2', 'b.ts': 'B' },
    compilerOptions: { paths: { x: ['y'] }, strict: true },
  });
  assert.notEqual(first.sourceOverridesDigest, changed.sourceOverridesDigest);
  assert.equal(first.compilerOptionsDigest, changed.compilerOptionsDigest);
});

test('compiler fingerprint is stable, reacts to compiler files and honors its override', (t) => {
  const root = tempDir(t, 'proto-compiler-root-');
  write(root, 'package.json', '{"name":"compiler"}');
  write(root, 'src/a.ts', 'export const a = 1;\n');
  write(root, 'prelude/a.d.ts', 'export declare const a: 1;\n');
  const first = computeCompilerFingerprint(root);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(computeCompilerFingerprint(root), first);

  const changed = tempDir(t, 'proto-compiler-root-');
  write(changed, 'package.json', '{"name":"compiler"}');
  write(changed, 'src/a.ts', 'export const a = 2;\n');
  write(changed, 'prelude/a.d.ts', 'export declare const a: 1;\n');
  assert.notEqual(computeCompilerFingerprint(changed), first);

  const added = tempDir(t, 'proto-compiler-root-');
  write(added, 'package.json', '{"name":"compiler"}');
  write(added, 'src/a.ts', 'export const a = 1;\n');
  write(added, 'prelude/a.d.ts', 'export declare const a: 1;\n');
  write(added, 'src/b.ts', 'export const b = 2;\n');
  assert.notEqual(computeCompilerFingerprint(added), first);

  const previous = process.env.PROTO_COMPILER_CACHE_FINGERPRINT;
  try {
    process.env.PROTO_COMPILER_CACHE_FINGERPRINT = 'override-fingerprint';
    assert.equal(computeCompilerFingerprint(root), 'override-fingerprint');
  } finally {
    if (previous === undefined) delete process.env.PROTO_COMPILER_CACHE_FINGERPRINT;
    else process.env.PROTO_COMPILER_CACHE_FINGERPRINT = previous;
  }
});

test('compiler fingerprint includes resolved executable dependency builds', (t) => {
  const root = tempDir(t, 'proto-compiler-root-');
  write(root, 'package.json', '{"name":"compiler","type":"module"}');
  write(root, 'src/a.ts', 'export const a = 1;\n');
  write(root, 'prelude/a.d.ts', 'export declare const a: 1;\n');
  write(
    root,
    'node_modules/@proto.ui/core/package.json',
    JSON.stringify({
      name: '@proto.ui/core',
      type: 'module',
      exports: { '.': './dist/index.js' },
    })
  );
  write(root, 'node_modules/@proto.ui/core/dist/index.js', 'export const value = 1;\n');
  const first = computeCompilerFingerprint(root);

  // An alias spelling bypasses the per-root fingerprint cache without changing compiler file metadata.
  const alias = path.join(tempDir(t, 'proto-compiler-alias-'), 'root');
  symlinkSync(root, alias);
  assert.equal(computeCompilerFingerprint(alias), first);

  write(root, 'node_modules/@proto.ui/core/dist/index.js', 'export const value = 2;\n');
  const changedAlias = path.join(tempDir(t, 'proto-compiler-alias-'), 'root');
  symlinkSync(root, changedAlias);
  assert.notEqual(computeCompilerFingerprint(changedAlias), first);
});

test('cache hits on identical observations and invalidates on source, config and probes', (t) => {
  const cwd = tempDir(t);
  const entry = write(cwd, 'entry.proto.ts', 'export default 1;\n');
  const helper = write(cwd, 'helper.ts', 'export const helper = 1;\n');
  const config = write(cwd, 'tsconfig.json', '{"compilerOptions":{"strict":true}}\n');
  const probeMissing = path.join(cwd, 'optional.ts');
  const probeDirectory = path.join(cwd, 'empty-dir');
  mkdirSync(probeDirectory);
  const cache = new CompileCache({
    cacheDir: path.join(cwd, '.cache'),
    compilerFingerprint: 'fingerprint-a',
  });
  const request = requestFor(cwd);
  const observation = fixtureObservation([entry, helper], {
    resolutionFiles: [observeFile(config)],
    probes: [
      { path: probeMissing, kind: 'file', exists: false },
      { path: probeDirectory, kind: 'directory', exists: true },
    ],
  });

  assert.equal(cache.store(request, observation, { kind: 'produced', code: 'first' }), true);
  assert.deepEqual(cache.stats, { hits: 0, misses: 0, invalidated: 0, writes: 1, errors: 0 });

  const hit = cache.lookup(request);
  assert.equal(hit.hit, true);
  assert.deepEqual(hit.artifact, { kind: 'produced', code: 'first' });
  assert.equal(hit.manifest.closureDigest, observation.digest);
  assert.equal(hit.manifest.configurationHash, observation.configurationHash);
  assert.equal(cache.stats.hits, 1);

  write(cwd, 'helper.ts', 'export const helper = 2;\n');
  const sourceMiss = cache.lookup(request);
  assert.equal(sourceMiss.hit, false);
  assert.equal(sourceMiss.reason, 'invalidated');
  write(cwd, 'helper.ts', 'export const helper = 1;\n');
  assert.equal(cache.lookup(request).hit, true);

  write(cwd, 'tsconfig.json', '{"compilerOptions":{"strict":false}}\n');
  const configMiss = cache.lookup(request);
  assert.equal(configMiss.hit, false);
  assert.equal(configMiss.reason, 'invalidated');
  write(cwd, 'tsconfig.json', '{"compilerOptions":{"strict":true}}\n');
  assert.equal(cache.lookup(request).hit, true);

  write(cwd, 'optional.ts', 'export {};\n');
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'invalidated' });
  unlinkSync(probeMissing);
  assert.equal(cache.lookup(request).hit, true);

  rmSync(probeDirectory, { recursive: true });
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'invalidated' });
  mkdirSync(probeDirectory);
  assert.equal(cache.lookup(request).hit, true);
  assert.equal(cache.stats.invalidated, 4);
});

test('cache validates symlink targets and resolved probe targets', (t) => {
  const cwd = tempDir(t);
  const entry = write(cwd, 'entry.proto.ts', 'export default 1;\n');
  const targetA = write(cwd, 'target-a.ts', 'export const same = 1;\n');
  const targetB = write(cwd, 'target-b.ts', 'export const same = 1;\n');
  const linked = path.join(cwd, 'linked.ts');
  symlinkSync(targetA, linked);
  const cache = new CompileCache({
    cacheDir: path.join(cwd, '.cache'),
    compilerFingerprint: 'fingerprint-a',
  });
  const request = requestFor(cwd);
  const observation = fixtureObservation([entry, linked], {
    probes: [{ path: linked, kind: 'file', exists: true, resolvedPath: realpathSync(linked) }],
  });
  assert.equal(cache.store(request, observation, { kind: 'produced', code: 'linked' }), true);
  assert.equal(cache.lookup(request).hit, true);

  unlinkSync(linked);
  symlinkSync(targetB, linked);
  // Identical bytes, different real target: still invalidated.
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'invalidated' });
  unlinkSync(linked);
  symlinkSync(targetA, linked);
  assert.equal(cache.lookup(request).hit, true);

  // A probe whose resolved symlink target moves invalidates even if the bytes agree.
  const other = write(cwd, 'other.ts', 'export const other = 1;\n');
  const probeLink = path.join(cwd, 'probe-link.ts');
  symlinkSync(targetA, probeLink);
  const probeCache = new CompileCache({
    cacheDir: path.join(cwd, '.probe-cache'),
    compilerFingerprint: 'fingerprint-a',
  });
  const probeObservation = fixtureObservation([entry], {
    probes: [{ path: probeLink, kind: 'file', exists: true, resolvedPath: realpathSync(probeLink) }],
  });
  assert.equal(probeCache.store(request, probeObservation, { kind: 'produced', code: 'probe' }), true);
  assert.equal(probeCache.lookup(request).hit, true);
  unlinkSync(probeLink);
  symlinkSync(other, probeLink);
  assert.deepEqual(probeCache.lookup(request), { hit: false, reason: 'invalidated' });
});

test('cache refuses incomplete observations and tolerates damaged artifacts', (t) => {
  const cwd = tempDir(t);
  const entry = write(cwd, 'entry.proto.ts', 'export default 1;\n');
  const cache = new CompileCache({
    cacheDir: path.join(cwd, '.cache'),
    compilerFingerprint: 'fingerprint-a',
  });
  const request = requestFor(cwd);
  const observation = fixtureObservation([entry]);

  assert.equal(
    cache.store(request, { ...observation, complete: false }, { kind: 'produced', code: 'x' }),
    false
  );
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'manifest-missing' });
  assert.equal(cache.stats.writes, 0);

  assert.equal(cache.store(request, observation, { kind: 'produced', code: 'first' }), true);
  const manifestFile = path.join(cache.cacheDir, 'v1', 'manifests');
  const artifactFile = path.join(cache.cacheDir, 'v1', 'artifacts');
  const [manifestName] = readFileSyncNames(manifestFile);
  const [artifactName] = readFileSyncNames(artifactFile);

  writeFileSync(path.join(artifactFile, artifactName), '{broken');
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'artifact-missing' });
  writeFileSync(
    path.join(artifactFile, artifactName),
    JSON.stringify({ schema: 1, artifactKey: 'wrong', artifact: { kind: 'produced' } })
  );
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'artifact-missing' });

  assert.equal(cache.store(request, observation, { kind: 'produced', code: 'second' }), true);
  assert.deepEqual(cache.lookup(request).artifact, { kind: 'produced', code: 'second' });

  writeFileSync(path.join(manifestFile, manifestName), JSON.stringify({ schema: 99 }));
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'invalidated' });
  writeFileSync(path.join(manifestFile, manifestName), '{broken');
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'manifest-missing' });
  assert.equal(cache.store(request, observation, { kind: 'produced', code: 'third' }), true);
  assert.deepEqual(cache.lookup(request).artifact, { kind: 'produced', code: 'third' });
});

function readFileSyncNames(directory) {
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .sort();
}

test('every request identity field and source override separates cache entries', (t) => {
  const cwd = tempDir(t);
  const entry = write(cwd, 'entry.proto.ts', 'export default 1;\n');
  const project = write(cwd, 'tsconfig.json', '{}\n');
  const cache = new CompileCache({
    cacheDir: path.join(cwd, '.cache'),
    compilerFingerprint: 'fingerprint-a',
  });
  const base = requestFor(cwd, { project: 'tsconfig.json' });
  const observation = fixtureObservation([entry]);
  assert.equal(cache.store(base, observation, { kind: 'produced', code: 'base' }), true);
  assert.equal(cache.lookup(base).hit, true);

  const variants = [
    { target: 'vue3' },
    { exportName: 'Other' },
    { publicName: 'Renamed' },
    { trustedHostTypes: true },
    { minimumReact: '18.3' },
    { bindingsPath: 'bindings.json' },
    { bindingsDigest: 'c'.repeat(64) },
    { sourcemap: true },
    { outBase: 'out.ts' },
    { json: true },
    { project: 'other-tsconfig.json' },
    { compilerOptions: { strict: false } },
    { sourceOverrides: { [entry]: 'export default 2;\n' } },
  ];
  for (const variant of variants) {
    const request = normalizeCompileRequest({
      cwd,
      file: 'entry.proto.ts',
      target: 'react',
      project: 'tsconfig.json',
      ...variant,
    });
    assert.deepEqual(cache.lookup(request), { hit: false, reason: 'manifest-missing' }, JSON.stringify(variant));
  }

  const otherCwd = tempDir(t);
  const otherEntry = write(otherCwd, 'entry.proto.ts', 'export default 1;\n');
  const moved = requestFor(otherCwd, { project: 'tsconfig.json' });
  assert.equal(cache.store(moved, fixtureObservation([otherEntry]), { kind: 'produced', code: 'moved' }), true);
  assert.equal(cache.lookup(moved).hit, true);
  assert.deepEqual(cache.lookup(base).artifact, { kind: 'produced', code: 'base' });
});

test('source overrides are validated by content and separated from disk snapshots', (t) => {
  const cwd = tempDir(t);
  const entry = write(cwd, 'entry.proto.ts', 'export default 1;\n');
  const virtual = path.join(cwd, 'unsaved', 'virtual.ts');
  const virtualDirectory = path.dirname(virtual);
  const request = requestFor(cwd, { sourceOverrides: { [virtual]: 'export const v = 1;\n' } });
  const cache = new CompileCache({
    cacheDir: path.join(cwd, '.cache'),
    compilerFingerprint: 'fingerprint-a',
  });
  const observation = fixtureObservation([entry, virtual], {
    files: [
      { path: entry, sha256: sha256(readFileSync(entry)), sourceKind: 'disk' },
      {
        path: virtual,
        sha256: sha256('export const v = 1;\n'),
        sourceKind: 'override',
      },
    ],
    probes: [
      { path: virtual, kind: 'file', exists: true, resolvedPath: virtual },
      { path: virtualDirectory, kind: 'directory', exists: true },
    ],
  });
  assert.equal(cache.store(request, observation, { kind: 'produced', code: 'override' }), true);
  assert.equal(cache.lookup(request).hit, true);

  const changed = requestFor(cwd, { sourceOverrides: { [virtual]: 'export const v = 2;\n' } });
  assert.deepEqual(cache.lookup(changed), { hit: false, reason: 'manifest-missing' });

  // A manifest that stored a disk snapshot for an overridden path is not reusable.
  write(cwd, 'unsaved/virtual.ts', 'export const v = 1;\n');
  const diskSnapshot = fixtureObservation([entry, virtual], {
    files: [
      { path: entry, sha256: sha256(readFileSync(entry)), sourceKind: 'disk' },
      { path: virtual, sha256: sha256('export const v = 1;\n'), sourceKind: 'disk' },
    ],
  });
  assert.equal(cache.store(request, diskSnapshot, { kind: 'produced', code: 'disk' }), true);
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'invalidated' });

  // A request without overrides uses its own disk manifest.
  const diskRequest = requestFor(cwd);
  assert.equal(cache.store(diskRequest, diskSnapshot, { kind: 'produced', code: 'disk' }), true);
  assert.deepEqual(cache.lookup(diskRequest).artifact, { kind: 'produced', code: 'disk' });
});

test('source override identities follow symlinks while directory probes stay lexical', (t) => {
  const cwd = tempDir(t);
  const entry = write(cwd, 'entry.proto.ts', 'export default 1;\n');
  const targetDir = path.join(cwd, 'vendor', 'choice');
  mkdirSync(targetDir, { recursive: true });
  const target = path.join(targetDir, 'index.d.ts');
  writeFileSync(target, 'export declare const flag: boolean;\n');
  mkdirSync(path.join(cwd, 'node_modules'), { recursive: true });
  symlinkSync(targetDir, path.join(cwd, 'node_modules', 'choice'));
  const link = path.join(cwd, 'node_modules', 'choice', 'index.d.ts');
  const edited = 'export declare const flag: number;\n';
  const linked = requestFor(cwd, { sourceOverrides: { [link]: edited } });
  const direct = requestFor(cwd, { sourceOverrides: { [target]: edited } });

  assert.equal(linked.sourceOverrides.get(target), edited);
  assert.equal(linked.sourceOverrides.has(link), false);
  assert.equal(linked.sourceOverridesDigest, direct.sourceOverridesDigest);
  assert.ok(linked.sourceOverrideDirectories.has(path.join(cwd, 'node_modules', 'choice')));
  assert.ok(linked.sourceOverrideDirectories.has(path.join(cwd, 'node_modules')));
  assert.ok(direct.sourceOverrideDirectories.has(targetDir));
  assert.throws(
    () => requestFor(cwd, { sourceOverrides: { [link]: 'A', [target]: 'B' } }),
    /Conflicting sourceOverrides/
  );

  const cache = new CompileCache({
    cacheDir: path.join(cwd, '.cache'),
    compilerFingerprint: 'fingerprint-a',
  });
  const observation = fixtureObservation([entry, target], {
    files: [
      { path: entry, sha256: sha256(readFileSync(entry)), sourceKind: 'disk' },
      { path: target, sha256: sha256(edited), sourceKind: 'override' },
    ],
    probes: [
      { path: link, kind: 'file', exists: true, resolvedPath: target },
      { path: path.dirname(link), kind: 'directory', exists: true },
    ],
  });
  assert.equal(cache.store(linked, observation, { kind: 'produced', code: 'linked' }), true);
  assert.equal(cache.lookup(linked).hit, true);
  assert.deepEqual(cache.lookup(direct).artifact, { kind: 'produced', code: 'linked' });
});

test('cache errors degrade to misses and store failures are silent', (t) => {
  const cwd = tempDir(t);
  const entry = write(cwd, 'entry.proto.ts', 'export default 1;\n');
  const fileAsCache = write(cwd, 'cache-file', 'not a directory');
  const cache = new CompileCache({
    cacheDir: fileAsCache,
    compilerFingerprint: 'fingerprint-a',
  });
  const request = requestFor(cwd);
  const observation = fixtureObservation([entry]);
  assert.deepEqual(cache.lookup(request), { hit: false, reason: 'manifest-missing' });
  assert.equal(cache.store(request, observation, { kind: 'produced', code: 'x' }), false);
  assert.equal(cache.stats.errors, 1);
  assert.equal(existsSync(fileAsCache), true);

  const nested = new CompileCache({
    cacheDir: path.join(fileAsCache, 'nested'),
    compilerFingerprint: 'fingerprint-a',
  });
  assert.deepEqual(nested.lookup(request), { hit: false, reason: 'manifest-missing' });
  assert.equal(nested.store(request, observation, { kind: 'produced', code: 'x' }), false);
});

test('a different compiler fingerprint never reuses another compiler artifact', (t) => {
  const cwd = tempDir(t);
  const entry = write(cwd, 'entry.proto.ts', 'export default 1;\n');
  const cacheDir = path.join(cwd, '.cache');
  const first = new CompileCache({ cacheDir, compilerFingerprint: 'fingerprint-a' });
  const second = new CompileCache({ cacheDir, compilerFingerprint: 'fingerprint-b' });
  const request = requestFor(cwd);
  const observation = fixtureObservation([entry]);
  assert.equal(first.store(request, observation, { kind: 'produced', code: 'a' }), true);
  assert.equal(first.lookup(request).hit, true);
  assert.deepEqual(second.lookup(request), { hit: false, reason: 'manifest-missing' });
  assert.equal(second.store(request, observation, { kind: 'produced', code: 'b' }), true);
  assert.deepEqual(second.lookup(request).artifact, { kind: 'produced', code: 'b' });
  assert.deepEqual(first.lookup(request).artifact, { kind: 'produced', code: 'a' });
});
