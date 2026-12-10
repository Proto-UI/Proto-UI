// Workflow event and schedule inventory audit.
//
// Enforces the regression scheduling policy in source:
//   - only the regression owner runs on pushes to main;
//   - `.github/workflows/ci.yml` is the single regression-cycle owner, with
//     exactly the three daily slots 0:00/8:00/16:00 UTC;
//   - no other workflow may carry a regression-cycle schedule; existing
//     non-regression schedules are allowlisted;
//   - every workflow that can run without a pull-request event must not read
//     pull_request context without a fallback on the same expression;
//   - reusable/dispatchable lanes keep their declared triggers and
//     permissions.
//
// Run as `node scripts/ci/check-ci-schedule.mjs`. Exits non-zero on any
// violation; prints each violation with its file and detail. Pure config
// parse: it performs no network or runner work.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
export const WORKFLOW_DIR = '.github/workflows';
export const REGRESSION_OWNER = '.github/workflows/ci.yml';
export const REGRESSION_CRONS = Object.freeze(['0 0 * * *', '0 8 * * *', '0 16 * * *']);
// Scheduled lanes that existed before this policy and serve non-regression
// duties; a regression-cycle schedule must never be added to them.
export const LEGACY_SCHEDULE_OWNERS = Object.freeze({
  '.github/workflows/release-cadence.yml': 'weekly release reminder lane',
});
// The only workflows allowed to trigger automatically on pull_request. They
// are genuinely lightweight platform checks: no browser, no docs/packages
// build, no full workspace install — bounded node runs plus at most a
// lockfile install for metadata assertions. Every heavier evidence lane
// either runs inside ci.yml's shared suite or stays manual/callable.
export const PR_ALLOWED = Object.freeze(
  new Set([
    'ci.yml',
    'effect-graph-model.yml',
    'intranet-preview-checks.yml',
    'shadcn-style-source.yml',
    'slim-budget.yml',
  ])
);
// Workflows whose main-head lane was removed from push and that stay callable
// for exact-ref orchestration or manual diagnosis.
export const REUSABLE_LANES = Object.freeze([
  '.github/workflows/effect-graph-model.yml',
  '.github/workflows/intranet-preview-checks.yml',
  '.github/workflows/material-source-specializer.yml',
  '.github/workflows/shadcn-style-source.yml',
]);
// Core CI job names that must remain present in ci.yml.
export const TRUSTED_CI_JOBS = Object.freeze([
  'lockstep-check',
  'public_package_plan',
  'type-check',
  'test',
  'release-scan',
]);
export const FORBIDDEN_TRIGGERS = Object.freeze(['push', 'merge_group', 'pull_request_target']);

function extractTriggers(on) {
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.filter((v) => typeof v === 'string');
  if (on && typeof on === 'object') return Object.keys(on);
  return [];
}

