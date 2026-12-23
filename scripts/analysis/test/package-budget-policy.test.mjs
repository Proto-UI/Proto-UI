import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { parse as parseYaml } from 'yaml';
import {
  DELIVERY_LEDGER,
  DEVELOPMENT_BUDGET_ENTRIES,
  collectBudgetReport,
  measureBuildOutput,
  parseBudgetArguments,
  resolveBudgetPolicy,
} from '../package-budget-policy.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ledger = JSON.parse(readFileSync(resolve(root, DELIVERY_LEDGER), 'utf8'));
const withLedger = (data) =>
  resolveBudgetPolicy({ developmentBudgetException: true, root, read: () => JSON.stringify(data) });
const developmentFixture = structuredClone(ledger);
for (const item of [
  ...developmentFixture.deliveryPlan.items,
  ...developmentFixture.deliveryPlan.priorWork,
])
  item.complete = false;
developmentFixture.deliveryPlan.checkedCoreTodos = 0;
const environment = {
  node: process.version,
  zlib: process.versions.zlib,
  esbuild: 'test-fixture',
  platform: process.platform,
  arch: process.arch,
};
const entry = 'packages/adapters/react/src/index.ts';
const measurement = { minifiedBytes: 388240, minifiedSha256: 'a'.repeat(64), gzipBytes: 106392 };
const report = (overrides = {}) =>
  collectBudgetReport({
    cases: [['React fixture', entry, 106000]],
    diagnostics: [],
    measure: async () => measurement,
    environment,
    policy: withLedger(developmentFixture),
    ...overrides,
  });

test('default is strict without reading any delivery budget ledger; unknown/duplicate flags fail', () => {
  assert.equal(
    resolveBudgetPolicy({
      read: () => {
        throw new Error('must not read');
      },
    }).mode,
    'strict'
  );
  assert.deepEqual(parseBudgetArguments([]), {
    json: false,
    developmentBudgetException: false,
    requireClean: false,
    expectedSha: undefined,
  });
  assert.equal(
    parseBudgetArguments(['--json', '--development-budget-exception']).developmentBudgetException,
    true
  );
  assert.deepEqual(
    parseBudgetArguments(['--json', '--require-clean', '--expected-sha', 'a'.repeat(40)]),
    {
      json: true,
      developmentBudgetException: false,
      requireClean: true,
      expectedSha: 'a'.repeat(40),
    }
  );
  for (const args of [
    ['--advisory'],
    ['--finf-development'],
    ['--development-budget-exception', '--development-budget-exception'],
    ['--expected-sha'],
    ['--expected-sha', 'short'],
    ['--expected-sha', 'a'.repeat(40), '--expected-sha', 'a'.repeat(40)],
    ['--require-clean', '--require-clean'],
  ])
    assert.throws(() => parseBudgetArguments(args));
});

test('retired --finf-development flag has no compatibility alias in argument parser', () => {
  assert.throws(
    () => parseBudgetArguments(['--finf-development']),
    /unknown or duplicate argument/
  );
  assert.throws(
    () => parseBudgetArguments(['--development-budget-exception', '--finf-development']),
    /unknown or duplicate argument/
  );
});

