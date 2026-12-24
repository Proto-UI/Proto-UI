#!/usr/bin/env node
/**
 * Compiler layer dependency & violation graph analyzer for packages/compiler/src.
 *
 * Pure AST-based architecture baseline tool. Produces a deterministic layer map,
 * per-layer size and coupling metrics, cross-layer direction violations, layer
 * dependency cycles (Tarjan SCC on value edges and on all edges), heuristic code
 * audit findings with stable IDs, and Mermaid / Markdown / JSON renderings.
 *
 * Layer mapping summary (full rule list in LAYER_MAPPING_DOC):
 *   entry          public API barrel (`index.ts`, `entry/**`) and CLI entry files (`*-cli.*`, `cli-entry.*`)
 *   parser         frontend TypeScript program/source construction (`frontend.ts`, `parser/**`)
 *   semantic       type/lint/IR validation and semantic analysis (`targets/validate.ts`, `targets/validation/**`, `semantic/**`)
 *   ir             IR types and shared schema catalogs (`ir.ts`, `ir/**`, `diagnostic-catalog.ts`, `capabilities.ts`, `sourcemap.ts`)
 *   lowering       producer / middle / normalize / pass pipeline (`producer/**`, `middle.ts`, `passes.ts`, `lowering/**`, ...)
 *   backend        emission backends (`targets/**` except validate, `hosts/**`, `emit/**`, target-dispatch/description); subLayer preserves targets/hosts/emit
 *   runtime-bridge runtime support bridge modules (`support/**`, `runtime-bridge/**`)
 *   fallback       any other file maps deterministically to `lowering` (subLayer `shared-lowering`) — never `other`/`unknown`.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const requireFromHere = createRequire(import.meta.url);

function resolveTypeScript() {
  if (ts && typeof ts.createSourceFile === 'function') return ts;
  const bases = [
    import.meta.url,
    path.join(REPO_ROOT, 'package.json'),
    path.join(REPO_ROOT, 'packages/compiler/package.json'),
  ];
  for (const base of bases) {
    try {
      const req = createRequire(base);
      const loaded = req('typescript');
      if (loaded && typeof loaded.createSourceFile === 'function') return loaded;
      if (loaded?.default && typeof loaded.default.createSourceFile === 'function') {
        return loaded.default;
      }
    } catch {
      // Try the next resolution base.
    }
  }
  try {
    const loaded = requireFromHere('typescript');
    return loaded?.default ?? loaded;
  } catch (error) {
    throw new Error(`Unable to load TypeScript compiler API: ${error.message}`);
  }
}

const TS_API = resolveTypeScript();
export const SOURCE_EXTENSIONS = Object.freeze(['.ts', '.tsx', '.mts', '.cts']);
const SOURCE_EXTENSION_SET = new Set(SOURCE_EXTENSIONS);
const JS_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs']);

export const CANONICAL_LAYERS = Object.freeze([
  'parser',
  'semantic',
  'ir',
  'lowering',
  'backend',
  'runtime-bridge',
  'entry',
]);
const CANONICAL_LAYER_SET = new Set(CANONICAL_LAYERS);
const LAYER_ORDER = new Map(CANONICAL_LAYERS.map((layer, index) => [layer, index]));

export const ALLOWED_LAYER_DIRECTIONS = Object.freeze({
  parser: Object.freeze(['ir']),
  semantic: Object.freeze(['parser', 'ir']),
  ir: Object.freeze([]),
  lowering: Object.freeze(['parser', 'semantic', 'ir']),
  backend: Object.freeze(['parser', 'semantic', 'ir', 'lowering', 'runtime-bridge']),
  'runtime-bridge': Object.freeze([]),
  entry: Object.freeze(['parser', 'semantic', 'ir', 'lowering', 'backend', 'runtime-bridge']),
});

export const LAYER_MAPPING_DOC = Object.freeze({
  canonicalLayers: [...CANONICAL_LAYERS],
  fallbackLayer: 'lowering',
  subLayerNote:
    'backend files carry subLayer targets | hosts | emit | target-description; other layers carry a descriptive subLayer.',
  rules: Object.freeze([
    {
      rule: 'entry-public-api',
      layer: 'entry',
      subLayer: 'public-api',
      pattern: 'index.(ts|tsx|mts|cts) or entry/**',
      description: 'Public package barrel and explicit entry directory.',
    },
    {
      rule: 'entry-cli',
      layer: 'entry',
      subLayer: 'cli',
      pattern: 'root cli.(ts|...|mjs), cli-entry.*, *-cli.*, *-entry.* or cli/**',
      description: 'Command-line entry scripts and entry wrappers.',
    },
    {
      rule: 'ir-core',
      layer: 'ir',
      subLayer: 'ir',
      pattern: 'ir.ts, ir/**, schemas/**, schema/**, ir-*.ts',
      description: 'Core Structured HIR types and IR schema modules.',
    },
    {
      rule: 'ir-shared-schema',
      layer: 'ir',
      subLayer: 'shared-schema',
      pattern: 'diagnostic-catalog.ts, capabilities.ts, sourcemap.ts',
      description: 'Shared diagnostic codes, capability vocabulary and sourcemap contracts.',
    },
    {
      rule: 'parser-frontend',
      layer: 'parser',
      subLayer: 'frontend',
      pattern: 'frontend.ts, parser/**, parse/**, syntax/**, parse-*.ts',
      description: 'TypeScript program/source-file construction and parsing helpers.',
    },
    {
      rule: 'semantic-validation',
      layer: 'semantic',
      subLayer: 'validation',
      pattern: 'targets/validate.ts or targets/validation/**',
      description: 'Structural IR validation and type/literal/behavior checks.',
    },
    {
      rule: 'semantic-modules',
      layer: 'semantic',
      subLayer: 'semantic',
      pattern: 'semantic/**, typecheck/**, lint/** or root semantic.ts / lint.ts / typecheck.ts',
      description: 'Semantic analysis, type-checking and lint modules.',
    },
    {
      rule: 'backend-targets',
      layer: 'backend',
      subLayer: 'targets',
      pattern: 'targets/** (after semantic-validation) or target-dispatch.ts',
      description: 'Target entry points, target admission and target emission dispatch.',
    },
    {
      rule: 'backend-target-description',
      layer: 'backend',
      subLayer: 'target-description',
      pattern: 'target-description.ts',
      description: 'Target capability description consumed when selecting/printing backends.',
    },
    {
      rule: 'backend-hosts',
      layer: 'backend',
      subLayer: 'hosts',
      pattern: 'hosts/**',
      description: 'Host-specific printers and host adapters.',
    },
    {
      rule: 'backend-emit',
      layer: 'backend',
      subLayer: 'emit',
      pattern: 'emit/**',
      description: 'AST/text printers and emission code generators.',
    },
    {
      rule: 'backend-dir',
      layer: 'backend',
      subLayer: 'backend',
      pattern: 'backend/**',
      description: 'Explicit backend directory modules.',
    },
    {
      rule: 'runtime-bridge',
      layer: 'runtime-bridge',
      subLayer: 'support',
      pattern: 'support/**, runtime-bridge/**, bridge/** or runtime/**',
      description: 'Runtime support bridge modules re-exporting or bridging host runtime modules.',
    },
    {
      rule: 'lowering-producer',
      layer: 'lowering',
      subLayer: 'producer',
      pattern: 'producer.ts or producer/**',
      description: 'Authoring AST to IR producer modules.',
    },
    {
      rule: 'lowering-middle',
      layer: 'lowering',
      subLayer: 'middle',
      pattern: 'middle.ts or middle/**',
      description: 'Middle-end analysis and lowering orchestration.',
    },
    {
      rule: 'lowering-passes',
      layer: 'lowering',
      subLayer: 'passes',
      pattern: 'passes.ts, lowering/**, passes/** or normalize/**',
      description: 'Compiler pass pipeline and normalization passes.',
    },
    {
      rule: 'lowering-shared-helpers',
      layer: 'lowering',
      subLayer: 'lowering-helpers',
      pattern:
        'domains.ts, segments.ts, style-variables.ts, setup-run.ts, svg-drawing.ts, shared-declarations.ts',
      description:
        'Lowering-time domain/segment/style/setup helpers and shared declaration lowering.',
    },
    {
      rule: 'fallback-compiler-module',
      layer: 'lowering',
      subLayer: 'shared-lowering',
      pattern: '<any other path under scanned root>',
      description:
        'Deterministic fallback for oddly named/root-level modules; guarantees 100% canonical assignment and never other/unknown.',
    },
  ]),
});

const compareStrings = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const toPosix = (p) => p.split(path.sep).join('/').replaceAll('\\', '/');
const isSourceFileName = (name) => SOURCE_EXTENSION_SET.has(path.extname(name).toLowerCase());

function getFileExtension(rel) {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot <= 0 ? '' : base.slice(dot).toLowerCase();
}

export function getLayerAssignment(relPath) {
  const rel = toPosix(String(relPath ?? ''))
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  const ext = getFileExtension(rel);
  const isTsLike = SOURCE_EXTENSION_SET.has(ext);

  const has = (layer, subLayer, rule) => ({ layer, subLayer, rule });

  if (
    ['index.ts', 'index.tsx', 'index.mts', 'index.cts'].includes(rel.toLowerCase()) ||
    rel.startsWith('entry/')
  ) {
    return has('entry', rel.startsWith('entry/') ? 'entry' : 'public-api', 'entry-public-api');
  }
  if (
    (!rel.includes('/') &&
      /^(?:cli(?:-entry)?|[^/]+-cli|[^/]+-entry)\.(?:ts|tsx|mts|cts|mjs)$/i.test(base)) ||
    rel.startsWith('cli/')
  ) {
    return has('entry', 'cli', 'entry-cli');
  }
  if (
    rel === 'ir.ts' ||
    rel.startsWith('ir/') ||
    rel.startsWith('schema/') ||
    rel.startsWith('schemas/') ||
    (rel.includes('/') === false && /^ir-.+\.(ts|tsx|mts|cts)$/.test(base))
  ) {
    return has('ir', 'ir', 'ir-core');
  }
  if (['diagnostic-catalog.ts', 'capabilities.ts', 'sourcemap.ts'].includes(rel)) {
    return has('ir', 'shared-schema', 'ir-shared-schema');
  }
  if (
    rel === 'frontend.ts' ||
    rel.startsWith('parser/') ||
    rel.startsWith('parse/') ||
    rel.startsWith('syntax/') ||
    (isTsLike && !rel.includes('/') && base.startsWith('parse-'))
  ) {
    return has('parser', rel === 'frontend.ts' ? 'frontend' : 'parser', 'parser-frontend');
  }
  if (rel === 'targets/validate.ts' || rel.startsWith('targets/validation/')) {
    return has('semantic', 'validation', 'semantic-validation');
  }
  if (
    rel.startsWith('semantic/') ||
    rel.startsWith('typecheck/') ||
    rel.startsWith('type-check/') ||
    rel.startsWith('lint/') ||
    ['semantic.ts', 'lint.ts', 'typecheck.ts'].includes(rel)
  ) {
    return has('semantic', 'semantic', 'semantic-modules');
  }
  if (rel.startsWith('targets/') || rel === 'target-dispatch.ts') {
    return has('backend', 'targets', 'backend-targets');
  }
  if (rel === 'target-description.ts') {
    return has('backend', 'target-description', 'backend-target-description');
  }
  if (rel.startsWith('hosts/')) {
    return has('backend', 'hosts', 'backend-hosts');
  }
  if (rel.startsWith('emit/')) {
    return has('backend', 'emit', 'backend-emit');
  }
  if (rel.startsWith('backend/')) {
    return has('backend', 'backend', 'backend-dir');
  }
  if (
    rel.startsWith('support/') ||
    rel.startsWith('runtime-bridge/') ||
    rel.startsWith('bridge/') ||
    rel.startsWith('runtime/')
  ) {
    const subLayer = rel.startsWith('support/react/')
      ? 'support/react'
      : rel.startsWith('support/')
        ? 'support'
        : 'runtime-bridge';
    return has('runtime-bridge', subLayer, 'runtime-bridge');
  }
  if (rel === 'producer.ts' || rel.startsWith('producer/')) {
    return has('lowering', 'producer', 'lowering-producer');
  }
  if (rel === 'middle.ts' || rel.startsWith('middle/')) {
    return has('lowering', 'middle', 'lowering-middle');
  }
  if (
    rel === 'passes.ts' ||
    rel.startsWith('lowering/') ||
    rel.startsWith('passes/') ||
    rel.startsWith('normalize/')
  ) {
    return has('lowering', 'passes', 'lowering-passes');
  }
  if (
    [
      'domains.ts',
      'segments.ts',
      'style-variables.ts',
      'setup-run.ts',
      'svg-drawing.ts',
      'shared-declarations.ts',
    ].includes(rel)
  ) {
    return has('lowering', 'lowering-helpers', 'lowering-shared-helpers');
  }
  return has('lowering', 'shared-lowering', 'fallback-compiler-module');
}

/** Pure layer lookup returning the canonical layer name for any relative path. */
export function assignLayer(relPath) {
  return getLayerAssignment(relPath).layer;
}

