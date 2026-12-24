#!/usr/bin/env node
// Four file-size budget ratchets plus a new-filename blacklist gate.
// evaluateChanges is pure and synchronous; the CLI binds git reads to committed HEAD blobs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// Default line/byte budgets. Added files must fit under the ceiling; modified/renamed files that
// already exceed it before the change may shrink or stay flat (never grow), per ratchet semantics.
export const DEFAULT_LIMITS = Object.freeze({
  sourceMaxLines: 2500,
  generatedMaxLines: 8000,
  generatedMaxBytes: 1048576,
  generatedWarnLines: 6000,
  prGeneratedGrowthMaxLines: 20000,
  testMaxLines: 1500,
});

// New-name blacklist (added/renamed/copied only). Group 1 captures the matched token, and segment
// boundaries (^ or -, _, . before/after) prevent substring false positives like microwave or renew.
const FILENAME_RULES = [
  { id: 'wave', pattern: /(?:^|[-_.])(wave\d+[a-z]?)(?=$|[-_.])/i, reason: 'wave codename' },
  {
    id: 'shadow-s',
    pattern: /(?:^|[-_.])(shadow-s\d+[a-z]?)(?=$|[-_.])/i,
    reason: 'shadow-s codename',
  },
  { id: 'finf', pattern: /(?:^|[-_.])(finf)(?=$|[-_.])/i, reason: 'finf codename' },
  { id: 'ashook', pattern: /(?:^|[-_.])(as-?hook)(?=$|[-_.])/i, reason: 'ashook codename' },
  {
    id: 'filler',
    pattern: /(?:^|[-_.])(temporary|old|new|final2|final)(?=$|[-_.])/i,
    reason: 'staging filler',
  },
].map(Object.freeze);

export const DEFAULT_FILENAME_RULES = Object.freeze({
  rules: Object.freeze(FILENAME_RULES),
  allowedWords: Object.freeze([]),
  allowedPaths: Object.freeze([]),
});

const TEST_FILE_PATTERN = /(?:\.(?:test|spec)|-test)\.[cm]?[jt]sx?$/;
const SOURCE_EXT_PATTERN = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|rs|go|dart|swift|kt)$/;
const DECL_FILE_PATTERN = /\.d\.[cm]?ts$/;
const VALID_STATUSES = new Set(['added', 'modified', 'renamed', 'copied']);
const MAX_GIT_BUFFER = 64 * 1024 * 1024;
const MATCHERS = DEFAULT_FILENAME_RULES.rules.map((rule) => ({
  id: rule.id,
  reason: rule.reason,
  global: new RegExp(rule.pattern.source, 'gi'),
}));

class UsageError extends Error {}
const isPositiveInt = (value) => Number.isSafeInteger(value) && value > 0;
const isNonNegInt = (value) => Number.isSafeInteger(value) && value >= 0;

