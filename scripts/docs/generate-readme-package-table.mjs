#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';
import { parse as parseYaml } from 'yaml';

const BEGIN_MARKER = '<!-- BEGIN GENERATED PACKAGE TABLE -->';
const END_MARKER = '<!-- END GENERATED PACKAGE TABLE -->';
const README_FILES = [
  { file: 'README.md', lang: 'en' },
  { file: 'README.zh-CN.md', lang: 'zh-CN' },
];

const DESCRIPTION_OVERRIDES = {
  '@proto.ui/adapter-vue2': 'Vue 2.6 component options for official Web Adapters.',
  '@proto.ui/host-protocol':
    'Data-only protocol model types for the GPUI host direction (private).',
  '@proto.ui/prototypes-duostrap':
    'Draft Duostrap prototype projection source (Bootstrap-inspired); not published (private).',
  '@proto.ui/prototypes-liquid-glass':
    'Draft Liquid Glass prototype projection source; not published (private).',
};

const CODENAME_PATTERN = /\bFinf\b|\bPoppy\b|\bwave\d+\b|\bshadow-s4\b|internal\/|#\d+/i;
const CURRENT_CLAIM_PATTERN =
  /\b(?:current|currently|latest|stable|recommended|install|use)\b|当前|目前|最新|稳定|推荐|安装|使用/i;

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readWorkspacePatterns(rootDir) {
  const workspaceFile = path.join(rootDir, 'pnpm-workspace.yaml');
  if (fs.existsSync(workspaceFile)) {
    const parsed = parseYaml(fs.readFileSync(workspaceFile, 'utf8'));
    if (Array.isArray(parsed?.packages)) return parsed.packages;
  }
  const manifest = readJson(path.join(rootDir, 'package.json'));
  if (Array.isArray(manifest.workspaces)) return manifest.workspaces;
  if (Array.isArray(manifest.workspaces?.packages)) return manifest.workspaces.packages;
  throw new Error('No workspace globs found in pnpm-workspace.yaml or package.json workspaces.');
}

function expandDirectoryPattern(rootDir, pattern) {
  const segments = pattern.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  const results = new Set();

  function visit(currentAbs, remaining) {
    if (remaining.length === 0) {
      const manifestPath = path.join(currentAbs, 'package.json');
      if (fs.existsSync(manifestPath) && fs.statSync(manifestPath).isFile()) {
        results.add(toPosix(path.relative(rootDir, currentAbs)));
      }
      return;
    }
    const [head, ...rest] = remaining;
    if (head.startsWith('!') || head === '..' || head.startsWith('.')) return;
    if (head.includes('*') || head.includes('?')) {
      if (!fs.existsSync(currentAbs)) return;
      const entries = fs
        .readdirSync(currentAbs, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
        .map((entry) => entry.name)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const name of entries) {
        if (path.matchesGlob(name, head)) visit(path.join(currentAbs, name), rest);
      }
      return;
    }
    const nextAbs = path.join(currentAbs, head);
    if (fs.existsSync(nextAbs) && fs.statSync(nextAbs).isDirectory()) {
      visit(nextAbs, rest);
    }
  }

  visit(rootDir, segments);
  return results;
}

function cleanDescription(name, rawDescription) {
  if (Object.hasOwn(DESCRIPTION_OVERRIDES, name)) return DESCRIPTION_OVERRIDES[name];
  const normalized = String(rawDescription ?? '')
    .replace(/\bfor use with\b/gi, 'for')
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
  if (!normalized || CODENAME_PATTERN.test(normalized) || CURRENT_CLAIM_PATTERN.test(normalized)) {
    return 'Proto UI workspace package.';
  }
  return normalized;
}

export function collectWorkspacePackages(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const patterns = readWorkspacePatterns(resolvedRoot);
  const positive = patterns.filter(
    (pattern) => typeof pattern === 'string' && pattern && !pattern.startsWith('!')
  );
  const negative = patterns.filter(
    (pattern) => typeof pattern === 'string' && pattern.startsWith('!')
  );

  const relDirs = new Set();
  for (const pattern of positive) {
    for (const relDir of expandDirectoryPattern(resolvedRoot, pattern)) relDirs.add(relDir);
  }
  const filtered = [...relDirs].filter(
    (relDir) => !negative.some((pattern) => path.matchesGlob(relDir, pattern.slice(1)))
  );

  const packages = filtered.map((relDir) => {
    const manifest = readJson(path.join(resolvedRoot, relDir, 'package.json'));
    const linkPath = relDir;
    if (!fs.existsSync(path.join(resolvedRoot, linkPath))) {
      throw new Error(`${manifest.name}: package link target ${linkPath} does not exist.`);
    }
    const name = typeof manifest.name === 'string' && manifest.name ? manifest.name : relDir;
    const version =
      typeof manifest.version === 'string' && manifest.version.trim()
        ? manifest.version.trim()
        : null;
    return {
      name,
      version,
      private: manifest.private === true,
      status: manifest.private === true ? 'private' : 'public',
      description: cleanDescription(name, manifest.description),
      relDir,
      linkPath,
    };
  });

  return packages.sort((a, b) => {
    if (a.name !== b.name) return a.name < b.name ? -1 : 1;
    return a.relDir < b.relDir ? -1 : a.relDir > b.relDir ? 1 : 0;
  });
}

