// GPUI G1 Rust name hygiene, path grammar, derived data declarations and AST formatter invariants.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { path as p, printExpr, printItems } from '../src/emit/rust-ast.ts';
import { RustTypes } from '../src/emit/rust-data.ts';
import { isValidRustPath, rawStem } from '../src/emit/rust-names.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { readonlyBadge } from './fixtures/gpui-v6-programs.ts';
import { capturedPair } from './fixtures/native-semantics.ts';

function tool(name) {
  for (const bin of [name, path.join(os.homedir(), '.cargo', 'bin', name)]) {
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return bin;
  }
  return undefined;
}
const rustc = tool('rustc');
const rustfmt = tool('rustfmt');

function scratch(files, run) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gpui-rust-hygiene-'));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const exec = (bin, args, cwd) => spawnSync(bin, args, { cwd, encoding: 'utf8' });

const int = (value, suffix) => ({ kind: 'int', value, suffix });
const ref = (name) => ({ kind: 'path', path: p(name) });
const ty = (name, args) => ({ kind: 'path', path: p(name, args) });
const refTy = (to, extra) => ({ kind: 'ref', to, ...extra });
const bin = (op, left, right) => ({ kind: 'binary', op, left, right });
const cast = (expr, to) => ({ kind: 'cast', expr, to });
const ident = (name, mut) => ({ kind: 'ident', name, mut });
const param = (name, type) => ({ kind: 'param', pat: ident(name), type });
const block = (stmts, tail) => ({ stmts, tail });

test('isValidRustPath enforces Rust Edition 2021 item-path and raw-identifier grammar', () => {
  for (const valid of [
    'crate::keyed_loader::load_keyed_item',
    'proto_externs::load_tab',
    '::my_crate::r#type::r#match',
    'crate::r#async::fetch',
    'super::load',
    'super::super::load',
    'self::load',
    'load',
    'crate::r#foo::bar',
    'crate::café::load',
  ]) {
    assert.equal(isValidRustPath(valid), true, `expected valid Rust path: ${valid}`);
  }

  for (const invalid of [
    // Unescaped keywords cannot appear in item paths.
    'crate::match::load',
    'my_crate::type::load',
    'a::async::b',
    'in',
    // Prefix keywords cannot appear after `::` or after another identifier.
    '::crate::load',
    '::self::load',
    '::super::load',
    'foo::crate::bar',
    'foo::self::bar',
    'foo::super::bar',
    'self::super::foo',
    'crate::super::foo',
    'super::crate::foo',
    // Prefix-only paths name no item.
    'crate',
    'self',
    'super',
    'super::super',
    // Forbidden raw identifiers and malformed segments.
    'crate::r#crate::foo',
    'crate::r#self::foo',
    'crate::r#Self::foo',
    'crate::r#super::foo',
    'crate::r#_::foo',
    'crate::r#::foo',
    'crate::r#1abc::foo',
    'crate::r#r#type::foo',
    '',
    '::',
    'a::',
    'a::::b',
    'a<b>::c',
    'a\0b',
    'crate::cafe\u0301::load',
    'a::Self::b',
    'a::_::b',
  ]) {
    assert.equal(isValidRustPath(invalid), false, `expected invalid Rust path: ${invalid}`);
  }

  const pair = capturedPair();
  for (const badPath of ['crate::match::load', '::crate::load', 'crate', 'crate::r#self::load']) {
    assert.throws(
      () => emitGpui(pair, { bindings: { 'fixture.capture-step': { path: badPath } } }),
      (error) => {
        assert.equal(error.code, 'host-name');
        assert.equal(error.category, 'backend-missing');
        assert.ok(error.message.includes(JSON.stringify(badPath)), error.message);
        return true;
      }
    );
  }
  const rawBound = emitGpui(pair, {
    bindings: { 'fixture.capture-step': { path: 'crate::r#type::r#match' } },
  });
  assert.ok(rawBound.includes('= crate::r#type::r#match;'));
});

