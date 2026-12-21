// Every runtime helper identifier named by a generated native module must be
// exported by that target's support/prelude module. Each target is checked
// against its own support surface, with controls for missing helpers and
// target-spelling mismatches.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { externBindings } from './golden/harness.mjs';
import {
  contextProvider,
  contextReader,
  dynamicSelection,
  latchedVersion,
  lifecycleCounter,
  localCounter,
  nativeTaskCounter,
  orderedSignalLedger,
} from './fixtures/backend-programs.ts';
import {
  flutterDelayProbe,
  flutterGlobalPointerProbe,
  flutterListBoundaryProbe,
  flutterPresenceProbe,
  flutterViewTaskProbe,
} from './fixtures/flutter-segment-programs.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const tsSupportPrefix = '@proto.ui/compiler/support/';

function emitFor(emit, ir, target) {
  const bindings = externBindings(ir, target);
  return emit(ir, Object.keys(bindings).length ? { bindings } : {});
}

function compileFixture(relativePath, publicName, exportName) {
  const fileName = fileURLToPath(new URL(`./fixtures/${relativePath}`, import.meta.url));
  const fixtureDirectory = relativePath.split('/')[0];
  const project = fileURLToPath(
    new URL(`./fixtures/${fixtureDirectory}/tsconfig.json`, import.meta.url)
  );
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    project,
  });
  const produced = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(
    produced.status,
    'produced',
    `${relativePath} (${exportName}): ${JSON.stringify(produced.diagnostics)}`
  );
  return produced.component;
}

let sourceFixtures;
function loadSourceFixtures() {
  if (!sourceFixtures) {
    sourceFixtures = {
      material: compileFixture(
        'authoring-material/material.proto.ts.txt',
        'BlurPanel',
        'BlurPanel'
      ),
      overlay: compileFixture('authoring-overlay/overlay.proto.ts.txt', 'Layers', 'default'),
      presentation: compileFixture(
        'authoring-presentation/presentation.proto.ts.txt',
        'Presentation',
        'default'
      ),
      presentationExact: compileFixture(
        'authoring-presentation/presentation.proto.ts.txt',
        'Exact',
        'Exact'
      ),
      nativeLabel: compileFixture(
        'authoring-native-traits/traits.proto.ts.txt',
        'NativeControlLabel',
        'NativeControlLabel'
      ),
      stateEditor: compileFixture(
        'authoring-flutter-boundaries/boundaries.proto.ts.txt',
        'StateEditor',
        'StateEditor'
      ),
      controlledNumber: compileFixture(
        'authoring-flutter-boundaries/boundaries.proto.ts.txt',
        'ControlledNumber',
        'ControlledNumber'
      ),
    };
  }
  return sourceFixtures;
}

// ---------------------------------------------------------------------------
// TypeScript-family support modules are real ESM modules.
// ---------------------------------------------------------------------------

const tsSupportModules = new Map();

