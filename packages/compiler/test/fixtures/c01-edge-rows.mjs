// Authored action bodies for the review-rules.md edge catalogue, shared by the Web matrix
// (c01-reverify) and the native GPUI run (c01-reverify-gpui). Each body takes numbers and
// returns a number, a string or a flat record, so ordinary JavaScript can state the expectation
// and Rust can assert it. `count` is the component's number state, initially 0.
// The catalogue's Callbacks and Views bullets and its owner-retirement entry have no row here.

/** An independent reading of the authoring text operations the rows use. */
export const referenceText = {
  fold: (value) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(),
  contains: (value, part) => value.includes(part),
};
export const EDGE_ROWS = [
  {
    name: 'parameters_destructured_record',
    body: `(run, pair: { a: number; b: number }): number => { const { a, b } = pair; return a - b; }`,
    args: [[{ a: 7, b: 2 }]],
    web: true,
  },
  {
    name: 'parameters_default_and_missing_argument',
    body: `(run, n: number): number => add(n) + add(n, undefined) + add(n, 0)`,
    prelude: `function add(a: number, b: number = 10): number { return a + b; }`,
    args: [[1]],
  },
  {
    name: 'parameters_rest_and_known_spread',
    body: `(run, n: number): number => sum(n, 2, 3) + sum(...[4, 5]) + sum()`,
    prelude: `function sum(...xs: number[]): number { let total = 0; for (const x of xs) total += x; return total; }`,
    args: [[1]],
  },
  {
    name: 'callees_table_conditional_and_function_parameter',
    body: `(run, n: number): number => ops.inc(n) * 100 + (n > 0 ? inc : dec)(n) * 10 + apply(dec, n)`,
    prelude: `const inc = (x: number): number => x + 1; const dec = (x: number): number => x - 1;
    const ops = { inc, dec };
    function apply(f: (x: number) => number, x: number): number { return f(x); }`,
    args: [[3], [-3]],
  },
  {
    name: 'names_destructured_constants_and_hoisted_declaration',
    body: `(run, n: number): number => later(n) + A * 10 + B`,
    prelude: `const { A, B } = { A: 1, B: 2 };
    function later(x: number): number { return x * 1000; }`,
    args: [[4]],
  },
  {
    name: 'statements_early_return_in_helper',
    body: `(run, n: number): number => clamp(n) + clamp(n * 100)`,
    prelude: `function clamp(x: number): number { if (x > 50) return 50; if (x < 0) { return 0; } return x; }`,
    args: [[7], [-7]],
  },
  {
    name: 'statements_reassignment_and_shadowing',
    body: `(run, n: number): number => {
      let x = n;
      x = x + 1;
      if (x > 2) { const n = 100; x = x + n; } else { x = x - 1; }
      { let x = 5; x = x + 1; }
      return x + n;
    }`,
    args: [[1], [5]],
  },
  {
    name: 'actions_sequential_writes_read_their_own_updates',
    body: `(run, n: number): number => {
      run.set(count, run.get(count) + n);
      const seen = run.get(count);
      run.set(count, run.get(count) * 2);
      return seen * 1000 + run.get(count);
    }`,
    args: [[3], [4]],
  },
  {
    name: 'actions_helper_argument_is_read_before_the_helper_writes',
    body: `(run, n: number): number => { bump(run, count, run.get(count) + n); return run.get(count); }`,
    prelude: `function bump(run: ActionContext, cell: StateHandle<number>, before: number): void { run.set(cell, 5); run.set(cell, run.get(cell) + before); }`,
    args: [[10], [1]],
  },
  {
    name: 'targets_negative_remainder_and_signed_zero',
    body: `(run, n: number) => ({ a: n % 3, b: 7 % n, c: (-n) % 3, d: 1 / (0 * n), e: n / 0 })`,
    args: [[-7]],
  },
  {
    name: 'targets_number_to_text',
    body: `(run, n: number): string => '' + n + '|' + (n / 3) + '|' + (n * 1e21) + '|' + (0.1 * n) + '|' + (n - n) + '|' + -n`,
    args: [[3], [0.5]],
  },
  {
    name: 'targets_text_comparison_and_length',
    body: `(run, n: number): string => (n > 1 ? 'b' : 'a') + ('é'.length + 'a😀'.length) + ('a' < 'b' ? 'lt' : 'ge') + ('Z' < 'a' ? 'lt' : 'ge')`,
    args: [[2]],
  },
  {
    name: 'targets_short_circuit_values',
    body: `(run, n: number): number => (n || 7) + (n && 100) + (n ?? 1000)`,
    args: [[0], [2]],
  },
  {
    name: 'targets_integer_like_arithmetic',
    body: `(run, n: number) => ({ floor: Math.floor(n / 2), round: Math.round(n + 0.5), trunc: Math.trunc(-n / 2), max: Math.max(n, 2), abs: Math.abs(-n), pow: n ** 2 })`,
    args: [[5], [-5]],
  },
  {
    name: 'targets_text_comparison',
    body: `(run, n: number): string => (n > 1 ? 'b' : 'a') + ('a' < 'b' ? 'lt' : 'ge') + ('Z' < 'a' ? 'lt' : 'ge') + ('é' < 'z' ? 'lt' : 'ge') + ('ab' < 'a' ? 'lt' : 'ge') + ('' <= '' ? 'le' : 'gt')`,
    args: [[2]],
  },
  {
    // JavaScript orders strings by UTF-16 code unit: an astral character starts with a
    // surrogate (0xD83D) and sorts before U+FFFF and U+E000. Rust orders by scalar value.
    name: 'targets_text_order_of_astral_characters',
    body: `(run, n: number): string => ('😀' < '\\uffff' ? 'lt' : 'ge') + ('\\u{10000}' < '\\ue000' ? 'lt' : 'ge') + ('\\ue000' > '😀' ? 'gt' : 'le') + ('😀' >= '\\uffff' ? 'ge' : 'lt')`,
    args: [[1]],
    gpuiDebt:
      'GPUI orders Rust strings by Unicode scalar value; ordinary JavaScript and the four Web targets order by UTF-16 code unit. No diagnostic is reported. The current foundation contract states no string ordering; the retired C-COMPILER-RELATIONAL-0001 required UTF-16 order.',
  },
  {
    name: 'targets_power_and_zero_divisor_remainder',
    body: `(run, n: number) => ({ pow: n ** 2, root: n ** 0.5, mod: n % 0, negzero: 0 - (n - n), neg: -(n - n) })`,
    args: [[9], [-2]],
  },
  {
    name: 'targets_bitwise_operators',
    body: `(run, n: number) => ({ or: n | 0, shl: n << 33, shr: n >> 1, ushr: n >>> 0, xor: n ^ 5, not: ~n })`,
    args: [[2147483649.7], [-3]],
  },
  {
    name: 'targets_number_to_text_template',
    body: `(run, n: number): string => \`\${n}|\${n / 3}|\${n * 1e21}|\${0.1 * n}|\${n - n}|\${-n}|\${n * 1e-7}|\${(0 - n) * 0}\``,
    args: [[3], [0.5]],
  },
  {
    name: 'targets_number_to_text_string_call',
    body: `(run, n: number): string => String(n / 3) + '|' + String(n * 1e21) + '|' + String(n * 1e-7)`,
    args: [[3]],
  },
  {
    name: 'callees_table_member',
    body: `(run, n: number): number => ops.inc(n) * 10 + ops.dec(n)`,
    prelude: `const ops = { inc: (x: number): number => x + 1, dec: (x: number): number => x - 1 };`,
    args: [[3]],
  },
  {
    name: 'callees_conditional',
    body: `(run, n: number): number => (n > 0 ? inc : dec)(n)`,
    prelude: `function inc(x: number): number { return x + 1; } function dec(x: number): number { return x - 1; }`,
    args: [[3], [-3]],
  },
  {
    name: 'statements_nested_branches_and_const_shadowing',
    body: `(run, n: number): number => {
      const x = n + 1;
      if (x > 2) { const n = 100; if (x > 5) { return n + x; } return n - x; }
      { const x = 5; run.set(count, x); }
      return x + n + run.get(count);
    }`,
    args: [[1], [2], [9]],
  },
  {
    name: 'targets_equality_of_nan_and_signed_zero',
    body: `(run, n: number) => ({ nan: (n / n === n / n) ? 1 : 0, zero: (0 * n === 0) ? 1 : 0, lt: (n / n < 1) ? 1 : 0, ne: (n / n !== n / n) ? 1 : 0 })`,
    args: [[0], [-1]],
  },
  {
    // review-rules.md: Web folds with NFKD, Mark removal and lowercase; GPUI declines.
    name: 'targets_unicode_fold',
    body: `(run, n: number): string => text.fold('ÉCOLE Ǆ ﬁ Å') + (text.contains('ab', 'b') ? 'y' : 'n')`,
    prelude: `import { text } from '@proto.ui/core/authoring';`,
    args: [[1]],
  },
];
