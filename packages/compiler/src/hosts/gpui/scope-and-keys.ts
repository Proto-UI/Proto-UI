/**
 * Nominal context keys, `ContextScope`, `MissingContext`, `ChildKeyConflict`,
 * and module-level extern consts for GPUI scoped and rooted units.
 */
import type { ValueType } from '../../ir.ts';
import { path, type Expr, type Item, type Type, type Vis } from '../../emit/rust-ast.ts';
import {
  rBorrow,
  rCall,
  rDeref,
  rField,
  rMethod,
  rPath,
  rType,
  RustTypes,
} from '../../emit/rust-data.ts';
import type { RustModule } from '../../emit/rust-local.ts';
import {
  assign,
  derive,
  fn,
  param,
  provType,
  selfPath,
  selfRef,
  SHARED_KEY,
  staticStr,
  stmt,
} from './rust-ast-helpers.ts';

/** The id a mount reports for a missing key. A shared key has one id in every module. */
export const missingKey = ({ index }: { index: number }, mod: RustModule, own: Expr): Expr =>
  mod.shared.keys.has(index) ? rMethod(rPath(`__PuiContextKey${index}::KEY`), 'binding_id') : own;

/** The provider slot a scope holds for context key `k`. */
export const scopeProvider = (scope: Expr, k: number): Expr =>
  rField(rField(scope, 'providers'), `provider_${k}`);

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
          ...fn(
            'binding_id',
            [{ kind: 'self' }],
            staticStr,
            { stmts: [], tail: { kind: 'str', value: id } },
            { vis: 'pub', const: true }
          ),
        } as Item,
        fn(
          'provider',
          [{ kind: 'self' }, param('v', value)],
          rType('pc::Provider', [rType('Self')]),
          { stmts: [], tail: rCall('pc::Provider::new', [rPath('v')]) },
          { vis: 'pub' }
        ),
      ],
    },
  ];
}

/** Nominal context keys and their `ScopeKey` implementations for one unit's slots. */
function contextKeyItems(mod: RustModule): Item[] {
  const keys = mod.unit.ir.keys;
  return keys.flatMap((key, k): Item[] => {
    const K = `__PuiContextKey${k}`;
    const module = mod.shared.keys.get(k);
    const scope = rType('ContextScope');
    return [
      ...(module === undefined
        ? nominalKey(K, key.binding, key.binding.id, mod.types, 'pub(super)')
        : [
            {
              kind: 'use' as const,
              vis: 'pub' as const,
              tree: { path: [...module.split('::'), SHARED_KEY], alias: K },
            },
          ]),
      {
        kind: 'impl',
        trait: path('pc::ScopeKey', [rType('ContextSlots')]),
        self: rType(K),
        items: [
          fn(
            'bind',
            [
              { kind: 'self' },
              param('s', { kind: 'ref', mut: true, to: scope }),
              param('v', rType('Prov', [rType('Self')])),
            ],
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
                assign(scopeProvider(rPath('s'), k), rCall('Some', [rPath('v')])),
              ],
            }
          ),
        ],
      },
    ];
  });
}

/** The generated slot table and `ContextScope` alias shared by rooted and scoped units. */
function scopeTypeItems(mod: RustModule, scoped: boolean): Item[] {
  const keys = mod.unit.ir.keys;
  const items: Item[] = [
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Default', 'PartialEq'),
      name: 'ContextSlots',
      fields: {
        kind: 'named',
        fields: keys.map((_, k) => ({
          name: `provider_${k}`,
          type: rType('Option', [provType(k)]),
        })),
      },
    },
    {
      kind: 'type',
      vis: 'pub',
      name: 'ContextScope',
      type: rType('pc::Scope', [rType('ContextSlots')]),
    },
  ];
  if (!scoped) return items;
  items.push(
    {
      kind: 'impl',
      trait: path('pc::ClearSlots'),
      self: rType('ContextSlots'),
      items: [
        fn('clear_slots', [selfRef(true)], undefined, {
          stmts: keys.map((_, k) => stmt(rMethod(rField(selfPath, `provider_${k}`), 'take'))),
        }),
      ],
    },
    {
      kind: 'impl',
      trait: path('pc::BindShared'),
      self: rType('ContextSlots'),
      items: [
        fn(
          'bind_shared',
          [selfRef(true), param('shared', { kind: 'ref', to: rType('pc::Shared') })],
          undefined,
          {
            stmts: [...mod.shared.keys.keys()].map((k) =>
              assign(rField(selfPath, `provider_${k}`), rMethod(rPath('shared'), 'get'))
            ),
          }
        ),
      ],
    }
  );
  return items;
}

export function scopeItems(mod: RustModule): Item[] {
  if (!mod.scoped) return [];
  const items: Item[] = [...contextKeyItems(mod)];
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
  items.push(
    { kind: 'use', vis: 'pub', tree: { path: ['pc', 'MissingContext'] } },
    ...scopeTypeItems(mod, true)
  );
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
  return [
    ...contextKeyItems(mod),
    { kind: 'use', vis: 'pub', tree: { path: ['pc', 'MissingContext'] } },
    ...scopeTypeItems(mod, false),
  ];
}
