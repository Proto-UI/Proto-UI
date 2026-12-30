import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCompileCli } from '../src/compile-cli.mjs';
import { SetupRun } from '../src/setup-run.ts';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));
const baseEnv = { ...process.env };
delete baseEnv.PROTO_COMPILER_CACHE_DIR;
delete baseEnv.PROTO_COMPILER_CACHE_FINGERPRINT;
delete baseEnv.NODE_OPTIONS;

function tempRoot(t, prefix = 'proto-compile-cache-cli-') {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), prefix));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function writeFile(cwd, name, contents) {
  const file = path.join(cwd, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, contents);
  return file;
}

function createTypeScriptBlocker(root) {
  const hooks = path.join(root, 'hooks');
  mkdirSync(hooks, { recursive: true });
  const hook = path.join(hooks, 'block-typescript.mjs');
  writeFileSync(
    hook,
    `import { register } from 'node:module';\nregister('./block-typescript-hooks.mjs', import.meta.url);\n`
  );
  writeFileSync(
    path.join(hooks, 'block-typescript-hooks.mjs'),
    `const message = 'TypeScript must not load on a cache hit';\n` +
      `export async function resolve(specifier, context, nextResolve) {\n` +
      `  if (specifier === 'typescript' || specifier.startsWith('typescript/')) {\n` +
      `    throw new Error(message + ': ' + specifier);\n` +
      `  }\n` +
      `  return nextResolve(specifier, context);\n` +
      `}\n` +
      `export async function load(url, context, nextLoad) {\n` +
      `  if (url.includes('/typescript/lib/') || url.endsWith('/typescript.js')) {\n` +
      `    throw new Error(message + ': ' + url);\n` +
      `  }\n` +
      `  return nextLoad(url, context);\n` +
      `}\n`
  );
  return hook;
}

function runCli(cwd, args, { hook, env } = {}) {
  const nodeArgs = hook ? ['--import', hook, cli, ...args] : [cli, ...args];
  return spawnSync(process.execPath, nodeArgs, {
    cwd,
    encoding: 'utf8',
    env: { ...baseEnv, ...env },
  });
}

function expectNoTypeScriptLoad(result) {
  assert.doesNotMatch(result.stderr, /TypeScript must not load on a cache hit/);
}

function expectHit(result) {
  expectNoTypeScriptLoad(result);
  assert.equal(result.status, 0, `expected a successful cache hit, got: ${result.stderr}`);
}

function expectCachedResult(result) {
  expectNoTypeScriptLoad(result);
}

function expectMiss(result) {
  assert.equal(result.status, 1, `expected a cache miss to load TypeScript: ${result.stderr}`);
  assert.match(result.stderr, /TypeScript must not load on a cache hit/);
}

function entrySource(name, helperSpecifier = './helper', suffix = null) {
  const children = suffix === null ? '[label()]' : `[label(), ${JSON.stringify(suffix)}]`;
  return `import { definePrototype } from '@proto.ui/core/authoring';
import { label } from ${JSON.stringify(helperSpecifier)};
export default definePrototype({ name: ${JSON.stringify(name)}, setup() {
  return view => view.el('div', {}, ${children});
}});
`;
}

function simpleProject(t, { helper = 'export function label(): string { return "Alpha"; }\n' } = {}) {
  const root = tempRoot(t);
  const cwd = path.join(root, 'project');
  mkdirSync(cwd);
  writeFile(
    cwd,
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
      files: ['entry.proto.ts'],
    })
  );
  writeFile(cwd, 'helper.ts', helper);
  writeFile(cwd, 'entry.proto.ts', entrySource('cache-panel'));
  return { root, cwd, hook: createTypeScriptBlocker(root), cacheDir: path.join(root, 'cache') };
}

function freshCompile(cwd, args) {
  const result = runCli(cwd, args);
  assert.equal(result.status, 0, result.stderr);
  return result;
}

