// The Rust syntax tree printer: grammar-required parentheses, string escapes, rustfmt-stable
// layout and a slice of the legacy GPUI output rebuilt as a tree.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  path as p,
  printExpr,
  printItems,
  printItemsWithOrigins,
  strLit,
  withRustOrigin,
} from '../src/emit/rust-ast.ts';
import { optimizeGpuiPureItems } from '../src/hosts/gpui/pure-functions.ts';
import { readBaseline } from './golden/archive.mjs';
import { resolveRustTools } from './fixtures/rust-tools.mjs';

function scratch(files, run) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rust-ast-'));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const exec = (bin, args, cwd) => spawnSync(bin, args, { cwd, encoding: 'utf8' });
/** Compile and run `main.rs`; returns the run result. */
const runMain = (rustc, source) =>
  scratch({ 'main.rs': source }, (dir) => {
    const built = exec(rustc, ['--edition', '2021', '-o', 'main', 'main.rs'], dir);
    assert.equal(built.status, 0, built.stderr);
    return exec(path.join(dir, 'main'), [], dir);
  });
const formatted = (rustfmt, source) =>
  scratch({ 'lib.rs': source }, (dir) => {
    const r = exec(rustfmt, ['--edition', '2021', '--emit', 'stdout', '--quiet', 'lib.rs'], dir);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  });

const int = (value, suffix) => ({ kind: 'int', value, suffix });
const bool = (value) => ({ kind: 'bool', value });
const ref = (name) => ({ kind: 'path', path: p(name) });
const ty = (name, args) => ({ kind: 'path', path: p(name, args) });
const bin = (op, left, right) => ({ kind: 'binary', op, left, right });
const un = (op, expr) => ({ kind: 'unary', op, expr });
const call = (fn, ...args) => ({ kind: 'call', fn: typeof fn === 'string' ? ref(fn) : fn, args });
const method = (on, name, ...args) => ({ kind: 'method', on, name, args });
const field = (on, name) => ({ kind: 'field', on, name });
const block = (stmts, tail) => ({ stmts, tail });
const ident = (name, mut) => ({ kind: 'ident', name, mut });
const lam = (params, body, extra) => ({
  kind: 'closure',
  params: params.map((name) => ({ pat: ident(name) })),
  body,
  ...extra,
});
const ret = (value) => ({ kind: 'return', value });
const exprStmt = (expr) => ({ kind: 'expr', expr });
const letStmt = (name, init, type, extra) => ({
  kind: 'let',
  pat: ident(name),
  type,
  init,
  ...extra,
});
const self = ref('self');

/** Independent meaning of an integer/boolean tree, read straight from the tree. */
function evaluate(e) {
  switch (e.kind) {
    case 'int':
    case 'bool':
      return e.kind === 'int' ? Number(e.value) : e.value;
    case 'unary': {
      const v = evaluate(e.expr);
      return { '-': -v, '!': !v, '*': v, '&': v }[e.op];
    }
    case 'method':
      assert.equal(e.name, 'abs');
      return Math.abs(evaluate(e.on));
    case 'binary': {
      const l = evaluate(e.left);
      const r = evaluate(e.right);
      const ops = {
        '+': l + r, '-': l - r, '*': l * r, '/': Math.trunc(l / r), '%': l % r,
        '<<': l << r, '>>': l >> r, '&': l & r, '|': l | r, '^': l ^ r,
        '==': l === r, '!=': l !== r, '<': l < r, '>': l > r, '<=': l <= r, '>=': l >= r,
        '&&': l && r, '||': l || r,
      }; // prettier-ignore
      return ops[e.op];
    }
  }
  throw new Error(`no evaluation for ${e.kind}`);
}

