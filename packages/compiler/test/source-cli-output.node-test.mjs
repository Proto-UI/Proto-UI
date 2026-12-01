import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const badge = new URL(
  '../../../internal/compiler/examples/readonly-badge.proto.ts.txt',
  import.meta.url
);

test('compile preserves its entry, helpers, project configuration, and bindings', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-source-output-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const entry = 'badge.proto.ts';
  const source = readFileSync(badge, 'utf8');
  assert.match(source, /badgeStyle\(read\.get\(props\.tone\)\)/);
  const inputs = {
    [entry]: `import { labelTone } from './helper';\n${source.replace(
      'badgeStyle(read.get(props.tone))',
      'badgeStyle(labelTone(read.get(props.tone)))'
    )}`,
    'helper.ts': 'export function labelTone(tone: string): string { return tone; }\n',
    'tsconfig.json': JSON.stringify({ extends: './base.json' }),
    'base.json': JSON.stringify({ compilerOptions: { strict: true } }),
    'bindings.json': '{}',
  };
  for (const [name, contents] of Object.entries(inputs)) {
    writeFileSync(path.join(cwd, name), contents);
  }
  const compile = (input, output) =>
    spawnSync(
      process.execPath,
      [cli, 'compile', input, '--target', 'react', '--bindings', 'bindings.json', '--out', output],
      { cwd, encoding: 'utf8' }
    );
  const withoutOverwrite = (input, output) => {
    const result = compile(input, output);
    assert.equal(result.status, 1, output);
    assert.match(result.stderr, /Compilation output would overwrite input file/);
    assert.equal(result.stdout, '');
    for (const [name, contents] of Object.entries(inputs)) {
      assert.equal(readFileSync(path.join(cwd, name), 'utf8'), contents, name);
    }
  };
  for (const output of Object.keys(inputs)) withoutOverwrite(entry, output);

  if (process.platform !== 'win32') {
    symlinkSync(cwd, path.join(cwd, 'alias'), 'dir');
    withoutOverwrite(entry, 'alias/badge.proto.ts');
    symlinkSync(entry, path.join(cwd, 'linked.proto.ts'));
    withoutOverwrite('linked.proto.ts', 'linked.proto.ts');
    withoutOverwrite('linked.proto.ts', entry);
    assert.equal(lstatSync(path.join(cwd, 'linked.proto.ts')).isSymbolicLink(), true);
  }

  const generated = compile(entry, 'generated.ts');
  assert.equal(generated.status, 0, generated.stderr);
  assert.match(readFileSync(path.join(cwd, 'generated.ts'), 'utf8'), /export \{/);
});