test('Rapid-development budget policy uses the real 55+13 delivery ledger, not family/entity totals', () => {
  const policy = withLedger(ledger);
  assert.equal(policy.totalItems, 68);
  assert.equal(
    policy.recordedCompleteItems,
    [...ledger.deliveryPlan.items, ...ledger.deliveryPlan.priorWork].filter((x) => x.complete)
      .length
  );
  assert.equal(policy.completionIsAcceptance, false);
  assert.match(policy.ledgerSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(policy.advisoryEntries, DEVELOPMENT_BUDGET_ENTRIES);
});

test('automatic expiry restores strict at all 68 recorded completions, without certifying acceptance', async () => {
  const complete = structuredClone(ledger);
  for (const item of [...complete.deliveryPlan.items, ...complete.deliveryPlan.priorWork])
    item.complete = true;
  complete.deliveryPlan.checkedCoreTodos = 55;
  const policy = withLedger(complete);
  assert.equal(policy.mode, 'strict');
  assert.equal(policy.recordedCompleteItems, 68);
  assert.equal((await report({ policy })).exitCode, 1);
  complete.deliveryPlan.priorWork[0].complete = false;
  assert.equal(withLedger(complete).mode, 'development-budget-advisory');
});

test('missing, unparsable and malformed delivery ledger state fails closed', () => {
  assert.throws(
    () =>
      resolveBudgetPolicy({
        developmentBudgetException: true,
        root,
        read: () => {
          throw new Error('ENOENT');
        },
      }),
    /ENOENT/
  );
  assert.throws(
    () => resolveBudgetPolicy({ developmentBudgetException: true, root, read: () => '{broken' }),
    SyntaxError
  );
  for (const mutate of [
    (d) => delete d.deliveryPlan,
    (d) => {
      d.tracker = 999;
    },
    (d) => {
      d.deliveryPlan.initialTodoCount = 63;
    },
    (d) => d.deliveryPlan.items.pop(),
    (d) => {
      d.deliveryPlan.items[0].complete = 'false';
    },
    (d) => {
      d.deliveryPlan.items[0].id = d.deliveryPlan.items[1].id;
    },
    (d) => {
      d.deliveryPlan.checkedCoreTodos = NaN;
    },
  ]) {
    const data = structuredClone(ledger);
    mutate(data);
    assert.throws(() => withLedger(data), /ledger/);
  }
});

test('over-budget development exception result stays false with exact excess while strict and out-of-scope still fail', async () => {
  const advisory = await report();
  assert.equal(advisory.exitCode, 0);
  assert.equal(advisory.withinBudgets, false);
  assert.deepEqual(advisory.results[0], {
    name: 'React fixture',
    entry,
    ...measurement,
    budget: 106000,
    pass: false,
    overBudgetBytes: 392,
    blocking: false,
  });
  assert.equal((await report({ policy: resolveBudgetPolicy() })).exitCode, 1);
  assert.equal(
    (await report({ cases: [['unrelated', 'packages/other/src/index.ts', 106000]] })).exitCode,
    1
  );
  const within = await report({ measure: async () => ({ ...measurement, gzipBytes: 106000 }) });
  assert.equal(within.withinBudgets, true);
  assert.equal(within.results[0].overBudgetBytes, 0);
});

test('advisory does not swallow build failures or missing/invalid/NaN measurements', async () => {
  await assert.rejects(
    report({
      measure: async () => {
        throw new Error('build failure');
      },
    }),
    /build failure/
  );
  for (const value of [
    undefined,
    {},
    { ...measurement, gzipBytes: NaN },
    { ...measurement, gzipBytes: Infinity },
    { ...measurement, gzipBytes: 0 },
    { ...measurement, minifiedBytes: -1 },
    { ...measurement, minifiedSha256: 'missing' },
  ]) {
    await assert.rejects(report({ measure: async () => value }), /invalid measurement/);
  }
  await assert.rejects(report({ environment: {} }), /toolchain/);
  await assert.rejects(report({ cases: [] }), /missing measurement cases/);
  await assert.rejects(report({ cases: [['bad', entry, NaN]] }), /baseline budget/);
  await assert.rejects(
    report({
      diagnostics: [['diagnostic', 'fixture']],
      measure: async (path) => (path === entry ? measurement : undefined),
    }),
    /invalid measurement/
  );
});

test('missing and empty build outputs fail; real bytes retain hash/raw/gzip measurement', () => {
  for (const value of [
    undefined,
    {},
    { outputFiles: [] },
    { errors: ['failed build'], outputFiles: [{ contents: Buffer.from('partial') }] },
    { outputFiles: [{}] },
    { outputFiles: [{ contents: new Uint8Array() }] },
  ]) {
    assert.throws(() => measureBuildOutput(value), /missing or empty/);
  }
  const result = measureBuildOutput({ outputFiles: [{ contents: Buffer.from('fixture bytes') }] });
  assert.equal(result.minifiedBytes, 13);
  assert.ok(result.gzipBytes > 0);
  assert.match(result.minifiedSha256, /^[a-f0-9]{64}$/);
});

const reusableBudgetPath = './.github/workflows/package-budget-evidence.yml';
function budgetWorkflowFixture() {
  return {
    ci: parseYaml(readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8')),
    reusable: parseYaml(readFileSync(resolve(root, reusableBudgetPath), 'utf8')),
  };
}

function assertStrictBudgetWorkflow({ ci, reusable }) {
  const caller = ci.jobs?.public_package_build;
  assert.equal(
    caller?.uses,
    reusableBudgetPath,
    'full regression must call the exact local budget workflow'
  );
  assert.ok(
    caller['continue-on-error'] === undefined || caller['continue-on-error'] === false,
    'caller must not ignore budget failure'
  );
  assert.ok(
    Object.hasOwn(reusable.on ?? {}, 'workflow_call'),
    'the budget workflow must admit workflow_call'
  );
  const job = reusable.jobs?.['whole-entry-budgets'];
  assert.ok(job, 'the reusable whole-entry budget job must remain present');
  assert.ok(
    job['continue-on-error'] === undefined || job['continue-on-error'] === false,
    'budget job must not ignore failure'
  );
  assert.equal(job.if, undefined, 'budget job must not hide the gate behind another condition');
  const steps = job.steps;
  assert.ok(Array.isArray(steps), 'the reusable budget job must retain its steps');
  const budgetStep = steps.find((step) =>
    step.run?.includes('scripts/analysis/package-budgets.mjs')
  );
  assert.ok(budgetStep, 'full regression must measure package budgets');
  assert.match(budgetStep.run, /node scripts\/analysis\/package-budgets\.mjs --json/);
  assert.match(
    budgetStep.run,
    /--require-clean --expected-sha "\$GITHUB_SHA"/,
    'strict gate must bind clean current-head source'
  );
  assert.doesNotMatch(
    budgetStep.run,
    /--(?:development-budget-exception|advisory)\b/,
    'the canonical gate must not opt into advisory measurement'
  );
  assert.equal(budgetStep.if, undefined, 'measurement must run after successful preflight');
  assert.ok(
    budgetStep['continue-on-error'] === undefined || budgetStep['continue-on-error'] === false,
    'measurement step must not ignore budget failure'
  );
  const artifactStep = steps.find((step) =>
    step.with?.path?.includes('package-budgets/report.json')
  );
  assert.ok(artifactStep, 'budget report upload must remain present');
  assert.equal(artifactStep.if, 'always()', 'budget report upload must preserve failed runs');
  assert.equal(
    artifactStep.with['if-no-files-found'],
    'error',
    'a missing budget report must fail'
  );
  return { caller, job, steps, budgetStep, artifactStep };
}

test('default repository/CI and snapshot entrypoints enforce strict; development opt-in remains explicit', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['check:package-budgets'], 'node scripts/analysis/package-budgets.mjs');
  assert.equal(
    pkg.scripts['check:package-budgets:development'],
    'node scripts/analysis/package-budgets.mjs --development-budget-exception'
  );
  assertStrictBudgetWorkflow(budgetWorkflowFixture());
  assert.match(
    readFileSync(resolve(root, 'scripts/analysis/monorepo-snapshot.mjs'), 'utf8'),
    /scripts\/analysis\/package-budgets.mjs', '--json'\]/
  );
});