test('cache hit reproduces text, JSON and sourcemap output byte-for-byte without TypeScript', (t) => {
  const { cwd, hook, cacheDir } = simpleProject(t);
  const common = ['compile', 'entry.proto.ts', '--target', 'react'];

  const coldText = freshCompile(cwd, [...common, '--cache-dir', cacheDir]);
  assert.match(coldText.stdout, /export /);
  assert.equal(coldText.stderr, '');
  const warmText = runCli(cwd, [...common, '--cache-dir', cacheDir], { hook });
  expectHit(warmText);
  assert.equal(warmText.status, 0, warmText.stderr);
  assert.equal(warmText.stdout, coldText.stdout);
  assert.equal(warmText.stderr, '');

  const coldJson = freshCompile(cwd, [...common, '--json', '--cache-dir', cacheDir]);
  const parsed = JSON.parse(coldJson.stdout);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.target, 'react');
  assert.equal(typeof parsed.code, 'string');
  const warmJson = runCli(cwd, [...common, '--json', '--cache-dir', cacheDir], { hook });
  expectCachedResult(warmJson);
  assert.equal(warmJson.status, 0, warmJson.stderr);
  assert.equal(warmJson.stdout, coldJson.stdout);

  const mapArgs = [...common, '--sourcemap', '--out', 'generated.ts', '--cache-dir', cacheDir];
  const coldMap = freshCompile(cwd, mapArgs);
  assert.equal(coldMap.stdout, '');
  const generated = readFileSync(path.join(cwd, 'generated.ts'), 'utf8');
  const generatedMap = readFileSync(path.join(cwd, 'generated.ts.map'), 'utf8');
  assert.match(generated, /sourceMappingURL/);
  assert.equal(JSON.parse(generatedMap).version, 3);
  const warmMap = runCli(cwd, mapArgs, { hook });
  expectHit(warmMap);
  assert.equal(warmMap.status, 0, warmMap.stderr);
  assert.equal(readFileSync(path.join(cwd, 'generated.ts'), 'utf8'), generated);
  assert.equal(readFileSync(path.join(cwd, 'generated.ts.map'), 'utf8'), generatedMap);

  const jsonMapArgs = [...common, '--json', '--sourcemap', '--cache-dir', cacheDir];
  const coldJsonMap = freshCompile(cwd, jsonMapArgs);
  const parsedMap = JSON.parse(coldJsonMap.stdout);
  assert.equal(parsedMap.sourceMap.version, 3);
  assert.ok(Array.isArray(parsedMap.origins));
  const warmJsonMap = runCli(cwd, jsonMapArgs, { hook });
  expectHit(warmJsonMap);
  assert.equal(warmJsonMap.status, 0, warmJsonMap.stderr);
  assert.equal(warmJsonMap.stdout, coldJsonMap.stdout);
});

test('PROTO_COMPILER_CACHE_DIR enables the cache and --cache-dir takes precedence', (t) => {
  const { cwd, hook, root, cacheDir } = simpleProject(t);
  const args = ['compile', 'entry.proto.ts', '--target', 'vue3'];
  const envCache = path.join(root, 'env-cache');
  const cold = runCli(cwd, args, { env: { PROTO_COMPILER_CACHE_DIR: envCache } });
  assert.equal(cold.status, 0, cold.stderr);
  const warm = runCli(cwd, args, { hook, env: { PROTO_COMPILER_CACHE_DIR: envCache } });
  expectHit(warm);
  assert.equal(warm.stdout, cold.stdout);
  assert.equal(existsSync(envCache), true);

  const flagCold = freshCompile(cwd, [...args, '--cache-dir', cacheDir]);
  const flagWarm = runCli(cwd, [...args, '--cache-dir', cacheDir], {
    hook,
    env: { PROTO_COMPILER_CACHE_DIR: path.join(root, 'unused-env-cache') },
  });
  expectHit(flagWarm);
  assert.equal(flagWarm.stdout, flagCold.stdout);
  assert.equal(existsSync(path.join(root, 'unused-env-cache')), false);
});

