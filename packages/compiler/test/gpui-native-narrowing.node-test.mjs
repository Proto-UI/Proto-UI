// Native GPUI Rust lowering (G1/G2): checked path/complement/alias/short-circuit/post-branch
// tag narrowing, shared tagged fields across surviving variants, and owned temporary moves.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { numberBits } from '../src/ir.ts';
import { analyzeComponent } from '../src/middle.ts';
import { path as rustPath, printExpr } from '../src/emit/rust-ast.ts';
import { RustTypes } from '../src/emit/rust-data.ts';
import { rustExprs } from '../src/emit/rust-expr.ts';
import { supportsRustModule } from '../src/emit/rust-local.ts';
import { emitGpui } from '../src/targets/gpui.ts';

const source = { file: 'gpui-native-narrowing.proto.ts', start: 0, end: 1 };

function tool(name, envVar) {
  const candidates = [
    ...(envVar && process.env[envVar] ? [process.env[envVar]] : []),
    name,
    path.join(os.homedir(), '.cargo', 'bin', name),
  ];
  for (const bin of candidates) {
    const result = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (result.status === 0) return bin;
  }
  return undefined;
}

const rustc = tool('rustc', 'PUI_RUSTC');
const rustfmt = tool('rustfmt');

const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const litNum = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });
const ref = (id) => ({ kind: 'ref', id });
const prop = (id) => ({ kind: 'prop', id });
const field = (value, name) => ({ kind: 'field', value, field: name });
const tagOf = (value) => ({ kind: 'tag', value });
const eq = (left, right, operandType) => ({ kind: 'bin', op: 'eq', left, right, operandType });
const neq = (left, right, operandType) => ({ kind: 'bin', op: 'neq', left, right, operandType });
const binding = (id, type) => ({ id, name: id, type, source });

function pureBehavior(id, type, params, body) {
  return {
    binding: binding(id, type),
    phase: 'pure',
    params,
    dependencies: [],
    body,
  };
}

function actionBehavior(id, type, params, body) {
  return {
    binding: binding(id, type),
    phase: 'action',
    params,
    dependencies: [],
    body,
  };
}

