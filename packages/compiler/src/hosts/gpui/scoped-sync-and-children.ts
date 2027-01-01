/**
 * Scoped component synchronization, refresh, context binding, keyed child reconciliation,
 * `__pui_link`, `projection`, and `set_props` methods for GPUI.
 */
import type { InputBinding } from '../../ir.ts';
import { path, type Block, type Expr, type Item, type Stmt } from '../../emit/rust-ast.ts';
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
} from '../../emit/rust-data.ts';
import type { RustBody } from '../../emit/rust-local.ts';
import { gpuiClosure as closure } from '../gpui-bindings.ts';
import type { GpuiComponentContext } from './component-context.ts';
import {
  assign,
  cx,
  cxType,
  emptyEnv,
  fn,
  keyType,
  mutBorrow,
  notify,
  param,
  provType,
  pubFn,
  returnStmt,
  scopeRef,
  selfPath,
  selfRef,
  somePat,
  stmt,
  tuplePat,
} from './rust-ast-helpers.ts';
import { scopeProvider } from './scope-and-keys.ts';

/**
 * Second half of scoped entity methods: `__pui_sync`, `__pui_refresh`, `__pui_bind_*`,
 * `__pui_children`, `__pui_link`, `projection`, and `set_props`.
 */
export function buildScopedSyncAndChildrenMethods(
  ctx: GpuiComponentContext,
  changed: Expr | undefined,
  projectionFn: Item
): Item[] {
  const {
    b,
    mod,
    N,
    x,
    types,
    queued,
    cleanup,
    hasGeometry,
    hasAxis,
    hasTextControl,
    hasScroll,
    hasEntries,
    sites,
    rawPropsName,
    anatomy,
    caps,
    setPropsReturn,
    variant,
    enqueue,
    mark,
    retiredGuard,
    resolvePropsInit,
    keyValue,
    boundProvider,
    fixedChecks,
    fixedResult,
  } = ctx;

  const childPropExpr = (
    site: (typeof sites)[number],
    childBody: RustBody,
    cp: InputBinding
  ): Expr => {
    const sup = site.props.find((sp) => sp.name === cp.name);
    if (!sup) {
      if (cp.empty) return rPath('None');
      if (cp.default) return x.own(x.expr({ kind: 'lit', value: cp.default }, emptyEnv), cp.type);
      if (types.data(cp.type)?.kind === 'presence') return rPath('None');
      throw new Error(`Missing required child prop ${cp.name} for ${childBody.name}`);
    }
    const owned = x.own(b.value(sup.fn, 'self'), cp.type);
    if (!cp.empty) return owned;
    if (cp.empty === 'accept')
      return types.data(cp.type)?.kind === 'presence' ? owned : rCall('Some', [owned]);
    return types.data(cp.type)?.kind === 'presence'
      ? rMethod(owned, 'map', [rPath('Some')])
      : rCall('Some', [rCall('Some', [owned])]);
  };

  const syncChangedThen: Block = changed
    ? {
        stmts: [
          ...resolvePropsInit(rCall('Some', [rBorrow(rField(selfPath, 'props'))])),
          { kind: 'let', pat: rIdent('c'), init: changed },
          assign(rField(selfPath, 'props'), rPath('props')),
        ],
        tail: { kind: 'binary', op: '||', left: rPath('moved'), right: rPath('c') },
      }
    : {
        stmts: [
          ...resolvePropsInit(rCall('Some', [rBorrow(rField(selfPath, 'props'))])),
          assign(rField(selfPath, 'props'), rPath('props')),
        ],
        tail: rPath('moved'),
      };

  const methods: Item[] = [
    fn(
      '__pui_sync',
      [
        selfRef(true),
        param('sc', rType('Option', [scopeRef])),
        param('pr', rType('Option', [rType(`${N}Props`)])),
        param('cx', cxType),
      ],
      undefined,
      {
        stmts: [
          retiredGuard(),
          {
            kind: 'let',
            pat: rIdent('moved'),
            init: {
              kind: 'if',
              cond: { kind: 'let', pat: somePat(rIdent('scope')), expr: rPath('sc') },
              then: {
                stmts: [],
                tail: {
                  kind: 'if',
                  cond: rMethod(rField(selfPath, 'scope'), 'same', [rPath('scope')]),
                  then: { stmts: [], tail: rBool(false) },
                  else: {
                    stmts: [
                      ...b.contexts.map((k) =>
                        b.optionalContexts.has(k)
                          ? stmt({
                              kind: 'if',
                              cond: {
                                kind: 'binary',
                                op: '!=',
                                left: boundProvider(selfPath, k),
                                right: rMethod(scopeProvider(rPath('scope'), k), 'as_ref'),
                              },
                              then: {
                                stmts: [
                                  assign(
                                    rField(selfPath, `context_${k}`),
                                    rMethod(
                                      rMethod(scopeProvider(rPath('scope'), k), 'as_ref'),
                                      'map',
                                      [
                                        closure(
                                          ['p'],
                                          rCall(`Self::__pui_bind_${k}`, [rPath('p'), cx])
                                        ),
                                      ]
                                    )
                                  ),
                                ],
                              },
                            })
                          : stmt({
                              kind: 'if',
                              cond: {
                                kind: 'binary',
                                op: '!=',
                                left: rMethod(rField(selfPath, `context_${k}`), 'provider'),
                                right: rMethod(scopeProvider(rPath('scope'), k), 'as_ref'),
                              },
                              then: {
                                stmts: [
                                  assign(
                                    rField(selfPath, `context_${k}`),
                                    rCall(`Self::__pui_bind_${k}`, [
                                      rMethod(
                                        rMethod(scopeProvider(rPath('scope'), k), 'as_ref'),
                                        'expect',
                                        [x.text('Context')]
                                      ),
                                      cx,
                                    ])
                                  ),
                                ],
                              },
                            })
                      ),
                      stmt(rMethod(rField(selfPath, 'scope'), 'withdraw', [cx])),
                      assign(rField(selfPath, 'scope'), rMethod(rPath('scope'), 'clone')),
                      ...(caps.rovingMember
                        ? [
                            assign(
                              rField(selfPath, 'roving_group'),
                              rCall('p::roving_shared_group', [
                                rBorrow(rField(rField(selfPath, 'scope'), 'shared')),
                              ])
                            ),
                          ]
                        : []),
                      ...anatomy.rebind,
                    ],
                    tail: rBool(true),
                  },
                },
              },
              else: { stmts: [], tail: rBool(false) },
            },
          },
          {
            kind: 'let',
            pat: rIdent('changed'),
            init: {
              kind: 'if',
              cond: { kind: 'let', pat: somePat(rIdent(rawPropsName)), expr: rPath('pr') },
              then: syncChangedThen,
              else: {
                stmts: [],
                tail: {
                  kind: 'binary',
                  op: '||',
                  left: rMethod(rPath('sc'), 'is_none'),
                  right: rPath('moved'),
                },
              },
            },
          },
          stmt({
            kind: 'if',
            cond: rPath('changed'),
            then: {
              stmts: queued
                ? [
                    stmt(rCall('p::begin_delivery', [cx])),
                    ...b.acceptInputs(),
                    ...b.observeInputs(),
                    stmt(rMethod(selfPath, '__pui_refresh', [rPath('moved'), cx])),
                    notify,
                    mark(selfPath, true),
                  ]
                : [
                    ...b.acceptInputs(),
                    stmt(rMethod(selfPath, '__pui_refresh', [rPath('moved'), cx])),
                    notify,
                  ],
            },
          }),
        ],
      }
    ),
    fn(
      '__pui_refresh',
      [selfRef(true), param('moved', rType('bool')), param('cx', cxType)],
      undefined,
      {
        stmts: [
          retiredGuard(),
          ...(hasGeometry ? [stmt(rMethod(selfPath, '__pui_publish_geometry'))] : []),
          ...(hasAxis ? [stmt(rMethod(selfPath, '__pui_publish_axis'))] : []),
          ...(hasTextControl ? [stmt(rMethod(selfPath, '__pui_sync_text_control', [cx]))] : []),
          ...(hasScroll ? [stmt(rMethod(selfPath, '__pui_publish_scroll'))] : []),
          ...(caps.media ? [stmt(rMethod(selfPath, '__pui_sync_media', [cx]))] : []),
          ...b.provides
            .filter((pr) => !pr.fixed)
            .map((pr) =>
              stmt({
                kind: 'block',
                block: {
                  stmts: [
                    {
                      kind: 'let',
                      pat: rIdent('value'),
                      init: x.own(b.value(pr.fn, 'self'), keyValue(pr.key)),
                    },
                    stmt({
                      kind: 'if',
                      cond: {
                        kind: 'let',
                        pat: somePat(rIdent('provider')),
                        expr: rBorrow(rField(selfPath, `provider_${pr.key}`)),
                      },
                      then: {
                        stmts: [
                          stmt(
                            rMethod(rPath('provider'), 'update', [
                              cx,
                              closure(
                                ['p', 'cx'],
                                rMethod(rPath('p'), 'publish', [rPath('value'), cx])
                              ),
                            ])
                          ),
                        ],
                      },
                    }),
                  ],
                },
              })
            ),
          ...anatomy.publish,
          ...(sites.length > 0
            ? b.reactiveChildren
              ? cleanup
                ? [
                    stmt({
                      kind: 'if',
                      cond: { kind: 'unary', op: '!', expr: rField(selfPath, 'ending') },
                      then: { stmts: [stmt(rMethod(selfPath, '__pui_children', [cx]))] },
                    }),
                  ]
                : [stmt(rMethod(selfPath, '__pui_children', [cx]))]
              : [
                  stmt({
                    kind: 'if',
                    cond: cleanup
                      ? {
                          kind: 'binary',
                          op: '&&',
                          left: { kind: 'unary', op: '!', expr: rField(selfPath, 'ending') },
                          right: rPath('moved'),
                        }
                      : rPath('moved'),
                    then: { stmts: [stmt(rMethod(selfPath, '__pui_children', [cx]))] },
                  }),
                ]
            : []),
        ],
      }
    ),
    ...b.contexts.map((k) => {
      const provider = rPath('provider'),
        owner = rPath('owner');
      return fn(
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
                      cond: {
                        kind: 'binary',
                        op: '==',
                        left: boundProvider(owner, k),
                        right: rCall('Some', [rBorrow(provider)]),
                      },
                      then: {
                        stmts: [
                          stmt(
                            queued
                              ? enqueue(owner, variant(`Provider${k}`, [provider]), cx)
                              : rMethod(owner, '__pui_sync', [rPath('None'), rPath('None'), cx])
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
      );
    }),
  ];

  if (sites.length > 0) {
    const childStmts: Stmt[] = [retiredGuard()];
    const byTarget = new Map<number, number[]>();
    sites.forEach((s, si) => {
      childStmts.push({
        kind: 'let',
        pat: rIdent(`key_${si}`),
        init: rCall('Str::from', [b.value(s.key, 'self').e]),
      });
      const ci = mod.body(s.component).index;
      const list = byTarget.get(ci);
      if (list) list.push(si);
      else byTarget.set(ci, [si]);
    });
    if (sites.length > 1) {
      childStmts.push(
        {
          kind: 'let',
          pat: rIdent('keys'),
          init: {
            kind: 'array',
            items: sites.map((s, si) => ({
              kind: 'tuple',
              items: [
                rBorrow(rPath(`key_${si}`)),
                x.text(s.source.file),
                { kind: 'int', value: s.source.start },
                { kind: 'int', value: s.source.end },
              ],
            })),
          },
        },
        stmt({
          kind: 'for',
          pat: tuplePat(rIdent('i'), {
            kind: 'ref',
            pat: tuplePat(rIdent('k'), rIdent('file'), rIdent('start'), rIdent('end')),
          }),
          iter: rMethod(rMethod(rPath('keys'), 'iter'), 'enumerate'),
          body: {
            stmts: [
              stmt({
                kind: 'if',
                cond: rMethod(
                  rMethod(rMethod(rPath('keys'), 'iter'), 'take', [rPath('i')]),
                  'any',
                  [
                    closure(['e'], {
                      kind: 'binary',
                      op: '==',
                      left: rField(rPath('e'), '0'),
                      right: rPath('k'),
                    }),
                  ]
                ),
                then: {
                  stmts: [
                    stmt(
                      rMethod(cx, 'emit', [
                        {
                          kind: 'struct',
                          path: path('ChildKeyConflict'),
                          fields: [
                            { name: 'key', value: rMethod(rPath('k'), 'clone') },
                            { name: 'file' },
                            { name: 'start' },
                            { name: 'end' },
                          ],
                        },
                      ])
                    ),
                    returnStmt(),
                  ],
                },
              }),
            ],
          },
        })
      );
    }
    childStmts.push({
      kind: 'let',
      pat: rIdent('scope'),
      init: rMethod(selfPath, 'child_scope'),
    });
    for (const [ci, indices] of byTarget) {
      childStmts.push({
        kind: 'let',
        pat: rIdent(`prev_${ci}`, true),
        init: {
          kind: 'array',
          items: indices.map((si) => rMethod(rField(selfPath, `child_${si}`), 'take')),
        },
      });
    }
    sites.forEach((s, si) => {
      const childBody = mod.body(s.component);
      const ci = childBody.index;
      const cn = childBody.name;
      const propFields = childBody.body.props.map((cp, pi) => ({
        name: childBody.propIds[pi]!,
        value: childPropExpr(s, childBody, cp),
      }));
      const keyPath = rPath(`key_${si}`);
      childStmts.push(
        stmt({
          kind: 'block',
          block: {
            stmts: [
              {
                kind: 'let',
                pat: rIdent('props'),
                init: { kind: 'struct', path: path(`${cn}Props`), fields: propFields },
              },
              { kind: 'let', pat: rIdent('ret', true), init: rPath('None') },
              stmt({
                kind: 'for',
                pat: rIdent('slot'),
                iter: mutBorrow(rPath(`prev_${ci}`)),
                body: {
                  stmts: [
                    stmt({
                      kind: 'if',
                      cond: rMethod(rMethod(rPath('slot'), 'as_ref'), 'is_some_and', [
                        {
                          kind: 'closure',
                          params: [{ pat: tuplePat(rIdent('k'), { kind: 'wild' }) }],
                          body: {
                            kind: 'binary',
                            op: '==',
                            left: rDeref(rPath('k')),
                            right: keyPath,
                          },
                        },
                      ]),
                      then: {
                        stmts: [
                          assign(rPath('ret'), rMethod(rPath('slot'), 'take')),
                          stmt({ kind: 'break' }),
                        ],
                      },
                    }),
                  ],
                },
              }),
              {
                kind: 'let',
                pat: rIdent('ch'),
                init: {
                  kind: 'if',
                  cond: {
                    kind: 'let',
                    pat: somePat(tuplePat({ kind: 'wild' }, rIdent('c'))),
                    expr: rPath('ret'),
                  },
                  then: {
                    stmts: [
                      stmt(
                        rMethod(rPath('c'), 'update', [
                          cx,
                          closure(
                            ['v', 'c'],
                            rMethod(rPath('v'), '__pui_link', [
                              rPath('props'),
                              rBorrow(rPath('scope')),
                              rPath('c'),
                            ])
                          ),
                        ])
                      ),
                    ],
                    tail: rPath('c'),
                  },
                  else: {
                    stmts: [],
                    tail: rCall(`${cn}::__pui_mount`, [
                      rPath('props'),
                      rBorrow(rPath('scope')),
                      cx,
                    ]),
                  },
                },
              },
              assign(
                rField(selfPath, `child_${si}`),
                rCall('Some', [{ kind: 'tuple', items: [keyPath, rPath('ch')] }])
              ),
            ],
          },
        })
      );
    });
    for (const [ci] of byTarget) {
      childStmts.push(
        stmt({
          kind: 'for',
          pat: tuplePat({ kind: 'wild' }, rIdent('ch')),
          iter: rMethod(rMethod(rPath(`prev_${ci}`), 'into_iter'), 'flatten'),
          body: {
            stmts: [
              stmt(
                rMethod(rPath('ch'), 'update', [
                  cx,
                  closure(['o', 'c'], rMethod(rPath('o'), '__pui_retire', [rPath('c')])),
                ])
              ),
            ],
          },
        })
      );
    }
    methods.push(
      fn('__pui_children', [selfRef(true), param('cx', cxType)], undefined, { stmts: childStmts })
    );
  }

  methods.push(
    fn(
      '__pui_link',
      [
        selfRef(true),
        param(rawPropsName, rType(`${N}Props`)),
        param('scope', scopeRef),
        param('cx', cxType),
      ],
      undefined,
      {
        stmts: [
          ...fixedChecks((err) => [stmt(rMethod(cx, 'emit', [err])), returnStmt()]),
          stmt(
            queued
              ? enqueue(
                  selfPath,
                  variant('Sync', [
                    rCall('Some', [rMethod(rPath('scope'), 'clone')]),
                    rCall('Some', [rPath(rawPropsName)]),
                  ]),
                  cx
                )
              : rMethod(selfPath, '__pui_sync', [
                  rCall('Some', [rPath('scope')]),
                  rCall('Some', [rPath(rawPropsName)]),
                  cx,
                ])
          ),
        ],
      }
    ),
    projectionFn,
    pubFn(
      'set_props',
      [selfRef(true), param(rawPropsName, rType(`${N}Props`)), param('cx', cxType)],
      setPropsReturn,
      queued
        ? {
            stmts: fixedChecks((err) => [returnStmt(rCall('Err', [err]))]),
            tail: fixedResult(
              enqueue(
                selfPath,
                variant('Sync', [rPath('None'), rCall('Some', [rPath(rawPropsName)])]),
                cx
              )
            ),
          }
        : {
            stmts: [
              retiredGuard(fixedResult(hasEntries ? rPath('ActionOutcome::Disposed') : undefined)),
              ...fixedChecks((err) => [returnStmt(rCall('Err', [err]))]),
              stmt(
                rMethod(selfPath, '__pui_sync', [
                  rPath('None'),
                  rCall('Some', [rPath(rawPropsName)]),
                  cx,
                ])
              ),
            ],
            tail: fixedResult(hasEntries ? rPath('ActionOutcome::Committed') : undefined),
          }
    )
  );

  return methods;
}
