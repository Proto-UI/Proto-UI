#!/usr/bin/env node
// Generated artifact and fixture metadata gate (tidy-up plan items 29 and 30).
// Registry: internal/governance/artifact-metadata.json.
// Precedence: exact `paths` match first, then longest `pathPrefixes` match; ties fail closed.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, extname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { isGeneratedContent } from '../analysis/check-change-budgets.mjs';

export const REGISTRY_SCHEMA_VERSION = 1;
export const GOLDEN_BASELINE_PREFIX = 'packages/compiler/test/golden/baseline/';
export const PRODUCT_LAYERS = Object.freeze([
  'compiler',
  'spec',
  'runtime',
  'adapter',
  'prototypes',
  'docs-site',
  'native-gpui',
  'governance-tooling',
  'release-tooling',
  'benchmarks',
]);
export const CHECK_KINDS = Object.freeze(['freshness', 'invariant-test', 'toolchain-locked']);

export const RULE_IDS = Object.freeze({
  registrySchema: 'registry-schema',
  duplicateRuleId: 'duplicate-rule-id',
  ruleFields: 'rule-fields-invalid',
  invalidProductLayer: 'invalid-product-layer',
  ambiguousMatch: 'ambiguous-rule-match',
  unclassifiedGenerated: 'unclassified-generated',
  unclassifiedFixture: 'unclassified-fixture',
  unusedRule: 'unused-rule',
  missingExplicitPath: 'missing-explicit-path',
  manualEditAllowed: 'generated-manual-edit-allowed',
  committedMismatch: 'generated-committed-mismatch',
  nonGeneratedInPrefix: 'non-generated-in-generated-prefix',
  unignoredUncommitted: 'uncommitted-artifact-not-ignored',
  commandTargetMissing: 'command-target-missing',
  permanentDeletable: 'permanent-contract-marked-deletable',
  deletableButReferenced: 'deletable-fixture-referenced',
});

const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.gz',
  '.zip',
  '.pdf',
  '.wasm',
  '.mp4',
  '.webm',
]);
const CODE_EXTS = new Set(['.ts', '.tsx', '.mts', '.cts', '.mjs', '.cjs', '.js']);
const OUTPUT_FLAGS = new Set(['--out', '--out-dir', '-o', '--output']);

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

export function isFixtureFile(relPath) {
  const name = basename(relPath);
  if (name === 'package.json' || /\.(test|spec)\.[^.]+$/.test(name)) return false;
  const lower = `/${relPath.toLowerCase()}`;
  if (lower.includes('/fixtures/') || lower.includes('/__fixtures__/')) return true;
  if (relPath.startsWith(GOLDEN_BASELINE_PREFIX)) return true;
  return (
    name.toLowerCase().includes('fixture') &&
    !name.startsWith('generate-') &&
    !relPath.startsWith('internal/governance/') &&
    !relPath.startsWith('.github/') &&
    !name.endsWith('.md')
  );
}