function narrowProbeIR() {
  const types = [
    {
      kind: 'record',
      fields: [
        { name: 'value', type: 'number', source },
        { name: 'label', type: 'text', source },
      ],
      source,
    },
    {
      kind: 'record',
      fields: [
        { name: 'value', type: 'text', source },
        { name: 'label', type: 'text', source },
      ],
      source,
    },
    {
      kind: 'record',
      fields: [
        { name: 'extra', type: 'bool', source },
        { name: 'label', type: 'text', source },
      ],
      source,
    },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'num', payload: 'data:0', source },
        { tag: 'txt', payload: 'data:1', source },
      ],
      source,
    },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'num', payload: 'data:0', source },
        { tag: 'txt', payload: 'data:1', source },
        { tag: 'flag', payload: 'data:2', source },
      ],
      source,
    },
    {
      kind: 'record',
      fields: [{ name: 'item', type: 'data:3', source }],
      source,
    },
    { kind: 'presence', value: 'text', source },
  ];

  const behaviors = [
    // 0: 2-variant complement narrowing in cond else branch (Case0.value: f64, Case1.value: String)
    pureBehavior(
      'complementCond',
      'text',
      [binding('x', 'data:3')],
      [
        {
          kind: 'return',
          value: {
            kind: 'cond',
            test: eq(tagOf(ref('x')), litText('num'), 'text'),
            then: litText('was-num'),
            else: field(ref('x'), 'value'),
          },
          source,
        },
      ]
    ),
    // 1: reversed literal != tag and unary !(tag == "num")
    pureBehavior(
      'neqReversedAndNot',
      'text',
      [binding('x', 'data:3')],
      [
        {
          kind: 'if',
          test: neq(litText('num'), tagOf(ref('x')), 'text'),
          then: [
            {
              kind: 'if',
              test: {
                kind: 'unary',
                op: 'not',
                value: eq(tagOf(ref('x')), litText('num'), 'text'),
              },
              then: [{ kind: 'return', value: field(ref('x'), 'value'), source }],
              else: [],
              source,
            },
          ],
          else: [],
          source,
        },
        { kind: 'return', value: litText('was-num'), source },
      ]
    ),
    // 2: short-circuit && narrowing for both variants with conflicting field types
    pureBehavior(
      'shortCircuitAndOr',
      'bool',
      [binding('x', 'data:3')],
      [
        {
          kind: 'return',
          value: {
            kind: 'bin',
            op: 'or',
            left: {
              kind: 'bin',
              op: 'and',
              left: eq(tagOf(ref('x')), litText('txt'), 'text'),
              right: eq(field(ref('x'), 'value'), litText('ok'), 'text'),
            },
            right: {
              kind: 'bin',
              op: 'and',
              left: neq(tagOf(ref('x')), litText('txt'), 'text'),
              right: eq(field(ref('x'), 'value'), litNum(7), 'number'),
            },
          },
          source,
        },
      ]
    ),
    // 3: short-circuit || complement narrowing
    pureBehavior(
      'shortCircuitOr',
      'bool',
      [binding('x', 'data:3')],
      [
        {
          kind: 'return',
          value: {
            kind: 'bin',
            op: 'or',
            left: neq(tagOf(ref('x')), litText('txt'), 'text'),
            right: eq(field(ref('x'), 'value'), litText('ok'), 'text'),
          },
          source,
        },
      ]
    ),
    // 4: post-if guard narrowing across 3 variants down to 1 surviving tag
    pureBehavior(
      'postIfThreeWay',
      'text',
      [binding('y', 'data:4')],
      [
        {
          kind: 'if',
          test: eq(tagOf(ref('y')), litText('num'), 'text'),
          then: [{ kind: 'return', value: litText('n'), source }],
          else: [],
          source,
        },
        {
          kind: 'if',
          test: eq(tagOf(ref('y')), litText('flag'), 'text'),
          then: [{ kind: 'return', value: litText('f'), source }],
          else: [],
          source,
        },
        { kind: 'return', value: field(ref('y'), 'value'), source },
      ]
    ),
    // 5: discriminant alias chain let k = tag(x); let k2 = k; if (k2 == "txt")
    pureBehavior(
      'discriminantAlias',
      'text',
      [binding('x', 'data:3')],
      [
        { kind: 'let', binding: binding('k', 'text'), value: tagOf(ref('x')), source },
        { kind: 'let', binding: binding('k2', 'text'), value: ref('k'), source },
        {
          kind: 'if',
          test: eq(ref('k2'), litText('txt'), 'text'),
          then: [{ kind: 'return', value: field(ref('x'), 'value'), source }],
          else: [],
          source,
        },
        { kind: 'return', value: litText('not-txt'), source },
      ]
    ),
    // 6: nested record field path narrowing + post-if complement
    pureBehavior(
      'nestedPathNarrow',
      'text',
      [binding('b', 'data:5')],
      [
        {
          kind: 'if',
          test: eq(tagOf(field(ref('b'), 'item')), litText('num'), 'text'),
          then: [{ kind: 'return', value: litText('boxed-num'), source }],
          else: [],
          source,
        },
        { kind: 'return', value: field(field(ref('b'), 'item'), 'value'), source },
      ]
    ),
    // 7: partial match omitting second case narrows post-match continuation
    pureBehavior(
      'partialMatchPostNarrow',
      'text',
      [binding('x', 'data:3')],
      [
        {
          kind: 'match',
          mode: 'tagged',
          value: ref('x'),
          cases: [
            { tag: 'num', body: [{ kind: 'return', value: litText('matched-num'), source }] },
          ],
          source,
        },
        { kind: 'return', value: field(ref('x'), 'value'), source },
      ]
    ),
    // 8: un-narrowed shared field across all 2 variants
    pureBehavior(
      'sharedFieldUnnarrowed',
      'text',
      [binding('x', 'data:3')],
      [{ kind: 'return', value: field(ref('x'), 'label'), source }]
    ),
    // 9: partially narrowed shared field across 2 surviving variants of a 3-variant union
    pureBehavior(
      'sharedFieldPartialThree',
      'text',
      [binding('y', 'data:4')],
      [
        {
          kind: 'if',
          test: eq(tagOf(ref('y')), litText('flag'), 'text'),
          then: [{ kind: 'return', value: litText('was-flag'), source }],
          else: [],
          source,
        },
        { kind: 'return', value: field(ref('y'), 'label'), source },
      ]
    ),
    // 10: helper returning owned tagged temporary
    pureBehavior(
      'makeTagged',
      'data:3',
      [binding('pick', 'bool')],
      [
        {
          kind: 'return',
          value: {
            kind: 'cond',
            test: ref('pick'),
            then: {
              kind: 'tagged',
              type: 'data:3',
              tag: 'txt',
              payload: {
                kind: 'record',
                type: 'data:1',
                fields: [
                  { name: 'value', value: litText('owned') },
                  { name: 'label', value: litText('owned-txt') },
                ],
              },
            },
            else: {
              kind: 'tagged',
              type: 'data:3',
              tag: 'num',
              payload: {
                kind: 'record',
                type: 'data:0',
                fields: [
                  { name: 'value', value: litNum(9) },
                  { name: 'label', value: litText('owned-num') },
                ],
              },
            },
          },
          source,
        },
      ]
    ),
    // 11: owned temporary tagged field moved in cond without cloning
    pureBehavior(
      'ownedTempMoveReturn',
      'text',
      [binding('flag', 'bool'), binding('pick', 'bool')],
      [
        {
          kind: 'return',
          value: {
            kind: 'cond',
            test: ref('flag'),
            then: field({ kind: 'call', fn: 'makeTagged', args: [ref('pick')] }, 'label'),
            else: litText('fallback'),
          },
          source,
        },
      ]
    ),
    // 12: presence hasValue + unary not + post-if narrowing
    pureBehavior(
      'presenceGuard',
      'text',
      [binding('o', 'data:6')],
      [
        {
          kind: 'if',
          test: { kind: 'unary', op: 'not', value: { kind: 'hasValue', value: ref('o') } },
          then: [{ kind: 'return', value: litText('empty'), source }],
          else: [],
          source,
        },
        { kind: 'return', value: field(ref('o'), 'value'), source },
      ]
    ),
    // 13: action helper whose early return expands to a lexical scope/exit
    actionBehavior(
      'noopGuard',
      'unit',
      [binding('stop', 'bool')],
      [
        {
          kind: 'if',
          test: ref('stop'),
          then: [{ kind: 'return', source }],
          else: [],
          source,
        },
        { kind: 'let', binding: binding('pad', 'number'), value: litNum(1), source },
      ]
    ),
    // 14: action preserving post-if narrowing across an inlined scope/exit
    actionBehavior(
      'scopePreservesNarrow',
      'text',
      [binding('x', 'data:3'), binding('stop', 'bool')],
      [
        {
          kind: 'if',
          test: eq(tagOf(ref('x')), litText('num'), 'text'),
          then: [{ kind: 'return', value: litText('action-num'), source }],
          else: [],
          source,
        },
        { kind: 'call', fn: 'noopGuard', args: [ref('stop')], source },
        { kind: 'return', value: field(ref('x'), 'value'), source },
      ]
    ),
  ];

  const projectionSpecs = [
    ['pComplement', 'text', 'complementCond', [prop('item')]],
    ['pNeq', 'text', 'neqReversedAndNot', [prop('item')]],
    ['pAndOr', 'bool', 'shortCircuitAndOr', [prop('item')]],
    ['pOr', 'bool', 'shortCircuitOr', [prop('item')]],
    ['pThree', 'text', 'postIfThreeWay', [prop('tri')]],
    ['pAlias', 'text', 'discriminantAlias', [prop('item')]],
    ['pNested', 'text', 'nestedPathNarrow', [prop('boxed')]],
    ['pPartialMatch', 'text', 'partialMatchPostNarrow', [prop('item')]],
    ['pShared', 'text', 'sharedFieldUnnarrowed', [prop('item')]],
    ['pSharedThree', 'text', 'sharedFieldPartialThree', [prop('tri')]],
    ['pOwned', 'text', 'ownedTempMoveReturn', [prop('flag'), prop('pick')]],
    ['pPresence', 'text', 'presenceGuard', [prop('opt')]],
  ];
  for (const [id, type, fn, args] of projectionSpecs) {
    behaviors.push(
      pureBehavior(id, type, [], [{ kind: 'return', value: { kind: 'call', fn, args }, source }])
    );
  }
  behaviors.push(
    pureBehavior('viewText', 'text', [], [{ kind: 'return', value: litText('ok'), source }])
  );

  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: 'narrow-probe',
    name: 'NarrowProbe',
    source,
    types,
    keys: [],
    externs: [],
    components: [],
    props: [
      binding('item', 'data:3'),
      binding('tri', 'data:4'),
      binding('boxed', 'data:5'),
      binding('opt', 'data:6'),
      { ...binding('flag', 'bool'), default: { kind: 'bool', value: true } },
      { ...binding('pick', 'bool'), default: { kind: 'bool', value: true } },
    ],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors,
    tasks: [],
    created: [],
    projections: projectionSpecs.map(([name]) => ({ name, fn: name })),
    actions: [{ name: 'scopePreservesNarrow', fn: 'scopePreservesNarrow' }],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'viewText', source }],
      source,
    },
  };
}

