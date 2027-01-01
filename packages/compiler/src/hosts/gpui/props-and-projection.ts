/**
 * Component data declarations and facades for GPUI: Props/ResolvedProps structs & constructors,
 * Projection snapshot & getters, Signal/emitter/InputError declarations, Entity struct fields,
 * Tasks & Actions facades, fallback prop resolution, and plain (non-scoped/non-rooted) methods.
 */
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Type,
} from '../../emit/rust-ast.ts';
import { inputShape } from '../../ir.ts';
import {
  rBin,
  rBorrow,
  rCall,
  rDeref,
  rField,
  rIdent,
  rMethod,
  rPath,
  rStr,
  rType,
} from '../../emit/rust-data.ts';
import { rustNumberInvalid, rustNumberListInvalid } from '../../emit/rust-flow.ts';
import { rustName } from '../../emit/rust-names.ts';
import {
  captureFields,
  dispatchGpuiEntry,
  gpuiAxisInitStmts,
  gpuiClosure as closure,
  gpuiGeometryInitStmts,
  gpuiHostFields,
  gpuiScrollInitStmts,
  gpuiReportFailure as report,
  gpuiTextControlInitStmts,
} from '../gpui-bindings.ts';
import { taggedCase } from '../gpui-anatomy.ts';
import { controlLabelField, focusTarget } from '../gpui-control-label.ts';
import type { GpuiComponentContext } from './component-context.ts';
import {
  assign,
  cx,
  cxType,
  derive,
  emitter,
  emptyEnv,
  fn,
  lt,
  mutBorrow,
  nonePat,
  outcome,
  param,
  provType,
  pubFn,
  returnStmt,
  selfPath,
  selfRef,
  shorthand,
  somePat,
  stmt,
} from './rust-ast-helpers.ts';

/** Props, Projection, Signals/Emitters, Entity struct, and Tasks/Actions facade items. */
/** What keeps the root from taking focus, read from `view`. */
const focusBlocks = ({ b, caps }: GpuiComponentContext): Expr[] =>
  caps.focusBlocks.map((block) => b.value(block, 'view').e);

/** A helper function is private to the part, so only a method of the part can call it. */
const focusBlockCallsHelper = (ctx: GpuiComponentContext): boolean =>
  JSON.stringify(focusBlocks(ctx)).includes('"Self"');

