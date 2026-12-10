// Check the proposed merge against the current target branch. A pull request
// that restores the previous target version of a path needs an explicit label.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

  for (const path of result.revertedPaths)
    console.error(
      `[pr-guard] ${JSON.stringify(path)} restores the previous target version. Review the change and label deliberate reverts '${INTENDED_REVERT_LABEL}'.`
    );
  process.exit(result.revertedPaths.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
