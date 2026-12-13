// Compiler cast gate.
//
// The compiler lowers author source into typed IR. An `as` assertion that
// disagrees with the value's real type hides a defect from `tsc` and from
// review. This gate:
//
//   1. rejects direct `as any`, `as never` and `as unknown` assertions, plus
//      transparent array, tuple, parenthesized, union, intersection and readonly
//      wrappers, anywhere under packages/compiler/src unless the exact AST context is
//      compiler-cast-allowlist.json, and
//   2. fails when the total number of assertions rises above the recorded
//      baseline in compiler-cast-baseline.json.
//
// It parses the sources with the TypeScript compiler API, so comments, strings,
// regular expressions and JSX cannot create false assertions. It never
// type-checks, builds or tests anything.
//
// Usage:
//   node scripts/ci/compiler-cast-gate.mjs [--root <dir>] [--baseline <file>]
//     [--allowlist <file>] [--base-ref <git-ref>] [--write-baseline] [--self-test]
//   pnpm check:compiler-casts

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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
      '[--baseline <file>] [--allowlist <file>] [--base-ref <git-ref>] ' +
      '[--write-baseline] [--self-test]'
  );
  process.exit(0);
}

const root = option('--root') ?? repositoryRoot;
const sourceRoot = join(root, 'packages', 'compiler', 'src');
const baselinePath =
  option('--baseline') ?? join(root, 'scripts', 'ci', 'compiler-cast-baseline.json');
const allowlistPath =
  option('--allowlist') ?? join(root, 'scripts', 'ci', 'compiler-cast-allowlist.json');
const baseRef = option('--base-ref') ?? process.env.PR_TARGET_REF;

function bannedTypeName(type) {
  if (type.kind === ts.SyntaxKind.AnyKeyword) return 'any';
  if (type.kind === ts.SyntaxKind.NeverKeyword) return 'never';
  if (type.kind === ts.SyntaxKind.UnknownKeyword) return 'unknown';
  if (ts.isArrayTypeNode(type) || ts.isParenthesizedTypeNode(type))
    return bannedTypeName(type.elementType ?? type.type);
  if (ts.isTypeOperatorNode(type)) return bannedTypeName(type.type);
  if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) {
    for (const member of type.types) {
      const banned = bannedTypeName(member);
      if (banned) return banned;
    }
  }
  if (ts.isTupleTypeNode(type)) {
    for (const element of type.elements) {
      const nested =
        ts.isNamedTupleMember(element) ||
        ts.isOptionalTypeNode(element) ||
        ts.isRestTypeNode(element)
          ? element.type
          : element;
      const banned = bannedTypeName(nested);
      if (banned) return banned;
    }
  }
  return undefined;
}

function assertionContext(node, sourceFile, source) {
  let owner = node.parent;
  while (
    owner &&
    !ts.isVariableDeclaration(owner) &&
    !ts.isPropertyAssignment(owner) &&
    !ts.isBinaryExpression(owner)
  ) {
    owner = owner.parent;
  }
  const start = owner?.getStart(sourceFile) ?? node.getStart(sourceFile);
  return source.slice(start, node.end).replace(/\s+/g, ' ').trim();
}

const assertionKey = (relativeFile, assertion) => `${relativeFile}\u0000${assertion.context}`;

function buildAllowlist(entries) {
  const allowed = new Map();
  const duplicates = [];
  for (const entry of entries) {
    const key = `${entry.file}\u0000${entry.context ?? ''}`;
    if (allowed.has(key)) duplicates.push(key);
    else allowed.set(key, entry.reason ?? '');
  }
  return { allowed, duplicates };
}

