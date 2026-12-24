#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const TS_NOCHECK_ALLOWLIST = Object.freeze(new Map());

export const AGENT_TRACE_SKIP_FILES = Object.freeze(
  new Set([
    'scripts/docs/repo-hygiene.mjs',
    'scripts/docs/test/repo-hygiene.test.mjs',
    'scripts/docs/check-internal-docs.mjs',
    'scripts/docs/test/check-internal-docs.test.mjs',
  ])
);

const ROOT_PUBLIC_DOCS = Object.freeze(
  new Set(['README.md', 'README.zh-CN.md', 'CONTRIBUTING.md'])
);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.ico',
  '.avif',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.wasm',
  '.zip',
  '.gz',
  '.tar',
  '.tgz',
  '.xz',
  '.7z',
  '.bz2',
  '.pdf',
  '.mp4',
  '.webm',
  '.mov',
  '.mp3',
  '.wav',
  '.exe',
  '.bin',
  '.node',
  '.so',
  '.dylib',
  '.dll',
  '.deb',
  '.rpm',
  '.dmg',
  '.icns',
  '.sqlite',
  '.db',
]);

const TS_SOURCE_PATTERN = /^(?:packages|apps)\/.*\.(?:ts|tsx|mts|cts)$/;
const TS_SUPPRESSION_LINE_PATTERN = /^\s*(?:\/\/|\/\*)\s*@ts-(nocheck|ignore)\b/;
const TS_SUPPRESSION_FAST_PATTERN = /^\s*(?:\/\/|\/\*)\s*@ts-(?:nocheck|ignore)\b/m;

const CONTENT_DOCS_PREFIX = 'apps/www/src/content/docs/';
const TEST_FILE_PATTERN = /\.(?:test|spec)\.[^/]+$/;

const AGENT_TRACE_SCOPE_PATTERN = /^(?:packages|apps|docs|spec|scripts)\/|^[^/]+\.md$/;
const AGENT_TRACE_FAST_PATTERN = /\bAgent:\s*dot\b|\bModelTrace:/i;
const AGENT_TRACE_LINE_PATTERN = /\bAgent:\s*dot\b|\bModelTrace:/gi;

const PACKAGE_MD_PATTERN = /^packages\/.*\.md$/;
const CAMPAIGN_CODENAME_FAST_PATTERN = /\bFinf\b/i;
const CAMPAIGN_CODENAME_LINE_PATTERN = /\bFinf\b/gi;

const PACKAGE_MANIFEST_PATTERN = /^packages\/(?:[^/]+\/)+package\.json$/;
const USER_FACING_WEBSITE_DOC_PATTERN =
  /^apps\/www\/src\/content\/docs\/(?:en|zh-cn)\/(?:ui-libraries|specifications|start-here|reference|whitepaper|wiki)\/.*\.mdx?$/;
const INTERNAL_PATH_LEAK_FAST_PATTERN =
  /(?:^|[\s(`"'\[])(?:\.\.?\/)*internal\/(?:records|contracts|governance|fixtures|releases|baselines|compiler|coverage-matrices|website|agent-harness|agent)\b/;
const INTERNAL_PATH_LEAK_LINE_PATTERN =
  /(?:^|[\s(`"'\[])((?:\.\.?\/)*internal\/(?:records|contracts|governance|fixtures|releases|baselines|compiler|coverage-matrices|website|agent-harness|agent))\b/g;

function hasIgnoredSegment(file) {
  return file.includes('/dist/') || file.includes('/node_modules/');
}

function isBinaryFile(file) {
  const dot = file.lastIndexOf('.');
  if (dot === -1) return false;
  return BINARY_EXTENSIONS.has(file.slice(dot).toLowerCase());
}

export function listTrackedRepoFiles(root = DEFAULT_ROOT) {
  const out = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    }
  );
  return [...new Set(out.split('\0').filter(Boolean))].sort();
}

function scanTsSuppressionText(file, text, allowlist, seenAllowlist, errors) {
  if (!TS_SUPPRESSION_FAST_PATTERN.test(text)) return;
  const allowedKind = allowlist.get(file);
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const match = TS_SUPPRESSION_LINE_PATTERN.exec(lines[i]);
    if (!match) continue;
    const kind = match[1];
    if (allowedKind && kind === allowedKind) {
      seenAllowlist.add(file);
      continue;
    }
    errors.push(
      `${file}:${i + 1}: disallowed @ts-${kind} directive. Fix the underlying types instead of adding new @ts-nocheck/@ts-ignore suppressions.`
    );
  }
}

