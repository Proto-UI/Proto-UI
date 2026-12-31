/**
 * Serialized publication queue (`<N>Command`, `__pui_submit`, `__pui_resume`, `__pui_run`),
 * private entry methods (`__pui_action_*`, `__pui_value_*`, `__pui_submit_value_*`),
 * and owned async task segment methods for GPUI.
 */
import { viewNodes } from '../../ir.ts';
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Type,
} from '../../emit/rust-ast.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rType } from '../../emit/rust-data.ts';
import { gpuiValueRun } from '../gpui-bindings.ts';
import type { GpuiComponentContext } from './component-context.ts';
import {
  assign,
  cx,
  cxType,
  fn,
  outcome,
  param,
  provType,
  queueField,
  returnStmt,
  selfPath,
  selfRef,
  stmt,
} from './rust-ast-helpers.ts';

/** Command enum item and `__pui_submit`/`__pui_resume`/`__pui_run` methods when serialized. */
export function buildQueueItemsAndMethods(
  ctx: GpuiComponentContext,
  changed: Expr | undefined
): { commandItems: Item[]; queueMethods: Item[] } {
  const {
    b,
    body,
    N,
    ty,
    scoped,
    keyed,
    cleanup,
    command,
    rawPropsName,
    publishing,
    mark,
    retiredGuard,
    boundProvider,
    accept,
  } = ctx;

  const cmd = rPath('cmd'),
    q = queueField(selfPath);
  const run = rMethod(selfPath, '__pui_run', [cmd, cx]);
  // An unmounted hook has its own command unless something also dispatches it as an action.
  const dispatched = new Set(
    [
      ...b.actions,
      ...b.created,
      ...b.mounted,
      ...b.updated,
      ...(body.observers ?? []).map((o) => b.entry(o.fn)),
      ...(body.connections ?? []).map((c) => b.entry(c.fn)),
      ...body.capabilities.flatMap((c) => (c.callback ? [b.entry(c.callback)] : [])),
      ...[...viewNodes(body.view)].flatMap((n) =>
        n.kind === 'element' && n.activate ? [b.entry(n.activate)] : []
      ),
    ].map((e) => e.index)
  );
  const hooks = [...new Set(b.unmounted.map((e) => e.index))];
  const commandEntries = b.entries.filter(
    (e) => dispatched.has(e.index) || !hooks.includes(e.index)
  );
  // Another part asks for the action and takes no value, so only a failure is left to report.
  const asked = new Set(
    b.parts.joins.flatMap(({ actions }) =>
      actions.flatMap(({ fn, result }) => (result ? [] : [fn]))
    )
  );
  const called = [...new Set([...asked].map((id) => b.entry(id)))].filter((e) => e.type !== 'unit');
  const tuple = (...types: Type[]) => ({
    kind: 'tuple' as const,
    fields: types.map((type) => ({ type })),
  });
  const commandItems: Item[] = [
    {
      kind: 'enum',
      name: `${N}Command`,
      variants: [
        scoped
          ? {
              name: 'Sync',
              fields: tuple(
                rType('Option', [rType('ContextScope')]),
                rType('Option', [rType(`${N}Props`)])
              ),
            }
          : { name: 'Props', fields: tuple(rType(`${N}Props`)) },
        ...(keyed ? [{ name: 'Scope', fields: tuple(rType('ContextScope')) }] : []),
        ...b.contexts.map((k) => ({ name: `Provider${k}`, fields: tuple(provType(k)) })),
        ...hooks.map((i) => ({ name: `Unmounted${i}`, fields: { kind: 'unit' as const } })),
        ...commandEntries.map((e) => ({
          name: `${e.type === 'unit' ? 'Action' : 'Value'}${e.index}`,
          fields:
            e.params.length || e.type !== 'unit'
              ? {
                  kind: 'tuple' as const,
                  fields: [
                    ...e.params.map((p) => ({ type: (p as { type: Type }).type })),
                    ...(e.type === 'unit' ? [] : [{ type: rType('p::ValueReply', [ty(e.type)]) }]),
                  ],
                }
              : { kind: 'unit' as const },
        })),
        ...called.map((e) => ({
          name: `Called${e.index}`,
          fields: e.params.length
            ? tuple(...e.params.map((p) => (p as { type: Type }).type))
            : { kind: 'unit' as const },
        })),
      ],
    },
  ];
  const binders = (e: { params: Param[] }, ...extra: string[]) => [
    ...e.params.map((_, j) => rIdent(`arg_${j}`)),
    ...extra.map((n) => rIdent(n)),
  ];
  const pattern = (name: string, items: ReturnType<typeof binders>) =>
    items.length
      ? { kind: 'tupleStruct' as const, path: path(`${N}Command::${name}`), items }
      : { kind: 'path' as const, path: path(`${N}Command::${name}`) };

  const queueMethods: Item[] = [
    fn('__pui_submit', [selfRef(true), param('cmd', command), param('cx', cxType)], outcome, {
      stmts: [
        ...(scoped ? [retiredGuard(rPath('ActionOutcome::Disposed'))] : []),
        stmt({
          kind: 'if',
          cond: publishing(selfPath),
          then: {
            stmts: [
              stmt(rMethod(q, 'push_back', [cmd])),
              stmt({ kind: 'return', value: rPath('ActionOutcome::Queued') }),
            ],
          },
        }),
      ],
      tail: run,
    }),
    fn('__pui_resume', [selfRef(true), param('cx', cxType)], undefined, {
      stmts: [
        ...(scoped ? [retiredGuard(undefined, true)] : []),
        assign(publishing(selfPath), { kind: 'bool', value: false }),
        stmt({
          kind: 'while',
          cond: { kind: 'unary', op: '!', expr: publishing(selfPath) },
          body: {
            stmts: [
              {
                kind: 'let',
                pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('cmd')] },
                init: rMethod(q, 'pop_front'),
                else: { stmts: [stmt({ kind: 'break' })] },
              },
              b.mayFail
                ? stmt({
                    kind: 'if',
                    cond: {
                      kind: 'let',
                      pat: {
                        kind: 'tupleStruct',
                        path: path('ActionOutcome::Failed'),
                        items: [rIdent('f')],
                      },
                      expr: run,
                    },
                    then: {
                      stmts: [stmt(rMethod(cx, 'emit', [rPath('f')])), mark(selfPath, false)],
                    },
                  })
                : stmt(run),
            ],
          },
        }),
        ...(scoped && cleanup
          ? [
              stmt({
                kind: 'if',
                cond: {
                  kind: 'binary',
                  op: '&&',
                  left: { kind: 'unary', op: '!', expr: publishing(selfPath) },
                  right: rMethod(q, 'is_empty'),
                },
                then: { stmts: [stmt(rMethod(selfPath, '__pui_finish_cleanup', [cx]))] },
              }),
            ]
          : []),
      ],
    }),
    fn('__pui_run', [selfRef(true), param('cmd', command), param('cx', cxType)], outcome, {
      stmts: [],
      tail: {
        kind: 'match',
        on: cmd,
        arms: [
          scoped
            ? {
                pat: pattern('Sync', [rIdent('s'), rIdent('p')]),
                body: {
                  kind: 'block',
                  block: {
                    stmts: [
                      stmt(
                        rMethod(selfPath, '__pui_sync', [
                          rMethod(rPath('s'), 'as_ref'),
                          rPath('p'),
                          cx,
                        ])
                      ),
                    ],
                    tail: rPath('ActionOutcome::Committed'),
                  },
                },
              }
            : {
                pat: pattern('Props', [rIdent(rawPropsName)]),
                body: {
                  kind: 'block',
                  block: { stmts: accept(true, changed), tail: rPath('ActionOutcome::Committed') },
                },
              },
          ...(keyed
            ? [
                {
                  pat: pattern('Scope', [rIdent('scope')]),
                  body: {
                    kind: 'block' as const,
                    block: {
                      stmts: [stmt(rMethod(selfPath, '__pui_rebind', [rPath('scope'), cx]))],
                      tail: rPath('ActionOutcome::Committed'),
                    },
                  },
                },
              ]
            : []),
          ...b.contexts.map((k) => ({
            pat: pattern(`Provider${k}`, [rIdent('provider')]),
            body: {
              kind: 'block' as const,
              block: {
                stmts: [
                  stmt({
                    kind: 'if',
                    cond: {
                      kind: 'binary',
                      op: '==',
                      left: boundProvider(selfPath, k),
                      right: rCall('Some', [rBorrow(rPath('provider'))]),
                    },
                    then: {
                      stmts: [
                        stmt(
                          scoped
                            ? rMethod(selfPath, '__pui_sync', [rPath('None'), rPath('None'), cx])
                            : rMethod(selfPath, '__pui_publish', [cx])
                        ),
                      ],
                    },
                  }),
                ],
                tail: rPath('ActionOutcome::Committed'),
              },
            },
          })),
          ...hooks.map((i) => ({
            pat: pattern(`Unmounted${i}`, []),
            body: rMethod(selfPath, `__pui_action_${i}`, [cx]),
          })),
          ...commandEntries.map((e) =>
            e.type === 'unit'
              ? {
                  pat: pattern(`Action${e.index}`, binders(e)),
                  body: rMethod(selfPath, `__pui_action_${e.index}`, [cx, ...e.args]),
                }
              : {
                  pat: pattern(`Value${e.index}`, binders(e, 'reply')),
                  body: {
                    kind: 'block' as const,
                    block: {
                      stmts: [
                        stmt(
                          rMethod(rPath('reply'), 'complete', [
                            rMethod(selfPath, `__pui_value_${e.index}`, [cx, ...e.args]),
                          ])
                        ),
                      ],
                      tail: rPath('ActionOutcome::Committed'),
                    },
                  },
                }
          ),
          ...called.map((e) => ({
            pat: pattern(`Called${e.index}`, binders(e)),
            body: gpuiValueRun(rMethod(selfPath, `__pui_value_${e.index}`, [cx, ...e.args])),
          })),
        ],
      },
    }),
  ];

  return { commandItems, queueMethods };
}