test('the printer adds exactly the parentheses Rust needs to keep each tree meaning', (t) => {
  // [tree, printed, text a parenthesis-free printer would produce (it means something else)]
  const valued = [
    [bin('-', int(10), bin('-', int(4), int(3))), '10 - (4 - 3)', '10 - 4 - 3'],
    [bin('-', bin('-', int(10), int(4)), int(3)), '10 - 4 - 3'],
    [bin('*', bin('+', int(1), int(2)), int(3)), '(1 + 2) * 3', '1 + 2 * 3'],
    [bin('+', int(1), bin('*', int(2), int(3))), '1 + 2 * 3'],
    [bin('/', int(100), bin('/', int(10), int(2))), '100 / (10 / 2)', '100 / 10 / 2'],
    [bin('+', bin('<<', int(1), int(2)), int(1)), '(1 << 2) + 1', '1 << 2 + 1'],
    [bin('<<', int(1), bin('+', int(2), int(1))), '1 << 2 + 1'],
    [bin('&', int(6), bin('|', int(3), int(8))), '6 & (3 | 8)', '6 & 3 | 8'],
    [bin('^', bin('|', int(1), int(2)), int(3)), '(1 | 2) ^ 3', '1 | 2 ^ 3'],
    [un('-', bin('-', int(1), int(3))), '-(1 - 3)', '-1 - 3'],
    [bin('-', int(1), un('-', int(3))), '1 - -3'],
    [method(un('-', int(5, 'i32')), 'abs'), '(-5_i32).abs()', '-5_i32.abs()'],
    [un('-', method(int(5, 'i32'), 'abs')), '-5_i32.abs()'],
    [bin('*', un('*', un('&', bin('+', int(1), int(2)))), int(2)), '*&(1 + 2) * 2', '*&1 + 2 * 2'],
    [bin('&&', bool(false), bin('||', bool(true), bool(true))), 'false && (true || true)', 'false && true || true'],
    [un('!', bin('&&', bool(true), bool(false))), '!(true && false)', '!true && false'],
    [bin('&&', bin('<', int(1), int(2)), bin('>', int(3), int(4))), '1 < 2 && 3 > 4'],
    [bin('==', bin('==', int(1), int(1)), bool(true)), '(1 == 1) == true'],
    [bin('==', bin('<', int(1), int(2)), bin('>', int(2), int(1))), '(1 < 2) == (2 > 1)'],
  ]; // prettier-ignore
  const s = (name, x) => ({ kind: 'struct', path: p(name), fields: [{ name: 'x', value: x }] });
  const ifElse = (cond, a, b) => ({ kind: 'if', cond, then: block([], a), else: block([], b) });
  const match = (on, arms) => ({ kind: 'match', on, arms });
  // Shapes beyond the operator table, with the value Rust must compute for them.
  const shaped = [
    [call(lam([], bin('+', int(1), int(2)))), '(|| 1 + 2)()', 3],
    [call(field(ref('p'), 'f')), '(p.f)()', 7],
    [ifElse(bin('==', s('P', int(1)), ref('q')), int(1), int(2)), 'if (P { x: 1 }) == q { 1 } else { 2 }', 2],
    [method(ifElse(bool(true), int(1, 'i32'), int(2, 'i32')), 'abs'), 'if true { 1_i32 } else { 2_i32 }.abs()', 1],
    [{ kind: 'block', block: block([], bin('+', match(int(1), [{ pat: { kind: 'wild' }, body: int(2) }]), int(1))) },
      '{\n    (match 1 {\n        _ => 2,\n    }) + 1\n}', 3],
    [{ kind: 'block', label: 'l', block: block([exprStmt({ kind: 'if', cond: ref('flag'), then: block([exprStmt({ kind: 'break', label: 'l', value: bin('+', int(4), int(1)) })]) })], int(0)) },
      "'l: {\n    if flag {\n        break 'l 4 + 1;\n    }\n    0\n}", 5],
  ]; // prettier-ignore
  const textOnly = [
    [bin('|=', ref('changed'), bin('||', ref('a'), ref('b'))), 'changed |= a || b'],
    [bin('=', ref('a'), bin('=', ref('b'), ref('c'))), 'a = b = c'],
    [bin('+', ref('a'), ret(ref('b'))), 'a + (return b)'],
    [{ kind: 'try', expr: un('*', ref('r')) }, '(*r)?'],
    [field(un('&mut', ref('x')), 'y'), '(&mut x).y'],
    [{ kind: 'path', path: p('None', [ty('u8')]) }, 'None::<u8>'],
    [{ kind: 'if', cond: { kind: 'let', pat: { kind: 'tupleStruct', path: p('Some'), items: [ident('v')] }, expr: bin('&&', ref('a'), ref('b')) }, then: block([]) },
      'if let Some(v) = (a && b) {}'],
    [{ kind: 'block', block: block([letStmt('v', ifElse(ref('c'), ref('a'), ref('b')), undefined, { pat: { kind: 'tupleStruct', path: p('Some'), items: [ident('v')] }, else: block([], ret()) })]) },
      '{\n    let Some(v) = (if c { a } else { b }) else {\n        return;\n    };\n}'],
  ]; // prettier-ignore
  for (const [tree, text, wrong] of valued) {
    assert.equal(printExpr(tree), text);
    if (wrong) assert.notEqual(text, wrong);
  }
  for (const [tree, text] of [...shaped, ...textOnly]) assert.equal(printExpr(tree), text);
  const tools = resolveRustTools(
    t,
    ['rustc'],
    'the printed table is checked, its runtime meaning is not'
  );
  if (!tools) return;
  const checks = valued.flatMap(([tree, text, wrong], i) => {
    const value = evaluate(tree);
    const lines = [`assert!((${text}) == ${value}, "row ${i}");`];
    if (wrong) lines.push(`assert!((${wrong}) != ${value}, "control ${i}");`);
    return lines;
  });
  checks.push(
    ...shaped.map(([, text, value], i) => `assert!((${text}) == ${value}, "shape ${i}");`)
  );
  const run = runMain(
    tools.rustc,
    `#![allow(warnings)]\n#[derive(PartialEq)] struct P { x: i32 }\nstruct F { f: fn() -> i32 }\n` +
      `fn main() {\n let p = F { f: || 7 }; let q = P { x: 2 }; let flag = true;\n ${checks.join('\n ')}\n println!("ok");\n}\n`
  );
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, 'ok\n');
});

