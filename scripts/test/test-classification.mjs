#!/usr/bin/env node
// Test classification ledger: every test file resolves to one of nine categories,
// and no test carries more than three strong domain harness signals.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const TEST_CATEGORIES = Object.freeze([
  'behavior',
  'contract',
  'integration',
  'browser',
  'consumer',
  'generated-output',
  'release',
  'static-analysis',
  'benchmark',
]);

export const TEST_FILE_PATTERN = /(?:\.(?:test|spec)|-test)\.[cm]?[jt]sx?$/;
export const RETIRED_TEST_NAME_PATTERN =
  /(?:^|[-_.])(wave\d+[a-z]?|shadow-s\d+[a-z]?|finf|ashook|as-?hook|legacy|recovery|regressions?)(?=$|[-_.])/i;

const MAX_STRONG_DOMAINS = 3;
const LEDGER_PATH = 'scripts/test/test-classification.json';
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.turbo', '.cache']);
const LEDGER_KEYS = new Set(['schemaVersion', 'overrides', 'migrations', 'retained']);
const MIGRATION_KEYS = new Set(['from', 'to', 'category']);
const RETAINED_KEYS = new Set(['path', 'reason']);
const MIN_RETAINED_REASON_LENGTH = 16;

export function normalizeRepoPath(filePath) {
  return String(filePath).replaceAll('\\', '/').replace(/^\.\//, '');
}

export function isTestFile(filePath) {
  return TEST_FILE_PATTERN.test(normalizeRepoPath(filePath));
}

export function classifyTestFile(filePath, overrides = {}) {
  const normalized = normalizeRepoPath(filePath);
  if (Object.hasOwn(overrides, normalized)) return overrides[normalized];
  const lower = normalized.toLowerCase();
  const name = basename(lower);

  if (/\.browser(?:\.|-)/.test(lower)) return 'browser';
  if (lower.startsWith('scripts/benchmark/') || /(?:^|[-_.])benchmark(?:$|[-_.])/.test(name)) {
    return 'benchmark';
  }
  if (
    lower.startsWith('scripts/release/') ||
    /(?:^|[-_.])(release-version|release-asset|stage-promotion|publish)(?:$|[-_.])/.test(name)
  ) {
    return 'release';
  }
  if (/consumer|smoke-render/.test(lower)) return 'consumer';
  if (/\.integration\./.test(lower) || lower.includes('/integration/')) return 'integration';
  if (
    /\.contract\./.test(lower) ||
    lower.includes('/contract/') ||
    lower.includes('/contracts/') ||
    /\.type-test\.[cm]?ts$/.test(lower)
  ) {
    return 'contract';
  }
  if (/golden|generated/.test(lower) || /-generation\./.test(lower)) return 'generated-output';
  if (
    /(?:^|\/)(?:analy[sz]is|lint|policy|budget|boundary|architecture|hygiene|terminology|classification|static)(?:[-_.\/]|$)/.test(
      lower
    )
  ) {
    return 'static-analysis';
  }
  return 'behavior';
}

export function detectStrongDomains(fileText, filePath = '') {
  const text = typeof fileText === 'string' ? fileText : '';
  const lowerPath = normalizeRepoPath(filePath).toLowerCase();
  const domains = [];

  if (/@playwright\/test|\bplaywright\b|chromium\.launch/.test(text)) domains.push('browser');
  if (text.includes('performance.now') && /benchmark/i.test(`${lowerPath}\n${text}`)) {
    domains.push('benchmark');
  }
  if (/(?:from\s+|import\s*\(|require\s*\()\s*['"`][^'"`]*scripts\/release\//.test(text)) {
    domains.push('release');
  }
  if (
    /(?:pnpm|npm)\s+(?:pack|install)|(?:pnpm|npm)['"`]?,\s*\[\s*['"`](?:pack|install)['"`]|smoke-render/.test(
      text
    )
  ) {
    domains.push('consumer');
  }
  if (/golden/.test(text) && (/snapshots/.test(text) || /golden\//.test(text))) {
    domains.push('generated-output');
  }
  if (/createSourceFile|ts\.SyntaxKind/.test(text)) domains.push('static-analysis');
  if (
    /(?:from\s+|import\s*\(|require\s*\()\s*['"`][^'"`]*(?:contracts?\/|spec\/[^'"`]*schema)/.test(
      text
    )
  ) {
    domains.push('contract');
  }
  return domains;
}

function walkTestFiles(root, current = root, found = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkTestFiles(root, join(current, entry.name), found);
    } else if (entry.isFile()) {
      const repoPath = normalizeRepoPath(relative(root, join(current, entry.name)));
      if (isTestFile(repoPath)) found.push(repoPath);
    }
  }
  return found;
}

export function collectTestFiles(root) {
  const resolvedRoot = resolve(root);
  if (existsSync(join(resolvedRoot, '.git'))) {
    const output = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
      cwd: resolvedRoot,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return output
      .split('\0')
      .filter(Boolean)
      .map(normalizeRepoPath)
      .filter((repoPath) => isTestFile(repoPath) && existsSync(join(resolvedRoot, repoPath)))
      .sort();
  }
  return walkTestFiles(resolvedRoot).sort();
}

function pushViolation(violations, code, target, message) {
  violations.push({ code, path: target, message });
}

function validateLedgerShape(ledger, violations) {
  if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger)) {
    pushViolation(violations, 'ledger-invalid', LEDGER_PATH, 'ledger must be a JSON object');
    return false;
  }
  let valid = true;
  for (const key of Object.keys(ledger)) {
    if (!LEDGER_KEYS.has(key)) {
      pushViolation(violations, 'ledger-invalid', LEDGER_PATH, `unknown ledger field: ${key}`);
      valid = false;
    }
  }
  if (ledger.schemaVersion !== 1) {
    pushViolation(violations, 'ledger-invalid', LEDGER_PATH, 'schemaVersion must be 1');
    valid = false;
  }
  if (
    ledger.overrides === null ||
    typeof ledger.overrides !== 'object' ||
    Array.isArray(ledger.overrides)
  ) {
    pushViolation(violations, 'ledger-invalid', LEDGER_PATH, 'overrides must be an object');
    valid = false;
  }
  if (!Array.isArray(ledger.migrations)) {
    pushViolation(violations, 'ledger-invalid', LEDGER_PATH, 'migrations must be an array');
    valid = false;
  }
  if (!Array.isArray(ledger.retained)) {
    pushViolation(violations, 'ledger-invalid', LEDGER_PATH, 'retained must be an array');
    valid = false;
  }
  if (!valid) return false;
  for (const [index, entry] of ledger.migrations.entries()) {
    const label = `migrations[${index}]`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      pushViolation(violations, 'ledger-invalid', LEDGER_PATH, `${label} must be an object`);
      valid = false;
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!MIGRATION_KEYS.has(key)) {
        pushViolation(
          violations,
          'ledger-invalid',
          LEDGER_PATH,
          `${label} has unknown field ${key}`
        );
        valid = false;
      }
    }
    if (typeof entry.from !== 'string' || entry.from.length === 0) {
      pushViolation(violations, 'ledger-invalid', LEDGER_PATH, `${label}.from must be a path`);
      valid = false;
    }
    if (typeof entry.to !== 'string' || entry.to.length === 0) {
      pushViolation(violations, 'ledger-invalid', LEDGER_PATH, `${label}.to must be a path`);
      valid = false;
    }
    if (typeof entry.category !== 'string') {
      pushViolation(
        violations,
        'ledger-invalid',
        LEDGER_PATH,
        `${label}.category must be a string`
      );
      valid = false;
    }
  }
  for (const [index, entry] of ledger.retained.entries()) {
    const label = `retained[${index}]`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      pushViolation(violations, 'ledger-invalid', LEDGER_PATH, `${label} must be an object`);
      valid = false;
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!RETAINED_KEYS.has(key)) {
        pushViolation(
          violations,
          'ledger-invalid',
          LEDGER_PATH,
          `${label} has unknown field ${key}`
        );
        valid = false;
      }
    }
    if (typeof entry.path !== 'string' || entry.path.length === 0) {
      pushViolation(violations, 'ledger-invalid', LEDGER_PATH, `${label}.path must be a path`);
      valid = false;
    }
    if (typeof entry.reason !== 'string') {
      pushViolation(violations, 'ledger-invalid', LEDGER_PATH, `${label}.reason must be a string`);
      valid = false;
    }
  }
  return valid;
}

