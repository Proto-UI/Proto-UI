// Owned by scripts/test/run-compiler-analysis-report.test.mjs.
// Deterministic passing fixture for the compiler-analysis report runner only.
// Lives outside packages/compiler/test and outside generated/evidence paths.
import { writeSync } from 'node:fs';
import test from 'node:test';

test('compiler analysis report pass fixture', () => {
  writeSync(1, 'FIXTURE_PASS_STDOUT_MARKER\n');
  writeSync(2, 'FIXTURE_PASS_STDERR_MARKER\n');
});