test('string literals escape exactly what Rust needs and keep every scalar value', (t) => {
  const table = [
    ['plain text', '"plain text"'],
    ['say "hi" \\ there', '"say \\"hi\\" \\\\ there"'],
    ['a\nb\rc\td', '"a\\nb\\rc\\td"'],
    ['\0\x01\x1f\x7f\x85\x9f', '"\\u{0}\\u{1}\\u{1f}\\u{7f}\\u{85}\\u{9f}"'],
    ['  ', '"\\u{2028}\\u{2029}"'],
    ['‪‮⁦⁩', '"\\u{202a}\\u{202e}\\u{2066}\\u{2069}"'],
    ["é中\u{1f600}{}'", '"é中\u{1f600}{}\'"'],
  ];
  for (const [value, text] of table) assert.equal(printExpr({ kind: 'str', value }), text);
  assert.throws(() => strLit('a\ud800b'), /lone surrogates/);
  const tools = resolveRustTools(
    t,
    ['rustc'],
    'the escapes are checked, their compiled values are not'
  );
  if (!tools) return;
  const checks = table.map(([value, text], i) => {
    const codes = [...value].map((ch) => ch.codePointAt(0));
    return `assert_eq!(${text}.chars().map(|c| c as u32).collect::<Vec<u32>>(), vec![${codes.join(', ')}u32], "row ${i}");`;
  });
  const run = runMain(tools.rustc, `fn main() {\n ${checks.join('\n ')}\n print!("ok");\n}\n`);
  assert.equal(run.status, 0, run.stderr);
  // Control: rustc denies a raw bidirectional control in a literal, so the escape is required.
  scratch({ 'raw.rs': 'pub const S: &str = "‮";\n' }, (dir) => {
    const raw = exec(
      tools.rustc,
      ['--edition', '2021', '--crate-type', 'lib', '--emit=metadata', '-o', 'raw.rmeta', 'raw.rs'],
      dir
    );
    assert.notEqual(raw.status, 0);
    assert.match(raw.stderr, /text_direction_codepoint_in_literal/);
  });
});

const pub = 'pub';
const attr = (name, ...args) => ({
  meta: { path: p(name), args: args.map((a) => ({ path: p(a) })) },
});
const selfRef = { kind: 'self', ref: true };
const param = (name, type) => ({ kind: 'param', pat: ident(name), type });
const refTy = (to, extra) => ({ kind: 'ref', to, ...extra });
const fnItem = (name, params, ret, body, extra) => ({
  kind: 'fn',
  vis: pub,
  name,
  params,
  ret,
  body,
  ...extra,
});
const some = (name) => ({ kind: 'tupleStruct', path: p('Some'), items: [ident(name)] });
const sugar = (name, params, ret) => ({
  kind: 'path',
  path: { segments: [{ name, fn: { params, ret } }] },
});
const i64 = ty('i64');
const f64 = ty('f64');

