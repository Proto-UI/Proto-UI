import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  applyDebtRatchet,
  checkBaselineMonotonic,
  compareBaselines,
  lintMarkdownDocument,
  lintNonMarkdownFile,
  loadValeRules,
  runInternalDocsCheck,
} from '../check-internal-docs.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

test('human-authored benchmark records pass with zero blocking errors', async () => {
  const valeRules = await loadValeRules(REPO_ROOT);
  const goldStandards = [
    'internal/records/2026-04-06-dialog-design.md',
    'internal/records/2026-04-03-prototype-library-quality-audit.md',
    'internal/records/2026-06-29-focus-logical-tree-model.zh-CN.md',
    'internal/records/AUDIT-2026-08-20.zh-CN.md',
    'internal/contracts/prototype-base/select.v0.md',
    'internal/contracts/prototype-base/dropdown.v0.md',
  ];
  for (const relPath of goldStandards) {
    const text = await fs.readFile(path.join(REPO_ROOT, relPath), 'utf8');
    const { diagnostics } = lintMarkdownDocument({ relPath, text, valeRules });
    assert.deepEqual(
      diagnostics,
      [],
      `Expected zero blocking errors for human benchmark ${relPath}, got: ${JSON.stringify(diagnostics, null, 2)}`
    );
  }
});

test('forbids binary archives, split bundles, logs, and oversized images/JSON under internal/', () => {
  const tar = lintNonMarkdownFile({
    relPath: 'internal/records/evidence/run/bundle.tar.gz',
    byteSize: 4096,
  });
  assert.equal(tar.length, 1);
  assert.equal(tar[0].rule, 'internal/no-binary-or-archive');

  const part = lintNonMarkdownFile({
    relPath: 'internal/records/evidence/run/original-commits.bundle.part-01',
    byteSize: 4 * 1024 * 1024,
  });
  assert.equal(part[0].rule, 'internal/no-binary-or-archive');

  const log = lintNonMarkdownFile({
    relPath: 'internal/records/evidence/run/output.log',
    byteSize: 120,
  });
  assert.equal(log[0].rule, 'internal/no-binary-or-archive');

  const bigPng = lintNonMarkdownFile({
    relPath: 'internal/records/capture.png',
    byteSize: 150 * 1024,
  });
  assert.equal(bigPng[0].rule, 'internal/no-binary-or-archive');

  const smallPng = lintNonMarkdownFile({
    relPath: 'internal/records/capture.png',
    byteSize: 40 * 1024,
  });
  assert.deepEqual(smallPng, []);

  const bigJson = lintNonMarkdownFile({
    relPath: 'internal/compiler/huge-dump.json',
    byteSize: 250 * 1024,
  });
  assert.equal(bigJson[0].rule, 'internal/size-budget');

  const smallJson = lintNonMarkdownFile({
    relPath: 'internal/compiler/small.json',
    byteSize: 150 * 1024,
  });
  assert.deepEqual(smallJson, []);

  for (const ext of ['.mp4', '.webm', '.mov', '.pdf']) {
    const media = lintNonMarkdownFile({
      relPath: `internal/records/capture${ext}`,
      byteSize: 8 * 1024,
    });
    assert.equal(media.length, 1, `expected ${ext} to be forbidden`);
    assert.equal(media[0].rule, 'internal/no-binary-or-archive');
  }
});

