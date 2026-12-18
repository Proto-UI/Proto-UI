#!/usr/bin/env node
// The compiler's architecture boundary: emission selects behavior from the
// target description or a binding table it is handed, never by comparing a
// target name or a component-library name. One lint, one place; there is no
// second check for this boundary.
//
// Name dispatch scope (unsafe assertions are checked throughout compiler/src)
//   packages/compiler/src/emit/*.ts
//     The public emission surface. The emit module has no `index` entry at
//     this base; its public surface is the exported declarations plus every
//     local helper/constant those exports reach. A helper no export reaches is
//     internal and is not scanned.
//   packages/compiler/src/targets/*.ts
//     Exported API only: these are the named target entry points.
// Excluded from name dispatch: component-library internals (packages/prototypes/**), validation
// internals (targets/validation/**) and unreachable local helpers.
//
// Findings print as `path:line`. exit 1 when any finding is not covered by a
// live allowlist entry, or when the allowlist itself is invalid, unknown or
// expired (internal/compiler/boundary-allowlist.json). Allowlist entries are
// temporary debt: they carry the exact literal, a reason, an owner, a removal issue or PR,
// and an expiry no more than 60 days away, and an expired entry stays red until the code is repaired and
// the entry is deleted.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { PROTO_TARGETS } from '../../packages/core/src/targets.ts';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

const SOURCE_DIR = 'packages/compiler/src';
const EMIT_DIR = `${SOURCE_DIR}/emit`;
const TARGETS_DIR = `${SOURCE_DIR}/targets`;
const FAMILY_DIR = 'packages/prototypes';
const ALLOWLIST = 'internal/compiler/boundary-allowlist.json';

const ENTRY_FIELDS = ['path', 'pattern', 'reason', 'owner', 'removal', 'expires'];
const MAX_DAYS = 60;
const CODE_RULES = new Set([
  'unsafe-assertion',
  'target-name-equality',
  'component-library-equality',
  'target-name-switch',
  'component-library-switch',
]);
const SNIPPET_LIMIT = 160;

const read = (abs) => readFileSync(abs, 'utf8');

function trimSnippet(line) {
  const text = line.trim();
  return text.length > SNIPPET_LIMIT ? `${text.slice(0, SNIPPET_LIMIT)}...` : text;
}

// ---------------------------------------------------------------------------
// Name sets are read from the repository, never duplicated as literals.