test('source, dependency, config, extends, bindings and option changes invalidate', (t) => {
  const root = tempRoot(t);
  const cwd = path.join(root, 'project');
  mkdirSync(cwd);
  const cacheDir = path.join(root, 'cache');
  const hook = createTypeScriptBlocker(root);
  const helperA = path.join(cwd, 'helper-a.ts');
  const helperB = path.join(cwd, 'helper-b.ts');
  writeFile(cwd, 'helper-a.ts', 'export function label(): string { return "Alpha"; }\n');
  writeFile(cwd, 'helper-b.ts', 'export function label(): string { return "Beta"; }\n');
  const baseConfig = (shared) =>
    JSON.stringify({
      compilerOptions: {
        paths: {
          '@proto.ui/core/authoring': [authoring],
          '@shared': [shared],
        },
      },
    });
  writeFile(cwd, 'base.json', baseConfig(helperA));
  writeFile(
    cwd,
    'tsconfig.json',
    JSON.stringify({ extends: './base.json', files: ['entry.proto.ts'] })
  );
  writeFile(cwd, 'bindings.json', '{}');
  writeFile(cwd, 'entry.proto.ts', entrySource('cache-panel', '@shared'));
  const baseArgs = ['compile', 'entry.proto.ts', '--target', 'react', '--cache-dir', cacheDir];

  const initial = freshCompile(cwd, baseArgs);
  const initialFresh = freshCompile(cwd, ['compile', 'entry.proto.ts', '--target', 'react']);
  assert.equal(initial.stdout, initialFresh.stdout);
  expectHit(runCli(cwd, baseArgs, { hook }));

  writeFile(cwd, 'helper-a.ts', 'export function label(): string { return "Alpha2"; }\n');
  expectMiss(runCli(cwd, baseArgs, { hook }));
  const afterHelper = freshCompile(cwd, baseArgs);
  assert.notEqual(afterHelper.stdout, initial.stdout);
  assert.equal(afterHelper.stdout, freshCompile(cwd, ['compile', 'entry.proto.ts', '--target', 'react']).stdout);
  expectHit(runCli(cwd, baseArgs, { hook }));

  writeFile(cwd, 'entry.proto.ts', entrySource('cache-panel-v2', '@shared', 'entry-v2'));
  expectMiss(runCli(cwd, baseArgs, { hook }));
  const afterEntry = freshCompile(cwd, baseArgs);
  assert.notEqual(afterEntry.stdout, afterHelper.stdout);
  expectHit(runCli(cwd, baseArgs, { hook }));

  writeFile(cwd, 'base.json', baseConfig(helperB));
  expectMiss(runCli(cwd, baseArgs, { hook }));
  const afterBase = freshCompile(cwd, baseArgs);
  assert.notEqual(afterBase.stdout, afterEntry.stdout);
  assert.equal(afterBase.stdout, freshCompile(cwd, ['compile', 'entry.proto.ts', '--target', 'react']).stdout);
  expectHit(runCli(cwd, baseArgs, { hook }));

  writeFile(
    cwd,
    'tsconfig.json',
    JSON.stringify({
      extends: './base.json',
      files: ['entry.proto.ts'],
      compilerOptions: { skipLibCheck: true },
    })
  );
  expectMiss(runCli(cwd, baseArgs, { hook }));
  const afterTsconfig = freshCompile(cwd, baseArgs);
  assert.equal(afterTsconfig.stdout, afterBase.stdout);
  expectHit(runCli(cwd, baseArgs, { hook }));

  const bindingArgs = [...baseArgs, '--bindings', 'bindings.json'];
  const bindingCold = freshCompile(cwd, bindingArgs);
  expectHit(runCli(cwd, bindingArgs, { hook }));
  writeFile(cwd, 'bindings.json', JSON.stringify({ react: {} }));
  expectMiss(runCli(cwd, bindingArgs, { hook }));
  const bindingWarm = freshCompile(cwd, bindingArgs);
  assert.equal(bindingWarm.stdout, bindingCold.stdout);
  expectHit(runCli(cwd, bindingArgs, { hook }));
  writeFile(cwd, 'bindings.json', 'not json');
  const badBindings = runCli(cwd, bindingArgs);
  assert.equal(badBindings.status, 64);
  assert.match(badBindings.stderr, /Bad --bindings bindings\.json/);
  writeFile(cwd, 'bindings.json', '{}');

  const cacheArgs = ['compile', 'entry.proto.ts', '--cache-dir', cacheDir];
  const variants = [
    {
      args: [...cacheArgs, '--target', 'react', '--name', 'RenamedPanel'],
      freshArgs: ['compile', 'entry.proto.ts', '--target', 'react', '--name', 'RenamedPanel'],
      check: (output) => assert.match(output, /RenamedPanel/),
    },
    {
      args: [...cacheArgs, '--target', 'react', '--minimum-react', '18.3'],
      freshArgs: ['compile', 'entry.proto.ts', '--target', 'react', '--minimum-react', '18.3'],
      // This simple component emits the same React 18.3-compatible shape either way; the miss
      // above proves the option is part of the request key.
      check: (output) => assert.match(output, /export \{ Entry \};/),
    },
    {
      args: [...cacheArgs, '--target', 'react', '--trusted-host-types'],
      freshArgs: ['compile', 'entry.proto.ts', '--target', 'react', '--trusted-host-types'],
      check: () => {},
    },
    {
      args: [...cacheArgs, '--target', 'vue3'],
      freshArgs: ['compile', 'entry.proto.ts', '--target', 'vue3'],
      check: (output) => assert.notEqual(output, afterTsconfig.stdout),
    },
    {
      args: [...cacheArgs, '--target', 'react', '--sourcemap', '--json'],
      freshArgs: ['compile', 'entry.proto.ts', '--target', 'react', '--sourcemap', '--json'],
      check: (output) => assert.equal(JSON.parse(output).sourceMap.version, 3),
    },
  ];
  for (const variant of variants) {
    expectMiss(runCli(cwd, variant.args, { hook }));
    const cold = freshCompile(cwd, variant.args);
    variant.check(cold.stdout);
    assert.equal(cold.stdout, freshCompile(cwd, variant.freshArgs).stdout);
    expectHit(runCli(cwd, variant.args, { hook }));
  }

  // Restore the shared mapping, remove the dependency, then restore its exact bytes.
  writeFile(cwd, 'base.json', baseConfig(helperA));
  const restored = freshCompile(cwd, baseArgs);
  expectHit(runCli(cwd, baseArgs, { hook }));
  rmSync(helperA);
  expectMiss(runCli(cwd, baseArgs, { hook }));
  const missing = runCli(cwd, baseArgs);
  assert.equal(missing.status, 2, missing.stderr);
  assert.match(missing.stderr, /@shared|helper-a|compiler-missing/);
  // An incomplete closure is never cached, even on a repeated identical failure.
  expectMiss(runCli(cwd, baseArgs, { hook }));
  writeFile(cwd, 'helper-a.ts', 'export function label(): string { return "Alpha2"; }\n');
  expectHit(runCli(cwd, baseArgs, { hook }));
  assert.equal(freshCompile(cwd, baseArgs).stdout, restored.stdout);
});