test('enforces non-markdown binary/size hygiene under docs/ while retaining 579-docs-content-flow', async (t) => {
  // Retained evidence under docs/evidence/579-docs-content-flow/ passes within budgets
  assert.deepEqual(
    lintNonMarkdownFile({
      relPath: 'docs/evidence/579-docs-content-flow/select-zh-1440-after.png',
      byteSize: 22 * 1024,
    }),
    []
  );
  assert.deepEqual(
    lintNonMarkdownFile({
      relPath: 'docs/evidence/579-docs-content-flow/geometry.json',
      byteSize: 4 * 1024,
    }),
    []
  );

  // New screenshots anywhere else under docs/ fail regardless of small size
  const newShot = lintNonMarkdownFile({
    relPath: 'docs/evidence/new-feature/screenshot.png',
    byteSize: 12 * 1024,
  });
  assert.equal(newShot.length, 1);
  assert.equal(newShot[0].rule, 'internal/no-binary-or-archive');

  // Videos and PDFs under docs/ fail (even inside retained evidence)
  for (const relPath of [
    'docs/demo.mp4',
    'docs/capture.webm',
    'docs/recording.mov',
    'docs/spec.pdf',
    'docs/evidence/579-docs-content-flow/video.mp4',
  ]) {
    const diags = lintNonMarkdownFile({ relPath, byteSize: 4096 });
    assert.equal(diags.length, 1, `expected ${relPath} to fail`);
    assert.equal(diags[0].rule, 'internal/no-binary-or-archive');
  }

  // Oversized JSON (> 64 KB) under docs/ fails
  const bigDocsJson = lintNonMarkdownFile({
    relPath: 'docs/evidence/579-docs-content-flow/dump.json',
    byteSize: 80 * 1024,
  });
  assert.equal(bigDocsJson.length, 1);
  assert.equal(bigDocsJson[0].rule, 'internal/size-budget');

  // End-to-end --files invocation checks non-markdown docs/ files and skips docs/ markdown
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pui-docs-hygiene-'));
  t.after(() => fs.rm(tmpRoot, { recursive: true, force: true }));
  await fs.mkdir(path.join(tmpRoot, 'docs/evidence/579-docs-content-flow'), { recursive: true });
  await fs.mkdir(path.join(tmpRoot, 'docs/new-dir'), { recursive: true });
  await fs.writeFile(
    path.join(tmpRoot, 'docs/evidence/579-docs-content-flow/ok.png'),
    Buffer.alloc(1024)
  );
  await fs.writeFile(path.join(tmpRoot, 'docs/new-dir/new.png'), Buffer.alloc(1024));
  await fs.writeFile(path.join(tmpRoot, 'docs/new-dir/notes.md'), 'No H1 markdown in docs/\n');

  const res = await runInternalDocsCheck({
    root: tmpRoot,
    files: [
      'docs/evidence/579-docs-content-flow/ok.png',
      'docs/new-dir/new.png',
      'docs/new-dir/notes.md',
    ],
    useBaseline: false,
  });
  assert.equal(res.ok, false);
  assert.equal(res.checkedCount, 2);
  assert.equal(res.failures.length, 1);
  assert.equal(res.failures[0].file, 'docs/new-dir/new.png');
  assert.equal(res.failures[0].rule, 'internal/no-binary-or-archive');
});

test('catches wall-of-text paragraphs, defensive disclaimers outside scope, inline forensics, and local paths', () => {
  const longPara =
    'This investigation begins by describing every single intermediate step without structure or brevity. '.repeat(
      6
    );
  const doc = [
    '# Bloated agent audit',
    '',
    '## Context',
    '',
    longPara,
    '',
    'Commit `52101cba9b8a1f2e3d4c5b6a7f8e9d0c1b2a3f4e`, `2e1ff0919b8a1f2e3d4c5b6a7f8e9d0c1b2a3f4e`, and `a75a8b149b8a1f2e3d4c5b6a7f8e9d0c1b2a3f4e` match SHA-256 `5428652a05cbc126512e490cc7f7e8a4cacfe8bf62cf5227b87b43fc75fb856f`. This does not prove full acceptance.',
    '',
    'See `/tmp/local-probe.log` and `/home/ezra/scratch/run.json` where socket EPERM happened on run 45383599762 (1699009 bytes). This does not claim parity, completion, or approval.',
    '',
    'Row height computes to2rem with prior44px fallback.',
    '',
    '# Second H1 pasted below',
    '',
    'Another section that does not establish runtime acceptance.',
  ].join('\n');

  const { diagnostics } = lintMarkdownDocument({
    relPath: 'internal/records/2026-11-26-sample-audit.md',
    text: doc,
  });
  const rules = new Set(diagnostics.map((d) => d.rule));
  assert.ok(rules.has('prose/max-paragraph-length'));
  assert.ok(rules.has('prose/single-slot-disclaimer'));
  assert.ok(rules.has('prose/no-stacked-negatives'));
  assert.ok(rules.has('internal/no-inline-forensics'));
  assert.ok(rules.has('internal/no-local-paths'));
  assert.ok(rules.has('internal/no-merged-tokens'));
  assert.ok(rules.has('internal/single-h1'));
});

test('allows centralized disclaimers inside ## Scope & Limits and receipts inside ## Receipts', () => {
  const doc = [
    '---',
    'kind: investigation',
    'status: active',
    'date: 2026-11-27',
    'baseline: 2f2398fcb',
    'receipts:',
    '  - https://github.com/Proto-UI/Proto-UI/pull/1955',
    '---',
    '',
    '# Popover wheel reset root cause',
    '',
    '## Conclusion',
    '',
    'An internal scroll event triggered `FloatingUI.position()`, which cleared the height cap before measuring natural size.',
    '',
    '## Fix',
    '',
    '- Scope captured-scroll listeners to strict ancestors of the reference or floating box.',
    '- Restore the owned height cap synchronously before awaiting layout work.',
    '',
    '## Scope & Limits',
    '',
    'This fix covers Web positioning hosts only; it does not establish GPUI parity or native assistive-technology acceptance.',
    '',
    '## Receipts',
    '',
    '- Verified on commit `2f2398fcbf65be5099901caa5649e39103b3a163` (run 45425876105).',
  ].join('\n');

  const { diagnostics } = lintMarkdownDocument({
    relPath: 'internal/records/2026-11-27-popover-wheel-fix.md',
    text: doc,
  });
  assert.deepEqual(diagnostics, []);
});