function readFamilyIds(root, findings) {
  let names;
  try {
    names = readdirSync(join(root, FAMILY_DIR), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9-]*$/.test(entry.name))
      .map((entry) => entry.name);
  } catch (error) {
    findings.push({
      rule: 'family-set-unreadable',
      path: FAMILY_DIR,
      line: 1,
      text: `cannot list component-library families: ${error.message}`,
      pattern: '',
    });
    return new Set();
  }
  // A component-library family is a published prototype package with sources.
  const ids = new Set(
    names.filter(
      (name) =>
        existsSync(join(root, FAMILY_DIR, name, 'package.json')) &&
        existsSync(join(root, FAMILY_DIR, name, 'src'))
    )
  );
  if (!ids.size) {
    findings.push({
      rule: 'family-set-unreadable',
      path: FAMILY_DIR,
      line: 1,
      text: 'no component-library family is a package with sources',
      pattern: '',
    });
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Use actual TypeScript bindings. A passed callback, shorthand property or exported
// alias can make a local helper reachable without a direct call in the export.
const K = ts.SyntaxKind;
const comparisons = new Set([
  K.EqualsEqualsToken,
  K.EqualsEqualsEqualsToken,
  K.ExclamationEqualsToken,
  K.ExclamationEqualsEqualsToken,
]);

function scan(files, root, familyIds, findings) {
  const targets = new Set(PROTO_TARGETS);
  const program = ts.createProgram(
    [...files].map((name) => join(root, name)),
    {
      target: ts.ScriptTarget.Latest,
      noResolve: true,
      noLib: true,
      types: [],
    }
  );
  const checker = program.getTypeChecker();
  for (const path of files) {
    const file = program.getSourceFile(join(root, path));
    if (!file) throw new Error(`Cannot read ${path}`);
    const lines = file.text.split('\n');
    const emit = path.startsWith(`${EMIT_DIR}/`);
    const seen = new Set();
    const queue = [];
    const enqueue = (node) => {
      if (!seen.has(node)) {
        seen.add(node);
        queue.push(node);
      }
    };
    function follow(symbol) {
      if (!symbol) return;
      if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      for (const declaration of symbol.declarations ?? []) {
        if (declaration.getSourceFile() !== file) continue;
        if (ts.isVariableDeclaration(declaration)) {
          if (
            ts.isVariableDeclarationList(declaration.parent) &&
            ts.isVariableStatement(declaration.parent.parent) &&
            declaration.parent.parent.parent === file
          )
            enqueue(declaration);
        } else if (
          declaration.parent === file &&
          (ts.isFunctionDeclaration(declaration) ||
            ts.isClassDeclaration(declaration) ||
            ts.isEnumDeclaration(declaration) ||
            ts.isModuleDeclaration(declaration))
        )
          enqueue(declaration);
      }
    }
    const moduleSymbol = checker.getSymbolAtLocation(file);
    if (moduleSymbol) for (const symbol of checker.getExportsOfModule(moduleSymbol)) follow(symbol);
    for (const statement of file.statements) {
      if (
        ts.isExportAssignment(statement) ||
        (emit &&
          !ts.isVariableStatement(statement) &&
          !ts.isFunctionDeclaration(statement) &&
          !ts.isClassDeclaration(statement))
      )
        enqueue(statement);
    }
    function check(expression, kind) {
      const value = ts.skipOuterExpressions(expression);
      if (!ts.isStringLiteralLike(value)) return;
      const pattern = value.text;
      const group = targets.has(pattern)
        ? 'target-name'
        : familyIds.has(pattern)
          ? 'component-library'
          : null;
      if (!group) return;
      const { line } = file.getLineAndCharacterOfPosition(value.getStart(file));
      findings.push({
        rule: `${group}-${kind}`,
        path,
        line: line + 1,
        text: trimSnippet(lines[line]),
        pattern,
      });
    }
    function visit(node) {
      if (ts.isTypeNode(node)) return;
      if (ts.isBinaryExpression(node) && comparisons.has(node.operatorToken.kind)) {
        check(node.left, 'equality');
        check(node.right, 'equality');
      } else if (ts.isCaseClause(node)) check(node.expression, 'switch');
      if (emit && ts.isIdentifier(node)) {
        follow(
          ts.isShorthandPropertyAssignment(node.parent)
            ? checker.getShorthandAssignmentValueSymbol(node.parent)
            : checker.getSymbolAtLocation(node)
        );
      }
      ts.forEachChild(node, visit);
    }
    for (const node of queue) visit(node);
  }
}

// Inspect transparent type wrappers, not semantic boundaries such as Promise<unknown>.
function unsafeType(type) {
  switch (type.kind) {
    case ts.SyntaxKind.AnyKeyword:
    case ts.SyntaxKind.NeverKeyword:
    case ts.SyntaxKind.UnknownKeyword:
      return true;
  }
  if (ts.isArrayTypeNode(type)) return unsafeType(type.elementType);
  if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type))
    return type.types.some(unsafeType);
  if (ts.isTupleTypeNode(type)) return type.elements.some(unsafeType);
  if (
    ts.isParenthesizedTypeNode(type) ||
    ts.isTypeOperatorNode(type) ||
    ts.isNamedTupleMember(type) ||
    ts.isOptionalTypeNode(type) ||
    ts.isRestTypeNode(type)
  )
    return unsafeType(type.type);
  return false;
}