export function buildComponentDeclItems(ctx: GpuiComponentContext): Item[] {
  const {
    b,
    mod,
    body,
    N,
    ty,
    x,
    types,
    scoped,
    keyed,
    queued,
    cleanup,
    leased,
    hasGeometry,
    hasAxis,
    hasTextControl,
    hasScroll,
    hasFallback,
    facade,
    sites,
    projection,
    captures,
    caps,
    storage,
    command,
    fixed,
    inputError,
    resolvedPropsType,
    projected,
    anatomy,
    variant,
    idle,
    enqueue,
    inactive,
    active,
    contextFieldType,
  } = ctx;
  const items: Item[] = [];

  // Props and their constructor.
  const required: Param[] = [];
  const inits = body.props.map((p, i) => {
    const id = b.propIds[i]!;
    if (p.empty) return { name: id, value: rPath('None') };
    if (p.default)
      return {
        name: id,
        value: x.own(x.expr({ kind: 'lit', value: p.default }, emptyEnv), p.type),
      };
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
        fields: body.props.map((p, i) => ({
          vis: 'pub',
          name: b.propIds[i]!,
          type:
            p.empty === 'accept'
              ? rType('Option', [ty(inputShape(b.unit.ir, p).inner)])
              : p.empty
                ? rType('Option', [rType('Option', [ty(inputShape(b.unit.ir, p).inner)])])
                : ty(p.type),
        })),
      },
    },
    ...(hasFallback
      ? [
          {
            kind: 'struct' as const,
            attrs: derive('Clone', 'Debug'),
            name: `${N}ResolvedProps`,
            fields: {
              kind: 'named' as const,
              fields: body.props.map((p, i) => ({ name: b.propIds[i]!, type: ty(p.type) })),
            },
          },
        ]
      : []),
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
        const field = rField(selfPath, p.name);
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
  if (sites.length > 1) items.push(emitter(rType('ChildKeyConflict'), N));
  if (fixed.length) {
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
    if (scoped) items.push(emitter(inputError, N));
  }

  // Scoped state: the view epoch, the forwarded scope, bound contexts and own providers.
  const scopeFields = [
    ...(leased ? [{ name: 'view_epoch', type: rType('p::view_epoch::ViewEpoch') }] : []),
    ...(keyed ? [{ name: 'scope', type: rType('ContextScope') }] : []),
    ...b.contexts.map((k) => ({
      name: `context_${k}`,
      type: contextFieldType(k),
    })),
    ...b.provides.map((pr) => ({ name: `provider_${pr.key}`, type: provType(pr.key) })),
  ];
  // Entity state. The shared binding helper owns direct GPUI storage; scoped bodies add their
  // lifecycle and keyed child state around the same props and field places.
  const fields = scoped
    ? [
        { name: 'props', type: hasFallback ? resolvedPropsType : rType(`${N}Props`) },
        ...captureFields(captures),
        ...body.fields.map((f, i) => ({ name: `field_${i}`, type: ty(f.binding.type) })),
        ...b.observerFields,
        ...(queued ? [{ name: 'publication', type: rType('p::PublicationQueue', [command]) }] : []),
        ...(leased ? [{ name: 'view_epoch', type: rType('p::view_epoch::ViewEpoch') }] : []),
        ...(cleanup
          ? [
              { name: 'ending', type: rType('bool') },
              { name: 'cleanup_pending', type: rType('usize') },
              {
                name: 'cleanup_owner',
                type: rType('Option', [rType('g::Entity', [rType('Self')])]),
              },
            ]
          : []),
        ...gpuiHostFields(caps).map(({ name, type }) => ({ name, type })),
        ...(caps.controlLabel ? [controlLabelField] : []),
        ...(hasGeometry
          ? [{ name: 'view_geometry', type: rType('p::view_geometry::ViewGeometry') }]
          : []),
        ...(hasAxis ? [{ name: 'view_axis', type: rType('p::view_axis::ViewAxis') }] : []),
        ...(hasScroll ? [{ name: 'scroll', type: rType('p::scroll::ProtoScroll') }] : []),
        ...(hasTextControl
          ? [{ name: 'text_control', type: rType('p::text_control::ProtoTextControl') }]
          : []),
        { name: 'scope', type: rType('ContextScope') },
        { name: 'retired', type: rType('bool') },
        ...b.contexts.map((k) => ({
          name: `context_${k}`,
          type: contextFieldType(k),
        })),
        ...b.provides.map((pr) => ({
          name: `provider_${pr.key}`,
          type: rType('Option', [provType(pr.key)]),
        })),
        ...anatomy.fields,
        ...b.tasks.map((t) => ({
          name: `owned_task_${t.index}`,
          type: rType('ot::OwnedTaskGroup', [
            rType('Self'),
            ty(t.retType),
            rType('p::SegmentFailure'),
          ]),
        })),
        ...sites.map((s, si) => ({
          name: `child_${si}`,
          type: rType('Option', [
            {
              kind: 'tuple',
              items: [rType('Str'), rType('g::Entity', [rType(mod.body(s.component).name)])],
            },
          ]),
        })),
      ]
    : [...storage!.fields, ...scopeFields];
  items.push({ kind: 'struct', vis: 'pub', name: N, fields: { kind: 'named', fields } });

  // Tasks facade.
  if (b.tasks.length > 0) {
    items.push(
      {
        kind: 'struct',
        vis: 'pub',
        name: `${N}Tasks`,
        generics: [lt('a')],
        fields: {
          kind: 'named',
          fields: [{ name: 'owner', type: { kind: 'ref', lifetime: 'a', to: rType(N) } }],
        },
      },
      {
        kind: 'impl',
        self: rType(`${N}Tasks`, [lt('_')]),
        items: b.tasks.map((t) =>
          pubFn(
            t.name,
            [selfRef()],
            rType('Option', [
              rType('ot::TaskHandle', [rType(N), ty(t.retType), rType('p::SegmentFailure')]),
            ]),
            {
              stmts: [],
              tail: rMethod(rField(rField(selfPath, 'owner'), `owned_task_${t.index}`), 'latest'),
            }
          )
        ),
      }
    );
  }

  // Actions facade.
  if (facade) {
    const owner = rField(selfPath, 'owner'),
      ctxField = rField(selfPath, 'cx');
    /** Asks the text control, answers whether it did, and hands its facts to the edit callback. */
    const textCommand = (
      name: string,
      method: 'reset_value' | 'set_selection',
      params: ReturnType<typeof param>[],
      args: ReturnType<typeof rPath>[]
    ) =>
      pubFn(rustName(name), [selfRef(true), ...params], rType('bool'), {
        stmts: [
          ...(scoped
            ? [
                stmt({
                  kind: 'if',
                  cond: inactive(owner),
                  then: { stmts: [returnStmt({ kind: 'bool', value: false })] },
                }),
              ]
            : []),
          {
            kind: 'let',
            pat: {
              kind: 'tuple',
              items: [
                rIdent('accepted'),
                caps.textControl!.callback ? rIdent('facts') : { kind: 'wild' },
              ],
            },
            init: rMethod(rField(owner, 'text_control'), method, [...args, ctxField]),
          },
          ...(caps.textControl!.callback
            ? [
                stmt({
                  kind: 'if',
                  cond: { kind: 'let', pat: somePat(rIdent('facts')), expr: rPath('facts') },
                  then: {
                    stmts: [stmt(rMethod(owner, '__pui_text_edit', [ctxField, rPath('facts')]))],
                  },
                }),
              ]
            : []),
          stmt(rMethod(ctxField, 'notify')),
        ],
        tail: rPath('accepted'),
      });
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
        items: [
          ...b.actions.map((a) => {
            const ps = [selfRef(true), ...a.params];
            if (a.type === 'unit') {
              const run =
                queued && !a.synchronous
                  ? enqueue(rPath('__pui_v'), variant(`Action${a.index}`, a.args), rPath('__pui_c'))
                  : rMethod(rPath('__pui_v'), `__pui_action_${a.index}`, [
                      rPath('__pui_c'),
                      ...a.args,
                    ]);
              return pubFn(a.name, ps, outcome, {
                stmts: [],
                tail: rCall('p::dispatch_action', [
                  a.synchronous
                    ? { kind: 'bool', value: false }
                    : scoped
                      ? queued
                        ? {
                            kind: 'binary',
                            op: '&&',
                            left: active(owner),
                            right: idle(owner),
                          }
                        : active(owner)
                      : idle(owner),
                  owner,
                  ctxField,
                  closure(['__pui_v', '__pui_c'], run, true),
                  report(a.mayFail),
                ]),
              });
            }
            const direct = rMethod(
              rMethod(owner, `__pui_value_${a.index}`, [ctxField, ...a.args]),
              'into'
            );
            const submit = rMethod(rPath('owner'), `__pui_submit_value_${a.index}`, [
              cx,
              ...a.args,
              rPath('reply'),
            ]);
            return pubFn(a.name, ps, rType('p::ValueOutcome', [ty(a.type)]), {
              stmts: [
                ...(scoped
                  ? [
                      stmt({
                        kind: 'if',
                        cond: inactive(owner),
                        then: { stmts: [returnStmt(rPath('p::ValueOutcome::Disposed'))] },
                      }),
                    ]
                  : []),
                stmt({
                  kind: 'if',
                  cond: queued
                    ? {
                        kind: 'binary',
                        op: '&&',
                        left: idle(owner),
                        right: {
                          kind: 'unary',
                          op: '!',
                          expr: rCall('p::is_delivering', [ctxField]),
                        },
                      }
                    : { kind: 'unary', op: '!', expr: rCall('p::is_delivering', [ctxField]) },
                  then: { stmts: [returnStmt(direct)] },
                }),
              ],
              tail: rCall('p::queue_value', [
                idle(owner),
                owner,
                ctxField,
                closure(['owner', 'cx', 'reply'], submit, true),
              ]),
            });
          }),
          ...(caps.focusCommand
            ? [
                pubFn(
                  rustName(caps.focusCommand),
                  [
                    selfRef(true),
                    param('window', { kind: 'ref', mut: true, to: rType('g::Window') }),
                  ],
                  undefined,
                  {
                    stmts: [
                      { kind: 'let', pat: rIdent('view'), init: rBorrow(rDeref(owner)) },
                      ...(focusBlockCallsHelper(ctx)
                        ? [rMethod(rPath('view'), '__pui_unfocusable')]
                        : focusBlocks(ctx)
                      ).map((cond) => stmt({ kind: 'if', cond, then: { stmts: [returnStmt()] } })),
                      { kind: 'let', pat: rIdent('cx'), init: mutBorrow(rDeref(ctxField)) },
                      focusTarget(),
                    ],
                  }
                ),
              ]
            : []),
          ...(caps.focusBlurCommand
            ? [
                pubFn(
                  rustName(caps.focusBlurCommand),
                  [
                    selfRef(true),
                    param('window', { kind: 'ref', mut: true, to: rType('g::Window') }),
                  ],
                  undefined,
                  {
                    stmts: [
                      { kind: 'let', pat: rIdent('view'), init: rBorrow(rDeref(owner)) },
                      stmt({
                        kind: 'if',
                        cond: rMethod(rField(rPath('view'), 'focus_handle'), 'is_focused', [
                          rPath('window'),
                        ]),
                        then: {
                          stmts: [
                            {
                              kind: 'let',
                              pat: rIdent('cx'),
                              init: mutBorrow(rDeref(ctxField)),
                            },
                            stmt(rMethod(rPath('window'), 'blur', [rPath('cx')])),
                          ],
                        },
                      }),
                    ],
                  }
                ),
              ]
            : []),
          ...(caps.media?.kind === 'file-picker' && caps.media.meta?.reset
            ? [
                pubFn(rustName(caps.media.meta.reset), [selfRef(true)], undefined, {
                  stmts: [stmt(rMethod(rField(owner, 'media'), 'reset', [ctxField]))],
                }),
              ]
            : []),
          ...(caps.textControl?.resetCommand
            ? [
                textCommand(
                  caps.textControl.resetCommand,
                  'reset_value',
                  [param('value', rType('Option', [rType('String')]))],
                  [rMethod(rPath('value'), 'as_deref')]
                ),
              ]
            : []),
          ...(caps.textControl?.selectCommand
            ? [
                textCommand(
                  caps.textControl.selectCommand,
                  'set_selection',
                  [param('anchor', rType('f64')), param('focus', rType('f64'))],
                  [rPath('anchor'), rPath('focus')]
                ),
              ]
            : []),
        ],
      }
    );
  }

  return items;
}