test('accepts HISTORICAL frontmatter status for deprecated historical records', () => {
  const doc = [
    '---',
    'kind: investigation',
    'status: active',
    'date: 2026-11-27',
    'baseline: 2f2398fcb',
    'receipts:',
    '  - https://github.com/Proto-UI/Proto-UI/pull/1955',
    '---',
    '',
    '# Popover wheel reset root cause',
    '',
    '## Conclusion',
    '',
    'An internal scroll event triggered `FloatingUI.position()`, which cleared the height cap before measuring natural size.',
    '',
    '## Fix',
    '',
    '- Scope captured-scroll listeners to strict ancestors of the reference or floating box.',
    '- Restore the owned height cap synchronously before awaiting layout work.',
    '',
    '## Scope & Limits',
    '',
    'This fix covers Web positioning hosts only; it does not establish GPUI parity or native assistive-technology acceptance.',
    '',
    '## Receipts',
    '',
    '- Verified on commit `2f2398fcbf65be5099901caa5649e39103b3a163` (run 45425876105).',
  ]
    .join('\n')
    .replace('status: active', 'status: HISTORICAL');
  const { diagnostics } = lintMarkdownDocument({
    relPath: 'internal/records/2026-11-27-retired-scaffold.md',
    text: doc,
  });
  assert.deepEqual(diagnostics, []);
});

test('enforces YAML frontmatter on records dated on or after 2026-11-27', () => {
  const { diagnostics } = lintMarkdownDocument({
    relPath: 'internal/records/2026-11-27-missing-frontmatter.md',
    text: '# New record\n\n## Summary\n\nShort engineering summary.\n',
  });
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].rule, 'internal/record-frontmatter');
});

