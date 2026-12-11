// The compiler's review gates: the size budget, the architecture ratchet and the
// differential test (internal/compiler/review-rules.md). They take about a second,
// so they run before every commit that touches the compiler and give feedback
// before CI does. Run by hand with `pnpm check:compiler-gates`.
// lint-staged appends the staged file names; the gates read the whole tree, so
// those arguments are ignored.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = new URL('../..', import.meta.url);
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit', cwd: root }).status ?? 1;

// The differential test imports the compiler, which imports the workspace packages it
// depends on through their built entry points. A fresh install has not built them yet.
const manifest = new URL('packages/compiler/package.json', root);
const { dependencies = {} } = JSON.parse(readFileSync(manifest, 'utf8'));
const require = createRequire(manifest);
const unbuilt = Object.keys(dependencies).filter((name) => {
  if (!String(dependencies[name]).startsWith('workspace:')) return false;
  try {
    require.resolve(name);
    return false;
  } catch {
    return true;
  }
});
if (unbuilt.length) {
  console.log(`[compiler-gates] building ${unbuilt.join(', ')} and what they need first`);
  const built = run('corepack', ['pnpm', '--filter', '@proto.ui/compiler^...', 'run', 'build']);
  if (built) process.exit(built);
}

const tests = ['slim-budget', 'architecture', 'differential'].map(
  (name) => `packages/compiler/test/${name}.node-test.mjs`
);
process.exit(run(process.execPath, ['--test', ...tests]));