function tempMoveProbeIR() {
  const types = [
    {
      kind: 'record',
      fields: [
        { name: 'value', type: 'number', source },
        { name: 'label', type: 'text', source },
      ],
      source,
    },
    {
      kind: 'record',
      fields: [
        { name: 'value', type: 'text', source },
        { name: 'label', type: 'text', source },
      ],
      source,
    },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'num', payload: 'data:0', source },
        { tag: 'txt', payload: 'data:1', source },
      ],
      source,
    },
  ];
  const makeTagged = pureBehavior(
    'makeTagged',
    'data:2',
    [binding('pick', 'bool')],
    [
      {
        kind: 'return',
        value: {
          kind: 'cond',
          test: ref('pick'),
          then: {
            kind: 'tagged',
            type: 'data:2',
            tag: 'txt',
            payload: {
              kind: 'record',
              type: 'data:1',
              fields: [
                { name: 'value', value: litText('owned') },
                { name: 'label', value: litText('owned-txt') },
              ],
            },
          },
          else: {
            kind: 'tagged',
            type: 'data:2',
            tag: 'num',
            payload: {
              kind: 'record',
              type: 'data:0',
              fields: [
                { name: 'value', value: litNum(9) },
                { name: 'label', value: litText('owned-num') },
              ],
            },
          },
        },
        source,
      },
    ]
  );
  const condEq = pureBehavior(
    'condOwnedTaggedEq',
    'bool',
    [binding('flag', 'bool'), binding('pick', 'bool')],
    [
      {
        kind: 'return',
        value: eq(
          {
            kind: 'cond',
            test: ref('flag'),
            then: field({ kind: 'call', fn: 'makeTagged', args: [ref('pick')] }, 'label'),
            else: litText('fallback'),
          },
          litText('owned-txt'),
          'text'
        ),
        source,
      },
    ]
  );
  const condContains = pureBehavior(
    'condOwnedTaggedContains',
    'bool',
    [binding('flag', 'bool'), binding('pick', 'bool')],
    [
      {
        kind: 'return',
        value: {
          kind: 'capOp',
          cap: 'text',
          op: 'contains',
          args: [
            {
              kind: 'cond',
              test: ref('flag'),
              then: field({ kind: 'call', fn: 'makeTagged', args: [ref('pick')] }, 'label'),
              else: litText('fallback'),
            },
            litText('owned'),
          ],
          source,
        },
        source,
      },
    ]
  );
  const pEq = pureBehavior(
    'pEq',
    'bool',
    [],
    [
      {
        kind: 'return',
        value: { kind: 'call', fn: 'condOwnedTaggedEq', args: [prop('flag'), prop('pick')] },
        source,
      },
    ]
  );
  const pContains = pureBehavior(
    'pContains',
    'bool',
    [],
    [
      {
        kind: 'return',
        value: { kind: 'call', fn: 'condOwnedTaggedContains', args: [prop('flag'), prop('pick')] },
        source,
      },
    ]
  );
  const viewText = pureBehavior(
    'viewText',
    'text',
    [],
    [{ kind: 'return', value: litText('ok'), source }]
  );
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: 'temp-move-probe',
    name: 'TempMoveProbe',
    source,
    types,
    keys: [],
    externs: [],
    components: [],
    props: [
      { ...binding('flag', 'bool'), default: { kind: 'bool', value: true } },
      { ...binding('pick', 'bool'), default: { kind: 'bool', value: true } },
    ],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors: [makeTagged, condEq, condContains, pEq, pContains, viewText],
    tasks: [],
    created: [],
    projections: [
      { name: 'pEq', fn: 'pEq' },
      { name: 'pContains', fn: 'pContains' },
    ],
    actions: [],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'viewText', source }],
      source,
    },
  };
}