test('catches oversized tables, wide tables, and inline-code stuffing', () => {
  const bigCell = 'A'.repeat(260);
  const stuffedBullet = `- Delivered: ${Array.from({ length: 12 }, (_, i) => `\`packages/p-${i}/index.ts\``).join(', ')}`;
  const doc = [
    '# Compact structure test',
    '',
    '| C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    `| a | b | c | d | e | f | g | ${bigCell} |`,
    '',
    stuffedBullet,
  ].join('\n');

  const { diagnostics } = lintMarkdownDocument({
    relPath: 'internal/governance/sample-matrix.md',
    text: doc,
  });
  const rules = new Set(diagnostics.map((d) => d.rule));
  assert.ok(rules.has('prose/compact-table'));
  assert.ok(rules.has('prose/no-inline-code-stuffing'));
});

test('loads .vale/styles/ProtoUI YAML rules and emits non-blocking English prose warnings', async () => {
  const valeRules = await loadValeRules(REPO_ROOT);
  assert.ok(valeRules.length >= 4, 'Expected at least 4 ProtoUI Vale rule files');

  const doc = [
    '# Sample engineering note',
    '',
    '## Summary',
    '',
    'Furthermore, the runner will perform reconciliation after checks finish. This result is not established by local logs alone.',
  ].join('\n');

  const { diagnostics, warnings } = lintMarkdownDocument({
    relPath: 'internal/governance/sample-note.md',
    text: doc,
    valeRules,
  });
  assert.deepEqual(diagnostics, []);
  const warningRules = new Set(warnings.map((w) => w.rule));
  assert.ok(warningRules.has('vale/ProtoUI.AiFillerOpeners'));
  assert.ok(warningRules.has('vale/ProtoUI.BureaucraticNominalization'));
  assert.ok(warningRules.has('vale/ProtoUI.PassiveBureaucracy'));
});

test('debt ratchet allows frozen legacy debt, rejects increases/new files, and detects stale debt', () => {
  const baseline = {
    files: {
      'internal/records/legacy.md': { 'prose/max-paragraph-length': 2 },
    },
  };

  // Same debt passes
  const same = applyDebtRatchet({
    diagnostics: [
      {
        file: 'internal/records/legacy.md',
        rule: 'prose/max-paragraph-length',
        line: 5,
        message: 'x',
      },
      {
        file: 'internal/records/legacy.md',
        rule: 'prose/max-paragraph-length',
        line: 9,
        message: 'x',
      },
    ],
    baseline,
    checkedFiles: ['internal/records/legacy.md'],
  });
  assert.deepEqual(same.failures, []);
  assert.deepEqual(same.staleEntries, []);

  // Debt increase or new file fails
  const worse = applyDebtRatchet({
    diagnostics: [
      {
        file: 'internal/records/legacy.md',
        rule: 'prose/max-paragraph-length',
        line: 5,
        message: 'x',
      },
      {
        file: 'internal/records/legacy.md',
        rule: 'prose/max-paragraph-length',
        line: 9,
        message: 'x',
      },
      {
        file: 'internal/records/legacy.md',
        rule: 'prose/max-paragraph-length',
        line: 12,
        message: 'x',
      },
      { file: 'internal/records/brand-new.md', rule: 'internal/single-h1', line: 1, message: 'x' },
    ],
    baseline,
    checkedFiles: ['internal/records/legacy.md', 'internal/records/brand-new.md'],
  });
  assert.equal(worse.failures.length, 2);

  // Reduced debt surfaces stale baseline entry so debt stays locked down
  const improved = applyDebtRatchet({
    diagnostics: [
      {
        file: 'internal/records/legacy.md',
        rule: 'prose/max-paragraph-length',
        line: 5,
        message: 'x',
      },
    ],
    baseline,
    checkedFiles: ['internal/records/legacy.md'],
  });
  assert.deepEqual(improved.failures, []);
  assert.equal(improved.staleEntries.length, 1);
  assert.equal(improved.staleEntries[0].actualCount, 1);
});

test('runInternalDocsCheck works end-to-end in an isolated workspace with baseline ratchet', async (t) => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pui-internal-docs-'));
  t.after(() => fs.rm(tmpRoot, { recursive: true, force: true }));

  await fs.mkdir(path.join(tmpRoot, 'internal/records'), { recursive: true });
  await fs.writeFile(
    path.join(tmpRoot, 'internal/records/2026-11-27-good.md'),
    [
      '---',
      'kind: design',
      'status: active',
      'date: 2026-11-27',
      '---',
      '',
      '# Clean design record',
      '',
      '## Decision',
      '',
      'Keep metadata in frontmatter and write concise engineering bullets.',
      '',
      '- Clear structure',
      '- Zero defensive boilerplate',
    ].join('\n')
  );

  const okRes = await runInternalDocsCheck({
    root: tmpRoot,
    files: ['internal/records/2026-11-27-good.md'],
    useBaseline: false,
  });
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.failures, []);
});

function initGitFixture(root) {
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Docs Fixture');
  git('config', 'user.email', 'docs@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  return git;
}

test('--write-baseline refuses debt increases without --allow-increase and allows decreases', async (t) => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pui-write-baseline-'));
  t.after(() => fs.rm(tmpRoot, { recursive: true, force: true }));
  const git = initGitFixture(tmpRoot);

  const baselineFile = path.join(tmpRoot, 'internal/baselines/internal-docs-debt.json');
  await fs.mkdir(path.dirname(baselineFile), { recursive: true });
  await fs.mkdir(path.join(tmpRoot, 'internal/records'), { recursive: true });

  // Seed one legacy doc with two H1s (1 internal/single-h1 violation) and write initial baseline
  const legacyDoc = path.join(tmpRoot, 'internal/records/2026-01-01-legacy.md');
  await fs.writeFile(legacyDoc, '# Title A\n\nBody.\n\n# Title B\n\nMore.\n');
  const initialBaseline = {
    schemaVersion: 1,
    totalFilesWithDebt: 1,
    totalViolations: 1,
    files: {
      'internal/records/2026-01-01-legacy.md': {
        'internal/single-h1': 1,
      },
    },
  };
  await fs.writeFile(baselineFile, `${JSON.stringify(initialBaseline, null, 2)}\n`);
  git('add', '-A');
  git('commit', '-qm', 'initial');

  // Introduce a brand-new failing doc -> --write-baseline must refuse and keep baseline unchanged
  const newBadDoc = path.join(tmpRoot, 'internal/records/2026-11-28-bad.md');
  await fs.writeFile(newBadDoc, '# Missing frontmatter\n\n## Summary\n\nText.\n');

  const refused = await runInternalDocsCheck({ root: tmpRoot, writeBaseline: true });
  assert.equal(refused.ok, false);
  assert.equal(refused.wroteBaseline, null);
  assert.equal(refused.baselineIncreases.length, 1);
  assert.equal(refused.baselineIncreases[0].file, 'internal/records/2026-11-28-bad.md');
  assert.equal(refused.baselineIncreases[0].kind, 'new-file');
  const untouched = JSON.parse(await fs.readFile(baselineFile, 'utf8'));
  assert.deepEqual(untouched.files, initialBaseline.files);

  // Explicit allowIncrease permits overwriting when intentionally migrating rules
  const allowed = await runInternalDocsCheck({
    root: tmpRoot,
    writeBaseline: true,
    allowIncrease: true,
  });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.wroteBaseline, 'internal/baselines/internal-docs-debt.json');
  const expanded = JSON.parse(await fs.readFile(baselineFile, 'utf8'));
  assert.equal(
    expanded.files['internal/records/2026-11-28-bad.md']['internal/record-frontmatter'],
    1
  );

  // Removing the bad doc decreases debt -> --write-baseline succeeds without --allow-increase
  await fs.rm(newBadDoc);
  const shrunk = await runInternalDocsCheck({ root: tmpRoot, writeBaseline: true });
  assert.equal(shrunk.ok, true);
  const afterShrink = JSON.parse(await fs.readFile(baselineFile, 'utf8'));
  assert.deepEqual(afterShrink.files, initialBaseline.files);
});

test('compareBaselines and --check-baseline-monotonic catch new files and count increases', async (t) => {
  const prev = {
    files: {
      'internal/records/a.md': { 'internal/single-h1': 2, 'prose/compact-table': 1 },
    },
  };

  // Equal or decreased passes
  assert.deepEqual(compareBaselines(prev, prev), []);
  assert.deepEqual(
    compareBaselines(prev, {
      files: { 'internal/records/a.md': { 'internal/single-h1': 1 } },
    }),
    []
  );
  assert.deepEqual(compareBaselines(prev, { files: {} }), []);

  // Increased count, new rule on existing file, or new file all fail
  const increases = compareBaselines(prev, {
    files: {
      'internal/records/a.md': {
        'internal/single-h1': 3,
        'prose/compact-table': 1,
        'internal/no-local-paths': 1,
      },
      'internal/records/b.md': { 'internal/single-h1': 1 },
    },
  });
  assert.equal(increases.length, 3);
  assert.deepEqual(
    increases.map((i) => [i.file, i.rule, i.kind]),
    [
      ['internal/records/a.md', 'internal/no-local-paths', 'new-rule'],
      ['internal/records/a.md', 'internal/single-h1', 'count-increase'],
      ['internal/records/b.md', 'internal/single-h1', 'new-file'],
    ]
  );

  // End-to-end git-ref comparison
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pui-monotonic-'));
  t.after(() => fs.rm(tmpRoot, { recursive: true, force: true }));
  const git = initGitFixture(tmpRoot);
  const baselineRel = 'internal/baselines/internal-docs-debt.json';
  const baselineAbs = path.join(tmpRoot, baselineRel);
  await fs.mkdir(path.dirname(baselineAbs), { recursive: true });
  await fs.writeFile(baselineAbs, `${JSON.stringify(prev, null, 2)}\n`);
  git('add', '-A');
  git('commit', '-qm', 'base baseline');
  const baseSha = git('rev-parse', 'HEAD').trim();

  // Equal passes
  const sameRes = await checkBaselineMonotonic({ root: tmpRoot, gitRef: baseSha });
  assert.equal(sameRes.ok, true);
  assert.deepEqual(sameRes.increases, []);

  // Decreased passes
  await fs.writeFile(
    baselineAbs,
    `${JSON.stringify({ files: { 'internal/records/a.md': { 'internal/single-h1': 1 } } }, null, 2)}\n`
  );
  const decRes = await checkBaselineMonotonic({ root: tmpRoot, gitRef: baseSha });
  assert.equal(decRes.ok, true);

  // Increased fails (and CLI exits non-zero)
  await fs.writeFile(
    baselineAbs,
    `${JSON.stringify(
      {
        files: {
          'internal/records/a.md': { 'internal/single-h1': 3 },
          'internal/records/new.md': { 'internal/record-frontmatter': 1 },
        },
      },
      null,
      2
    )}\n`
  );
  const incRes = await checkBaselineMonotonic({ root: tmpRoot, gitRef: baseSha });
  assert.equal(incRes.ok, false);
  assert.equal(incRes.increases.length, 2);

  // Also test CLI exits non-zero when --write-baseline encounters an increase
  const cliScript = path.join(REPO_ROOT, 'scripts/docs/check-internal-docs.mjs');
  const badCli = spawnSync(process.execPath, [cliScript, '--check-baseline-monotonic'], {
    encoding: 'utf8',
  });
  assert.notEqual(badCli.status, 0);
});