function scanSource(source, fileName = 'compiler-cast-gate.ts') {
  const scriptKind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind
  );
  const assertions = [];
  let asConst = 0;
  function visit(node) {
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      if (ts.isAsExpression(node) && ts.isConstTypeReference(node.type)) {
        asConst++;
      } else {
        const start = node.getStart(sourceFile);
        const line = sourceFile.getLineAndCharacterOfPosition(start).line + 1;
        const lineStart = sourceFile.getPositionOfLineAndCharacter(line - 1, 0);
        const lineEnd = source.indexOf('\n', lineStart);
        const text = source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd).trim();
        assertions.push({
          line,
          text,
          context: assertionContext(node, sourceFile, source),
          banned: bannedTypeName(node.type),
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return { assertions, asConst };
}

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) files.push(path);
  }
  return files.sort();
}

function gitTextAtRef(ref, file) {
  return execFileSync('git', ['-C', root, 'show', `${ref}:${file}`], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function sourceBaselineAtRef(ref) {
  const files = execFileSync(
    'git',
    ['-C', root, 'ls-tree', '-r', '--name-only', ref, '--', 'packages/compiler/src'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  )
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.d.ts'));
  let totalAssertions = 0;
  let asConst = 0;
  for (const file of files) {
    const scanned = scanSource(gitTextAtRef(ref, file), file);
    totalAssertions += scanned.assertions.length;
    asConst += scanned.asConst;
  }
  return { totalAssertions, asConst, sourceDerived: true };
}

function readBaselineAtRef(ref) {
  const baselineRelativePath = relative(root, baselinePath).split('\\').join('/');
  if (baselineRelativePath === '..' || baselineRelativePath.startsWith('../'))
    return sourceBaselineAtRef(ref);
  execFileSync('git', ['-C', root, 'rev-parse', '--verify', `${ref}^{commit}`], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    return { ...JSON.parse(gitTextAtRef(ref, baselineRelativePath)), sourceDerived: false };
  } catch (error) {
    const basePathExists = execFileSync(
      'git',
      ['-C', root, 'ls-tree', '-r', '--name-only', ref, '--', baselineRelativePath],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    )
      .trim()
      .split('\n')
      .includes(baselineRelativePath);
    if (!basePathExists) return sourceBaselineAtRef(ref);
    throw error;
  }
}

function selfTest() {
  const cases = [
    ['const a = b as any;', 1, 1],
    ['const a = b as any[];', 1, 1],
    ['const a = b as never[];', 1, 1],
    ['const a = b as unknown[];', 1, 1],
    ['const a = b as [string, any];', 1, 1],
    ['const a = b as Promise<unknown>;', 1, 0],
    ['const a = b as { value: never };', 1, 0],
    ['const a = b as string | any;', 1, 1],
    ['const a = b as string & unknown;', 1, 1],
    ['const a = <any>b;', 1, 1],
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
    ['const r = /as any/.test(source);', 0, 0],
    ['const jsx = <Widget label="as any" />;', 0, 0, 'compiler-cast-gate.tsx'],
  ];
  for (const [source, assertions, banned, fileName] of cases) {
    const scanned = scanSource(source, fileName);
    const foundBanned = scanned.assertions.filter((item) => item.banned).length;
    if (scanned.assertions.length !== assertions || foundBanned !== banned) {
      console.error(
        `[compiler-casts] self-test failed for ${JSON.stringify(source)}: ` +
          `assertions=${scanned.assertions.length} banned=${foundBanned}`
      );
      process.exit(2);
    }
  }
  const contextCase = scanSource('const value = input as never, other = 1;').assertions[0];
  if (
    !contextCase ||
    contextCase.context !== 'value = input as never' ||
    assertionKey('fixture.ts', contextCase) !== 'fixture.ts\u0000value = input as never'
  ) {
    console.error('[compiler-casts] self-test failed for AST allowlist context');
    process.exit(2);
  }
  const duplicateAllowlist = buildAllowlist([
    { file: 'fixture.ts', context: 'value = input as never', reason: 'first' },
    { file: 'fixture.ts', context: 'value = input as never', reason: 'second' },
  ]);
  if (duplicateAllowlist.allowed.size !== 1 || duplicateAllowlist.duplicates.length !== 1) {
    console.error('[compiler-casts] self-test failed for duplicate allowlist keys');
    process.exit(2);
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
const { allowed, duplicates: duplicateAllowlistKeys } = buildAllowlist(allowlist);
const usedAllowlist = new Set();

const files = walk(sourceRoot);
const violations = duplicateAllowlistKeys.map((key) => {
  const [file, context] = key.split('\u0000');
  return `${file}: duplicate allowlist entry: ${context}`;
});
let total = 0;
let asConst = 0;
for (const file of files) {
  const relativeFile = relative(root, file).split('\\').join('/');
  const scanned = scanSource(readFileSync(file, 'utf8'), file);
  total += scanned.assertions.length;
  asConst += scanned.asConst;
  if (has('--list'))
    for (const assertion of scanned.assertions)
      console.log(`${relativeFile}:${assertion.line}: ${assertion.text}`);
  for (const assertion of scanned.assertions) {
    if (!assertion.banned) continue;
    const key = assertionKey(relativeFile, assertion);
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
    const [file, context] = key.split('\u0000');
    violations.push(`${file}: stale allowlist entry (no matching banned assertion): ${context}`);
  }
}

const baseline = existsSync(baselinePath)
  ? JSON.parse(readFileSync(baselinePath, 'utf8'))
  : undefined;
const expected = baseline?.totalAssertions;
const expectedAsConst = baseline?.asConst;
let baseBaseline;
if (baseRef) {
  try {
    baseBaseline = readBaselineAtRef(baseRef);
  } catch (error) {
    violations.push(`could not read baseline from base ref ${baseRef}: ${error.message}`);
  }
}

if (!has('--write-baseline')) {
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
  if (typeof expectedAsConst === 'number' && asConst > expectedAsConst) {
    violations.push(
      `${asConst - expectedAsConst} new as-const assertion(s): ${asConst} > baseline ${expectedAsConst}`
    );
  }
}

if (baseBaseline) {
  if (baseBaseline.sourceDerived) {
    if (typeof baseline?.totalAssertions === 'number' && baseline.totalAssertions !== total) {
      violations.push(
        `initial baseline totalAssertions must equal the current count when ${baseRef} has no baseline: ` +
          `${baseline.totalAssertions} !== ${total}`
      );
    }
    if (typeof baseline?.asConst === 'number' && baseline.asConst !== asConst) {
      violations.push(
        `initial baseline asConst must equal the current count when ${baseRef} has no baseline: ` +
          `${baseline.asConst} !== ${asConst}`
      );
    }
  }
  if (
    typeof baseline?.totalAssertions === 'number' &&
    typeof baseBaseline.totalAssertions === 'number' &&
    baseline.totalAssertions > baseBaseline.totalAssertions
  ) {
    violations.push(
      `baseline totalAssertions rises across ${baseRef}: ${baseline.totalAssertions} > ` +
        `${baseBaseline.totalAssertions}`
    );
  }
  if (
    typeof baseline?.asConst === 'number' &&
    typeof baseBaseline.asConst === 'number' &&
    baseline.asConst > baseBaseline.asConst
  ) {
    violations.push(
      `baseline asConst rises across ${baseRef}: ${baseline.asConst} > ${baseBaseline.asConst}`
    );
  }
  if (typeof baseBaseline.totalAssertions === 'number' && total > baseBaseline.totalAssertions) {
    violations.push(
      `${total - baseBaseline.totalAssertions} assertion(s) above base ref ${baseRef}: ` +
        `${total} > ${baseBaseline.totalAssertions}`
    );
  }
  if (typeof baseBaseline.asConst === 'number' && asConst > baseBaseline.asConst) {
    violations.push(
      `${asConst - baseBaseline.asConst} as-const assertion(s) above base ref ${baseRef}: ` +
        `${asConst} > ${baseBaseline.asConst}`
    );
  }
}

if (has('--write-baseline')) {
  if (!violations.length) {
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ totalAssertions: total, asConst }, null, 2)}\n`
    );
    console.log(
      `[compiler-casts] baseline written to ${relative(root, baselinePath)}: ` +
        `assertions=${total} as-const=${asConst}`
    );
    process.exit(0);
  }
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
