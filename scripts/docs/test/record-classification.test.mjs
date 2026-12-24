import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { DOCUMENT_CLASSES, classifyDocumentPath } from '../internal-doc-policy.mjs';
import {
  RULE_IDS,
  collectRecordWorkspaceInputs,
  evaluateRecordClassification,
  readFrontmatterInfo,
} from '../record-classification.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SCRIPT = fileURLToPath(new URL('../record-classification.mjs', import.meta.url));

function fmDoc(status) {
  return `---\nkind: design\nstatus: ${status}\ndate: 2026-12-01\n---\n\n# Sample record\n`;
}

function baseInput() {
  const files = {
    'internal/records/2026-12-01-sample.md': fmDoc('active'),
    'internal/records/2026-12-01-sample.zh-CN.md': fmDoc('active'),
    'internal/records/2026-05-01-old-design.md': '# Old design\n',
    'internal/records/2026-05-02-deprecated-hook.md': '# Old deprecated hook\n',
    'internal/records/README.md': '# Internal Records\n',
    'internal/records/extra-tmp.json': '{"a":1}\n',
    'spec/README.md': '# Spec\n',
    'internal/governance/documentation-policy.md': '# Docs policy\n',
  };
  const entries = [
    {
      path: 'internal/records/2026-12-01-sample.md',
      category: 'active-record',
      status: 'active',
      disposition: 'keep-active',
      pairedWith: 'internal/records/2026-12-01-sample.zh-CN.md',
    },
    {
      path: 'internal/records/2026-12-01-sample.zh-CN.md',
      category: 'active-record',
      status: 'active',
      disposition: 'keep-active',
      pairedWith: 'internal/records/2026-12-01-sample.md',
    },
    {
      path: 'internal/records/2026-05-01-old-design.md',
      category: 'current-rule',
      status: 'superseded',
      disposition: 'promote',
      promotedTo: 'spec/README.md',
      note: 'Design rule migrated into spec source of truth',
    },
    {
      path: 'internal/records/2026-05-02-deprecated-hook.md',
      category: 'deprecated-system',
      status: 'HISTORICAL',
      disposition: 'historical',
    },
    {
      path: 'internal/records/README.md',
      category: 'index',
      status: 'INDEX',
      disposition: 'index',
    },
    {
      path: 'internal/records/extra-tmp.json',
      category: 'temporary-debug-log',
      status: 'archived',
      disposition: 'archive',
    },
  ];
  return {
    recordPaths: Object.keys(files).filter((p) => p.startsWith('internal/records/')),
    trackedPaths: Object.keys(files),
    registry: { schemaVersion: 1, entries, deletedRecords: [] },
    readText: (p) => files[p] ?? '',
  };
}

test('clean synthetic classification passes with valid statuses, pairs, and promotions', () => {
  const r = evaluateRecordClassification(baseInput());
  assert.deepEqual(r.violations, []);
  assert.equal(r.ok, true);
});

test('missing-entry and stale-entry enforce exact bijection with tracked record files', () => {
  const a = baseInput();
  a.registry.entries = a.registry.entries.filter((e) => !e.path.endsWith('README.md'));
  assert.ok(
    evaluateRecordClassification(a).violations.some((v) => v.rule === RULE_IDS.missingEntry)
  );

  const b = baseInput();
  b.registry.entries.push({ ...b.registry.entries[4], path: 'internal/records/ghost.md' });
  assert.ok(evaluateRecordClassification(b).violations.some((v) => v.rule === RULE_IDS.staleEntry));
});

test('category rules enforce active, current-rule promotion, deprecated HISTORICAL, and archived buckets', () => {
  let i = baseInput();
  i.registry.entries[0].status = 'archived';
  assert.ok(
    evaluateRecordClassification(i).violations.some(
      (v) => v.rule === RULE_IDS.categoryStatusMismatch
    )
  );

  i = baseInput();
  i.registry.entries[3].status = 'archived';
  assert.ok(
    evaluateRecordClassification(i).violations.some(
      (v) => v.rule === RULE_IDS.categoryStatusMismatch
    )
  );

  i = baseInput();
  i.registry.entries[5].status = 'HISTORICAL';
  assert.ok(
    evaluateRecordClassification(i).violations.some(
      (v) => v.rule === RULE_IDS.categoryStatusMismatch
    )
  );

  i = baseInput();
  i.registry.entries[4].category = 'index';
  i.registry.entries[0].category = 'index';
  assert.ok(
    evaluateRecordClassification(i).violations.some(
      (v) => v.rule === RULE_IDS.categoryStatusMismatch
    )
  );
});

test('promotion targets must exist under spec/ or internal/governance and carry a note', () => {
  let i = baseInput();
  i.registry.entries[2].promotedTo = 'internal/records/another-record.md';
  assert.ok(
    evaluateRecordClassification(i).violations.some(
      (v) => v.rule === RULE_IDS.promotionTargetMissing
    )
  );

  i = baseInput();
  i.registry.entries[2].promotedTo = 'spec/does-not-exist.md';
  assert.ok(
    evaluateRecordClassification(i).violations.some(
      (v) => v.rule === RULE_IDS.promotionTargetMissing
    )
  );

  i = baseInput();
  i.registry.entries[2].promotedTo = 'internal/governance/documentation-policy.md';
  assert.deepEqual(evaluateRecordClassification(i).violations, []);
});

