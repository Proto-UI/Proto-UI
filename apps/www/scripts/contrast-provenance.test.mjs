import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { readContrastProvenance } from './contrast-provenance.mjs';

const CSS_FILES = [
  'apps/www/src/styles/proto-ui-tokens.generated.css',
  'apps/www/src/styles/proto-ui-style.css',
  'apps/www/src/styles/shadcn-theme.css',
];
const THEME = 'packages/themes/theme.ts';

function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function put(root, relative, contents) {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, contents);
}

function repository(t, theme = 'export const color = "black";\n') {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'contrast-provenance-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '--quiet');
  git(root, 'config', 'user.email', 'contrast-test@example.invalid');
  git(root, 'config', 'user.name', 'Contrast Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.hooksPath', path.join(root, '.git', 'no-test-hooks'));
  put(root, '.gitignore', `${CSS_FILES.join('\n')}\nnode_modules/\n.astro/\n`);
  put(root, THEME, theme);
  put(root, 'packages/runtime/index.ts', 'export const runtime = true;\n');
  put(root, 'packages/adapters/react/index.ts', 'export const adapter = true;\n');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'Fixture source');
  for (const file of CSS_FILES) put(root, file, `/* ${file} */\n:root { --color: black; }\n`);
  return root;
}

describe('contrast source provenance', () => {
  it('pins the full clean HEAD tree and exact generated CSS bytes reproducibly', (t) => {
    const root = repository(t);
    const expected = {
      head: git(root, 'rev-parse', 'HEAD'),
      tree: git(root, 'rev-parse', 'HEAD^{tree}'),
      generated: Object.fromEntries(
        CSS_FILES.map((file) => [
          file,
          createHash('sha256')
            .update(readFileSync(path.join(root, file)))
            .digest('hex'),
        ])
      ),
    };
    assert.deepEqual(readContrastProvenance(root), expected);
    assert.deepEqual(readContrastProvenance(root), expected);
    put(root, CSS_FILES[0], ':root { --color: white; }\n');
    const regenerated = readContrastProvenance(root);
    assert.equal(regenerated.head, expected.head);
    assert.equal(regenerated.tree, expected.tree);
    assert.notEqual(regenerated.generated[CSS_FILES[0]], expected.generated[CSS_FILES[0]]);
  });

  for (const state of ['unstaged', 'staged', 'untracked']) {
    it(`rejects ${state} theme source edits outside the documentation root`, (t) => {
      const root = repository(t);
      const target = state === 'untracked' ? 'packages/themes/new-theme.ts' : THEME;
      put(root, target, 'export const color = "white";\n');
      if (state === 'staged') git(root, 'add', target);
      assert.throws(() => readContrastProvenance(root), /clean repository/);
    });
  }

  it('rejects dirty runtime and adapter sources, not just themes', (t) => {
    const root = repository(t);
    for (const file of ['packages/runtime/index.ts', 'packages/adapters/react/index.ts']) {
      const original = readFileSync(path.join(root, file));
      put(root, file, 'export const changed = true;\n');
      assert.throws(() => readContrastProvenance(root), /clean repository/);
      put(root, file, original);
    }
  });

  it('does not ignore untracked changes inside a tracked submodule', (t) => {
    const root = repository(t);
    const child = repository(t);
    git(
      root,
      '-c',
      'protocol.file.allow=always',
      'submodule',
      'add',
      '--quiet',
      child,
      'packages/vendor'
    );
    git(root, 'commit', '--quiet', '-am', 'Track local submodule');
    const baseline = readContrastProvenance(root);
    put(root, 'packages/vendor/untracked.ts', 'export const dirty = true;\n');
    assert.throws(() => readContrastProvenance(root), /clean repository/);
    rmSync(path.join(root, 'packages/vendor/untracked.ts'));
    assert.deepEqual(readContrastProvenance(root), baseline);
  });

  for (const file of CSS_FILES) {
    it(`rejects a missing required generated output: ${path.basename(file)}`, (t) => {
      const root = repository(t);
      rmSync(path.join(root, file));
      assert.throws(() => readContrastProvenance(root), /requires generated CSS/);
    });
  }

  it('rejects a nested directory instead of silently changing the source boundary', (t) => {
    const root = repository(t);
    assert.throws(() => readContrastProvenance(path.join(root, 'apps/www')), /repository root/);
  });
});
