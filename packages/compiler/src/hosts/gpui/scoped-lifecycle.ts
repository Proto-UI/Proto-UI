/**
 * Scoped component mount, release, cleanup/retire, capture setters, `child_scope`, and `rebind`
 * methods for GPUI.
 */
import type { SourceSpan } from '../../ir.ts';
import { path, type Expr, type Item, type Stmt } from '../../emit/rust-ast.ts';
import {
  rBool,
  rBorrow,
  rCall,
  rField,
  rIdent,
  rMethod,
  rPath,
  rType,
} from '../../emit/rust-data.ts';
import {
  captureInits,
  gpuiAxisInitStmts,
  gpuiClosure as closure,
  gpuiGeometryInitStmts,
  gpuiHostFields,
  gpuiReportFailure as report,
  gpuiScrollInitStmts,
  gpuiTextControlInitStmts,
} from '../gpui-bindings.ts';
import { controlLabelInit } from '../gpui-control-label.ts';
import type { GpuiComponentContext } from './component-context.ts';
import {
  appType,
  assign,
  cx,
  cxRefType,
  cxType,
  fn,
  missingCtx,
  mutBorrow,
  param,
  pubFn,
  queueField,
  returnStmt,
  scopeRef,
  selfPath,
  selfRef,
  somePat,
  stmt,
  tuplePat,
  typedClosure,
} from './rust-ast-helpers.ts';
import { missingKey, scopeProvider } from './scope-and-keys.ts';

/**
 * First half of scoped entity methods: release observer, release, unmounted/retire cleanup,
 * `mount`, `__pui_mount`, capture setters, `child_scope`, and `rebind`.
 */