function extractDataItems(rust, componentName) {
  const after = 'type Sty = g::StyleRefinement;';
  const start = rust.indexOf(after);
  assert.notEqual(start, -1, 'missing Sty alias');
  const propsHeader = `    #[derive(Clone, Debug)]\n    pub struct ${componentName}Props`;
  const end = rust.indexOf(propsHeader, start);
  assert.notEqual(end, -1, `missing ${componentName}Props`);
  return rust.slice(start + after.length, end);
}

function extractFunction(rust, name) {
  const start = rust.indexOf(`fn ${name}(`);
  assert.notEqual(start, -1, `missing fn ${name}`);
  let cursor = rust.indexOf('{', start);
  assert.notEqual(cursor, -1, `missing body for fn ${name}`);
  let depth = 1;
  for (cursor++; depth && cursor < rust.length; cursor++) {
    if (rust[cursor] === '{') depth++;
    else if (rust[cursor] === '}') depth--;
  }
  assert.equal(depth, 0, `unbalanced braces in fn ${name}`);
  return rust.slice(start, cursor);
}

function supportPrelude() {
  const lib = readFileSync(new URL('../support/gpui/src/lib.rs', import.meta.url), 'utf8');
  const values = readFileSync(
    new URL('../support/gpui/src/action_values.rs', import.meta.url),
    'utf8'
  );
  const diff = lib.match(/pub fn diff_f64[\s\S]*?\n\}/)?.[0];
  const failure = lib.match(/#\[derive\([^\n]+\)\]\npub struct SegmentFailure[\s\S]*?\n\}/)?.[0];
  const completion = values.match(
    /#\[derive\([^\n]+\)\]\npub enum ValueCompletion<T>[\s\S]*?\n\}/
  )?.[0];
  assert.ok(diff && failure && completion, 'support crate items must be readable');
  return `mod p {\n${diff}\n${failure}\n${completion}\n}`;
}