test('GPUI admission rejects reserved Rust module types, shadowed projection methods and item collisions', () => {
  for (const reserved of [
    'String',
    'Option',
    'Box',
    'Vec',
    'Default',
    'Fn',
    'f64',
    'bool',
    'str',
    'g',
    'p',
    'Cx',
    'Str',
    'Sty',
    'ActionOutcome',
    'ContextScope',
  ]) {
    const ir = readonlyBadge();
    ir.name = reserved;
    assert.throws(
      () => emitGpui(ir),
      (error) => {
        assert.equal(error.code, 'host-name', `${reserved}: ${error.message}`);
        assert.equal(error.category, 'backend-missing');
        assert.deepEqual(error.source, ir.source);
        assert.deepEqual(error.bindings, [ir.id]);
        return true;
      }
    );
  }

  for (const shadowed of ['clone', 'clone_from', 'fmt']) {
    const ir = readonlyBadge();
    ir.projections[0].name = shadowed;
    assert.throws(
      () => emitGpui(ir),
      (error) => {
        assert.equal(error.code, 'host-name', `${shadowed}: ${error.message}`);
        assert.equal(error.category, 'backend-missing');
        assert.deepEqual(error.bindings, ['availableValue']);
        return true;
      }
    );
  }

  // A child component whose public name collides with the root's generated Props struct.
  const colliding = readonlyBadge();
  const child = readonlyBadge();
  child.id = 'child-props';
  child.name = 'DeliveryBadgeProps';
  colliding.components = [child];
  assert.throws(
    () => emitGpui(colliding),
    (error) => {
      assert.equal(error.code, 'host-name');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.bindings, [colliding.id, child.id]);
      return true;
    }
  );

  // Two exported context keys with the same Rust identifier collide at the module boundary.
  const dupKeys = readonlyBadge();
  dupKeys.keys = [
    {
      binding: { id: 'key-a', name: 'THEME', type: 'text', source: dupKeys.source },
      debugName: 'theme',
      exportName: 'THEME',
    },
    {
      binding: { id: 'key-b', name: 'THEME', type: 'text', source: dupKeys.source },
      debugName: 'theme',
      exportName: 'THEME',
    },
  ];
  assert.throws(
    () => emitGpui(dupKeys),
    (error) => {
      assert.equal(error.code, 'host-name');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.bindings, ['key-a', 'key-b']);
      return true;
    }
  );
});

test('RustTypes strips raw-identifier prefixes on derived names and avoids shadowing derived enum traits', (t) => {
  assert.equal(rawStem('r#match'), 'match');
  assert.equal(rawStem('Badge'), 'Badge');

  const source = { file: 'hygiene.proto.ts', start: 0, end: 1 };
  const ir = readonlyBadge();
  ir.name = 'match';
  ir.types = [
    { kind: 'record', fields: [{ name: 'msg', type: 'text', source }], source },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'clone', payload: 'data:0', source },
        { tag: 'eq', payload: 'data:0', source },
        { tag: 'type', payload: 'data:0', source },
      ],
      source,
    },
  ];
  const types = new RustTypes(ir, 'r#match');
  assert.deepEqual(types.names, ['matchData0', 'matchData1']);
  assert.deepEqual(types.getters[1], ['as_clone', 'as_eq', 'as_type']);

  const printed = printItems(types.items());
  assert.ok(!printed.includes('r#matchData'), 'derived data names must not carry a spurious r#');
  assert.ok(printed.includes('pub fn __pui_case_0(a0: String) -> Self'));
  assert.ok(printed.includes('pub fn __pui_case_1(a0: String) -> Self'));
  assert.ok(printed.includes('pub fn r#type(a0: String) -> Self'));

  if (!rustfmt || !rustc) return t.skip('rustfmt or rustc not found');
  scratch({ 'lib.rs': printed }, (dir) => {
    const fmt = exec(rustfmt, ['--edition', '2021', '--check', 'lib.rs'], dir);
    assert.equal(fmt.status, 0, `rustfmt --check:\n${fmt.stdout}${fmt.stderr}`);
    const built = exec(
      rustc,
      [
        '--edition',
        '2021',
        '--crate-type',
        'lib',
        '--emit=metadata',
        '-A',
        'warnings',
        '-o',
        'lib.rmeta',
        'lib.rs',
      ],
      dir
    );
    assert.equal(built.status, 0, built.stderr);
  });
});

