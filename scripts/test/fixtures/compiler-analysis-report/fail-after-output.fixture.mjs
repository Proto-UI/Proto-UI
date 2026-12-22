// Owned by scripts/test/run-compiler-analysis-report.test.mjs.
// Writes to fd 1 and fd 2, then exits 7 to verify failure and output retention.
// Lives outside packages/compiler/test and outside generated/evidence paths.
import { writeSync } from 'node:fs';

writeSync(1, 'FIXTURE_FAIL_STDOUT_BEFORE_EXIT\n');
writeSync(2, 'FIXTURE_FAIL_STDERR_BEFORE_EXIT\n');
process.exit(7);
