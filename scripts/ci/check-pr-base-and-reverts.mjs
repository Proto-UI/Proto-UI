// Pull-request base and silent-revert guard.
//
// A pull request opened from a stale `main` (or from another PR's branch)
// carries, in its diff, the reverse of whatever landed on `main` after its
// branch point. GitHub resolves those paths in favour of the PR side, so
// merging silently reverts work already on `main`.
//
// Two independent signals are checked:
//
//   1. base-ref     - the PR targets a branch other than `main`. Merging then
//                     reports `merged: true` but the work never reaches `main`.
//                     The `intended-revert` label does not suppress this.
//   2. stale-revert - for a path the PR side leaves at its merge-base blob
//                     while `main` has since changed or deleted it, merging
//                     throws away `main`'s version.
//
// Blobs are compared by object id; no file text is diffed.
//
// Exit codes: 0 clean (or only intended reverts), 1 violation, 2 not evaluable.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const INTENDED_REVERT_LABEL = 'intended-revert';
export const DEFAULT_MAIN_BRANCH = 'main';

const MISSING = '<missing>';

class GitError extends Error {}

function git(cwd, args, { input } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    input,
  });
  if (result.error) throw new GitError(`git ${args.join(' ')}: ${result.error.message}`);
  if (result.status !== 0)
    throw new GitError(
      `git ${args.join(' ')} exited ${result.status}: ${String(result.stderr).trim()}`
    );
  return result.stdout;
}

function tryGit(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) return null;
  return result.stdout;
}

function revParse(cwd, rev) {
  const out = git(cwd, ['rev-parse', '--verify', '--end-of-options', `${rev}^{commit}`]).trim();
  if (!/^[0-9a-f]{40}$/.test(out)) throw new GitError(`'${rev}' did not resolve to a commit`);
  return out;
}

function isShallow(cwd) {
  return (tryGit(cwd, ['rev-parse', '--is-shallow-repository']) ?? 'false').trim() === 'true';
}

function mergeBase(cwd, a, b) {
  const result = spawnSync('git', ['merge-base', a, b], { cwd, encoding: 'utf8' });
  if (result.status === 1) return null; // unrelated histories
  if (result.status !== 0)
    throw new GitError(`git merge-base exited ${result.status}: ${String(result.stderr).trim()}`);
  return result.stdout.trim();
}

/** Changed paths between two commits. `-z` keeps newlines; `--no-renames`
 * judges each side of a rename on its own blob. */
function changedPaths(cwd, from, to) {
  return git(cwd, ['diff', '--name-only', '-z', '--no-renames', from, to])
    .split('\0')
    .filter((entry) => entry.length > 0);
}

/** Blob ids for `<rev>:<path>` triples in one `cat-file --batch-check` call.
 * A path absent from that tree yields MISSING. */
function blobIds(cwd, requests) {
  if (requests.length === 0) return [];
  const input = requests.map(([rev, p]) => `${rev}:${p}\n`).join('');
  const out = git(cwd, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], { input });
  const lines = out.split('\n').filter((line) => line.length > 0);
  if (lines.length !== requests.length)
    throw new GitError(`cat-file returned ${lines.length} rows for ${requests.length} requests`);
  return lines.map((line) => {
    const [id, type] = line.split(' ');
    if (type === 'missing' || type === undefined) return MISSING;
    // Only blobs participate: a path that is now a tree is a structural change.
    return type === 'blob' ? id : MISSING;
  });
}

/**
 * Evaluate the guard.
 *
 * @returns {{baseViolation: object|null, revertedPaths: Array<{path: string}>, intended: boolean}}
 */