test('rust-ast parenthesizes compound casts before < and << and formats traits, decorated items and arms cleanly', (t) => {
  assert.equal(
    printExpr(bin('<', bin('+', ref('a'), cast(ref('b'), ty('f64'))), ref('c'))),
    '(a + b as f64) < c'
  );
  assert.equal(
    printExpr(bin('<<', bin('+', ref('a'), cast(ref('b'), ty('i32'))), int(1))),
    '(a + b as i32) << 1'
  );
  assert.equal(
    printExpr(
      bin('<', bin('+', ref('a'), bin('+', ref('b'), cast(ref('c'), ty('f64')))), ref('d'))
    ),
    'a + (b + c as f64) < d'
  );
  assert.equal(printExpr(bin('<', cast(ref('a'), ty('f64')), ref('b'))), '(a as f64) < b');

  const allow = (name) => ({
    meta: { path: p('allow'), args: [{ path: p(name) }] },
  });
  const longCond = [
    'alpha_cond',
    'beta_cond',
    'gamma_cond',
    'alpha_cond',
    'beta_cond',
    'gamma_cond',
    'flag_a',
  ]
    .map(ref)
    .reduce((l, r) => bin('&&', l, r));
  const longReturn = [
    ref('extra'),
    int(1000000000),
    int(2000000000),
    int(3000000000),
    int(4000000000),
    int(5000000000),
    int(1234),
  ].reduce((l, r) => bin('+', l, r));

  const items = [
    {
      kind: 'const',
      vis: 'pub',
      attrs: [allow('non_upper_case_globals')],
      name: 'ThemeKey',
      type: ty('u8'),
      value: int(1),
    },
    {
      kind: 'static',
      vis: 'pub',
      doc: 'Shared marker.',
      name: 'MARKER',
      type: refTy(ty('str'), { lifetime: 'static' }),
      value: { kind: 'str', value: 'ok' },
    },
    {
      kind: 'trait',
      vis: 'pub',
      name: 'NominalKey',
      supertraits: [
        { kind: 'path', path: p('Copy') },
        { kind: 'lifetime', name: 'static' },
      ],
      items: [
        { kind: 'type', name: 'Value', bounds: [{ kind: 'lifetime', name: 'static' }] },
        {
          kind: 'fn',
          name: 'changed',
          params: [
            param('prev', refTy(ty('Self::Value'))),
            param('next', refTy(ty('Self::Value'))),
          ],
          ret: ty('bool'),
        },
      ],
    },
    {
      kind: 'trait',
      vis: 'pub',
      name: 'ScopeKey',
      supertraits: [{ kind: 'path', path: p('NominalKey') }],
      items: [
        {
          kind: 'fn',
          name: 'bind',
          generics: [{ kind: 'type', name: 'S' }],
          params: [
            { kind: 'self' },
            param('scope', refTy(ty('S'), { mut: true })),
            param('value', ty('Self::Value')),
          ],
          where: [{ type: ty('S'), bounds: [{ kind: 'path', path: p('Clone') }] }],
        },
      ],
    },
    {
      kind: 'struct',
      vis: 'pub',
      name: 'WideTupleDeclaration',
      fields: {
        kind: 'tuple',
        fields: [
          {
            vis: 'pub',
            type: ty('std::collections::BTreeMap', [ty('String'), ty('Vec', [ty('String')])]),
          },
          { vis: 'pub', type: ty('Option', [ty('String')]) },
        ],
      },
    },
    {
      kind: 'mod',
      vis: 'pub',
      name: 'inner',
      items: [
        {
          kind: 'fn',
          vis: 'pub',
          attrs: [{ meta: { path: p('inline') } }],
          name: 'exact_width_method',
          params: [
            param('alpha_val', ty('i64')),
            param('beta_val', ty('i64')),
            param('gamma_val', ty('i64')),
            param('delta', ty('i64')),
          ],
          ret: ty('i64'),
          body: block(
            [],
            bin(
              '+',
              bin('+', bin('+', ref('alpha_val'), ref('beta_val')), ref('gamma_val')),
              ref('delta')
            )
          ),
        },
      ],
    },
    {
      kind: 'fn',
      vis: 'pub',
      name: 'cast_order',
      params: [param('a', ty('f64')), param('b', ty('i32')), param('c', ty('f64'))],
      ret: ty('bool'),
      body: block([], bin('<', bin('+', ref('a'), cast(ref('b'), ty('f64'))), ref('c'))),
    },
    {
      kind: 'fn',
      vis: 'pub',
      name: 'classify_code',
      params: [param('code', ty('Option', [ty('i64')])), param('extra', ty('i64'))],
      ret: ty('i64'),
      body: block([], {
        kind: 'match',
        on: ref('code'),
        arms: [
          {
            pat: {
              kind: 'tupleStruct',
              path: p('Some'),
              items: [{ kind: 'lit', value: int(1), neg: true }],
            },
            body: { kind: 'return', value: longReturn },
          },
          { pat: { kind: 'wild' }, body: int(0) },
        ],
      }),
    },
    {
      kind: 'fn',
      vis: 'pub',
      name: 'branch_width',
      params: [
        param('flag_a', ty('bool')),
        param('alpha_cond', ty('bool')),
        param('beta_cond', ty('bool')),
        param('gamma_cond', ty('bool')),
      ],
      ret: ty('i64'),
      body: block([], {
        kind: 'if',
        cond: ref('flag_a'),
        then: block([], int(1)),
        else: {
          kind: 'if',
          cond: longCond,
          then: block([], int(2)),
          else: block([], int(3)),
        },
      }),
    },
  ];

  const source = printItems(items);
  assert.ok(source.includes('#[allow(non_upper_case_globals)]\npub const ThemeKey: u8 = 1;'));
  assert.ok(source.includes('/// Shared marker.\npub static MARKER: &\'static str = "ok";'));
  assert.ok(source.includes("pub trait NominalKey: Copy + 'static {"));
  assert.ok(source.includes('        S: Clone;\n'));
  assert.ok(source.includes('Some(-1) => {\n            return '));
  assert.ok(source.includes(' + 1234;\n        }'));

  if (!rustfmt || !rustc) return t.skip('rustfmt or rustc not found');
  scratch({ 'lib.rs': source }, (dir) => {
    const fmt = exec(rustfmt, ['--edition', '2021', '--check', 'lib.rs'], dir);
    assert.equal(fmt.status, 0, `rustfmt --check:\n${fmt.stdout}${fmt.stderr}`);
    const built = exec(
      rustc,
      ['--edition', '2021', '--crate-type', 'lib', '--emit=metadata', '-o', 'lib.rmeta', 'lib.rs'],
      dir
    );
    assert.equal(built.status, 0, built.stderr);
  });
});
