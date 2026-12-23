// Check the proposed merge against the current target branch. A pull request
// that restores the previous target version of a path needs an explicit label.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const INTENDED_REVERT_LABEL = 'intended-revert';
export const DEFAULT_MAIN_BRANCH = 'main';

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

function revParse(cwd, rev) {
  const out = git(cwd, ['rev-parse', '--verify', '--end-of-options', `${rev}^{commit}`]).trim();
  if (!/^[0-9a-f]{40}$/.test(out)) throw new GitError(`'${rev}' did not resolve to a commit`);
  return out;
}

function treeEntry(cwd, tree, path) {
  return git(cwd, ['--literal-pathspecs', 'ls-tree', '-z', tree, '--', path]);
}

/** The base branch as this checkout fetched it. */
function fetchedBase(cwd, pr, env) {
  const { ref, repo } = pr.base;
  if (!ref || !repo?.full_name || repo.full_name !== env.GITHUB_REPOSITORY)
    throw new GitError(`cannot bind the base to ${ref}`);
  const remote = `refs/remotes/origin/${ref}`;
  git(cwd, ['check-ref-format', remote]);
  return git(cwd, ['show-ref', '--verify', '--hash', remote]).trim();
}

// GitHub can regenerate a proposal before the event's base SHA catches up. Only
// accept a fast-forward proven by the checkout's own refs.
function advancedTarget(cwd, pr, env, proposed) {
  git(cwd, ['merge-base', '--is-ancestor', pr.base.sha, proposed]);
  git(cwd, ['merge-base', '--is-ancestor', proposed, fetchedBase(cwd, pr, env)]);
  return proposed;
}

function advancedParent(cwd, pr, env, proposed) {
  if (!pr.stack.base.ref || pr.base.ref === pr.stack.base.ref)
    throw new GitError(`cannot bind the preceding proposal to ${pr.base.ref}`);
  const fetched = fetchedBase(cwd, pr, env);
  if (proposed !== fetched)
    throw new GitError(`preceding proposal contains ${proposed}, expected ${fetched}`);
  git(cwd, ['merge-base', '--is-ancestor', pr.base.sha, fetched]);
  return fetched;
}

// Bind this checkout to the event and verify every synthetic merge back to its stack root.
function proposedMerge(cwd, env) {
  const pr = readEvent(env).pull_request;
  const head = pr?.head?.sha;
  const base = pr?.base?.sha;
  const merge = revParse(cwd, 'HEAD');
  const sha = /^[0-9a-f]{40}$/;
  if (merge !== env.GITHUB_SHA || !sha.test(head) || !sha.test(base))
    throw new GitError(
      `checkout or PR identity mismatch (checkout=${merge}, event=${env.GITHUB_SHA})`
    );

  const parents = (commit) => git(cwd, ['show', '-s', '--format=%P', commit]).trim().split(' ');
  function verifyLayer(commit, expectedHead) {
    const [left, right, extra] = parents(commit);
    if (!right || extra || (expectedHead && right !== expectedHead))
      throw new GitError(
        `expected a two-parent merge of ${expectedHead ?? 'a stack layer'} at ${commit}, got ${left} ${right}`
      );
    const tree = git(cwd, ['rev-parse', `${commit}^{tree}`]).trim();
    if (tree !== git(cwd, ['merge-tree', '--write-tree', left, right]).trim())
      throw new GitError(`checkout ${commit} differs from merging ${right} into ${left}`);
    return left;
  }

  const first = verifyLayer(merge, head);
  let targetRef = base;
  if (first !== base && !pr.stack) targetRef = advancedTarget(cwd, pr, env, first);
  else if (first !== base) {
    const root = pr.stack.base?.sha;
    const position = pr.stack.position;
    if (!sha.test(root) || !Number.isSafeInteger(position) || position < 2 || root === base)
      throw new GitError(`first parent ${first} is not target ${base} and has no valid stack`);
    // Merged entries can still count towards position. Use it as an upper
    // bound, and require the actual first-parent chain to end at the event root.
    const proposed = parents(first)[1];
    if (proposed !== base) targetRef = advancedParent(cwd, pr, env, proposed);
    let cursor = verifyLayer(first, targetRef);
    for (let depth = 2; cursor !== root && depth < position; depth++) cursor = verifyLayer(cursor);
    if (cursor !== root) throw new GitError(`stack parent ${first} does not lead to ${root}`);
  }
  console.log(
    `[pr-guard] verified merge=${merge} parent=${first} base=${base} target=${targetRef} head=${head}`
  );
  return { headSha: head, targetRef, labels: splitLabels(pr.labels ?? []) };
}

export function evaluate({ cwd, headSha, targetRef, labels = [] }) {
  const head = revParse(cwd, headSha);
  const target = revParse(cwd, targetRef);
  if (git(cwd, ['rev-parse', '--is-shallow-repository']).trim() === 'true')
    throw new GitError('full target history required');
  const merged = git(cwd, ['merge-tree', '--write-tree', target, head]).trim();
  const intended = labels.includes(INTENDED_REVERT_LABEL);
  const revertedPaths = [];
  if (!intended) {
    const paths = git(cwd, ['diff', '--no-renames', '--name-only', '-z', target, merged]);
    for (const path of paths.split('\0').filter(Boolean)) {
      const parent = git(cwd, [
        '--literal-pathspecs',
        'log',
        '--first-parent',
        '-1',
        '--format=%P',
        target,
        '--',
        path,
      ])
        .trim()
        .split(' ')[0];
      if (parent && treeEntry(cwd, parent, path) === treeEntry(cwd, merged, path))
        revertedPaths.push(path);
    }
  }
  return { revertedPaths, intended };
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
  const targetRef =
    options.target ?? env.PR_TARGET_REF ?? pullRequest.base?.sha ?? DEFAULT_MAIN_BRANCH;
  const labels = splitLabels(options.labels ?? env.PR_LABELS ?? pullRequest.labels ?? []);
  return { headSha, targetRef, labels };
}

function main() {
  const cwd = process.env.PR_GUARD_CWD ?? process.cwd();
  let inputs;
  try {
    const args = process.argv.slice(2);
    inputs = args.includes('--verify-merge')
      ? proposedMerge(cwd, process.env)
      : resolveInputs(args, process.env, cwd);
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

  for (const path of result.revertedPaths)
    console.error(
      `[pr-guard] ${JSON.stringify(path)} restores the previous target version. Review the change and label deliberate reverts '${INTENDED_REVERT_LABEL}'.`
    );
  if (result.revertedPaths.length) process.exit(1);
  if (process.argv.includes('--verify-merge') && process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `target_sha=${inputs.targetRef}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