/** A module exercising every item kind and the main expression layouts. */
function sampleModule() {
  const shape = (name) => p(`Shape::${name}`);
  const area = {
    kind: 'match',
    on: ref('shape'),
    arms: [
      { pat: { kind: 'path', path: shape('Dot') }, body: { kind: 'float', value: 0 } },
      {
        pat: { kind: 'tupleStruct', path: shape('Circle'), items: [ident('r')] },
        guard: bin('>', un('*', ref('r')), { kind: 'float', value: 0 }),
        body: bin('*', bin('*', { kind: 'float', value: 3.14 }, ref('r')), ref('r')),
      },
      {
        pat: { kind: 'struct', path: shape('Rect'), fields: [{ name: 'w' }, { name: 'h' }] },
        body: bin('*', ref('w'), ref('h')),
      },
      {
        pat: { kind: 'wild' },
        body: {
          kind: 'block',
          block: block([letStmt('z', { kind: 'float', value: 1 })], ref('z')),
        },
      },
    ],
  };
  const overflow = {
    kind: 'if',
    cond: bin('>', bin('+', field(self, 'count'), ref('by')), ref('LIMIT')),
    then: block([
      exprStmt(
        ret(
          call('Err', {
            kind: 'macro',
            path: p('format'),
            args: [{ kind: 'str', value: '{} overflow' }, field(self, 'label')],
          })
        )
      ),
    ]),
  };
  const counterImpl = {
    kind: 'impl',
    self: ty('Counter'),
    items: [
      { ...fnItem('zero', [], i64, block([], int(0))), const: true },
      fnItem(
        'new',
        [param('label', refTy(ty('str')))],
        ty('Self'),
        block([], {
          kind: 'struct',
          path: p('Self'),
          fields: [
            { name: 'count', value: int(0) },
            { name: 'label', value: method(ref('label'), 'to_string') },
          ],
        })
      ),
      fnItem(
        'bump',
        [{ kind: 'self', ref: true, mut: true }, param('by', i64)],
        ty('Result', [i64, ty('String')]),
        block(
          [exprStmt(overflow), exprStmt(bin('+=', field(self, 'count'), ref('by')))],
          call('Ok', field(self, 'count'))
        )
      ),
      fnItem('area', [param('shape', refTy(ty('Shape')))], f64, block([], area)),
      fnItem(
        'pick',
        [param('v', ty('Option', [i64]))],
        i64,
        block([], {
          kind: 'block',
          label: 'pick',
          block: block(
            [
              letStmt('x', ref('v'), undefined, {
                pat: some('x'),
                else: block([], { kind: 'break', label: 'pick', value: un('-', int(1)) }),
              }),
              exprStmt({
                kind: 'if',
                cond: bin('<', ref('x'), int(0)),
                then: block([exprStmt({ kind: 'break', label: 'pick', value: int(0) })]),
              }),
            ],
            bin('*', ref('x'), int(2))
          ),
        })
      ),
      fnItem(
        'total',
        [selfRef, param('items', ty('Vec', [i64]))],
        i64,
        block([letStmt('offset', field(self, 'count'))], {
          kind: 'method',
          name: 'sum',
          generics: [i64],
          args: [],
          on: method(
            method(
              method(ref('items'), 'into_iter'),
              'map',
              lam(['x'], bin('+', ref('x'), ref('offset')), { move: true })
            ),
            'filter',
            lam(['x'], bin('>', un('*', ref('x')), int(0)))
          ),
        })
      ),
      fnItem(
        'parse',
        [param('text', refTy(ty('str')))],
        ty('Result', [i64, ty('std::num::ParseIntError')]),
        block(
          [letStmt('n', { kind: 'try', expr: method(method(ref('text'), 'trim'), 'parse') }, i64)],
          call('Ok', ref('n'))
        )
      ),
      fnItem(
        'pair',
        [],
        ty('Pair'),
        block(
          [
            letStmt('t', { kind: 'tuple', items: [int(1), un('!', bool(false))] }, undefined, {
              pat: ident('t', true),
            }),
            exprStmt(bin('+=', field(ref('t'), '0'), int(1))),
          ],
          call('Pair', field(ref('t'), '0'), {
            kind: 'if',
            cond: field(ref('t'), '1'),
            then: block([], int(1)),
            else: block([], int(0)),
          })
        )
      ),
    ],
  };
  const display = {
    kind: 'impl',
    trait: p('fmt::Display'),
    self: ty('Counter'),
    items: [
      {
        kind: 'fn',
        name: 'fmt',
        params: [
          selfRef,
          param('f', refTy(ty('fmt::Formatter', [{ kind: 'lifetime', name: '_' }]), { mut: true })),
        ],
        ret: ty('fmt::Result'),
        body: block([], {
          kind: 'macro',
          path: p('write'),
          args: [
            ref('f'),
            { kind: 'str', value: '{}={}' },
            field(self, 'label'),
            field(self, 'count'),
          ],
        }),
      },
    ],
  };
  const getter = {
    kind: 'if',
    cond: { kind: 'let', pat: some('v'), expr: method(ref('map'), 'get', ref('key')) },
    then: block([], un('*', ref('v'))),
    else: block([], call('unwrap_or_zero')),
  };
  return [
    {
      kind: 'use',
      tree: { path: ['std'], group: [{ path: ['collections', 'HashMap'] }, { path: ['fmt'] }] },
    },
    {
      kind: 'struct',
      vis: pub,
      doc: 'A bounded counter.\n\nIt keeps a label.',
      attrs: [attr('derive', 'Clone', 'Debug', 'PartialEq')],
      name: 'Counter',
      fields: {
        kind: 'named',
        fields: [
          { vis: pub, name: 'count', type: i64 },
          { name: 'label', type: ty('String'), doc: 'Shown by `Display`.' },
        ],
      },
    },
    {
      kind: 'struct',
      vis: pub,
      name: 'Pair',
      fields: {
        kind: 'tuple',
        fields: [
          { vis: pub, type: i64 },
          { vis: pub, type: i64 },
        ],
      },
    },
    { kind: 'struct', vis: 'pub(crate)', name: 'Marker', fields: { kind: 'unit' } },
    {
      kind: 'enum',
      vis: pub,
      attrs: [attr('derive', 'Clone', 'Copy', 'Debug')],
      name: 'Shape',
      variants: [
        { name: 'Dot', fields: { kind: 'unit' } },
        { name: 'Circle', fields: { kind: 'tuple', fields: [{ type: f64 }] } },
        {
          name: 'Rect',
          doc: 'Width by height.',
          fields: {
            kind: 'named',
            fields: [
              { name: 'w', type: f64 },
              { name: 'h', type: f64 },
            ],
          },
        },
      ],
    },
    {
      kind: 'type',
      vis: pub,
      name: 'Callback',
      type: ty('Box', [
        {
          kind: 'dyn',
          bounds: [{ kind: 'path', path: sugar('Fn', [refTy(ty('str'))], ty('bool')).path }],
        },
      ]),
    },
    { kind: 'type', name: 'Step', type: { kind: 'fn', params: [i64], ret: i64 } },
    {
      kind: 'type',
      name: 'Both',
      generics: [{ kind: 'lifetime', name: 'a' }],
      type: {
        kind: 'tuple',
        items: [refTy(ty('str'), { lifetime: 'a' }), refTy(i64, { lifetime: 'a', mut: true })],
      },
    },
    { kind: 'const', vis: pub, name: 'LIMIT', type: i64, value: int(10) },
    {
      kind: 'const',
      name: 'GREETING',
      type: refTy(ty('str'), { lifetime: 'static' }),
      value: { kind: 'str', value: 'hi' },
    },
    counterImpl,
    display,
    fnItem('apply', [param('f', ty('F')), param('x', i64)], i64, block([], call('f', ref('x'))), {
      generics: [{ kind: 'type', name: 'F' }],
      where: [{ type: ty('F'), bounds: [{ kind: 'path', path: sugar('Fn', [i64], i64).path }] }],
    }),
    fnItem('step', [], ty('Step'), block([], lam(['x'], bin('+', ref('x'), int(1))))),
    fnItem(
      'boxed',
      [],
      {
        kind: 'impl',
        bounds: [
          { kind: 'path', path: sugar('Fn', [i64], i64).path },
          { kind: 'lifetime', name: 'static' },
        ],
      },
      block([], lam(['x'], bin('*', ref('x'), int(2)), { move: true }))
    ),
    ...layoutItems(),
    {
      kind: 'mod',
      name: 'inner',
      items: [
        { kind: 'use', tree: { path: ['super', 'HashMap'] } },
        { kind: 'use', global: true, tree: { path: ['std', 'cmp', 'Ordering'], alias: 'Order' } },
        { kind: 'use', tree: { path: ['std', 'ops'], glob: true } },
        { kind: 'fn', name: 'unwrap_or_zero', params: [], ret: i64, body: block([], int(0)) },
        fnItem(
          'get',
          [param('map', refTy(ty('HashMap', [ty('String'), i64]))), param('key', refTy(ty('str')))],
          i64,
          block([], getter)
        ),
      ],
    },
  ];
}