function appendStaleAllowlistErrors(allowlist, seenAllowlist, errors) {
  for (const [allowedFile, allowedKind] of allowlist.entries()) {
    if (!seenAllowlist.has(allowedFile)) {
      errors.push(
        `${allowedFile}: stale @ts-${allowedKind} allowlist entry — file is missing or no longer contains @ts-${allowedKind}; remove it from TS_NOCHECK_ALLOWLIST in scripts/docs/repo-hygiene.mjs.`
      );
    }
  }
}

function scanAgentTraceText(file, text, errors) {
  if (!AGENT_TRACE_FAST_PATTERN.test(text)) return;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const match of lines[i].matchAll(AGENT_TRACE_LINE_PATTERN)) {
      errors.push(
        `${file}:${i + 1}: leaked agent trace marker ("${match[0]}") outside internal/. Remove agent/model trace markers from tracked repository files.`
      );
    }
  }
}

function scanPublicDocCodenameText(file, text, errors) {
  if (!CAMPAIGN_CODENAME_FAST_PATTERN.test(text)) return;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const match of lines[i].matchAll(CAMPAIGN_CODENAME_LINE_PATTERN)) {
      errors.push(
        `${file}:${i + 1}: public documentation contains internal codename "${match[0]}". Replace with public-facing terminology.`
      );
    }
  }
}

function scanInternalPathLeakText(file, text, errors) {
  if (!INTERNAL_PATH_LEAK_FAST_PATTERN.test(text)) return;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const match of lines[i].matchAll(INTERNAL_PATH_LEAK_LINE_PATTERN)) {
      errors.push(
        `${file}:${i + 1}: user-facing public doc leaks repo-root internal path "${match[1]}". Link to a public doc or remove the internal reference.`
      );
    }
  }
}

function collectPublicPackageReadmes(files, readText) {
  const fileSet = new Set(files);
  const readmes = new Set();
  for (const file of files) {
    if (
      !PACKAGE_MANIFEST_PATTERN.test(file) ||
      hasIgnoredSegment(file) ||
      file.includes('/fixtures/')
    ) {
      continue;
    }
    const raw = readText(file);
    if (raw === null) continue;
    let pkg;
    try {
      pkg = JSON.parse(raw);
    } catch {
      continue;
    }
    if (pkg?.private === true) continue;
    const readme = path.posix.join(path.posix.dirname(file), 'README.md');
    if (fileSet.has(readme)) readmes.add(readme);
  }
  return readmes;
}

export function checkTsSuppressions({ files, readText, allowlist = TS_NOCHECK_ALLOWLIST }) {
  const errors = [];
  const seenAllowlist = new Set();
  let scanned = 0;

  for (const file of files) {
    if (!TS_SOURCE_PATTERN.test(file) || hasIgnoredSegment(file)) continue;
    const text = readText(file);
    if (text === null) continue;
    scanned += 1;
    scanTsSuppressionText(file, text, allowlist, seenAllowlist, errors);
  }

  appendStaleAllowlistErrors(allowlist, seenAllowlist, errors);
  return { errors, scanned };
}

export function checkContentDocsTests({ files }) {
  const errors = [];
  let scanned = 0;
  for (const file of files) {
    if (!file.startsWith(CONTENT_DOCS_PREFIX)) continue;
    scanned += 1;
    if (TEST_FILE_PATTERN.test(file)) {
      errors.push(
        `${file}: test file must not live inside ${CONTENT_DOCS_PREFIX} (Starlight content collection). Move it under apps/www/test/.`
      );
    }
  }
  return { errors, scanned };
}

export function checkAgentTraceLeaks({ files, readText, skipFiles = AGENT_TRACE_SKIP_FILES }) {
  const errors = [];
  let scanned = 0;
  for (const file of files) {
    if (!AGENT_TRACE_SCOPE_PATTERN.test(file)) continue;
    if (skipFiles.has(file) || hasIgnoredSegment(file) || isBinaryFile(file)) continue;
    const text = readText(file);
    if (text === null) continue;
    scanned += 1;
    scanAgentTraceText(file, text, errors);
  }
  return { errors, scanned };
}