function cleanRelPath(p) {
  return p
    .replace(/^\.\//, '')
    .replace(/[\\/]+$/, '')
    .split('#')[0];
}

export function selectRuleForPath(rules, relPath) {
  let best = -1;
  let winners = [];
  for (const rule of rules) {
    if (Array.isArray(rule.excludePaths) && rule.excludePaths.includes(relPath)) continue;
    let spec = -1;
    if (Array.isArray(rule.paths) && rule.paths.includes(relPath)) {
      spec = 1_000_000 + relPath.length;
    } else if (Array.isArray(rule.pathPrefixes)) {
      for (const prefix of rule.pathPrefixes) {
        if (relPath.startsWith(prefix) && prefix.length > spec) spec = prefix.length;
      }
    }
    if (spec > best) {
      best = spec;
      winners = [rule];
    } else if (spec === best && spec >= 0) {
      winners.push(rule);
    }
  }
  if (winners.length === 0) return null;
  if (winners.length > 1) return { ambiguous: true, rules: winners };
  return { rule: winners[0], specificity: best };
}

function validateSelector(rule, kind, add) {
  const prefixes = rule.pathPrefixes === undefined ? [] : rule.pathPrefixes;
  const paths = rule.paths === undefined ? [] : rule.paths;
  const excluded = rule.excludePaths === undefined ? [] : rule.excludePaths;
  if (
    !Array.isArray(excluded) ||
    !excluded.every(
      (p) => isNonEmptyString(p) && !p.startsWith('/') && !p.split('/').includes('..')
    )
  ) {
    add(
      RULE_IDS.ruleFields,
      rule.id ?? kind,
      'excludePaths must be an array of clean relative paths'
    );
    return false;
  }
  if (
    !Array.isArray(prefixes) ||
    !prefixes.every(
      (p) => isNonEmptyString(p) && !p.startsWith('/') && !p.split('/').includes('..')
    ) ||
    !Array.isArray(paths) ||
    !paths.every(
      (p) => isNonEmptyString(p) && !p.startsWith('/') && !p.split('/').includes('..')
    ) ||
    (prefixes.length === 0 && paths.length === 0)
  ) {
    add(RULE_IDS.ruleFields, rule.id ?? kind, 'selector requires clean pathPrefixes and/or paths');
    return false;
  }
  if (kind === 'generated' && rule.committed === false && paths.length === 0) {
    add(RULE_IDS.ruleFields, rule.id, 'uncommitted generated rules must list exact paths');
    return false;
  }
  return true;
}

function collectExistingPaths(trackedFiles) {
  const out = new Set();
  for (const f of trackedFiles) {
    out.add(f);
    for (let i = f.indexOf('/'); i !== -1; i = f.indexOf('/', i + 1)) {
      out.add(f.slice(0, i));
    }
  }
  return out;
}

function checkCommandText(text, fieldLabel, owner, existingPaths, scriptNames, add) {
  if (!isNonEmptyString(text)) return;
  const trimmed = text.trim();
  if (/^(true|exit\s+0|echo(\s+.*)?)$/.test(trimmed)) {
    add(RULE_IDS.commandTargetMissing, owner, `${fieldLabel} is a placeholder command: ${trimmed}`);
    return;
  }
  const rawTokens = trimmed.split(/\s+/);
  const tokens = rawTokens.map((t) => t.replace(/^["'`]+|["'`,;]+$/g, '')).filter(Boolean);
  let anchors = tokens[0] === 'cargo' ? 1 : 0;
  const pi = tokens.findIndex((t) => t === 'pnpm' || t.startsWith('pnpm@'));
  if (pi >= 0) {
    let j = pi + 1;
    while (j < tokens.length) {
      const t = tokens[j];
      if (t === '-s' || t === '--silent') {
        j += 1;
        continue;
      }
      if (['--filter', '-C', '--dir', '--cwd'].includes(t)) {
        j += 2;
        continue;
      }
      if (t.startsWith('--filter=') || t.startsWith('--dir=')) {
        j += 1;
        continue;
      }
      break;
    }
    if (tokens[j] === 'run' || tokens[j] === 'run-script') {
      const s = tokens[j + 1];
      if (!s || !scriptNames.has(s)) {
        add(
          RULE_IDS.commandTargetMissing,
          owner,
          `${fieldLabel} references unknown package script '${s ?? ''}'`
        );
      } else {
        anchors += 1;
      }
    } else if (tokens[j] && scriptNames.has(tokens[j])) {
      anchors += 1;
    }
  }
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.startsWith('-') || tok.includes('://') || tok.startsWith('/')) continue;
    if (!tok.includes('/')) continue;
    const clean = cleanRelPath(tok);
    if (!clean || clean.includes('node_modules')) continue;
    if (existingPaths.has(clean)) {
      anchors += 1;
    } else if (OUTPUT_FLAGS.has(tokens[i - 1]) && existingPaths.has(dirname(clean))) {
      anchors += 1;
    } else {
      add(
        RULE_IDS.commandTargetMissing,
        owner,
        `${fieldLabel} references missing repository path '${clean}'`
      );
    }
  }
  if (anchors === 0) {
    add(
      RULE_IDS.commandTargetMissing,
      owner,
      `${fieldLabel} has no verifiable repository script, path, or toolchain anchor`
    );
  }
}

function validateGeneratedRule(rule, existingPaths, scriptNames, add) {
  const id = rule?.id ?? '<missing-id>';
  if (!isNonEmptyString(rule?.id) || !validateSelector(rule, 'generated', add)) return;
  const okFields =
    isNonEmptyString(rule.command) &&
    Array.isArray(rule.inputs) &&
    rule.inputs.length > 0 &&
    rule.inputs.every(isNonEmptyString) &&
    isNonEmptyString(rule.version) &&
    typeof rule.committed === 'boolean' &&
    typeof rule.manualEdit === 'boolean' &&
    isNonEmptyString(rule.checkCommand) &&
    CHECK_KINDS.includes(rule.checkKind);
  if (!okFields) {
    add(
      RULE_IDS.ruleFields,
      id,
      'generated rule requires command, non-empty inputs array, version, boolean committed/manualEdit, checkCommand, and valid checkKind'
    );
    return;
  }
  if (rule.manualEdit !== false) {
    add(RULE_IDS.manualEditAllowed, id, 'generated artifacts must declare manualEdit: false');
  }
  checkCommandText(rule.command, 'command', id, existingPaths, scriptNames, add);
  checkCommandText(rule.checkCommand, 'checkCommand', id, existingPaths, scriptNames, add);
}

function validateFixtureRule(rule, add) {
  const id = rule?.id ?? '<missing-id>';
  if (!isNonEmptyString(rule?.id) || !validateSelector(rule, 'fixture', add)) return;
  const okFields =
    isNonEmptyString(rule.behavior) &&
    rule.behavior.trim().length >= 16 &&
    typeof rule.permanentContract === 'boolean' &&
    typeof rule.deletable === 'boolean' &&
    typeof rule.requiresBrowser === 'boolean' &&
    typeof rule.generatorInput === 'boolean';
  if (!okFields) {
    add(
      RULE_IDS.ruleFields,
      id,
      'fixture rule requires behavior (>=16 chars) and boolean permanentContract/deletable/requiresBrowser/generatorInput'
    );
    return;
  }
  if (!PRODUCT_LAYERS.includes(rule.productLayer)) {
    add(
      RULE_IDS.invalidProductLayer,
      id,
      `productLayer must be one of: ${PRODUCT_LAYERS.join(', ')}`
    );
  }
  if (rule.permanentContract === true && rule.deletable === true) {
    add(
      RULE_IDS.permanentDeletable,
      id,
      'permanent contract fixture cannot declare deletable: true'
    );
  }
}

export function evaluateArtifactMetadata({
  trackedFiles,
  readText,
  registry,
  ignoredPaths = [],
  scriptNames = [],
}) {
  const violations = [];
  const byRule = {};
  const add = (rule, target, message) => {
    byRule[rule] = (byRule[rule] ?? 0) + 1;
    violations.push({ rule, target, message });
  };

  if (
    !registry ||
    registry.schemaVersion !== REGISTRY_SCHEMA_VERSION ||
    !Array.isArray(registry.generatedRules) ||
    !Array.isArray(registry.fixtureRules)
  ) {
    add(
      RULE_IDS.registrySchema,
      'registry',
      'registry must declare schemaVersion 1 and generatedRules/fixtureRules arrays'
    );
    return { ok: false, violationCount: violations.length, byRule, violations };
  }

  const trackedSet = new Set(trackedFiles);
  const ignoredSet = new Set(ignoredPaths);
  const scriptsSet = new Set(scriptNames);
  const existingPaths = collectExistingPaths(trackedFiles);
  const textCache = new Map();
  const textOf = (rel) => {
    if (!textCache.has(rel)) {
      textCache.set(
        rel,
        BINARY_EXTS.has(extname(rel).toLowerCase()) ? '' : String(readText(rel) ?? '')
      );
    }
    return textCache.get(rel);
  };

  for (const [kind, rules] of [
    ['generated', registry.generatedRules],
    ['fixture', registry.fixtureRules],
  ]) {
    const seen = new Set();
    for (const r of rules) {
      if (!isNonEmptyString(r?.id)) {
        add(RULE_IDS.ruleFields, kind, 'every rule needs a non-empty string id');
      } else if (seen.has(r.id)) {
        add(RULE_IDS.duplicateRuleId, r.id, 'duplicate rule id');
      }
      seen.add(r?.id);
    }
  }
  for (const r of registry.generatedRules) {
    validateGeneratedRule(r, existingPaths, scriptsSet, add);
  }
  for (const r of registry.fixtureRules) {
    validateFixtureRule(r, add);
  }

  // Generated file discovery and coverage.
  const generatedCandidates = new Set();
  for (const f of trackedFiles) {
    if (isGeneratedContent(f, textOf(f))) generatedCandidates.add(f);
  }
  const usedGenRules = new Set();
  const assignedGen = new Map(registry.generatedRules.map((r) => [r.id, new Set()]));
  for (const rule of registry.generatedRules) {
    const paths = rule.paths ?? [];
    if (rule.committed === true) {
      for (const p of paths) {
        if (!trackedSet.has(p)) {
          add(
            RULE_IDS.committedMismatch,
            rule.id,
            `committed generated path is not tracked in git: ${p}`
          );
        } else {
          generatedCandidates.add(p);
        }
      }
      const excluded = new Set(rule.excludePaths ?? []);
      for (const prefix of rule.pathPrefixes ?? []) {
        for (const f of trackedFiles) {
          if (
            f.startsWith(prefix) &&
            !excluded.has(f) &&
            !isGeneratedContent(f, textOf(f)) &&
            !paths.includes(f)
          ) {
            add(
              RULE_IDS.nonGeneratedInPrefix,
              rule.id,
              `pathPrefixes entry '${prefix}' also matches non-generated file ${f}`
            );
          }
        }
      }
    } else if (rule.committed === false) {
      for (const p of paths) {
        if (trackedSet.has(p)) {
          add(
            RULE_IDS.committedMismatch,
            rule.id,
            `uncommitted generated path is tracked in git: ${p}`
          );
        }
        if (!ignoredSet.has(p)) {
          add(
            RULE_IDS.unignoredUncommitted,
            rule.id,
            `uncommitted generated path is not ignored by .gitignore: ${p}`
          );
        }
        usedGenRules.add(rule.id);
      }
    }
  }

  for (const f of [...generatedCandidates].sort()) {
    const m = selectRuleForPath(registry.generatedRules, f);
    if (!m) {
      add(
        RULE_IDS.unclassifiedGenerated,
        f,
        'generated file is not covered by any generatedRules entry'
      );
      continue;
    }
    if (m.ambiguous) {
      add(
        RULE_IDS.ambiguousMatch,
        f,
        `matched equally specific rules: ${m.rules.map((r) => r.id).join(', ')}`
      );
      continue;
    }
    usedGenRules.add(m.rule.id);
    assignedGen.get(m.rule.id)?.add(f);
    if (m.rule.committed !== true) {
      add(
        RULE_IDS.committedMismatch,
        f,
        `tracked generated file matched uncommitted rule ${m.rule.id}`
      );
    }
  }
  for (const rule of registry.generatedRules) {
    if (!usedGenRules.has(rule.id)) {
      add(
        RULE_IDS.unusedRule,
        rule.id,
        'generated rule matches zero files and zero explicit paths'
      );
    }
  }

  // Fixture coverage.
  const fixtureFiles = trackedFiles.filter(isFixtureFile).sort();
  const fixtureSet = new Set(fixtureFiles);
  const usedFixRules = new Set();
  const assignedFix = new Map(registry.fixtureRules.map((r) => [r.id, new Set()]));
  for (const rule of registry.fixtureRules) {
    for (const p of rule.paths ?? []) {
      if (!fixtureSet.has(p)) {
        add(
          RULE_IDS.missingExplicitPath,
          rule.id,
          `explicit fixture path is missing or not a fixture file: ${p}`
        );
      }
    }
  }
  for (const f of fixtureFiles) {
    const m = selectRuleForPath(registry.fixtureRules, f);
    if (!m) {
      add(RULE_IDS.unclassifiedFixture, f, 'fixture file is not covered by any fixtureRules entry');
      continue;
    }
    if (m.ambiguous) {
      add(
        RULE_IDS.ambiguousMatch,
        f,
        `matched equally specific fixture rules: ${m.rules.map((r) => r.id).join(', ')}`
      );
      continue;
    }
    usedFixRules.add(m.rule.id);
    assignedFix.get(m.rule.id)?.add(f);
  }
  for (const rule of registry.fixtureRules) {
    if (!usedFixRules.has(rule.id)) {
      add(RULE_IDS.unusedRule, rule.id, 'fixture rule matches zero fixture files');
    }
  }

  // Deletable fixtures must have zero non-fixture code references to their full basenames.
  const deletableBasenames = new Set();
  for (const rule of registry.fixtureRules) {
    if (rule.deletable !== true) continue;
    for (const f of assignedFix.get(rule.id) ?? []) {
      deletableBasenames.add(basename(f));
    }
  }
  if (deletableBasenames.size > 0) {
    const refsByBase = new Map([...deletableBasenames].map((b) => [b, []]));
    for (const f of trackedFiles) {
      if (!CODE_EXTS.has(extname(f)) || isFixtureFile(f)) continue;
      const text = textOf(f);
      for (const b of deletableBasenames) {
        if (text.includes(b)) refsByBase.get(b).push(f);
      }
    }
    for (const rule of registry.fixtureRules) {
      if (rule.deletable !== true) continue;
      for (const f of [...(assignedFix.get(rule.id) ?? [])].sort()) {
        const refs = refsByBase.get(basename(f)) ?? [];
        if (refs.length > 0) {
          add(
            RULE_IDS.deletableButReferenced,
            f,
            `declared deletable but referenced by non-fixture code: ${refs.slice(0, 3).join(', ')}`
          );
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    violationCount: violations.length,
    generated: {
      ruleCount: registry.generatedRules.length,
      detectedFileCount: generatedCandidates.size,
      committedRuleCount: registry.generatedRules.filter((r) => r.committed === true).length,
      uncommittedRuleCount: registry.generatedRules.filter((r) => r.committed === false).length,
    },
    fixtures: {
      ruleCount: registry.fixtureRules.length,
      fileCount: fixtureFiles.length,
      deletableFileCount: [...assignedFix.entries()]
        .filter(([id]) => registry.fixtureRules.find((r) => r.id === id)?.deletable === true)
        .reduce((n, [, s]) => n + s.size, 0),
      requiresBrowserFileCount: fixtureFiles.filter((f) => {
        const m = selectRuleForPath(registry.fixtureRules, f);
        return m && !m.ambiguous && m.rule.requiresBrowser === true;
      }).length,
    },
    byRule,
    violations,
  };
}

function collectScriptNames(rootDir) {
  const names = new Set();
  const addPkg = (p) => {
    if (!existsSync(p)) return;
    const pkg = JSON.parse(readFileSync(p, 'utf8'));
    for (const k of Object.keys(pkg.scripts ?? {})) names.add(k);
  };
  addPkg(join(rootDir, 'package.json'));
  for (const base of ['packages', 'apps']) {
    const bDir = join(rootDir, base);
    if (!existsSync(bDir)) continue;
    for (const first of readdirSync(bDir)) {
      if (first.startsWith('.') || first === 'node_modules') continue;
      const p1 = join(bDir, first);
      if (!statSync(p1).isDirectory()) continue;
      addPkg(join(p1, 'package.json'));
      for (const second of readdirSync(p1)) {
        if (second.startsWith('.') || second === 'node_modules') continue;
        const p2 = join(p1, second);
        if (statSync(p2).isDirectory()) addPkg(join(p2, 'package.json'));
      }
    }
  }
  return [...names];
}

function gitCheckIgnored(rootDir, relPaths) {
  if (relPaths.length === 0) return [];
  try {
    const out = execFileSync('git', ['check-ignore', '--stdin', '-z'], {
      cwd: rootDir,
      input: relPaths.join('\0') + '\0',
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return out.split('\0').filter(Boolean);
  } catch (err) {
    const out = typeof err?.stdout === 'string' ? err.stdout : '';
    return out.split('\0').filter(Boolean);
  }
}

export function collectArtifactWorkspaceInputs(
  rootDir,
  registryRel = 'internal/governance/artifact-metadata.json'
) {
  const trackedRaw = execFileSync('git', ['ls-files', '-z'], {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const trackedFiles = trackedRaw.split('\0').filter(Boolean);
  const registry = JSON.parse(readFileSync(join(rootDir, registryRel), 'utf8'));
  const uncommittedPaths = registry.generatedRules
    .filter((r) => r.committed === false)
    .flatMap((r) => r.paths ?? []);
  const ignoredPaths = gitCheckIgnored(rootDir, uncommittedPaths);
  const readText = (rel) => readFileSync(join(rootDir, rel), 'utf8');
  return {
    trackedFiles,
    readText,
    registry,
    ignoredPaths,
    scriptNames: collectScriptNames(rootDir),
  };
}

const USAGE = `Usage: node scripts/ci/artifact-metadata.mjs [options]
  --root <dir>        repository root (default: repository containing this script)
  --registry <rel>    registry path relative to root (default: internal/governance/artifact-metadata.json)
  --json <path>       write JSON report atomically to this path
  --help              show this help`;

function parseArgs(argv) {
  const opts = { root: undefined, registry: undefined, json: undefined, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help') {
      opts.help = true;
    } else if (a === '--root' || a === '--registry' || a === '--json') {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) throw new Error(`${a} requires a value`);
      const key = a.slice(2);
      if (opts[key] !== undefined) throw new Error(`${a} must not be repeated`);
      opts[key] = v;
      i += 1;
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return opts;
}

function writeJsonAtomic(path, payload) {
  const abs = resolve(path);
  mkdirSync(dirname(abs), { recursive: true });
  const tmp = join(dirname(abs), `.${basename(abs)}.${process.pid}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    renameSync(tmp, abs);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

function main(argv) {
  try {
    const opts = parseArgs(argv);
    if (opts.help) {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    }
    const scriptRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const rootDir = opts.root ? resolve(opts.root) : scriptRoot;
    const inputs = collectArtifactWorkspaceInputs(
      rootDir,
      opts.registry ?? 'internal/governance/artifact-metadata.json'
    );
    const result = evaluateArtifactMetadata(inputs);
    if (opts.json) writeJsonAtomic(opts.json, result);
    for (const v of result.violations) {
      process.stderr.write(`[${v.rule}] ${v.target}: ${v.message}\n`);
    }
    process.stdout.write(
      `[artifact-metadata] ok=${result.ok} generatedFiles=${result.generated?.detectedFileCount ?? 0} generatedRules=${result.generated?.ruleCount ?? 0} fixtureFiles=${result.fixtures?.fileCount ?? 0} fixtureRules=${result.fixtures?.ruleCount ?? 0} violations=${result.violationCount}\n`
    );
    return result.ok ? 0 : 1;
  } catch (err) {
    process.stderr.write(
      `[artifact-metadata] error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    return 64;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
