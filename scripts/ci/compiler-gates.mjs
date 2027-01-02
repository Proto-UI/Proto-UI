// The compiler's review gates: the size budget, the architecture ratchet and the
// differential test (internal/compiler/review-rules.md). They take about a second,
// so they run before every commit that touches the compiler and give feedback
// before CI does. Run by hand with `pnpm check:compiler-gates`.
// lint-staged appends the staged file names; the gates read the whole tree, so
// those arguments are ignored.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getPublicPackages } from '../build/public-packages.mjs';

const root = new URL('../..', import.meta.url);
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit', cwd: root }).status ?? 1;

// The differential test imports the compiler, which imports the workspace packages it
// depends on through their built entry points. A fresh install has not built them, and a
// pull can leave a built one older than its source. One build process builds those and what
// they need once, in dependency order: package build scripts each rebuild their own closure,
// so running them side by side races on the shared dist directories.
const packages = new Map(getPublicPackages().map((pkg) => [pkg.name, pkg]));
const newest = (dir) =>
  existsSync(dir)
    ? Math.max(
        0,
        ...readdirSync(dir, { recursive: true }).map((f) => statSync(join(dir, String(f))).mtimeMs)
      )
    : -1;
const closure = new Set();
const visit = (name) => {
  const pkg = packages.get(name);
  if (!pkg || closure.has(name)) return;
  closure.add(name);
  pkg.buildDeps.forEach(visit);
};
const manifest = new URL('packages/compiler/package.json', root);
const compilerDependencies = Object.keys(
  JSON.parse(readFileSync(manifest, 'utf8')).dependencies ?? {}
);
// The native ownership consumer also imports the public Move host directly.
[...compilerDependencies, '@proto.ui/adapter-base'].forEach(visit);
// NumberField 打包测试同时检查编译后的 JS 和类型声明。
visit('@proto.ui/prototypes-brutalist');
const unbuilt = [...closure].filter((name) => {
  const { dir } = packages.get(name);
  const built = existsSync(join(dir, 'dist')) ? statSync(join(dir, 'dist')).mtimeMs : -1;
  return built < 0 || newest(join(dir, 'src')) > built;
});
if (unbuilt.length) {
  console.log(
    `[compiler-gates] building ${unbuilt.join(', ')}: not built, or older than its source`
  );
  const built = run(process.execPath, [
    'scripts/build/public-packages.mjs',
    ...unbuilt.flatMap((name) => ['--package', name]),
  ]);
  if (built) process.exit(built);
}

const tests = ['slim-budget', 'architecture', 'target-support-ratchet', 'differential'].map(
  (name) => `packages/compiler/test/${name}.node-test.mjs`
);
process.exit(run(process.execPath, ['--test', ...tests]));
