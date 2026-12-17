import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));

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
