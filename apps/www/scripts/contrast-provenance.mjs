import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

const GENERATED_CSS = [
  'apps/www/src/styles/proto-ui-tokens.generated.css',
  'apps/www/src/styles/proto-ui-style.css',
  'apps/www/src/styles/shadcn-theme.css',
];

function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  });
}

function cleanIdentity(root) {
  const identity = git(root, ['rev-parse', '--verify', 'HEAD']).trim();
  const tree = git(root, ['rev-parse', '--verify', 'HEAD^{tree}']).trim();
  if (
    git(root, [
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
      '--ignore-submodules=none',
    ])
  ) {
    throw new Error(
      'Contrast provenance requires a clean repository, including untracked files and submodules.'
    );
  }
  return { head: identity, tree };
}

/**
 * Pin all tracked sources to a clean commit, plus the docs' generated CSS bytes.
 * This is a local audit boundary, not a hermetic dependency or build attestation.
 * @param {string} root Actual repository root, not the docs application directory.
 * @returns {{ head: string, tree: string, generated: Record<string, string> }}
 */
export function readContrastProvenance(root) {
  root = realpathSync(root);
  if (realpathSync(git(root, ['rev-parse', '--show-toplevel']).trim()) !== root) {
    throw new Error('Contrast provenance requires the repository root.');
  }
  const before = cleanIdentity(root);
  const generated = {};
  for (const relative of GENERATED_CSS) {
    let bytes;
    try {
      bytes = readFileSync(path.join(root, relative));
    } catch {
      throw new Error(`Contrast provenance requires generated CSS: ${relative}`);
    }
    generated[relative] = createHash('sha256').update(bytes).digest('hex');
  }
  const after = cleanIdentity(root);
  if (before.head !== after.head || before.tree !== after.tree) {
    throw new Error('Contrast provenance changed while reading the repository.');
  }
  return { ...before, generated };
}