export function evaluate({ cwd, baseRef, headSha, targetRef, mainBranch, labels = [] }) {
  if (!headSha || !targetRef)
    throw new GitError(
      `missing pull-request head or target: --head=${headSha ?? ''} --target=${targetRef ?? ''}`
    );
  if (!mainBranch) throw new GitError('missing --main-branch');

  const baseViolation =
    baseRef === mainBranch
      ? null
      : {
          kind: 'base-ref',
          message: `pull request base is '${baseRef ?? ''}' but must be '${mainBranch}'`,
        };

  // The label authorises reverting `main` content; it cannot make a stacked PR ship.
  const intended = labels.includes(INTENDED_REVERT_LABEL);

  const head = revParse(cwd, headSha);
  const target = revParse(cwd, targetRef);
  if (isShallow(cwd)) throw new GitError('shallow clone: merge-base and history are unreliable');

  const base = mergeBase(cwd, target, head);
  if (base === null) return { baseViolation, revertedPaths: [], intended };
  if (intended) return { baseViolation, revertedPaths: [], intended };

  const targetChanged = changedPaths(cwd, base, target);

  // A path is a stale revert when main moved it away from the merge-base blob
  // and the PR side still carries the merge-base blob (including "deleted").
  const requests = [];
  for (const p of targetChanged) {
    requests.push([base, p], [target, p], [head, p]);
  }
  const ids = blobIds(cwd, requests);
  const revertedPaths = [];
  for (let index = 0; index < targetChanged.length; index += 1) {
    const p = targetChanged[index];
    const [atBase, atTarget, atHead] = ids.slice(index * 3, index * 3 + 3);
    // main changed this path…
    if (atBase === atTarget) continue;
    // …and PR matches main (including both deleting the file): no revert.
    if (atHead === atTarget) continue;
    // …and the PR side still carries the merge-base blob. A deletion is the
    // same defect: the file is gone from the PR tree while main has a newer
    // version, so merging removes it again.
    if (atHead !== atBase && atHead !== MISSING) continue;
    revertedPaths.push(p);
  }

  return { baseViolation, revertedPaths, intended };
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) continue;
    const equals = arg.indexOf('=');
    if (equals !== -1) {
      options[arg.slice(2, equals)] = arg.slice(equals + 1);
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      options[arg.slice(2)] = 'true';
      continue;
    }
    options[arg.slice(2)] = value;
    index += 1;
  }
  return options;
}

function readEvent(env) {
  const eventPath = env.GITHUB_EVENT_PATH;
  if (!eventPath) return {};
  try {
    return JSON.parse(readFileSync(eventPath, 'utf8'));
  } catch {
    return {};
  }
}

function splitLabels(raw) {
  if (Array.isArray(raw)) return raw.map((label) => String(label.name ?? label).trim());
  return String(raw ?? '')
    .split(/[,\n]/)
    .map((label) => label.trim())
    .filter((label) => label.length > 0);
}

export function resolveInputs(argv, env, cwd) {
  const options = parseArgs(argv);
  const event = readEvent(env);
  const pullRequest = event.pull_request ?? {};
  const headSha = options.head ?? env.PR_HEAD_SHA ?? pullRequest.head?.sha ?? revParse(cwd, 'HEAD');
  const baseRef = options['base-ref'] ?? env.PR_BASE_REF ?? pullRequest.base?.ref;
  const targetRef =
    options.target ?? env.PR_TARGET_REF ?? pullRequest.base?.ref ?? DEFAULT_MAIN_BRANCH;
  const mainBranch = options['main-branch'] ?? env.PR_MAIN_BRANCH ?? DEFAULT_MAIN_BRANCH;
  const labels = splitLabels(options.labels ?? env.PR_LABELS ?? pullRequest.labels ?? []);
  return { baseRef, headSha, targetRef, mainBranch, labels };
}

function main() {
  const cwd = process.env.PR_GUARD_CWD ?? process.cwd();
  let inputs;
  try {
    inputs = resolveInputs(process.argv.slice(2), process.env, cwd);
  } catch (error) {
    console.error(`[pr-guard] cannot resolve inputs: ${error.message}`);
    process.exit(2);
  }

  let result;
  try {
    result = evaluate({ cwd, ...inputs });
  } catch (error) {
    console.error(`[pr-guard] cannot evaluate: ${error.message}`);
    process.exit(2);
  }

  let failed = false;
  if (result.baseViolation) {
    failed = true;
    console.error(`::error::${result.baseViolation.message}`);
  }
  if (result.revertedPaths.length > 0) {
    failed = true;
    for (const p of result.revertedPaths)
      console.error(
        `::error file=${p}::This pull request would revert ${p} to its merge-base blob while ${inputs.mainBranch} has changed it. Rebase onto ${inputs.mainBranch}; add the '${INTENDED_REVERT_LABEL}' label only if the revert is deliberate.`
      );
  }
  if (result.intended && result.baseViolation)
    console.error(
      `[pr-guard] '${INTENDED_REVERT_LABEL}' does not excuse a non-'${inputs.mainBranch}' base.`
    );

  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
