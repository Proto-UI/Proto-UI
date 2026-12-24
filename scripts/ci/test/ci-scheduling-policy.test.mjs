import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { collectViolations, WORKFLOW_DIR } from '../check-ci-schedule.mjs';

const repoRoot = new URL('../../../', import.meta.url).pathname;

function fixtureWorkflowDir(files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pui-ci-schedule-'));
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

const ciSkeleton = `
name: CI
on:
  pull_request:
  workflow_dispatch:
  schedule:
    - cron: '0 0 * * *'
    - cron: '0 8 * * *'
    - cron: '0 16 * * *'
concurrency:
  group: ci
  cancel-in-progress: true
jobs:
  lockstep-check: { runs-on: ubuntu-latest, steps: [] }
  public_package_plan: { runs-on: ubuntu-latest, steps: [] }
  type-check: { if: "github.event_name != 'pull_request'", runs-on: ubuntu-latest, steps: [] }
  test: { if: "always() && github.event_name != 'pull_request'", runs-on: ubuntu-latest, steps: [] }
  release-scan: { if: "github.event_name != 'pull_request'", runs-on: ubuntu-latest, steps: [] }
  cycle-report:
    if: "always() && github.event_name != 'pull_request'"
    runs-on: ubuntu-latest
    permissions: { contents: read, actions: read }
    steps: []
`;

test('the live workflow inventory passes the scheduling policy', () => {
  const violations = collectViolations();
  assert.deepEqual(violations, [], `unexpected violations: ${JSON.stringify(violations, null, 2)}`);
});

test('a push trigger anywhere fails closed', () => {
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton,
    'other.yml': `
name: Other
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs: {}
`,
  });
  const violations = collectViolations(dir);
  assert.ok(
    violations.some((v) => v.rule === 'forbidden-trigger' && v.file === `${WORKFLOW_DIR}/other.yml`)
  );
});

test('a second regression schedule owner is rejected', () => {
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton,
    'extra.yml': `
name: Extra
on:
  pull_request:
  schedule:
    - cron: '0 8 * * *'
permissions:
  contents: read
jobs: {}
`,
  });
  const violations = collectViolations(dir);
  assert.ok(violations.some((v) => v.rule === 'duplicate-schedule'));
});

test('unguarded pull_request context under a non-PR trigger is rejected', () => {
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton,
    'diag.yml': `
name: Diag
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  lane:
    runs-on: ubuntu-latest
    steps:
      - run: echo \${{ github.event.pull_request.head.sha }}
`,
  });
  const violations = collectViolations(dir);
  assert.ok(violations.some((v) => v.rule === 'unguarded-pr-context'));
});

test('guard expressions on the same line satisfy the context rule', () => {
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton,
    'diag.yml': `
name: Diag
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  lane:
    runs-on: ubuntu-latest
    steps:
      - run: echo \${{ github.event.pull_request.head.sha || github.sha }}
`,
  });
  const violations = collectViolations(dir);
  assert.equal(violations.filter((v) => v.rule === 'unguarded-pr-context').length, 0);
});

test('a drifted cron set on the owner is rejected', () => {
  const drifted = ciSkeleton.replace("- cron: '0 16 * * *'", "- cron: '15 16 * * *'");
  const dir = fixtureWorkflowDir({ 'ci.yml': drifted });
  const violations = collectViolations(dir);
  assert.ok(violations.some((v) => v.rule === 'regression-slots'));
});

test('workflow-level permissions on the owner violate token-escalation hygiene', () => {
  const drifted = ciSkeleton.replace(
    'concurrency:',
    'permissions:\n  contents: read\nconcurrency:'
  );
  const dir = fixtureWorkflowDir({ 'ci.yml': drifted });
  const violations = collectViolations(dir);
  assert.ok(violations.some((v) => v.rule === 'token-escalation'));
});

test('a missing cycle-report job grant is rejected', () => {
  const drifted = ciSkeleton.replace(
    '    permissions: { contents: read, actions: read }',
    '    permissions: { contents: read }'
  );
  const dir = fixtureWorkflowDir({ 'ci.yml': drifted });
  const violations = collectViolations(dir);
  assert.ok(violations.some((v) => v.rule === 'cycle-report-permissions'));
});

test('a pull_request trigger outside the lightweight allowlist is rejected', () => {
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton,
    'heavy-evidence.yml': `
name: Heavy evidence
on:
  pull_request:
  workflow_dispatch:
  workflow_call:
permissions:
  contents: read
jobs: {}
`,
  });
  const violations = collectViolations(dir);
  assert.ok(
    violations.some(
      (v) =>
        v.rule === 'pull-request-not-allowed' && v.file === `${WORKFLOW_DIR}/heavy-evidence.yml`
    )
  );
});