/** Wrapping layouts, else-if, nested match, the remaining patterns and nodes. */
function layoutItems() {
  const lit = (value) => ({ kind: 'lit', value });
  const code = ref('code');
  const holder = ty('Holder', [{ kind: 'lifetime', name: 'a' }, ty('T')]);
  const generics = [
    { kind: 'lifetime', name: 'a' },
    { kind: 'type', name: 'T', bounds: [{ kind: 'path', path: p('Clone') }] },
  ];
  const sign = {
    kind: 'if',
    cond: bin('<', code, int(0)),
    then: block([], un('-', int(1))),
    else: {
      kind: 'if',
      cond: bin('==', code, int(0)),
      then: block([], int(0)),
      else: block([], int(1)),
    },
  };
  const kind = {
    kind: 'match',
    on: code,
    arms: [
      {
        pat: { kind: 'or', alts: [lit(int(0)), lit(int(1))] },
        body: { kind: 'str', value: 'small' },
      },
      {
        pat: lit(int(2)),
        body: {
          kind: 'match',
          on: ref('flags'),
          arms: [
            {
              pat: { kind: 'tuple', items: [lit(bool(true)), { kind: 'wild' }] },
              body: { kind: 'str', value: 't' },
            },
            { pat: { kind: 'wild' }, body: { kind: 'str', value: 'f' } },
          ],
        },
      },
      { pat: { kind: 'wild' }, body: { kind: 'str', value: 'big' } },
    ],
  };
  const sized = {
    kind: 'match',
    on: ref('shape'),
    arms: [
      {
        pat: { kind: 'struct', path: p('Shape::Rect'), fields: [{ name: 'w' }], rest: true },
        body: ref('w'),
      },
      {
        pat: { kind: 'tupleStruct', path: p('Shape::Circle'), items: [ident('r')] },
        body: ref('r'),
      },
      { pat: { kind: 'wild' }, body: { kind: 'float', value: 0 } },
    ],
  };
  const adjust = {
    kind: 'closure',
    params: [{ pat: ident('x'), type: i64 }],
    ret: i64,
    body: bin('+', ref('x'), code),
  };
  const many = ['first', 'second', 'adjusted', 'code'].map(ref);
  const chain = many.concat(many, many).reduce((l, r) => bin('+', l, r));
  return [
    { kind: 'struct', vis: pub, name: 'Holder', generics, fields: { kind: 'named', fields: [{ vis: pub, name: 'value', type: refTy(ty('T'), { lifetime: 'a' }) }] } },
    { kind: 'impl', generics, self: holder, items: [
      fnItem('get', [selfRef], refTy(ty('T'), { lifetime: 'a' }), block([], field(self, 'value'))),
    ] },
    fnItem('sum_of_several_values', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((n) => param(n, i64)), i64, block([], ref('a'))),
    {
      ...fnItem('classify', [
        param('code', i64), param('flags', { kind: 'tuple', items: [ty('bool'), ty('bool')] }),
        param('shape', ty('Shape')), param('name', refTy(ty('str'))),
      ], ty('Vec', [i64]), block([
        { kind: 'item', item: { kind: 'fn', name: 'local', params: [param('x', i64)], ret: i64, body: block([], ref('x')) } },
        letStmt('first', sign),
        letStmt('label', kind),
        letStmt('size', sized),
        { kind: 'let', pat: { kind: 'ref', pat: { kind: 'tuple', items: [ident('a'), ident('b')] } }, init: un('&', ref('flags')) },
        letStmt('adjust', adjust),
        letStmt('adjusted', call(ref('adjust'), code)),
        letStmt('second', call('sum_of_several_values', ref('first'), call('local', code), ref('adjusted'), bin('*', code, int(2)), bin('*', code, int(3)), bin('*', code, int(4)), int(5), int(6))),
        letStmt('long', chain),
      ], { kind: 'macro', path: p('vec'), brackets: true, args: [ref('first'), ref('second'), ref('long')] })),
      attrs: [attr('allow', 'non_snake_case', 'non_camel_case_types', 'non_upper_case_globals', 'unused_variables', 'unused_mut')],
    },
  ]; // prettier-ignore
}

