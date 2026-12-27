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
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileUnit, exitStatus } from '../../app/src/compile.ts';
import * as compileCli from '../src/compile-cli.mjs';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));

async function invokeCompileCli(args) {
  let stdout = '';
  let stderr = '';
  const exitCode = await compileCli.runCompileCli(args, {
    stdout: {
      write: (text) => {
        stdout += text;
      },
    },
    stderr: {
      write: (text) => {
        stderr += text;
      },
    },
  });
  return { exitCode, stdout, stderr };
}

function fixture(t, relativeHelper) {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'proto-cli-diagnostics-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, 'project');
  mkdirSync(cwd);
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  const helperPath = path.resolve(cwd, relativeHelper);
  mkdirSync(path.dirname(helperPath), { recursive: true });
  // The astral character is two UTF-16 code units, so its column must be
  // measured in the same units as the produced SourceSpan offset.
  const marker = "export const marker = '🙂'; ";
  const helperSource = `${marker}export function activate() {}\n`;
  writeFileSync(helperPath, helperSource);
  const entry = 'entry.proto.ts';
  const specifier = relativeHelper.startsWith('.')
    ? relativeHelper.replace(/\.ts$/, '')
    : `./${relativeHelper.replace(/\.ts$/, '')}`;
  writeFileSync(
    path.join(cwd, entry),
    `import { definePrototype } from '@proto.ui/core/authoring';
import { activate } from ${JSON.stringify(specifier)};
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'panel', setup(def) {
  const act = def.action('constructor', activate);
  def.expose.action('constructor', act);
  return view => null;
}});
`
  );
  const result = spawnSync(
    process.execPath,
    [cli, 'compile', entry, '--target', 'web-components'],
    { cwd, encoding: 'utf8' }
  );
  return { result, helperPath, column: marker.length + 1 };
}

function assertEmitterDiagnosticLocation({ result, helperPath, column }) {
  assert.equal(result.status, 2, result.stderr);
  assert.equal(result.signal, null, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(
    result.stderr,
    `${helperPath}:1:${column}: [host-name] (backend-missing) web-components cannot expose "constructor". HTMLElement member, lifecycle callback, or reserved property already uses this name.\n`
  );
}

test('compile CLI reports a target diagnostic at the UTF-16 position in its imported helper', (t) => {
  assertEmitterDiagnosticLocation(fixture(t, 'helper.ts'));
});

test('compile CLI resolves target diagnostic spans in a uniquely named external helper', (t) => {
  assertEmitterDiagnosticLocation(fixture(t, '../shared/helper.ts'));
});

test('compile reports a fact that Flutter cannot express as a located warning', (t) => {
  const cwd = mkdtempSync(path.join(realpathSync(tmpdir()), 'proto-cli-warning-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  const entry = path.join(cwd, 'views.proto.ts');
  writeFileSync(
    entry,
    `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'views', setup(def) {
  const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', { initialize: () => 'vertical' });
  const accessible = asAccessible();
  accessible.role('tablist');
  accessible.state('orientation', orientation);
  return view => view.slot();
}});
`
  );
  const run = (command, ...args) =>
    spawnSync(process.execPath, [cli, command, entry, ...args], { cwd, encoding: 'utf8' });
  const text = run('compile', '--target', 'flutter');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^class Views /m);
  assert.equal(
    text.stderr,
    `${entry}:6:3: warning [host-unexpressed] (host-limit) flutter compiles this part without its accessible orientation. Flutter Semantics has no orientation property.\n`
  );
  const { diagnostics } = JSON.parse(run('compile', '--target', 'flutter', '--json').stdout);
  assert.deepEqual(
    diagnostics.map(({ code, severity, location }) => [code, severity, location.line]),
    [['host-unexpressed', 'warning', 6]]
  );
  assert.equal(run('compile', '--target', 'react').stderr, '');

  const lint = JSON.parse(run('lint', '--target', 'flutter', '--json').stdout);
  assert.equal(lint.targets.flutter.compilable, true);
  assert.deepEqual(
    lint.diagnostics.map(({ code, category, severity, location }) => [
      code,
      category,
      severity,
      location.line,
    ]),
    [['host-unexpressed', 'host-limit', 'warning', 6]]
  );
});

function writeBadTsconfigProject(t) {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'f04-bad-tsconfig-'));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    assert.equal(existsSync(root), false, 'temp root must be removed');
  });
  const entry = path.join(root, 'entry.proto.ts');
  const tsconfig = path.join(root, 'tsconfig.json');
  writeFileSync(
    entry,
    "import { definePrototype } from '@proto.ui/core/authoring';\nexport default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'cfg', setup() {\n  return v => null;\n} });\n"
  );
  writeFileSync(tsconfig, '{ "compilerOptions": { "target": ');
  return { root, entry, tsconfig };
}

