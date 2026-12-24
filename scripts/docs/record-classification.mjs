#!/usr/bin/env node
// Record classification and placement gate (tidy-up plan section 19).
// Verifies every tracked file under internal/records/ is classified in
// internal/governance/record-classification.json with consistent status,
// disposition, promotion targets, and translation pair parity.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { classifyDocumentPath } from './internal-doc-policy.mjs';

export const REGISTRY_SCHEMA_VERSION = 1;
export const REGISTRY_REL = 'internal/governance/record-classification.json';
export const RECORDS_PREFIX = 'internal/records/';

export const RECORD_CATEGORIES = Object.freeze([
  'current-rule',
  'completed-decision',
  'historical-experiment',
  'deprecated-system',
  'release-evidence',
  'temporary-debug-log',
  'active-record',
  'index',
]);

export const RECORD_STATUSES = Object.freeze([
  'active',
  'archived',
  'superseded',
  'HISTORICAL',
  'INDEX',
]);

export const RECORD_DISPOSITIONS = Object.freeze([
  'keep-active',
  'promote',
  'archive',
  'historical',
  'index',
  'deleted',
]);

export const RULE_IDS = Object.freeze({
  registrySchema: 'record-registry-schema',
  missingEntry: 'record-missing-entry',
  staleEntry: 'record-stale-entry',
  invalidFields: 'record-invalid-fields',
  categoryStatusMismatch: 'record-category-status-mismatch',
  frontmatterMismatch: 'record-frontmatter-mismatch',
  promotionTargetMissing: 'record-promotion-target-missing',
  pairMismatch: 'record-pair-mismatch',
  historicalClassLeak: 'record-document-class-leak',
  deletedStillPresent: 'record-deleted-still-present',
});

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

export function readFrontmatterInfo(text) {
  if (typeof text !== 'string' || !text.startsWith('---\n')) {
    return { hasFrontmatter: false, status: null };
  }
  const end = text.indexOf('\n---', 4);
  if (end === -1) return { hasFrontmatter: false, status: null };
  const block = text.slice(4, end);
  const m = /^status:\s*['"]?([^'"\n]+?)['"]?\s*$/m.exec(block);
  return { hasFrontmatter: true, status: m ? m[1].trim() : null };
}

function recordDateFromName(relPath) {
  const m = /^(20\d\d-\d\d-\d\d)-/.exec(basename(relPath));
  return m ? m[1] : null;
}

