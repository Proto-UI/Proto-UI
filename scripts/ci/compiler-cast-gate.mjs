// Compiler cast gate.
//
// The compiler lowers author source into typed IR. An `as` assertion that
// disagrees with the value's real type hides a defect from `tsc` and from
// review. This gate:
//
//   1. rejects `as any`, `as never` and `as unknown` anywhere under
//      packages/compiler/src unless the exact line is listed with a reason in
//      compiler-cast-allowlist.json, and
//   2. fails when the total number of assertions rises above the recorded
//      baseline in compiler-cast-baseline.json.
//
// It reads the sources with a small masker instead of the `typescript`
// package, so it runs in a bare checkout with no node_modules, and it never
// type-checks, builds or tests anything.
//
// Usage:
//   node scripts/ci/compiler-cast-gate.mjs [--root <dir>] [--baseline <file>]
//     [--allowlist <file>] [--write-baseline] [--self-test]
//   pnpm check:compiler-casts

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const argv = process.argv.slice(2);
const option = (name) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
};
const has = (name) => argv.includes(name);

if (has('--help')) {
  console.log(
    'usage: node scripts/ci/compiler-cast-gate.mjs [--root <dir>] ' +
      '[--baseline <file>] [--allowlist <file>] [--write-baseline] [--self-test]'
  );
  process.exit(0);
}

const root = option('--root') ?? repositoryRoot;
const sourceRoot = join(root, 'packages', 'compiler', 'src');
const baselinePath =
  option('--baseline') ?? join(root, 'scripts', 'ci', 'compiler-cast-baseline.json');
const allowlistPath =
  option('--allowlist') ?? join(root, 'scripts', 'ci', 'compiler-cast-allowlist.json');

