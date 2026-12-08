import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { safeFile } from '../evidence.mjs';
import { validateDocument } from '../schemas.mjs';
import { dryRun } from '../benchmark.mjs';
import { extractStyle } from '../../prototypes/shadcn-style-source.mjs';

test('safeFile rejects dangling symlinks instead of bypassing lstat via existsSync', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pui-wave10-symlink-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const dangling = path.join(dir, 'link.json');
  fs.symlinkSync('/nonexistent/outside-target.json', dangling);
  assert.throws(() => safeFile(dir, 'link.json'), /Symlinks are not evidence inputs/);

  // Nested dangling directory symlink also rejected.
  const nestedLink = path.join(dir, 'sub');
  fs.symlinkSync('/nonexistent/outside-dir', nestedLink);
  assert.throws(() => safeFile(dir, 'sub/file.json'), /Symlinks are not evidence inputs/);
});

test('validateDocument rejects Object.prototype keys like constructor and toString', () => {
  for (const kind of ['constructor', 'toString', 'valueOf', '__proto__']) {
    assert.throws(() => validateDocument(kind, { arbitrary: 123 }), /Unknown document kind/);
  }
});

test('dryRun allows sibling output directories starting with scripts/benchmarks while still blocking inside them', async (t) => {
  const repoRoot = process.cwd();
  const sibling = path.join(repoRoot, `scripts-wave10-dryrun-${process.pid}-${Date.now()}`);
  t.after(() => fs.rmSync(sibling, { recursive: true, force: true }));

  // Must still reject output inside scripts/ and benchmarks/.
  await assert.rejects(
    () => dryRun({ output: path.join(repoRoot, 'scripts', 'nested-out') }),
    /Output must be outside benchmark source directories/
  );
  await assert.rejects(
    () => dryRun({ output: path.join(repoRoot, 'benchmarks', 'nested-out') }),
    /Output must be outside benchmark source directories/
  );

  // Sibling directory sharing the "scripts" prefix must NOT be falsely rejected.
  const summary = await dryRun({ output: sibling, repeats: 1 });
  assert.ok(summary);
  assert.equal(fs.existsSync(path.join(sibling, 'dataset.json')), true);
});

test('extractStyle skips inline block comments inside statements and accepts multiline/tab @apply', () => {
  const withComment = extractStyle(
    '.style-nova { .cn-x /* { ignored; } */ { @apply bg-primary /* note; } */ text-white; } }',
    'nova'
  );
  assert.equal(withComment.length, 1);
  assert.deepEqual(withComment[0].selectors, ['.style-nova', '.cn-x']);
  assert.deepEqual(withComment[0].apply, [['bg-primary', 'text-white']]);

  const multilineApply = extractStyle(
    '.style-nova { .cn-y { @apply\n  bg-primary\ttext-white; } }',
    'nova'
  );
  assert.equal(multilineApply.length, 1);
  assert.deepEqual(multilineApply[0].apply, [['bg-primary', 'text-white']]);

  assert.throws(
    () => extractStyle('.style-nova { .cn-z { @apply bg-primary /* unclosed; } }', 'nova'),
    /unterminated comment/
  );
});
