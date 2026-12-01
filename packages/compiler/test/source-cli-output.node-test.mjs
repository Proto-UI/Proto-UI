import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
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

test(
  'compile protects intermediate input symlinks and replaces unrelated output symlinks',
  { skip: process.platform === 'win32' },
  (t) => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'proto-output-alias-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const source = readFileSync(badge, 'utf8');
    writeFileSync(path.join(cwd, 'tsconfig.json'), '{}');
    mkdirSync(path.join(cwd, 'real', 'nested'), { recursive: true });
    const realSource = path.join(cwd, 'real', 'badge.ts');
    writeFileSync(realSource, source);
    symlinkSync(realSource, path.join(cwd, 'file-link.ts'));
    symlinkSync('file-link.ts', path.join(cwd, 'entry.ts'));
    symlinkSync(cwd, path.join(cwd, 'output-directory-alias'));
    symlinkSync('real/nested', path.join(cwd, 'directory-link'));
    symlinkSync('directory-link/../badge.ts', path.join(cwd, 'entry-with-parent.ts'));
    symlinkSync(path.join(cwd, 'directory-link'), path.join(cwd, 'directory-entry'));
    writeFileSync(path.join(cwd, 'real', 'nested', 'badge.ts'), source);

    const compile = (entry, out) =>
      spawnSync(
        process.execPath,
        [cli, 'compile', entry, '--target', 'web-components', '--out', out],
        { cwd, encoding: 'utf8' }
      );
    for (const [entry, out, target] of [
      ['entry.ts', 'file-link.ts', realSource],
      ['entry.ts', 'output-directory-alias/file-link.ts', realSource],
      ['entry-with-parent.ts', 'directory-link', 'real/nested'],
      ['directory-entry/badge.ts', 'directory-link', 'real/nested'],
    ]) {
      const refused = compile(entry, out);
      assert.equal(refused.status, 1, refused.stderr);
      assert.match(refused.stderr, /Compilation output would overwrite input file/);
      assert.equal(refused.stdout, '');
      assert.equal(readFileSync(path.join(cwd, entry), 'utf8'), source);
      assert.equal(readlinkSync(path.join(cwd, out)), target);
    }

    // The output could even point to the same file, as long as the input never traverses it.
    for (const [entry, out, target] of [
      ['entry.ts', 'unused-output.ts', realSource],
      ['directory-entry/badge.ts', 'unused-directory', 'real/nested'],
    ]) {
      const unused = path.join(cwd, out);
      symlinkSync(target, unused);
      const generated = compile(entry, unused);
      assert.equal(generated.status, 0, generated.stderr);
      assert.equal(lstatSync(unused).isSymbolicLink(), false);
      assert.match(readFileSync(unused, 'utf8'), /extends HTMLElement/);
      assert.equal(readFileSync(path.join(cwd, entry), 'utf8'), source);
    }
    assert.equal(readFileSync(realSource, 'utf8'), source);
  }
);
