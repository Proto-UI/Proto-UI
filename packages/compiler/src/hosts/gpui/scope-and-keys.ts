/**
 * Nominal context keys, `ContextScope`, `ScopeKey`, `MissingContext`, `ChildKeyConflict`,
 * and module-level extern consts for GPUI scoped and rooted units.
 */
import type { ValueType } from '../../ir.ts';
import { path, type Expr, type Item, type Stmt, type Type, type Vis } from '../../emit/rust-ast.ts';
import {
  rBool,
  rBorrow,
  rCall,
  rDeref,
  rField,
  rIdent,
  rMethod,
  rPath,
  rType,
  RustTypes,
} from '../../emit/rust-data.ts';
import type { RustModule } from '../../emit/rust-local.ts';
import { sharedScope } from '../gpui-anatomy.ts';
import {
  appType,
  assign,
  cx,
  derive,
  fn,
  fnBound,
  lt,
  missingCtx,
  nonePat,
  param,
  provType,
  pubFn,
  selfPath,
  selfRef,
  SHARED_KEY,
  somePat,
  staticStr,
  stmt,
  sty,
  tuplePat,
} from './rust-ast-helpers.ts';

/** The id a mount reports for a missing key. A shared key has one id in every module. */
export const missingKey = ({ index }: { index: number }, mod: RustModule, own: Expr): Expr =>
  mod.shared.keys.has(index) ? rMethod(rPath(`__PuiContextKey${index}::KEY`), 'binding_id') : own;

/** The nominal type of one Context key, which makes its providers. */
export function nominalKey(
  K: string,
  { type }: { type: ValueType },
  id: string,
  types: RustTypes,
  vis: Vis
): Item[] {
  const value = types.type(type);
  const ref: Type = { kind: 'ref', to: value };
  return [
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Copy'),
      name: K,
      fields: { kind: 'tuple', fields: [{ type: { kind: 'tuple', items: [] } }] },
    },
    {
      kind: 'impl',
      trait: path('pc::NominalKey'),
      self: rType(K),
      items: [
        { kind: 'type', name: 'Value', type: value },
        fn('changed', [param('a', ref), param('b', ref)], rType('bool'), {
          stmts: [],
          tail: types.differs(type, rDeref(rPath('a')), rDeref(rPath('b'))),
        }),
      ],
    },
    {
      kind: 'impl',
      self: rType(K),
      items: [
        {
          kind: 'const',
          vis,
          name: 'KEY',
          type: rType('Self'),
          value: rCall('Self', [{ kind: 'tuple', items: [] }]),
        },
        {
          ...pubFn('binding_id', [{ kind: 'self' }], staticStr, {
            stmts: [],
            tail: { kind: 'str', value: id },
          }),
          const: true,
        } as Item,
        pubFn(
          'provider',
          [{ kind: 'self' }, param('v', value)],
          rType('pc::Provider', [rType('Self')]),
          { stmts: [], tail: rCall('pc::Provider::new', [rPath('v')]) }
        ),
      ],
    },
  ];
}

/** Nominal context keys, `ScopeKey`, and `ContextScope::with` shared by rooted and scoped units. */
export function contextKeyItems(mod: RustModule): {
  keyItems: Item[];
  scopeKeyTrait?: Item;
  withMethod?: Item;
} {
  const { unit, types } = mod;
  const keys = unit.ir.keys;
  if (!keys.length) return { keyItems: [] };
  const scope = rType('ContextScope');
  const sRef = (mut = false): Type => ({ kind: 'ref', mut, to: scope });
  const keyItems: Item[] = [];
  const slot = (k: number) => rField(rPath('s'), `provider_${k}`);
  keys.forEach((key, k) => {
    const K = `__PuiContextKey${k}`;
    const module = mod.shared.keys.get(k);
    keyItems.push(
      ...(module === undefined
        ? nominalKey(K, key.binding, key.binding.id, types, 'pub(super)')
        : [
            {
              kind: 'use' as const,
              vis: 'pub' as const,
              tree: { path: [...module.split('::'), SHARED_KEY], alias: K },
            },
          ]),
      {
        kind: 'impl',
        trait: path('ScopeKey'),
        self: rType(K),
        items: [
          fn(
            'bind',
            [{ kind: 'self' }, param('s', sRef(true)), param('v', rType('Prov', [rType('Self')]))],
            undefined,
            {
              stmts: [
                ...(module === undefined
                  ? []
                  : [
                      assign(
                        rField(rPath('s'), 'shared'),
                        rMethod(rField(rPath('s'), 'shared'), 'with', [rBorrow(rPath('v'))])
                      ),
                    ]),
                assign(slot(k), rCall('Some', [rPath('v')])),
              ],
            }
          ),
        ],
      }
    );
  });
  const kParam = {
    kind: 'type' as const,
    name: 'K',
    bounds: [{ kind: 'path' as const, path: path('ScopeKey') }],
  };
  const scopeKeyTrait: Item = {
    kind: 'trait',
    vis: 'pub',
    name: 'ScopeKey',
    supertraits: [{ kind: 'path', path: path('pc::NominalKey') }],
    items: [
      {
        kind: 'fn',
        name: 'bind',
        params: [
          { kind: 'self' },
          param('s', sRef(true)),
          param('v', rType('Prov', [rType('Self')])),
        ],
      },
    ],
  };
  const withMethod: Item = {
    ...pubFn(
      'with',
      [selfRef(), param('k', rType('K')), param('e', rType('Prov', [rType('K')]))],
      rType('Self'),
      {
        stmts: [
          { kind: 'let', pat: rIdent('s', true), init: rMethod(selfPath, 'clone') },
          stmt(
            rMethod(rPath('k'), 'bind', [
              { kind: 'unary', op: '&mut', expr: rPath('s') },
              rPath('e'),
            ])
          ),
        ],
        tail: rPath('s'),
      }
    ),
    generics: [kParam],
  } as Item;
  return { keyItems, scopeKeyTrait, withMethod };
}

