/** Anatomy on GPUI: a root owns one entity of parts per role and hands them down its scope, a
 * part joins the nearest one while its view is drawn, and a subscriber watches it. */
import type { Expr, Item, Literal, Stmt, Type } from '../emit/rust-ast.ts';
import { FOCUS_SELF, PART_TARGET, partsType, type RustPartRole } from '../emit/rust-anatomy.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rStr, rType } from '../emit/rust-data.ts';
import type { RustBody, RustModule } from '../emit/rust-local.ts';
import { capabilityOf, type CapabilityMetaByKind, type DataType, type ValueType } from '../ir.ts';
import type { PartRelation } from '../middle.ts';
import { GPUI_PART_COMMANDS } from '../targets/gpui-capabilities.ts';
import {
  dispatchGpuiEntry,
  gpuiClosure as closure,
  gpuiCx as cx,
  gpuiCxType as cxType,
  gpuiStmt as stmt,
} from './gpui-bindings.ts';

type ScrollChrome = NonNullable<CapabilityMetaByKind['scroll']['chrome']>;
export type OverlayRegions = NonNullable<CapabilityMetaByKind['overlay']['regions']>;
const self = rPath('self');
const sharedOf = (scope: Expr) => rField(scope, 'shared');
const nearest = (scope: Expr, role: RustPartRole): Expr => ({
  kind: 'method',
  on: sharedOf(scope),
  name: 'get',
  args: [],
  generics: [rType('an::Parts', [rType(role.part)])],
});
const assign = (left: Expr, right: Expr): Stmt => stmt({ kind: 'binary', op: '=', left, right });

const targetOf = (role: RustPartRole) => role.slot.replace('parts', 'target');
const receiverOf = (role: RustPartRole) => role.slot.replace('parts', '__pui_receive');
const rBorrowed = (to: Type): Type => ({ kind: 'ref', to });

const replyOf = (b: RustBody, fn: string) => ({
  index: b.entry(fn).index,
  param: b.body.behaviors.find(({ binding }) => binding.id === fn)!.params[0]!.type,
});

/** One case of a tagged type, whose payload has at most one field. */
export function taggedCase(b: RustBody, type: ValueType, tag: string, value?: Expr): Expr {
  const { cases } = b.types.data(type) as Extract<DataType, { kind: 'tagged' }>;
  const which = cases.findIndex((c) => c.tag === tag);
  const at = b.types.index(cases[which]!.payload);
  return rCall(`${b.types.names[b.types.index(type)]}::Case${which}`, [
    {
      kind: 'struct',
      path: { segments: [{ name: b.types.names[at]! }] },
      fields: value ? [{ name: b.types.members[at]![0]!, value }] : [],
    },
  ]);
}