export function collectViolations(dir = path.join(repoRoot, WORKFLOW_DIR), sourceRoot = repoRoot) {
  const violations = [];
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  for (const name of entries) {
    const file = path.join(WORKFLOW_DIR, name);
    const text = readFileSync(path.join(dir, name), 'utf8');
    const doc = parse(text);
    const on = doc?.on ?? {};
    const triggers = extractTriggers(on);

    for (const trigger of FORBIDDEN_TRIGGERS) {
      if (trigger === 'push' && file === REGRESSION_OWNER) continue;
      if (triggers.includes(trigger)) {
        violations.push({
          file,
          rule: 'forbidden-trigger',
          detail: `workflow declares banned '${trigger}' trigger`,
        });
      }
    }

    const scheduleList =
      on && typeof on === 'object' && !Array.isArray(on) && Array.isArray(on.schedule)
        ? on.schedule
        : [];
    const crons = scheduleList
      .map((entry) => entry?.cron)
      .filter((cron) => typeof cron === 'string');
    if (file !== REGRESSION_OWNER && crons.length > 0 && !(file in LEGACY_SCHEDULE_OWNERS)) {
      violations.push({
        file,
        rule: 'duplicate-schedule',
        detail: `non-owner workflow declares schedule crons ${JSON.stringify(crons)}`,
      });
    }

    // Event-context safety: any workflow that can run without a pull_request
    // event must not read pull_request fields unguarded.
    const runsWithoutPr = triggers.some(
      (trigger) => trigger !== 'pull_request' && trigger !== 'issue_comment'
    );
    if (runsWithoutPr) {
      for (const [index, line] of text.split('\n').entries()) {
        if (!line.includes('github.event.pull_request.')) continue;
        const guarded =
          line.includes('||') || line.includes('&&') || line.includes('github.event_name');
        if (!guarded) {
          violations.push({
            file,
            rule: 'unguarded-pr-context',
            detail: `line ${index + 1}: ${line.trim()}`,
          });
        }
      }
    }

    // ci.yml intentionally keeps the default token scope at workflow level:
    // the token-escalation guard asserts its jobs carry no elevated grants.
    // Every other workflow must state explicit permissions.
    if (doc?.permissions === undefined && file !== REGRESSION_OWNER) {
      violations.push({
        file,
        rule: 'missing-permissions',
        detail: 'workflow does not declare explicit permissions',
      });
    }

    if (triggers.includes('pull_request') && !PR_ALLOWED.has(name)) {
      violations.push({
        file,
        rule: 'pull-request-not-allowed',
        detail:
          'automatic pull_request trigger is restricted to the lightweight platform-check allowlist; heavier lanes run inside ci.yml or stay manual/callable',
      });
    }
  }

  // The regression owner contract.
  const ownerText = readFileSync(path.join(dir, 'ci.yml'), 'utf8');
  const ownerDoc = parse(ownerText);
  const ownerOn = ownerDoc?.on ?? {};
  if (ownerDoc?.permissions !== undefined) {
    violations.push({
      file: REGRESSION_OWNER,
      rule: 'token-escalation',
      detail: 'ci.yml must not declare workflow-level permissions; scope grants stay per-job',
    });
  }
  if (
    ownerDoc?.jobs?.['cycle-report']?.permissions?.actions !== 'read' ||
    ownerDoc?.jobs?.['cycle-report']?.permissions?.contents !== 'read'
  ) {
    violations.push({
      file: REGRESSION_OWNER,
      rule: 'cycle-report-permissions',
      detail: 'cycle-report must declare job-level { contents: read, actions: read }',
    });
  }
  const ownerCrons = (
    ownerOn &&
    typeof ownerOn === 'object' &&
    !Array.isArray(ownerOn) &&
    Array.isArray(ownerOn.schedule)
      ? ownerOn.schedule
      : []
  ).map((entry) => entry?.cron);
  if (JSON.stringify(ownerCrons) !== JSON.stringify([...REGRESSION_CRONS])) {
    violations.push({
      file: REGRESSION_OWNER,
      rule: 'regression-slots',
      detail: `ci.yml schedule must be exactly ${REGRESSION_CRONS.join(', ')}, got ${JSON.stringify(ownerCrons)}`,
    });
  }
  const ownerTriggers = extractTriggers(ownerOn);
  if (
    JSON.stringify(ownerOn.push) !== JSON.stringify({ branches: ['main'] }) ||
    !ownerTriggers.includes('workflow_dispatch') ||
    !ownerTriggers.includes('pull_request')
  ) {
    violations.push({
      file: REGRESSION_OWNER,
      rule: 'regression-owner-triggers',
      detail: 'ci.yml must run each main push, pull_request and workflow_dispatch',
    });
  }
  const metadataJobs = new Set([
    'ci-config-audit',
    'internal-docs-lint',
    'lockstep-check',
    'public_package_plan',
    'test-plan',
  ]);
  const prOnlyLightweightJobs = new Set(['pr-typecheck']);
  const cycleOnly = "github.event_name != 'pull_request'";
  const prOnly = "github.event_name == 'pull_request'";
  for (const [job, config] of Object.entries(ownerDoc.jobs ?? {})) {
    if (metadataJobs.has(job)) continue;
    if (
      job === 'pr-required' &&
      config.if === "${{ always() && github.event_name == 'pull_request' }}"
    )
      continue;
    const condition = String(config.if ?? '')
      .replace(/^\$\{\{\s*|\s*\}\}$/g, '')
      .trim();
    if (prOnlyLightweightJobs.has(job)) {
      if (condition !== prOnly) {
        violations.push({
          file: REGRESSION_OWNER,
          rule: 'pr-only-lightweight-guard',
          detail: `lightweight PR job '${job}' must declare if: \${{ ${prOnly} }}`,
        });
      }
      continue;
    }
    if (
      ![
        cycleOnly,
        `always() && ${cycleOnly}`,
        `${cycleOnly} && needs.public_package_plan.outputs.affected_count != '0'`,
      ].includes(condition)
    ) {
      violations.push({
        file: REGRESSION_OWNER,
        rule: 'heavy-pr-fanout',
        detail: `job '${job}' must run only on scheduled or explicitly dispatched cycles`,
      });
    }
  }
  for (const job of TRUSTED_CI_JOBS) {
    if (!(ownerDoc?.jobs && Object.hasOwn(ownerDoc.jobs, job))) {
      violations.push({
        file: REGRESSION_OWNER,
        rule: 'trusted-check-missing',
        detail: `trusted CI job '${job}' is missing`,
      });
    }
  }
  if (!ownerText.includes('cancel-in-progress:')) {
    violations.push({
      file: REGRESSION_OWNER,
      rule: 'owned-cancellation',
      detail: 'ci.yml must declare an owned cancellation policy',
    });
  }

  // A manual invocation shares the leaf's concurrency group with a called
  // cycle. Traverse nested calls too: cancelling a leaf loses active evidence.
  const cycleWorkflows = new Set([REGRESSION_OWNER]);
  const pendingWorkflows = [{ file: REGRESSION_OWNER, workflow: ownerDoc }];
  while (pendingWorkflows.length > 0) {
    const { file: caller, workflow } = pendingWorkflows.pop();
    for (const [id, job] of Object.entries(workflow.jobs ?? {})) {
      // A filtered Vitest command can pass while another requested source is
      // absent. Reject stale literal suite references before starting the cycle;
      // generated selections retain the runtime plan's separate inventory gate.
      const suites = new Set(
        (job.steps ?? []).flatMap((step) =>
          [
            ...String(step.run ?? '').matchAll(
              /\b(?:apps|packages|internal)\/[a-zA-Z0-9_./-]+\.browser\.test\.[cm]?[jt]sx?\b/gu
            ),
          ].map(([suite]) => suite)
        )
      );
      for (const suite of suites) {
        if (!statSync(path.join(sourceRoot, suite), { throwIfNoEntry: false })?.isFile()) {
          violations.push({
            file: caller,
            rule: 'cycle-browser-source-missing',
            detail: `job '${id}' references missing browser suite '${suite}'`,
          });
        }
      }
      const file =
        typeof job.uses === 'string'
          ? job.uses.match(/^\.\/(\.github\/workflows\/[^/]+\.ya?ml)$/u)?.[1]
          : null;
      if (!file || cycleWorkflows.has(file)) continue;
      cycleWorkflows.add(file);
      if (!entries.includes(path.basename(file))) {
        violations.push({
          file,
          rule: 'cycle-callee-missing',
          detail: 'called cycle workflow is missing',
        });
        continue;
      }
      const called = parse(readFileSync(path.join(dir, path.basename(file)), 'utf8'));
      const cancellation = called.concurrency?.['cancel-in-progress'];
      if (cancellation !== undefined && cancellation !== false) {
        violations.push({
          file,
          rule: 'cycle-callee-cancellation',
          detail:
            'a shared cycle workflow must not cancel active evidence when manually dispatched',
        });
      }
      pendingWorkflows.push({ file, workflow: called });
    }
  }

  for (const file of REUSABLE_LANES) {
    if (!entries.includes(path.basename(file))) continue;
    const doc = parse(readFileSync(path.join(dir, path.basename(file)), 'utf8'));
    const laneTriggers = extractTriggers(doc?.on);
    if (!laneTriggers.includes('workflow_call') || !laneTriggers.includes('workflow_dispatch')) {
      violations.push({
        file,
        rule: 'reusable-lane',
        detail: 'former push lane must stay reusable via workflow_call and workflow_dispatch',
      });
    }
  }

  return violations;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const violations = collectViolations();
  if (violations.length > 0) {
    console.error('[ci-schedule] workflow scheduling policy violations:');
    for (const violation of violations) {
      console.error(`  ${violation.file} [${violation.rule}] ${violation.detail}`);
    }
    process.exit(1);
  }
  console.log(
    '[ci-schedule] OK: scoped main push trigger, single 3-slot regression owner, guarded event contexts'
  );
}