export function buildScopedLifecycleMethods(ctx: GpuiComponentContext): Item[] {
  const {
    b,
    mod,
    body,
    N,
    x,
    queued,
    cleanup,
    leased,
    hasGeometry,
    hasAxis,
    hasTextControl,
    hasScroll,
    sites,
    captures,
    caps,
    rawPropsName,
    anatomy,
    createdNow,
    variant,
    publishing,
    idle,
    enqueue,
    mark,
    releaseCaptures,
    captureSetters,
    inactive,
    active,
    retiredGuard,
    resolvePropsInit,
    keyValue,
  } = ctx;

  const obsRel =
    sites.length > 0 ||
    mod.unitStyled ||
    b.tasks.length > 0 ||
    cleanup ||
    hasGeometry ||
    hasAxis ||
    hasTextControl ||
    hasScroll ||
    Boolean(caps.media);

  const preflight = (span: SourceSpan | undefined): Stmt[] => [
    ...b.requirements.map((req) =>
      stmt({
        kind: 'if',
        cond: rMethod(scopeProvider(rPath('scope'), req.index), 'is_none'),
        then: {
          stmts: [
            returnStmt(
              rCall('Err', [
                {
                  kind: 'struct',
                  path: path('MissingContext'),
                  fields: [
                    { name: 'key', value: missingKey(req, mod, x.text(req.key)) },
                    { name: 'file', value: x.text(req.source.file) },
                    { name: 'start', value: { kind: 'int', value: req.source.start } },
                    { name: 'end', value: { kind: 'int', value: req.source.end } },
                  ],
                },
              ])
            ),
          ],
        },
      })
    ),
    ...(span
      ? [
          stmt({
            kind: 'if',
            cond: rMethod(rField(rPath('scope'), 'resolve_token'), 'is_none'),
            then: {
              stmts: [
                returnStmt(
                  rCall('Err', [
                    {
                      kind: 'struct',
                      path: path('MissingContext'),
                      fields: [
                        { name: 'key', value: rPath('MissingContext::GPUI_STYLE_RESOLVER') },
                        { name: 'file', value: x.text(span.file) },
                        { name: 'start', value: { kind: 'int', value: span.start } },
                        { name: 'end', value: { kind: 'int', value: span.end } },
                      ],
                    },
                  ])
                ),
              ],
            },
          }),
        ]
      : []),
  ];

  const app = rPath('app');
  const releaseStmts: Stmt[] = [
    stmt({
      kind: 'if',
      cond: rCall('::core::mem::replace', [mutBorrow(rField(selfPath, 'retired')), rBool(true)]),
      then: { stmts: [returnStmt()] },
    }),
    ...(queued ? [stmt(rMethod(rField(selfPath, 'publication'), 'retire', [app]))] : []),
    ...(hasGeometry ? [stmt(rMethod(rField(selfPath, 'view_geometry'), 'dispose'))] : []),
    ...(hasAxis ? [stmt(rMethod(rField(selfPath, 'view_axis'), 'dispose'))] : []),
    ...(hasTextControl ? [stmt(rMethod(rField(selfPath, 'text_control'), 'dispose'))] : []),
    ...(hasScroll ? [stmt(rMethod(rField(selfPath, 'scroll'), 'dispose'))] : []),
    ...(caps.media ? [stmt(rMethod(rField(selfPath, 'media'), 'dispose', [app]))] : []),
    ...b.tasks.map((t) =>
      stmt(rMethod(rField(selfPath, `owned_task_${t.index}`), 'retire', [app]))
    ),
    ...b.contexts.map((k) =>
      b.optionalContexts.has(k)
        ? stmt({
            kind: 'if',
            cond: {
              kind: 'let',
              pat: somePat(rIdent('c')),
              expr: mutBorrow(rField(selfPath, `context_${k}`)),
            },
            then: { stmts: [stmt(rMethod(rPath('c'), 'retire'))] },
          })
        : stmt(rMethod(rField(selfPath, `context_${k}`), 'retire'))
    ),
    ...anatomy.release,
    ...b.provides.map((pr) => stmt(rMethod(rField(selfPath, `provider_${pr.key}`), 'take'))),
    ...sites.map((_, si) =>
      stmt({
        kind: 'if',
        cond: {
          kind: 'let',
          pat: somePat(tuplePat({ kind: 'wild' }, rIdent('ch'))),
          expr: rMethod(rField(selfPath, `child_${si}`), 'take'),
        },
        then: {
          stmts: [
            stmt(
              rMethod(rPath('ch'), 'update', [
                app,
                closure(['o', 'c'], rMethod(rPath('o'), '__pui_retire', [rPath('c')])),
              ])
            ),
          ],
        },
      })
    ),
    stmt(rMethod(rField(selfPath, 'scope'), 'withdraw', [app])),
    ...releaseCaptures(app),
  ];

  const mountClosure: Expr = {
    kind: 'closure',
    params: [{ pat: rIdent('cx') }],
    body: {
      kind: 'block',
      block: {
        stmts: [
          ...resolvePropsInit(rPath('None')),
          ...b.contexts.map(
            (k): Stmt => ({
              kind: 'let',
              pat: rIdent(`context_${k}`),
              init: b.optionalContexts.has(k)
                ? rMethod(rMethod(scopeProvider(rPath('scope'), k), 'as_ref'), 'map', [
                    closure(['p'], rCall(`Self::__pui_bind_${k}`, [rPath('p'), cx])),
                  ])
                : rCall(`Self::__pui_bind_${k}`, [
                    rMethod(rMethod(scopeProvider(rPath('scope'), k), 'as_ref'), 'expect', [
                      x.text('Context'),
                    ]),
                    cx,
                  ]),
            })
          ),
          ...b.fieldInits(),
          ...b.observerInits(),
          ...gpuiGeometryInitStmts(b, caps),
          ...gpuiAxisInitStmts(b, caps),
          ...gpuiTextControlInitStmts(b, caps),
          ...gpuiScrollInitStmts(b, caps),
          ...b.provides.map(
            (pr): Stmt => ({
              kind: 'let',
              pat: rIdent(`provider_${pr.key}`),
              init: {
                kind: 'block',
                block: {
                  stmts: [
                    {
                      kind: 'let',
                      pat: rIdent('value'),
                      init: x.own(b.value(pr.fn, 'new'), keyValue(pr.key)),
                    },
                  ],
                  tail: rMethod(cx, 'new', [
                    closure(
                      ['_'],
                      rMethod(rPath(`__PuiContextKey${pr.key}::KEY`), 'provider', [rPath('value')])
                    ),
                  ]),
                },
              },
            })
          ),
          ...anatomy.mount,
          ...(obsRel ? [stmt(rCall('Self::__pui_observe_release', [cx]))] : []),
          {
            kind: 'let',
            pat: rIdent('owner', sites.length > 0),
            init: {
              kind: 'struct',
              path: path('Self'),
              fields: [
                { name: 'props' },
                ...captureInits(captures),
                ...body.fields.map((_, i) => ({ name: `field_${i}` })),
                ...b.observerFields.map(({ name }) => ({ name })),
                ...(queued
                  ? [{ name: 'publication', value: rCall('p::PublicationQueue::new') }]
                  : []),
                ...(leased
                  ? [{ name: 'view_epoch', value: rCall('p::view_epoch::ViewEpoch::default') }]
                  : []),
                ...(cleanup
                  ? [
                      { name: 'ending', value: rBool(false) },
                      { name: 'cleanup_pending', value: { kind: 'int' as const, value: 0 } },
                      { name: 'cleanup_owner', value: rPath('None') },
                    ]
                  : []),
                ...gpuiHostFields(caps).map(({ name, value }) => ({ name, value })),
                ...(caps.controlLabel ? [anatomy.labelPair ?? controlLabelInit] : []),
                ...(hasGeometry ? [{ name: 'view_geometry' }] : []),
                ...(hasAxis ? [{ name: 'view_axis' }] : []),
                ...(hasTextControl ? [{ name: 'text_control' }] : []),
                ...(hasScroll ? [{ name: 'scroll' }] : []),
                { name: 'scope', value: rMethod(rPath('scope'), 'clone') },
                { name: 'retired', value: rBool(false) },
                ...b.contexts.map((k) => ({ name: `context_${k}` })),
                ...b.provides.map((pr) => ({
                  name: `provider_${pr.key}`,
                  value: rCall('Some', [rPath(`provider_${pr.key}`)]),
                })),
                ...anatomy.inits,
                ...b.tasks.map((t) => ({
                  name: `owned_task_${t.index}`,
                  value: rCall('ot::OwnedTaskGroup::new', [
                    cx,
                    rPath(
                      `ot::TaskPolicy::${t.policy === 'latest' ? 'Latest' : t.policy === 'serial' ? 'Serial' : 'Parallel'}`
                    ),
                  ]),
                })),
                ...sites.map((_, si) => ({ name: `child_${si}`, value: rPath('None') })),
              ],
            },
          },
          ...(sites.length > 0 ? [stmt(rMethod(rPath('owner'), '__pui_children', [cx]))] : []),
          ...(createdNow.length > 0
            ? [
                { kind: 'let' as const, pat: rIdent('weak'), init: rMethod(cx, 'weak_entity') },
                stmt(
                  rMethod(cx, 'defer', [
                    {
                      kind: 'closure',
                      move: true,
                      params: [{ pat: rIdent('a') }],
                      body: {
                        kind: 'if',
                        cond: {
                          kind: 'let',
                          pat: somePat(rIdent('o')),
                          expr: rMethod(rPath('weak'), 'upgrade'),
                        },
                        then: {
                          stmts: [
                            stmt(
                              rMethod(rPath('o'), 'update', [
                                rPath('a'),
                                typedClosure('o', {
                                  kind: 'block',
                                  block: {
                                    stmts: createdNow.map((e) => {
                                      const v = rPath('__pui_v'),
                                        c = rPath('__pui_c');
                                      const run = queued
                                        ? enqueue(v, variant(`Action${e.index}`, []), c)
                                        : rMethod(v, `__pui_action_${e.index}`, [c]);
                                      const call = rCall('p::dispatch_action', [
                                        {
                                          kind: 'binary',
                                          op: '&&',
                                          left: active(rPath('o')),
                                          right: idle(rPath('o')),
                                        },
                                        rPath('o'),
                                        cx,
                                        closure(['__pui_v', '__pui_c'], run, true),
                                        report(e.mayFail),
                                      ]);
                                      return e.mayFail
                                        ? stmt({
                                            kind: 'if',
                                            cond: {
                                              kind: 'let',
                                              pat: {
                                                kind: 'tupleStruct',
                                                path: path('ActionOutcome::Failed'),
                                                items: [rIdent('f')],
                                              },
                                              expr: call,
                                            },
                                            then: {
                                              stmts: [
                                                stmt(rMethod(cx, 'emit', [rPath('f')])),
                                                ...(queued ? [mark(rPath('o'), false)] : []),
                                              ],
                                            },
                                          })
                                        : stmt(call);
                                    }),
                                  },
                                }),
                              ])
                            ),
                          ],
                        },
                      },
                    },
                  ])
                ),
              ]
            : []),
        ],
        tail: rPath('owner'),
      },
    },
  };

  const ownSlots = b.provides.map(
    (pr): Stmt =>
      assign(
        scopeProvider(rPath('s'), pr.key),
        rMethod(rField(selfPath, `provider_${pr.key}`), 'clone')
      )
  );
  const childScope: Item =
    ownSlots.length || anatomy.childShared || caps.roving
      ? pubFn('child_scope', [selfRef()], rType('ContextScope'), {
          stmts: [
            {
              kind: 'let',
              pat: rIdent('s', true),
              init: rMethod(rField(selfPath, 'scope'), 'clone'),
            },
            ...ownSlots,
            ...(anatomy.childShared
              ? [assign(rField(rPath('s'), 'shared'), anatomy.childShared)]
              : []),
            ...(caps.roving
              ? [
                  assign(
                    rField(rPath('s'), 'shared'),
                    rMethod(rField(rPath('s'), 'shared'), 'with', [
                      rBorrow(rField(selfPath, 'roving_group')),
                    ])
                  ),
                ]
              : []),
          ],
          tail: rPath('s'),
        })
      : pubFn('child_scope', [selfRef()], rType('ContextScope'), {
          stmts: [],
          tail: rMethod(rField(selfPath, 'scope'), 'clone'),
        });

  return [
    fn('__pui_observe_release', [param('cx', cxRefType)], undefined, {
      stmts: [
        {
          kind: 'let',
          pat: rIdent('sub'),
          init: rMethod(cx, 'on_release', [
            {
              kind: 'closure',
              params: [
                { pat: rIdent('o'), type: { kind: 'ref', mut: true, to: rType('Self') } },
                { pat: rIdent('a') },
              ],
              body: rMethod(rPath('o'), '__pui_release', [rPath('a')]),
            },
          ]),
        },
        stmt(rMethod(rPath('sub'), 'detach')),
      ],
    }),
    fn('__pui_release', [selfRef(true), param('app', appType)], undefined, {
      stmts: releaseStmts,
    }),
    ...(cleanup
      ? [
          fn('__pui_queue_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
            stmts: [
              stmt({
                kind: 'binary',
                op: '-=',
                left: rField(selfPath, 'cleanup_pending'),
                right: { kind: 'int', value: 1 },
              }),
              ...b.unmounted.map((e) =>
                stmt(
                  rMethod(queueField(selfPath), 'push_back', [variant(`Unmounted${e.index}`, [])])
                )
              ),
              stmt({
                kind: 'if',
                cond: { kind: 'unary', op: '!', expr: publishing(selfPath) },
                then: { stmts: [stmt(rMethod(selfPath, '__pui_resume', [cx]))] },
              }),
            ],
          }),
          fn('__pui_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
            stmts: [
              retiredGuard(),
              assign(rField(selfPath, 'cleanup_owner'), rCall('Some', [rMethod(cx, 'entity')])),
              stmt({
                kind: 'binary',
                op: '+=',
                left: rField(selfPath, 'cleanup_pending'),
                right: { kind: 'int', value: 1 },
              }),
              stmt(
                rCall('p::dispatch_action', [
                  rBool(true),
                  selfPath,
                  cx,
                  closure(['owner', 'cx'], {
                    kind: 'block',
                    block: {
                      stmts: [stmt(rMethod(rPath('owner'), '__pui_queue_unmounted', [cx]))],
                      tail: rPath('ActionOutcome::Committed'),
                    },
                  }),
                  report(b.mayFail),
                ])
              ),
            ],
          }),
          fn('__pui_finish_cleanup', [selfRef(true), param('cx', cxType)], undefined, {
            stmts: [
              stmt({
                kind: 'if',
                cond: {
                  kind: 'binary',
                  op: '!=',
                  left: rField(selfPath, 'cleanup_pending'),
                  right: { kind: 'int', value: 0 },
                },
                then: { stmts: [returnStmt()] },
              }),
              stmt({
                kind: 'if',
                cond: rField(selfPath, 'ending'),
                then: { stmts: [stmt(rMethod(selfPath, '__pui_release', [cx]))] },
              }),
              stmt(
                rCall('p::replace_opt', [
                  cx,
                  mutBorrow(rField(selfPath, 'cleanup_owner')),
                  rPath('None'),
                ])
              ),
            ],
          }),
          fn('__pui_retire', [selfRef(true), param('cx', cxType)], undefined, {
            stmts: [
              retiredGuard(),
              assign(rField(selfPath, 'ending'), rBool(true)),
              ...(hasGeometry ? [stmt(rMethod(rField(selfPath, 'view_geometry'), 'dispose'))] : []),
              ...(hasAxis ? [stmt(rMethod(rField(selfPath, 'view_axis'), 'dispose'))] : []),
              ...(hasTextControl
                ? [stmt(rMethod(rField(selfPath, 'text_control'), 'dispose'))]
                : []),
              ...(hasScroll ? [stmt(rMethod(rField(selfPath, 'scroll'), 'dispose'))] : []),
              ...(caps.media ? [stmt(rMethod(rField(selfPath, 'media'), 'dispose', [cx]))] : []),
              ...b.tasks.map((t) =>
                stmt(rMethod(rField(selfPath, `owned_task_${t.index}`), 'retire', [cx]))
              ),
              // Only the hooks of a leaving view still run.
              ...(b.unmounted.length
                ? [
                    {
                      kind: 'let' as const,
                      pat: tuplePat(rIdent('cleanup'), rIdent('discarded')),
                      type: {
                        kind: 'tuple' as const,
                        items: [
                          rType('::std::collections::VecDeque', [rType('_')]),
                          rType('::std::collections::VecDeque', [rType('_')]),
                        ],
                      },
                      init: rMethod(
                        rMethod(queueField(selfPath), 'drain', [
                          { kind: 'path', path: { segments: [{ name: '..' }] } },
                        ]),
                        'partition',
                        [
                          closure(['command'], {
                            kind: 'macro',
                            path: path('matches'),
                            args: [
                              rPath('command'),
                              [...new Set(b.unmounted.map((e) => e.index))]
                                .map((i): Expr => rPath(`${N}Command::Unmounted${i}`))
                                .reduce((l, r) => ({ kind: 'binary', op: '|', left: l, right: r })),
                            ],
                          }),
                        ]
                      ),
                    },
                    assign(queueField(selfPath), rPath('cleanup')),
                  ]
                : [
                    {
                      kind: 'let' as const,
                      pat: rIdent('discarded'),
                      init: rCall('::std::mem::take', [mutBorrow(queueField(selfPath))]),
                    },
                  ]),
              stmt(rCall('p::release_after_update', [cx, rPath('discarded')])),
              {
                kind: 'let',
                pat: rIdent('cleanup'),
                init: rMethod(rField(selfPath, 'view_epoch'), 'end'),
              },
              stmt({
                kind: 'binary',
                op: '+=',
                left: rField(selfPath, 'cleanup_pending'),
                right: { kind: 'int', value: 1 },
              }),
              { kind: 'let', pat: rIdent('owner'), init: rMethod(cx, 'entity') },
              assign(
                rField(selfPath, 'cleanup_owner'),
                rCall('Some', [rMethod(rPath('owner'), 'clone')])
              ),
              stmt(
                rMethod(cx, 'defer', [
                  closure(
                    ['app'],
                    rMethod(rPath('owner'), 'update', [
                      rPath('app'),
                      closure(['owner', 'cx'], {
                        kind: 'block',
                        block: {
                          stmts: [
                            stmt(
                              rCall('p::dispatch_action', [
                                rBool(true),
                                rPath('owner'),
                                cx,
                                closure(
                                  ['owner', 'cx'],
                                  {
                                    kind: 'block',
                                    block: {
                                      stmts: [
                                        stmt({
                                          kind: 'if',
                                          cond: rPath('cleanup'),
                                          then: {
                                            stmts: [
                                              stmt(
                                                rMethod(rPath('owner'), '__pui_queue_unmounted', [
                                                  cx,
                                                ])
                                              ),
                                            ],
                                          },
                                          else: {
                                            stmts: [
                                              stmt({
                                                kind: 'binary',
                                                op: '-=',
                                                left: rField(rPath('owner'), 'cleanup_pending'),
                                                right: { kind: 'int', value: 1 },
                                              }),
                                              stmt({
                                                kind: 'if',
                                                cond: {
                                                  kind: 'binary',
                                                  op: '&&',
                                                  left: {
                                                    kind: 'unary',
                                                    op: '!',
                                                    expr: publishing(rPath('owner')),
                                                  },
                                                  right: rMethod(
                                                    queueField(rPath('owner')),
                                                    'is_empty'
                                                  ),
                                                },
                                                then: {
                                                  stmts: [
                                                    stmt(
                                                      rMethod(
                                                        rPath('owner'),
                                                        '__pui_finish_cleanup',
                                                        [cx]
                                                      )
                                                    ),
                                                  ],
                                                },
                                              }),
                                            ],
                                          },
                                        }),
                                      ],
                                      tail: rPath('ActionOutcome::Committed'),
                                    },
                                  },
                                  true
                                ),
                                report(b.mayFail),
                              ])
                            ),
                          ],
                        },
                      }),
                    ]),
                    true
                  ),
                ])
              ),
            ],
          }),
        ]
      : [
          fn('__pui_retire', [selfRef(true), param('cx', cxType)], undefined, {
            stmts: [stmt(rMethod(selfPath, '__pui_release', [cx]))],
          }),
        ]),
    pubFn(
      'mount',
      [param(rawPropsName, rType(`${N}Props`)), param('scope', scopeRef), param('app', appType)],
      rType('Result', [rType('g::Entity', [rType('Self')]), missingCtx]),
      {
        stmts: preflight(b.reqStyle),
        tail: rCall('Ok', [rCall('Self::__pui_mount', [rPath(rawPropsName), rPath('scope'), app])]),
      }
    ),
    fn(
      '__pui_mount',
      [param(rawPropsName, rType(`${N}Props`)), param('scope', scopeRef), param('app', appType)],
      rType('g::Entity', [rType('Self')]),
      {
        stmts: [
          {
            kind: 'item',
            item: { kind: 'use', tree: { path: ['g', 'AppContext'], alias: '_' } },
          },
        ],
        tail: rMethod(app, 'new', [mountClosure]),
      }
    ),
    ...captureSetters(
      ({ param: value }) => [
        stmt({
          kind: 'if',
          cond: inactive(selfPath),
          then: {
            stmts: [stmt(rCall('p::release_after_update', [cx, rPath(value)])), returnStmt()],
          },
        }),
      ],
      !obsRel
    ),
    childScope,
    pubFn(
      'rebind',
      [selfRef(true), param('scope', scopeRef), param('cx', cxType)],
      rType('Result', [{ kind: 'tuple', items: [] }, missingCtx]),
      {
        stmts: [
          ...preflight(b.reqStyle),
          stmt({
            kind: 'if',
            cond: active(selfPath),
            then: {
              stmts: [
                stmt(
                  queued
                    ? enqueue(
                        selfPath,
                        variant('Sync', [
                          rCall('Some', [rMethod(rPath('scope'), 'clone')]),
                          rPath('None'),
                        ]),
                        cx
                      )
                    : rMethod(selfPath, '__pui_sync', [
                        rCall('Some', [rPath('scope')]),
                        rPath('None'),
                        cx,
                      ])
                ),
              ],
            },
          }),
        ],
        tail: rCall('Ok', [{ kind: 'tuple', items: [] }]),
      }
    ),
  ];
}
