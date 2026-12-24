/** Anatomy on GPUI: a root owns one entity of parts per role and hands them down its scope, a
 * part joins the nearest one while its view is drawn, and a subscriber watches it. */
import type { Expr, Item, Literal, Stmt, Type } from '../emit/rust-ast.ts';
import { partsType, type RustPartRole } from '../emit/rust-anatomy.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rStr, rType } from '../emit/rust-data.ts';
import type { RustBody, RustModule } from '../emit/rust-local.ts';
import { capabilityOf } from '../ir.ts';
import type { PartRelation } from '../middle.ts';
import {
  dispatchGpuiEntry,
  gpuiClosure as closure,
  gpuiCx as cx,
  gpuiCxType as cxType,
  gpuiStmt as stmt,
} from './gpui-bindings.ts';

const self = rPath('self');
const sharedType = rType('pc::Shared');
const sharedOf = (scope: Expr) => rField(scope, 'shared');
const nearest = (scope: Expr, role: RustPartRole): Expr => ({
  kind: 'method',
  on: sharedOf(scope),
  name: 'get',
  args: [],
  generics: [rType('an::Parts', [rType(role.part)])],
});
const assign = (left: Expr, right: Expr): Stmt => stmt({ kind: 'binary', op: '=', left, right });

/** What a scope shares with other modules: the parts in reach, and providers of shared keys. */
export function sharedScope(mod: RustModule) {
  const keys = [...mod.shared.keys.keys()];
  const used = keys.length > 0 || mod.partRoles.length > 0;
  const empty = rCall('pc::Shared::default');
  const other = rPath('shared');
  const methods: Item[] =
    keys.length || mod.partRoles.some((role) => role.shared)
      ? [
          {
            kind: 'fn',
            vis: 'pub',
            name: 'shared',
            params: [{ kind: 'self', ref: true }],
            ret: rBorrowed(sharedType),
            body: { stmts: [], tail: rBorrow(sharedOf(self)) },
          },
          {
            kind: 'fn',
            vis: 'pub',
            name: 'with_shared',
            params: [
              { kind: 'self', mut: true },
              { kind: 'param', pat: rIdent('shared'), type: rBorrowed(sharedType) },
            ],
            ret: rType('Self'),
            body: {
              stmts: [
                ...keys.map((k) => assign(rField(self, `provider_${k}`), rMethod(other, 'get'))),
                assign(sharedOf(self), rMethod(other, 'clone')),
              ],
              tail: self,
            },
          },
        ]
      : [];
  return {
    fields: used ? [{ name: 'shared', type: sharedType }] : [],
    inits: used ? [{ name: 'shared', value: empty }] : [],
    same: used
      ? [
          {
            kind: 'binary' as const,
            op: '==' as const,
            left: sharedOf(self),
            right: sharedOf(rPath('o')),
          },
        ]
      : [],
    withdraw: used ? [assign(sharedOf(self), empty)] : [],
    methods,
  };
}
const rBorrowed = (to: Type): Type => ({ kind: 'ref', to });