export function defaultCompilerSrcRoot() {
  return path.resolve(REPO_ROOT, 'packages/compiler/src');
}

function scriptKindFor(fileName) {
  if (typeof TS_API.getScriptKindFromFileName === 'function') {
    return TS_API.getScriptKindFromFileName(fileName);
  }
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.tsx') return TS_API.ScriptKind.TSX;
  return TS_API.ScriptKind.TS;
}

function computeLineStats(text) {
  if (text.length === 0) return { lines: 0, nonBlankLines: 0 };
  const parts = text.split(/\r\n|\r|\n/);
  const lines = text.endsWith('\n') || text.endsWith('\r') ? parts.length - 1 : parts.length;
  let nonBlankLines = 0;
  for (const line of parts) {
    if (line.trim().length > 0) nonBlankLines += 1;
  }
  return { lines, nonBlankLines };
}

function lineAndColumn(sourceFile, pos) {
  const lc = sourceFile.getLineAndCharacterOfPosition(pos);
  return { line: lc.line + 1, column: lc.character + 1 };
}

/** Recursively collect .ts/.tsx/.mts/.cts files under rootDir in deterministic order. */
export function collectCompilerSources(rootDir, options = {}) {
  const root = path.resolve(rootDir);
  const stat = fs.statSync(root);
  if (!stat.isDirectory()) {
    throw new Error(`Root is not a directory: ${root}`);
  }
  const files = [];
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => compareStrings(a.name, b.name));
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && isSourceFileName(entry.name)) {
        files.push(full);
      }
    }
  };
  walk(root);
  const sources = files.map((absPath) => {
    const text = fs.readFileSync(absPath, 'utf8');
    const { lines, nonBlankLines } = computeLineStats(text);
    return {
      path: toPosix(path.relative(root, absPath)),
      absPath,
      lines,
      nonBlankLines,
      bytes: Buffer.byteLength(text, 'utf8'),
      text,
    };
  });
  sources.sort((a, b) => compareStrings(a.path, b.path));
  if (options.includeSourceFile) {
    for (const source of sources) {
      Object.defineProperty(source, 'sourceFile', {
        value: TS_API.createSourceFile(
          source.absPath,
          source.text,
          TS_API.ScriptTarget.Latest,
          true,
          scriptKindFor(source.path)
        ),
        enumerable: false,
      });
    }
  }
  return sources;
}

function normalizeSourceEntry(entry, root) {
  const absPath = entry.absPath
    ? path.resolve(entry.absPath)
    : path.resolve(root, String(entry.path ?? ''));
  const relPath = toPosix(path.relative(root, absPath));
  const text = entry.text !== undefined ? entry.text : fs.readFileSync(absPath, 'utf8');
  const { lines, nonBlankLines } = computeLineStats(text);
  return {
    path: relPath,
    absPath,
    lines: entry.lines ?? lines,
    nonBlankLines: entry.nonBlankLines ?? nonBlankLines,
    bytes: entry.bytes ?? Buffer.byteLength(text, 'utf8'),
    text,
  };
}

function resolveGraphInput(input, options) {
  if (typeof input === 'string') {
    const root = path.resolve(input);
    const sources = options.sources ?? collectCompilerSources(root);
    return { root, sources };
  }
  if (Array.isArray(input)) {
    const root = path.resolve(options.root ?? process.cwd());
    return { root, sources: input.map((s) => normalizeSourceEntry(s, root)) };
  }
  if (input && typeof input === 'object') {
    const root = path.resolve(input.root ?? options.root ?? defaultCompilerSrcRoot());
    if (Array.isArray(input.sources)) {
      return { root, sources: input.sources.map((s) => normalizeSourceEntry(s, root)) };
    }
    return { root, sources: collectCompilerSources(root) };
  }
  const root = path.resolve(options.root ?? defaultCompilerSrcRoot());
  return { root, sources: collectCompilerSources(root) };
}

function isRelativeSpecifier(specifier) {
  return (
    specifier === '.' ||
    specifier === '..' ||
    specifier.startsWith('./') ||
    specifier.startsWith('../')
  );
}

function extensionOrderForJs(jsExt) {
  if (jsExt === '.mjs') return ['.mts', '.ts', '.tsx', '.cts'];
  if (jsExt === '.cjs') return ['.cts', '.ts', '.tsx', '.mts'];
  return [...SOURCE_EXTENSIONS];
}

function candidatePaths(fromAbs, specifier) {
  const baseAbs = path.resolve(path.dirname(fromAbs), specifier);
  const ext = path.extname(baseAbs).toLowerCase();
  const list = [];
  if (SOURCE_EXTENSION_SET.has(ext)) {
    list.push(baseAbs);
  } else if (JS_EXTENSIONS.has(ext)) {
    const stem = baseAbs.slice(0, -ext.length);
    for (const tsExt of extensionOrderForJs(ext)) list.push(`${stem}${tsExt}`);
  } else if (ext === '') {
    for (const tsExt of SOURCE_EXTENSIONS) list.push(`${baseAbs}${tsExt}`);
  }
  const indexBases = [baseAbs];
  if (JS_EXTENSIONS.has(ext)) indexBases.push(baseAbs.slice(0, -ext.length));
  for (const dirBase of indexBases) {
    for (const tsExt of SOURCE_EXTENSIONS) {
      list.push(path.join(dirBase, `index${tsExt}`));
    }
  }
  return [...new Set(list)];
}

function isFileOnDisk(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function displayResolvedPath(absPath) {
  const relRepo = path.relative(REPO_ROOT, absPath);
  if (relRepo && !relRepo.startsWith('..') && !path.isAbsolute(relRepo)) {
    return toPosix(relRepo);
  }
  return toPosix(absPath);
}

function resolveRelativeSpecifier(fromAbs, specifier, root, absToRel) {
  const candidates = candidatePaths(fromAbs, specifier);
  for (const cand of candidates) {
    const norm = path.resolve(cand);
    if (absToRel.has(norm)) {
      return { internalRel: absToRel.get(norm) };
    }
  }
  const onDiskProbes = [path.resolve(path.dirname(fromAbs), specifier), ...candidates];
  for (const cand of onDiskProbes) {
    const norm = path.resolve(cand);
    if (!isFileOnDisk(norm)) continue;
    const relToRoot = path.relative(root, norm);
    const outsideRoot = relToRoot.startsWith('..') || path.isAbsolute(relToRoot);
    if (outsideRoot) {
      return {
        internalRel: null,
        reason: 'outside-root',
        resolvedPath: displayResolvedPath(norm),
        explanation:
          'Relative import resolves to an existing file outside the scanned --root (cross-package source import); not an internal compiler/src node.',
      };
    }
    return {
      internalRel: null,
      reason: 'non-scanned-extension',
      resolvedPath: toPosix(relToRoot),
      explanation: `Target exists inside root but is not a scanned ${SOURCE_EXTENSIONS.join('/')} source file.`,
    };
  }
  return {
    internalRel: null,
    reason: 'missing-target',
    resolvedPath: null,
    explanation:
      'Relative import does not resolve to an existing source file, .ts counterpart of a .js specifier, or directory index.ts inside --root.',
  };
}

function isTypeOnlyImportDeclaration(node) {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name) return false;
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0) {
    return bindings.elements.every((el) => el.isTypeOnly);
  }
  return false;
}

function isTypeOnlyExportDeclaration(node) {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  if (clause && ts.isNamedExports(clause) && clause.elements.length > 0) {
    return clause.elements.every((el) => el.isTypeOnly);
  }
  return false;
}