for (const [name, mutate, failure] of [
  [
    'another reusable target',
    ({ caller }) => (caller.uses = './.github/workflows/another.yml'),
    /exact local budget workflow/,
  ],
  [
    'missing workflow_call admission',
    (_target, fixture) => delete fixture.reusable.on.workflow_call,
    /must admit workflow_call/,
  ],
  [
    'missing measurement gate',
    ({ job, steps, budgetStep }) => (job.steps = steps.filter((step) => step !== budgetStep)),
    /must measure package budgets/,
  ],
  [
    'advisory measurement',
    ({ budgetStep }) =>
      (budgetStep.run = budgetStep.run.replace('--json', '--json --development-budget-exception')),
    /must not opt into advisory measurement/,
  ],
  [
    'ignored caller failure',
    ({ caller }) => (caller['continue-on-error'] = true),
    /caller must not ignore budget failure/,
  ],
  [
    'ignored job failure',
    ({ job }) => (job['continue-on-error'] = true),
    /budget job must not ignore failure/,
  ],
  [
    'ignored measurement failure',
    ({ budgetStep }) => (budgetStep['continue-on-error'] = true),
    /measurement step must not ignore budget failure/,
  ],
  [
    'a conditional failure waiver',
    ({ budgetStep }) => (budgetStep['continue-on-error'] = '${{ true }}'),
    /measurement step must not ignore budget failure/,
  ],
  [
    'skipped measurement',
    ({ budgetStep }) => (budgetStep.if = 'false'),
    /measurement must run after successful preflight/,
  ],
  [
    'missing clean-source requirement',
    ({ budgetStep }) => (budgetStep.run = budgetStep.run.replace('--require-clean ', '')),
    /must bind clean current-head source/,
  ],
  [
    'a stale expected SHA',
    ({ budgetStep }) => (budgetStep.run = budgetStep.run.replace('$GITHUB_SHA', 'a'.repeat(40))),
    /must bind clean current-head source/,
  ],
  [
    'uploading successful runs only',
    ({ artifactStep }) => (artifactStep.if = 'success()'),
    /upload must preserve failed runs/,
  ],
  [
    'ignored missing report',
    ({ artifactStep }) => (artifactStep.with['if-no-files-found'] = 'ignore'),
    /missing budget report must fail/,
  ],
]) {
  test(`the reusable budget gate rejects ${name}`, () => {
    const fixture = structuredClone(budgetWorkflowFixture());
    const target = assertStrictBudgetWorkflow(fixture);
    mutate(target, fixture);
    assert.throws(() => assertStrictBudgetWorkflow(fixture), failure);
  });
}