function readTestText(root, repoPath) {
  try {
    return readFileSync(join(root, repoPath), 'utf8');
  } catch {
    return '';
  }
}

export function evaluateTestClassification({ root = process.cwd(), ledger } = {}) {
  const resolvedRoot = resolve(root);
  const violations = [];
  let activeLedger = ledger;
  let ledgerReadable = true;
  if (activeLedger === undefined) {
    const ledgerFile = join(resolvedRoot, LEDGER_PATH);
    if (!existsSync(ledgerFile)) {
      pushViolation(violations, 'ledger-missing', LEDGER_PATH, 'classification ledger is missing');
      activeLedger = { schemaVersion: 1, overrides: {}, migrations: [], retained: [] };
      ledgerReadable = false;
    } else {
      try {
        activeLedger = JSON.parse(readFileSync(ledgerFile, 'utf8'));
      } catch (error) {
        pushViolation(
          violations,
          'ledger-invalid',
          LEDGER_PATH,
          `invalid JSON: ${error instanceof Error ? error.message : String(error)}`
        );
        activeLedger = { schemaVersion: 1, overrides: {}, migrations: [], retained: [] };
        ledgerReadable = false;
      }
    }
  }
  const ledgerValid = ledgerReadable && validateLedgerShape(activeLedger, violations);
  const overrides = ledgerValid ? activeLedger.overrides : {};
  const testPaths = collectTestFiles(resolvedRoot);
  const testSet = new Set(testPaths);
  const knownCategories = new Set(TEST_CATEGORIES);
  const counts = Object.fromEntries(TEST_CATEGORIES.map((category) => [category, 0]));
  const tests = [];

  for (const repoPath of testPaths) {
    const category = classifyTestFile(repoPath, overrides);
    const strongDomains = detectStrongDomains(readTestText(resolvedRoot, repoPath), repoPath);
    tests.push({ path: repoPath, category, strongDomains });
    counts[category] += 1;
    if (strongDomains.length > MAX_STRONG_DOMAINS) {
      pushViolation(
        violations,
        'multi-domain-test-split-required',
        repoPath,
        `test has ${strongDomains.length} strong domain signals (${strongDomains.join(', ')}); split beyond ${MAX_STRONG_DOMAINS}`
      );
    }
  }

  const resolvedOverrides = {};
  if (ledgerValid) {
    for (const [repoPath, category] of Object.entries(activeLedger.overrides)) {
      const normalized = normalizeRepoPath(repoPath);
      if (!testSet.has(normalized)) {
        pushViolation(
          violations,
          'override-unknown-test',
          normalized,
          'override targets a path that is not a tracked test file'
        );
        continue;
      }
      if (!knownCategories.has(category)) {
        pushViolation(
          violations,
          'override-invalid-category',
          normalized,
          `override category ${JSON.stringify(category)} is not one of the nine categories`
        );
        continue;
      }
      resolvedOverrides[normalized] = category;
    }

    const migrationTargets = new Set();
    for (const entry of activeLedger.migrations) {
      const from = normalizeRepoPath(entry.from);
      const to = normalizeRepoPath(entry.to);
      if (!knownCategories.has(entry.category)) {
        pushViolation(
          violations,
          'migration-invalid-category',
          from,
          `migration category ${JSON.stringify(entry.category)} is not one of the nine categories`
        );
      }
      if (testSet.has(from) || existsSync(join(resolvedRoot, from))) {
        pushViolation(
          violations,
          'migration-source-present',
          from,
          'migration source still exists; complete the rename instead of keeping both names'
        );
      }
      if (!isTestFile(to)) {
        pushViolation(
          violations,
          'migration-target-not-test',
          to,
          'migration target is not a test file'
        );
      } else if (!testSet.has(to)) {
        pushViolation(violations, 'migration-target-missing', to, 'migration target is missing');
      }
      if (migrationTargets.has(to)) {
        pushViolation(violations, 'migration-duplicate-target', to, 'duplicate migration target');
      }
      migrationTargets.add(to);
      if (RETIRED_TEST_NAME_PATTERN.test(basename(to))) {
        pushViolation(
          violations,
          'migration-forbidden-name',
          to,
          'migration target name still contains a retired campaign or filler token'
        );
      }
      if (testSet.has(to) && knownCategories.has(entry.category)) {
        const resolvedCategory = classifyTestFile(to, resolvedOverrides);
        if (resolvedCategory !== entry.category) {
          pushViolation(
            violations,
            'migration-category-mismatch',
            to,
            `migration category ${entry.category} does not match resolved category ${resolvedCategory}`
          );
        }
      }
    }

    for (const entry of activeLedger.retained) {
      const repoPath = normalizeRepoPath(entry.path);
      if (!testSet.has(repoPath)) {
        pushViolation(
          violations,
          'retained-missing',
          repoPath,
          'retained exception target is not a tracked test file'
        );
      }
      if (entry.reason.trim().length < MIN_RETAINED_REASON_LENGTH) {
        pushViolation(
          violations,
          'retained-reason-short',
          repoPath,
          `retained reason must be at least ${MIN_RETAINED_REASON_LENGTH} characters`
        );
      }
      if (!RETIRED_TEST_NAME_PATTERN.test(basename(repoPath))) {
        pushViolation(
          violations,
          'retained-not-forbidden',
          repoPath,
          'retained path no longer contains a retired token; remove the stale exception'
        );
      }
    }
  }

  tests.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    ok: violations.length === 0,
    root: resolvedRoot,
    ledger: LEDGER_PATH,
    categories: [...TEST_CATEGORIES],
    counts,
    resolvedOverrides,
    migrations: ledgerValid ? activeLedger.migrations.length : 0,
    retained: ledgerValid ? activeLedger.retained.length : 0,
    tests,
    violations,
  };
}

