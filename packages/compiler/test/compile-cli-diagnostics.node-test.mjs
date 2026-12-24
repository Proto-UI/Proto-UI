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
export default definePrototype({ name: 'panel', setup(def) {
  const act = def.action('constructor', activate);
  def.expose.action('constructor', act);
  return view => view.el('div');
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
export default definePrototype({ name: 'views', setup(def) {
  const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', { initialize: () => 'vertical' });
  const accessible = asAccessible();
  accessible.role('tablist');
  accessible.state('orientation', orientation);
  return view => view.el('div', {}, [view.slot()]);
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