function stringLikeText(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function extractModuleReferences(sourceFile) {
  const refs = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const { line, column } = lineAndColumn(sourceFile, node.getStart(sourceFile));
      refs.push({
        specifier: node.moduleSpecifier.text,
        line,
        column,
        typeOnly: isTypeOnlyImportDeclaration(node),
        syntax: 'import',
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const { line, column } = lineAndColumn(sourceFile, node.getStart(sourceFile));
      refs.push({
        specifier: node.moduleSpecifier.text,
        line,
        column,
        typeOnly: isTypeOnlyExportDeclaration(node),
        syntax: node.isTypeOnly ? 'export-type' : 'export-from',
      });
    } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const argText = stringLikeText(node.arguments[0]);
      if (argText !== null) {
        const isDynamicImport = node.expression.kind === TS_API.SyntaxKind.ImportKeyword;
        const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
        if (isDynamicImport || isRequire) {
          const { line, column } = lineAndColumn(sourceFile, node.getStart(sourceFile));
          refs.push({
            specifier: argText,
            line,
            column,
            typeOnly: false,
            syntax: isDynamicImport ? 'dynamic-import' : 'require',
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  refs.sort(
    (a, b) =>
      a.line - b.line ||
      a.column - b.column ||
      compareStrings(a.specifier, b.specifier) ||
      compareStrings(a.syntax, b.syntax)
  );
  return refs;
}

function externalPackageName(specifier) {
  if (specifier.startsWith('node:')) return specifier;
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0];
}

function sortEdges(edges) {
  edges.sort(
    (a, b) =>
      compareStrings(a.from, b.from) ||
      a.line - b.line ||
      a.column - b.column ||
      compareStrings(a.to, b.to) ||
      compareStrings(a.syntax, b.syntax)
  );
  return edges;
}

/**
 * Build module edges and canonical layer assignment.
 * Accepts a root directory string, an array of {path, text} sources (with options.root),
 * or { root, sources? }.
 */
export function buildLayerGraph(input, options = {}) {
  const { root, sources } = resolveGraphInput(input, options);
  sources.sort((a, b) => compareStrings(a.path, b.path));

  const absToRel = new Map(sources.map((s) => [path.resolve(root, s.path), s.path]));
  const fileInfoByPath = new Map();
  const files = [];
  const astByPath = new Map();
  const layersData = new Map(
    CANONICAL_LAYERS.map((layer) => [
      layer,
      { layer, files: [], subLayers: {}, lines: 0, bytes: 0, nonBlankLines: 0 },
    ])
  );

  for (const source of sources) {
    const assignment = getLayerAssignment(source.path);
    if (!CANONICAL_LAYER_SET.has(assignment.layer)) {
      throw new Error(`Non-canonical layer assigned for ${source.path}: ${assignment.layer}`);
    }
    const info = {
      path: source.path,
      layer: assignment.layer,
      subLayer: assignment.subLayer,
      rule: assignment.rule,
      lines: source.lines,
      nonBlankLines: source.nonBlankLines,
      bytes: source.bytes,
    };
    files.push(info);
    fileInfoByPath.set(source.path, info);
    const layerEntry = layersData.get(assignment.layer);
    layerEntry.files.push(source.path);
    layerEntry.lines += source.lines;
    layerEntry.bytes += source.bytes;
    layerEntry.nonBlankLines += source.nonBlankLines;
    layerEntry.subLayers[assignment.subLayer] =
      (layerEntry.subLayers[assignment.subLayer] ?? 0) + 1;

    const absPath = path.resolve(root, source.path);
    const sf =
      source.sourceFile ??
      TS_API.createSourceFile(
        absPath,
        source.text,
        TS_API.ScriptTarget.Latest,
        true,
        scriptKindFor(source.path)
      );
    astByPath.set(source.path, sf);
  }

  const edges = [];
  const unresolvedImports = [];
  const externalImports = {};
  const externalPkgFiles = new Map();

  for (const source of sources) {
    const fromInfo = fileInfoByPath.get(source.path);
    const sf = astByPath.get(source.path);
    const refs = extractModuleReferences(sf);
    const fileExternal = new Set();
    for (const ref of refs) {
      if (isRelativeSpecifier(ref.specifier)) {
        const resolution = resolveRelativeSpecifier(
          path.resolve(root, source.path),
          ref.specifier,
          root,
          absToRel
        );
        if (resolution.internalRel !== null) {
          const toInfo = fileInfoByPath.get(resolution.internalRel);
          const typeOnly = ref.typeOnly;
          edges.push({
            from: fromInfo.path,
            to: toInfo.path,
            fromLayer: fromInfo.layer,
            toLayer: toInfo.layer,
            fromSubLayer: fromInfo.subLayer,
            toSubLayer: toInfo.subLayer,
            line: ref.line,
            column: ref.column,
            specifier: ref.specifier,
            typeOnly,
            kind: typeOnly ? 'type-only' : 'value',
            syntax: ref.syntax,
            crossLayer: fromInfo.layer !== toInfo.layer,
          });
        } else {
          unresolvedImports.push({
            path: fromInfo.path,
            fromLayer: fromInfo.layer,
            specifier: ref.specifier,
            line: ref.line,
            column: ref.column,
            typeOnly: ref.typeOnly,
            kind: ref.typeOnly ? 'type-only' : 'value',
            syntax: ref.syntax,
            reason: resolution.reason,
            resolvedPath: resolution.resolvedPath,
            explanation: resolution.explanation,
          });
        }
      } else {
        fileExternal.add(ref.specifier);
      }
    }
    if (fileExternal.size > 0) {
      externalImports[source.path] = [...fileExternal].sort(compareStrings);
      for (const spec of fileExternal) {
        const pkg = externalPackageName(spec);
        if (!externalPkgFiles.has(pkg)) externalPkgFiles.set(pkg, new Set());
        externalPkgFiles.get(pkg).add(source.path);
      }
    }
  }

  sortEdges(edges);
  unresolvedImports.sort(
    (a, b) =>
      compareStrings(a.path, b.path) ||
      a.line - b.line ||
      a.column - b.column ||
      compareStrings(a.specifier, b.specifier)
  );

  const crossLayerEdges = edges.filter((e) => e.crossLayer);
  const intraLayerEdgeCount = edges.length - crossLayerEdges.length;

  const layerPairs = aggregateLayerPairs(crossLayerEdges);

  const layers = CANONICAL_LAYERS.map((layer) => {
    const entry = layersData.get(layer);
    const subLayers = {};
    for (const key of Object.keys(entry.subLayers).sort(compareStrings)) {
      subLayers[key] = entry.subLayers[key];
    }
    let incomingValue = 0;
    let incomingTypeOnly = 0;
    let outgoingValue = 0;
    let outgoingTypeOnly = 0;
    for (const e of crossLayerEdges) {
      if (e.toLayer === layer) {
        if (e.typeOnly) incomingTypeOnly += 1;
        else incomingValue += 1;
      }
      if (e.fromLayer === layer) {
        if (e.typeOnly) outgoingTypeOnly += 1;
        else outgoingValue += 1;
      }
    }
    return {
      layer,
      files: entry.files.length,
      lines: entry.lines,
      bytes: entry.bytes,
      nonBlankLines: entry.nonBlankLines,
      filePaths: [...entry.files],
      subLayers,
      incomingValue,
      incomingTypeOnly,
      outgoingValue,
      outgoingTypeOnly,
      incomingTotal: incomingValue + incomingTypeOnly,
      outgoingTotal: outgoingValue + outgoingTypeOnly,
    };
  });

  const assignedSum = layers.reduce((acc, l) => acc + l.files, 0);
  const totals = {
    files: files.length,
    assignedFiles: assignedSum,
    lines: layers.reduce((acc, l) => acc + l.lines, 0),
    bytes: layers.reduce((acc, l) => acc + l.bytes, 0),
    nonBlankLines: layers.reduce((acc, l) => acc + l.nonBlankLines, 0),
    internalEdges: edges.length,
    valueEdges: edges.filter((e) => !e.typeOnly).length,
    typeOnlyEdges: edges.filter((e) => e.typeOnly).length,
    crossLayerEdges: crossLayerEdges.length,
    crossLayerValueEdges: crossLayerEdges.filter((e) => !e.typeOnly).length,
    crossLayerTypeOnlyEdges: crossLayerEdges.filter((e) => e.typeOnly).length,
    intraLayerEdges: intraLayerEdgeCount,
    unresolvedImports: unresolvedImports.length,
  };

  const externalPackages = [...externalPkgFiles.entries()]
    .map(([name, fileSet]) => ({
      name,
      fileCount: fileSet.size,
      files: [...fileSet].sort(compareStrings),
    }))
    .sort((a, b) => b.fileCount - a.fileCount || compareStrings(a.name, b.name));

  const graph = {
    root,
    rootDisplay: displayRoot(root),
    canonicalLayers: [...CANONICAL_LAYERS],
    fileCount: files.length,
    totals,
    layers,
    files,
    edges,
    crossLayerEdges,
    layerPairs,
    unresolvedImports,
    externalImports,
    externalPackages,
  };
  Object.defineProperty(graph, 'sources', { value: sources, enumerable: false });
  Object.defineProperty(graph, 'astByPath', { value: astByPath, enumerable: false });
  return graph;
}

function displayRoot(root) {
  const rel = path.relative(process.cwd(), root);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return toPosix(rel);
  return toPosix(root);
}

function aggregateLayerPairs(crossLayerEdges) {
  const map = new Map();
  for (const e of crossLayerEdges) {
    const key = `${e.fromLayer}\u0000${e.toLayer}`;
    if (!map.has(key)) {
      map.set(key, {
        fromLayer: e.fromLayer,
        toLayer: e.toLayer,
        value: 0,
        typeOnly: 0,
        total: 0,
        filePairs: new Set(),
      });
    }
    const item = map.get(key);
    if (e.typeOnly) item.typeOnly += 1;
    else item.value += 1;
    item.total += 1;
    item.filePairs.add(`${e.from}\u0000${e.to}`);
  }
  return [...map.values()]
    .map((item) => ({
      fromLayer: item.fromLayer,
      toLayer: item.toLayer,
      value: item.value,
      typeOnly: item.typeOnly,
      total: item.total,
      uniqueFilePairs: item.filePairs.size,
    }))
    .sort(
      (a, b) =>
        LAYER_ORDER.get(a.fromLayer) - LAYER_ORDER.get(b.fromLayer) ||
        LAYER_ORDER.get(a.toLayer) - LAYER_ORDER.get(b.toLayer)
    );
}

/** Iterative Tarjan SCC over nodes; returns SCCs with size > 1 or a self-loop. */
export function findStronglyConnectedComponents(nodes, adjacency) {
  const sortedNodes = [...new Set(nodes)].sort(compareStrings);
  const neighborsOf = (n) => {
    const raw = adjacency instanceof Map ? adjacency.get(n) : adjacency[n];
    if (!raw) return [];
    const arr = raw instanceof Set ? [...raw] : [...raw];
    return arr.sort(compareStrings);
  };
  const index = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const sccs = [];
  let counter = 0;

  for (const start of sortedNodes) {
    if (index.has(start)) continue;
    index.set(start, counter);
    lowlink.set(start, counter);
    counter += 1;
    stack.push(start);
    onStack.add(start);
    const work = [[start, 0]];
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const node = frame[0];
      const neighbors = neighborsOf(node);
      if (frame[1] < neighbors.length) {
        const next = neighbors[frame[1]];
        frame[1] += 1;
        if (!index.has(next)) {
          index.set(next, counter);
          lowlink.set(next, counter);
          counter += 1;
          stack.push(next);
          onStack.add(next);
          work.push([next, 0]);
        } else if (onStack.has(next)) {
          lowlink.set(node, Math.min(lowlink.get(node), index.get(next)));
        }
      } else {
        work.pop();
        if (work.length > 0) {
          const parent = work[work.length - 1][0];
          lowlink.set(parent, Math.min(lowlink.get(parent), lowlink.get(node)));
        }
        if (lowlink.get(node) === index.get(node)) {
          const comp = [];
          let member;
          do {
            member = stack.pop();
            onStack.delete(member);
            comp.push(member);
          } while (member !== node);
          comp.sort(compareStrings);
          const hasSelfLoop = neighborsOf(comp[0]).includes(comp[0]);
          if (comp.length > 1 || hasSelfLoop) sccs.push(comp);
        }
      }
    }
  }
  sccs.sort((a, b) => compareStrings(a[0], b[0]) || a.length - b.length);
  return sccs;
}

function concreteEdgeSummary(e) {
  return {
    from: e.from,
    to: e.to,
    fromLayer: e.fromLayer,
    toLayer: e.toLayer,
    line: e.line,
    specifier: e.specifier,
    typeOnly: e.typeOnly,
    kind: e.kind,
  };
}

function analyzeCyclesForEdges(crossEdges, fileLayerByPath) {
  const cycles = computeFileCycles(crossEdges, fileLayerByPath);
  const layerProjectionCycles = computeLayerProjectionCycles(crossEdges);
  return { cycles, layerProjectionCycles };
}

function computeFileCycles(crossEdges, fileLayerByPath) {
  const fileAdj = new Map();
  const pairEdges = new Map();
  for (const e of crossEdges) {
    if (!fileAdj.has(e.from)) fileAdj.set(e.from, new Set());
    if (!fileAdj.has(e.to)) fileAdj.set(e.to, new Set());
    fileAdj.get(e.from).add(e.to);
    const key = `${e.from}\u0000${e.to}`;
    if (!pairEdges.has(key)) pairEdges.set(key, []);
    pairEdges.get(key).push(e);
  }
  for (const list of pairEdges.values()) {
    list.sort(
      (a, b) =>
        Number(a.typeOnly) - Number(b.typeOnly) ||
        a.line - b.line ||
        a.column - b.column ||
        compareStrings(a.from, b.from)
    );
  }
  const localAdjSorted = new Map(
    [...fileAdj.entries()].map(([k, set]) => [k, [...set].sort(compareStrings)])
  );
  const sccs = findStronglyConnectedComponents([...fileAdj.keys()], fileAdj);

  return sccs.map((files) => {
    const memberSet = new Set(files);
    const layers = [...new Set(files.map((f) => fileLayerByPath.get(f)).filter(Boolean))].sort(
      (a, b) => LAYER_ORDER.get(a) - LAYER_ORDER.get(b) || compareStrings(a, b)
    );
    const cycleNodes = findShortestClosedPath(files[0], memberSet, localAdjSorted, (x) => x);
    const transitions = [];
    if (cycleNodes) {
      for (let i = 0; i < cycleNodes.length; i += 1) {
        transitions.push([cycleNodes[i], cycleNodes[(i + 1) % cycleNodes.length]]);
      }
    }
    const witnessConcrete = [];
    const seenKeys = new Set();
    for (const [u, v] of transitions) {
      const pick = (pairEdges.get(`${u}\u0000${v}`) ?? [])[0];
      if (pick) {
        witnessConcrete.push(pick);
        seenKeys.add(`${pick.from}\u0000${pick.to}\u0000${pick.line}\u0000${pick.column}`);
      }
    }
    const sccEdges = crossEdges
      .filter((e) => memberSet.has(e.from) && memberSet.has(e.to))
      .sort(
        (a, b) =>
          Number(a.typeOnly) - Number(b.typeOnly) ||
          compareStrings(a.from, b.from) ||
          a.line - b.line ||
          compareStrings(a.to, b.to)
      );
    const exampleConcrete = [...witnessConcrete];
    for (const e of sccEdges) {
      if (exampleConcrete.length >= 12) break;
      const key = `${e.from}\u0000${e.to}\u0000${e.line}\u0000${e.column}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        exampleConcrete.push(e);
      }
    }
    const witnessLayerSequence = cycleNodes
      ? [...new Set([...cycleNodes, cycleNodes[0]].map((f) => fileLayerByPath.get(f)))]
      : layers;
    const closedFiles = cycleNodes ? [...cycleNodes, cycleNodes[0]] : files;
    const witnessEdges = witnessConcrete.map(concreteEdgeSummary);
    return {
      layers,
      memberLayers: [...layers],
      layerCount: layers.length,
      files: [...files],
      fileCount: files.length,
      memberCount: files.length,
      witnessFilePath: closedFiles,
      witnessLayerPath: witnessLayerSequence.length ? witnessLayerSequence : layers,
      witnessEdges,
      typeOnlyWitnessEdgeCount: witnessEdges.filter((e) => e.typeOnly).length,
      exampleEdges: exampleConcrete.map(concreteEdgeSummary),
    };
  });
}

function computeLayerProjectionCycles(crossEdges) {
  const layerAdj = new Map(CANONICAL_LAYERS.map((l) => [l, new Set()]));
  for (const e of crossEdges) {
    if (e.fromLayer !== e.toLayer) layerAdj.get(e.fromLayer)?.add(e.toLayer);
  }
  const layerAdjSorted = new Map(
    CANONICAL_LAYERS.map((l) => [
      l,
      [...(layerAdj.get(l) ?? [])].sort((a, b) => LAYER_ORDER.get(a) - LAYER_ORDER.get(b)),
    ])
  );
  const layerSccs = findStronglyConnectedComponents(CANONICAL_LAYERS, layerAdjSorted);
  return layerSccs.map((comp) => {
    const layers = [...comp].sort(
      (a, b) => LAYER_ORDER.get(a) - LAYER_ORDER.get(b) || compareStrings(a, b)
    );
    const memberSet = new Set(layers);
    const sequence = findShortestClosedPath(layers[0], memberSet, layerAdjSorted, (x) => x);
    const transitions = [];
    if (sequence) {
      for (let i = 0; i < sequence.length; i += 1) {
        transitions.push([sequence[i], sequence[(i + 1) % sequence.length]]);
      }
    }
    const sccEdges = crossEdges
      .filter((e) => memberSet.has(e.fromLayer) && memberSet.has(e.toLayer))
      .sort(
        (a, b) =>
          Number(a.typeOnly) - Number(b.typeOnly) ||
          compareStrings(a.from, b.from) ||
          a.line - b.line ||
          compareStrings(a.to, b.to)
      );
    const witnessConcrete = [];
    for (const [u, v] of transitions) {
      const pick = sccEdges.find((e) => e.fromLayer === u && e.toLayer === v);
      if (pick) witnessConcrete.push(pick);
    }
    return {
      layers,
      fileCount: new Set(sccEdges.flatMap((e) => [e.from, e.to])).size,
      witnessLayerPath: sequence ? [...sequence, sequence[0]] : layers,
      witnessEdges: witnessConcrete.map(concreteEdgeSummary),
      exampleEdges: sccEdges.slice(0, 12).map(concreteEdgeSummary),
    };
  });
}

function findShortestClosedPath(start, allowedSet, adjSortedMap, mapNeighbor) {
  const queue = [[start]];
  const visited = new Set([start]);
  while (queue.length > 0) {
    const pathSoFar = queue.shift();
    const last = pathSoFar[pathSoFar.length - 1];
    const nexts = (adjSortedMap.get(last) ?? []).filter((n) => allowedSet.has(n));
    for (const nxt of nexts) {
      if (nxt === start) return pathSoFar;
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push([...pathSoFar, nxt]);
      }
    }
  }
  return null;
}

export const AUDIT_RULES = Object.freeze([
  'string-codegen-candidate',
  'component-name-dispatch-candidate',
  'backend-reparse-candidate',
  'adapter-in-semantic-candidate',
]);

const RULE_ID_PREFIX = Object.freeze({
  'string-codegen-candidate': 'CG-STR',
  'component-name-dispatch-candidate': 'CG-CMP',
  'backend-reparse-candidate': 'CG-RPS',
  'adapter-in-semantic-candidate': 'CG-ADP',
});

function shortEvidence(text, maxLength = 140) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(0, maxLength - 3))}...`;
}

function isPlusBinary(node) {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === TS_API.SyntaxKind.PlusToken;
}

function concatChainHasString(node) {
  if (stringLikeText(node) !== null || ts.isTemplateExpression(node)) return true;
  if (isPlusBinary(node)) {
    return concatChainHasString(node.left) || concatChainHasString(node.right);
  }
  if (ts.isParenthesizedExpression(node)) return concatChainHasString(node.expression);
  return false;
}

function outermostConcat(node) {
  let parent = node.parent;
  while (parent && ts.isParenthesizedExpression(parent)) parent = parent.parent;
  return !(parent && isPlusBinary(parent));
}

function isLikelyDiagnosticContext(node) {
  let cur = node.parent;
  let steps = 0;
  while (cur && steps < 10) {
    if (ts.isThrowStatement(cur)) return true;
    if (ts.isNewExpression(cur) && /(?:^|\.)[A-Za-z0-9_]*Error$/.test(cur.expression.getText())) {
      return true;
    }
    if (ts.isCallExpression(cur)) {
      const callee = cur.expression.getText();
      if (
        /(?:^|\.)(?:error|warn|warning|log|info|debug|reject|addDiagnostic|reportDiagnostic)$/.test(
          callee
        )
      ) {
        return true;
      }
    }
    if (ts.isPropertyAssignment(cur) && ts.isIdentifier(cur.name)) {
      if (['message', 'reason', 'description'].includes(cur.name.text)) return true;
    }
    if (ts.isVariableStatement(cur) || ts.isReturnStatement(cur)) break;
    cur = cur.parent;
    steps += 1;
  }
  return false;
}

function looksLikeComponentName(literal) {
  if (typeof literal !== 'string') return false;
  if (literal.length < 2 || literal.length > 80) return false;
  if (/[\s'"`<>()[\]{}]/.test(literal)) return false;
  const pascal = /^[A-Z][A-Za-z0-9]*$/.test(literal) && /[a-z]/.test(literal);
  const kebab = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(literal);
  return pascal || kebab;
}

function rightmostNameText(expr, sourceFile) {
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  if (ts.isIdentifier(expr)) return expr.text;
  if (
    ts.isElementAccessExpression(expr) &&
    expr.argumentExpression &&
    stringLikeText(expr.argumentExpression) !== null
  ) {
    return stringLikeText(expr.argumentExpression);
  }
  return expr.getText(sourceFile);
}

function collectAdapterPackageNames(root, options = {}) {
  const names = new Set(options.adapterPackageNames ?? []);
  const bases = [];
  if (options.repoRoot) bases.push(path.resolve(options.repoRoot));
  let cur = path.resolve(root);
  for (let i = 0; i < 8; i += 1) {
    bases.push(cur);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  bases.push(REPO_ROOT);
  for (const base of new Set(bases)) {
    const adaptersDir = path.join(base, 'packages', 'adapters');
    try {
      if (!fs.statSync(adaptersDir).isDirectory()) continue;
      const entries = fs.readdirSync(adaptersDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const manifest = path.join(adaptersDir, entry.name, 'package.json');
        try {
          const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
          if (pkg && typeof pkg.name === 'string' && pkg.name.length > 0) names.add(pkg.name);
        } catch {
          // Ignore non-package directories under packages/adapters.
        }
      }
    } catch {
      // No packages/adapters directory at this base.
    }
  }
  return names;
}

function adapterImportKind(specifier, adapterNames) {
  for (const name of adapterNames) {
    if (specifier === name || specifier.startsWith(`${name}/`)) return 'adapter-package-import';
  }
  if (specifier.startsWith('@proto.ui/adapter-') || specifier.startsWith('@proto-ui/adapter-')) {
    return 'adapter-package-import';
  }
  if (/(?:^|\/)adapters\/[^/.][^/]*(?:\/|$)/.test(specifier)) return 'adapter-path-import';
  return null;
}

function auditSourceFiles(sources, astByPath, root, options) {
  const byRule = new Map(AUDIT_RULES.map((rule) => [rule, []]));
  const adapterNames = collectAdapterPackageNames(root, options);
  const K = TS_API.SyntaxKind;
  const equalityOps = new Set([
    K.EqualsEqualsEqualsToken,
    K.EqualsEqualsToken,
    K.ExclamationEqualsEqualsToken,
    K.ExclamationEqualsToken,
  ]);

  for (const source of sources) {
    const sf =
      astByPath.get(source.path) ??
      TS_API.createSourceFile(
        path.resolve(root, source.path),
        source.text,
        TS_API.ScriptTarget.Latest,
        true,
        scriptKindFor(source.path)
      );
    const assignment = getLayerAssignment(source.path);
    const { layer, subLayer, path: relPath } = { ...assignment, path: source.path };
    const lineTexts = source.text.split(/\r\n|\r|\n/);
    const push = (rule, node, kind, evidence, extra = {}) => {
      const { line, column } = lineAndColumn(sf, node.getStart(sf));
      byRule.get(rule).push({
        layer,
        subLayer,
        path: relPath,
        line,
        column,
        kind,
        evidence: shortEvidence(evidence, 140),
        ...extra,
      });
    };

    const visit = (node) => {
      if (layer === 'backend') {
        if (
          isPlusBinary(node) &&
          outermostConcat(node) &&
          concatChainHasString(node) &&
          node.operatorToken.kind === K.PlusToken
        ) {
          const diagnostic = isLikelyDiagnosticContext(node);
          push('string-codegen-candidate', node, 'string-concat', node.getText(sf), {
            context: diagnostic ? 'diagnostic-or-log' : 'code-emission',
            likelyDiagnostic: diagnostic,
          });
        } else if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind === K.PlusEqualsToken &&
          concatChainHasString(node.right)
        ) {
          const diagnostic = isLikelyDiagnosticContext(node);
          push('string-codegen-candidate', node, 'string-concat-assign', node.getText(sf), {
            context: diagnostic ? 'diagnostic-or-log' : 'code-emission',
            likelyDiagnostic: diagnostic,
          });
        } else if (ts.isTemplateExpression(node)) {
          const diagnostic = isLikelyDiagnosticContext(node);
          push('string-codegen-candidate', node, 'template-literal', node.getText(sf), {
            context: diagnostic ? 'diagnostic-or-log' : 'code-emission',
            likelyDiagnostic: diagnostic,
          });
        } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          const method = node.expression.name.text;
          const firstArgText = node.arguments.length > 0 ? stringLikeText(node.arguments[0]) : null;
          if (method === 'join' && firstArgText !== null && firstArgText.includes('\n')) {
            push('string-codegen-candidate', node, 'join-newline', node.getText(sf), {
              context: 'code-emission',
              likelyDiagnostic: false,
            });
          } else if (
            (method === 'replace' || method === 'replaceAll') &&
            node.arguments.length > 0
          ) {
            const diagnostic = isLikelyDiagnosticContext(node);
            push(
              'string-codegen-candidate',
              node,
              method === 'replaceAll' ? 'string-replace-all' : 'string-replace',
              node.getText(sf),
              {
                context: diagnostic ? 'diagnostic-or-log' : 'code-emission',
                likelyDiagnostic: diagnostic,
              }
            );
          }
        }

        if (ts.isCallExpression(node)) {
          let methodName = null;
          if (ts.isIdentifier(node.expression)) methodName = node.expression.text;
          else if (ts.isPropertyAccessExpression(node.expression)) {
            methodName = node.expression.name.text;
          }
          if (['createSourceFile', 'createProgram', 'createCompilerHost'].includes(methodName)) {
            push('backend-reparse-candidate', node, methodName, node.getText(sf), {
              callee: shortEvidence(node.expression.getText(sf), 80),
            });
          }
        }
      }

      if (ts.isSwitchStatement(node)) {
        const exprText = node.expression.getText(sf);
        const caseLiterals = [];
        for (const clause of node.caseBlock.clauses) {
          if (ts.isCaseClause(clause) && clause.expression) {
            const lit = stringLikeText(clause.expression);
            if (lit !== null) caseLiterals.push(lit);
          }
        }
        const exprRelated = /(?:component|prototype)/i.test(rightmostNameText(node.expression, sf));
        if (exprRelated || caseLiterals.some(looksLikeComponentName)) {
          const shown = caseLiterals
            .slice(0, 6)
            .map((s) => `'${s}'`)
            .join(', ');
          const suffix = caseLiterals.length > 6 ? ', ...' : '';
          push(
            'component-name-dispatch-candidate',
            node,
            'switch-dispatch',
            `switch (${shortEvidence(exprText, 40)}) { ${shown}${suffix} }`,
            {
              switchExpression: shortEvidence(exprText, 80),
              caseLiterals: caseLiterals.slice(0, 20).map((s) => shortEvidence(s, 60)),
              caseCount: caseLiterals.length,
            }
          );
        }
      } else if (ts.isBinaryExpression(node) && equalityOps.has(node.operatorToken.kind)) {
        const leftStr = stringLikeText(node.left);
        const rightStr = stringLikeText(node.right);
        if (leftStr !== null || rightStr !== null) {
          const literal = leftStr ?? rightStr;
          const otherIsLiteral = leftStr !== null && rightStr !== null;
          const otherExpr = leftStr !== null ? node.right : node.left;
          const otherName = rightmostNameText(otherExpr, sf);
          const exprText = node.getText(sf);
          if (/(?:component|prototype)/i.test(otherName)) {
            push('component-name-dispatch-candidate', node, 'property-literal-compare', exprText, {
              comparedName: shortEvidence(otherName, 60),
              literal: shortEvidence(literal, 60),
            });
          } else if (!otherIsLiteral && looksLikeComponentName(literal)) {
            push('component-name-dispatch-candidate', node, 'component-name-literal', exprText, {
              comparedName: shortEvidence(otherName, 60),
              literal: shortEvidence(literal, 60),
            });
          }
        }
      }

      if (layer === 'semantic' || layer === 'lowering') {
        if (
          (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) ||
          (ts.isExportDeclaration(node) &&
            node.moduleSpecifier &&
            ts.isStringLiteral(node.moduleSpecifier))
        ) {
          const specifier = node.moduleSpecifier.text;
          const aKind = adapterImportKind(specifier, adapterNames);
          if (aKind) {
            const lineText =
              lineTexts[node.getStart(sf) >= 0 ? lineAndColumn(sf, node.getStart(sf)).line - 1 : 0];
            push(
              'adapter-in-semantic-candidate',
              node,
              aKind,
              lineText || `import '${specifier}'`,
              {
                specifier,
                importKind: refKindLabel(node),
              }
            );
          }
        } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
          const specText = stringLikeText(node.arguments[0]);
          if (specText !== null) {
            const isDynamicImport = node.expression.kind === K.ImportKeyword;
            const isRequire =
              ts.isIdentifier(node.expression) && node.expression.text === 'require';
            if (isDynamicImport || isRequire) {
              const aKind = adapterImportKind(specText, adapterNames);
              if (aKind) {
                const lineNo = lineAndColumn(sf, node.getStart(sf)).line;
                push(
                  'adapter-in-semantic-candidate',
                  node,
                  aKind,
                  lineTexts[lineNo - 1] || `${specText}`,
                  {
                    specifier: specText,
                    importKind: isDynamicImport ? 'dynamic-import' : 'require',
                  }
                );
              }
            }
          }
        }
      }

      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  const ruleResults = {};
  const allFindings = [];
  for (const rule of AUDIT_RULES) {
    const items = byRule.get(rule);
    items.sort(
      (a, b) =>
        compareStrings(a.path, b.path) ||
        a.line - b.line ||
        a.column - b.column ||
        compareStrings(a.kind, b.kind) ||
        compareStrings(a.evidence, b.evidence)
    );
    const prefix = RULE_ID_PREFIX[rule];
    const findings = items.map((item, index) => {
      const id = `${prefix}-${String(index + 1).padStart(4, '0')}`;
      const ordered = {
        id,
        rule,
        layer: item.layer,
        subLayer: item.subLayer,
        path: item.path,
        line: item.line,
        kind: item.kind,
        evidence: item.evidence,
      };
      for (const [key, value] of Object.entries(item)) {
        if (!['layer', 'subLayer', 'path', 'line', 'column', 'kind', 'evidence'].includes(key)) {
          ordered[key] = value;
        }
      }
      return ordered;
    });

    const byKind = {};
    const byLayer = {};
    const fileCounts = new Map();
    for (const f of findings) {
      byKind[f.kind] = (byKind[f.kind] ?? 0) + 1;
      byLayer[f.layer] = (byLayer[f.layer] ?? 0) + 1;
      fileCounts.set(f.path, (fileCounts.get(f.path) ?? 0) + 1);
    }
    const byFile = [...fileCounts.entries()]
      .map(([filePath, count]) => ({ path: filePath, count }))
      .sort((a, b) => compareStrings(a.path, b.path));
    const topFiles = [...byFile]
      .sort((a, b) => b.count - a.count || compareStrings(a.path, b.path))
      .slice(0, 20);

    ruleResults[rule] = {
      count: findings.length,
      byKind: sortCountObject(byKind),
      byLayer: sortLayerCountObject(byLayer),
      filesAffected: byFile.length,
      byFile,
      topFiles,
      samples: findings.slice(0, 15),
    };
    if (rule === 'string-codegen-candidate') {
      const codeEmission = findings.filter((f) => !f.likelyDiagnostic).length;
      ruleResults[rule].likelyCodeEmission = codeEmission;
      ruleResults[rule].likelyDiagnosticOrLog = findings.length - codeEmission;
    }
    allFindings.push(...findings);
  }

  allFindings.sort(
    (a, b) =>
      compareStrings(a.path, b.path) ||
      a.line - b.line ||
      compareStrings(a.rule, b.rule) ||
      compareStrings(a.id, b.id)
  );

  return { byRule: ruleResults, findings: allFindings };
}

function refKindLabel(node) {
  if (ts.isImportDeclaration(node)) {
    return isTypeOnlyImportDeclaration(node) ? 'type-only-import' : 'value-import';
  }
  return node.isTypeOnly ? 'type-only-export' : 'export-from';
}

function sortCountObject(obj) {
  const out = {};
  for (const key of Object.keys(obj).sort(compareStrings)) out[key] = obj[key];
  return out;
}

function sortLayerCountObject(obj) {
  const out = {};
  for (const layer of CANONICAL_LAYERS) {
    if (obj[layer] !== undefined) out[layer] = obj[layer];
  }
  return out;
}

function readGitCommit(root) {
  try {
    const sha = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return /^[0-9a-f]{40}$/i.test(sha) ? sha : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/**
 * Full compiler layer graph and architecture baseline analysis.
 * Pure function of (input, options); deterministic ordering and no wall-clock fields.
 */
export function analyzeLayerGraph(input, options = {}) {
  const isBuiltGraph =
    input &&
    typeof input === 'object' &&
    Array.isArray(input.edges) &&
    Array.isArray(input.crossLayerEdges) &&
    Array.isArray(input.layers) &&
    input.files &&
    input.files[0] &&
    typeof input.files[0].layer === 'string';

  const graph = isBuiltGraph ? input : buildLayerGraph(input, options);
  const sources = graph.sources ?? collectCompilerSources(graph.root);
  const astByPath = graph.astByPath ?? new Map();

  const layers = graph.layers.map((l) => ({ ...l, filePaths: [...l.filePaths] }));
  const files = graph.files.map((f) => ({ ...f }));
  const edges = graph.edges.map((e) => ({ ...e }));
  const crossLayerEdges = graph.crossLayerEdges.map((e) => ({ ...e }));
  const layerPairs = graph.layerPairs.map((p) => ({ ...p }));
  const unresolvedImports = graph.unresolvedImports.map((u) => ({ ...u }));

  const disallowed = crossLayerEdges.filter(
    (e) => !(ALLOWED_LAYER_DIRECTIONS[e.fromLayer] ?? []).includes(e.toLayer)
  );
  const toViolation = (e) => ({
    kind: 'cross-layer',
    edgeKind: e.kind,
    from: e.from,
    to: e.to,
    fromLayer: e.fromLayer,
    toLayer: e.toLayer,
    fromSubLayer: e.fromSubLayer,
    toSubLayer: e.toSubLayer,
    line: e.line,
    column: e.column,
    specifier: e.specifier,
    typeOnly: e.typeOnly,
    syntax: e.syntax,
    reason: `Dependency ${e.fromLayer} -> ${e.toLayer} is outside ALLOWED_LAYER_DIRECTIONS.${e.fromLayer} (${(ALLOWED_LAYER_DIRECTIONS[e.fromLayer] ?? []).join(', ') || 'none allowed'})`,
  });
  const violationAll = disallowed.map(toViolation);
  const violationValue = violationAll.filter((v) => !v.typeOnly);
  const violationTypeOnly = violationAll.filter((v) => v.typeOnly);

  const dirMap = new Map();
  for (const v of violationAll) {
    const key = `${v.fromLayer}\u0000${v.toLayer}`;
    if (!dirMap.has(key)) {
      dirMap.set(key, {
        fromLayer: v.fromLayer,
        toLayer: v.toLayer,
        value: 0,
        typeOnly: 0,
        total: 0,
      });
    }
    const d = dirMap.get(key);
    d.total += 1;
    if (v.typeOnly) d.typeOnly += 1;
    else d.value += 1;
  }
  const byDirection = [...dirMap.values()].sort(
    (a, b) =>
      b.total - a.total ||
      compareStrings(a.fromLayer, b.fromLayer) ||
      compareStrings(a.toLayer, b.toLayer)
  );

  const pairViolationMap = new Map();
  for (const v of violationAll) {
    const key = `${v.from}\u0000${v.to}`;
    if (!pairViolationMap.has(key)) {
      pairViolationMap.set(key, {
        from: v.from,
        to: v.to,
        fromLayer: v.fromLayer,
        toLayer: v.toLayer,
        value: 0,
        typeOnly: 0,
        total: 0,
        lines: [],
      });
    }
    const p = pairViolationMap.get(key);
    p.total += 1;
    if (v.typeOnly) p.typeOnly += 1;
    else p.value += 1;
    p.lines.push(v.line);
  }
  const topFilePairs = [...pairViolationMap.values()]
    .map((p) => ({ ...p, lines: [...new Set(p.lines)].sort((a, b) => a - b).slice(0, 10) }))
    .sort(
      (a, b) => b.total - a.total || compareStrings(a.from, b.from) || compareStrings(a.to, b.to)
    )
    .slice(0, 20);

  const fileLayerByPath = new Map(files.map((f) => [f.path, f.layer]));
  const valueCycleData = analyzeCyclesForEdges(
    crossLayerEdges.filter((e) => !e.typeOnly),
    fileLayerByPath
  );
  const allCycleData = analyzeCyclesForEdges(crossLayerEdges, fileLayerByPath);

  const audit = auditSourceFiles(sources, astByPath, graph.root, options);

  const reasonMap = new Map();
  for (const u of unresolvedImports) {
    if (!reasonMap.has(u.reason)) {
      reasonMap.set(u.reason, { reason: u.reason, count: 0, explanation: u.explanation });
    }
    reasonMap.get(u.reason).count += 1;
  }
  const byReason = {};
  const reasonsExplained = [...reasonMap.values()]
    .sort((a, b) => b.count - a.count || compareStrings(a.reason, b.reason))
    .map((r) => {
      byReason[r.reason] = r.count;
      return r;
    });

  const byLayerAssignment = {};
  for (const layer of CANONICAL_LAYERS) {
    byLayerAssignment[layer] = layers.find((l) => l.layer === layer)?.files ?? 0;
  }
  const assignedFiles = files.filter((f) => CANONICAL_LAYER_SET.has(f.layer)).length;
  const otherBucketFiles = files.filter(
    (f) => !CANONICAL_LAYER_SET.has(f.layer) || f.layer === 'other' || f.layer === 'unknown'
  ).length;

  const commit =
    options.commit !== undefined
      ? options.commit
      : input && typeof input === 'object' && input.commit !== undefined
        ? input.commit
        : readGitCommit(graph.root);

  const totals = {
    ...graph.totals,
    externalPackages: graph.externalPackages.length,
    crossLayerViolations: violationAll.length,
    crossLayerValueViolations: violationValue.length,
    crossLayerTypeOnlyViolations: violationTypeOnly.length,
    valueCycles: valueCycleData.cycles.length,
    allEdgeCycles: allCycleData.cycles.length,
    findings: audit.findings.length,
  };

  return {
    schemaVersion: 1,
    tool: 'compiler-layer-graph',
    root: graph.root,
    rootDisplay: graph.rootDisplay ?? displayRoot(graph.root),
    commit,
    totals,
    layerAssignment: {
      scannedFiles: graph.fileCount,
      assignedFiles,
      assignmentComplete: assignedFiles === graph.fileCount && otherBucketFiles === 0,
      otherBucketFiles,
      byLayer: byLayerAssignment,
    },
    canonicalLayers: [...CANONICAL_LAYERS],
    allowedLayerDirections: Object.fromEntries(
      Object.entries(ALLOWED_LAYER_DIRECTIONS).map(([k, v]) => [k, [...v]])
    ),
    layerMapping: LAYER_MAPPING_DOC,
    layers,
    files,
    edges,
    crossLayerEdges,
    layerPairs,
    violations: {
      value: violationValue,
      typeOnly: violationTypeOnly,
      all: violationAll,
      summary: {
        total: violationAll.length,
        value: violationValue.length,
        typeOnly: violationTypeOnly.length,
        byDirection,
        topFilePairs,
        topEdges: violationAll.slice(0, 30),
      },
    },
    cycles: {
      value: valueCycleData.cycles,
      all: allCycleData.cycles,
      summary: {
        value: valueCycleData.cycles.length,
        all: allCycleData.cycles.length,
        layerProjectionValue: valueCycleData.layerProjectionCycles.length,
        layerProjectionAll: allCycleData.layerProjectionCycles.length,
      },
      layerProjection: {
        value: valueCycleData.layerProjectionCycles,
        all: allCycleData.layerProjectionCycles,
      },
    },
    unresolvedImports,
    unresolvedSummary: {
      total: unresolvedImports.length,
      byReason: sortCountObject(byReason),
      reasonsExplained,
    },
    externalImports: Object.fromEntries(
      Object.keys(graph.externalImports)
        .sort(compareStrings)
        .map((k) => [k, [...graph.externalImports[k]]])
    ),
    externalPackages: graph.externalPackages.map((p) => ({
      name: p.name,
      fileCount: p.fileCount,
      files: [...p.files],
    })),
    audit: {
      total: audit.findings.length,
      byRule: audit.byRule,
    },
    findings: audit.findings,
  };
}

const MERMAID_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '"': '#quot;',
  '<': '#lt;',
  '>': '#gt;',
});

export function escapeMermaidLabel(text) {
  return String(text)
    .replace(/&|"|<|>/g, (ch) => MERMAID_ESCAPE_MAP[ch])
    .replace(/[\r\n]+/g, ' ');
}

function mermaidNodeId(layer) {
  return `L_${layer.replace(/[^A-Za-z0-9_]/g, '_')}`;
}

function pairEdgeLabel(pair) {
  if (pair.value > 0 && pair.typeOnly > 0) return `${pair.value} value, ${pair.typeOnly} type`;
  if (pair.value > 0) return `${pair.value} value`;
  return `${pair.typeOnly} type-only`;
}

/** Render canonical layers and labeled cross-layer edges as a Mermaid flowchart. */
export function renderMermaid(input) {
  const data = typeof input === 'string' ? analyzeLayerGraph(input) : input;
  const layersByName = new Map(data.layers.map((l) => [l.layer, l]));
  const lines = [
    'flowchart LR',
    '  %% Canonical compiler layers; arrows point from importing layer to imported layer.',
  ];
  for (const name of CANONICAL_LAYERS) {
    const layer = layersByName.get(name) ?? {
      layer: name,
      files: 0,
      lines: 0,
      bytes: 0,
    };
    const label = escapeMermaidLabel(
      `${layer.layer} (files: ${layer.files}, lines: ${layer.lines})`
    );
    lines.push(`  ${mermaidNodeId(layer.layer)}["${label}"]`);
  }
  const pairs = [...data.layerPairs].sort(
    (a, b) =>
      LAYER_ORDER.get(a.fromLayer) - LAYER_ORDER.get(b.fromLayer) ||
      LAYER_ORDER.get(a.toLayer) - LAYER_ORDER.get(b.toLayer)
  );
  for (const pair of pairs) {
    if (pair.total <= 0) continue;
    lines.push(
      `  ${mermaidNodeId(pair.fromLayer)} -->|"${escapeMermaidLabel(pairEdgeLabel(pair))}"| ${mermaidNodeId(pair.toLayer)}`
    );
  }
  return `${lines.join('\n')}\n`;
}

export function renderJson(input) {
  const data = typeof input === 'string' || input === undefined ? analyzeLayerGraph(input) : input;
  return `${JSON.stringify(data, null, 2)}\n`;
}

function mdInlineCode(text, maxLength = 120) {
  const raw = shortEvidence(String(text).replaceAll('`', "'"), maxLength)
    .replaceAll('|', '\\|')
    .replaceAll('\n', ' ');
  return `\`${raw}\``;
}

function mdCell(text) {
  return String(text).replaceAll('|', '\\|').replace(/\r?\n/g, ' ');
}

function renderCycleSection(lines, title, cycles, valueFileKeys) {
  lines.push(`### ${title}`, '');
  if (cycles.length === 0) {
    lines.push('None.', '');
    return;
  }
  for (let i = 0; i < cycles.length; i += 1) {
    const cycle = cycles[i];
    const alsoValue = valueFileKeys.has(cycle.files.join('|'));
    const valueText = alsoValue ? 'yes' : 'no (closed by type-only import edge(s))';
    lines.push(
      `${i + 1}. Member layers: ${cycle.layers.map((l) => mdInlineCode(l)).join(', ')} (${cycle.layerCount} layers, ${cycle.fileCount} files; in value-only graph: ${valueText})`
    );
    lines.push(`   - Member files: ${cycle.files.map((f) => mdInlineCode(f)).join(', ')}`);
    lines.push(
      `   - Witness file cycle: ${cycle.witnessFilePath.map((f) => mdInlineCode(f)).join(' -> ')}`
    );
    for (const edge of cycle.witnessEdges) {
      lines.push(
        `   - Import edge: ${mdInlineCode(`${edge.from}:${edge.line}`)} -> ${mdInlineCode(edge.to)} (${mdInlineCode(`${edge.fromLayer} -> ${edge.toLayer}`)}, ${edge.typeOnly ? 'type-only' : 'value'}, ${mdInlineCode(edge.specifier, 60)})`
      );
    }
  }
  lines.push('');
}

/** Render a self-contained Markdown baseline report including a Mermaid block. */
export function renderMarkdown(input) {
  const isAnalysis =
    input &&
    typeof input === 'object' &&
    input.violations &&
    input.cycles &&
    input.audit &&
    Array.isArray(input.findings);
  const data = isAnalysis ? input : analyzeLayerGraph(input);

  const lines = [];
  lines.push('# Compiler Layer Dependency & Violation Graph', '');
  lines.push(
    `- Root directory: ${mdInlineCode(data.rootDisplay)} (absolute: ${mdInlineCode(data.root, 200)})`
  );
  lines.push(`- Commit: ${mdInlineCode(data.commit, 60)}`);
  lines.push(
    `- Totals: **${data.totals.files}** files, **${data.totals.lines}** physical lines, **${data.totals.bytes}** bytes (${data.totals.nonBlankLines} non-blank lines)`
  );
  lines.push(
    `- Layer assignment: **${data.layerAssignment.assignedFiles} / ${data.layerAssignment.scannedFiles}** files assigned to canonical layers (complete: ${data.layerAssignment.assignmentComplete ? 'yes' : 'NO'}, \`other\`/\`unknown\` bucket files: ${data.layerAssignment.otherBucketFiles})`
  );
  lines.push(
    `- Internal resolved edges: ${data.totals.internalEdges} (${data.totals.valueEdges} value, ${data.totals.typeOnlyEdges} type-only); cross-layer edges: ${data.totals.crossLayerEdges} (${data.totals.crossLayerValueEdges} value, ${data.totals.crossLayerTypeOnlyEdges} type-only)`
  );
  lines.push(
    `- Cross-layer direction violations: **${data.violations.summary.total}** (${data.violations.summary.value} value, ${data.violations.summary.typeOnly} type-only)`
  );
  lines.push(
    `- Layer dependency cycles (Tarjan SCC): value-only graph **${data.cycles.summary.value}**, all-edge graph **${data.cycles.summary.all}**`
  );
  lines.push(
    `- Heuristic audit findings: **${data.audit.total}** across ${AUDIT_RULES.length} rules; unresolved relative imports: ${data.unresolvedSummary.total} (explained below)`
  );
  lines.push('');

  lines.push('## Canonical layer mapping', '');
  lines.push(
    `Canonical layers: ${CANONICAL_LAYERS.map((l) => mdInlineCode(l)).join(', ')}. No \`other\` or \`unknown\` bucket exists.`
  );
  lines.push('');
  lines.push('| Rule | Layer / subLayer | Pattern | Meaning |');
  lines.push('| --- | --- | --- | --- |');
  for (const rule of LAYER_MAPPING_DOC.rules) {
    lines.push(
      `| ${mdInlineCode(rule.rule)} | ${mdInlineCode(`${rule.layer} / ${rule.subLayer}`)} | ${mdInlineCode(rule.pattern, 160)} | ${mdCell(rule.description)} |`
    );
  }
  lines.push('');

  lines.push('## Per-layer metrics', '');
  lines.push(
    '| Layer | Files | Lines | Non-blank lines | Bytes | In (value) | Out (value) | In (all) | Out (all) |'
  );
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  let totInV = 0;
  let totOutV = 0;
  let totInAll = 0;
  let totOutAll = 0;
  for (const layer of data.layers) {
    totInV += layer.incomingValue;
    totOutV += layer.outgoingValue;
    totInAll += layer.incomingTotal;
    totOutAll += layer.outgoingTotal;
    lines.push(
      `| ${mdInlineCode(layer.layer)} | ${layer.files} | ${layer.lines} | ${layer.nonBlankLines} | ${layer.bytes} | ${layer.incomingValue} | ${layer.outgoingValue} | ${layer.incomingTotal} | ${layer.outgoingTotal} |`
    );
  }
  lines.push(
    `| **Total** | **${data.totals.files}** | **${data.totals.lines}** | **${data.totals.nonBlankLines}** | **${data.totals.bytes}** | **${totInV}** | **${totOutV}** | **${totInAll}** | **${totOutAll}** |`
  );
  lines.push('');
  lines.push('Sub-layer file distribution:', '');
  for (const layer of data.layers) {
    const subs = Object.entries(layer.subLayers).map(
      ([sub, count]) => `${mdInlineCode(sub)}=${count}`
    );
    lines.push(`- ${mdInlineCode(layer.layer)}: ${subs.length ? subs.join(', ') : 'none'}`);
  }
  lines.push('');

  lines.push('## Cross-layer direction analysis', '');
  lines.push('Allowed cross-layer directions (`ALLOWED_LAYER_DIRECTIONS`):', '');
  for (const layer of CANONICAL_LAYERS) {
    const allowed = ALLOWED_LAYER_DIRECTIONS[layer];
    lines.push(
      `- ${mdInlineCode(layer)} -> ${allowed.length ? allowed.map((l) => mdInlineCode(l)).join(', ') : '(no cross-layer dependencies allowed)'}`
    );
  }
  lines.push('');
  lines.push(
    `Violations: **${data.violations.summary.total}** total (**${data.violations.summary.value}** value edges, **${data.violations.summary.typeOnly}** type-only edges).`
  );
  lines.push('');
  if (data.violations.summary.byDirection.length > 0) {
    lines.push('| From layer | To layer | Value violations | Type-only violations | Total |');
    lines.push('| --- | --- | ---: | ---: | ---: |');
    for (const d of data.violations.summary.byDirection) {
      lines.push(
        `| ${mdInlineCode(d.fromLayer)} | ${mdInlineCode(d.toLayer)} | ${d.value} | ${d.typeOnly} | ${d.total} |`
      );
    }
    lines.push('');
    lines.push('Top violating file pairs:', '');
    lines.push('| From file | To file | Value | Type-only | Total | Import lines |');
    lines.push('| --- | --- | ---: | ---: | ---: | --- |');
    for (const p of data.violations.summary.topFilePairs.slice(0, 20)) {
      lines.push(
        `| ${mdInlineCode(p.from)} | ${mdInlineCode(p.to)} | ${p.value} | ${p.typeOnly} | ${p.total} | ${p.lines.map((n) => mdInlineCode(String(n), 10)).join(', ')} |`
      );
    }
    lines.push('');
    lines.push('Representative concrete violating edges (file:line):', '');
    for (const v of data.violations.summary.topEdges.slice(0, 20)) {
      lines.push(
        `- ${mdInlineCode(`${v.from}:${v.line}`)} -> ${mdInlineCode(v.to)} (${v.edgeKind === 'value' ? 'value' : 'type-only'}, ${mdInlineCode(v.specifier, 50)}): ${mdCell(v.reason)}`
      );
    }
  } else {
    lines.push('No cross-layer direction violations.', '');
  }
  lines.push('');

  lines.push('## Layer dependency cycles (Tarjan SCC)', '');
  const valueFileKeys = new Set(data.cycles.value.map((c) => c.files.join('|')));
  renderCycleSection(
    lines,
    `Value-only cross-layer cycles (${data.cycles.value.length})`,
    data.cycles.value,
    valueFileKeys
  );
  renderCycleSection(
    lines,
    `All-edge (value + type-only) cross-layer cycles (${data.cycles.all.length})`,
    data.cycles.all,
    valueFileKeys
  );
  lines.push(
    `Cross-layer file-cycle SCCs are computed on file nodes using only cross-layer import edges (so every reported cycle is a concrete closed file-to-file import loop spanning layers). Coarse layer-node projection SCC counts (reference): value-only ${data.cycles.layerProjection.value.length}, all-edge ${data.cycles.layerProjection.all.length}.`
  );
  lines.push('');

  lines.push('## Heuristic audit findings', '');
  lines.push('| Rule | Findings | By kind | Top file (count) |');
  lines.push('| --- | ---: | --- | --- |');
  for (const rule of AUDIT_RULES) {
    const info = data.audit.byRule[rule];
    const kinds = Object.entries(info.byKind)
      .map(([k, n]) => `${k}: ${n}`)
      .join(', ');
    const top = info.topFiles[0] ? `${info.topFiles[0].path} (${info.topFiles[0].count})` : 'none';
    lines.push(
      `| ${mdInlineCode(rule)} | ${info.count} | ${mdCell(kinds || 'none')} | ${mdInlineCode(top)} |`
    );
  }
  lines.push('');
  for (const rule of AUDIT_RULES) {
    const info = data.audit.byRule[rule];
    lines.push(`### ${mdInlineCode(rule)} — ${info.count} findings`, '');
    lines.push(
      `Affected files: ${info.filesAffected}; layers: ${
        Object.entries(info.byLayer)
          .map(([k, n]) => `${k}: ${n}`)
          .join(', ') || 'none'
      }.`
    );
    if (rule === 'string-codegen-candidate') {
      lines.push(
        `Context split (heuristic): likely code-emission **${info.likelyCodeEmission}**, likely diagnostic/log **${info.likelyDiagnosticOrLog}**.`
      );
    }
    lines.push('');
    if (info.topFiles.length > 0) {
      lines.push(`Top ${Math.min(20, info.topFiles.length)} files by finding count:`, '');
      lines.push('| File | Findings |');
      lines.push('| --- | ---: |');
      for (const f of info.topFiles) {
        lines.push(`| ${mdInlineCode(f.path)} | ${f.count} |`);
      }
      lines.push('');
    }
    if (info.samples.length > 0) {
      lines.push('Sample findings (stable IDs):', '');
      for (const f of info.samples.slice(0, 10)) {
        lines.push(
          `- ${mdInlineCode(f.id)} ${mdInlineCode(`${f.path}:${f.line}`)} [${mdInlineCode(f.kind)}] (${mdInlineCode(`${f.layer}/${f.subLayer}`)}): ${mdInlineCode(f.evidence, 120)}`
        );
      }
      lines.push('');
    }
  }

  lines.push('## Unresolved relative imports and external packages', '');
  lines.push(
    `Unresolved relative imports (${data.unresolvedSummary.total}): none are silently dropped; each carries a reason and explanation.`
  );
  lines.push('');
  if (data.unresolvedSummary.reasonsExplained.length > 0) {
    lines.push('| Reason | Count | Explanation |');
    lines.push('| --- | ---: | --- |');
    for (const r of data.unresolvedSummary.reasonsExplained) {
      lines.push(`| ${mdInlineCode(r.reason)} | ${r.count} | ${mdCell(r.explanation)} |`);
    }
    lines.push('');
    for (const u of data.unresolvedImports.slice(0, 15)) {
      lines.push(
        `- ${mdInlineCode(`${u.path}:${u.line}`)} -> ${mdInlineCode(u.specifier)} (${u.kind}, reason: ${mdInlineCode(u.reason)}${u.resolvedPath ? `, resolved: ${mdInlineCode(u.resolvedPath, 80)}` : ''})`
      );
    }
    lines.push('');
  }
  if (data.externalPackages.length > 0) {
    lines.push('Top external package specifiers (per-file deduplicated):', '');
    lines.push('| Package | Files importing |');
    lines.push('| --- | ---: |');
    for (const pkg of data.externalPackages.slice(0, 20)) {
      lines.push(`| ${mdInlineCode(pkg.name)} | ${pkg.fileCount} |`);
    }
    lines.push('');
  }

  lines.push('## Mermaid layer dependency graph', '');
  lines.push('```mermaid');
  lines.push(renderMermaid(data).trimEnd());
  lines.push('```', '');
  return lines.join('\n');
}

const USAGE = [
  'Usage: node scripts/analysis/compiler-layer-graph.mjs [options]',
  '  --root <dir>                 Source root to scan (default: packages/compiler/src)',
  '  --format markdown|json|mermaid  Output format (default: markdown)',
  '  --out <file>                 Write output atomically to file instead of stdout',
  '  --fail-on-violations         Exit 1 if cross-layer violations or layer cycles > 0',
  '  --help, -h                   Show this help',
].join('\n');

class CliUsageError extends Error {}

export function parseCliArgs(argv) {
  const opts = {
    root: undefined,
    format: 'markdown',
    out: undefined,
    failOnViolations: false,
    help: false,
  };
  const takeValue = (args, index, flag, inlineValue) => {
    if (inlineValue !== undefined) {
      if (inlineValue === '') throw new CliUsageError(`${flag} requires a non-empty value`);
      return { value: inlineValue, nextIndex: index };
    }
    const next = args[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new CliUsageError(`${flag} requires a value`);
    }
    return { value: next, nextIndex: index + 1 };
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);

    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (flag === '--fail-on-violations' && eq === -1) {
      opts.failOnViolations = true;
    } else if (flag === '--root') {
      const res = takeValue(argv, i, flag, inlineValue);
      opts.root = res.value;
      i = res.nextIndex;
    } else if (flag === '--format') {
      const res = takeValue(argv, i, flag, inlineValue);
      if (!['markdown', 'json', 'mermaid'].includes(res.value)) {
        throw new CliUsageError(
          `invalid --format "${res.value}" (expected markdown, json, or mermaid)`
        );
      }
      opts.format = res.value;
      i = res.nextIndex;
    } else if (flag === '--out') {
      const res = takeValue(argv, i, flag, inlineValue);
      opts.out = res.value;
      i = res.nextIndex;
    } else {
      throw new CliUsageError(`unexpected argument "${arg}"`);
    }
  }
  return opts;
}

function atomicWriteFileSync(targetPath, content) {
  const absTarget = path.resolve(targetPath);
  const dir = path.dirname(absTarget);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(absTarget)}.tmp-${process.pid}`);
  let wrote = false;
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    wrote = true;
    fs.renameSync(tmpPath, absTarget);
  } finally {
    if (wrote) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Best-effort cleanup of temp file after rename.
      }
    }
  }
}

export function runCli(argv = process.argv.slice(2), io = null) {
  const streams = io ?? {
    stdout: process.stdout,
    stderr: process.stderr,
    cwd: process.cwd(),
  };
  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (error) {
    if (error instanceof CliUsageError) {
      streams.stderr.write(`compiler-layer-graph: ${error.message}\n${USAGE}\n`);
      return 64;
    }
    throw error;
  }

  if (opts.help) {
    streams.stdout.write(`${USAGE}\n`);
    return 0;
  }

  let root;
  if (opts.root !== undefined) {
    root = path.resolve(streams.cwd ?? process.cwd(), opts.root);
  } else {
    const cwdDefault = path.resolve(streams.cwd ?? process.cwd(), 'packages/compiler/src');
    root = fs.existsSync(cwdDefault) ? cwdDefault : defaultCompilerSrcRoot();
  }
  try {
    if (!fs.statSync(root).isDirectory()) {
      streams.stderr.write(`compiler-layer-graph: --root is not a directory: ${root}\n`);
      return 64;
    }
  } catch {
    streams.stderr.write(`compiler-layer-graph: --root directory not found: ${root}\n`);
    return 64;
  }

  try {
    const analysis = analyzeLayerGraph(root);
    const output =
      opts.format === 'json'
        ? renderJson(analysis)
        : opts.format === 'mermaid'
          ? renderMermaid(analysis)
          : renderMarkdown(analysis);

    if (opts.out !== undefined) {
      atomicWriteFileSync(path.resolve(streams.cwd ?? process.cwd(), opts.out), output);
    } else {
      streams.stdout.write(output);
    }

    const hasViolationsOrCycles =
      analysis.violations.all.length > 0 ||
      analysis.cycles.value.length > 0 ||
      analysis.cycles.all.length > 0;
    return opts.failOnViolations && hasViolationsOrCycles ? 1 : 0;
  } catch (error) {
    streams.stderr.write(`compiler-layer-graph: ${error?.message ?? String(error)}\n`);
    return 1;
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (import.meta.url === invokedPath) {
  process.exitCode = runCli(process.argv.slice(2));
}