export function evaluateRecordClassification({ recordPaths, trackedPaths, registry, readText }) {
  const violations = [];
  const byRule = {};
  const add = (rule, target, message) => {
    byRule[rule] = (byRule[rule] ?? 0) + 1;
    violations.push({ rule, target, message });
  };

  if (
    !registry ||
    registry.schemaVersion !== REGISTRY_SCHEMA_VERSION ||
    !Array.isArray(registry.entries) ||
    !Array.isArray(registry.deletedRecords)
  ) {
    add(
      RULE_IDS.registrySchema,
      REGISTRY_REL,
      'registry must have schemaVersion 1, entries array, and deletedRecords array'
    );
    return { ok: false, violationCount: violations.length, byRule, violations };
  }

  const recordSet = new Set(recordPaths);
  const trackedSet = new Set(trackedPaths);
  const entriesByPath = new Map();

  for (const e of registry.entries) {
    if (!e || !isNonEmptyString(e.path) || !e.path.startsWith(RECORDS_PREFIX)) {
      add(
        RULE_IDS.invalidFields,
        e?.path ?? '<missing>',
        'entry path must be inside internal/records/'
      );
      continue;
    }
    if (entriesByPath.has(e.path)) {
      add(RULE_IDS.staleEntry, e.path, 'duplicate registry entry path');
      continue;
    }
    entriesByPath.set(e.path, e);
    if (!recordSet.has(e.path)) {
      add(
        RULE_IDS.staleEntry,
        e.path,
        'registry entry refers to a file not currently tracked in internal/records/'
      );
    }
  }

  for (const p of [...recordSet].sort()) {
    if (!entriesByPath.has(p)) {
      add(
        RULE_IDS.missingEntry,
        p,
        'tracked file in internal/records/ has no classification registry entry'
      );
    }
  }

  for (const d of registry.deletedRecords) {
    const p = d?.path;
    if (!isNonEmptyString(p) || !p.startsWith(RECORDS_PREFIX)) {
      add(
        RULE_IDS.invalidFields,
        p ?? '<missing>',
        'deletedRecords entry path must be inside internal/records/'
      );
      continue;
    }
    if (recordSet.has(p) || trackedSet.has(p)) {
      add(
        RULE_IDS.deletedStillPresent,
        p,
        'path marked deleted in registry is still present in repository'
      );
    }
    if (
      d.category !== 'temporary-debug-log' ||
      d.disposition !== 'deleted' ||
      !isNonEmptyString(d.reason) ||
      d.reason.trim().length < 16
    ) {
      add(
        RULE_IDS.invalidFields,
        p,
        'deletedRecords tombstone requires category temporary-debug-log, disposition deleted, and reason >=16 chars'
      );
    }
  }

  const byCategory = {};
  for (const [p, e] of entriesByPath) {
    byCategory[e.category] = (byCategory[e.category] ?? 0) + 1;
    const labelOk =
      RECORD_CATEGORIES.includes(e.category) &&
      RECORD_STATUSES.includes(e.status) &&
      RECORD_DISPOSITIONS.includes(e.disposition);
    if (!labelOk) {
      add(
        RULE_IDS.invalidFields,
        p,
        `category=${e.category} status=${e.status} disposition=${e.disposition} must be from allowed vocabularies`
      );
      continue;
    }

    if (e.category === 'index') {
      if (p !== `${RECORDS_PREFIX}README.md` || e.status !== 'INDEX' || e.disposition !== 'index') {
        add(
          RULE_IDS.categoryStatusMismatch,
          p,
          'index category and INDEX status are only for internal/records/README.md with disposition index'
        );
      }
      continue;
    }

    if (p.endsWith('.md')) {
      if (classifyDocumentPath(p) !== 'historical-record') {
        add(
          RULE_IDS.historicalClassLeak,
          p,
          'historical record Markdown file must classify as historical-record in classifyDocumentPath'
        );
      }
      const fm = readFrontmatterInfo(readText(p));
      if (fm.hasFrontmatter) {
        if (fm.status !== e.status) {
          add(
            RULE_IDS.frontmatterMismatch,
            p,
            `frontmatter status '${fm.status}' differs from registry status '${e.status}'`
          );
        }
      } else {
        const dt = recordDateFromName(p);
        if (dt && dt >= '2026-11-27') {
          add(
            RULE_IDS.frontmatterMismatch,
            p,
            `record dated ${dt} on/after cutoff must carry YAML frontmatter`
          );
        }
      }
    }

    if (e.category === 'active-record') {
      if (e.status !== 'active' || e.disposition !== 'keep-active') {
        add(
          RULE_IDS.categoryStatusMismatch,
          p,
          'active-record requires status active and disposition keep-active'
        );
      }
    } else if (e.category === 'current-rule') {
      if (e.disposition !== 'promote' || !['superseded', 'HISTORICAL'].includes(e.status)) {
        add(
          RULE_IDS.categoryStatusMismatch,
          p,
          'current-rule requires disposition promote and status superseded or HISTORICAL'
        );
      }
      const target = e.promotedTo;
      if (
        !isNonEmptyString(target) ||
        (!target.startsWith('spec/') && !target.startsWith('internal/governance/')) ||
        !trackedSet.has(target)
      ) {
        add(
          RULE_IDS.promotionTargetMissing,
          p,
          `promotedTo must be an existing formal rule file under spec/ or internal/governance/, got '${target ?? ''}'`
        );
      }
      if (!isNonEmptyString(e.note) || e.note.trim().length < 12) {
        add(
          RULE_IDS.invalidFields,
          p,
          'current-rule entry requires note (>=12 chars) describing the promoted rule'
        );
      }
    } else if (e.category === 'deprecated-system') {
      if (
        e.status !== 'HISTORICAL' ||
        (e.disposition !== 'historical' && e.disposition !== 'archive')
      ) {
        add(
          RULE_IDS.categoryStatusMismatch,
          p,
          'deprecated-system requires status HISTORICAL and disposition historical or archive'
        );
      }
    } else if (
      e.category === 'completed-decision' ||
      e.category === 'historical-experiment' ||
      e.category === 'release-evidence' ||
      e.category === 'temporary-debug-log'
    ) {
      if (e.status !== 'archived' || e.disposition !== 'archive') {
        add(
          RULE_IDS.categoryStatusMismatch,
          p,
          `${e.category} requires status archived and disposition archive`
        );
      }
    }

    if (e.pairedWith !== undefined) {
      const other = entriesByPath.get(e.pairedWith);
      if (!other || other.pairedWith !== p) {
        add(RULE_IDS.pairMismatch, p, `pairedWith '${e.pairedWith}' missing or not reciprocal`);
      } else if (
        other.category !== e.category ||
        other.status !== e.status ||
        other.disposition !== e.disposition
      ) {
        add(
          RULE_IDS.pairMismatch,
          p,
          'translation pair entries must share category, status, and disposition'
        );
      }
    }
  }

  return {
    ok: violations.length === 0,
    violationCount: violations.length,
    recordFileCount: recordSet.size,
    entryCount: registry.entries.length,
    deletedTombstoneCount: registry.deletedRecords.length,
    byCategory,
    byRule,
    violations,
  };
}