export function renderPackageTable(lang, packages) {
  const isZh = lang === 'zh-CN' || lang === 'zh';
  if (!isZh && lang !== 'en') {
    throw new Error(`Unsupported README language: ${lang}. Expected "en" or "zh-CN".`);
  }
  const header = isZh
    ? '| Package | 版本 | 简介 | 状态 |'
    : '| Package | Version | Description | Status |';
  const separator = '| --- | --- | --- | --- |';
  const rows = packages.map((pkg) => {
    const versionCell = pkg.version ? `\`${pkg.version}\`` : '—';
    return `| [\`${pkg.name}\`](${pkg.linkPath}) | ${versionCell} | ${pkg.description} | ${pkg.status} |`;
  });
  const summary = isZh
    ? `工作区 package 总数：**${packages.length}**（枚举自 [pnpm-workspace.yaml](pnpm-workspace.yaml)；运行 \`node scripts/docs/generate-readme-package-table.mjs\` 重新生成）。`
    : `Total workspace packages: **${packages.length}** (enumerated from [pnpm-workspace.yaml](pnpm-workspace.yaml); regenerate with \`node scripts/docs/generate-readme-package-table.mjs\`).`;

  return [summary, '', header, separator, ...rows].join('\n');
}

async function formatInnerBlock(rawInner, readmePath) {
  const config = (await prettier.resolveConfig(readmePath)) ?? {};
  const probe = `${BEGIN_MARKER}\n\n${rawInner}\n\n${END_MARKER}\n`;
  const formattedProbe = await prettier.format(probe, { ...config, parser: 'markdown' });
  return extractInner(formattedProbe);
}

function markerOffsets(text) {
  const firstBegin = text.indexOf(BEGIN_MARKER);
  const lastBegin = text.lastIndexOf(BEGIN_MARKER);
  const firstEnd = text.indexOf(END_MARKER);
  const lastEnd = text.lastIndexOf(END_MARKER);
  if (
    firstBegin === -1 ||
    firstBegin !== lastBegin ||
    firstEnd === -1 ||
    firstEnd !== lastEnd ||
    lastBegin >= firstEnd
  ) {
    throw new Error(
      `Expected exactly one ordered pair of ${BEGIN_MARKER} and ${END_MARKER} markers.`
    );
  }
  return {
    beginStart: firstBegin,
    innerStart: firstBegin + BEGIN_MARKER.length,
    innerEnd: firstEnd,
    endAfter: firstEnd + END_MARKER.length,
  };
}

function extractInner(text) {
  const offsets = markerOffsets(text);
  return text.slice(offsets.innerStart, offsets.innerEnd);
}

function replaceInner(text, inner) {
  const offsets = markerOffsets(text);
  return `${text.slice(0, offsets.innerStart)}${inner}${text.slice(offsets.innerEnd)}`;
}

function formatDiffLines(expected, actual) {
  const expectedLines = expected.split('\n');
  const actualLines = actual.split('\n');
  const out = [];
  const max = Math.max(expectedLines.length, actualLines.length);
  let shown = 0;
  for (let index = 0; index < max && shown < 40; index += 1) {
    if (expectedLines[index] === actualLines[index]) continue;
    out.push(`  line ${index + 1}:`);
    out.push(`    expected: ${expectedLines[index] ?? '<missing>'}`);
    out.push(`    actual:   ${actualLines[index] ?? '<missing>'}`);
    shown += 1;
  }
  return out.join('\n');
}

async function run(argv) {
  const unknown = argv.filter((arg) => arg !== '--check');
  if (unknown.length > 0 || argv.length > 1) {
    throw new Error(
      `Usage: node scripts/docs/generate-readme-package-table.mjs [--check] (unexpected args: ${unknown.join(', ')})`
    );
  }
  const checkOnly = argv.includes('--check');
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, '../..');
  const packages = collectWorkspacePackages(rootDir);
  const stale = [];

  for (const { file, lang } of README_FILES) {
    const readmePath = path.join(rootDir, file);
    const currentText = fs.readFileSync(readmePath, 'utf8');
    const expectedInner = await formatInnerBlock(renderPackageTable(lang, packages), readmePath);
    const currentInner = extractInner(currentText);
    const candidate = replaceInner(currentText, expectedInner);

    const config = (await prettier.resolveConfig(readmePath)) ?? {};
    const fullFormatted = await prettier.format(candidate, { ...config, parser: 'markdown' });
    if (extractInner(fullFormatted) !== expectedInner) {
      throw new Error(
        `${file}: generated block is not stable under repository Prettier formatting.`
      );
    }

    if (currentInner === expectedInner) continue;
    if (checkOnly) {
      stale.push({ file, expectedInner, currentInner });
    } else {
      fs.writeFileSync(readmePath, candidate, 'utf8');
      console.log(`[readme-package-table] updated ${file} (${packages.length} packages)`);
    }
  }

  if (stale.length > 0) {
    console.error(
      `[readme-package-table] ${stale.length} README package table block(s) are stale. Run \`node scripts/docs/generate-readme-package-table.mjs\` to regenerate.`
    );
    for (const item of stale) {
      console.error(`\n${item.file}:`);
      console.error(formatDiffLines(item.expectedInner, item.currentInner));
    }
    process.exitCode = 1;
  } else if (checkOnly) {
    console.log(
      `[readme-package-table] OK: README.md and README.zh-CN.md package tables match ${packages.length} workspace packages.`
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(`[readme-package-table] ${error.stack ?? error.message}`);
    process.exitCode = 1;
  });
}
