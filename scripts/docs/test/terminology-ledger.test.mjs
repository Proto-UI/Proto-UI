import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.astro', '.turbo', 'coverage']);

function listRepoFiles(relDir = '') {
  const absDir = path.join(ROOT, relDir);
  const out = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      out.push(...listRepoFiles(relDir ? `${relDir}/${entry.name}` : entry.name));
    } else if (entry.isFile()) {
      out.push(relDir ? `${relDir}/${entry.name}` : entry.name);
    }
  }
  return out;
}

const readRel = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('terminology ledger has the six required columns and all ten governed terms', () => {
  const text = readRel('internal/governance/terminology.md');
  for (const header of [
    'Current name (当前名称)',
    'Human-readable name (人类可理解名称)',
    'Public (是否公开)',
    'Retain (是否保留)',
    'Replacement scope (替换范围)',
    'Migration deadline (迁移截止时间)',
  ]) {
    assert.ok(text.includes(header), `terminology.md must declare column ${header}`);
  }
  for (const term of [
    'Finf',
    'Poppy',
    'Rhea',
    'asHook',
    'shadow-s4',
    'waveN',
    'native-no-legacy-guard',
    'GPUI v6',
    'liquidGL',
    'Ashook',
  ]) {
    assert.ok(text.includes(term), `terminology.md must cover governed term ${term}`);
  }
  for (const allowed of ['`rhea`', '`as-hook`', '`liquidGL`']) {
    assert.ok(text.includes(allowed), `allowlist must document retained token ${allowed}`);
  }
});

test('completed Finf file replacements exist and retired source paths are gone', () => {
  for (const present of [
    'internal/governance/development-budget-exception.md',
    'packages/cli/test/delivery-quality-entries.test.ts',
    'packages/cli/src/registry/workspace-delivery-entries.ts',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, present)), `expected landed replacement ${present}`);
  }
  for (const retired of [
    'internal/governance/finf-package-budgets.md',
    'packages/cli/src/registry/finf-components.ts',
    'packages/cli/test/finf-quality-entries.test.ts',
  ]) {
    assert.ok(
      !fs.existsSync(path.join(ROOT, retired)),
      `retired path must stay absent: ${retired}`
    );
  }
});

test('no non-record filename contains the finf codename and public READMEs stay clean', () => {
  const files = listRepoFiles();
  const offendingNames = files.filter(
    (rel) => !rel.startsWith('internal/records/') && /finf/i.test(path.basename(rel))
  );
  assert.deepEqual(offendingNames, [], 'non-record filenames must not contain finf');

  const readmes = files.filter(
    (rel) =>
      rel === 'README.md' ||
      rel === 'README.zh-CN.md' ||
      (rel.startsWith('packages/') && path.basename(rel) === 'README.md')
  );
  assert.ok(readmes.length >= 20, `expected root and package READMEs, saw ${readmes.length}`);
  for (const rel of readmes) {
    assert.ok(!/\bFinf\b/i.test(readRel(rel)), `${rel} must not contain codename Finf`);
  }
});

test('governance entry docs use descriptive campaign wording and link the ledger', () => {
  for (const rel of [
    'internal/governance/release-0.3-plan.md',
    'internal/governance/release-0.3-list.md',
  ]) {
    assert.ok(
      !/\bfinf\b/i.test(readRel(rel)),
      `${rel} must not use Finf as a current concept name`
    );
  }
  assert.ok(
    readRel('internal/governance/release-0.3-plan.md').includes('](terminology.md)'),
    'release-0.3-plan.md must link the terminology ledger'
  );
});

test('clean cutover leaves no compatibility export or retired flag alias while leak detection still works', async (t) => {
  const mod = await import('../repo-hygiene.mjs');
  assert.equal(typeof mod.checkPublicDocCodenameLeaks, 'function');
  assert.equal('checkPublicDocFinfLeaks' in mod, false, 'old export name must not remain as alias');

  const positive = mod.checkPublicDocCodenameLeaks({
    files: ['README.md'],
    readText: () => 'Overview of Finf policy',
  });
  assert.equal(positive.errors.length, 1, 'renamed checker must still detect Finf leaks');

  const budgetPolicySrc = readRel('scripts/analysis/package-budget-policy.mjs');
  assert.ok(
    !budgetPolicySrc.includes('--finf-development'),
    'package-budget-policy.mjs must not retain a --finf-development compatibility alias'
  );

  const repoHygieneSrc = readRel('scripts/docs/repo-hygiene.mjs');
  for (const staleIdent of [
    'FINF_',
    'scanPublicDocFinf',
    'FinfLeaks',
    'publicDocFinf',
    'needFinf',
  ]) {
    assert.ok(
      !repoHygieneSrc.includes(staleIdent),
      `repo-hygiene.mjs stale identifier ${staleIdent}`
    );
  }
  const runnerSrc = readRel('scripts/test/run-production-browser-shard.mjs');
  assert.ok(!runnerSrc.includes('FINF_TOGGLE_SUITE'), 'runner must use TOGGLE_EVIDENCE_SUITE');
  t.diagnostic('terminology cutover and functional leak-detector verification passed');
});