test('F-04: bad tsconfig JSON reports configuration category and exit 64 in CLI and app', async (t) => {
  const { root, entry, tsconfig } = writeBadTsconfigProject(t);
  const { exitCode, stdout, stderr } = await invokeCompileCli([
    entry,
    '--project',
    tsconfig,
    '--target',
    'react',
    '--json',
  ]);
  assert.equal(stdout, '', stderr);
  assert.equal(exitCode, 64, stderr);
  const body = JSON.parse(stderr);
  assert.equal(body.status, 'error');
  assert.equal(body.diagnostics.length, 1);
  const [diag] = body.diagnostics;
  assert.equal(diag.code, 'PUI_PROJECT_ERROR');
  assert.equal(diag.category, 'configuration');
  assert.notEqual(diag.category, 'source-invalid');
  assert.equal(diag.severity, 'error');

  const compiled = await compileUnit(
    { root, tsconfig, bindings: {} },
    { source: entry, target: 'react' }
  );
  assert.equal(compiled.ok, false);
  assert.equal(compiled.failure, 'configuration');
  assert.equal(compiled.diagnostics[0].category, 'configuration');
  assert.equal(exitStatus([compiled.failure]), 64);
});

test('F-04: CLI usage errors report configuration category and exit 64 in JSON', async () => {
  for (const args of [
    ['--json', '--bogus-flag'],
    ['entry.proto.ts', '--target', 'not-a-real-target', '--json'],
  ]) {
    const { exitCode, stdout, stderr } = await invokeCompileCli(args);
    assert.equal(stdout, '', stderr);
    assert.equal(exitCode, 64, stderr);
    const [diag] = JSON.parse(stderr).diagnostics;
    assert.equal(diag.code, 'PUI_CLI_USAGE');
    assert.equal(diag.category, 'configuration');
    assert.notEqual(diag.category, 'source-invalid');
    assert.equal(diag.severity, 'error');
  }
});