export function buildProjectionFn(ctx: GpuiComponentContext): Item {
  const { b, N, x, projection, projected } = ctx;
  return pubFn('projection', [selfRef()], projection, {
    stmts: [],
    tail: {
      kind: 'struct',
      path: path(`${N}Projection`),
      fields: projected.map((p) => ({ name: p.name, value: x.own(b.value(p.fn, 'self'), p.type) })),
    },
  });
}

/** Reads what the glass of the root showed last. */
export const buildGlassReport = (ctx: GpuiComponentContext): Item[] =>
  ctx.caps.material
    ? [
        pubFn(
          'glass_report',
          [selfRef()],
          rType('Option', [rType('p::glass::Report')]),
          { stmts: [], tail: rMethod(rField(selfPath, 'glass'), 'report') },
          { doc: 'What the material of this part showed in its last frame, and why.' }
        ),
      ]
    : [];

/** Direct (non-scoped, non-rooted) `new` and `with_<capture>` constructors. */
export function buildDirectConstructionMethods(ctx: GpuiComponentContext): Item[] {
  const { b, captures, caps, storage, resolvePropsInit, slotDoc, leased } = ctx;
  return [
    pubFn('new', storage!.ctorParams, rType('Self'), {
      stmts: [
        ...resolvePropsInit(rPath('None')),
        ...b.fieldInits(),
        ...b.observerInits(),
        ...gpuiGeometryInitStmts(b, caps),
        ...gpuiAxisInitStmts(b, caps),
        ...gpuiTextControlInitStmts(b, caps),
        ...gpuiScrollInitStmts(b, caps),
      ],
      tail: {
        kind: 'struct',
        path: path('Self'),
        fields: [
          ...storage!.ctorFields,
          ...(leased
            ? [{ name: 'view_epoch', value: rCall('p::view_epoch::ViewEpoch::default') }]
            : []),
        ],
      },
    }),
    ...captures.map(({ name, bounds }) =>
      pubFn(
        `with_${name}`,
        [
          { kind: 'self', mut: true },
          param(name[0]!, { kind: 'impl', bounds: [...bounds, lt('static')] }),
        ],
        rType('Self'),
        {
          stmts: [
            assign(rField(selfPath, name), rCall('Some', [rCall('Box::new', [rPath(name[0]!)])])),
          ],
          tail: selfPath,
        },
        slotDoc(name)
      )
    ),
  ];
}