test('editing one library component only misses that component while shared edits miss all', (t) => {
  const root = tempRoot(t);
  const cwd = path.join(root, 'library');
  mkdirSync(cwd);
  const cacheDir = path.join(root, 'cache');
  const hook = createTypeScriptBlocker(root);
  writeFile(cwd, 'shared.ts', 'export function label(): string { return "Shared"; }\n');
  writeFile(
    cwd,
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        paths: {
          '@proto.ui/core/authoring': [authoring],
          '@shared': [path.join(cwd, 'shared.ts')],
        },
      },
    })
  );
  const entries = ['a', 'b', 'c', 'd'];
  for (const name of entries) {
    writeFile(cwd, `${name}.proto.ts`, entrySource(`cache-${name}`, '@shared'));
  }
  const compile = (name, options = {}) =>
    runCli(cwd, ['compile', `${name}.proto.ts`, '--target', 'react', '--cache-dir', cacheDir], options);
  const initial = Object.fromEntries(
    entries.map((name) => {
      const result = compile(name);
      assert.equal(result.status, 0, result.stderr);
      return [name, result.stdout];
    })
  );
  for (const name of entries) expectHit(compile(name, { hook }));

  writeFile(cwd, 'a.proto.ts', entrySource('cache-a-edited', '@shared', 'a-v2'));
  expectMiss(compile('a', { hook }));
  for (const name of ['b', 'c', 'd']) expectHit(compile(name, { hook }));
  const editedA = compile('a');
  assert.equal(editedA.status, 0, editedA.stderr);
  assert.notEqual(editedA.stdout, initial.a);
  for (const name of ['b', 'c', 'd']) assert.equal(compile(name).stdout, initial[name]);
  for (const name of entries) expectHit(compile(name, { hook }));

  writeFile(cwd, 'shared.ts', 'export function label(): string { return "Shared2"; }\n');
  for (const name of entries) expectMiss(compile(name, { hook }));
  for (const name of entries) {
    const rebuilt = compile(name);
    assert.equal(rebuilt.status, 0, rebuilt.stderr);
    assert.notEqual(rebuilt.stdout, name === 'a' ? editedA.stdout : initial[name]);
    assert.equal(
      rebuilt.stdout,
      freshCompile(cwd, ['compile', `${name}.proto.ts`, '--target', 'react']).stdout
    );
    expectHit(compile(name, { hook }));
  }
});