test('real CLI exits nonzero for strict overflow/build/missing output and reports advisory overflow as false', () => {
  const temp = mkdtempSync(join(tmpdir(), 'pui-budget-cli-'));
  try {
    // Test-only in-process module hook, no network/build or production injection path.
    const hook = join(temp, 'hook.mjs');
    writeFileSync(
      hook,
      `import { registerHooks } from 'node:module';
const source = \`import { readFileSync } from 'node:fs';
export const version = 'test-fixture';
export async function build(options) {
  if (process.env.BUDGET_TEST_MODE === 'error') throw new Error('test build failed');
  if (process.env.BUDGET_TEST_MODE === 'missing') return { outputFiles: [] };
  const contents = Buffer.alloc(1000000); let seed = 1;
  for (let i = 0; i < contents.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; contents[i] = seed & 255; }
  const entry = options.entryPoints[0];
  const output = entry.includes('/adapters/react/') ? contents : Buffer.from('fixture');
  return {
    outputFiles: [{ contents: output }],
    metafile: {
      inputs: { [entry]: { bytes: readFileSync(entry).length } },
      outputs: { 'fixture.js': { bytes: output.length, inputs: { [entry]: { bytesInOutput: output.length } } } },
    },
  };
}\`;
registerHooks({ resolve(specifier, context, next) {
  return specifier === 'esbuild' ? { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true } : next(specifier, context);
} });`
    );
    const run = (args, mode = 'over') =>
      spawnSync(
        process.execPath,
        ['--import', hook, 'scripts/analysis/package-budgets.mjs', '--json', ...args],
        { cwd: root, encoding: 'utf8', env: { ...process.env, BUDGET_TEST_MODE: mode } }
      );
    const strict = run([]);
    assert.equal(strict.status, 1, strict.stderr);
    assert.equal(JSON.parse(strict.stdout).results.find((x) => x.entry === entry).pass, false);
    assert.equal(JSON.parse(strict.stdout).source.stableDuringMeasurement, true);
    const advisory = run(['--development-budget-exception']);
    assert.equal(advisory.status, withLedger(ledger).mode === 'strict' ? 1 : 0, advisory.stderr);
    const data = JSON.parse(advisory.stdout);
    assert.equal(data.results.length, 9);
    assert.equal(data.results.find((x) => x.entry === entry).pass, false);
    assert.ok(data.results.find((x) => x.entry === entry).overBudgetBytes > 0);
    for (const mode of ['error', 'missing'])
      assert.equal(run(['--development-budget-exception'], mode).status, 1);
    const retired = run(['--finf-development']);
    assert.equal(retired.status, 1, retired.stderr);
    assert.match(retired.stderr, /unknown or duplicate argument/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