function usage() {
  return [
    'Usage: node scripts/test/test-classification.mjs [--root <dir>] [--json] [--help]',
    '',
    'Classifies every tracked test file into one of nine categories and validates the',
    'one-time migration ledger and retained exceptions.',
    '',
    'Options:',
    '  --root <dir>  Repository root (default: current directory)',
    '  --json        Print the full resolved mapping and violations as JSON',
    '  --help        Show this help',
  ].join('\n');
}

function parseArgs(argv) {
  const options = { root: process.cwd(), json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help') {
      options.help = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--root') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error('--root requires a directory path');
      }
      options.root = value;
      index += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return options;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n${usage()}\n`);
    process.exitCode = 64;
    return;
  }
  if (options.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  let report;
  try {
    report = evaluateTestClassification({ root: options.root });
  } catch (error) {
    process.stderr.write(
      `test-classification: evaluation failed: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
    return;
  }
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (report.ok) {
    const summary = TEST_CATEGORIES.map(
      (category) => `${category}=${report.counts[category]}`
    ).join(' ');
    process.stdout.write(
      `test-classification: OK (${report.tests.length} tests, ${report.migrations} migrations, ${report.retained} retained; ${summary})\n`
    );
  } else {
    process.stderr.write(
      `test-classification: ${report.violations.length} violation(s) across ${report.tests.length} tests\n`
    );
    for (const violation of report.violations) {
      process.stderr.write(`- ${violation.code} ${violation.path}: ${violation.message}\n`);
    }
  }
  process.exitCode = report.ok ? 0 : 1;
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main(process.argv.slice(2));
