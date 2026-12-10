// The architecture ratchet: each rule counts a shape that internal/compiler/review-rules.md forbids.
// A count is known debt. It must equal its baseline: a change that adds an occurrence fails, and one
// that removes an occurrence lowers the baseline here in the same diff, so the debt only falls.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const at = (rel) => new URL(`../${rel}`, import.meta.url);
const read = (rel) => readFileSync(at(rel), 'utf8');
const printers = readdirSync(at('src/emit')).map((f) => `src/emit/${f}`);

const RULES = [
  // R1: a value is read through its declaration, never chosen by its type.
  {
    id: 'R1-checker-picks-body',
    pattern: /getResolvedSignature/g,
    baseline: { 'src/producer.ts': 1, 'src/frontend.ts': 2 },
  },
  {
    id: 'R1-type-name-picks-role',
    pattern: /isContextParam\(|symbol\?\.name/g,
    baseline: { 'src/producer.ts': 4 },
  },
  {
    id: 'R1-second-value-reader',
    pattern: /resolveConstExpr\(/g,
    baseline: { 'src/producer.ts': 3, 'src/frontend.ts': 3 },
  },
  {
    id: 'R1-raw-parameter-position',
    pattern: /\.parameters\[/g,
    baseline: { 'src/producer.ts': 12 },
  },
  {
    id: 'R1-cache-keyed-by-declaration',
    pattern: /helperCache: Map<ts\.Node/g,
    baseline: { 'src/producer.ts': 1 },
  },
  // R2: a read the compiler cannot make is a diagnostic, never a different read.
  { id: 'R2-binding-dropped', pattern: /comp\.env\.delete\(/g, baseline: { 'src/producer.ts': 1 } },
  // R3: produced IR is valid IR. The producer validates what it returns (goal: 1).
  {
    id: 'R3-produce-validates',
    pattern: /validateComponent\(/g,
    scope: ['src/producer.ts'],
    baseline: { 'src/producer.ts': 0 },
  },
  // R4: printers print what the middle end decided; they do not search behavior bodies for facts.
  {
    id: 'R4-printer-derives-facts',
    pattern: /walkStmts\(|stmtHas\(/g,
    scope: printers,
    baseline: { 'src/emit/gpui.ts': 1, 'src/emit/ts-common.ts': 1, 'src/emit/vue.ts': 2 },
  },
];
const DEFAULT_SCOPE = [
  'src/producer.ts',
  'src/frontend.ts',
  'src/middle.ts',
  'src/targets/validate.ts',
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