function assertPlainObject(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a non-null object`);
  }
}

function resolveLimits(limits) {
  const overrides = limits === undefined ? {} : limits;
  assertPlainObject(overrides, 'limits');
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(DEFAULT_LIMITS, key)) throw new Error(`unknown limit key: ${key}`);
  }
  const merged = {};
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    merged[key] = Object.hasOwn(overrides, key) ? overrides[key] : DEFAULT_LIMITS[key];
    if (!isPositiveInt(merged[key]))
      throw new Error(`limit ${key} must be a positive safe integer`);
  }
  return merged;
}

function resolvePolicy(filenamePolicy) {
  const policy = filenamePolicy === undefined ? {} : filenamePolicy;
  assertPlainObject(policy, 'filenamePolicy');
  for (const key of Object.keys(policy)) {
    if (key !== 'allowedWords' && key !== 'allowedPaths') {
      throw new Error(`unknown filenamePolicy key: ${key}`);
    }
  }
  const words = policy.allowedWords === undefined ? [] : policy.allowedWords;
  const paths = policy.allowedPaths === undefined ? [] : policy.allowedPaths;
  if (!Array.isArray(words) || !Array.isArray(paths)) {
    throw new Error('allowedWords and allowedPaths must be arrays');
  }
  for (const word of words) {
    if (typeof word !== 'string' || word.length === 0 || /[\s/\\]/.test(word)) {
      throw new Error(`invalid allowedWords entry: ${JSON.stringify(word)}`);
    }
  }
  for (const entry of paths) {
    if (typeof entry !== 'string' || entry.length === 0 || entry.includes('\0')) {
      throw new Error(`invalid allowedPaths entry: ${JSON.stringify(entry)}`);
    }
  }
  return {
    allowedWords: new Set(
      [...DEFAULT_FILENAME_RULES.allowedWords, ...words].map((w) => w.toLowerCase())
    ),
    allowedPaths: new Set([...DEFAULT_FILENAME_RULES.allowedPaths, ...paths]),
  };
}

function validateFile(file, index) {
  const label = `files[${index}]`;
  assertPlainObject(file, label);
  if (typeof file.path !== 'string' || file.path.length === 0 || file.path.includes('\0')) {
    throw new Error(`${label}.path must be a non-empty string without NUL bytes`);
  }
  if (
    file.oldPath !== undefined &&
    (typeof file.oldPath !== 'string' || file.oldPath.length === 0)
  ) {
    throw new Error(`${label}.oldPath must be a non-empty string when provided`);
  }
  if (!VALID_STATUSES.has(file.status)) {
    throw new Error(`${label}.status must be added, modified, renamed, or copied`);
  }
  if (!isNonNegInt(file.lines))
    throw new Error(`${label}.lines must be a non-negative safe integer`);
  if (!isNonNegInt(file.bytes))
    throw new Error(`${label}.bytes must be a non-negative safe integer`);
  for (const key of ['baseLines', 'baseBytes']) {
    if (file[key] !== undefined && !isNonNegInt(file[key])) {
      throw new Error(`${label}.${key} must be a non-negative safe integer when provided`);
    }
  }
  if (file.generated !== undefined && typeof file.generated !== 'boolean') {
    throw new Error(`${label}.generated must be a boolean when provided`);
  }
}

function exceedsRatchet(status, value, baseValue, max) {
  if (status !== 'added' && baseValue !== undefined && baseValue > max) return value > baseValue;
  return value > max;
}

function ratchetMessage(label, value, baseValue, max) {
  if (baseValue !== undefined && baseValue > max) {
    return `${label} ${value} exceeds ratchet baseline ${baseValue} for pre-existing over-limit file (budget ${max})`;
  }
  return `${label} ${value} exceeds budget ${max}`;
}

const compareStrings = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function compareViolations(a, b) {
  return (
    compareStrings(a.path, b.path) ||
    compareStrings(a.category, b.category) ||
    compareStrings(a.rule, b.rule) ||
    compareStrings(a.segment ?? '', b.segment ?? '') ||
    compareStrings(a.matchedToken ?? '', b.matchedToken ?? '')
  );
}

function checkSizeBudget(file, limits, violations) {
  const pushSize = (category, rule, label, max, valueKey, baseKey) => {
    const value = file[valueKey];
    const base = file[baseKey];
    if (!exceedsRatchet(file.status, value, base, max)) return;
    const item = {
      category,
      path: file.path,
      rule,
      [valueKey]: value,
      [baseKey]: base,
      limit: max,
      message: ratchetMessage(label, value, base, max),
    };
    violations.push(item);
  };
  if (file.generated === true) {
    pushSize(
      'generated',
      'generatedMaxLines',
      'generated lines',
      limits.generatedMaxLines,
      'lines',
      'baseLines'
    );
    pushSize(
      'generated',
      'generatedMaxBytes',
      'generated bytes',
      limits.generatedMaxBytes,
      'bytes',
      'baseBytes'
    );
  } else if (TEST_FILE_PATTERN.test(file.path)) {
    pushSize('test', 'testMaxLines', 'test lines', limits.testMaxLines, 'lines', 'baseLines');
  } else if (SOURCE_EXT_PATTERN.test(file.path) && !DECL_FILE_PATTERN.test(file.path)) {
    pushSize(
      'source',
      'sourceMaxLines',
      'source lines',
      limits.sourceMaxLines,
      'lines',
      'baseLines'
    );
  }
}

function checkFilenamePolicy(file, policy, violations) {
  if (file.status === 'modified' || policy.allowedPaths.has(file.path)) return;
  const segments = file.path.split('/').filter(Boolean);
  for (const segment of segments) {
    for (const rule of MATCHERS) {
      for (const match of segment.matchAll(rule.global)) {
        const matchedToken = match[1];
        if (policy.allowedWords.has(matchedToken.toLowerCase())) continue;
        const reason = `${rule.reason} is not allowed in new file names`;
        violations.push({
          category: 'filename',
          path: file.path,
          filePath: file.path,
          rule: rule.id,
          matchedToken,
          segment,
          reason,
          message: `${reason}: token "${matchedToken}" in segment "${segment}"`,
        });
      }
    }
  }
}

const RECORDS_INTAKE_PREFIX = 'internal/records/';

function checkRecordsIntakePolicy(file, policy, violations) {
  if (file.status === 'modified' || policy.allowedPaths.has(file.path)) return;
  if (!file.path.startsWith(RECORDS_INTAKE_PREFIX)) return;
  violations.push({
    category: 'records-policy',
    path: file.path,
    filePath: file.path,
    rule: 'noNewInternalRecords',
    reason:
      'new files under internal/records are not allowed in PRs without explicit allow-path review',
    message: `noNewInternalRecords: adding, copying, or renaming into internal/records/ is blocked (keep one-off debug logs in PR comments or CI artifacts; place current rules in spec/ or internal/governance/); --allow-path is only for reviewed ADR exceptions`,
  });
}

export function evaluateChanges(options = {}) {
  assertPlainObject(options, 'options');
  const { files, limits: rawLimits, filenamePolicy } = options;
  if (!Array.isArray(files)) throw new Error('files must be an array');
  files.forEach(validateFile);
  const limits = resolveLimits(rawLimits);
  const policy = resolvePolicy(filenamePolicy);
  const violations = [];
  const warnings = [];
  let generatedGrowthLines = 0;
  let checkedNewNames = 0;

  for (const file of files) {
    if (file.generated === true) {
      generatedGrowthLines += Math.max(0, file.lines - (file.baseLines ?? 0));
      if (file.lines > limits.generatedWarnLines) {
        warnings.push({
          category: 'generated',
          path: file.path,
          rule: 'generatedWarnLines',
          lines: file.lines,
          limit: limits.generatedWarnLines,
          message: `generated file has ${file.lines} lines exceeding warning threshold ${limits.generatedWarnLines} (non-blocking)`,
        });
      }
    }
    checkSizeBudget(file, limits, violations);
    if (file.status !== 'modified' && !policy.allowedPaths.has(file.path)) checkedNewNames += 1;
    checkFilenamePolicy(file, policy, violations);
    checkRecordsIntakePolicy(file, policy, violations);
  }

  if (generatedGrowthLines > limits.prGeneratedGrowthMaxLines) {
    violations.push({
      category: 'pr-generated-growth',
      path: '(pr generated aggregate)',
      rule: 'prGeneratedGrowthMaxLines',
      generatedGrowthLines,
      limit: limits.prGeneratedGrowthMaxLines,
      message: `aggregate generated growth ${generatedGrowthLines} lines exceeds budget ${limits.prGeneratedGrowthMaxLines}`,
    });
  }

  violations.sort(compareViolations);
  warnings.sort(compareViolations);
  const categoryCounts = {
    source: 0,
    generated: 0,
    'pr-generated-growth': 0,
    test: 0,
    filename: 0,
    'records-policy': 0,
  };
  for (const violation of violations) categoryCounts[violation.category] += 1;
  return {
    ok: violations.length === 0,
    violationCount: violations.length,
    warningCount: warnings.length,
    categoryCounts,
    generatedGrowthLines,
    violations,
    warnings,
    summary: { checkedFiles: files.length, checkedNewNames, limitsUsed: limits },
  };
}

function countLines(text) {
  if (text.length === 0) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

export function isGeneratedContent(filePath, text) {
  const lowerPath = filePath.toLowerCase();
  const name = basename(lowerPath);
  if (
    lowerPath.includes('/generated/') ||
    lowerPath.startsWith('generated/') ||
    name.includes('.generated.') ||
    name.includes('.gen.')
  )
    return true;
  const isJson = lowerPath.endsWith('.json');
  for (const rawLine of String(text).split('\n').slice(0, 10)) {
    if (isJson) {
      if (/"generated"\s*:\s*true\b/.test(rawLine) || /do not edit/i.test(rawLine)) return true;
      continue;
    }
    const line = rawLine.trim().toLowerCase();
    const isCommentLine =
      line.startsWith('//') ||
      line.startsWith('/*') ||
      line.startsWith('*') ||
      line.startsWith('#') ||
      line.startsWith('<!--');
    if (!isCommentLine) continue;
    if (
      line.includes('do not edit') ||
      line.includes('@generated') ||
      line.includes('auto-generated')
    )
      return true;
  }
  return false;
}

export function collectChangesFromGit({ baseRef, headRef = 'HEAD', cwd } = {}) {
  if (baseRef !== undefined && (typeof baseRef !== 'string' || baseRef.length === 0)) {
    throw new Error('baseRef must be a non-empty string when provided');
  }
  const targetBase = baseRef ?? (process.env.PR_TARGET_REF || 'origin/main');
  const runGit = (args, binary = false) =>
    execFileSync('git', args, {
      cwd,
      encoding: binary ? 'buffer' : 'utf8',
      maxBuffer: MAX_GIT_BUFFER,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const readBlob = (rev, filePath) => {
    try {
      return runGit(['show', `${rev}:${filePath}`], true);
    } catch {
      return null;
    }
  };

  const headSha = runGit(['rev-parse', '--verify', `${headRef}^{commit}`]).trim();
  const mergeBase = runGit(['merge-base', targetBase, headSha]).trim();
  const diffOut = runGit(['diff', '--name-status', '--diff-filter=ACMR', '-z', mergeBase, headSha]);
  const tokens = diffOut.split('\0');
  if (tokens[tokens.length - 1] === '') tokens.pop();

  const records = [];
  for (let index = 0; index < tokens.length; ) {
    const code = tokens[index][0];
    index += 1;
    let oldPath, path, status;
    if (code === 'R' || code === 'C') {
      oldPath = tokens[index];
      path = tokens[index + 1];
      index += 2;
      status = code === 'R' ? 'renamed' : 'copied';
    } else if (code === 'A' || code === 'M') {
      path = tokens[index];
      index += 1;
      status = code === 'A' ? 'added' : 'modified';
    } else {
      throw new Error(`unexpected git name-status token: ${code}`);
    }
    if (!path) throw new Error(`git diff reported missing path for status ${code}`);
    const current = readBlob(headSha, path);
    if (current === null) continue; // skip non-blob entries such as submodule gitlinks
    const baseBlob = status === 'added' ? null : readBlob(mergeBase, oldPath ?? path);
    const text = current.toString('utf8');
    const extra = oldPath !== undefined ? { oldPath } : {};
    const record = {
      path,
      ...extra,
      status,
      lines: countLines(text),
      bytes: current.byteLength,
      generated: isGeneratedContent(path, text),
    };
    if (baseBlob !== null) {
      record.baseLines = countLines(baseBlob.toString('utf8'));
      record.baseBytes = baseBlob.byteLength;
    }
    records.push(record);
  }
  return records;
}

const USAGE = `Usage: node scripts/analysis/check-change-budgets.mjs [options]
  --base <ref>          target ref for merge-base (default: PR_TARGET_REF env or origin/main)
  --files-json <path>   read a JSON array of file records (mutually exclusive with --base)
  --limits <json>       inline JSON partial override of DEFAULT_LIMITS (excludes --limits-file)
  --limits-file <path>  JSON file partial override of DEFAULT_LIMITS (excludes --limits)
  --allow-word <word>   exempt exact filename token (case-insensitive; repeatable)
  --allow-path <path>   exempt exact repo-relative path from filename rules (repeatable)
  --report <path>       atomically write JSON report (temp file + rename in target directory)
  --report-only         report violations but exit 0 (usage/input errors still exit 64)
  --size-mode <mode>    enforce (default: size and filename violations fail) or report
                        (size budgets only reported; filename rules still fail)
  Warnings              generated files above limits.generatedWarnLines report warnings only
  --help                print this help and exit 0
Exit codes: 0 when clean (or --report-only), 1 on budget/filename violations, 64 on usage/input errors.`;

function parseArgs(argv) {
  const opts = {
    base: undefined,
    filesJson: undefined,
    limitsJson: undefined,
    limitsFile: undefined,
    report: undefined,
    allowedWords: [],
    allowedPaths: [],
    reportOnly: false,
    sizeMode: 'enforce',
    help: false,
  };
  const valueFlags = new Map([
    ['--base', 'base'],
    ['--files-json', 'filesJson'],
    ['--limits', 'limitsJson'],
    ['--limits-file', 'limitsFile'],
    ['--report', 'report'],
    ['--size-mode', 'sizeMode'],
  ]);
  const seenFlags = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help') return { ...opts, help: true };
    if (arg === '--report-only') {
      opts.reportOnly = true;
      continue;
    }
    if (arg === '--allow-word' || arg === '--allow-path') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--'))
        throw new UsageError(`${arg} requires a value`);
      opts[arg === '--allow-word' ? 'allowedWords' : 'allowedPaths'].push(value);
      index += 1;
      continue;
    }
    const key = valueFlags.get(arg);
    if (!key) throw new UsageError(`unknown argument: ${arg}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--'))
      throw new UsageError(`${arg} requires a value`);
    if (seenFlags.has(key)) throw new UsageError(`${arg} must not be repeated`);
    seenFlags.add(key);
    opts[key] = value;
    index += 1;
  }
  if (opts.sizeMode !== 'enforce' && opts.sizeMode !== 'report')
    throw new UsageError(`--size-mode must be enforce or report, got: ${opts.sizeMode}`);
  if (opts.base !== undefined && opts.filesJson !== undefined) {
    throw new UsageError('--base and --files-json are mutually exclusive');
  }
  if (opts.limitsJson !== undefined && opts.limitsFile !== undefined) {
    throw new UsageError('--limits and --limits-file are mutually exclusive');
  }
  if (opts.base !== undefined && opts.base.length === 0)
    throw new UsageError('--base must not be empty');
  return opts;
}