const BANNED = new Set(['any', 'never', 'unknown']);
const TOKEN = /[A-Za-z_$][\w$]*|\S/g;
// A type expression starts with a name, `{`, `(` or `[`.
const TYPE_START = /^([A-Za-z_$]|\{|\(|\[)/;
// These never end the value an `as` assertion applies to, so the token after
// them is an identifier or punctuation named `as`, not an assertion.
const NOT_A_VALUE = new Set([
  'const',
  'let',
  'var',
  'function',
  'class',
  'import',
  'export',
  'new',
  'typeof',
  'return',
  'id',
  'of',
  'in',
  ',',
  '(',
  '.',
  ':',
  '=',
  '?',
  ';',
]);

// Blanks comments, string literals and template-literal text while keeping
// code inside `${...}` substitutions and every newline. Offsets and line
// numbers therefore match the original source exactly.
function maskSource(source) {
  const out = source.split('');
  const templates = []; // code contexts opened by `${`
  let mode = 'code';
  let i = 0;
  const hide = (index) => {
    if (source[index] !== '\n') out[index] = ' ';
  };
  while (i < source.length) {
    const char = source[i];
    const next = source[i + 1];
    if (mode === 'code') {
      const code = templates[templates.length - 1];
      if (code && char === '}') {
        if (code.braces === 0) {
          templates.pop();
          hide(i);
          mode = 'template';
          i++;
          continue;
        }
        code.braces--;
        i++;
        continue;
      }
      if (code && char === '{') {
        code.braces++;
        i++;
        continue;
      }
      if (char === '/' && next === '/') {
        mode = 'line';
        hide(i);
        hide(i + 1);
        i += 2;
        continue;
      }
      if (char === '/' && next === '*') {
        mode = 'block';
        hide(i);
        hide(i + 1);
        i += 2;
        continue;
      }
      if (char === "'") {
        mode = 'single';
        hide(i);
        i++;
        continue;
      }
      if (char === '"') {
        mode = 'double';
        hide(i);
        i++;
        continue;
      }
      if (char === '`') {
        mode = 'template';
        hide(i);
        i++;
        continue;
      }
      i++;
      continue;
    }
    if (mode === 'line') {
      if (char === '\n') {
        mode = 'code';
        i++;
        continue;
      }
      hide(i);
      i++;
      continue;
    }
    if (mode === 'block') {
      if (char === '*' && next === '/') {
        hide(i);
        hide(i + 1);
        i += 2;
        mode = 'code';
        continue;
      }
      hide(i);
      i++;
      continue;
    }
    if (mode === 'single' || mode === 'double') {
      if (char === '\\') {
        hide(i);
        if (i + 1 < source.length) hide(i + 1);
        i += 2;
        continue;
      }
      if ((mode === 'single' && char === "'") || (mode === 'double' && char === '"')) {
        hide(i);
        i++;
        mode = 'code';
        continue;
      }
      hide(i);
      i++;
      continue;
    }
    // Template literal text.
    if (char === '\\') {
      hide(i);
      if (i + 1 < source.length) hide(i + 1);
      i += 2;
      continue;
    }
    if (char === '`') {
      hide(i);
      i++;
      mode = 'code';
      continue;
    }
    if (char === '$' && next === '{') {
      hide(i);
      hide(i + 1);
      i += 2;
      mode = 'code';
      templates.push({ braces: 0 });
      continue;
    }
    hide(i);
    i++;
    continue;
  }
  return out.join('');
}

function enclosingBrace(masked, index) {
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    const char = masked[i];
    if (char === '}') depth++;
    else if (char === '{') {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

// True for `import { a as b }`, `import * as ns`, `export { a as b }` and
// friends: an `as` that renames a binding, not an assertion.
function isImportExportAlias(tokens, index, masked) {
  const token = tokens[index];
  const previous = tokens[index - 1];
  if (previous && (previous.value === 'import' || previous.value === 'export')) return true;
  if (previous && previous.value === '*') {
    let cursor = index - 2;
    if (tokens[cursor]?.value === 'type') cursor--;
    const owner = tokens[cursor]?.value;
    if (owner === 'import' || owner === 'export') return true;
  }
  const open = enclosingBrace(masked, token.index);
  if (open < 0) return false;
  let start = open - 1;
  while (start >= 0 && masked[start] !== ';') start--;
  const head = masked.slice(start + 1, open).trim();
  return /^(import|export)\b/.test(head) && !head.includes('=') && !/\bdefault\b/.test(head);
}

function scanSource(source) {
  const masked = maskSource(source);
  const tokens = [];
  TOKEN.lastIndex = 0;
  let match;
  while ((match = TOKEN.exec(masked))) tokens.push({ value: match[0], index: match.index });
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (index) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (lineStarts[mid] <= index) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
  const lines = source.split('\n');
  const assertions = [];
  let asConst = 0;
  for (let t = 0; t < tokens.length; t++) {
    if (tokens[t].value !== 'as') continue;
    const target = tokens[t + 1];
    if (isImportExportAlias(tokens, t, masked)) continue;
    if (!target || !TYPE_START.test(target.value)) continue;
    const previous = tokens[t - 1];
    if (previous && NOT_A_VALUE.has(previous.value)) continue;
    if (target.value === 'const') {
      asConst++;
      continue;
    }
    const line = lineOf(tokens[t].index);
    assertions.push({
      line,
      text: lines[line - 1].trim(),
      banned: BANNED.has(target.value) ? target.value : undefined,
    });
  }
  return { assertions, asConst };
}

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) files.push(path);
  }
  return files.sort();
}

function selfTest() {
  const cases = [
    ['const a = b as any;', 1, 1],
    ['const a = b as Foo;', 1, 0],
    ['import { a as b } from "./x.ts";', 0, 0],
    ['import * as ns from "./x.ts";', 0, 0],
    ['import type * as IR from "./x.ts";', 0, 0],
    ['export { a as b };', 0, 0],
    ['const s = "x as any";', 0, 0],
    ['const as = 1; as.length;', 0, 0],
    ['(b, as) => as;', 0, 0],
    ['const t = `x ${y as any}`;', 1, 1],
    ['// as any\nconst x = 1;', 0, 0],
    ['const a = [b, c] as const;', 0, 0],
    ['export default { foo: bar as Baz };', 1, 0],
    ['const a = (b) as Foo;', 1, 0],
    ['const a = b! as Foo;', 1, 0],
  ];
  for (const [source, assertions, banned] of cases) {
    const scanned = scanSource(source);
    const foundBanned = scanned.assertions.filter((item) => item.banned).length;
    if (scanned.assertions.length !== assertions || foundBanned !== banned) {
      console.error(
        `[compiler-casts] self-test failed for ${JSON.stringify(source)}: ` +
          `assertions=${scanned.assertions.length} banned=${foundBanned}`
      );
      process.exit(2);
    }
  }
  console.log('[compiler-casts] self-test OK');
}

if (has('--self-test')) {
  selfTest();
  process.exit(0);
}

if (!existsSync(sourceRoot) || !statSync(sourceRoot).isDirectory()) {
  console.error(`[compiler-casts] no compiler sources at ${sourceRoot}`);
  process.exit(2);
}

const allowlist = existsSync(allowlistPath)
  ? (JSON.parse(readFileSync(allowlistPath, 'utf8')).allow ?? [])
  : [];
const allowed = new Map(
  allowlist.map((entry) => [`${entry.file}\u0000${entry.line}`, entry.reason ?? ''])
);
const usedAllowlist = new Set();

const files = walk(sourceRoot);
const violations = [];
let total = 0;
let asConst = 0;
for (const file of files) {
  const relativeFile = relative(root, file).split('\\').join('/');
  const scanned = scanSource(readFileSync(file, 'utf8'));
  total += scanned.assertions.length;
  asConst += scanned.asConst;
  if (has('--list'))
    for (const assertion of scanned.assertions)
      console.log(`${relativeFile}:${assertion.line}: ${assertion.text}`);
  for (const assertion of scanned.assertions) {
    if (!assertion.banned) continue;
    const key = `${relativeFile}\u0000${assertion.text}`;
    if (allowed.has(key)) {
      if (!allowed.get(key).trim()) {
        violations.push(
          `${relativeFile}:${assertion.line}: as ${assertion.banned} (allowlist reason is empty)`
        );
      } else {
        usedAllowlist.add(key);
      }
      continue;
    }
    violations.push(`${relativeFile}:${assertion.line}: as ${assertion.banned}`);
  }
}

for (const key of allowed.keys()) {
  if (!usedAllowlist.has(key)) {
    const [file, line] = key.split('\u0000');
    violations.push(`${file}: stale allowlist entry (no matching banned assertion): ${line}`);
  }
}

if (has('--write-baseline')) {
  writeFileSync(baselinePath, `${JSON.stringify({ totalAssertions: total, asConst }, null, 2)}\n`);
  console.log(
    `[compiler-casts] baseline written to ${relative(root, baselinePath)}: ` +
      `assertions=${total} as-const=${asConst}`
  );
  process.exit(violations.length ? 1 : 0);
}

const baseline = existsSync(baselinePath)
  ? JSON.parse(readFileSync(baselinePath, 'utf8'))
  : undefined;
const expected = baseline?.totalAssertions;
if (typeof expected !== 'number') {
  violations.push(
    `no assertion baseline at ${baselinePath}; run with --write-baseline once the count is reviewed`
  );
} else if (total > expected) {
  violations.push(
    `${total - expected} new assertion(s): ${total} > baseline ${expected}; ` +
      'replace the assertion with typed code, or record a reviewed allowlist/baseline decision'
  );
}

if (violations.length) {
  for (const violation of violations) console.error(`[compiler-casts] ${violation}`);
  console.error(
    `[compiler-casts] FAILED assertions=${total} banned-allowlisted=${usedAllowlist.size}`
  );
  process.exit(1);
}

if (typeof expected === 'number' && total < expected)
  console.log(
    `[compiler-casts] ${expected - total} assertion(s) below baseline; ` +
      'run with --write-baseline to lock the improvement in'
  );
console.log(
  `[compiler-casts] OK assertions=${total} baseline=${expected} ` +
    `as-const=${asConst} banned-allowlisted=${usedAllowlist.size}`
);