/** Non-scoped `set_props` method (shared by plain and rooted components). */
export function buildUnscopedSetPropsMethod(
  ctx: GpuiComponentContext,
  changed: Expr | undefined
): Item {
  const {
    N,
    queued,
    hasEntries,
    rawPropsName,
    setPropsReturn,
    enqueue,
    variant,
    accept,
    fixedChecks,
    fixedResult,
  } = ctx;
  const checks = fixedChecks((err) => [returnStmt(rCall('Err', [err]))]);
  const setProps: Block = queued
    ? {
        stmts: checks,
        tail: fixedResult(enqueue(selfPath, variant('Props', [rPath(rawPropsName)]), cx)),
      }
    : {
        stmts: [...checks, ...accept(false, changed)],
        tail: fixedResult(hasEntries ? rPath('ActionOutcome::Committed') : undefined),
      };
  return pubFn(
    'set_props',
    [selfRef(true), param(rawPropsName, rType(`${N}Props`)), param('cx', cxType)],
    setPropsReturn,
    setProps
  );
}

/** Fallback prop resolution helper `__pui_resolve_props`. */
export function buildResolvePropsMethod(ctx: GpuiComponentContext): Item {
  const { b, body, N, x, types, resolvedPropsType } = ctx;
  return fn(
    '__pui_resolve_props',
    [
      param('raw', rType(`${N}Props`)),
      param('prev', rType('Option', [{ kind: 'ref', to: resolvedPropsType }])),
    ],
    resolvedPropsType,
    {
      stmts: [],
      tail: {
        kind: 'struct',
        path: path(`${N}ResolvedProps`),
        fields: body.props.map((p, i) => {
          const id = b.propIds[i]!;
          if (!p.empty) return { name: id, value: rField(rPath('raw'), id) };
          const { inner, presence } = inputShape(b.unit.ir, p);
          const makeDefaultVal = () =>
            presence
              ? rPath('None')
              : x.own(x.expr({ kind: 'lit', value: p.default! }, emptyEnv), p.type);
          const prevVal = types.copy(p.type)
            ? rField(rPath('prev'), id)
            : rMethod(rField(rPath('prev'), id), 'clone');
          const fallbackExpr: Expr = {
            kind: 'match',
            on: rPath('prev'),
            arms: [
              { pat: somePat(rIdent('prev')), body: prevVal },
              { pat: nonePat, body: makeDefaultVal() },
            ],
          };
          const some = (value: Expr) => (presence ? rCall('Some', [value]) : value);
          let guard: Expr | undefined;
          if (p.options) {
            guard = rMethod(
              { kind: 'array', items: p.options.map((opt) => x.text(opt)) },
              'contains',
              [rBorrow(rMethod(rPath('v'), 'as_str'))]
            );
          } else if (inner === 'number' || p.empty === 'accept') {
            guard = p.constraints
              ? { kind: 'unary', op: '!', expr: rustNumberInvalid(rPath('v'), p.constraints) }
              : rMethod(rPath('v'), 'is_finite');
          } else if (types.data(inner)?.kind === 'number-list') {
            guard = p.constraints
              ? {
                  kind: 'unary',
                  op: '!',
                  expr: rustNumberListInvalid(rBorrow(rPath('v')), p.constraints),
                }
              : rMethod(rMethod(rPath('v'), 'iter'), 'all', [
                  {
                    kind: 'closure',
                    params: [{ pat: rIdent('item') }],
                    body: rMethod(rDeref(rPath('item')), 'is_finite'),
                  },
                ]);
          }
          return {
            name: id,
            value: {
              kind: 'match',
              on: rField(rPath('raw'), id),
              arms: [
                { pat: nonePat, body: makeDefaultVal() },
                {
                  pat: somePat(somePat(rIdent('v'))),
                  ...(guard ? { guard } : {}),
                  body: some(p.empty === 'accept' ? rCall('Some', [rPath('v')]) : rPath('v')),
                },
                ...(p.empty === 'accept'
                  ? [{ pat: somePat(nonePat), body: some(rPath('None')) }]
                  : []),
                {
                  pat: guard ? somePat({ kind: 'wild' }) : somePat(nonePat),
                  body: fallbackExpr,
                },
              ],
            },
          };
        }),
      },
    }
  );
}