test('GPUI 短路分支只复用已无条件求值的纯调用', () => {
  const read = () => call('Self::__pui_fn_0', field(self, 'flag'));
  const probe = (name, expr) => fnItem(name, [selfRef], ty('bool'), block([], expr));
  const items = optimizeGpuiPureItems([
    {
      kind: 'impl',
      self: ty('Switch'),
      items: [
        fnItem('__pui_fn_0', [param('flag', ty('bool'))], ty('bool'), block([], ref('flag')), {
          vis: undefined,
        }),
        probe(
          'reuse',
          bin('&&', bin('==', read(), read()), bin('||', field(self, 'other'), read()))
        ),
        probe('lazy', bin('||', field(self, 'other'), bin('&&', read(), read()))),
        probe('effect', bin('&&', bin('==', read(), read()), bin('||', call('observe'), read()))),
      ],
    },
  ]);
  const body = (name) => items[0].items.find((item) => item.name === name).body;
  const reuse = body('reuse');
  assert.equal(reuse.stmts.length, 1);
  assert.equal(reuse.stmts[0].init.kind, 'call');
  assert.equal(reuse.tail.right.right.kind, 'path');
  assert.deepEqual(reuse.tail.left.left, reuse.tail.right.right);
  assert.equal(body('lazy').stmts.length, 0);
  assert.equal(body('lazy').tail.right.right.kind, 'call');
  assert.equal(body('effect').tail.right.right.kind, 'call');
});

test('GPUI single-use helper references remain scoped and refresh after an inline', () => {
  const read = (idx, value) => call(`Self::__pui_fn_${idx}`, value);
  const helper = (idx, expr) =>
    fnItem(`__pui_fn_${idx}`, [param('value', i64)], i64, block([], expr), { vis: undefined });
  const probe = (name, expr) => fnItem(name, [], i64, block([], expr));
  const v = ref('value');
  const items = optimizeGpuiPureItems([
    {
      kind: 'impl',
      self: ty('First'),
      items: [
        helper(0, read(1, bin('+', v, int(1)))),
        helper(1, bin('*', v, int(2))),
        // Two calls, one recursion, a non-call use, a projection, and a match scrutinee.
        helper(2, bin('+', v, int(7))),
        helper(3, {
          kind: 'if',
          cond: bin('==', v, int(0)),
          then: block([], int(0)),
          else: block([], read(3, bin('-', v, int(1)))),
        }),
        helper(4, bin('+', v, int(4))),
        helper(5, bin('+', v, int(5))),
        helper(6, bin('+', v, int(6))),
        probe('chain', read(0, int(3))),
        probe('repeat', bin('+', read(2, int(1)), read(2, int(2)))),
        probe('recursive', read(3, int(2))),
        fnItem(
          'indirect',
          [],
          i64,
          block([letStmt('f', ref('Self::__pui_fn_4'))], call('f', int(1)))
        ),
        probe('projection', read(5, int(1))),
        probe('scrutinee', {
          kind: 'match',
          on: read(6, int(1)),
          arms: [{ pat: { kind: 'wild' }, body: int(0) }],
        }),
      ],
    },
    {
      kind: 'impl',
      self: ty('Second'),
      items: [helper(2, bin('+', v, int(11))), probe('single', read(2, int(4)))],
    },
  ]);
  const [first, second] = items;
  const names = (entry) => entry.items.map((item) => item.name);
  const tail = (entry, name) => entry.items.find((item) => item.name === name).body.tail;
  // Inlining the first helper makes its formerly ineligible inner call usable. The
  // reference index must be rebuilt, not reused across that rewrite.
  assert.equal(evaluate(tail(first, 'chain')), 8);
  assert.ok(!names(first).includes('__pui_fn_0') && !names(first).includes('__pui_fn_1'));
  for (let idx = 2; idx <= 6; idx++) assert.ok(names(first).includes(`__pui_fn_${idx}`));
  assert.equal(evaluate(tail(second, 'single')), 15);
  assert.ok(!names(second).includes('__pui_fn_2'));
});