test('cache falls back to a rebuild on damaged entries and ignores unwritable cache paths', (t) => {
  const { cwd, hook, cacheDir, root } = simpleProject(t);
  const args = ['compile', 'entry.proto.ts', '--target', 'react', '--cache-dir', cacheDir];
  const cold = freshCompile(cwd, args);
  const manifests = path.join(cacheDir, 'v1', 'manifests');
  const artifacts = path.join(cacheDir, 'v1', 'artifacts');
  const manifestFile = path.join(
    manifests,
    readdirSync(manifests).find((name) => name.endsWith('.json'))
  );
  const artifactFile = path.join(
    artifacts,
    readdirSync(artifacts).find((name) => name.endsWith('.json'))
  );

  writeFileSync(artifactFile, '{broken');
  const afterBrokenArtifact = freshCompile(cwd, args);
  assert.equal(afterBrokenArtifact.stdout, cold.stdout);
  expectHit(runCli(cwd, args, { hook }));

  const envelope = JSON.parse(readFileSync(artifactFile, 'utf8'));
  writeFileSync(
    artifactFile,
    JSON.stringify({ ...envelope, artifact: { kind: 'produced', code: 42 } })
  );
  const afterBadArtifact = freshCompile(cwd, args);
  assert.equal(afterBadArtifact.stdout, cold.stdout);
  expectHit(runCli(cwd, args, { hook }));

  writeFileSync(manifestFile, JSON.stringify({ ...JSON.parse(readFileSync(manifestFile, 'utf8')), schema: 99 }));
  const afterBadManifest = freshCompile(cwd, args);
  assert.equal(afterBadManifest.stdout, cold.stdout);
  expectHit(runCli(cwd, args, { hook }));

  writeFileSync(manifestFile, '{broken');
  const afterBrokenManifest = freshCompile(cwd, args);
  assert.equal(afterBrokenManifest.stdout, cold.stdout);
  expectHit(runCli(cwd, args, { hook }));

  const cacheFile = writeFile(root, 'cache-file', 'not a directory');
  const blocked = runCli(cwd, ['compile', 'entry.proto.ts', '--target', 'react', '--cache-dir', cacheFile]);
  assert.equal(blocked.status, 0, blocked.stderr);
  assert.equal(blocked.stdout, cold.stdout);
  const nested = runCli(cwd, [
    'compile',
    'entry.proto.ts',
    '--target',
    'react',
    '--cache-dir',
    path.join(cacheFile, 'nested'),
  ]);
  assert.equal(nested.status, 0, nested.stderr);
  assert.equal(nested.stdout, cold.stdout);
});

