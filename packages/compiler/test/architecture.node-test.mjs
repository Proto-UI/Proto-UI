// The architecture ratchet: each rule counts a shape that internal/compiler/review-rules.md forbids.
// Forbidden shapes have zero remaining occurrences. R3 positively requires one validation boundary.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const at = (rel) => new URL(`../${rel}`, import.meta.url);
const read = (rel) => readFileSync(at(rel), 'utf8');
const listSources = (dir) => {
  const target = at(dir);
  if (!existsSync(target)) return [];
  return readdirSync(target, { withFileTypes: true })
    .flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return listSources(rel);
      return /\.(?:ts|mjs)$/.test(entry.name) ? [rel] : [];
    })
    .sort();
};
const printers = listSources('src/emit');
const hosts = listSources('src/hosts');
const targets = listSources('src/targets');
const producerSources = ['src/producer.ts', ...listSources('src/producer')];

const RULES = [
  // R1: a value is read through its declaration, never chosen by its type.
  {
    id: 'R1-checker-picks-body',
    pattern: /getResolvedSignature/g,
    baseline: { 'src/producer.ts': 0, 'src/frontend.ts': 0 },
  },
  {
    id: 'R1-type-name-picks-role',
    pattern: /isContextParam\(|symbol\?\.name/g,
    baseline: { 'src/producer.ts': 0 },
  },
  {
    id: 'R1-second-value-reader',
    pattern: /resolveConstExpr\(/g,
    baseline: { 'src/producer.ts': 0, 'src/frontend.ts': 0 },
  },
  {
    id: 'R1-raw-parameter-position',
    pattern: /\.parameters\[|paramsOf\([^)]*\)\.forEach\(\s*\([^)]*,\s*\w+\s*\)/g,
    baseline: { 'src/producer.ts': 0, 'src/producer/static-eval.ts': 0 },
  },
  {
    id: 'R1-cache-keyed-by-declaration',
    pattern: /helperCache: Map<ts\.Node/g,
    baseline: { 'src/producer.ts': 0 },
  },
  // R2: a read the compiler cannot make is a diagnostic, never a different read.
  { id: 'R2-binding-dropped', pattern: /comp\.env\.delete\(/g, baseline: { 'src/producer.ts': 0 } },
  // R3: the producer validates its complete result at a single boundary.
  {
    id: 'R3-produce-validates',
    pattern: /validateComponent\(/g,
    scope: producerSources,
    baseline: { 'src/producer.ts': 1 },
  },
  // R4: printers print what the middle end decided; they do not search behavior bodies for facts
  // or re-parse concatenated source strings into AST nodes.
  {
    id: 'R4-printer-derives-facts',
    pattern: /walkStmts\(|stmtHas\(|stmtTerminates\(/g,
    scope: printers,
    baseline: {},
  },
  {
    id: 'R4-emit-reparses-source',
    pattern: /ts\.createSourceFile\(/g,
    scope: [...printers, ...hosts],
    baseline: {},
  },
  {
    id: 'R4-host-ts-program',
    pattern: /ts\.createProgram\(|ts\.createCompilerHost\(/g,
    scope: hosts,
    baseline: {},
  },
  {
    id: 'R4-codewriter-retired',
    pattern: /code-writer|class CodeWriter|new CodeWriter/g,
    scope: [
      ...producerSources,
      'src/frontend.ts',
      'src/middle.ts',
      ...printers,
      ...hosts,
      ...targets,
    ],
    baseline: {},
  },
];
const DEFAULT_SCOPE = [
  ...producerSources,
  'src/frontend.ts',
  'src/middle.ts',
  ...targets,
  ...printers,
];

for (const rule of RULES) {
  test(`architecture rule ${rule.id} holds its baseline`, () => {
    const counts = Object.fromEntries(
      (rule.scope ?? DEFAULT_SCOPE)
        .map((f) => [f, (read(f).match(rule.pattern) ?? []).length])
        .filter(([f, n]) => n > 0 || f in rule.baseline)
    );
    assert.deepEqual(
      counts,
      rule.baseline,
      `${rule.id}: see internal/compiler/review-rules.md. Remove the new occurrence, or, if one was removed, lower the baseline.`
    );
  });
}

test('every architecture rule is written down in the review rules', () => {
  const doc = read('../../internal/compiler/review-rules.md');
  for (const rule of RULES)
    assert.ok(
      doc.includes(`\`${rule.id}\``),
      `${rule.id} is missing from internal/compiler/review-rules.md`
    );
});

test('host and svg layering boundaries hold', () => {
  for (const f of hosts.filter((f) => f.endsWith('.ts')))
    assert.doesNotMatch(read(f), /lowerLocalModule/, `${f} must not reference lowerLocalModule`);
  const wcHost = read('src/hosts/web-components.ts');
  assert.doesNotMatch(
    wcHost,
    /\bexport\s+function\s+nativeButtonModule\b/,
    'hosts must not export nativeButtonModule'
  );
  assert.doesNotMatch(
    wcHost,
    /\bexport\s+function\s+checkWebComponentsName\b/,
    'checkWebComponentsName must not be exported'
  );
  assert.doesNotMatch(
    read('src/svg-drawing.ts'),
    /from\s+['"]\.\/middle\.ts['"]/,
    'svg-drawing.ts must not import from middle.ts'
  );
  assert.doesNotMatch(
    read('src/middle.ts'),
    /function\s+trivialPureValue\b/,
    'middle.ts must not define trivialPureValue'
  );
  assert.match(read('src/ir.ts'), /export\s+function\s+trivialPureValue\b/);
});

// R1 self-test: positional binding through paramsOf(...).forEach((p, i) must not evade the rule.
test('R1-raw-parameter-position self-test covers paramsOf index-callback bypass', () => {
  const rule = RULES.find((item) => item.id === 'R1-raw-parameter-position');
  assert.ok(rule, 'R1-raw-parameter-position must exist');
  assert.ok(
    (rule.scope ?? DEFAULT_SCOPE).includes('src/producer/static-eval.ts'),
    'R1-raw-parameter-position scope must cover src/producer/static-eval.ts'
  );
  const matchCount = (source) => (source.match(rule.pattern) ?? []).length;
  for (const bad of [
    'fn.parameters[i]',
    'paramsOf(sig).forEach((p, i) => use(args[i]))',
    'paramsOf( sig ).forEach((param, index) => bind(param, index))',
  ]) {
    assert.ok(matchCount(bad) > 0, `must catch positional binding pattern: ${bad}`);
  }
  for (const clean of [
    'paramsOf(sig).forEach((p) => bindNamed(p));',
    'for (const p of paramsOf(sig)) bind(p);',
  ]) {
    assert.equal(matchCount(clean), 0, `must allow non-positional iteration: ${clean}`);
  }
});

// R4 self-tests: exercise the rule regexes, scopes and baselines on inline source samples so a
// weakened rule fails here even when the current tree happens to match its baseline.
const r4RuleById = (id) => {
  const rule = RULES.find((item) => item.id === id);
  assert.ok(rule, `${id} must be defined in RULES`);
  return rule;
};
const r4Counts = (rule, file, source) => {
  const n = (source.match(rule.pattern) ?? []).length;
  return n > 0 || file in rule.baseline ? { [file]: n } : {};
};
const assertR4Rejects = (rule, file, source) => {
  const inScope = (rule.scope ?? DEFAULT_SCOPE).includes(file);
  const counts = r4Counts(rule, file, source);
  assert.ok(
    inScope && file in counts,
    `${rule.id} must reject forbidden source in ${file} (inScope=${inScope}, matches=${counts[file] ?? 0})`
  );
  assert.throws(() => assert.deepEqual(counts, rule.baseline));
};
const assertR4Allows = (rule, file, source) => {
  assert.deepEqual(
    r4Counts(rule, file, source),
    rule.baseline,
    `${rule.id} rejected clean binding`
  );
};

test('R4-emit-reparses-source self-test covers hosts and printers createSourceFile', () => {
  const rule = r4RuleById('R4-emit-reparses-source');
  const parseSample = 'const sf = ts.createSourceFile(probe, text, ts.ScriptTarget.ES2022);';
  assertR4Rejects(rule, 'src/hosts/web-components.ts', parseSample);
  assertR4Rejects(rule, 'src/emit/typescript-local.ts', parseSample);
  const clean = 'const connected = member(self, "isConnected");';
  assertR4Allows(rule, 'src/hosts/web-components.ts', clean);
  assertR4Allows(rule, 'src/emit/typescript-local.ts', clean);
  for (const f of [...printers, ...hosts])
    assert.ok((rule.scope ?? DEFAULT_SCOPE).includes(f), `${rule.id} scope is missing ${f}`);
});

test('R4-host-ts-program self-test rejects createProgram and createCompilerHost in hosts', () => {
  const rule = r4RuleById('R4-host-ts-program');
  assertR4Rejects(rule, 'src/hosts/web-components.ts', 'const host = ts.createCompilerHost(opts);');
  assertR4Rejects(
    rule,
    'src/hosts/web-components.ts',
    'const program = ts.createProgram([probe], opts, host);'
  );
  assertR4Rejects(rule, 'src/hosts/react.ts', 'const program = ts.createProgram(roots, opts);');
  const cleanBinding = `
    export const webComponentsLocalBinding = (ctx) => ({
      element: (tag, svg, attributes, children) => element(ctx, tag, svg, attributes, children),
      inactive: member(ctx.self, 'isConnected'),
    });
  `;
  for (const f of hosts) {
    assert.ok((rule.scope ?? DEFAULT_SCOPE).includes(f), `${rule.id} scope is missing ${f}`);
    assertR4Allows(rule, f, cleanBinding);
  }
});

test('R4 createProgram and createCompilerHost stay out of all host modules', () => {
  const rule = r4RuleById('R4-host-ts-program');
  const listTs = (rel) =>
    readdirSync(at(rel), { withFileTypes: true }).flatMap((entry) => {
      const child = `${rel}/${entry.name}`;
      return entry.isDirectory() ? listTs(child) : entry.name.endsWith('.ts') ? [child] : [];
    });
  const hostHits = {};
  for (const file of listTs('src/hosts')) {
    const n = (read(file).match(rule.pattern) ?? []).length;
    if (n > 0) hostHits[file] = n;
  }
  assert.deepEqual(hostHits, {}, 'TS Program or compiler host creation inside hosts');
});