test('GPUI indexed call sites preserve nested helper calls and non-call or ineligible uses', () => {
  const read = (idx, ...args) => call(`Self::__pui_fn_${idx}`, ...args);
  const v = ref('value');
  const helper = (idx, expr) =>
    fnItem(`__pui_fn_${idx}`, [param('value', i64)], i64, block([], expr), { vis: undefined });
  const double = helper(1, bin('*', v, int(2)));
  const increment = helper(0, bin('+', v, int(1)));
  const pointer = helper(2, bin('+', v, int(7)));
  const inner = helper(4, bin('+', v, int(4)));
  const functionType = { kind: 'fn', params: [i64], ret: i64 };
  const apply = fnItem(
    '__pui_fn_3',
    [param('f', functionType), param('value', i64)],
    i64,
    block([], call('f', read(4, v))),
    { vis: undefined }
  );
  const [result] = optimizeGpuiPureItems([
    {
      kind: 'impl',
      self: ty('Nested'),
      items: [
        increment,
        double,
        pointer,
        apply,
        inner,
        fnItem('nested', [], i64, block([], read(1, read(0, int(3))))),
        fnItem('pointer_argument', [], i64, block([], read(3, ref('Self::__pui_fn_2'), int(1)))),
      ],
    },
  ]);
  assert.equal(evaluate(result.items.find((item) => item.name === 'nested').body.tail), 8);
  const names = result.items.map((item) => item.name);
  assert.ok(!names.includes('__pui_fn_0') && !names.includes('__pui_fn_1'));
  // The function-valued argument is a non-call use; the fourth helper is called
  // within the non-inlineable third helper, not from an eligible public body.
  for (const idx of [2, 3, 4]) assert.ok(names.includes(`__pui_fn_${idx}`));
});

test('GPUI keeps reads separate across mutations in call arguments', (t) => {
  const tools = resolveRustTools(t, ['rustc'], 'cannot execute the optimized GPUI reads');
  if (!tools) return;
  const read = () => call('Self::__pui_fn_0', field(self, 'flag'));
  const probe = (name, effect) =>
    fnItem(
      name,
      [{ ...selfRef, mut: true }],
      ty('bool'),
      block([letStmt('before', read()), exprStmt(effect)], bin('!=', ref('before'), read()))
    );
  const items = optimizeGpuiPureItems([
    {
      kind: 'impl',
      self: ty('Switch'),
      items: [
        fnItem('__pui_fn_0', [param('flag', ty('bool'))], ty('bool'), block([], ref('flag')), {
          vis: undefined,
        }),
        probe('borrowed', call('flip', un('&mut', field(self, 'flag')))),
        probe('nested', call('consume', method(self, 'toggle'))),
      ],
    },
  ]);
  const result = runMain(
    tools.rustc,
    `
struct Switch { flag: bool }
fn flip(flag: &mut bool) { *flag = !*flag; }
fn consume(_: ()) {}
impl Switch { fn toggle(&mut self) { flip(&mut self.flag); } }
${printItems(items)}
fn main() {
    let mut switch = Switch { flag: false };
    println!("{} {}", switch.borrowed(), switch.nested());
}
`
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'true true');
});

test('a module with every item kind prints as rustfmt-stable Rust that compiles', (t) => {
  const source = printItems(sampleModule());
  assert.equal(printItems(sampleModule()), source, 'printing is deterministic');
  const tools = resolveRustTools(
    t,
    ['rustfmt', 'rustc'],
    'cannot verify rustfmt stability or rustc compilation of sampleModule()'
  );
  if (!tools) return;
  scratch({ 'lib.rs': source }, (dir) => {
    const fmt = exec(tools.rustfmt, ['--edition', '2021', '--check', 'lib.rs'], dir);
    assert.equal(fmt.status, 0, `rustfmt --check:\n${fmt.stdout}${fmt.stderr}`);
    const args = [
      '--edition',
      '2021',
      '--crate-type',
      'lib',
      '--emit=metadata',
      '-o',
      'lib.rmeta',
      'lib.rs',
    ];
    const built = exec(tools.rustc, args, dir);
    assert.equal(built.status, 0, built.stderr);
  });
});