function parseJson(text, label) {
  try {
    return JSON.parse(text);
  } catch {
    throw new UsageError(`${label} contains invalid JSON`);
  }
}

function writeReportAtomic(filePath, result) {
  const target = resolve(filePath);
  mkdirSync(dirname(target), { recursive: true });
  const tempPath = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`);
  try {
    writeFileSync(tempPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    renameSync(tempPath, target);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function main(argv) {
  try {
    const opts = parseArgs(argv);
    if (opts.help) {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    }
    let rawLimits;
    if (opts.limitsJson !== undefined) rawLimits = parseJson(opts.limitsJson, '--limits');
    if (opts.limitsFile !== undefined) {
      let text;
      try {
        text = readFileSync(opts.limitsFile, 'utf8');
      } catch {
        throw new UsageError(`cannot read --limits-file: ${opts.limitsFile}`);
      }
      rawLimits = parseJson(text, '--limits-file');
    }
    const limits = resolveLimits(rawLimits);
    const filenamePolicy = { allowedWords: opts.allowedWords, allowedPaths: opts.allowedPaths };
    resolvePolicy(filenamePolicy);

    let files;
    if (opts.filesJson !== undefined) {
      let text;
      try {
        text = readFileSync(opts.filesJson, 'utf8');
      } catch {
        throw new UsageError(`cannot read --files-json: ${opts.filesJson}`);
      }
      files = parseJson(text, '--files-json');
    } else {
      files = collectChangesFromGit({ baseRef: opts.base });
    }

    const result = evaluateChanges({ files, limits, filenamePolicy });
    if (opts.report !== undefined) writeReportAtomic(opts.report, result);
    const c = result.categoryCounts;
    const lines = result.violations.map((v) => `[${v.category}] ${v.path}: ${v.message}`);
    for (const w of result.warnings) lines.push(`[warn:${w.category}] ${w.path}: ${w.message}`);
    lines.push(
      `[check-change-budgets] ok=${result.ok} violations=${result.violationCount} ` +
        `source=${c.source} generated=${c.generated} ` +
        `pr-generated-growth=${c['pr-generated-growth']} test=${c.test} filename=${c.filename} records-policy=${c['records-policy'] ?? 0} ` +
        `generatedGrowthLines=${result.generatedGrowthLines} warnings=${result.warningCount} ` +
        `checkedFiles=${result.summary.checkedFiles} checkedNewNames=${result.summary.checkedNewNames}`
    );
    process.stdout.write(`${lines.join('\n')}\n`);
    const effectiveOk =
      opts.sizeMode === 'report'
        ? result.categoryCounts.filename === 0 &&
          (result.categoryCounts['records-policy'] ?? 0) === 0
        : result.ok;
    return effectiveOk || opts.reportOnly ? 0 : 1;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[check-change-budgets] error: ${detail}\n`);
    return 64;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