async function loadTsSupportModule(specifier) {
  if (!tsSupportModules.has(specifier)) tsSupportModules.set(specifier, import(specifier));
  try {
    return await tsSupportModules.get(specifier);
  } catch (error) {
    throw new Error(
      `[typescript] missing support module ${specifier}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

function parseTypeScriptSupportImports(output, fileName) {
  const sourceFile = ts.createSourceFile(fileName, output, ts.ScriptTarget.ESNext, true);
  const imports = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const moduleSpecifier = statement.moduleSpecifier.text;
    if (!moduleSpecifier.startsWith(tsSupportPrefix)) continue;
    const clause = statement.importClause;
    if (!clause) {
      imports.push({ moduleSpecifier, exported: null, local: null });
      continue;
    }
    if (clause.isTypeOnly) continue;
    if (clause.name) {
      imports.push({ moduleSpecifier, exported: 'default', local: clause.name.text });
    }
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (element.isTypeOnly) continue;
        imports.push({
          moduleSpecifier,
          exported: (element.propertyName ?? element.name).text,
          local: element.name.text,
        });
      }
    } else if (bindings && ts.isNamespaceImport(bindings)) {
      imports.push({ moduleSpecifier, exported: null, local: bindings.name.text });
    }
  }
  return imports;
}

async function validateTypeScriptSupport(output, target) {
  const fileName = target === 'react' ? 'generated.tsx' : 'generated.ts';
  const imported = parseTypeScriptSupportImports(output, fileName);
  const referenced = new Set();
  for (const item of imported) {
    const namespace = await loadTsSupportModule(item.moduleSpecifier);
    if (item.exported === null) continue;
    if (!Object.hasOwn(namespace, item.exported)) {
      throw new Error(
        `[${target}] missing support helper ${item.exported} from ${item.moduleSpecifier}`
      );
    }
    referenced.add(item.exported);
  }
  return referenced;
}

// ---------------------------------------------------------------------------
// GPUI prelude: parse the support crate's Rust module exports statically.
// ---------------------------------------------------------------------------

const rustTopDecl =
  /^(?:#\[[^\]]*\]\s*)*pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type|const|static)\s+([A-Za-z_][A-Za-z0-9_]*)/;
const rustIndentedDecl =
  /^ {4}(?:#\[[^\]]*\]\s*)*pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type|const|static)\s+([A-Za-z_][A-Za-z0-9_]*)/;
const rustPubModFile = /^pub\s+mod\s+([A-Za-z_][A-Za-z0-9_]*)\s*;/gm;
const rustPubModInline = /^pub\s+mod\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/gm;
const rustPubUseList = /^pub\s+use\s+([A-Za-z_][A-Za-z0-9_]*)::\{([^}]*)\}\s*;/gm;
const rustPubUseSingle =
  /^pub\s+use\s+([A-Za-z_][A-Za-z0-9_]*)::([A-Za-z_][A-Za-z0-9_]*)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?\s*;/gm;

function stripRustCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      out += ' ';
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\') {
          if (source[i + 1] === '\n') out += '\n';
          i += 2;
          continue;
        }
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i++;
      out += ' ';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function rustBraceBlock(source, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(openIndex + 1, i);
  }
  throw new Error('[gpui] unterminated support module block');
}

function rustLineExports(source, pattern) {
  const exports = new Set();
  for (const line of source.split('\n')) {
    const match = pattern.exec(line);
    if (match) exports.add(match[1]);
  }
  return exports;
}

function readGpuiSupportModel() {
  const supportUrl = new URL('../support/gpui/src/', import.meta.url);
  const libText = stripRustCommentsAndStrings(readFileSync(new URL('lib.rs', supportUrl), 'utf8'));
  const fileExports = new Map();
  for (const entry of readdirSync(supportUrl)) {
    if (!entry.endsWith('.rs') || entry === 'lib.rs') continue;
    fileExports.set(
      entry.slice(0, -3),
      rustLineExports(
        stripRustCommentsAndStrings(readFileSync(new URL(entry, supportUrl), 'utf8')),
        rustTopDecl
      )
    );
  }

  const rootExports = rustLineExports(libText, rustTopDecl);
  const modules = new Map();
  for (const match of libText.matchAll(rustPubModFile)) {
    const name = match[1];
    const exports = fileExports.get(name);
    if (!exports) throw new Error(`[gpui] missing support module file ${name}.rs`);
    modules.set(name, exports);
  }
  for (const match of libText.matchAll(rustPubModInline)) {
    const name = match[1];
    const open = match.index + match[0].length - 1;
    const block = rustBraceBlock(libText, open);
    const exports = new Set();
    for (const line of block.split('\n')) {
      const inner = rustIndentedDecl.exec(line);
      if (inner) exports.add(inner[1]);
    }
    modules.set(name, exports);
  }

  for (const match of libText.matchAll(rustPubUseList)) {
    const [, sourceModule, list] = match;
    const sourceExports = fileExports.get(sourceModule);
    if (!sourceExports) throw new Error(`[gpui] missing support module ${sourceModule}`);
    for (const raw of list.split(',')) {
      const item = raw.trim();
      if (!item) continue;
      const parsed = /^([A-Za-z_][A-Za-z0-9_]*)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?$/.exec(item);
      if (!parsed) throw new Error(`[gpui] unsupported support re-export ${item}`);
      const [, name, alias] = parsed;
      if (name === 'self') {
        rootExports.add(alias ?? sourceModule);
        continue;
      }
      if (!sourceExports.has(name)) {
        throw new Error(`[gpui] missing support helper ${sourceModule}::${name}`);
      }
      rootExports.add(alias ?? name);
    }
  }
  for (const match of libText.matchAll(rustPubUseSingle)) {
    const [, sourceModule, name, alias] = match;
    const sourceExports = fileExports.get(sourceModule);
    if (!sourceExports || !sourceExports.has(name)) {
      throw new Error(`[gpui] missing support helper ${sourceModule}::${name}`);
    }
    rootExports.add(alias ?? name);
  }
  return { rootExports, modules };
}

const gpuiSupportModel = readGpuiSupportModel();

function splitRustUseList(text) {
  const items = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (ch === ',' && depth === 0) {
      items.push(text.slice(start, i));
      start = i + 1;
    }
  }
  items.push(text.slice(start));
  return items.map((item) => item.trim()).filter(Boolean);
}

function validateRustSupportSegments(target, segments, aliasTarget) {
  if (aliasTarget.kind === 'module') {
    const exports = gpuiSupportModel.modules.get(aliasTarget.name);
    if (!exports) throw new Error(`[${target}] missing support module ${aliasTarget.name}`);
    if (!exports.has(segments[0])) {
      throw new Error(
        `[${target}] missing support helper ${aliasTarget.name}::${segments.join('::')}`
      );
    }
    return;
  }
  if (aliasTarget.kind === 'export') return;
  const [first, second] = segments;
  if (gpuiSupportModel.modules.has(first)) {
    if (segments.length === 1) return;
    if (!gpuiSupportModel.modules.get(first).has(second)) {
      throw new Error(`[${target}] missing support helper ${segments.join('::')}`);
    }
    return;
  }
  if (!gpuiSupportModel.rootExports.has(first)) {
    throw new Error(`[${target}] missing support helper ${segments.join('::')}`);
  }
}

function classifyRustSupportPath(target, segments) {
  const [first, second] = segments;
  if (segments.length === 1) {
    if (gpuiSupportModel.modules.has(first)) return { kind: 'module', name: first };
    if (gpuiSupportModel.rootExports.has(first)) return { kind: 'export' };
    throw new Error(`[${target}] missing support helper ${first}`);
  }
  if (gpuiSupportModel.modules.has(first)) {
    if (!gpuiSupportModel.modules.get(first).has(second)) {
      throw new Error(`[${target}] missing support helper ${segments.join('::')}`);
    }
    return { kind: 'export' };
  }
  if (!gpuiSupportModel.rootExports.has(first)) {
    throw new Error(`[${target}] missing support helper ${segments.join('::')}`);
  }
  return { kind: 'export' };
}

function parseGpuiSupportImports(code) {
  const aliases = new Map();
  const visit = (item, prefix) => {
    const brace = item.indexOf('{');
    if (brace >= 0) {
      if (!item.endsWith('}')) throw new Error(`[gpui] malformed support use ${item}`);
      const head = item.slice(0, brace).trim();
      const base = head ? (prefix ? `${prefix}::${head}` : head) : prefix;
      if (base) classifyRustSupportPath('gpui', base.split('::').filter(Boolean));
      for (const child of splitRustUseList(item.slice(brace + 1, -1))) {
        visit(child, base);
      }
      return;
    }
    const asMatch = /^(.*?)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/.exec(item);
    const body = (asMatch ? asMatch[1] : item).trim();
    const alias = asMatch ? asMatch[2] : null;
    if (body === 'self' || body === '*') {
      if (body === 'self' && alias) {
        if (!prefix) aliases.set(alias, { kind: 'root' });
        else {
          classifyRustSupportPath('gpui', prefix.split('::'));
          aliases.set(alias, { kind: 'export' });
        }
      }
      return;
    }
    const full = prefix ? `${prefix}::${body}` : body;
    const segments = full.split('::').filter(Boolean);
    const classified = classifyRustSupportPath('gpui', segments);
    if (alias) aliases.set(alias, classified);
  };
  for (const match of code.matchAll(
    /use\s+(?:::)?proto_ui_gpui_support(?:::([^;]+)|\s+as\s+([A-Za-z_][A-Za-z0-9_]*));/g
  )) {
    if (match[2]) aliases.set(match[2], { kind: 'root' });
    else for (const item of splitRustUseList(match[1])) visit(item, '');
  }
  return aliases;
}

function validateGpuiSupport(output, target = 'gpui') {
  const code = stripRustCommentsAndStrings(output);
  const aliases = parseGpuiSupportImports(code);
  const referenced = new Set();
  for (const match of code.matchAll(
    /(?:::)?proto_ui_gpui_support::([A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)/g
  )) {
    const segments = match[1].split('::');
    validateRustSupportSegments(target, segments, { kind: 'root' });
    referenced.add(`proto_ui_gpui_support::${segments.join('::')}`);
  }
  if (aliases.size) {
    const names = [...aliases.keys()]
      .sort((left, right) => right.length - left.length)
      .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp(
      `\\b(${names.join('|')})::([A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)`,
      'g'
    );
    for (const match of code.matchAll(pattern)) {
      const alias = match[1];
      const segments = match[2].split('::');
      const targetAlias = aliases.get(alias);
      validateRustSupportSegments(target, segments, targetAlias);
      referenced.add(`${alias}::${segments.join('::')}`);
    }
  }
  return referenced;
}

// ---------------------------------------------------------------------------
// Flutter prelude: parse proto_support.dart and its relative exports.
// ---------------------------------------------------------------------------

function stripDartCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      out += ' ';
      continue;
    }
    const raw = (ch === 'r' || ch === 'R') && (next === "'" || next === '"');
    if (ch === "'" || ch === '"' || raw) {
      const quoteIndex = raw ? i + 1 : i;
      const quote = source[quoteIndex];
      const triple = source.slice(quoteIndex, quoteIndex + 3) === quote.repeat(3);
      const delimiter = triple ? quote.repeat(3) : quote;
      i = quoteIndex + delimiter.length;
      while (i < source.length) {
        if (!raw && source[i] === '\\') {
          if (source[i + 1] === '\n') out += '\n';
          i += 2;
          continue;
        }
        if (source.slice(i, i + delimiter.length) === delimiter) {
          i += delimiter.length;
          break;
        }
        if (source[i] === '\n') out += '\n';
        i++;
      }
      out += ' ';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function dartSupportExports() {
  const supportUrl = new URL('../support/flutter/proto_support.dart', import.meta.url);
  const visited = new Set();
  const files = [];
  const visit = (url) => {
    if (visited.has(url.href)) return;
    visited.add(url.href);
    const source = readFileSync(url, 'utf8');
    files.push(source);
    for (const match of source.matchAll(/^\s*export\s+['"]([^'"]+)['"]\s*(?:show\s+[^;]+)?;/gm)) {
      if (match[1].startsWith('dart:')) continue;
      const dependency = new URL(match[1], url);
      if (dependency.protocol === 'file:') visit(dependency);
    }
  };
  visit(supportUrl);
  const exports = new Set();
  for (const source of files) {
    const stripped = stripDartCommentsAndStrings(source);
    for (const line of stripped.split('\n')) {
      if (/^[ \t]/.test(line)) continue;
      const text = line.trim();
      if (!text) continue;
      const classMatch =
        /^(?:(?:abstract|final|sealed|base|interface)\s+)*class\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(
          text
        );
      if (classMatch) {
        exports.add(classMatch[1]);
        continue;
      }
      const typeMatch = /^(?:enum|typedef|mixin|extension)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(text);
      if (typeMatch) {
        exports.add(typeMatch[1]);
        continue;
      }
      const fnMatch =
        /^(?:[A-Za-z_][A-Za-z0-9_<>,?. ]*?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>{}]*>)?\s*\(/.exec(
          text
        );
      if (fnMatch) exports.add(fnMatch[1]);
    }
  }
  return new Set([...exports].filter((name) => !name.startsWith('_')));
}

const flutterSupportExports = dartSupportExports();
const dartExpressionKeywords = new Set([
  'if',
  'else',
  'for',
  'while',
  'switch',
  'case',
  'default',
  'do',
  'break',
  'continue',
  'try',
  'catch',
  'on',
  'finally',
  'return',
  'throw',
  'await',
  'yield',
  'assert',
  'print',
  'super',
  'this',
  'new',
]);

function isFlutterSupportFamily(name) {
  const lower = name.toLowerCase();
  return (
    lower.startsWith('proto') ||
    lower.startsWith('same') ||
    lower.startsWith('tokenstyle') ||
    lower.startsWith('tokentheme') ||
    lower.startsWith('taskpolicy') ||
    lower.startsWith('ownedtask') ||
    lower.startsWith('missingprovider') ||
    lower.startsWith('syncoverlay')
  );
}

function dartDeclaredNames(stripped) {
  const names = new Set();
  for (const match of stripped.matchAll(
    /\b(?:class|enum|typedef|mixin|extension)\s+([A-Za-z_][A-Za-z0-9_]*)/g
  )) {
    names.add(match[1]);
  }
  for (const match of stripped.matchAll(/\b(?:get|set)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) {
    names.add(match[1]);
  }
  for (const rawLine of stripped.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const declaration = line.replace(/^(?:@[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s*)+/, '');
    const leading = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(declaration)?.[1];
    if (!leading || dartExpressionKeywords.has(leading)) continue;
    if (!['const', 'final', 'late', 'var'].includes(leading)) {
      const member =
        /^([A-Za-z_][A-Za-z0-9_<>,?.() ]*?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>{}]*>)?\s*\(/.exec(
          declaration
        );
      if (member) names.add(member[2]);
    }
    const variable =
      /^(?:(?:late|static|final|const|var|external)\s+)+(?:[A-Za-z_][A-Za-z0-9_<>,?.() ]*?\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|;|,)/.exec(
        declaration
      );
    if (variable) names.add(variable[1]);
  }
  return names;
}

function validateFlutterSupport(output, target = 'flutter') {
  const imports = [...output.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  const stripped = stripDartCommentsAndStrings(output);
  const declared = dartDeclaredNames(stripped);
  const tokens = stripped.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  const referenced = new Set();
  for (const token of tokens) {
    if (declared.has(token) || !isFlutterSupportFamily(token)) continue;
    referenced.add(token);
  }
  for (const name of [...referenced].sort()) {
    if (!flutterSupportExports.has(name)) {
      throw new Error(`[${target}] missing support helper ${name}`);
    }
  }
  if (referenced.size && !imports.includes('proto_support.dart')) {
    throw new Error(`[${target}] support reference without proto_support.dart import`);
  }
  return referenced;
}

// ---------------------------------------------------------------------------
// Positive consistency and negative controls.
// ---------------------------------------------------------------------------

test('runtime helper identifiers in generated native outputs resolve to each target support module', async () => {
  const sources = loadSourceFixtures();
  const tsFixtures = [
    contextReader(),
    contextProvider(),
    dynamicSelection(),
    nativeTaskCounter(),
    lifecycleCounter(),
    latchedVersion(),
    orderedSignalLedger(),
    sources.material,
    sources.overlay,
    sources.presentation,
    sources.nativeLabel,
    sources.stateEditor,
    sources.controlledNumber,
  ];
  const tsTargets = [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
  ];
  const tsReferenced = new Map();
  for (const [target, emit] of tsTargets) {
    const helpers = new Set();
    for (const ir of tsFixtures) {
      const output = emitFor(emit, ir, target);
      for (const helper of await validateTypeScriptSupport(output, target)) helpers.add(helper);
    }
    assert.ok(helpers.size > 0, `${target} must reference support helpers`);
    tsReferenced.set(target, helpers);
  }
  for (const helper of [
    'createNativeContext',
    'OwnedTaskGroup',
    'MaterialSurface',
    'bindAxis',
    'createLabelParticipant',
    'createTextControl',
    'WindowCoordinator',
  ]) {
    assert.equal(tsReferenced.get('react').has(helper), true, `react must reference ${helper}`);
  }
  for (const target of ['vue3', 'vue2']) {
    for (const helper of [
      'LiveInputs',
      'readText',
      'MaterialSurface',
      'bindAxis',
      'createTextControl',
    ]) {
      assert.equal(
        tsReferenced.get(target).has(helper),
        true,
        `${target} must reference ${helper}`
      );
    }
  }
  assert.equal(tsReferenced.get('vue3').has('requireContextReader'), true);
  assert.equal(tsReferenced.get('vue2').has('requireContextReader'), true);
  for (const helper of [
    'createElementContext',
    'requestContext',
    'LiveInputs',
    'bindViewEpoch',
    'createTextControl',
    'OverlaySurface',
    'StructuralPresence',
  ]) {
    assert.equal(
      tsReferenced.get('web-components').has(helper),
      true,
      `web-components must reference ${helper}`
    );
  }

  const gpuiFixtures = [
    contextReader(),
    dynamicSelection(),
    nativeTaskCounter(),
    lifecycleCounter(),
    latchedVersion(),
    localCounter(),
    orderedSignalLedger(),
    sources.presentationExact,
  ];
  const gpuiReferenced = new Set();
  for (const ir of gpuiFixtures) {
    const output = emitFor(emitGpui, ir, 'gpui');
    for (const helper of validateGpuiSupport(output)) gpuiReferenced.add(helper);
  }
  for (const helper of [
    'p::dispatch_action',
    'p::SegmentFailure',
    'pc::Provider',
    'p::view_epoch::ViewEpoch',
    'p::view_geometry::ViewGeometry',
    'p::view_geometry::GeometryMode::Exact',
    'p::view_geometry::GeometrySample',
    'p::view_geometry::view_geometry',
    'ot::OwnedTaskGroup',
    'p::diff_f64',
  ]) {
    assert.equal(gpuiReferenced.has(helper), true, `gpui must reference ${helper}`);
  }

  const flutterFixtures = [
    contextReader(),
    contextProvider(),
    dynamicSelection(),
    nativeTaskCounter(),
    orderedSignalLedger(),
    lifecycleCounter(),
    sources.stateEditor,
    sources.controlledNumber,
    flutterViewTaskProbe(),
    flutterGlobalPointerProbe(),
    flutterDelayProbe(),
    flutterListBoundaryProbe(),
    flutterPresenceProbe(),
  ];
  const flutterReferenced = new Set();
  for (const ir of flutterFixtures) {
    const output = emitFor(emitFlutter, ir, 'flutter');
    for (const helper of validateFlutterSupport(output)) flutterReferenced.add(helper);
  }
  for (const helper of [
    'ProtoActionDispatcher',
    'ProtoActionDispatch',
    'ProtoActionFailure',
    'ProtoViewEpoch',
    'ProtoContextKey',
    'ProtoContextSource',
    'ProtoPresenceTransition',
    'ProtoTaskInvocation',
    'OwnedTaskGroup',
    'TaskPolicy',
    'sameNumber',
    'sameValue',
    'sameOptNumber',
    'TokenStyle',
    'protoDelay',
    'protoNow',
    'protoPointerType',
  ]) {
    assert.equal(flutterReferenced.has(helper), true, `flutter must reference ${helper}`);
  }
});

test('negative controls reject a missing helper and a mismatched target spelling', async () => {
  const reactCode = emitFor(emitReact, contextReader(), 'react');
  assert.ok(reactCode.includes('readText'));
  await assert.rejects(
    () => validateTypeScriptSupport(reactCode.replaceAll('readText', 'readTextMissing'), 'react'),
    /missing support helper readTextMissing/
  );
  await assert.rejects(
    () =>
      validateTypeScriptSupport(
        reactCode.replaceAll(
          '@proto.ui/compiler/support/values',
          '@proto.ui/compiler/support/value'
        ),
        'react'
      ),
    /missing support module/
  );

  const gpuiCode = emitFor(emitGpui, latchedVersion(), 'gpui');
  assert.ok(gpuiCode.includes('p::dispatch_action'));
  assert.throws(
    () => validateGpuiSupport(gpuiCode.replaceAll('p::dispatch_action', 'p::dispatchAction')),
    /missing support helper/
  );
  assert.throws(
    () =>
      validateGpuiSupport(gpuiCode.replaceAll('p::dispatch_action', 'p::dispatch_action_missing')),
    /missing support helper/
  );

  const flutterCode = emitFor(emitFlutter, flutterViewTaskProbe(), 'flutter');
  assert.ok(flutterCode.includes('sameNumber'));
  assert.ok(flutterCode.includes('ProtoActionDispatch'));
  assert.throws(
    () => validateFlutterSupport(flutterCode.replace('sameNumber', 'sameNumberMissing')),
    /missing support helper sameNumberMissing/
  );
  assert.throws(
    () => validateFlutterSupport(flutterCode.replace('ProtoActionDispatch', 'protoActionDispatch')),
    /missing support helper protoActionDispatch/
  );
});
