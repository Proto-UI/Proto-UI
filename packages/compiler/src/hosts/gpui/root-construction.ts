/**
 * Rooted (non-scoped) mount construction and context/lifecycle methods for GPUI:
 * `mount`, capture setters, `child_scope`, `rebind`, release observers, context bindings,
 * provider refresh, and unmounted cleanup hooks.
 */
import type { SourceSpan } from '../../ir.ts';
import { path, type Block, type Expr, type Item, type Stmt } from '../../emit/rust-ast.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rType } from '../../emit/rust-data.ts';
import {
  captureInits,
  dispatchGpuiEntry,
  gpuiClosure as closure,
  gpuiGeometryInitStmts,
  gpuiReportFailure as report,
} from '../gpui-bindings.ts';
import type { GpuiComponentContext } from './component-context.ts';
import {
  assign,
  cx,
  cxType,
  fn,
  keyType,
  param,
  provType,
  pubFn,
  queueField,
  selfPath,
  selfRef,
  stmt,
} from './rust-ast-helpers.ts';

/**
 * Scoped mount for a rooted unit: the scope supplies every required provider before the entity
 * exists, and the mounted body keeps its scope only when the unit has context keys to forward.
 */
export function buildRootConstruction(ctx: GpuiComponentContext): Item[] {
  const {
    b,
    body,
    N,
    x,
    keyed,
    queued,
    cleanup,
    hasGeometry,
    captures,
    caps,
    rawPropsName,
    variant,
    publishing,
    enqueue,
    releaseCaptures,
    captureSetters,
    publish,
    resolvePropsInit,
    keyValue,
    boundProvider,
  } = ctx;

  const missing = b.contexts.filter(
    (k) => !b.optionalContexts.has(k) && !b.requirements.some((r) => r.index === k)
  );
  if (missing.length)
    throw new Error(`GPUI internal error: ${N} reads context keys it does not require.`);
  const scopeVal = rPath('scope');
  const upstream = (k: number) => rPath(`upstream_${k}`);
  const err = (r: { key: string; source: SourceSpan }): Stmt =>
    stmt({
      kind: 'return',
      value: rCall('Err', [
        {
          kind: 'struct',
          path: path('MissingContext'),
          fields: [
            { name: 'key', value: x.text(r.key) },
            { name: 'file', value: x.text(r.source.file) },
            { name: 'start', value: { kind: 'int', value: r.source.start } },
            { name: 'end', value: { kind: 'int', value: r.source.end } },
          ],
        },
      ]),
    });
  // Mount binds each consumed provider; a rebind only checks presence.
  const preflight = (bind: boolean): Stmt[] =>
    b.requirements.map((r): Stmt => {
      const field = rField(scopeVal, `provider_${r.index}`);
      return bind && b.contexts.includes(r.index)
        ? {
            kind: 'let',
            pat: {
              kind: 'tupleStruct',
              path: path('Some'),
              items: [rIdent(`upstream_${r.index}`)],
            },
            init: rBorrow(field),
            else: { stmts: [err(r)] },
          }
        : stmt({ kind: 'if', cond: rMethod(field, 'is_none'), then: { stmts: [err(r)] } });
    });
  const observeRelease = stmt(rCall('Self::__pui_observe_release', [cx]));
  const created: Stmt[] = b.created.length
    ? [
        { kind: 'let', pat: rIdent('weak'), init: rMethod(cx, 'weak_entity') },
        stmt(
          rMethod(cx, 'defer', [
            closure(
              ['app'],
              {
                kind: 'block',
                block: {
                  stmts: [
                    stmt({
                      kind: 'if',
                      cond: {
                        kind: 'let',
                        pat: {
                          kind: 'tupleStruct',
                          path: path('Some'),
                          items: [rIdent('owner')],
                        },
                        expr: rMethod(rPath('weak'), 'upgrade'),
                      },
                      then: {
                        stmts: [
                          stmt(
                            rMethod(rPath('owner'), 'update', [
                              rPath('app'),
                              {
                                kind: 'closure',
                                params: [
                                  {
                                    pat: rIdent('owner'),
                                    type: { kind: 'ref', mut: true, to: rType('Self') },
                                  },
                                  { pat: rIdent('cx') },
                                ],
                                body: {
                                  kind: 'block',
                                  block: {
                                    stmts: body.created.map((id) =>
                                      dispatchGpuiEntry(b, id, rPath('owner'))
                                    ),
                                  },
                                },
                              },
                            ])
                          ),
                        ],
                      },
                    }),
                  ],
                },
              },
              true
            ),
          ])
        ),
      ]
    : [];
  const construct: Block = {
    stmts: [
      ...resolvePropsInit(rPath('None')),
      ...b.contexts.map(
        (k): Stmt => ({
          kind: 'let',
          pat: rIdent(`context_${k}`),
          init: b.optionalContexts.has(k)
            ? rMethod(rMethod(rField(scopeVal, `provider_${k}`), 'as_ref'), 'map', [
                closure(['p'], rCall(`Self::__pui_bind_${k}`, [rPath('p'), cx])),
              ])
            : rCall(`Self::__pui_bind_${k}`, [upstream(k), cx]),
        })
      ),
      ...b.fieldInits(),
      ...b.observerInits(),
      ...gpuiGeometryInitStmts(b, caps),
      ...b.provides.map(
        (pr): Stmt => ({
          kind: 'let',
          pat: rIdent(`provider_${pr.key}`),
          init: rMethod(cx, 'new', [
            closure(
              ['_'],
              rMethod(rPath(`__PuiContextKey${pr.key}::KEY`), 'provider', [
                x.own(b.value(pr.fn, 'new'), keyValue(pr.key)),
              ])
            ),
          ]),
        })
      ),
      ...(cleanup || hasGeometry ? [observeRelease] : []),
      ...created,
    ],
    tail: {
      kind: 'struct',
      path: path('Self'),
      fields: [
        { name: 'props' },
        ...captureInits(captures),
        ...body.fields.map((_, i) => ({ name: `field_${i}` })),
        ...b.observerFields.map(({ name }) => ({ name })),
        ...(queued ? [{ name: 'publication', value: rCall('p::PublicationQueue::new') }] : []),
        ...(hasGeometry ? [{ name: 'view_geometry' }] : []),
        ...(cleanup
          ? [{ name: 'view_epoch', value: rCall('p::view_epoch::ViewEpoch::default') }]
          : []),
        ...(keyed ? [{ name: 'scope', value: rMethod(scopeVal, 'clone') }] : []),
        ...b.contexts.map((k) => ({ name: `context_${k}` })),
        ...b.provides.map((pr) => ({ name: `provider_${pr.key}` })),
      ],
    },
  };
  const out: Item[] = [
    pubFn(
      'mount',
      [
        param(rawPropsName, rType(`${N}Props`)),
        param('scope', { kind: 'ref', to: rType('ContextScope') }),
        param('app', { kind: 'ref', mut: true, to: rType('g::App') }),
      ],
      rType('Result', [rType('g::Entity', [rType('Self')]), rType('MissingContext')]),
      {
        stmts: [
          {
            kind: 'item',
            item: { kind: 'use', tree: { path: ['g', 'AppContext'], alias: '_' } },
          },
          ...preflight(true),
        ],
        tail: rCall('Ok', [
          rMethod(rPath('app'), 'new', [closure(['cx'], { kind: 'block', block: construct })]),
        ]),
      }
    ),
    ...captureSetters(() => [], !(cleanup || hasGeometry)),
    pubFn('child_scope', [selfRef()], rType('ContextScope'), {
      stmts: [],
      tail: {
        kind: 'struct',
        path: path('ContextScope'),
        fields: b.unit.ir.keys.map((_, k) => {
          const own = b.provides.some((pr) => pr.key === k);
          return {
            name: `provider_${k}`,
            value: own
              ? rCall('Some', [rMethod(rField(selfPath, `provider_${k}`), 'clone')])
              : rMethod(rField(rField(selfPath, 'scope'), `provider_${k}`), 'clone'),
          };
        }),
      },
    }),
    pubFn(
      'rebind',
      [
        selfRef(true),
        param('scope', { kind: 'ref', to: rType('ContextScope') }),
        param('cx', cxType),
      ],
      rType('Result', [{ kind: 'tuple', items: [] }, rType('MissingContext')]),
      {
        stmts: [
          ...preflight(false),
          ...(keyed
            ? [
                stmt(
                  queued
                    ? enqueue(selfPath, variant('Scope', [rMethod(scopeVal, 'clone')]), cx)
                    : rMethod(selfPath, '__pui_rebind', [rMethod(scopeVal, 'clone'), cx])
                ),
              ]
            : []),
        ],
        tail: rCall('Ok', [{ kind: 'tuple', items: [] }]),
      }
    ),
    fn(
      '__pui_observe_release',
      [param('cx', { kind: 'ref', to: rType('Cx', [rType('Self')]) })],
      undefined,
      {
        stmts: [
          stmt(
            rMethod(
              rMethod(cx, 'on_release', [
                {
                  kind: 'closure',
                  params: [
                    { pat: rIdent('owner'), type: { kind: 'ref', mut: true, to: rType('Self') } },
                    { pat: rIdent('app') },
                  ],
                  body: rMethod(rPath('owner'), '__pui_release', [rPath('app')]),
                },
              ]),
              'detach'
            )
          ),
        ],
      }
    ),
    // Host captures are dropped after the update that releases the entity.
    fn(
      '__pui_release',
      [selfRef(true), param('app', { kind: 'ref', mut: true, to: rType('g::App') })],
      undefined,
      {
        stmts: [
          ...(queued
            ? [stmt(rMethod(rField(selfPath, 'publication'), 'retire', [rPath('app')]))]
            : []),
          ...(hasGeometry ? [stmt(rMethod(rField(selfPath, 'view_geometry'), 'dispose'))] : []),
          ...releaseCaptures(rPath('app')),
        ],
      }
    ),
  ];
  if (keyed) {
    // A different scope rebinds each consumed context whose provider changed, then publishes.
    const rebinds = b.contexts.map((k) =>
      b.optionalContexts.has(k)
        ? stmt({
            kind: 'if',
            cond: {
              kind: 'binary',
              op: '!=',
              left: boundProvider(selfPath, k),
              right: rMethod(rField(scopeVal, `provider_${k}`), 'as_ref'),
            },
            then: {
              stmts: [
                assign(
                  rField(selfPath, `context_${k}`),
                  rMethod(rMethod(rField(scopeVal, `provider_${k}`), 'as_ref'), 'map', [
                    closure(['p'], rCall(`Self::__pui_bind_${k}`, [rPath('p'), cx])),
                  ])
                ),
              ],
            },
          })
        : stmt({
            kind: 'if',
            cond: {
              kind: 'let',
              pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('provider')] },
              expr: rBorrow(rField(scopeVal, `provider_${k}`)),
            },
            then: {
              stmts: [
                stmt({
                  kind: 'if',
                  cond: {
                    kind: 'binary',
                    op: '!=',
                    left: rMethod(rField(selfPath, `context_${k}`), 'provider'),
                    right: rCall('Some', [rPath('provider')]),
                  },
                  then: {
                    stmts: [
                      assign(
                        rField(selfPath, `context_${k}`),
                        rCall(`Self::__pui_bind_${k}`, [rPath('provider'), cx])
                      ),
                    ],
                  },
                }),
              ],
            },
          })
    );
    out.push(
      fn(
        '__pui_rebind',
        [selfRef(true), param('scope', rType('ContextScope')), param('cx', cxType)],
        undefined,
        {
          stmts: [
            stmt({
              kind: 'if',
              cond: rMethod(rField(selfPath, 'scope'), 'same', [rBorrow(scopeVal)]),
              then: { stmts: [stmt({ kind: 'return' })] },
            }),
            ...rebinds,
            assign(rField(selfPath, 'scope'), scopeVal),
            stmt(rMethod(selfPath, '__pui_publish', [cx])),
          ],
        }
      ),
      fn('__pui_publish', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: publish(queued),
      })
    );
  }
  // A provider notification for the context still bound publishes it.
  for (const k of b.contexts) {
    const provider = rPath('provider'),
      owner = rPath('owner');
    const current: Expr = {
      kind: 'binary',
      op: '==',
      left: boundProvider(owner, k),
      right: rCall('Some', [rBorrow(provider)]),
    };
    out.push(
      fn(
        `__pui_bind_${k}`,
        [param('provider', { kind: 'ref', to: provType(k) }), param('cx', cxType)],
        rType('pc::BoundContext', [keyType(k)]),
        {
          stmts: [],
          tail: rCall('pc::BoundContext::bind', [
            provider,
            cx,
            {
              kind: 'closure',
              params: [
                { pat: rIdent('owner'), type: { kind: 'ref', mut: true, to: rType('Self') } },
                { pat: rIdent('provider') },
                { pat: rIdent('cx') },
              ],
              body: {
                kind: 'block',
                block: {
                  stmts: [
                    stmt({
                      kind: 'if',
                      cond: current,
                      then: {
                        stmts: [
                          stmt(
                            queued
                              ? enqueue(owner, variant(`Provider${k}`, [provider]), cx)
                              : rMethod(owner, '__pui_publish', [cx])
                          ),
                        ],
                      },
                    }),
                  ],
                },
              },
            },
          ]),
        }
      )
    );
  }
  if (b.provides.some((p) => !p.fixed))
    out.push(
      fn('__pui_refresh', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: b.provides
          .filter((pr) => !pr.fixed)
          .flatMap((pr): Stmt[] => [
            {
              kind: 'let',
              pat: rIdent('value'),
              init: x.own(b.value(pr.fn, 'self'), keyValue(pr.key)),
            },
            stmt(
              rMethod(rField(selfPath, `provider_${pr.key}`), 'update', [
                cx,
                closure(
                  ['provider', 'cx'],
                  rMethod(rPath('provider'), 'publish', [rPath('value'), cx])
                ),
              ])
            ),
          ]),
      })
    );
  if (cleanup) {
    const q = queueField(selfPath);
    out.push(
      // The view left its window. The epoch's lease holds the entity through this update,
      // and its effect flush runs every deferred or queued hook before the handle drops.
      fn('__pui_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: [
          stmt(
            rCall('p::dispatch_action', [
              { kind: 'bool', value: true },
              selfPath,
              cx,
              closure(['owner', 'cx'], {
                kind: 'block',
                block: {
                  stmts: [stmt(rMethod(rPath('owner'), '__pui_queue_unmounted', [cx]))],
                  tail: rPath('ActionOutcome::Committed'),
                },
              }),
              report(b.unmounted.some((e) => e.mayFail)),
            ])
          ),
        ],
      }),
      fn('__pui_queue_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: [
          ...b.unmounted.map((e) =>
            stmt(rMethod(q, 'push_back', [variant(`Unmounted${e.index}`, [])]))
          ),
          stmt({
            kind: 'if',
            cond: { kind: 'unary', op: '!', expr: publishing(selfPath) },
            then: { stmts: [stmt(rMethod(selfPath, '__pui_resume', [cx]))] },
          }),
        ],
      })
    );
  }
  return out;
}