test('the tree reproduces data types and helpers of a GPUI golden up to formatting', (t) => {
  const golden = readBaseline().get(
    'source/authoring-flutter-composite/nested-tagged.NestedTaggedProbe/gpui.rs.golden'
  );
  // The golden is the native module: items sit one level deep inside `mod __pui_generated`.
  const lines = golden.split('\n').map((l) => l.replace(/^ {4}/, ''));
  const item = (start) => {
    const at = lines.findIndex((l) => l.startsWith(start));
    assert.ok(at > 0, `missing ${start}`);
    const from = lines[at - 1].startsWith('#[') ? at - 1 : at;
    return lines.slice(from, lines.indexOf('}', at) + 1).join('\n');
  };
  const slice = [
    item('pub struct NestedTaggedProbeData0 '),
    item('fn __pui_changed_0('),
    item('pub enum NestedTaggedProbeData2 '),
    item('impl NestedTaggedProbeData2 {'),
    item('fn __pui_changed_2('),
  ].join('\n');

  const derive = [attr('derive', 'Clone', 'Debug', 'PartialEq')];
  const data = (i) => `NestedTaggedProbeData${i}`;
  const caseOf = (j) => p(`Self::Case${j}`);
  const tuple = (path, ...items) => ({ kind: 'tupleStruct', path, items });
  const changed = (i, body) => ({
    kind: 'fn',
    name: `__pui_changed_${i}`,
    params: [param('l', refTy(ty(data(i)))), param('r', refTy(ty(data(i))))],
    ret: ty('bool'),
    body: block([], body),
  });
  const variant = (j, tag, payload, name, type) => [
    fnItem(
      tag,
      [param('a0', type)],
      ty('Self'),
      block(
        [],
        call(
          { kind: 'path', path: caseOf(j) },
          { kind: 'struct', path: p(data(payload)), fields: [{ name, value: ref('a0') }] }
        )
      )
    ),
    fnItem(
      `as_${tag}`,
      [selfRef],
      ty('Option', [refTy(ty(data(payload)))]),
      block([], {
        kind: 'match',
        on: self,
        arms: [
          { pat: tuple(caseOf(j), ident('p')), body: call('Some', ref('p')) },
          { pat: { kind: 'wild' }, body: ref('None') },
        ],
      })
    ),
  ];
  const both = (j) => ({
    kind: 'tuple',
    items: [
      tuple(p(`${data(2)}::Case${j}`), ident('a')),
      tuple(p(`${data(2)}::Case${j}`), ident('b')),
    ],
  });
  const tree = [
    { kind: 'struct', vis: pub, attrs: derive, name: data(0), fields: { kind: 'named', fields: [{ vis: pub, name: 'value', type: f64 }] } },
    changed(0, call('p::diff_f64', field(ref('l'), 'value'), field(ref('r'), 'value'))),
    { kind: 'enum', vis: pub, attrs: derive, name: data(2), variants: [
      { name: 'Case0', fields: { kind: 'tuple', fields: [{ type: ty(data(1)) }] } },
      { name: 'Case1', fields: { kind: 'tuple', fields: [{ type: ty(data(0)) }] } },
    ] },
    { kind: 'impl', self: ty(data(2)), items: [
      fnItem('kind', [selfRef], refTy(ty('str'), { lifetime: 'static' }), block([], {
        kind: 'match',
        on: self,
        arms: [
          { pat: tuple(caseOf(0), { kind: 'wild' }), body: { kind: 'str', value: 'err' } },
          { pat: tuple(caseOf(1), { kind: 'wild' }), body: { kind: 'str', value: 'ok' } },
        ],
      })),
      ...variant(0, 'err', 1, 'error', ty('String')),
      ...variant(1, 'ok', 0, 'value', f64),
    ] },
    changed(2, {
      kind: 'match',
      on: { kind: 'tuple', items: [ref('l'), ref('r')] },
      arms: [
        { pat: both(0), body: call('__pui_changed_1', ref('a'), ref('b')) },
        { pat: both(1), body: call('__pui_changed_0', ref('a'), ref('b')) },
        { pat: { kind: 'wild' }, body: bool(true) },
      ],
    }),
  ]; // prettier-ignore
  const printed = printItems(tree);
  const tools = resolveRustTools(
    t,
    ['rustfmt'],
    'cannot normalize the golden slice or verify rustfmt stability'
  );
  if (!tools) return;
  const content = (text) =>
    formatted(tools.rustfmt, text)
      .split('\n')
      .filter((l) => l.trim())
      .join('\n');
  assert.equal(content(printed), content(slice));
  assert.equal(
    formatted(tools.rustfmt, printed),
    printed,
    'the printed slice is already rustfmt-stable'
  );
});

test('or-pattern bindings keep both alternatives inside the parameter or let pattern', () => {
  const result = ty('Result', [i64, i64]);
  const unwrap = (name) => ({
    kind: 'or',
    alts: ['Ok', 'Err'].map((variant) => ({
      kind: 'tupleStruct',
      path: p(variant),
      items: [ident(name)],
    })),
  });
  const source = { file: 'capture.ts', start: 0, end: 1 };
  const captured = withRustOrigin(ref('y'), source, 'capture');
  const add = {
    kind: 'closure',
    params: [{ pat: unwrap('z'), type: result }],
    body: bin('+', captured, ref('z')),
  };
  const body = block(
    [
      { kind: 'let', pat: unwrap('y'), type: result, init: call('Ok', ref('x')) },
      letStmt('add', add),
    ],
    call('add', call('Err', ref('x')))
  );
  const input = { kind: 'param', pat: unwrap('x'), type: result };
  const tree = [fnItem('sum', [input], i64, body)];
  const { code, origins } = printItemsWithOrigins(tree);
  assert.equal(code, printItems(tree));
  assert.ok(code.includes('fn sum((Ok(x) | Err(x)): Result<i64, i64>)'));
  assert.ok(code.includes('let (Ok(y) | Err(y)): Result<i64, i64> = Ok(x);'));
  assert.ok(code.includes('let add = |(Ok(z) | Err(z)): Result<i64, i64>| y + z;'));
  assert.equal(printExpr({ ...add, params: [{ pat: unwrap('z') }] }), '|(Ok(z) | Err(z))| y + z');
  const [{ generatedLine, generatedColumn }] = origins;
  assert.equal(code.split('\n')[generatedLine - 1].slice(generatedColumn - 1), 'y + z;');
});
