import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const compilerDir = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const SKIP_EXT = /\.(?:md|json|toml|lock)$/i;
// Comments and whitespace are formatter-owned (lint-staged runs Prettier on every
// commit), so the anti-regression ratchet measures semantic bytes instead of raw
// bytes. RAW_BYTE_CEILING stays as a loose guard against comment/string bloat.
const SEMANTIC_BYTE_CEILING = 584_000;
const RAW_BYTE_CEILING = 770_000;

function semanticBytes(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s+/g, '').length;
}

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

test('compiler tracked source size stays within slimming anti-regression ceiling', (t) => {
  const files = collectTrackedFiles();
  assert.ok(files.length > 0, 'expected tracked compiler files');
  assert.ok(files.length <= 60, `expected <= 60 tracked files, got ${files.length}`);
  let rawBytes = 0;
  let totalBytes = 0;
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    rawBytes += statSync(file).size;
    totalBytes += semanticBytes(text);
  }
  // Report the measured headroom from the same numbers the assertions below
  // use, so a PR lane shows the remaining budget without a second algorithm.
  t.diagnostic(
    `compiler slim budget: ${files.length} files, raw ${rawBytes}/${RAW_BYTE_CEILING} B, semantic ${totalBytes}/${SEMANTIC_BYTE_CEILING} B`
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = [
      '| metric | measured | ceiling | headroom |',
      '| --- | --- | --- | --- |',
      `| tracked files | ${files.length} | 60 | ${60 - files.length} |`,
      `| raw bytes | ${rawBytes} | ${RAW_BYTE_CEILING} | ${RAW_BYTE_CEILING - rawBytes} |`,
      `| semantic bytes | ${totalBytes} | ${SEMANTIC_BYTE_CEILING} | ${SEMANTIC_BYTE_CEILING - totalBytes} |`,
    ];
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Compiler slim budget\n\n${rows.join('\n')}\n`
    );
  }
  assert.ok(
    totalBytes <= SEMANTIC_BYTE_CEILING,
    `tracked compiler semantic source grew to ${totalBytes} B (ceiling ${SEMANTIC_BYTE_CEILING} B)`
  );
  assert.ok(
    rawBytes <= RAW_BYTE_CEILING,
    `tracked compiler raw source grew to ${rawBytes} B (ceiling ${RAW_BYTE_CEILING} B)`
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
