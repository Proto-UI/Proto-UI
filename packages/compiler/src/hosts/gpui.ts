/** GPUI bindings for a lowered native Rust component: entity state, construction, props,
 * appearance, the actions facade and the render tree. Behaviors arrive already lowered. */
import {
  capabilityOf,
  componentBodies,
  viewNodes,
  type HtmlView,
  type SourceSpan,
  type ViewNode,
} from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Stmt,
  type Type,
} from '../emit/rust-ast.ts';
import {
  rBorrow,
  rCall,
  rField,
  rIdent,
  rMethod,
  rPath,
  rType,
  type RustTypes,
} from '../emit/rust-data.ts';
import type { RustEnv } from '../emit/rust-expr.ts';
import { rustName } from '../emit/rust-names.ts';
import type { RustBody, RustEntry, RustHost } from '../emit/rust-local.ts';

const stmt = (expr: Expr): Stmt => ({ kind: 'expr', expr });
const assign = (left: Expr, right: Expr): Stmt => stmt({ kind: 'binary', op: '=', left, right });
const param = (name: string, type: Type): Param => ({ kind: 'param', pat: rIdent(name), type });
const selfRef = (mut = false): Param => ({ kind: 'self', ref: true, mut });
const fn = (
  name: string,
  params: Param[],
  ret: Type | undefined,
  body: Block,
  extra: Partial<Extract<Item, { kind: 'fn' }>> = {}
): Item => ({ kind: 'fn', name, params, ret, body, ...extra });
const pubFn: typeof fn = (...args) => ({ ...fn(...args), vis: 'pub' });
const derive = (...names: string[]) => [
  { meta: { path: path('derive'), args: names.map((n) => ({ path: path(n) })) } },
];
const lt = (name: string) => ({ kind: 'lifetime' as const, name });
const cx = rPath('cx');
const cxType: Type = { kind: 'ref', mut: true, to: rType('Cx', [rType('Self')]) };
const sty: Type = { kind: 'ref', mut: true, to: rType('Sty') };
const fnBound = (params: Type[]) => ({
  kind: 'path' as const,
  path: { segments: [{ name: 'Fn', fn: { params } }] },
});
const outcome = rType('ActionOutcome');
const notify = stmt(rMethod(cx, 'notify'));
const node = rPath('node');
const setNode = (value: Expr) => assign(node, value);

