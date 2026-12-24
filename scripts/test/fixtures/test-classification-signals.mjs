// Source snippets used only by scripts/test/test-classification.test.mjs to prove
// each strong domain harness signal is detected. Keep them out of the test file so
// the test file itself does not trip the multi-domain split gate.
export const SIGNAL_FIXTURES = {
  browser: 'import { chromium } from "playwright";',
  benchmark: 'const start = performance.now(); // benchmark',
  release: 'import { stage } from "../scripts/release/promote.mjs";',
  consumer: 'execFileSync("sh", ["-c", "pnpm pack --pack-destination out"]);',
  'generated-output': 'readFileSync("golden/snapshots/a.golden");',
  'static-analysis': 'const sf = ts.createSourceFile("a.ts", text, 99);',
  contract: 'import { schema } from "../contracts/schema.mjs";',
};

export const THREE_SIGNAL_SOURCE = [
  'import { chromium } from "playwright";',
  'const start = performance.now(); // benchmark',
  'const sf = ts.createSourceFile("a.ts", text, 99);',
].join('\n');

export const BUSY_TEST_SOURCE = [
  'import { chromium } from "playwright";',
  'const start = performance.now(); // benchmark',
  'execFileSync("sh", ["-c", "npm install"]);',
  'const sf = ts.createSourceFile("a.ts", text, 99);',
].join('\n');
