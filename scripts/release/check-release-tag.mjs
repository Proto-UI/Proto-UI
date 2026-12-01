import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { getRoot, readVersion } from './version-utils.mjs';

export function checkReleaseTag(rootDir = getRoot()) {
  const tag = `v${readVersion(rootDir).raw}`;
  const ref = `refs/tags/${tag}`;
  const peeled = `${ref}^{}`;
  const git = (...args) => execFileSync('git', args, { cwd: rootDir, encoding: 'utf8' }).trim();
  const head = git('rev-parse', 'HEAD');
  const remote = git('ls-remote', '--tags', 'origin', ref, peeled);
  if (!remote) return 'missing';

  const refs = new Map(
    remote.split('\n').map((line) => {
      const [object, name] = line.split('\t');
      return [name, object];
    })
  );
  const target = refs.get(peeled) ?? refs.get(ref);
  if (target !== head) {
    throw new Error(`Release tag ${tag} points to ${target} on origin; expected checkout ${head}`);
  }
  return 'matches';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(checkReleaseTag());
}