export function collectRecordWorkspaceInputs(rootDir) {
  const out = execFileSync('git', ['ls-files', '-z'], {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const trackedPaths = out.split('\0').filter(Boolean);
  const recordPaths = trackedPaths.filter((p) => p.startsWith(RECORDS_PREFIX));
  const registryPath = join(rootDir, REGISTRY_REL);
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  return {
    recordPaths,
    trackedPaths,
    registry,
    readText: (rel) => readFileSync(join(rootDir, rel), 'utf8'),
  };
}

function parseArgs(argv) {
  const opts = { root: undefined, json: undefined, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help') {
      opts.help = true;
    } else if (a === '--root' || a === '--json') {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) throw new Error(`${a} requires a value`);
      const k = a.slice(2);
      if (opts[k] !== undefined) throw new Error(`${a} must not be repeated`);
      opts[k] = v;
      i += 1;
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return opts;
}

function main(argv) {
  try {
    const opts = parseArgs(argv);
    if (opts.help) {
      process.stdout.write(
        'Usage: node scripts/docs/record-classification.mjs [--root <dir>] [--json <path>]\n'
      );
      return 0;
    }
    const scriptRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const rootDir = opts.root ? resolve(opts.root) : scriptRoot;
    const result = evaluateRecordClassification(collectRecordWorkspaceInputs(rootDir));
    if (opts.json) {
      const abs = resolve(opts.json);
      mkdirSync(dirname(abs), { recursive: true });
      const tmp = `${abs}.${process.pid}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
      renameSync(tmp, abs);
    }
    for (const v of result.violations) {
      process.stderr.write(`[${v.rule}] ${v.target}: ${v.message}\n`);
    }
    process.stdout.write(
      `[record-classification] ok=${result.ok} files=${result.recordFileCount ?? 0} entries=${result.entryCount ?? 0} tombstones=${result.deletedTombstoneCount ?? 0} violations=${result.violationCount}\n`
    );
    return result.ok ? 0 : 1;
  } catch (err) {
    process.stderr.write(
      `[record-classification] error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    return 64;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