/** Private entry methods (`__pui_action_*`, `__pui_value_*`, `__pui_submit_value_*`). */
export function buildEntryMethods(ctx: GpuiComponentContext): Item[] {
  const { b, ty, scoped, queued, variant, entryArgs, publishing, retiredGuard } = ctx;
  const methods: Item[] = [];
  for (const a of b.entries) {
    const ps = [selfRef(true), param('cx', cxType), ...a.params];
    if (a.type === 'unit') {
      const entryBody: Block = scoped
        ? {
            stmts: [retiredGuard(rPath('ActionOutcome::Disposed'), true), ...a.body.stmts],
            tail: a.body.tail,
          }
        : a.body;
      methods.push(fn(`__pui_action_${a.index}`, ps, outcome, entryBody));
      continue;
    }
    const completion = rType('p::ValueCompletion', [ty(a.type)]);
    const valueBody: Block = scoped
      ? {
          stmts: [retiredGuard(rPath('p::ValueCompletion::Disposed')), ...a.body.stmts],
          tail: a.body.tail,
        }
      : a.body;
    methods.push(
      fn(`__pui_value_${a.index}`, ps, completion, valueBody),
      fn(
        `__pui_submit_value_${a.index}`,
        [...ps, param('reply', rType('p::ValueReply', [ty(a.type)]))],
        undefined,
        {
          stmts: [
            ...(scoped
              ? [
                  stmt({
                    kind: 'if',
                    cond: rField(selfPath, 'retired'),
                    then: {
                      stmts: [
                        stmt(
                          rMethod(rPath('reply'), 'complete', [
                            rPath('p::ValueCompletion::Disposed'),
                          ])
                        ),
                        returnStmt(),
                      ],
                    },
                  }),
                ]
              : []),
            ...(queued
              ? [
                  stmt({
                    kind: 'if',
                    cond: publishing(selfPath),
                    then: {
                      stmts: [
                        stmt(
                          rMethod(queueField(selfPath), 'push_back', [
                            variant(`Value${a.index}`, entryArgs(a, rPath('reply'))),
                          ])
                        ),
                        returnStmt(),
                      ],
                    },
                  }),
                ]
              : []),
            stmt(
              rMethod(rPath('reply'), 'complete', [
                rMethod(selfPath, `__pui_value_${a.index}`, [cx, ...a.args]),
              ])
            ),
          ],
        }
      )
    );
  }
  return methods;
}

/** Owned async task segment methods generated for each task segment. */
export function buildTaskSegmentMethods(ctx: GpuiComponentContext): Item[] {
  const { b, ty } = ctx;
  const methods: Item[] = [];
  for (const t of b.tasks) {
    const ret = rType('Result', [
      rType('ot::TaskStep', [rType('Self'), ty(t.retType), rType('p::SegmentFailure')]),
      rType('p::SegmentFailure'),
    ]);
    for (const seg of t.segments) {
      const params: Param[] = [
        selfRef(true),
        param('cx', cxType),
        ...seg.captures.map(
          (cap, i): Param => ({
            kind: 'param',
            pat: rIdent(`cap_${i}`, cap.kind === 'slot'),
            type:
              cap.kind === 'local'
                ? ty(cap.type)
                : rType('Option', [{ kind: 'tuple', items: cap.operands.map(ty) }]),
          })
        ),
        ...(seg.awaited ? [param(seg.awaited.name, ty(seg.awaited.type))] : []),
        ...(seg.carryState
          ? t.writtenFields.map((w) => param(`write_${w.index}`, rType('Option', [ty(w.type)])))
          : []),
      ];
      methods.push(fn(seg.name, params, ret, seg.body));
    }
  }
  return methods;
}