function component(b: RustBody): Item[] {
  const { body, name: N, ty, x, types } = b;
  const projection = rType(`${N}Projection`);
  const appearance: Type = {
    kind: 'dyn',
    bounds: [fnBound([{ kind: 'ref', to: projection }, sty])],
  };
  const styled = [...viewNodes(body.view)].some((n) => n.kind === 'element' && n.style);
  const focus = Boolean(capabilityOf(body.capabilities, 'focus'));
  const self = rPath('self');
  const items: Item[] = [];
  // A serialized body runs every entry and input publication behind one queue.
  const queued = b.info.serialized;
  const command = rType(`${N}Command`);
  const variant = (name: string, args: Expr[]) =>
    args.length ? rCall(`${N}Command::${name}`, args) : rPath(`${N}Command::${name}`);
  const entryArgs = (e: { args: Expr[] }, ...extra: Expr[]) => [...e.args, ...extra];
  const publishing = (owner: Expr) => rField(rField(owner, 'publication'), 'publishing');
  const idle = (owner: Expr): Expr =>
    queued ? { kind: 'unary', op: '!', expr: publishing(owner) } : { kind: 'bool', value: true };
  const enqueue = (on: Expr, cmd: Expr, c: Expr) => rMethod(on, '__pui_submit', [cmd, c]);
  const resume = rPath('Self::__pui_resume');
  const mark = (owner: Expr, delivered: boolean) =>
    stmt(
      rMethod(rField(owner, 'publication'), 'mark', [
        cx,
        { kind: 'bool', value: delivered },
        resume,
      ])
    );
  const fixed = body.props.flatMap((p, i) =>
    p.controlMode === 'fixed-instance' ? [{ name: p.name, id: b.propIds[i]! }] : []
  );
  const inputError = rType(`${N}InputError`);
  // A scoped body mounts into a ContextScope: it reads and provides context and runs its
  // lifecycle hooks. Only a parent's retirement could end it before release, and a root has none.
  const scoped = isScoped(b.unit);
  const keyed = b.unit.ir.keys.length > 0;
  const cleanup = b.unmounted.length > 0;
  if (cleanup && !queued)
    throw new Error(`GPUI internal error: ${N} has unmounted hooks outside a publication queue.`);
  const repaint = repaintStmts(b.provides.some((p) => !p.fixed));
  // One accepted publication of new inputs, a new scope or a changed context value.
  const publish = (deliver: boolean): Stmt[] =>
    deliver
      ? [stmt(rCall('p::begin_delivery', [cx])), ...b.acceptInputs(), ...repaint, mark(self, true)]
      : [...b.acceptInputs(), ...repaint];

  // Props and their constructor.
  const required: Param[] = [];
  const inits = body.props.map((p, i) => {
    const id = b.propIds[i]!;
    if (p.default)
      return { name: id, value: x.own(x.expr({ kind: 'lit', value: p.default }, emptyEnv)) };
    if (types.data(p.type)?.kind === 'presence') return { name: id, value: rPath('None') };
    required.push(param(`arg_${i}`, ty(p.type)));
    return { name: id, value: rPath(`arg_${i}`) };
  });
  items.push(
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Debug'),
      name: `${N}Props`,
      fields: {
        kind: 'named',
        fields: body.props.map((p, i) => ({ vis: 'pub', name: b.propIds[i]!, type: ty(p.type) })),
      },
    },
    {
      kind: 'impl',
      self: rType(`${N}Props`),
      items: [
        pubFn('new', required, rType('Self'), {
          stmts: [],
          tail: { kind: 'struct', path: path('Self'), fields: inits.map(shorthand) },
        }),
      ],
    }
  );
  if (!required.length)
    items.push({
      kind: 'impl',
      trait: path('Default'),
      self: rType(`${N}Props`),
      items: [fn('default', [], rType('Self'), { stmts: [], tail: rCall('Self::new') })],
    });

  // Projection snapshot and its getters.
  const projected = body.projections.map((p, i) => ({
    name: b.projectionIds[i]!,
    type: body.behaviors.find((fn) => fn.binding.id === p.fn)!.binding.type,
    fn: p.fn,
  }));
  items.push(
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Debug'),
      name: `${N}Projection`,
      fields: { kind: 'named', fields: projected.map((p) => ({ name: p.name, type: ty(p.type) })) },
    },
    {
      kind: 'impl',
      self: projection,
      items: projected.map((p) => {
        const field = rField(self, p.name);
        const [ret, value]: [Type, Expr] =
          p.type === 'text'
            ? [{ kind: 'ref', to: rType('str') }, rMethod(field, 'as_str')]
            : p.type === 'tokens'
              ? [{ kind: 'ref', to: { kind: 'slice', of: rType('Str') } }, rMethod(field, 'as_ref')]
              : types.copy(p.type)
                ? [ty(p.type), field]
                : [{ kind: 'ref', to: ty(p.type) }, rBorrow(field)];
        return pubFn(p.name, [selfRef()], ret, { stmts: [], tail: value });
      }),
    }
  );

  if (body.signals.length) {
    items.push(
      {
        kind: 'enum',
        vis: 'pub',
        attrs: derive('Clone', 'Debug'),
        name: `${N}Signal`,
        variants: body.signals.map((s, i) => ({
          name: b.signalIds[i]!,
          fields: { kind: 'tuple', fields: [{ type: ty(s.type) }] },
        })),
      },
      emitter(rType(`${N}Signal`), N)
    );
  }
  if (b.mayFail) items.push(emitter(rType('p::SegmentFailure'), N));
  if (fixed.length)
    items.push({
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Copy', 'Debug', 'Eq', 'PartialEq'),
      name: `${N}InputError`,
      fields: {
        kind: 'named',
        fields: [
          {
            vis: 'pub',
            name: 'field',
            type: { kind: 'ref', lifetime: 'static', to: rType('str') },
          },
          { vis: 'pub', name: 'was_present', type: rType('bool') },
          { vis: 'pub', name: 'requested_present', type: rType('bool') },
        ],
      },
    });

  // Entity state.
  const fields = [
    { name: 'props', type: rType(`${N}Props`) },
    { name: 'appearance', type: rType('Option', [rType('Box', [appearance])]) },
    ...body.fields.map((f, i) => ({ name: `field_${i}`, type: ty(f.binding.type) })),
    ...(queued ? [{ name: 'publication', type: rType('p::PublicationQueue', [command]) }] : []),
    ...(cleanup
      ? [
          { name: 'view_epoch', type: rType('p::view_epoch::ViewEpoch') },
          { name: 'cleanup_pending', type: rType('usize') },
          { name: 'cleanup_owner', type: rType('Option', [rType('g::Entity', [rType('Self')])]) },
        ]
      : []),
    ...(keyed ? [{ name: 'scope', type: rType('ContextScope') }] : []),
    ...b.contexts.map((k) => ({
      name: `context_${k}`,
      type: rType('pc::BoundContext', [keyType(k)]),
    })),
    ...b.provides.map((pr) => ({ name: `provider_${pr.key}`, type: provType(pr.key) })),
    ...(focus ? [{ name: 'focus_handle', type: rType('g::FocusHandle') }] : []),
    ...(styled
      ? [
          {
            name: 'resolve_token',
            type: rType('Box', [
              { kind: 'dyn', bounds: [fnBound([{ kind: 'ref', to: rType('str') }, sty])] },
            ]),
          },
        ]
      : []),
  ];
  items.push({ kind: 'struct', vis: 'pub', name: N, fields: { kind: 'named', fields } });

  // Actions facade.
  const methods: Item[] = [];
  if (b.actions.length) {
    const owner = rField(self, 'owner'),
      ctx = rField(self, 'cx');
    items.push(
      {
        kind: 'struct',
        vis: 'pub',
        name: `${N}Actions`,
        generics: [lt('a'), lt('app')],
        fields: {
          kind: 'named',
          fields: [
            { name: 'owner', type: { kind: 'ref', lifetime: 'a', mut: true, to: rType(N) } },
            {
              name: 'cx',
              type: {
                kind: 'ref',
                lifetime: 'a',
                mut: true,
                to: rType('Cx', [lt('app'), rType(N)]),
              },
            },
          ],
        },
      },
      {
        kind: 'impl',
        self: rType(`${N}Actions`, [lt('_'), lt('_')]),
        items: b.actions.map((a) => {
          const ps = [selfRef(true), ...a.params];
          if (a.type === 'unit') {
            const run = queued
              ? enqueue(rPath('__pui_v'), variant(`Action${a.index}`, a.args), rPath('__pui_c'))
              : rMethod(rPath('__pui_v'), `__pui_action_${a.index}`, [rPath('__pui_c'), ...a.args]);
            return pubFn(a.name, ps, outcome, {
              stmts: [],
              tail: rCall('p::dispatch_action', [
                idle(owner),
                owner,
                ctx,
                closure(['__pui_v', '__pui_c'], run, true),
                report(a.mayFail),
              ]),
            });
          }
          const direct = rMethod(
            rMethod(owner, `__pui_value_${a.index}`, [ctx, ...a.args]),
            'into'
          );
          const submit = rMethod(rPath('owner'), `__pui_submit_value_${a.index}`, [
            cx,
            ...a.args,
            rPath('reply'),
          ]);
          return pubFn(a.name, ps, rType('p::ValueOutcome', [ty(a.type)]), {
            stmts: [
              stmt({
                kind: 'if',
                cond: queued
                  ? {
                      kind: 'binary',
                      op: '&&',
                      left: idle(owner),
                      right: { kind: 'unary', op: '!', expr: rCall('p::is_delivering', [ctx]) },
                    }
                  : { kind: 'unary', op: '!', expr: rCall('p::is_delivering', [ctx]) },
                then: { stmts: [stmt({ kind: 'return', value: direct })] },
              }),
            ],
            tail: rCall('p::queue_value', [
              idle(owner),
              owner,
              ctx,
              closure(['owner', 'cx', 'reply'], submit, true),
            ]),
          });
        }),
      }
    );
  }

  // Scoped mount: the scope supplies every required provider before the entity exists, and
  // the mounted body keeps its scope only when the unit has context keys to forward.
  function scopedConstruction(): Item[] {
    const missing = b.contexts.filter((k) => !b.requirements.some((r) => r.index === k));
    if (missing.length)
      throw new Error(`GPUI internal error: ${N} reads context keys it does not require.`);
    const scopeRef = rPath('scope');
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
        const field = rField(scopeRef, `provider_${r.index}`);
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
                                      stmts: b.created.map((e) => press(e, rPath('owner'))),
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
        ...b.contexts.map(
          (k): Stmt => ({
            kind: 'let',
            pat: rIdent(`context_${k}`),
            init: rCall(`Self::__pui_bind_${k}`, [upstream(k), cx]),
          })
        ),
        ...b.fieldInits(),
        ...b.provides.map(
          (pr): Stmt => ({
            kind: 'let',
            pat: rIdent(`provider_${pr.key}`),
            init: rMethod(cx, 'new', [
              closure(
                ['_'],
                rMethod(rPath(`__PuiContextKey${pr.key}::KEY`), 'provider', [
                  x.own(b.value(pr.fn, 'new')),
                ])
              ),
            ]),
          })
        ),
        ...(cleanup ? [observeRelease] : []),
        ...created,
      ],
      tail: {
        kind: 'struct',
        path: path('Self'),
        fields: [
          { name: 'props' },
          { name: 'appearance', value: rPath('None') },
          ...body.fields.map((_, i) => ({ name: `field_${i}` })),
          ...(queued ? [{ name: 'publication', value: rCall('p::PublicationQueue::new') }] : []),
          ...(cleanup
            ? [
                { name: 'view_epoch', value: rCall('p::view_epoch::ViewEpoch::default') },
                { name: 'cleanup_pending', value: { kind: 'int' as const, value: 0 } },
                { name: 'cleanup_owner', value: rPath('None') },
              ]
            : []),
          ...(keyed ? [{ name: 'scope', value: rMethod(scopeRef, 'clone') }] : []),
          ...b.contexts.map((k) => ({ name: `context_${k}` })),
          ...b.provides.map((pr) => ({ name: `provider_${pr.key}` })),
        ],
      },
    };
    const out: Item[] = [
      pubFn(
        'mount',
        [
          param('props', rType(`${N}Props`)),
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
      pubFn(
        'set_appearance',
        [
          selfRef(true),
          param('style', {
            kind: 'impl',
            bounds: [fnBound([{ kind: 'ref', to: projection }, sty]), lt('static')],
          }),
          param('cx', cxType),
        ],
        undefined,
        {
          stmts: [
            // Release is observed from mount when cleanup needs it, otherwise once a host
            // capture exists.
            ...(cleanup
              ? []
              : [
                  stmt({
                    kind: 'if',
                    cond: rMethod(rField(self, 'appearance'), 'is_none'),
                    then: { stmts: [observeRelease] },
                  }),
                ]),
            stmt(
              rCall('p::replace_opt', [
                cx,
                { kind: 'unary', op: '&mut', expr: rField(self, 'appearance') },
                rCall('Some', [rCall('Box::new', [rPath('style')])]),
              ])
            ),
            notify,
          ],
        }
      ),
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
                ? rCall('Some', [rMethod(rField(self, `provider_${k}`), 'clone')])
                : rMethod(rField(rField(self, 'scope'), `provider_${k}`), 'clone'),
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
                      ? enqueue(self, variant('Scope', [rMethod(scopeRef, 'clone')]), cx)
                      : rMethod(self, '__pui_rebind', [rMethod(scopeRef, 'clone'), cx])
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
              ? [stmt(rMethod(rField(self, 'publication'), 'retire', [rPath('app')]))]
              : []),
            stmt(
              rCall('p::replace_opt', [
                rPath('app'),
                { kind: 'unary', op: '&mut', expr: rField(self, 'appearance') },
                rPath('None'),
              ])
            ),
          ],
        }
      ),
    ];
    if (keyed) {
      // A different scope rebinds each consumed context whose provider changed, then publishes.
      const rebinds = b.contexts.map((k) =>
        stmt({
          kind: 'if',
          cond: {
            kind: 'let',
            pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('provider')] },
            expr: rBorrow(rField(scopeRef, `provider_${k}`)),
          },
          then: {
            stmts: [
              stmt({
                kind: 'if',
                cond: {
                  kind: 'binary',
                  op: '!=',
                  left: rMethod(rField(self, `context_${k}`), 'provider'),
                  right: rCall('Some', [rPath('provider')]),
                },
                then: {
                  stmts: [
                    assign(
                      rField(self, `context_${k}`),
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
                cond: rMethod(rField(self, 'scope'), 'same', [rBorrow(scopeRef)]),
                then: { stmts: [stmt({ kind: 'return' })] },
              }),
              ...rebinds,
              assign(rField(self, 'scope'), scopeRef),
              stmt(rMethod(self, '__pui_publish', [cx])),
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
        left: rMethod(rField(owner, `context_${k}`), 'provider'),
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
    if (repaint.length > 1)
      out.push(
        fn('__pui_refresh', [selfRef(true), param('cx', cxType)], undefined, {
          stmts: b.provides
            .filter((pr) => !pr.fixed)
            .flatMap((pr): Stmt[] => [
              { kind: 'let', pat: rIdent('value'), init: x.own(b.value(pr.fn, 'self')) },
              stmt(
                rMethod(rField(self, `provider_${pr.key}`), 'update', [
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
      const q = rField(rField(self, 'publication'), 'q');
      const pending = rField(self, 'cleanup_pending');
      out.push(
        // The view left its window: the entity keeps itself alive until its hooks have run.
        fn('__pui_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
          stmts: [
            assign(rField(self, 'cleanup_owner'), rCall('Some', [rMethod(cx, 'entity')])),
            stmt({ kind: 'binary', op: '+=', left: pending, right: { kind: 'int', value: 1 } }),
            stmt(
              rCall('p::dispatch_action', [
                { kind: 'bool', value: true },
                self,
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
            stmt({ kind: 'binary', op: '-=', left: pending, right: { kind: 'int', value: 1 } }),
            ...b.unmounted.map((e) =>
              stmt(rMethod(q, 'push_back', [variant(`Unmounted${e.index}`, [])]))
            ),
            stmt({
              kind: 'if',
              cond: { kind: 'unary', op: '!', expr: publishing(self) },
              then: { stmts: [stmt(rMethod(self, '__pui_resume', [cx]))] },
            }),
          ],
        }),
        fn('__pui_finish_cleanup', [selfRef(true), param('cx', cxType)], undefined, {
          stmts: [
            stmt({
              kind: 'if',
              cond: { kind: 'binary', op: '==', left: pending, right: { kind: 'int', value: 0 } },
              then: {
                stmts: [
                  stmt(
                    rCall('p::replace_opt', [
                      cx,
                      { kind: 'unary', op: '&mut', expr: rField(self, 'cleanup_owner') },
                      rPath('None'),
                    ])
                  ),
                ],
              },
            }),
          ],
        })
      );
    }
    return out;
  }

  // Construction, appearance, projection and props.
  const unscopedConstruction = () => [
    pubFn(
      'new',
      [
        param('props', rType(`${N}Props`)),
        ...(styled
          ? [
              param('resolve_token', {
                kind: 'impl',
                bounds: [fnBound([{ kind: 'ref', to: rType('str') }, sty]), lt('static')],
              } as Type),
            ]
          : []),
        ...(focus ? [param('cx', cxType)] : []),
      ],
      rType('Self'),
      {
        stmts: b.fieldInits(),
        tail: {
          kind: 'struct',
          path: path('Self'),
          fields: [
            { name: 'props' },
            { name: 'appearance', value: rPath('None') },
            ...body.fields.map((_, i) => ({ name: `field_${i}` })),
            ...(queued ? [{ name: 'publication', value: rCall('p::PublicationQueue::new') }] : []),
            ...(focus ? [{ name: 'focus_handle', value: rMethod(cx, 'focus_handle') }] : []),
            ...(styled
              ? [{ name: 'resolve_token', value: rCall('Box::new', [rPath('resolve_token')]) }]
              : []),
          ],
        },
      }
    ),
    pubFn(
      'with_appearance',
      [
        { kind: 'self', mut: true },
        param('s', { kind: 'impl', bounds: [...appearance.bounds, lt('static')] } as Type),
      ],
      rType('Self'),
      {
        stmts: [
          assign(rField(self, 'appearance'), rCall('Some', [rCall('Box::new', [rPath('s')])])),
        ],
        tail: self,
      }
    ),
  ];
  methods.push(
    ...(scoped ? scopedConstruction() : unscopedConstruction()),
    pubFn('projection', [selfRef()], projection, {
      stmts: [],
      tail: {
        kind: 'struct',
        path: path(`${N}Projection`),
        fields: projected.map((p) => ({ name: p.name, value: x.own(b.value(p.fn, 'self')) })),
      },
    })
  );
  const changed = b.propsChanged();
  const hasEntries = b.entries.length > 0;
  // Accepting new props publishes like a commit: directly, or as a queued command.
  const accept = (deliver: boolean): Stmt[] =>
    changed
      ? [
          { kind: 'let', pat: rIdent('changed'), init: changed },
          assign(rField(self, 'props'), rPath('props')),
          stmt({
            kind: 'if',
            cond: rPath('changed'),
            then: {
              stmts: keyed ? [stmt(rMethod(self, '__pui_publish', [cx]))] : publish(deliver),
            },
          }),
        ]
      : [assign(rField(self, 'props'), rPath('props'))];
  // A fixed-instance input keeps the presence it was constructed with.
  const checks: Stmt[] = fixed.map(({ name, id }) => {
    const present = (on: Expr) => rMethod(rField(on, id), 'is_some');
    const was = present(rField(self, 'props')),
      requested = present(rPath('props'));
    return stmt({
      kind: 'if',
      cond: { kind: 'binary', op: '!=', left: was, right: requested },
      then: {
        stmts: [
          stmt({
            kind: 'return',
            value: rCall('Err', [
              {
                kind: 'struct',
                path: path(`${N}InputError`),
                fields: [
                  { name: 'field', value: x.text(name) },
                  { name: 'was_present', value: was },
                  { name: 'requested_present', value: requested },
                ],
              },
            ]),
          }),
        ],
      },
    });
  });
  const result = (value: Expr | undefined): Expr | undefined =>
    fixed.length ? rCall('Ok', [value ?? rPath('ActionOutcome::Committed')]) : value;
  const setProps: Block = queued
    ? {
        stmts: checks,
        tail: result(enqueue(self, variant('Props', [rPath('props')]), cx)),
      }
    : {
        stmts: [...checks, ...accept(false)],
        tail: result(hasEntries ? rPath('ActionOutcome::Committed') : undefined),
      };
  methods.push(
    pubFn(
      'set_props',
      [selfRef(true), param('props', rType(`${N}Props`)), param('cx', cxType)],
      fixed.length
        ? rType('Result', [outcome, inputError])
        : queued || hasEntries
          ? outcome
          : undefined,
      setProps
    )
  );
  if (b.actions.length)
    methods.push(
      pubFn(
        'actions',
        [
          { kind: 'self', ref: true, mut: true, lifetime: 'a' },
          param('cx', {
            kind: 'ref',
            lifetime: 'a',
            mut: true,
            to: rType('Cx', [lt('app'), rType('Self')]),
          }),
        ],
        rType(`${N}Actions`, [lt('a'), lt('app')]),
        {
          stmts: [],
          tail: {
            kind: 'struct',
            path: path(`${N}Actions`),
            fields: [{ name: 'owner', value: self }, { name: 'cx' }],
          },
        },
        { generics: [lt('a'), lt('app')] }
      )
    );
  if (queued) {
    const cmd = rPath('cmd'),
      q = rField(rField(self, 'publication'), 'q');
    const run = rMethod(self, '__pui_run', [cmd, cx]);
    // An unmounted hook has its own command unless something also dispatches it as an action.
    const dispatched = new Set(
      [
        ...b.actions,
        ...b.created,
        ...(body.connections ?? []).map((c) => b.entry(c.fn)),
        ...[...viewNodes(body.view)].flatMap((n) =>
          n.kind === 'element' && n.activate ? [b.entry(n.activate)] : []
        ),
      ].map((e) => e.index)
    );
    const hooks = [...new Set(b.unmounted.map((e) => e.index))];
    const commandEntries = b.entries.filter(
      (e) => dispatched.has(e.index) || !hooks.includes(e.index)
    );
    const tuple = (...types: Type[]) => ({
      kind: 'tuple' as const,
      fields: types.map((type) => ({ type })),
    });
    items.push({
      kind: 'enum',
      name: `${N}Command`,
      variants: [
        { name: 'Props', fields: tuple(rType(`${N}Props`)) },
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
      ],
    });
    const binders = (e: { params: Param[] }, ...extra: string[]) => [
      ...e.params.map((_, j) => rIdent(`arg_${j}`)),
      ...extra.map((n) => rIdent(n)),
    ];
    const pattern = (name: string, items: ReturnType<typeof binders>) =>
      items.length
        ? { kind: 'tupleStruct' as const, path: path(`${N}Command::${name}`), items }
        : { kind: 'path' as const, path: path(`${N}Command::${name}`) };
    methods.push(
      fn('__pui_submit', [selfRef(true), param('cmd', command), param('cx', cxType)], outcome, {
        stmts: [
          stmt({
            kind: 'if',
            cond: publishing(self),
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
          assign(publishing(self), { kind: 'bool', value: false }),
          stmt({
            kind: 'while',
            cond: { kind: 'unary', op: '!', expr: publishing(self) },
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
                      then: { stmts: [stmt(rMethod(cx, 'emit', [rPath('f')])), mark(self, false)] },
                    })
                  : stmt(run),
              ],
            },
          }),
          ...(cleanup
            ? [
                stmt({
                  kind: 'if',
                  cond: {
                    kind: 'binary',
                    op: '&&',
                    left: { kind: 'unary', op: '!', expr: publishing(self) },
                    right: rMethod(q, 'is_empty'),
                  },
                  then: { stmts: [stmt(rMethod(self, '__pui_finish_cleanup', [cx]))] },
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
            {
              pat: pattern('Props', [rIdent('props')]),
              body: {
                kind: 'block',
                block: { stmts: accept(true), tail: rPath('ActionOutcome::Committed') },
              },
            },
            ...(keyed
              ? [
                  {
                    pat: pattern('Scope', [rIdent('scope')]),
                    body: {
                      kind: 'block' as const,
                      block: {
                        stmts: [stmt(rMethod(self, '__pui_rebind', [rPath('scope'), cx]))],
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
                        left: rMethod(rField(self, `context_${k}`), 'provider'),
                        right: rCall('Some', [rBorrow(rPath('provider'))]),
                      },
                      then: { stmts: [stmt(rMethod(self, '__pui_publish', [cx]))] },
                    }),
                  ],
                  tail: rPath('ActionOutcome::Committed'),
                },
              },
            })),
            ...hooks.map((i) => ({
              pat: pattern(`Unmounted${i}`, []),
              body: rMethod(self, `__pui_action_${i}`, [cx]),
            })),
            ...commandEntries.map((e) =>
              e.type === 'unit'
                ? {
                    pat: pattern(`Action${e.index}`, binders(e)),
                    body: rMethod(self, `__pui_action_${e.index}`, [cx, ...e.args]),
                  }
                : {
                    pat: pattern(`Value${e.index}`, binders(e, 'reply')),
                    body: {
                      kind: 'block' as const,
                      block: {
                        stmts: [
                          stmt(
                            rMethod(rPath('reply'), 'complete', [
                              rMethod(self, `__pui_value_${e.index}`, [cx, ...e.args]),
                            ])
                          ),
                        ],
                        tail: rPath('ActionOutcome::Committed'),
                      },
                    },
                  }
            ),
          ],
        },
      })
    );
  }
  for (const a of b.entries) {
    const ps = [selfRef(true), param('cx', cxType), ...a.params];
    if (a.type === 'unit') {
      methods.push(fn(`__pui_action_${a.index}`, ps, outcome, a.body));
      continue;
    }
    const completion = rType('p::ValueCompletion', [ty(a.type)]);
    methods.push(
      fn(`__pui_value_${a.index}`, ps, completion, a.body),
      fn(
        `__pui_submit_value_${a.index}`,
        [...ps, param('reply', rType('p::ValueReply', [ty(a.type)]))],
        undefined,
        {
          stmts: [
            ...(queued
              ? [
                  stmt({
                    kind: 'if',
                    cond: publishing(self),
                    then: {
                      stmts: [
                        stmt(
                          rMethod(rField(rField(self, 'publication'), 'q'), 'push_back', [
                            variant(`Value${a.index}`, entryArgs(a, rPath('reply'))),
                          ])
                        ),
                        stmt({ kind: 'return' }),
                      ],
                    },
                  }),
                ]
              : []),
            stmt(
              rMethod(rPath('reply'), 'complete', [
                rMethod(self, `__pui_value_${a.index}`, [cx, ...a.args]),
              ])
            ),
          ],
        }
      )
    );
  }

  // Render tree: text values are read first, then the element builders in view order.
  // Text under a button is its bare label child and names it.
  const texts: Stmt[] = [];
  const labels: string[] = [];
  let seq = 0;
  const element = (view: ViewNode, root: boolean, inButton: boolean): Block => {
    const i = seq++;
    const id = i === 0 ? body.name : `${body.name}/${i}`;
    const el = view as HtmlView;
    // A click commits the root's press connections, then the element's own activation.
    const presses = [
      ...(root ? (body.connections ?? []).map((c) => c.fn) : []),
      ...(el.activate ? [el.activate] : []),
    ];
    const button = el.tag === 'button' || Boolean(el.disabled) || presses.length > 0;
    const named = labels.length;
    const children = el.children.map((child): Expr => {
      if (child.kind === 'text') {
        const t = seq++;
        const name = `text_${t}`;
        texts.push({
          kind: 'let',
          pat: rIdent(name),
          init: rCall('Str::from', [b.value(child.value, 'self').e]),
        });
        if (button || inButton) {
          labels.push(name);
          return rPath(name);
        }
        return rCall('g::Text::new', [elementId(x.text(`${body.name}/${t}`)), rPath(name)]);
      }
      return { kind: 'block', block: element(child, false, button || inButton) };
    });
    const label = labels.slice(named);
    if (!inButton) labels.length = named;
    let base: Expr = rCall('g::div');
    if (el.tag === 'span' || el.tag === 'i') base = rMethod(rMethod(base, 'flex'), 'flex_row');
    if (button || el.tag === 'section' || (root && focus)) {
      base = rMethod(base, 'id', [
        { kind: 'tuple', items: [x.text(id), rMethod(cx, 'entity_id')] },
      ]);
      if (button || el.tag === 'section')
        base = rMethod(base, 'role', [rPath(button ? 'g::Role::Button' : 'g::Role::Section')]);
    }
    const lines: Stmt[] = [{ kind: 'let', pat: rIdent('node', true), init: base }];
    if (button && label.length)
      lines.push(
        setNode(
          rMethod(node, 'aria_label', [
            label.length === 1
              ? rMethod(rPath(label[0]!), 'clone')
              : rMethod(
                  { kind: 'array', items: label.map((n) => rMethod(rPath(n), 'as_str')) },
                  'concat'
                ),
          ])
        )
      );
    if (el.style) {
      lines.push(
        { kind: 'let', pat: rIdent('tokens'), init: b.value(el.style, 'self').e },
        stmt({
          kind: 'for',
          pat: rIdent('t'),
          iter: rMethod(rPath('tokens'), 'iter'),
          body: {
            stmts: [
              stmt(
                rCall(rField(self, 'resolve_token'), [
                  rMethod(rPath('t'), 'as_str'),
                  rMethod(node, 'style'),
                ])
              ),
            ],
          },
        })
      );
    }
    const position = root ? capabilityOf(body.capabilities, 'positioning') : undefined;
    if (position) {
      lines.push(setNode(rMethod(node, 'absolute')));
      for (const [input, side] of [
        ['x', 'left'],
        ['y', 'top'],
      ] as const) {
        const fnId = position.inputs.find((p) => p.name === input)?.fn;
        if (fnId)
          lines.push(
            setNode(
              rMethod(node, side, [
                rCall('g::px', [{ kind: 'cast', expr: b.value(fnId, 'self').e, to: rType('f32') }]),
              ])
            )
          );
      }
    }
    if (root && focus)
      lines.push(setNode(rMethod(node, 'track_focus', [rBorrow(rField(self, 'focus_handle'))])));
    if (root)
      lines.push(
        stmt({
          kind: 'if',
          cond: {
            kind: 'let',
            pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('a')] },
            expr: rBorrow(rField(self, 'appearance')),
          },
          then: {
            stmts: [
              stmt(rCall('a', [rBorrow(rMethod(self, 'projection')), rMethod(node, 'style')])),
            ],
          },
        })
      );
    if (el.tabIndex)
      lines.push(
        setNode(
          rMethod(node, 'tab_index', [
            { kind: 'cast', expr: b.value(el.tabIndex, 'self').e, to: rType('isize') },
          ])
        )
      );
    // A button is focusable and commits on click unless its disabled value holds, which the
    // listener reads again from the view it is delivered to.
    const inputs: Stmt[] = [];
    if (button && !el.tabIndex)
      inputs.push(setNode(rMethod(node, 'tab_index', [{ kind: 'int', value: 0 }])));
    if (presses.length) {
      const guard: Stmt[] = el.disabled
        ? [
            stmt({
              kind: 'if',
              cond: b.value(el.disabled, 'view').e,
              then: { stmts: [stmt({ kind: 'return' })] },
            }),
          ]
        : [];
      const listener: Expr = {
        kind: 'closure',
        params: [
          { pat: rIdent('view') },
          { pat: { kind: 'wild' }, type: { kind: 'ref', to: rType('g::ClickEvent') } },
          { pat: { kind: 'wild' } },
          { pat: rIdent('cx') },
        ],
        body: {
          kind: 'block',
          block: { stmts: [...guard, ...presses.map((id) => press(b.entry(id)))] },
        },
      };
      inputs.push(setNode(rMethod(node, 'on_click', [rMethod(cx, 'listener', [listener])])));
    }
    if (el.disabled) {
      lines.push({ kind: 'let', pat: rIdent('disabled'), init: b.value(el.disabled, 'self').e });
      if (inputs.length)
        lines.push(
          stmt({
            kind: 'if',
            cond: { kind: 'unary', op: '!', expr: rPath('disabled') },
            then: { stmts: inputs },
          })
        );
    } else lines.push(...inputs);
    for (const child of children) lines.push(setNode(rMethod(node, 'child', [child])));
    return {
      stmts: lines,
      tail: el.disabled ? rCall('p::button_availability', [node, rPath('disabled')]) : node,
    };
  };
  // One delivered commit: the entry runs now, or after the delivery in progress.
  function press(e: RustEntry, owner: Expr = rPath('view')): Stmt {
    const v = rPath('__pui_v'),
      c = rPath('__pui_c');
    const run: Expr =
      e.type === 'unit'
        ? queued
          ? enqueue(v, variant(`Action${e.index}`, []), c)
          : rMethod(v, `__pui_action_${e.index}`, [c])
        : {
            kind: 'if',
            cond: {
              kind: 'let',
              pat: {
                kind: 'tupleStruct',
                path: path('p::ValueCompletion::Failed'),
                items: [rIdent('f')],
              },
              expr: rMethod(v, `__pui_value_${e.index}`, [c]),
            },
            then: { stmts: [], tail: rCall('ActionOutcome::Failed', [rPath('f')]) },
            else: { stmts: [], tail: rPath('ActionOutcome::Committed') },
          };
    const call = rCall('p::dispatch_action', [
      idle(owner),
      owner,
      cx,
      closure(['__pui_v', '__pui_c'], run, true),
      report(e.mayFail),
    ]);
    return e.mayFail
      ? stmt({
          kind: 'if',
          cond: {
            kind: 'let',
            pat: { kind: 'tupleStruct', path: path('ActionOutcome::Failed'), items: [rIdent('f')] },
            expr: call,
          },
          then: {
            stmts: [
              stmt(rMethod(cx, 'emit', [rPath('f')])),
              ...(queued ? [mark(owner, false)] : []),
            ],
          },
        })
      : stmt(call);
  }
  const root = element(body.view, true, false);
  const traits = [
    'InteractiveElement',
    'IntoElement',
    'ParentElement',
    'StatefulInteractiveElement',
    'Styled',
  ];
  const render: Item = {
    kind: 'impl',
    trait: path('g::Render'),
    self: rType(N),
    items: [
      fn(
        'render',
        [
          selfRef(true),
          param('_window', { kind: 'ref', mut: true, to: rType('g::Window') }),
          param('cx', cxType),
        ],
        { kind: 'impl', bounds: [{ kind: 'path', path: path('g::IntoElement') }] },
        {
          stmts: [
            ...traits.map(
              (t): Stmt => ({
                kind: 'item',
                item: { kind: 'use', tree: { path: ['g', t], alias: '_' } },
              })
            ),
            ...texts,
            ...root.stmts,
          ],
          // A view epoch reports when the rendered view leaves its window.
          tail: cleanup
            ? rCall('p::view_epoch::view_epoch', [
                root.tail!,
                rMethod(rField(self, 'view_epoch'), 'clone'),
                rMethod(cx, 'entity'),
                rPath('Self::__pui_unmounted'),
              ])
            : root.tail,
        }
      ),
    ],
  };
  items.push({ kind: 'impl', self: rType(N), items: [...methods, ...b.helpers()] }, render);
  return items;
}

/** Whether a unit's components mount into a ContextScope rather than being constructed. */
export const isScoped = (unit: LoweredUnit) =>
  unit.ir.keys.length > 0 ||
  componentBodies(unit.ir).some((b) => b.created.length > 0 || (b.unmounted?.length ?? 0) > 0);
const keyType = (k: number) => rType(`__PuiContextKey${k}`);
const provType = (k: number) => rType('Prov', [keyType(k)]);
const repaintStmts = (publishes: boolean): Stmt[] =>
  publishes ? [stmt(rMethod(rPath('self'), '__pui_refresh', [cx])), notify] : [notify];

/** The scope a scoped unit mounts into: one provider slot per context key, the nominal key
 * types a host uses to supply them, and the error a mount reports for a missing one. */
function scopeItems(unit: LoweredUnit, types: RustTypes): Item[] {
  if (!isScoped(unit)) return [];
  const keys = unit.ir.keys;
  const scope = rType('ContextScope');
  const sRef = (mut = false): Type => ({ kind: 'ref', mut, to: scope });
  const staticStr: Type = { kind: 'ref', lifetime: 'static', to: rType('str') };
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
  const slot = (k: number) => rField(rPath('s'), `provider_${k}`);
  keys.forEach((key, k) => {
    const K = `__PuiContextKey${k}`;
    const value = types.type(key.binding.type);
    const ref: Type = { kind: 'ref', to: value };
    items.push(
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
            tail: types.differs(
              key.binding.type,
              { kind: 'unary', op: '*', expr: rPath('a') },
              { kind: 'unary', op: '*', expr: rPath('b') }
            ),
          }),
        ],
      },
      {
        kind: 'impl',
        self: rType(K),
        items: [
          {
            kind: 'const',
            vis: 'pub(super)',
            name: 'KEY',
            type: rType('Self'),
            value: rCall('Self', [{ kind: 'tuple', items: [] }]),
          },
          {
            ...pubFn('binding_id', [{ kind: 'self' }], staticStr, {
              stmts: [],
              tail: { kind: 'str', value: key.binding.id },
            }),
            const: true,
          } as Item,
          pubFn(
            'provider',
            [{ kind: 'self' }, param('v', value)],
            rType('pc::Provider', [rType('Self')]),
            {
              stmts: [],
              tail: rCall('pc::Provider::new', [rPath('v')]),
            }
          ),
        ],
      },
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
              stmts: [assign(slot(k), rCall('Some', [rPath('v')]))],
            }
          ),
        ],
      }
    );
  });
  items.push({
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
  });
  if (keys.length) {
    const kParam = {
      kind: 'type' as const,
      name: 'K',
      bounds: [{ kind: 'path' as const, path: path('ScopeKey') }],
    };
    items.push(
      {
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
      },
      {
        kind: 'impl',
        self: scope,
        items: [
          {
            ...pubFn(
              'with',
              [selfRef(), param('k', rType('K')), param('e', rType('Prov', [rType('K')]))],
              rType('Self'),
              {
                stmts: [
                  { kind: 'let', pat: rIdent('s', true), init: rMethod(rPath('self'), 'clone') },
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
          } as Item,
          fn('same', [selfRef(), param('o', { kind: 'ref', to: rType('Self') })], rType('bool'), {
            stmts: [],
            tail: keys
              .map(
                (_, k): Expr => ({
                  kind: 'binary',
                  op: '==',
                  left: rField(rPath('self'), `provider_${k}`),
                  right: rField(rPath('o'), `provider_${k}`),
                })
              )
              .reduce((l, r) => ({ kind: 'binary', op: '&&', left: l, right: r })),
          }),
        ],
      }
    );
  }
  return items;
}

const emptyEnv: RustEnv = {
  locals: new Map(),
  narrowed: new Map(),
  read: () => {
    throw new Error('a default reads no storage');
  },
  lastUse: new Set(),
};
const shorthand = ({ name, value }: { name: string; value: Expr }) =>
  value.kind === 'path' && value.path.segments.length === 1 && value.path.segments[0]!.name === name
    ? { name }
    : { name, value };
const closure = (params: string[], body: Expr, move = false): Expr => ({
  kind: 'closure',
  move,
  params: params.map((p) => ({ pat: p === '_' ? { kind: 'wild' } : rIdent(p) })),
  body,
});
/** A deferred entry's failure is emitted once it runs. */
const report = (mayFail: boolean): Expr =>
  mayFail
    ? closure(['f', 'c'], rMethod(rPath('c'), 'emit', [rPath('f')]))
    : closure(['_', '_'], { kind: 'block', block: { stmts: [] } });
const elementId = (id: Expr) =>
  rMethod({ kind: 'tuple', items: [id, rMethod(cx, 'entity_id')] }, 'into');
const emitter = (event: Type, owner: string): Item => ({
  kind: 'impl',
  trait: { segments: [{ name: 'g' }, { name: 'EventEmitter', args: [event] }] },
  self: rType(owner),
  items: [],
});

const ALLOW = [
  'non_snake_case',
  'non_camel_case_types',
  'non_upper_case_globals',
  'unused_variables',
  'unused_mut',
  'unused_imports',
  'unused_parens',
  'dead_code',
  'unreachable_code',
  'unreachable_patterns',
];

export const gpuiHost: RustHost = {
  repaint: repaintStmts,
  delivery: () => [
    [stmt(rCall('p::begin_delivery', [cx]))],
    [
      stmt(
        rMethod(rField(rPath('self'), 'publication'), 'mark', [
          cx,
          { kind: 'bool', value: true },
          rPath('Self::__pui_resume'),
        ])
      ),
    ],
  ],
  emit: (signal) => stmt(rMethod(cx, 'emit', [signal])),
  failure: (reason, file, start, end) => ({
    kind: 'struct',
    path: path('p::SegmentFailure'),
    fields: [
      { name: 'reason', value: reason },
      { name: 'file', value: file },
      { name: 'start', value: { kind: 'int', value: start } },
      { name: 'end', value: { kind: 'int', value: end } },
    ],
  }),
  unit: scopeItems,
  component,
  module: (name, items, unit) => [
    {
      kind: 'mod',
      attrs: [{ meta: { path: path('allow'), args: ALLOW.map((a) => ({ path: path(a) })) } }],
      name,
      items: [
        { kind: 'use', global: true, tree: { path: ['gpui'], alias: 'g' } },
        {
          kind: 'use',
          global: true,
          tree: {
            path: ['proto_ui_gpui_support'],
            // rustfmt order: `self`, then lower-case names, then types.
            group: [
              { path: ['self'], alias: 'p' },
              ...(unit.ir.keys.length ? [{ path: ['context'], alias: 'pc' }] : []),
              { path: ['ActionOutcome'] },
            ],
          },
        },
        {
          kind: 'type',
          name: 'Cx',
          generics: [lt('a'), { kind: 'type', name: 'T' }],
          type: rType('g::Context', [lt('a'), rType('T')]),
        },
        ...(unit.ir.keys.length
          ? [
              {
                kind: 'type' as const,
                name: 'Prov',
                generics: [{ kind: 'type' as const, name: 'K' }],
                type: rType('g::Entity', [rType('pc::Provider', [rType('K')])]),
              },
            ]
          : []),
        { kind: 'type', name: 'Str', type: rType('g::SharedString') },
        { kind: 'type', name: 'Sty', type: rType('g::StyleRefinement') },
        ...items,
      ],
    },
    { kind: 'use', vis: 'pub', tree: { path: ['self', name], glob: true } },
    // Exported context keys are constants of their nominal key types.
    ...unit.ir.keys.flatMap((key, k): Item[] =>
      key.exportName
        ? [
            {
              kind: 'const',
              vis: 'pub',
              attrs: [
                { meta: { path: path('allow'), args: [{ path: path('non_upper_case_globals') }] } },
              ],
              name: rustName(key.exportName),
              type: rType(`${name}::__PuiContextKey${k}`),
              value: rPath(`${name}::__PuiContextKey${k}::KEY`),
            },
          ]
        : []
    ),
  ],
};