/** Statements and items one body needs for the parts it owns, joins and watches. */
export function anatomyBody(b: RustBody, mod: RustModule, inactive: (owner: Expr) => Expr) {
  const { owns, joins, watches } = b.parts;
  const reach = (role: RustPartRole): Expr =>
    owns.includes(role)
      ? rCall('Some', [rMethod(rField(self, role.slot), 'clone')])
      : nearest(rField(self, 'scope'), role);
  const state = ({ role, states }: (typeof joins)[number]): Expr => ({
    kind: 'struct',
    path: { segments: role.part.split('::').map((name) => ({ name })) },
    fields: states.map(({ field, type, fn }) => ({
      name: field,
      value: b.x.own(b.value(fn, 'self'), type),
    })),
  });
  // An entry that looks up parts waits for the frame that places them.
  const waits = b.afterFrame.length > 0;
  const placed = mod.partRoles.map((role): Expr => {
    const read = (parts: Expr) =>
      rMethod(rMethod(parts, 'read', [cx]), 'placed', [rPath('window')]);
    return owns.includes(role)
      ? read(rField(self, role.slot))
      : rMethod(nearest(rField(self, 'scope'), role), 'is_none_or', [
          closure(['parts'], read(rPath('parts'))),
        ]);
  });
  const entry = ({ index }: { index: number }): Literal => ({ kind: 'int', value: index });
  const run = (): Item => ({
    kind: 'fn',
    name: '__pui_placed',
    params: [
      { kind: 'self', ref: true, mut: true },
      { kind: 'param', pat: rIdent('window'), type: rType('g::WindowId') },
      { kind: 'param', pat: rIdent('cx'), type: cxType },
    ],
    body: {
      stmts: [
        stmt({
          kind: 'if',
          cond: inactive(self),
          then: { stmts: [stmt({ kind: 'return' })] },
        }),
        stmt({
          kind: 'if',
          cond: {
            kind: 'unary',
            op: '!',
            expr: placed.reduce((left, right) => ({ kind: 'binary', op: '&&', left, right })),
          },
          then: {
            stmts: [stmt(rMethod(cx, 'notify')), stmt({ kind: 'return' })],
          },
        }),
        stmt({
          kind: 'for',
          pat: rIdent('entry'),
          iter: rMethod(rField(self, 'after_frame'), 'take'),
          body: {
            stmts: [
              stmt({
                kind: 'match',
                on: rPath('entry'),
                arms: [
                  ...b.afterFrame.map(({ fn, index }) => ({
                    pat: { kind: 'lit' as const, value: entry({ index }) },
                    body: {
                      kind: 'block' as const,
                      block: { stmts: [dispatchGpuiEntry(b, fn, self)] },
                    },
                  })),
                  { pat: { kind: 'wild' as const }, body: { kind: 'tuple' as const, items: [] } },
                ],
              }),
            ],
          },
        }),
      ],
    },
  });
  const watch = (i: number, scope: Expr, own: (slot: string) => Expr): Expr => {
    const { role } = watches[i]!;
    const start = (parts: Expr) => rCall(`Self::__pui_watch_${i}`, [parts, cx]);
    return owns.includes(role)
      ? rCall('Some', [start(rBorrow(own(role.slot)))])
      : rMethod(nearest(scope, role), 'map', [closure(['parts'], start(rBorrow(rPath('parts'))))]);
  };
  const roleOf = (family: string, role?: string) =>
    mod.partRoles.find((entry) => entry.family === family && entry.role === role)!;
  const claimed = (family: string) =>
    b.body.capabilities.flatMap((cap) =>
      cap.kind === 'anatomy' && cap.meta?.family === family ? [cap.meta.role] : []
    )[0];
  // Nothing in reach of a private family reads a role that its module does not.
  const accessibleParts = (
    capabilityOf(b.body.capabilities, 'accessible')?.meta?.parts ?? []
  ).flatMap(({ family, role = claimed(family), key }) => {
    const known = roleOf(family, role);
    return known ? [{ role: known, key }] : [];
  });
  const keyOf = (key: PartRelation['partKey']): Expr =>
    typeof key === 'string' ? rStr(key) : b.value(key.fn, 'self').e;
  const source = ({ family, role, partKey }: PartRelation): Expr => ({
    kind: 'call',
    fn: {
      kind: 'path',
      path: {
        segments: [{ name: 'ap' }, { name: 'source', args: [rType(roleOf(family, role).part)] }],
      },
    },
    args: [keyOf(partKey)],
  });
  const sources = (key: string): Expr => ({
    kind: 'macro',
    path: { segments: [{ name: 'vec' }] },
    args: b.info.partRelations.filter((relation) => relation.key === key).map(source),
    brackets: true,
  });
  /** The view as a part of its families, and as the root that its own parts name. */
  const wrap = (view: Expr): Expr => {
    const tree = rBorrow(rField(self, 'tree'));
    const text = rBorrow(rPath('part_text'));
    const part = accessibleParts.reduce(
      (element, { role, key }) => rCall('ap::part', [element, reach(role), keyOf(key), text, cx]),
      view
    );
    const related = b.info.partRelations.length
      ? rCall('ap::related', [part, tree, sources('labelledBy'), sources('describedBy')])
      : part;
    const joined = joins.reduce(
      (element, join) =>
        rCall('an::part', [element, reach(join.role), rMethod(cx, 'entity_id'), state(join)]),
      related
    );
    return owns.length ? rCall('an::root', [joined, tree]) : joined;
  };
  return {
    fields: [
      ...(waits ? [{ name: 'after_frame', type: rType('an::AfterFrame') }] : []),
      ...(owns.length ? [{ name: 'tree', type: rType('an::Tree') }] : []),
      ...owns.map((role) => ({ name: role.slot, type: partsType(role.part) })),
      ...watches.map((_, i) => ({
        name: `watch_${i}`,
        type: rType('Option', [rType('g::Subscription')]),
      })),
    ],
    mount: [
      ...(waits
        ? [
            {
              kind: 'let' as const,
              pat: rIdent('after_frame'),
              init: rCall('an::AfterFrame::new', [
                {
                  kind: 'macro' as const,
                  path: { segments: [{ name: 'vec' }] },
                  args: b.afterFrame.filter(({ created }) => created).map(entry),
                  brackets: true,
                },
              ]),
            },
          ]
        : []),
      ...(owns.length
        ? [{ kind: 'let' as const, pat: rIdent('tree'), init: rCall('an::Tree::default') }]
        : []),
      ...owns.map(
        ({ slot }): Stmt => ({
          kind: 'let',
          pat: rIdent(slot),
          init: rMethod(cx, 'new', [
            closure(['_'], rCall('an::Parts::new', [rBorrow(rPath('tree'))])),
          ]),
        })
      ),
      ...watches.map(
        (_, i): Stmt => ({
          kind: 'let',
          pat: rIdent(`watch_${i}`),
          init: watch(i, rPath('scope'), rPath),
        })
      ),
    ],
    inits: [
      ...(waits ? [{ name: 'after_frame' }] : []),
      ...(owns.length ? [{ name: 'tree' }] : []),
      ...owns.map(({ slot }) => ({ name: slot })),
      ...watches.map((_, i) => ({ name: `watch_${i}` })),
    ],
    /** A new scope can hold other roots. */
    rebind: watches.flatMap(({ role }, i) =>
      owns.includes(role)
        ? []
        : [
            assign(
              rField(self, `watch_${i}`),
              watch(i, rField(self, 'scope'), (slot) => rField(self, slot))
            ),
          ]
    ),
    release: watches.map((_, i) => assign(rField(self, `watch_${i}`), rPath('None'))),
    childScope:
      mod.partRoles.length || mod.shared.keys.size
        ? [
            {
              name: 'shared',
              value: b.provides
                .filter(({ key }) => mod.shared.keys.has(key))
                .reduce<Expr>(
                  (scope, { key }) =>
                    rMethod(scope, 'with_some', [rBorrow(rField(self, `provider_${key}`))]),
                  owns.reduce<Expr>(
                    (scope, { slot }) => rMethod(scope, 'with', [rBorrow(rField(self, slot))]),
                    owns.length
                      ? sharedOf(rField(self, 'scope'))
                      : rMethod(sharedOf(rField(self, 'scope')), 'clone')
                  )
                ),
            },
          ]
        : [],
    publish: joins.flatMap((join): Stmt[] =>
      join.states.length
        ? [
            stmt({
              kind: 'if',
              cond: {
                kind: 'let',
                pat: {
                  kind: 'tupleStruct',
                  path: { segments: [{ name: 'Some' }] },
                  items: [rIdent('parts')],
                },
                expr: reach(join.role),
              },
              then: {
                stmts: [
                  { kind: 'let', pat: rIdent('owner'), init: rMethod(cx, 'entity_id') },
                  { kind: 'let', pat: rIdent('state'), init: state(join) },
                  stmt(
                    rMethod(rPath('parts'), 'update', [
                      cx,
                      closure(
                        ['parts', '_'],
                        rMethod(rPath('parts'), 'publish', [rPath('owner'), rPath('state')])
                      ),
                    ])
                  ),
                ],
              },
            }),
          ]
        : []
    ),
    accessibleParts,
    wrap,
    drawn: waits
      ? [
          stmt(
            rMethod(rField(self, 'after_frame'), 'drawn', [
              rPath('window'),
              cx,
              closure([joins.length ? 'cx' : '_'], {
                kind: 'macro',
                path: { segments: [{ name: 'vec' }] },
                args: joins.map(({ role }) =>
                  rMethod(reach(role), 'map', [
                    closure(['parts'], rCall('an::hold', [rBorrow(rPath('parts')), cx])),
                  ])
                ),
                brackets: true,
              }),
              rPath('Self::__pui_placed'),
              b.info.serialized
                ? closure(['view'], {
                    kind: 'binary',
                    op: '||',
                    left: inactive(rPath('view')),
                    right: {
                      kind: 'unary',
                      op: '!',
                      expr: rField(rField(rPath('view'), 'publication'), 'publishing'),
                    },
                  })
                : closure(['_'], { kind: 'bool', value: true }),
            ])
          ),
        ]
      : [],
    methods: [
      ...(waits ? [run()] : []),
      ...watches.map(({ role, fn }, i): Item => {
        const { params } = b.entry(fn);
        const parts = rMethod(rMethod(rPath('parts'), 'read', [cx]), 'all');
        return {
          kind: 'fn',
          name: `__pui_watch_${i}`,
          params: [
            { kind: 'param', pat: rIdent('parts'), type: rBorrowed(partsType(role.part)) },
            { kind: 'param', pat: rIdent('cx'), type: cxType },
          ],
          ret: rType('g::Subscription'),
          body: {
            stmts: [],
            tail: rMethod(cx, 'subscribe', [
              rPath('parts'),
              {
                kind: 'closure',
                params: [
                  { pat: rIdent('view'), type: { kind: 'ref', mut: true, to: rType('Self') } },
                  { pat: rIdent('parts') },
                  { pat: { kind: 'wild' }, type: rBorrowed(rType('an::PartsChanged')) },
                  { pat: rIdent('cx') },
                ],
                body: {
                  kind: 'block',
                  block: {
                    stmts: [
                      stmt({
                        kind: 'if',
                        cond: inactive(rPath('view')),
                        then: { stmts: [stmt({ kind: 'return' })] },
                      }),
                      ...(params.length
                        ? [{ kind: 'let' as const, pat: rIdent('parts'), init: parts }]
                        : []),
                      dispatchGpuiEntry(
                        b,
                        fn,
                        rPath('view'),
                        params.length ? [rPath('parts')] : []
                      ),
                    ],
                  },
                },
              },
            ]),
          },
        };
      }),
    ],
  };
}
