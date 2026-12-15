#!/usr/bin/env node
// The compiler's architecture boundary: emission selects behavior from the
// target description or a binding table it is handed, never by comparing a
// target name or a component-library name. One lint, one place; there is no
// second check for this boundary.
//
// 名称分派规则沿用下面的公开边界。断言规则覆盖整个 compiler/src，
// 包括隐藏目录、验证逻辑和未导出函数，避免把断言移入辅助函数后漏检。
//   packages/compiler/src/emit/*.ts
//     The public emission surface. The emit module has no `index` entry at
//     this base; its public surface is the exported declarations plus every
//     local helper/constant those exports reach. A helper no export reaches is
//     internal and is not scanned.
//   packages/compiler/src/targets/*.ts
//     Exported API only: these are the named target entry points.
// Excluded: component-library internals (packages/prototypes/**), validation
// internals (targets/validation/**) and unreachable local helpers.
//
// Findings print as `path:line`. exit 1 when any finding is not covered by a
// live allowlist entry, or when the allowlist itself is invalid, unknown or
// expired (internal/compiler/boundary-allowlist.json). Allowlist entries are
// temporary debt: they carry the exact literal, a reason, an owner and an
// expiry date, and an expired entry stays red until the code is repaired and
// the entry is deleted.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

const SOURCE_DIR = 'packages/compiler/src';
const EMIT_DIR = `${SOURCE_DIR}/emit`;
const TARGETS_DIR = `${SOURCE_DIR}/targets`;
const STATUS_FILE = `${SOURCE_DIR}/index.ts`;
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

