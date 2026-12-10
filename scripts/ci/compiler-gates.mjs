// The compiler's review gates: the size budget, the architecture ratchet and the
// differential test (internal/compiler/review-rules.md). They take about a second,
// so they run before every commit that touches the compiler and give feedback
// before CI does. Run by hand with `pnpm check:compiler-gates`.
// lint-staged appends the staged file names; the gates read the whole tree, so
// those arguments are ignored.
import { spawnSync } from 'node:child_process';

const tests = ['slim-budget', 'architecture', 'differential'].map(
  (name) => `packages/compiler/test/${name}.node-test.mjs`
);
const { status } = spawnSync(process.execPath, ['--test', ...tests], {
  stdio: 'inherit',
  cwd: new URL('../..', import.meta.url),
});
process.exit(status ?? 1);