export function scopeItems(mod: RustModule): Item[] {
  if (!mod.scoped) return [];
  const keys = mod.unit.ir.keys;
  const items: Item[] = [
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Copy', 'Debug', 'PartialEq', 'Eq'),
      name: 'MissingContext',
      fields: {
        kind: 'named',
        fields: [
          { vis: 'pub', name: 'key', type: staticStr },
          { vis: 'pub', name: 'file', type: staticStr },
          { vis: 'pub', name: 'start', type: rType('u64') },
          { vis: 'pub', name: 'end', type: rType('u64') },
        ],
      },
    },
  ];
  if (mod.unitStyled) {
    items.push({
      kind: 'impl',
      self: missingCtx,
      items: [
        {
          kind: 'const',
          vis: 'pub',
          name: 'GPUI_STYLE_RESOLVER',
          type: staticStr,
          value: { kind: 'str', value: 'gpui:host/style-resolver' },
        },
      ],
    });
  }
  if (mod.hasMultiChild) {
    items.push({
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Debug', 'PartialEq', 'Eq'),
      name: 'ChildKeyConflict',
      fields: {
        kind: 'named',
        fields: [
          { vis: 'pub', name: 'key', type: rType('Str') },
          { vis: 'pub', name: 'file', type: staticStr },
          { vis: 'pub', name: 'start', type: rType('u64') },
          { vis: 'pub', name: 'end', type: rType('u64') },
        ],
      },
    });
  }
  const { keyItems, scopeKeyTrait, withMethod } = contextKeyItems(mod);
  items.push(...keyItems);
  const shared = sharedScope(mod);
  const scopeFields = [
    ...keys.map((_, k) => ({ name: `provider_${k}`, type: rType('Option', [provType(k)]) })),
    ...shared.fields,
    ...(mod.unitStyled ? [{ name: 'resolve_token', type: rType('Option', [rType('Res')]) }] : []),
  ];
  const sameChecks: Expr[] = [
    ...shared.same,
    ...keys.map(
      (_, k): Expr => ({
        kind: 'binary',
        op: '==',
        left: rField(selfPath, `provider_${k}`),
        right: rField(rPath('o'), `provider_${k}`),
      })
    ),
    ...(mod.unitStyled
      ? [
          {
            kind: 'match' as const,
            on: {
              kind: 'tuple' as const,
              items: [
                rBorrow(rField(selfPath, 'resolve_token')),
                rBorrow(rField(rPath('o'), 'resolve_token')),
              ],
            },
            arms: [
              {
                pat: tuplePat(somePat(rIdent('a')), somePat(rIdent('b'))),
                body: rCall('::std::rc::Rc::ptr_eq', [rPath('a'), rPath('b')]),
              },
              { pat: tuplePat(nonePat, nonePat), body: rBool(true) },
              { pat: { kind: 'wild' as const }, body: rBool(false) },
            ],
          },
        ]
      : []),
  ];
  const withdrawStmts: Stmt[] = [
    ...shared.withdraw,
    ...keys.map((_, k) => stmt(rMethod(rField(selfPath, `provider_${k}`), 'take'))),
    ...(mod.unitStyled
      ? [
          stmt({
            kind: 'if',
            cond: {
              kind: 'let',
              pat: somePat(rIdent('r')),
              expr: rMethod(rField(selfPath, 'resolve_token'), 'take'),
            },
            then: {
              stmts: [
                stmt({
                  kind: 'if',
                  cond: {
                    kind: 'binary',
                    op: '==',
                    left: rCall('::std::rc::Rc::strong_count', [rBorrow(rPath('r'))]),
                    right: { kind: 'int', value: 1 },
                  },
                  then: { stmts: [stmt(rCall('p::release_after_update', [cx, rPath('r')]))] },
                }),
              ],
            },
          }),
        ]
      : []),
  ];
  items.push({
    kind: 'struct',
    vis: 'pub',
    attrs: derive('Clone'),
    name: 'ContextScope',
    fields: { kind: 'named', fields: scopeFields },
  });
  if (!mod.unitStyled) {
    items.push({
      kind: 'impl',
      trait: path('Default'),
      self: rType('ContextScope'),
      items: [
        fn('default', [], rType('Self'), {
          stmts: [],
          tail: {
            kind: 'struct',
            path: path('Self'),
            fields: [
              ...keys.map((_, k) => ({ name: `provider_${k}`, value: rPath('None') })),
              ...shared.inits,
            ],
          },
        }),
      ],
    });
  }
  if (scopeKeyTrait) items.push(scopeKeyTrait);
  const scopeMethods: Item[] = [
    ...(mod.unitStyled
      ? [
          pubFn(
            'new',
            [
              param('r', {
                kind: 'impl',
                bounds: [fnBound([{ kind: 'ref', to: rType('str') }, sty]), lt('static')],
              }),
            ],
            rType('Self'),
            {
              stmts: [],
              tail: {
                kind: 'struct',
                path: path('Self'),
                fields: [
                  ...keys.map((_, k) => ({ name: `provider_${k}`, value: rPath('None') })),
                  ...shared.inits,
                  {
                    name: 'resolve_token',
                    value: rCall('Some', [rCall('::std::rc::Rc::new', [rPath('r')])]),
                  },
                ],
              },
            }
          ),
        ]
      : []),
    ...(withMethod ? [withMethod] : []),
    ...shared.methods,
    fn('same', [selfRef(), param('o', { kind: 'ref', to: rType('Self') })], rType('bool'), {
      stmts: [],
      tail: sameChecks.length
        ? sameChecks.reduce((l, r) => ({ kind: 'binary', op: '&&', left: l, right: r }))
        : rBool(true),
    }),
    fn('withdraw', [selfRef(true), param('cx', appType)], undefined, { stmts: withdrawStmts }),
  ];
  items.push({ kind: 'impl', self: rType('ContextScope'), items: scopeMethods });
  for (const idx of mod.reachedExterns) {
    const ext = mod.unit.ir.externs[idx]!;
    if (ext.intrinsic) continue;
    const extPath = mod.externPaths.get(ext.name);
    if (!extPath) continue;
    items.push({
      kind: 'const',
      name: `__pui_ext_${idx}`,
      type: {
        kind: 'fn',
        params: [
          ...ext.params.map((p) => mod.types.type(p.type)),
          { kind: 'ref', mut: true, to: rType('g::AsyncApp') },
        ],
        ret: rType('ot::TaskOperation', [mod.types.type(ext.binding.type)]),
      },
      value: rPath(extPath),
    });
  }
  return items;
}

