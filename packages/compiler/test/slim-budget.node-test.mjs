import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const compilerDir = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const SKIP_EXT = /\.(?:md|json|toml|lock)$/i;
const BYTE_CEILING = 785_000;

function collectTrackedFiles() {
  try {
    const out = execFileSync(
      'git',
      [
        'ls-files',
        '-z',
        'packages/compiler/src',
        'packages/compiler/support',
        'packages/compiler/prelude',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    );
    return out
      .split('\0')
      .filter((rel) => rel && !SKIP_EXT.test(rel))
      .map((rel) => path.join(repoRoot, rel));
  } catch {
    const found = [];
    for (const sub of ['src', 'support', 'prelude']) {
      const stack = [path.join(compilerDir, sub)];
      while (stack.length) {
        const cur = stack.pop();
        for (const ent of readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, ent.name);
          if (ent.isDirectory()) stack.push(full);
          else if (!SKIP_EXT.test(ent.name)) found.push(full);
        }
      }
    }
    return found;
  }
}

test('compiler tracked source size stays within slimming anti-regression ceiling', () => {
  const files = collectTrackedFiles();
  assert.ok(files.length > 0, 'expected tracked compiler files');
  assert.ok(files.length <= 60, `expected <= 60 tracked files, got ${files.length}`);
  const totalBytes = files.reduce((sum, file) => sum + statSync(file).size, 0);
  assert.ok(
    totalBytes <= BYTE_CEILING,
    `tracked compiler source grew to ${totalBytes} B (ceiling ${BYTE_CEILING} B)`
  );
});

test('packages/compiler/src contains English-only source with zero CJK characters', () => {
  const stack = [path.join(compilerDir, 'src')];
  const offenders = [];
  while (stack.length) {
    const cur = stack.pop();
    for (const ent of readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (!SKIP_EXT.test(ent.name)) {
        const text = readFileSync(full, 'utf8');
        if (/[\u4e00-\u9fff]/.test(text)) {
          offenders.push(path.relative(repoRoot, full));
        }
      }
    }
  }
  assert.deepEqual(offenders, [], `CJK characters found in: ${offenders.join(', ')}`);
});
