/** Anatomy on GPUI: a root owns one entity of parts per role and hands them down its scope, a
 * part joins the nearest one while its view is drawn, and a subscriber watches it. */
import type { Expr, Item, Stmt, Type } from '../emit/rust-ast.ts';
import { partsType, type RustPartRole } from '../emit/rust-anatomy.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rType } from '../emit/rust-data.ts';
import type { RustBody, RustModule } from '../emit/rust-local.ts';
import {
  dispatchGpuiEntry,
  gpuiClosure as closure,
  gpuiCx as cx,
  gpuiCxType as cxType,
  gpuiStmt as stmt,
} from './gpui-bindings.ts';

const self = rPath('self');
const domains = rType('an::Domains');
const anatomyOf = (scope: Expr) => rField(scope, 'anatomy');
const nearest = (scope: Expr, role: RustPartRole): Expr => ({
  kind: 'method',
  on: anatomyOf(scope),
  name: 'get',
  args: [],
  generics: [rType(role.part)],
});
const assign = (left: Expr, right: Expr): Stmt => stmt({ kind: 'binary', op: '=', left, right });

/** The roles in reach, carried by the scope of a module that registers parts. */
export function anatomyScope(mod: RustModule) {
  const used = mod.partRoles.length > 0;
  const empty = rCall('an::Domains::default');
  const methods: Item[] = mod.partRoles.some((role) => role.shared)
    ? [
        {
          kind: 'fn',
          vis: 'pub',
          name: 'anatomy',
          params: [{ kind: 'self', ref: true }],
          ret: rBorrowed(domains),
          body: { stmts: [], tail: rBorrow(anatomyOf(self)) },
        },
        {
          kind: 'fn',
          vis: 'pub',
          name: 'with_anatomy',
          params: [
            { kind: 'self', mut: true },
            { kind: 'param', pat: rIdent('anatomy'), type: rBorrowed(domains) },
          ],
          ret: rType('Self'),
          body: {
            stmts: [assign(anatomyOf(self), rMethod(rPath('anatomy'), 'clone'))],
            tail: self,
          },
        },
      ]
    : [];
  return {
    fields: used ? [{ name: 'anatomy', type: domains }] : [],
    inits: used ? [{ name: 'anatomy', value: empty }] : [],
    same: used
      ? [
          {
            kind: 'binary' as const,
            op: '==' as const,
            left: anatomyOf(self),
            right: anatomyOf(rPath('o')),
          },
        ]
      : [],
    withdraw: used ? [assign(anatomyOf(self), empty)] : [],
    methods,
  };
}
const rBorrowed = (to: Type): Type => ({ kind: 'ref', to });

/** Statements and items one body needs for the parts it owns, joins and watches. */
export function anatomyBody(b: RustBody, mod: RustModule, inactive: Expr) {
  const { owns, joins, watches } = b.parts;
  const reach = (role: RustPartRole): Expr =>
    owns.includes(role)
      ? rCall('Some', [rMethod(rField(self, role.slot), 'clone')])
      : nearest(rField(self, 'scope'), role);
  const state = ({ role, states }: (typeof joins)[number]): Expr => ({
    kind: 'struct',
    path: { segments: role.part.split('::').map((name) => ({ name })) },
    fields: states.map(({ field, fn }) => {
      const value = b.value(fn, 'self');
      const literal = b.types.data(value.t)?.kind === 'text-literal';
      return {
        name: field,
        value: literal ? rCall('String::from', [rMethod(value.e, 'as_str')]) : b.x.own(value),
      };
    }),
  });
  const watch = (i: number, scope: Expr, own: (slot: string) => Expr): Expr => {
    const { role } = watches[i]!;
    const start = (parts: Expr) => rCall(`Self::__pui_watch_${i}`, [parts, cx]);
    return owns.includes(role)
      ? rCall('Some', [start(rBorrow(own(role.slot)))])
      : rMethod(nearest(scope, role), 'map', [closure(['parts'], start(rBorrow(rPath('parts'))))]);
  };
  return {
    fields: [
      ...owns.map((role) => ({ name: role.slot, type: partsType(role.part) })),
      ...watches.map((_, i) => ({
        name: `watch_${i}`,
        type: rType('Option', [rType('g::Subscription')]),
      })),
    ],
    mount: [
      ...owns.map(
        ({ slot }): Stmt => ({
          kind: 'let',
          pat: rIdent(slot),
          init: rMethod(cx, 'new', [closure(['_'], rCall('an::Parts::default'))]),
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
    childScope: mod.partRoles.length
      ? [
          {
            name: 'anatomy',
            value: owns.reduce<Expr>(
              (scope, { slot }) => rMethod(scope, 'with', [rBorrow(rField(self, slot))]),
              owns.length
                ? anatomyOf(rField(self, 'scope'))
                : rMethod(anatomyOf(rField(self, 'scope')), 'clone')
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
    wrap: (view: Expr): Expr =>
      joins.reduce(
        (element, join) =>
          rCall('an::part', [element, reach(join.role), rMethod(cx, 'entity_id'), state(join)]),
        view
      ),
    methods: watches.map(({ role, fn }, i): Item => {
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
                      cond: inactive,
                      then: { stmts: [stmt({ kind: 'return' })] },
                    }),
                    ...(params.length
                      ? [{ kind: 'let' as const, pat: rIdent('parts'), init: parts }]
                      : []),
                    dispatchGpuiEntry(b, fn, rPath('view'), params.length ? [rPath('parts')] : []),
                  ],
                },
              },
            },
          ]),
        },
      };
    }),
  };
}