export function checkPublicDocCodenameLeaks({ files, readText }) {
  const errors = [];
  let scanned = 0;
  for (const file of files) {
    const isTarget =
      ROOT_PUBLIC_DOCS.has(file) || (PACKAGE_MD_PATTERN.test(file) && !hasIgnoredSegment(file));
    if (!isTarget) continue;
    const text = readText(file);
    if (text === null) continue;
    scanned += 1;
    scanPublicDocCodenameText(file, text, errors);
  }
  return { errors, scanned };
}

export function checkInternalPathLeaks({ files, readText }) {
  const errors = [];
  const publicPackageReadmes = collectPublicPackageReadmes(files, readText);
  const targets = files.filter(
    (file) => publicPackageReadmes.has(file) || USER_FACING_WEBSITE_DOC_PATTERN.test(file)
  );

  for (const file of targets) {
    const text = readText(file);
    if (text === null) continue;
    scanInternalPathLeakText(file, text, errors);
  }
  return { errors, scanned: targets.length };
}

export function runRepoHygieneCheck({
  root = DEFAULT_ROOT,
  files = null,
  allowlist = TS_NOCHECK_ALLOWLIST,
  skipAgentTraceFiles = AGENT_TRACE_SKIP_FILES,
} = {}) {
  root = path.resolve(root);
  const repoFiles = files ? [...new Set(files)].sort() : listTrackedRepoFiles(root);
  const readText = (relPath) => {
    try {
      return fs.readFileSync(path.join(root, relPath), 'utf8');
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'EISDIR') return null;
      throw error;
    }
  };

  const publicPackageReadmes = collectPublicPackageReadmes(repoFiles, readText);
  const errors = [];
  const seenAllowlist = new Set();
  const stats = {
    tsSourceFiles: 0,
    contentDocsFiles: 0,
    agentTraceScannedFiles: 0,
    publicDocCodenameFiles: 0,
    internalPathLeakFiles: 0,
  };

  for (const file of repoFiles) {
    if (file.startsWith(CONTENT_DOCS_PREFIX)) {
      stats.contentDocsFiles += 1;
      if (TEST_FILE_PATTERN.test(file)) {
        errors.push(
          `${file}: test file must not live inside ${CONTENT_DOCS_PREFIX} (Starlight content collection). Move it under apps/www/test/.`
        );
      }
    }

    const ignored = hasIgnoredSegment(file);
    const needTs = !ignored && TS_SOURCE_PATTERN.test(file);
    const needTrace =
      !ignored &&
      AGENT_TRACE_SCOPE_PATTERN.test(file) &&
      !skipAgentTraceFiles.has(file) &&
      !isBinaryFile(file);
    const needCodenameScan =
      ROOT_PUBLIC_DOCS.has(file) || (!ignored && PACKAGE_MD_PATTERN.test(file));
    const needInternalLeak =
      publicPackageReadmes.has(file) || USER_FACING_WEBSITE_DOC_PATTERN.test(file);

    if (!needTs && !needTrace && !needCodenameScan && !needInternalLeak) continue;

    const text = readText(file);
    if (text === null) continue;

    if (needTs) {
      stats.tsSourceFiles += 1;
      scanTsSuppressionText(file, text, allowlist, seenAllowlist, errors);
    }
    if (needTrace) {
      stats.agentTraceScannedFiles += 1;
      scanAgentTraceText(file, text, errors);
    }
    if (needCodenameScan) {
      stats.publicDocCodenameFiles += 1;
      scanPublicDocCodenameText(file, text, errors);
    }
    if (needInternalLeak) {
      stats.internalPathLeakFiles += 1;
      scanInternalPathLeakText(file, text, errors);
    }
  }

  appendStaleAllowlistErrors(allowlist, seenAllowlist, errors);
  return { errors, stats };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t0 = performance.now();
  const result = runRepoHygieneCheck();
  const elapsedMs = Math.round(performance.now() - t0);
  if (result.errors.length > 0) {
    console.error(`[repo-hygiene] ${result.errors.length} issue(s) found (${elapsedMs}ms):`);
    for (const error of result.errors) console.error(`- ${error}`);
    process.exitCode = 1;
  } else {
    console.log(
      `[repo-hygiene] OK (${elapsedMs}ms): ${result.stats.tsSourceFiles} TS sources, ${result.stats.contentDocsFiles} content-docs entries, ${result.stats.agentTraceScannedFiles} trace-checked files, ${result.stats.publicDocCodenameFiles} package/root docs, ${result.stats.internalPathLeakFiles} user-facing public docs.`
    );
  }
}