function readTargetIds(root, findings) {
  let text;
  try {
    text = read(join(root, STATUS_FILE));
  } catch (error) {
    findings.push({
      rule: 'target-set-unreadable',
      path: STATUS_FILE,
      line: 1,
      text: `cannot read the public target list: ${error.message}`,
      pattern: '',
    });
    return new Set();
  }
  const block = /targets:\s*Object\.freeze\(\{([\s\S]*?)\}\)/.exec(text);
  if (!block) {
    findings.push({
      rule: 'target-set-unreadable',
      path: STATUS_FILE,
      line: 1,
      text: 'COMPILER_STATUS.targets has no recognizable Object.freeze block',
      pattern: '',
    });
    return new Set();
  }
  const ids = new Set(
    [...block[1].matchAll(/['"]?([A-Za-z][A-Za-z0-9-]*)['"]?\s*:\s*'/g)].map((m) => m[1])
  );
  if (!ids.size) {
    findings.push({
      rule: 'target-set-unreadable',
      path: STATUS_FILE,
      line: 1,
      text: 'COMPILER_STATUS.targets declares no target ids',
      pattern: '',
    });
  }
  return ids;
}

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
// JavaScript source ranges, so a finding can be attributed to public surface.

const DECLARATIONS = [
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*[<(]/,
  /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*[{(\w'"`[]/,
  /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?function\b/,
  /^(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)\b/,
];

// The `{` that opens the declaration's body, not a default-value object in its
// parameter list, a destructured parameter or a class heritage expression.
function bodyBrace(lines, from, classBody) {
  let state = 'code';
  let paren = 0;
  let closedParams = false;
  let arrow = false;
  for (let li = from; li < lines.length; li += 1) {
    const line = lines[li];
    for (let c = 0; c < line.length; c += 1) {
      const ch = line[c];
      const next = line[c + 1];
      if (state === 'line') break;
      if (state === 'block') {
        if (ch === '*' && next === '/') {
          state = 'code';
          c += 1;
        }
        continue;
      }
      if (state !== 'code') {
        if (ch === '\\') {
          c += 1;
          continue;
        }
        if (
          (state === 'single' && ch === "'") ||
          (state === 'double' && ch === '"') ||
          (state === 'template' && ch === '`')
        )
          state = 'code';
        continue;
      }
      if (ch === '/' && next === '/') {
        state = 'line';
        break;
      }
      if (ch === '/' && next === '*') {
        state = 'block';
        c += 1;
        continue;
      }
      if (ch === "'") state = 'single';
      else if (ch === '"') state = 'double';
      else if (ch === '`') state = 'template';
      else if (ch === '(') paren += 1;
      else if (ch === ')') {
        paren -= 1;
        if (paren === 0) closedParams = true;
      } else if (ch === '=' && next === '>') arrow = true;
      else if (ch === '{' && paren === 0 && (closedParams || arrow || classBody))
        return { line: li, column: c };
    }
    if (state === 'line') state = 'code';
  }
  return null;
}

// The line index where the brace opened at `open` closes.
function blockEnd(lines, open) {
  let depth = 0;
  let state = 'code';
  for (let li = open.line; li < lines.length; li += 1) {
    const line = lines[li];
    for (let c = li === open.line ? open.column : 0; c < line.length; c += 1) {
      const ch = line[c];
      const next = line[c + 1];
      if (state === 'line') break;
      if (state === 'block') {
        if (ch === '*' && next === '/') {
          state = 'code';
          c += 1;
        }
        continue;
      }
      if (state !== 'code') {
        if (ch === '\\') {
          c += 1;
          continue;
        }
        if (
          (state === 'single' && ch === "'") ||
          (state === 'double' && ch === '"') ||
          (state === 'template' && ch === '`')
        )
          state = 'code';
        continue;
      }
      if (ch === '/' && next === '/') {
        state = 'line';
        break;
      }
      if (ch === '/' && next === '*') {
        state = 'block';
        c += 1;
        continue;
      }
      if (ch === "'") state = 'single';
      else if (ch === '"') state = 'double';
      else if (ch === '`') state = 'template';
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return li;
      }
    }
    if (state === 'line') state = 'code';
  }
  return lines.length - 1;
}

function declarations(lines) {
  const found = [];
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    for (const pattern of DECLARATIONS) {
      const match = pattern.exec(trimmed);
      if (!match) continue;
      const open = bodyBrace(lines, index, pattern === DECLARATIONS[3]);
      found.push({
        name: match[1],
        exported:
          /^export\s/.test(trimmed) || /^export\s/.test(lines[index - 1]?.trim() ?? ''),
        start: index,
        end: open ? blockEnd(lines, open) : index,
      });
      break;
    }
  });
  return found;
}

// Code reached from an exported declaration is public emission surface.
function reachableDeclarations(lines, decls) {
  const reachable = new Set();
  const queue = decls.filter((decl) => decl.exported).map((decl) => decl.name);
  const bodies = new Map(
    decls.map((decl) => [decl.name, lines.slice(decl.start, decl.end + 1).join('\n')])
  );
  const calls = new Map(
    decls.map((decl) => [
      decl.name,
      decls
        .map((other) => other.name)
        .filter((name) =>
          name === decl.name
            ? false
            : new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\s*\\(`).test(bodies.get(decl.name))
        ),
    ])
  );
  while (queue.length) {
    const name = queue.pop();
    if (reachable.has(name)) continue;
    reachable.add(name);
    for (const callee of calls.get(name) ?? []) queue.push(callee);
  }
  return reachable;
}

function scanLines(text, { exportedOnly }) {
  const lines = text.split('\n');
  const decls = declarations(lines);
  const reachable = exportedOnly ? null : reachableDeclarations(lines, decls);
  const ranges = decls.filter((decl) =>
    exportedOnly ? decl.exported : reachable.has(decl.name)
  );
  const covered = new Set();
  if (!exportedOnly) {
    // Unreachable local helpers are not public surface; every other line is.
    const unreachable = decls.filter((decl) => !reachable.has(decl.name));
    for (const decl of unreachable)
      for (let li = decl.start; li <= decl.end; li += 1) covered.add(li);
  }
  const scan = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (exportedOnly) {
      if (ranges.some((decl) => index >= decl.start && index <= decl.end)) scan.push(index);
    } else if (!covered.has(index)) scan.push(index);
  }
  return { lines, scan };
}

// ---------------------------------------------------------------------------
// Detection.

const COMPARISON_RIGHT = /(===|!==|==|!=)\s*(['"])([^'"\n]{1,80})\2/g;
const COMPARISON_LEFT = /(['"])([^'"\n]{1,80})\1\s*(===|!==|==|!=)/g;
const CASE_CLAUSE = /^\s*case\s*(['"])([^'"\n]{1,80})\1\s*:/;

function detect({ lines, scan }, { path, targetIds, familyIds }) {
  const findings = [];
  const seen = new Set();
  const add = (rule, index, pattern) => {
    const key = `${index}:${rule}:${pattern}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      rule,
      path,
      line: index + 1,
      text: trimSnippet(lines[index]),
      pattern,
    });
  };

  for (const index of scan) {
    const line = lines[index];
    if (/^\s*(\/\/|\/?\*)/.test(line)) continue;

    for (const regex of [COMPARISON_RIGHT, COMPARISON_LEFT]) {
      regex.lastIndex = 0;
      let match;
      while ((match = regex.exec(line)) !== null) {
        const literal = regex === COMPARISON_RIGHT ? match[3] : match[2];
        if (targetIds.has(literal)) add('target-name-equality', index, literal);
        else if (familyIds.has(literal)) add('component-library-equality', index, literal);
      }
    }

    const caseMatch = CASE_CLAUSE.exec(line);
    if (caseMatch) {
      const literal = caseMatch[2];
      if (targetIds.has(literal)) add('target-name-switch', index, literal);
      else if (familyIds.has(literal)) add('component-library-switch', index, literal);
    }
  }
  return findings;
}

// 只沿透明包装检查断言目标。对象属性和 Promise<unknown> 等类型参数
// 有自己的语义，不能把其中的 unknown 当作整个值的断言。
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
      // 保留字面量内的空白。例外只覆盖从最近的赋值上下文到本次断言的原文。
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
    if (matches.length > 1 && matches[0].rule === 'unsafe-assertion')
      return invalid(`ambiguous assertion context in ${entry.path} "${entry.pattern}"`);
    for (const finding of matches) finding.allowlistedBy = entry;
  });
}

// ---------------------------------------------------------------------------
// Report.

export function checkBoundary(root, today = new Date().toISOString().slice(0, 10)) {
  const findings = [];
  const targetIds = readTargetIds(root, findings);
  const familyIds = readFamilyIds(root, findings);
  const paths = new Set();

  function scan(dir) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        scan(path);
        continue;
      }
      if (!/\.(?:tsx?|[cm]ts)$/.test(path) || /\.d\.[cm]?ts$/.test(path)) continue;
      paths.add(path);
      const text = read(join(root, path));
      detectAssertions(path, text, findings);
      if ((dir === EMIT_DIR || dir === TARGETS_DIR) && path.endsWith('.ts')) {
        const lines = scanLines(text, { exportedOnly: dir === TARGETS_DIR });
        findings.push(...detect(lines, { path, targetIds, familyIds }));
      }
    }
  }
  scan(SOURCE_DIR);
  for (const dir of [EMIT_DIR, TARGETS_DIR]) {
    if (![...paths].some((path) => path.startsWith(`${dir}/`)))
      findings.push({
        rule: 'source-missing',
        path: dir,
        line: 1,
        text: 'missing compiler sources',
        pattern: '',
      });
  }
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