/** `tasks()` and `actions()` facade accessors on the entity impl. */
export function buildFacadeAccessorMethods(ctx: GpuiComponentContext): Item[] {
  const { b, N, facade } = ctx;
  const methods: Item[] = [];
  if (b.tasks.length > 0)
    methods.push(
      pubFn('tasks', [selfRef()], rType(`${N}Tasks`, [lt('_')]), {
        stmts: [],
        tail: {
          kind: 'struct',
          path: path(`${N}Tasks`),
          fields: [{ name: 'owner', value: selfPath }],
        },
      })
    );
  if (facade && focusBlockCallsHelper(ctx))
    methods.push(
      fn('__pui_unfocusable', [selfRef()], rType('bool'), {
        stmts: [{ kind: 'let', pat: rIdent('view'), init: selfPath }],
        tail: focusBlocks(ctx).reduce((left, right) => rBin('||', left, right)),
      })
    );
  if (ctx.caps.focusesSelf)
    methods.push(
      fn('__pui_focus_self', [selfRef(), param('cx', cxType)], undefined, {
        stmts: [
          ...(ctx.caps.focusBlocks.length
            ? [
                { kind: 'let' as const, pat: rIdent('view'), init: selfPath },
                stmt({
                  kind: 'if',
                  cond: focusBlocks(ctx).reduce((left, right) => rBin('||', left, right)),
                  then: { stmts: [returnStmt()] },
                }),
              ]
            : []),
          stmt(rCall('p::focus_self', [rBorrow(rField(selfPath, 'focus_handle')), rPath('cx')])),
        ],
      })
    );
  const aligned = ctx.caps.positioning?.meta?.targetAlignment;
  if (aligned) {
    const status = b.body.behaviors.find(({ binding }) => binding.id === aligned)!.params[0]?.type;
    methods.push(
      fn('__pui_unaligned', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: [
          ...(ctx.scoped
            ? [stmt({ kind: 'if', cond: ctx.inactive(selfPath), then: { stmts: [returnStmt()] } })]
            : []),
          dispatchGpuiEntry(
            b,
            aligned,
            selfPath,
            status
              ? [
                  taggedCase(
                    b,
                    status,
                    'unavailable',
                    rCall('String::from', [rStr('unsupported-host')])
                  ),
                ]
              : []
          ),
        ],
      })
    );
  }
  if (facade)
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
            fields: [{ name: 'owner', value: selfPath }, { name: 'cx' }],
          },
        },
        { generics: [lt('a'), lt('app')] }
      )
    );
  return methods;
}