function outputProject(t) {
  const tempRoot = mkdtempSync(path.join(tmpdir(), 'f04-eisdir-'));
  t.after(() => {
    rmSync(tempRoot, { recursive: true, force: true });
    assert.equal(existsSync(tempRoot), false, 'temp root must be removed');
  });
  const srcDir = path.join(tempRoot, 'src');
  mkdirSync(srcDir);
  writeFileSync(
    path.join(srcDir, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  writeFileSync(
    path.join(srcDir, 'entry.proto.ts'),
    "import { definePrototype } from '@proto.ui/core/authoring';\nexport default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'io-probe', setup() {\n  return v => null;\n} });\n"
  );
  return { tempRoot, srcDir };
}

test('a blocked map destination preserves the previous module and its own contents', async (t) => {
  const { tempRoot, srcDir } = outputProject(t);
  const dest = path.join(tempRoot, 'Account #1%.tsx');
  const map = dest + '.map';
  writeFileSync(dest, 'previous module');
  mkdirSync(map);
  const marker = path.join(map, 'keep.txt');
  writeFileSync(marker, 'previous map directory');
  const before = readdirSync(tempRoot).sort();
  const args = [
    path.join(srcDir, 'entry.proto.ts'),
    '--project',
    path.join(srcDir, 'tsconfig.json'),
    '--target',
    'react',
    '--out',
    dest,
    '--sourcemap',
    '--json',
  ];
  const blocked = await invokeCompileCli(args);
  assert.equal(blocked.exitCode, 1, blocked.stderr);
  assert.equal(JSON.parse(blocked.stderr).diagnostics[0].category, 'internal');
  assert.equal(readFileSync(dest, 'utf8'), 'previous module');
  assert.equal(readFileSync(marker, 'utf8'), 'previous map directory');
  assert.deepEqual(readdirSync(tempRoot).sort(), before);

  rmSync(map, { recursive: true });
  writeFileSync(map, 'previous map');
  const committed = await invokeCompileCli(args);
  assert.equal(committed.exitCode, 0, committed.stderr);
  assert.equal(JSON.parse(committed.stdout).mapOut, map);
  const directive = readFileSync(dest, 'utf8').trimEnd().split('\n').at(-1);
  assert.equal(directive, '//# sourceMappingURL=Account%20%231%25.tsx.map');
  assert.equal(JSON.parse(readFileSync(map, 'utf8')).file, path.basename(dest));
  assert.deepEqual(readdirSync(tempRoot).sort(), before);
});

test('F-04: EISDIR --out reports internal error and restores pre-existing directory cleanly', async (t) => {
  const { tempRoot, srcDir } = outputProject(t);
  const outdir = path.join(tempRoot, 'outdir');
  mkdirSync(outdir);
  writeFileSync(path.join(outdir, 'sentinel.txt'), 'keep me');
  const beforeEntries = readdirSync(tempRoot).sort();

  const { exitCode, stdout, stderr } = await invokeCompileCli([
    path.join(srcDir, 'entry.proto.ts'),
    '--project',
    path.join(srcDir, 'tsconfig.json'),
    '--target',
    'react',
    '--out',
    outdir,
    '--json',
  ]);
  assert.equal(stdout, '', stderr);
  assert.equal(exitCode, 1, stderr);
  const body = JSON.parse(stderr);
  assert.equal(body.status, 'error');
  assert.equal(body.diagnostics.length, 1);
  const [diag] = body.diagnostics;
  assert.equal(diag.code, 'PUI_COMPILE_ERROR');
  assert.equal(diag.category, 'internal');
  assert.notEqual(diag.category, 'compiler-missing');
  assert.equal(diag.severity, 'error');

  assert.equal(statSync(outdir).isDirectory(), true);
  assert.equal(readFileSync(path.join(outdir, 'sentinel.txt'), 'utf8'), 'keep me');
  assert.deepEqual(readdirSync(outdir), ['sentinel.txt']);
  assert.deepEqual(readdirSync(tempRoot).sort(), beforeEntries);
  assert.ok(!readdirSync(tempRoot).some((name) => name.startsWith('.proto-')));
});

test('F-04: single category policy table matches every branch category and exit code', () => {
  const expected = {
    'source-invalid': { severity: 'error', exitCode: 1 },
    'invalid-ir': { severity: 'error', exitCode: 1 },
    'configuration': { severity: 'error', exitCode: 64 },
    'compiler-missing': { severity: 'info', exitCode: 2 },
    'backend-missing': { severity: 'info', exitCode: 2 },
    'extern-unbound': { severity: 'info', exitCode: 2 },
    'host-unavailable': { severity: 'info', exitCode: 2 },
    'host-limit': { severity: 'warning', exitCode: 0 },
    'internal': { severity: 'error', exitCode: 1 },
  };
  assert.equal(typeof compileCli.diagnosticPolicyFor, 'function');
  for (const [category, policy] of Object.entries(expected)) {
    assert.deepEqual({ ...compileCli.diagnosticPolicyFor(category) }, policy, category);
  }
});

test('F-04: ComponentIRDiagnostic expresses host-unavailable and maps to exit 2 info', () => {
  const err = new ComponentIRDiagnostic(
    'some-host-unavail-code',
    undefined,
    'host unavailable',
    [],
    'host-unavailable'
  );
  assert.equal(err.category, 'host-unavailable');
  assert.equal(typeof compileCli.componentIRDiagnosticReport, 'function');
  const report = compileCli.componentIRDiagnosticReport(err, { target: 'react' });
  assert.equal(report.exitCode, 2);
  assert.equal(report.diagnostic.code, 'some-host-unavail-code');
  assert.equal(report.diagnostic.category, 'host-unavailable');
  assert.equal(report.diagnostic.severity, 'info');
  assert.equal(report.diagnostic.message, 'host unavailable');
});

test('F-04: backend-missing host-name CLI JSON carries capabilityKey, criterion and trackingRef', async (t) => {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'f04-wc-host-name-'));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    assert.equal(existsSync(root), false);
  });
  writeFileSync(
    path.join(root, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  const entry = path.join(root, 'entry.proto.ts');
  writeFileSync(
    entry,
    `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'panel', setup(def) {
  const act = def.action('constructor', () => undefined);
  def.expose.action('constructor', act);
  return view => null;
}});
`
  );
  const { exitCode, stdout, stderr } = await invokeCompileCli([
    entry,
    '--target',
    'web-components',
    '--json',
  ]);
  assert.equal(stdout, '', stderr);
  assert.equal(exitCode, 2, stderr);
  const [diag] = JSON.parse(stderr).diagnostics;
  assert.equal(diag.code, 'host-name');
  assert.equal(diag.category, 'backend-missing');
  assert.equal(diag.severity, 'info');
  assert.equal(typeof diag.capabilityKey, 'string');
  assert.ok(diag.capabilityKey.length > 0, JSON.stringify(diag));
  assert.equal(diag.capabilityKey, 'target/web-components/host-name');
  assert.ok('trackingRef' in diag, JSON.stringify(diag));
  assert.ok(diag.trackingRef === null || typeof diag.trackingRef === 'string');
  assert.ok(Array.isArray(diag.criterion) && diag.criterion.length > 0, JSON.stringify(diag));
  assert.equal(diag.ruleId, 'proto/target-lowering');
  assert.equal(diag.location.file, entry);
  assert.ok(diag.location.line > 0 && diag.location.length > 0);
  assert.ok(Array.isArray(diag.callChain) && diag.callChain.length > 0);
});