/** The scope a rooted unit mounts into: one provider slot per context key, the nominal key
 * types a host uses to supply them, and the error a mount reports for a missing one. */
export function rootScopeItems(mod: RustModule): Item[] {
  if (!mod.rooted) return [];
  const keys = mod.unit.ir.keys;
  const scope = rType('ContextScope');
  const { keyItems, scopeKeyTrait, withMethod } = contextKeyItems(mod);
  const items: Item[] = [
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Copy', 'Debug', 'PartialEq', 'Eq'),
      name: 'MissingContext',
      fields: {
        kind: 'named',
        fields: [
          { vis: 'pub', name: 'key', type: staticStr },
          { vis: 'pub', name: 'file', type: staticStr },
          { vis: 'pub', name: 'start', type: rType('u64') },
          { vis: 'pub', name: 'end', type: rType('u64') },
        ],
      },
    },
    ...keyItems,
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Default'),
      name: 'ContextScope',
      fields: {
        kind: 'named',
        fields: keys.map((_, k) => ({
          name: `provider_${k}`,
          type: rType('Option', [provType(k)]),
        })),
      },
    },
  ];
  if (scopeKeyTrait && withMethod) {
    items.push(scopeKeyTrait, {
      kind: 'impl',
      self: scope,
      items: [
        withMethod,
        fn('same', [selfRef(), param('o', { kind: 'ref', to: rType('Self') })], rType('bool'), {
          stmts: [],
          tail: keys
            .map(
              (_, k): Expr => ({
                kind: 'binary',
                op: '==',
                left: rField(selfPath, `provider_${k}`),
                right: rField(rPath('o'), `provider_${k}`),
              })
            )
            .reduce((l, r) => ({ kind: 'binary', op: '&&', left: l, right: r })),
        }),
      ],
    });
  }
  return items;
}