test('an expensive owner job cannot turn each PR update into a full cycle', () => {
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton.replace(
      '  type-check: { if: "github.event_name != \'pull_request\'",',
      '  type-check: {'
    ),
  });
  assert.ok(collectViolations(dir).some((v) => v.rule === 'heavy-pr-fanout'));
});

test('an OR bypass cannot turn a scheduled-only condition into a PR flood', () => {
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton.replace(
      '"github.event_name != \'pull_request\'"',
      '"github.event_name != \'pull_request\' || true"'
    ),
  });
  assert.ok(collectViolations(dir).some((v) => v.rule === 'heavy-pr-fanout'));
});

test('lightweight pr-typecheck is admitted only on pull_request and rejected otherwise', () => {
  const validDir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton.replace(
      '  type-check:',
      '  pr-typecheck: { if: "github.event_name == \'pull_request\'", runs-on: ubuntu-latest, steps: [] }\n  type-check:'
    ),
  });
  assert.deepEqual(
    collectViolations(validDir).filter((v) =>
      ['heavy-pr-fanout', 'pr-only-lightweight-guard'].includes(v.rule)
    ),
    []
  );

  const invalidDir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton.replace(
      '  type-check:',
      '  pr-typecheck: { runs-on: ubuntu-latest, steps: [] }\n  type-check:'
    ),
  });
  assert.ok(collectViolations(invalidDir).some((v) => v.rule === 'pr-only-lightweight-guard'));
});

test('nested cycle evidence cannot be cancelled by a manual dispatch', (t) => {
  for (const cancellation of ['false', 'true', '${{ true }}']) {
    const dir = fixtureWorkflowDir({
      'ci.yml': ciSkeleton.replace(
        'jobs:\n',
        `jobs:\n  production:\n    if: "github.event_name != 'pull_request'"\n    uses: ./.github/workflows/production.yml\n`
      ),
      'production.yml': `
on:
  workflow_call:
permissions:
  contents: read
jobs:
  native:
    uses: ./.github/workflows/native.yml
`,
      'native.yml': `
on:
  workflow_call:
  workflow_dispatch:
permissions:
  contents: read
concurrency:
  group: native-main
  cancel-in-progress: ${cancellation}
jobs: {}
`,
    });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const violations = collectViolations(dir).filter((v) => v.rule === 'cycle-callee-cancellation');
    assert.deepEqual(
      violations.map((v) => v.file),
      cancellation === 'false' ? [] : [`${WORKFLOW_DIR}/native.yml`]
    );
  }
});

test('a nested cycle rejects a missing browser source even when its job is conditional', (t) => {
  const suite = 'apps/www/test/current.browser.test.ts';
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton.replace(
      'jobs:\n',
      `jobs:\n  production:\n    if: "github.event_name != 'pull_request'"\n    uses: ./.github/workflows/production.yml\n`
    ),
    'production.yml': `
on:
  workflow_call:
permissions: { contents: read }
jobs:
  native:
    uses: ./.github/workflows/native.yml
`,
    'native.yml': `
on:
  workflow_call:
  workflow_dispatch:
permissions: { contents: read }
jobs:
  native:
    if: false
    continue-on-error: true
    runs-on: ubuntu-latest
    steps:
      - run: corepack pnpm@10.32.1 exec vitest run ${suite}
`,
  });
  const sourceRoot = mkdtempSync(path.join(os.tmpdir(), 'pui-ci-source-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.after(() => rmSync(sourceRoot, { recursive: true, force: true }));
  const failures = () =>
    collectViolations(dir, sourceRoot).filter((v) => v.rule === 'cycle-browser-source-missing');
  const expected = [
    {
      file: `${WORKFLOW_DIR}/native.yml`,
      rule: 'cycle-browser-source-missing',
      detail: `job 'native' references missing browser suite '${suite}'`,
    },
  ];
  assert.deepEqual(failures(), expected);
  mkdirSync(path.dirname(path.join(sourceRoot, suite)), { recursive: true });
  writeFileSync(path.join(sourceRoot, suite), '// Current native test source\n');
  assert.deepEqual(failures(), []);
  rmSync(path.join(sourceRoot, suite));
  assert.deepEqual(failures(), expected);
});