test('cache hit enforces output overwrite protection and caches complete diagnostics', (t) => {
  const root = tempRoot(t);
  const cwd = path.join(root, 'project');
  mkdirSync(cwd);
  const cacheDir = path.join(root, 'cache');
  const hook = createTypeScriptBlocker(root);
  writeFile(
    cwd,
    'tsconfig.json',
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  writeFile(cwd, 'generated.ts', 'export function label(): string { return "Generated"; }\n');
  writeFile(cwd, 'entry.proto.ts', entrySource('cache-panel', './generated'));
  const base = ['compile', 'entry.proto.ts', '--target', 'react', '--cache-dir', cacheDir];
  mkdirSync(path.join(cwd, 'sub'));
  const cold = freshCompile(cwd, [...base, '--out', 'sub/generated.ts']);
  assert.match(readFileSync(path.join(cwd, 'sub', 'generated.ts'), 'utf8'), /export /);
  expectHit(runCli(cwd, [...base, '--out', 'sub/generated.ts'], { hook }));

  // Same outBase basename but an output path that is an input: hit must still refuse.
  const overwrite = runCli(cwd, [...base, '--out', 'generated.ts'], { hook });
  expectNoTypeScriptLoad(overwrite);
  assert.equal(overwrite.status, 1, overwrite.stderr);
  assert.match(overwrite.stderr, /Compilation output would overwrite input file/);
  assert.equal(
    readFileSync(path.join(cwd, 'generated.ts'), 'utf8'),
    'export function label(): string { return "Generated"; }\n'
  );
  assert.equal(cold.stderr, '');

  // A complete closure with unavailable source diagnostics is cached and replays identically.
  const diagnosticCwd = path.join(root, 'diagnostic');
  mkdirSync(diagnosticCwd);
  writeFile(
    diagnosticCwd,
    'tsconfig.json',
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  writeFile(
    diagnosticCwd,
    'entry.proto.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ name: 'cache-invalid', setup(def) {
  const count = def.state.define<number>('count', { initialize: () => 0 });
  const label = def.derive('label', read => read.get(count) ? 'on' : 'off');
  return view => view.el('span', {}, [view.get(label)]);
}});
`
  );
  const diagnosticArgs = [
    'compile',
    'entry.proto.ts',
    '--target',
    'react',
    '--cache-dir',
    path.join(root, 'diagnostic-cache'),
  ];
  const firstDiagnostic = runCli(diagnosticCwd, diagnosticArgs);
  assert.equal(firstDiagnostic.status, 1, firstDiagnostic.stderr);
  assert.match(firstDiagnostic.stderr, /\[PUI_BOOL_CONDITION\] \(source-invalid\)/);
  const warmDiagnostic = runCli(diagnosticCwd, diagnosticArgs, { hook });
  expectCachedResult(warmDiagnostic);
  assert.equal(warmDiagnostic.status, 1, warmDiagnostic.stderr);
  assert.equal(warmDiagnostic.stderr, firstDiagnostic.stderr);

  const jsonArgs = [...diagnosticArgs, '--json'];
  const firstJson = runCli(diagnosticCwd, jsonArgs);
  assert.equal(firstJson.status, 1, firstJson.stderr);
  const warmJson = runCli(diagnosticCwd, jsonArgs, { hook });
  expectCachedResult(warmJson);
  assert.equal(warmJson.status, 1, warmJson.stderr);
  assert.equal(warmJson.stderr, firstJson.stderr);
});

test('setup timeouts are not persisted in the cache', async (t) => {
  const root = tempRoot(t);
  const cwd = path.join(root, 'project');
  mkdirSync(cwd);
  const cacheDir = path.join(root, 'cache');
  writeFile(
    cwd,
    'tsconfig.json',
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  writeFile(
    cwd,
    'entry.proto.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ name: 'slow-cache', setup() {
  let total = 0;
  for (let i = 0; i < 4000000; i++) total += i;
  return view => view.el('div', {}, [String(total)]);
}});
`
  );
  const run = async () => {
    let stdout = '';
    let stderr = '';
    const exitCode = await runCompileCli(
      ['compile', 'entry.proto.ts', '--target', 'react', '--cache-dir', cacheDir],
      {
        stdout: { write: (text) => (stdout += text) },
        stderr: { write: (text) => (stderr += text) },
      }
    );
    return { exitCode, stdout, stderr };
  };
  const previousCwd = process.cwd();
  const previousLimit = SetupRun.limitMs;
  try {
    process.chdir(cwd);
    SetupRun.limitMs = 1;
    const timedOut = await run();
    assert.equal(timedOut.exitCode, 2, timedOut.stderr);
    assert.match(timedOut.stderr, /did not finish within the time limit/);
    assert.equal(existsSync(path.join(cacheDir, 'v1', 'manifests')), false);
    SetupRun.limitMs = previousLimit;
    const recovered = await run();
    assert.equal(recovered.exitCode, 0, recovered.stderr);
    assert.match(recovered.stdout, /export /);
    assert.ok(readdirSync(path.join(cacheDir, 'v1', 'manifests')).length > 0);
  } finally {
    SetupRun.limitMs = previousLimit;
    process.chdir(previousCwd);
  }
});

test('compile CLI validates --cache-dir arguments and documents the flag', (t) => {
  const { cwd } = simpleProject(t);
  const help = runCli(cwd, ['compile', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--cache-dir/);
  const missing = runCli(cwd, ['compile', 'entry.proto.ts', '--target', 'react', '--cache-dir']);
  assert.equal(missing.status, 64);
  assert.match(missing.stderr, /Invalid --cache-dir/);
  const duplicate = runCli(cwd, [
    'compile',
    'entry.proto.ts',
    '--target',
    'react',
    '--cache-dir',
    'a',
    '--cache-dir',
    'b',
  ]);
  assert.equal(duplicate.status, 64);
  assert.match(duplicate.stderr, /Invalid --cache-dir/);
});