test('frontmatter status must match registry status and cutoff-dated files need frontmatter', () => {
  let i = baseInput();
  i.registry.entries[0].status = 'archived';
  i.registry.entries[1].status = 'archived';
  // also avoid category mismatch so only frontmatter mismatch triggers:
  assert.ok(
    evaluateRecordClassification(i).violations.some((v) => v.rule === RULE_IDS.frontmatterMismatch)
  );

  i = baseInput();
  i.registry.entries[4].status = 'INDEX';
  delete i.registry.entries[4].path; // untouched baseline sanity below instead
  i = baseInput();
  i.registry.entries.push({
    path: 'internal/records/2026-12-01-no-frontmatter.md',
    category: 'completed-decision',
    status: 'archived',
    disposition: 'archive',
  });
  i.recordPaths.push('internal/records/2026-12-01-no-frontmatter.md');
  i.trackedPaths.push('internal/records/2026-12-01-no-frontmatter.md');
  assert.ok(
    evaluateRecordClassification(i).violations.some((v) => v.rule === RULE_IDS.frontmatterMismatch)
  );

  assert.deepEqual(readFrontmatterInfo(fmDoc('HISTORICAL')), {
    hasFrontmatter: true,
    status: 'HISTORICAL',
  });
});

test('translation pairs must be reciprocal and share category, status, disposition', () => {
  const i = baseInput();
  i.registry.entries[1].pairedWith = 'internal/records/2026-05-02-deprecated-hook.md';
  assert.ok(
    evaluateRecordClassification(i).violations.some((v) => v.rule === RULE_IDS.pairMismatch)
  );
});

test('deletedRecords tombstones must be absent from disk and well-formed', () => {
  let i = baseInput();
  i.registry.deletedRecords.push({
    path: 'internal/records/extra-tmp.json',
    category: 'temporary-debug-log',
    disposition: 'deleted',
    reason: 'Removed unreferenced temporary integration dump',
  });
  assert.ok(
    evaluateRecordClassification(i).violations.some((v) => v.rule === RULE_IDS.deletedStillPresent)
  );

  i = baseInput();
  i.registry.deletedRecords.push({
    path: 'internal/records/deleted-old-dump.json',
    category: 'temporary-debug-log',
    disposition: 'deleted',
    reason: 'Removed unreferenced temporary integration dump',
  });
  assert.deepEqual(evaluateRecordClassification(i).violations, []);
});

test('classifyDocumentPath maps the three document classes and rejects non-doc paths', () => {
  assert.deepEqual([...DOCUMENT_CLASSES], ['current-rule', 'user-doc', 'historical-record']);
  assert.equal(classifyDocumentPath('internal/records/2026-05-01-a.md'), 'historical-record');
  assert.equal(classifyDocumentPath('internal/releases/0.3.0/notes.md'), 'historical-record');
  assert.equal(classifyDocumentPath('spec/README.md'), 'current-rule');
  assert.equal(classifyDocumentPath('internal/governance/ci-cd.md'), 'current-rule');
  assert.equal(classifyDocumentPath('README.md'), 'user-doc');
  assert.equal(classifyDocumentPath('README.zh-CN.md'), 'user-doc');
  assert.equal(classifyDocumentPath('apps/www/src/content/docs/en/start.md'), 'user-doc');
  assert.equal(classifyDocumentPath('packages/core/README.md'), 'user-doc');
  assert.equal(classifyDocumentPath('packages/adapters/base/README.zh-CN.md'), 'user-doc');
  assert.equal(classifyDocumentPath('internal/records/data.json'), null);
  assert.equal(classifyDocumentPath('scripts/docs/record-classification.mjs'), null);
});

test('live repository classification registry covers every tracked record file with zero violations', () => {
  const r = evaluateRecordClassification(collectRecordWorkspaceInputs(REPO_ROOT));
  assert.equal(r.ok, true, JSON.stringify(r.violations.slice(0, 10), null, 2));
  assert.ok(r.entryCount === r.recordFileCount && r.recordFileCount >= 160);
  for (const cat of [
    'current-rule',
    'completed-decision',
    'historical-experiment',
    'deprecated-system',
    'release-evidence',
    'temporary-debug-log',
    'active-record',
  ]) {
    assert.ok(r.byCategory[cat] >= 1, `expected populated category ${cat}`);
  }
});

test('CLI help, bad args, and live run exit codes', () => {
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--bogus'], { encoding: 'utf8' }).status, 64);
  const live = spawnSync(process.execPath, [SCRIPT], { cwd: REPO_ROOT, encoding: 'utf8' });
  assert.equal(live.status, 0, live.stderr.slice(0, 1000));
  assert.match(live.stdout, /ok=true/);
});