/** Statements and items one body needs for the parts it owns, joins and watches. */
export function anatomyBody(
  b: RustBody,
  mod: RustModule,
  inactive: (owner: Expr) => Expr,
  focusBlocks: readonly string[]
) {
  const { owns, joins, watches } = b.parts;
  const reach = (role: RustPartRole): Expr =>
    owns.includes(role)
      ? rCall('Some', [rMethod(rField(self, role.slot), 'clone')])
      : nearest(rField(self, 'scope'), role);
  const state = ({ role, states }: (typeof joins)[number]): Expr => ({
    kind: 'struct',
    path: { segments: role.part.split('::').map((name) => ({ name })) },
    fields: [
      ...states.map(({ field, type, fn }) => ({
        name: field,
        value: b.x.own(b.value(fn, 'self'), type),
      })),
      ...(role.commands
        ? [{ name: PART_TARGET, value: rMethod(rField(self, targetOf(role)), 'clone') }]
        : []),
    ],
  });
  const commanded = joins.flatMap(({ role, actions }) =>
    role.commands ? [{ role, actions, commands: role.commands }] : []
  );
  const commands = [...b.info.behaviors.values()].some(({ capOps }) =>
    [...GPUI_PART_COMMANDS].some((op) => capOps.has(op))
  );
  const leave: Stmt = stmt({ kind: 'return' });
  /** Runs one command, unless the part retired or has no drawn place under a root any more. */
  const receive = ({ role, actions, commands }: (typeof commanded)[number]): Item => ({
    kind: 'fn',
    name: receiverOf(role),
    params: [
      { kind: 'self', ref: true, mut: true },
      { kind: 'param', pat: rIdent('command'), type: rType(commands.type) },
      { kind: 'param', pat: rIdent('cx'), type: cxType },
    ],
    body: {
      stmts: [
        stmt({ kind: 'if', cond: inactive(self), then: { stmts: [leave] } }),
        { kind: 'let', pat: rIdent('part'), init: rMethod(cx, 'entity_id') },
        owns.includes(role)
          ? { kind: 'let', pat: rIdent('parts'), init: rMethod(rField(self, role.slot), 'clone') }
          : {
              kind: 'let',
              pat: {
                kind: 'tupleStruct',
                path: { segments: [{ name: 'Some' }] },
                items: [rIdent('parts')],
              },
              init: reach(role),
              else: { stmts: [leave] },
            },
        stmt({
          kind: 'if',
          cond: {
            kind: 'unary',
            op: '!',
            expr: rMethod(rMethod(rPath('parts'), 'read', [cx]), 'holds', [rPath('part')]),
          },
          then: { stmts: [leave] },
        }),
        stmt({
          kind: 'match',
          on: rPath('command'),
          arms: [
            ...actions.map(({ variant, params, result, fn, synchronous }) => {
              const path = {
                segments: `${commands.type}::${variant}`.split('::').map((name) => ({ name })),
              };
              const names = params.map((_, i) => `arg_${i}`);
              if (result) names.push('reply');
              return {
                pat: names.length
                  ? { kind: 'tupleStruct' as const, path, items: names.map((name) => rIdent(name)) }
                  : { kind: 'path' as const, path },
                body: {
                  kind: 'block' as const,
                  block: {
                    stmts: [
                      result
                        ? stmt(
                            rMethod(self, `__pui_submit_value_${b.entry(fn).index}`, [
                              cx,
                              ...names.map(rPath),
                            ])
                          )
                        : dispatchGpuiEntry(
                            b,
                            fn,
                            self,
                            names.map(rPath),
                            synchronous ? 'synchronous' : 'command'
                          ),
                    ],
                  },
                },
              };
            }),
            ...(commands.focusSelf
              ? [
                  {
                    pat: {
                      kind: 'path' as const,
                      path: {
                        segments: `${commands.type}::${FOCUS_SELF}`
                          .split('::')
                          .map((name) => ({ name })),
                      },
                    },
                    body: {
                      kind: 'block' as const,
                      block: {
                        stmts: [
                          ...focusBlocks.map((block) =>
                            stmt({
                              kind: 'if',
                              cond: b.value(block, 'self').e,
                              then: { stmts: [leave] },
                            })
                          ),
                          stmt(
                            rCall('an::focus', [
                              rBorrow(rPath('parts')),
                              rPath('part'),
                              rBorrow(rField(self, 'focus_handle')),
                              cx,
                            ])
                          ),
                        ],
                      },
                    },
                  },
                ]
              : []),
          ],
        }),
      ],
    },
  });
  /** Runs the action that takes the answer of a request. */
  const answered = (fn: string): Item => {
    const { index, param } = replyOf(b, fn);
    const { cases } = b.types.data(param) as Extract<DataType, { kind: 'tagged' }>;
    const answer = (tag: string, value?: Expr) => taggedCase(b, param, tag, value);
    const { payload } = cases.find((c) => c.tag === 'ok')!;
    const arm = (name: string) => ({
      kind: 'path' as const,
      path: { segments: [{ name: 'an' }, { name: 'Answer' }, { name }] },
    });
    return {
      kind: 'fn',
      name: `__pui_reply_${index}`,
      params: [
        { kind: 'self', ref: true, mut: true },
        {
          kind: 'param',
          pat: rIdent('answer'),
          type: rType('an::Answer', [b.types.type(b.types.record(payload).fields[0]!.type)]),
        },
        { kind: 'param', pat: rIdent('cx'), type: cxType },
      ],
      body: {
        stmts: [
          {
            kind: 'let',
            pat: rIdent('answer'),
            init: {
              kind: 'match',
              on: rPath('answer'),
              arms: [
                {
                  pat: { kind: 'tupleStruct', path: arm('Ok').path, items: [rIdent('value')] },
                  body: answer('ok', rPath('value')),
                },
                { pat: arm('Invalid'), body: answer('invalid') },
                { pat: arm('Cancelled'), body: answer('cancelled') },
              ],
            },
          },
          dispatchGpuiEntry(b, fn, self, [rPath('answer')]),
        ],
      },
    };
  };
  const replies = [
    ...new Set([...b.info.behaviors.values()].flatMap((facts) => [...facts.replies])),
  ];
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
    args: [reach(roleOf(family, role)), keyOf(partKey), cx],
  });
  const sources = (...keys: string[]): Expr => ({
    kind: 'macro',
    path: { segments: [{ name: 'vec' }] },
    args: keys.flatMap((key) =>
      b.info.partRelations.filter((relation) => relation.key === key).map(source)
    ),
    brackets: true,
  });
  /** The view as a part of its families, named by other parts of them. */
  const wrap = (view: Expr): Expr => {
    const tree = rBorrow(rField(self, 'tree'));
    const text = rBorrow(rPath('part_text'));
    const part = accessibleParts.reduce(
      (element, { role, key }) => rCall('ap::part', [element, reach(role), keyOf(key), text, cx]),
      view
    );
    const related = b.info.partRelations.length
      ? rCall('ap::related', [part, sources('labelledBy'), sources('describedBy', 'errorMessage')])
      : part;
    const joined = joins.reduce(
      (element, join) =>
        rCall('an::part', [element, reach(join.role), rMethod(cx, 'entity_id'), state(join)]),
      related
    );
    return owns.length ? rCall('an::root', [joined, tree]) : joined;
  };
  const pair = b.info.controlLabel?.pair;
  const pairRole = pair && roleOf(pair.family, pair.labelRole);
  return {
    /** The label association that a family makes, found while the view is mounted. */
    labelPair: pairRole && {
      name: 'control_label',
      value: rCall('p::control_label::ControlLabel::of_family', [
        owns.includes(pairRole)
          ? rCall('Some', [rBorrow(rPath(pairRole.slot))])
          : rMethod(nearest(rPath('scope'), pairRole), 'as_ref', []),
        rStr(pair.targetRole),
        cx,
      ]),
    },
    /** The parts that the travel of an axis goes along, as far as this body stands among them. */
    travel: ({ family, travelRole }: { family: string; travelRole?: string }): Expr | undefined =>
      travelRole === undefined ? undefined : reach(roleOf(family, travelRole)),
    /** The parts whose first member an axis moves and measures, where that is not this part. */
    geometry: (family: string, role: string): Expr | undefined => reach(roleOf(family, role)),
    /** The parts of one role, as far as this body stands among them. */
    parts: (family: string, role: string): Expr => reach(roleOf(family, role)),
    /** The parts whose first member is the anchor of an overlay. */
    anchor: ({ family, trigger, anchor = trigger }: OverlayRegions): Expr | undefined =>
      anchor === undefined ? undefined : reach(roleOf(family, anchor)),
    /** A scrolling `view` with the scrollbars that its family draws. */
    chrome: (
      view: Expr,
      surface: Expr,
      { family, scrollbarRole, thumbRole, orientationExpose }: ScrollChrome,
      shown: boolean
    ): Expr => {
      const track = roleOf(family, scrollbarRole);
      const { field } = track.states.find(({ name }) => name === orientationExpose)!;
      return rCall('p::scroll_chrome::with_chrome', [
        view,
        surface,
        reach(track),
        reach(roleOf(family, thumbRole)),
        closure(['part'], {
          kind: 'binary',
          op: '==',
          left: rField(rPath('part'), field),
          right: rStr('horizontal'),
        }),
        { kind: 'bool', value: shown },
        rMethod(cx, 'entity_id'),
        cx,
      ]);
    },
    /** The parts that belong to an overlay: a press on them is not outside. */
    regions: ({ family, trigger, anchor }: OverlayRegions): Expr[] =>
      [...new Set([trigger, anchor])].flatMap((role) =>
        role === undefined ? [] : (reach(roleOf(family, role)) ?? [])
      ),
    fields: [
      ...(waits ? [{ name: 'after_frame', type: rType('an::AfterFrame') }] : []),
      ...(owns.length ? [{ name: 'tree', type: rType('an::Tree') }] : []),
      ...owns.map((role) => ({ name: role.slot, type: partsType(role.part) })),
      ...commanded.map(({ role, commands }) => ({
        name: targetOf(role),
        type: rType('an::Target', [rType(commands.type)]),
      })),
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
      ...commanded.map(
        ({ role }): Stmt => ({
          kind: 'let',
          pat: rIdent(targetOf(role)),
          init: rCall('an::Target::new', [cx, rPath(`Self::${receiverOf(role)}`)]),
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
      ...commanded.map(({ role }) => ({ name: targetOf(role) })),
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
    childShared:
      mod.partRoles.length || mod.shared.keys.size
        ? b.provides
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
            )
        : undefined,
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
      ...commanded.map(receive),
      ...(commands
        ? [
            {
              kind: 'fn' as const,
              name: '__pui_live',
              params: [{ kind: 'self' as const, ref: true }],
              ret: rType('bool'),
              body: {
                stmts: [],
                tail: { kind: 'unary' as const, op: '!' as const, expr: inactive(self) },
              },
            },
          ]
        : []),
      ...replies.map(answered),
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
