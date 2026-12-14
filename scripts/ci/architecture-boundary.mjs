#!/usr/bin/env node
// The compiler's architecture boundary: emission selects behavior from the
// target description or a binding table it is handed, never by comparing a
// target name or a component-library name. One lint, one place; there is no
// second check for this boundary.
//
// Scope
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
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

const EMIT_DIR = 'packages/compiler/src/emit';
const TARGETS_DIR = 'packages/compiler/src/targets';
const STATUS_FILE = 'packages/compiler/src/index.ts';
const FAMILY_DIR = 'packages/prototypes';
const ALLOWLIST = 'internal/compiler/boundary-allowlist.json';

const ENTRY_FIELDS = ['path', 'pattern', 'reason', 'owner', 'expires'];
const CODE_RULES = new Set([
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

// ---------------------------------------------------------------------------
// Allowlist: [{ path, pattern, reason, owner, expires }]. `pattern` is the
// exact target/component-library literal. An entry may not name an unscanned
// file, may not carry fields outside the schema, and may not outlive `expires`.

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

// Start line of each top-level array element, for `path:line` findings.
function arrayElementLines(text) {
  const lines = [];
  let line = 1;
  let inString = false;
  let escape = false;
  let arrayDepth = 0;
  let objectDepth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '\n') {
      line += 1;
      continue;
    }
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') arrayDepth += 1;
    else if (ch === ']') arrayDepth -= 1;
    else if (arrayDepth === 1 && ch === '{') {
      if (objectDepth === 0) lines.push(line);
      objectDepth += 1;
    } else if (arrayDepth === 1 && ch === '}') objectDepth -= 1;
  }
  return lines;
}

function isCalendarDate(value) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

function loadAllowlist(root, scannedPaths, findings) {
  const path = ALLOWLIST;
  const absolute = join(root, path);
  const push = (rule, line, text) => findings.push({ rule, path, line, text, pattern: '' });
  if (!existsSync(absolute)) {
    push('allowlist-missing', 1, 'the boundary allowlist is required');
    return [];
  }
  const text = read(absolute);
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (error) {
    push('allowlist-malformed', 1, `invalid JSON: ${error.message}`);
    return [];
  }
  if (!Array.isArray(doc)) {
    push('allowlist-malformed', 1, 'the allowlist must be an array of entries');
    return [];
  }
  const startLines = arrayElementLines(text);
  const entries = [];
  doc.forEach((entry, index) => {
    const line = startLines[index] ?? 1;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      push('allowlist-malformed', line, `entry ${index} must be an object`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!ENTRY_FIELDS.includes(key))
        push('allowlist-unknown-field', line, `entry ${index} has unknown field "${key}"`);
    }
    let complete = true;
    for (const field of ENTRY_FIELDS) {
      const value = entry[field];
      if (typeof value !== 'string' || !value.trim()) {
        push('allowlist-malformed', line, `entry ${index} needs a non-empty "${field}"`);
        complete = false;
      }
    }
    if (!complete) return;
    if (!scannedPaths.has(entry.path)) {
      push('allowlist-unknown-path', line, `entry ${index} names an unscanned path "${entry.path}"`);
      return;
    }
    if (!isCalendarDate(entry.expires)) {
      push('allowlist-malformed', line, `entry ${index} has an invalid expires date "${entry.expires}"`);
      return;
    }
    entries.push({ ...entry, index, line });
  });
  return entries;
}

// ---------------------------------------------------------------------------
// Report.

function main() {
  const root = REPO_ROOT;
  const findings = [];
  const targetIds = readTargetIds(root, findings);
  const familyIds = readFamilyIds(root, findings);
  const context = { targetIds, familyIds };
  const scannedPaths = new Set();

  const codeFiles = (dir) =>
    readdirSync(join(root, dir))
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))
      .sort();

  for (const file of codeFiles(EMIT_DIR)) {
    const path = `${EMIT_DIR}/${file}`;
    scannedPaths.add(path);
    findings.push(
      ...detect(scanLines(read(join(root, path)), { exportedOnly: false }), { ...context, path })
    );
  }
  for (const file of codeFiles(TARGETS_DIR)) {
    const path = `${TARGETS_DIR}/${file}`;
    scannedPaths.add(path);
    findings.push(
      ...detect(scanLines(read(join(root, path)), { exportedOnly: true }), { ...context, path })
    );
  }

  const entries = loadAllowlist(root, scannedPaths, findings);
  const today = todayUtc();
  for (const entry of entries) {
    if (today > entry.expires)
      findings.push({
        rule: 'allowlist-expired',
        path: ALLOWLIST,
        line: entry.line,
        text: `${entry.path} "${entry.pattern}" expired ${entry.expires}; repair the code and delete the entry`,
        pattern: entry.pattern,
      });
  }
  for (const finding of findings) {
    if (!finding.pattern) continue;
    const entry = entries.find(
      (candidate) => candidate.path === finding.path && candidate.pattern === finding.pattern
    );
    if (entry && today <= entry.expires) finding.allowlistedBy = entry;
  }

  findings.sort(
    (left, right) =>
      left.path.localeCompare(right.path) ||
      left.line - right.line ||
      left.rule.localeCompare(right.rule)
  );
  const blocking = findings.filter((finding) => !finding.allowlistedBy);
  const code = findings.filter((finding) => CODE_RULES.has(finding.rule));
  const defects = findings.filter((finding) => !CODE_RULES.has(finding.rule));

  console.log(
    `architecture-boundary: ${code.length} finding(s), ${code.filter((f) => f.allowlistedBy).length} allowlisted, ${defects.length} allowlist/data defect(s)`
  );
  for (const finding of findings) {
    const cover = finding.allowlistedBy
      ? ` [allowlisted until ${finding.allowlistedBy.expires}]`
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

main();