function compileAndRun(dir, fileName, code) {
  const rs = path.join(dir, `${fileName}.rs`);
  const bin = path.join(dir, fileName);
  writeFileSync(rs, code);
  const built = spawnSync(rustc, ['--edition=2021', rs, '-o', bin], { encoding: 'utf8' });
  if (built.status !== 0) return { built, ran: null };
  const ran = spawnSync(bin, [], { encoding: 'utf8' });
  return { built, ran };
}

test('native GPUI Rust lowering preserves checked narrowing and shared tagged fields', (t) => {
  const ir = narrowProbeIR();
  const unit = analyzeComponent(ir, 'gpui');
  assert.equal(
    supportsRustModule(unit),
    true,
    'NarrowProbe must stay inside the native Rust cohort'
  );
  const rust = emitGpui(ir);
  assert.ok(rust.startsWith('#[allow(\n'), 'NarrowProbe must print through the native Rust AST');

  const idx = (id) => ir.behaviors.findIndex((fn) => fn.binding.id === id);
  const fnCode = (id) => extractFunction(rust, `__pui_fn_${idx(id)}`);
  const valCode = (id) => extractFunction(rust, `__pui_value_${idx(id)}`);

  assert.match(fnCode('complementCond'), /\.as_txt\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('neqReversedAndNot'), /\.as_txt\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('shortCircuitAndOr'), /\.as_txt\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('shortCircuitAndOr'), /\.as_num\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('shortCircuitOr'), /\.as_txt\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('postIfThreeWay'), /\.as_txt\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('discriminantAlias'), /\.as_txt\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('nestedPathNarrow'), /\.as_txt\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('partialMatchPostNarrow'), /\.as_txt\(\)\.unwrap\(\)\.value/);
  assert.match(fnCode('sharedFieldUnnarrowed'), /match arg_0 \{/);
  assert.match(fnCode('sharedFieldPartialThree'), /_ => unreachable!\(\)/);
  assert.match(fnCode('ownedTempMoveReturn'), /match Self::__pui_fn_\d+\(arg_1\)/);
  assert.match(valCode('scopePreservesNarrow'), /'scope_\d+: \{/);
  assert.match(valCode('scopePreservesNarrow'), /\.as_txt\(\)\.unwrap\(\)\.value/);

  const dir = mkdtempSync(path.join(os.tmpdir(), 'gpui-native-narrow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  if (rustfmt) {
    const modFile = path.join(dir, 'narrow_probe.rs');
    writeFileSync(modFile, rust);
    const fmt = spawnSync(rustfmt, ['--edition', '2021', '--check', modFile], { encoding: 'utf8' });
    assert.equal(fmt.status, 0, `rustfmt --check failed:\n${fmt.stdout}${fmt.stderr}`);
  }

  if (!rustc) return t.skip('rustc not found; generated Rust structure was checked');

  const dataItems = extractDataItems(rust, 'NarrowProbe');
  const pureNames = [
    'complementCond',
    'neqReversedAndNot',
    'shortCircuitAndOr',
    'shortCircuitOr',
    'postIfThreeWay',
    'discriminantAlias',
    'nestedPathNarrow',
    'partialMatchPostNarrow',
    'sharedFieldUnnarrowed',
    'sharedFieldPartialThree',
    'makeTagged',
    'ownedTempMoveReturn',
    'presenceGuard',
  ];
  const actionName = 'scopePreservesNarrow';
  const harness = (bodyOverrides = {}) => {
    const fns = pureNames.map((id) => bodyOverrides[id] ?? fnCode(id));
    fns.push(bodyOverrides[actionName] ?? valCode(actionName));
    return `#![allow(warnings)]
${supportPrelude()}
struct Cx<T>(std::marker::PhantomData<T>);
${dataItems}
struct NarrowProbe;
impl NarrowProbe {
${fns.join('\n')}
}
fn main() {
    let n2 = NarrowProbeData3::num(7.0, String::from("label-num"));
    let s2 = NarrowProbeData3::txt(String::from("ok"), String::from("label-txt"));
    let s2_other = NarrowProbeData3::txt(String::from("other"), String::from("label-other"));
    let n2_other = NarrowProbeData3::num(8.0, String::from("label-n8"));

    assert_eq!(NarrowProbe::__pui_fn_${idx('complementCond')}(&n2), "was-num");
    assert_eq!(NarrowProbe::__pui_fn_${idx('complementCond')}(&s2), "ok");

    assert_eq!(NarrowProbe::__pui_fn_${idx('neqReversedAndNot')}(&n2), "was-num");
    assert_eq!(NarrowProbe::__pui_fn_${idx('neqReversedAndNot')}(&s2), "ok");

    assert!(NarrowProbe::__pui_fn_${idx('shortCircuitAndOr')}(&s2));
    assert!(!NarrowProbe::__pui_fn_${idx('shortCircuitAndOr')}(&s2_other));
    assert!(NarrowProbe::__pui_fn_${idx('shortCircuitAndOr')}(&n2));
    assert!(!NarrowProbe::__pui_fn_${idx('shortCircuitAndOr')}(&n2_other));

    assert!(NarrowProbe::__pui_fn_${idx('shortCircuitOr')}(&n2));
    assert!(NarrowProbe::__pui_fn_${idx('shortCircuitOr')}(&s2));
    assert!(!NarrowProbe::__pui_fn_${idx('shortCircuitOr')}(&s2_other));

    let t_num = NarrowProbeData4::num(1.0, String::from("tri-num"));
    let t_txt = NarrowProbeData4::txt(String::from("tri-val"), String::from("tri-txt"));
    let t_flag = NarrowProbeData4::flag(true, String::from("tri-flag"));
    assert_eq!(NarrowProbe::__pui_fn_${idx('postIfThreeWay')}(&t_num), "n");
    assert_eq!(NarrowProbe::__pui_fn_${idx('postIfThreeWay')}(&t_flag), "f");
    assert_eq!(NarrowProbe::__pui_fn_${idx('postIfThreeWay')}(&t_txt), "tri-val");

    assert_eq!(NarrowProbe::__pui_fn_${idx('discriminantAlias')}(&n2), "not-txt");
    assert_eq!(NarrowProbe::__pui_fn_${idx('discriminantAlias')}(&s2), "ok");

    let box_num = NarrowProbeData5 { item: n2.clone() };
    let box_txt = NarrowProbeData5 { item: s2.clone() };
    assert_eq!(NarrowProbe::__pui_fn_${idx('nestedPathNarrow')}(&box_num), "boxed-num");
    assert_eq!(NarrowProbe::__pui_fn_${idx('nestedPathNarrow')}(&box_txt), "ok");

    assert_eq!(NarrowProbe::__pui_fn_${idx('partialMatchPostNarrow')}(&n2), "matched-num");
    assert_eq!(NarrowProbe::__pui_fn_${idx('partialMatchPostNarrow')}(&s2), "ok");

    assert_eq!(NarrowProbe::__pui_fn_${idx('sharedFieldUnnarrowed')}(&n2), "label-num");
    assert_eq!(NarrowProbe::__pui_fn_${idx('sharedFieldUnnarrowed')}(&s2), "label-txt");

    assert_eq!(NarrowProbe::__pui_fn_${idx('sharedFieldPartialThree')}(&t_num), "tri-num");
    assert_eq!(NarrowProbe::__pui_fn_${idx('sharedFieldPartialThree')}(&t_txt), "tri-txt");
    assert_eq!(NarrowProbe::__pui_fn_${idx('sharedFieldPartialThree')}(&t_flag), "was-flag");

    assert_eq!(NarrowProbe::__pui_fn_${idx('ownedTempMoveReturn')}(true, true), "owned-txt");
    assert_eq!(NarrowProbe::__pui_fn_${idx('ownedTempMoveReturn')}(true, false), "owned-num");
    assert_eq!(NarrowProbe::__pui_fn_${idx('ownedTempMoveReturn')}(false, true), "fallback");

    let none_opt: NarrowProbeData6 = None;
    let some_opt: NarrowProbeData6 = Some(String::from("present-val"));
    assert_eq!(NarrowProbe::__pui_fn_${idx('presenceGuard')}(&none_opt), "empty");
    assert_eq!(NarrowProbe::__pui_fn_${idx('presenceGuard')}(&some_opt), "present-val");

    let mut owner = NarrowProbe;
    let mut cx = Cx(std::marker::PhantomData);
    assert_eq!(
        owner.__pui_value_${idx(actionName)}(&mut cx, n2.clone(), true),
        p::ValueCompletion::Committed(String::from("action-num"))
    );
    assert_eq!(
        owner.__pui_value_${idx(actionName)}(&mut cx, s2.clone(), true),
        p::ValueCompletion::Committed(String::from("ok"))
    );
    assert_eq!(
        owner.__pui_value_${idx(actionName)}(&mut cx, s2_other.clone(), false),
        p::ValueCompletion::Committed(String::from("other"))
    );
    println!("ok");
}
`;
  };

  const mainRun = compileAndRun(dir, 'narrow_ok', harness());
  assert.equal(mainRun.built.status, 0, mainRun.built.stderr);
  assert.equal(mainRun.ran.status, 0, mainRun.ran.stderr);
  assert.equal(mainRun.ran.stdout, 'ok\n');

  // Negative control 1: reverting un-narrowed shared field to Case0 unwrap must panic on Case1.
  const sharedIdx = idx('sharedFieldUnnarrowed');
  const brokenShared = `fn __pui_fn_${sharedIdx}(arg_0: &NarrowProbeData3) -> String {
    String::from(arg_0.as_num().unwrap().label.as_str())
}`;
  const sharedMutant = compileAndRun(
    dir,
    'shared_mutant',
    harness({ sharedFieldUnnarrowed: brokenShared })
  );
  assert.equal(sharedMutant.built.status, 0, sharedMutant.built.stderr);
  assert.notEqual(sharedMutant.ran.status, 0, 'broken Case0 unwrap must panic on Case1');

  // Negative control 2: reverting 2-variant complement narrowing to Case0 breaks rustc typing.
  const brokenComplement = fnCode('complementCond').replace(
    '.as_txt().unwrap()',
    '.as_num().unwrap()'
  );
  assert.notEqual(brokenComplement, fnCode('complementCond'));
  const complementMutant = compileAndRun(
    dir,
    'complement_mutant',
    harness({ complementCond: brokenComplement })
  );
  assert.notEqual(complementMutant.built.status, 0, 'broken complement narrowing must fail rustc');
});

test('owned temporary tagged and presence field reads move without E0716 dangling borrows', (t) => {
  const ir = tempMoveProbeIR();
  assert.equal(supportsRustModule(analyzeComponent(ir, 'gpui')), true);
  const rust = emitGpui(ir);
  assert.ok(rust.startsWith('#[allow(\n'));

  const idx = (id) => ir.behaviors.findIndex((fn) => fn.binding.id === id);
  const fnCode = (id) => extractFunction(rust, `__pui_fn_${idx(id)}`);
  assert.match(fnCode('condOwnedTaggedEq'), /match Self::__pui_fn_0\(arg_1\)/);
  assert.match(fnCode('condOwnedTaggedContains'), /match Self::__pui_fn_0\(arg_1\)/);

  // Direct rustExprs check for owned presence temporary inside a borrowed cond (wantOwned=false).
  const optIR = {
    ...ir,
    types: [{ kind: 'presence', value: 'text', source }],
  };
  const types = new RustTypes(optIR, 'OptProbe');
  const x = rustExprs(types, source, () => ({
    e: { kind: 'call', fn: { kind: 'path', path: rustPath('make_opt') }, args: [] },
    t: 'data:0',
    owned: true,
  }));
  const env = {
    locals: new Map([
      ['flag', { e: { kind: 'path', path: rustPath('flag') }, t: 'bool', owned: true }],
    ]),
    read: () => {
      throw new Error('unused');
    },
    lastUse: new Set(),
  };
  const presenceCond = x.expr(
    {
      kind: 'cond',
      test: ref('flag'),
      then: field({ kind: 'call', fn: 'make_opt', args: [] }, 'value'),
      else: litText('fallback'),
    },
    env,
    false
  );
  assert.equal(presenceCond.owned, true);
  const presencePrinted = printExpr(presenceCond.e);
  assert.match(presencePrinted, /make_opt\(\)\.unwrap\(\)/);
  assert.doesNotMatch(presencePrinted, /as_ref/);

  if (!rustc) return t.skip('rustc not found; generated Rust structure was checked');

  const dir = mkdtempSync(path.join(os.tmpdir(), 'gpui-native-temp-move-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const dataItems = extractDataItems(rust, 'TempMoveProbe');
  const okCode = `#![allow(warnings)]
${supportPrelude()}
${dataItems}
struct TempMoveProbe;
impl TempMoveProbe {
${fnCode('makeTagged')}
${fnCode('condOwnedTaggedEq')}
${fnCode('condOwnedTaggedContains')}
}
fn make_opt() -> Option<String> {
    Some(String::from("moved-opt"))
}
fn check_presence(flag: bool) -> bool {
    (${presencePrinted}).as_str() == "moved-opt"
}
fn main() {
    assert!(TempMoveProbe::__pui_fn_${idx('condOwnedTaggedEq')}(true, true));
    assert!(!TempMoveProbe::__pui_fn_${idx('condOwnedTaggedEq')}(true, false));
    assert!(!TempMoveProbe::__pui_fn_${idx('condOwnedTaggedEq')}(false, true));
    assert!(TempMoveProbe::__pui_fn_${idx('condOwnedTaggedContains')}(true, true));
    assert!(TempMoveProbe::__pui_fn_${idx('condOwnedTaggedContains')}(true, false));
    assert!(!TempMoveProbe::__pui_fn_${idx('condOwnedTaggedContains')}(false, true));
    assert!(check_presence(true));
    assert!(!check_presence(false));
    println!("ok");
}
`;
  const okRun = compileAndRun(dir, 'temp_move_ok', okCode);
  assert.equal(okRun.built.status, 0, okRun.built.stderr);
  assert.equal(okRun.ran.status, 0, okRun.ran.stderr);
  assert.equal(okRun.ran.stdout, 'ok\n');

  // Negative control 3: reverting owned tagged temporary in borrowed cond triggers E0716.
  const e0716Tagged = `#![allow(warnings)]
${supportPrelude()}
${dataItems}
struct TempMoveProbe;
impl TempMoveProbe {
${fnCode('makeTagged')}
fn broken(arg_0: bool, arg_1: bool) -> bool {
    (if arg_0 {
        Self::__pui_fn_0(arg_1).as_num().unwrap().label.as_str()
    } else {
        "fallback"
    }) == "owned-txt"
}
}
fn main() { let _ = TempMoveProbe::broken(true, false); }
`;
  const taggedMutant = compileAndRun(dir, 'temp_tagged_e0716', e0716Tagged);
  assert.notEqual(taggedMutant.built.status, 0);
  assert.match(taggedMutant.built.stderr, /E0716/);

  // Negative control 4: reverting owned presence temporary in borrowed cond triggers E0716.
  const e0716Presence = `fn make_opt() -> Option<String> { Some(String::from("moved-opt")) }
fn broken(flag: bool) -> bool {
    (if flag { make_opt().as_ref().unwrap().as_str() } else { "fallback" }) == "moved-opt"
}
fn main() { let _ = broken(true); }
`;
  const presenceMutant = compileAndRun(dir, 'temp_presence_e0716', e0716Presence);
  assert.notEqual(presenceMutant.built.status, 0);
  assert.match(presenceMutant.built.stderr, /E0716/);
});