test('catches forbidden triggers and unallowed pull_request in YAML array and scalar on: forms', (t) => {
  const dir = fixtureWorkflowDir({
    'ci.yml': ciSkeleton,
    'array-triggers.yml': `
on: [push, pull_request, pull_request_target]
permissions:
  contents: read
jobs: {}
`,
    'scalar-trigger.yml': `
on: push
permissions:
  contents: read
jobs: {}
`,
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const violations = collectViolations(dir);
  assert.ok(
    violations.some(
      (v) =>
        v.file === `${WORKFLOW_DIR}/array-triggers.yml` &&
        v.rule === 'forbidden-trigger' &&
        v.detail.includes("'push'")
    )
  );
  assert.ok(
    violations.some(
      (v) =>
        v.file === `${WORKFLOW_DIR}/array-triggers.yml` &&
        v.rule === 'forbidden-trigger' &&
        v.detail.includes("'pull_request_target'")
    )
  );
  assert.ok(
    violations.some(
      (v) =>
        v.file === `${WORKFLOW_DIR}/array-triggers.yml` && v.rule === 'pull-request-not-allowed'
    )
  );
  assert.ok(
    violations.some(
      (v) =>
        v.file === `${WORKFLOW_DIR}/scalar-trigger.yml` &&
        v.rule === 'forbidden-trigger' &&
        v.detail.includes("'push'")
    )
  );
});

const RELEASE_AND_HEAVY_JOBS = [
  'public_package_build',
  'production-suites',
  'type-check',
  'rust',
  'rust-macos',
  'rust-interop',
  'test-governance',
  'test-general',
  'test-browser',
  'test',
  'release-scan',
  'release-stage',
  'release-consumer-react',
  'cli-smoke',
];

function findPrReleaseLaneIsolationViolations(jobs) {
  const violations = [];
  const needsOf = (job) => {
    const n = job?.needs;
    if (n == null) return [];
    return Array.isArray(n) ? n : [n];
  };
  const isPrOnly = (job) => {
    if (typeof job?.if !== 'string') return false;
    return job.if.includes("'pull_request'") && !job.if.includes("!= 'pull_request'");
  };
  const hasNonPrGuard = (job) =>
    typeof job?.if === 'string' &&
    job.if.includes("event_name != 'pull_request'") &&
    !isPrOnly(job);

  for (const name of RELEASE_AND_HEAVY_JOBS) {
    const job = jobs[name];
    if (!job) {
      violations.push({ job: name, rule: 'missing-release-or-heavy-job' });
      continue;
    }
    if (!hasNonPrGuard(job)) {
      violations.push({ job: name, rule: 'release-or-heavy-job-admits-pull-request' });
    }
    const seen = new Set();
    const queue = [...needsOf(job)];
    while (queue.length) {
      const dep = queue.shift();
      if (seen.has(dep)) continue;
      seen.add(dep);
      const depJob = jobs[dep];
      if (!depJob) {
        violations.push({ job: name, rule: 'unknown-needs-target', dependency: dep });
        continue;
      }
      if (isPrOnly(depJob)) {
        violations.push({
          job: name,
          rule: 'release-or-heavy-depends-on-pr-only-job',
          dependency: dep,
        });
      }
      queue.push(...needsOf(depJob));
    }
  }
  return violations;
}

test('release and heavy CI lanes exclude pull_request and never depend on PR-only lanes', () => {
  const ciPath = path.join(repoRoot, '.github/workflows/ci.yml');
  const doc = parse(readFileSync(ciPath, 'utf8'));
  const jobs = doc.jobs;
  assert.deepEqual(findPrReleaseLaneIsolationViolations(jobs), []);
  assert.match(
    jobs['pr-typecheck'].if,
    /github\.event_name == 'pull_request'/,
    'pr-typecheck must stay PR-only on live workflow'
  );

  // Negative control 1: a release lane directly needing a PR-only lane is caught.
  const depMutation = structuredClone(jobs);
  depMutation['release-stage'].needs = ['pr-typecheck'];
  const depViolations = findPrReleaseLaneIsolationViolations(depMutation);
  assert.ok(
    depViolations.some(
      (v) =>
        v.job === 'release-stage' &&
        v.rule === 'release-or-heavy-depends-on-pr-only-job' &&
        v.dependency === 'pr-typecheck'
    )
  );

  // Negative control 2: transitive dependency through an aggregator is caught.
  const transMutation = structuredClone(jobs);
  transMutation['public_package_plan'].needs = ['pr-typecheck'];
  const transViolations = findPrReleaseLaneIsolationViolations(transMutation);
  assert.ok(
    transViolations.some(
      (v) => v.rule === 'release-or-heavy-depends-on-pr-only-job' && v.dependency === 'pr-typecheck'
    )
  );

  // Negative control 3: dropping the non-PR guard on a release lane is caught.
  const guardMutation = structuredClone(jobs);
  guardMutation['release-stage'].if = '${{ always() }}';
  assert.ok(
    findPrReleaseLaneIsolationViolations(guardMutation).some(
      (v) => v.job === 'release-stage' && v.rule === 'release-or-heavy-job-admits-pull-request'
    )
  );
});