function detectAssertions(path, text, findings) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const lineOf = (pos) => file.getLineAndCharacterOfPosition(pos).line + 1;
  for (const diagnostic of file.parseDiagnostics) {
    findings.push({
      rule: 'source-malformed',
      path,
      line: lineOf(diagnostic.start ?? 0),
      text: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
      pattern: '',
    });
  }
  function visit(node) {
    if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && unsafeType(node.type)) {
      const owner = ts.findAncestor(
        node,
        (parent) =>
          ts.isVariableDeclaration(parent) ||
          ts.isPropertyAssignment(parent) ||
          ts.isBinaryExpression(parent)
      );
      // Retain exact source so an exception cannot silently cover a different expression.
      const pattern = text.slice((owner ?? node).getStart(file), node.end);
      findings.push({
        rule: 'unsafe-assertion',
        path,
        line: lineOf(node.getStart(file)),
        text: trimSnippet(pattern),
        pattern,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}

function allowExceptions(root, paths, findings, today) {
  const path = ALLOWLIST;
  const absolute = join(root, path);
  const push = (rule, line, text) => findings.push({ rule, path, line, text, pattern: '' });
  if (!existsSync(absolute))
    return push('allowlist-missing', 1, 'the boundary allowlist is required');
  const text = read(absolute);
  let entries;
  try {
    entries = JSON.parse(text);
  } catch (error) {
    return push('allowlist-malformed', 1, `invalid JSON: ${error.message}`);
  }
  if (!Array.isArray(entries))
    return push('allowlist-malformed', 1, 'expected an array of entries');
  if (!entries.length) return;
  const source = ts.parseJsonText(path, text);
  const elements = source.statements[0].expression.elements;
  const cutoff = Date.parse(`${today}T00:00:00Z`) + MAX_DAYS * 86400000;
  entries.forEach((entry, index) => {
    const element = elements[index];
    const line = source.getLineAndCharacterOfPosition(element.getStart(source)).line + 1;
    const invalid = (message) => push('allowlist-malformed', line, message);
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      return invalid('expected an object');
    const extra = Object.keys(entry).find((key) => !ENTRY_FIELDS.includes(key));
    if (extra !== undefined)
      return push('allowlist-unknown-field', line, `unknown field "${extra}"`);
    if (element.properties.length !== Object.keys(entry).length)
      return invalid('duplicate entry field');
    for (const field of ENTRY_FIELDS) {
      if (typeof entry[field] !== 'string' || !entry[field].trim())
        return invalid(`expected a non-empty "${field}"`);
    }
    if (!paths.has(entry.path))
      return push('allowlist-unknown-path', line, `unscanned path "${entry.path}"`);
    if (
      !/^(?:#|https:\/\/github\.com\/Proto-UI\/Proto-UI\/(?:issues|pull)\/)[1-9]\d*$/.test(
        entry.removal
      )
    )
      return invalid('removal must name a Proto-UI issue or PR');
    const { expires } = entry;
    const date = Date.parse(`${expires}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(expires) ||
      !Number.isFinite(date) ||
      new Date(date).toISOString().slice(0, 10) !== expires
    )
      return invalid(`invalid expiry ${expires}`);
    if (expires < today)
      return push('allowlist-expired', line, `${entry.path} "${entry.pattern}" expired ${expires}`);
    if (date > cutoff)
      return push('allowlist-too-long', line, `expiry ${expires} exceeds ${MAX_DAYS} days`);
    const matches = findings.filter(
      (f) => CODE_RULES.has(f.rule) && f.path === entry.path && f.pattern === entry.pattern
    );
    if (!matches.length)
      return push('allowlist-unused', line, `no finding for ${entry.path} "${entry.pattern}"`);
    if (matches[0].allowlistedBy)
      return invalid(`duplicate exception for ${entry.path} "${entry.pattern}"`);
    if (matches.length > 1 && matches.some((finding) => finding.rule === 'unsafe-assertion'))
      return invalid(`ambiguous assertion context in ${entry.path} "${entry.pattern}"`);
    for (const finding of matches) finding.allowlistedBy = entry;
  });
}

export function checkBoundary(root, today = new Date().toISOString().slice(0, 10)) {
  const findings = [];
  const familyIds = readFamilyIds(root, findings);
  const paths = new Set();
  const namePaths = new Set();
  function scanAssertions(dir) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        scanAssertions(path);
        continue;
      }
      if (!/\.(?:tsx?|[cm]ts)$/.test(path) || /\.d\.[cm]?ts$/.test(path)) continue;
      paths.add(path);
      detectAssertions(path, read(join(root, path)), findings);
      if ((dir === EMIT_DIR || dir === TARGETS_DIR) && path.endsWith('.ts')) namePaths.add(path);
    }
  }
  scanAssertions(SOURCE_DIR);
  scan(namePaths, root, familyIds, findings);
  allowExceptions(root, paths, findings, today);
  return findings.sort(
    (a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.rule.localeCompare(b.rule)
  );
}

function main() {
  const findings = checkBoundary(REPO_ROOT);
  const blocking = findings.filter((finding) => !finding.allowlistedBy);
  const code = findings.filter((finding) => CODE_RULES.has(finding.rule));
  const defects = findings.filter((finding) => !CODE_RULES.has(finding.rule));

  console.log(
    `architecture-boundary: ${code.length} finding(s), ${code.filter((f) => f.allowlistedBy).length} allowlisted, ${defects.length} allowlist/data defect(s)`
  );
  for (const finding of findings) {
    const cover = finding.allowlistedBy
      ? ` [allowlisted until ${finding.allowlistedBy.expires}, ${finding.allowlistedBy.owner} ${finding.allowlistedBy.removal}]`
      : ' [ERROR]';
    console.log(`${finding.path}:${finding.line}  ${finding.rule}${cover}  ${finding.text}`);
  }
  if (blocking.length) {
    console.log(`architecture-boundary: ${blocking.length} blocking finding(s)`);
  } else {
    console.log('architecture-boundary: ok');
  }
  process.exitCode = blocking.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
