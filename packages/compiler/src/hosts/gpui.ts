/** GPUI bindings for lowered native Rust components: entity state, construction, scoped
 * keyed child composition, props, appearance, the actions facade and the render tree.
 * Storage, event and capability bindings are delegated to `./gpui-bindings.ts` where shared;
 * scoped lifecycle and keyed child composition remain in this owner shell.
 * Behaviors arrive already lowered. */
import {
  capabilityOf,
  type EventConnection,
  type InputBinding,
  type HtmlView,
  type SourceSpan,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Pat,
  type Stmt,
  type Type,
} from '../emit/rust-ast.ts';
import {
  rBool,
  rBorrow,
  rCall,
  rDeref,
  rField,
  rIdent,
  rMethod,
  rPath,
  rStr,
  rType,
} from '../emit/rust-data.ts';
import type { RustEnv, Val } from '../emit/rust-expr.ts';
import { NATIVE_POINTER_EVENTS, type RustBody, type RustHost, type RustModule } from '../emit/rust-local.ts';
import {
  applyGpuiPostChildCapabilities,
  applyGpuiPreChildCapabilities,
  bindGpuiElementEvents,
  gpuiClosure as closure,
  gpuiDisabledFn,
  gpuiElementButtonRole,
  gpuiEntityStorage,
  gpuiNeedsStatefulId,
  gpuiReportFailure as report,
  gpuiStorage,
  resolveGpuiCapabilities,
  wrapGpuiElement,
} from './gpui-bindings.ts';

const stmt = (expr: Expr): Stmt => ({ kind: 'expr', expr });
const assign = (left: Expr, right: Expr): Stmt => stmt({ kind: 'binary', op: '=', left, right });
const returnStmt = (value?: Expr): Stmt => stmt({ kind: 'return', value });
const mutBorrow = (expr: Expr): Expr => ({ kind: 'unary', op: '&mut', expr });
const tuplePat = (...items: Pat[]): Pat => ({ kind: 'tuple', items });
const somePat = (item: Pat): Pat => ({ kind: 'tupleStruct', path: path('Some'), items: [item] });
const nonePat: Pat = { kind: 'path', path: path('None') };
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
const cxRefType: Type = { kind: 'ref', to: rType('Cx', [rType('Self')]) };
const appType: Type = { kind: 'ref', mut: true, to: rType('g::App') };
const scopeRef: Type = { kind: 'ref', to: rType('ContextScope') };
const missingCtx = rType('MissingContext');
const staticStr: Type = { kind: 'ref', lifetime: 'static', to: rType('str') };
const sty: Type = { kind: 'ref', mut: true, to: rType('Sty') };
const fnBound = (params: Type[]) => ({
  kind: 'path' as const,
  path: { segments: [{ name: 'Fn', fn: { params } }] },
});
const outcome = rType('ActionOutcome');
const notify = stmt(rMethod(cx, 'notify'));
const node = rPath('node');
const setNode = (value: Expr) => assign(node, value);

function scopeItems(mod: RustModule): Item[] {
  if (!mod.scoped) return [];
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
  if (mod.unitStyled) {
    items.push({
      kind: 'impl',
      self: missingCtx,
      items: [
        {
          kind: 'const',
          vis: 'pub',
          name: 'GPUI_STYLE_RESOLVER',
          type: staticStr,
          value: { kind: 'str', value: 'gpui:host/style-resolver' },
        },
      ],
    });
  }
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
  const self = rPath('self');
  const scopeMethods: Item[] = [];
  if (mod.unitStyled) {
    items.push({
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone'),
      name: 'ContextScope',
      fields: {
        kind: 'named',
        fields: [{ name: 'resolve_token', type: rType('Option', [rType('Res')]) }],
      },
    });
    scopeMethods.push(
      pubFn(
        'new',
        [
          param('r', {
            kind: 'impl',
            bounds: [fnBound([{ kind: 'ref', to: rType('str') }, sty]), lt('static')],
          }),
        ],
        rType('Self'),
        {
          stmts: [],
          tail: {
            kind: 'struct',
            path: path('Self'),
            fields: [
              {
                name: 'resolve_token',
                value: rCall('Some', [rCall('::std::rc::Rc::new', [rPath('r')])]),
              },
            ],
          },
        }
      ),
      fn('same', [selfRef(), param('o', { kind: 'ref', to: rType('Self') })], rType('bool'), {
        stmts: [],
        tail: {
          kind: 'match',
          on: {
            kind: 'tuple',
            items: [
              rBorrow(rField(self, 'resolve_token')),
              rBorrow(rField(rPath('o'), 'resolve_token')),
            ],
          },
          arms: [
            {
              pat: tuplePat(somePat(rIdent('a')), somePat(rIdent('b'))),
              body: rCall('::std::rc::Rc::ptr_eq', [rPath('a'), rPath('b')]),
            },
            { pat: tuplePat(nonePat, nonePat), body: rBool(true) },
            { pat: { kind: 'wild' }, body: rBool(false) },
          ],
        },
      }),
      fn('withdraw', [selfRef(true), param('cx', appType)], undefined, {
        stmts: [
          stmt({
            kind: 'if',
            cond: {
              kind: 'let',
              pat: somePat(rIdent('r')),
              expr: rMethod(rField(self, 'resolve_token'), 'take'),
            },
            then: {
              stmts: [
                stmt({
                  kind: 'if',
                  cond: {
                    kind: 'binary',
                    op: '==',
                    left: rCall('::std::rc::Rc::strong_count', [rBorrow(rPath('r'))]),
                    right: { kind: 'int', value: 1 },
                  },
                  then: { stmts: [stmt(rCall('p::release_after_update', [cx, rPath('r')]))] },
                }),
              ],
            },
          }),
        ],
      })
    );
  } else {
    items.push(
      {
        kind: 'struct',
        vis: 'pub',
        attrs: derive('Clone'),
        name: 'ContextScope',
        fields: { kind: 'named', fields: [] },
      },
      {
        kind: 'impl',
        trait: path('Default'),
        self: rType('ContextScope'),
        items: [
          fn('default', [], rType('Self'), {
            stmts: [],
            tail: { kind: 'struct', path: path('Self'), fields: [] },
          }),
        ],
      }
    );
    scopeMethods.push(
      fn('same', [selfRef(), param('o', { kind: 'ref', to: rType('Self') })], rType('bool'), {
        stmts: [],
        tail: rBool(true),
      }),
      fn('withdraw', [selfRef(true), param('cx', appType)], undefined, { stmts: [] })
    );
  }
  items.push({ kind: 'impl', self: rType('ContextScope'), items: scopeMethods });
  return items;
}

function component(b: RustBody, mod: RustModule): Item[] {
  const { body, name: N, ty, x, types } = b;
  const scoped = mod.scoped;
  const sites = b.childSites;
  const projection = rType(`${N}Projection`);
  const appearance: Type = {
    kind: 'dyn',
    bounds: [fnBound([{ kind: 'ref', to: projection }, sty])],
  };
  const caps = resolveGpuiCapabilities(body, b.info);
  const styled = b.styled;
  const focus = caps.focus;
  const storage = scoped ? undefined : gpuiEntityStorage(b, appearance, caps);
  const self = rPath('self');
  const items: Item[] = [];
  // A serialized body runs every entry and input publication behind one queue.
  const queued = !scoped && b.info.serialized;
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
  if (sites.length > 1) items.push(emitter(rType('ChildKeyConflict'), N));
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

  // Entity state. The shared binding helper owns direct GPUI storage; scoped bodies add their
  // lifecycle and keyed child state around the same props and field places.
  const fields = scoped
    ? [
        { name: 'props', type: rType(`${N}Props`) },
        { name: 'appearance', type: rType('Option', [rType('Box', [appearance])]) },
        ...body.fields.map((f, i) => ({ name: `field_${i}`, type: ty(f.binding.type) })),
        ...(focus ? [{ name: 'focus_handle', type: rType('g::FocusHandle') }] : []),
        { name: 'scope', type: rType('ContextScope') },
        { name: 'retired', type: rType('bool') },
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
    : storage!.fields;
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
                scoped ? { kind: 'unary', op: '!', expr: rField(owner, 'retired') } : rBool(true),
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
              ...(scoped
                ? [
                    stmt({
                      kind: 'if',
                      cond: rField(owner, 'retired'),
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
                      right: { kind: 'unary', op: '!', expr: rCall('p::is_delivering', [ctx]) },
                    }
                  : { kind: 'unary', op: '!', expr: rCall('p::is_delivering', [ctx]) },
                then: { stmts: [returnStmt(direct)] },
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

  const retiredGuard = (value?: Expr): Stmt =>
    stmt({
      kind: 'if',
      cond: rField(self, 'retired'),
      then: { stmts: [returnStmt(value)] },
    });

  // Construction, appearance, scoped lifecycle, projection and props.
  const changed = b.propsChanged();
  const hasEntries = b.entries.length > 0;
  const projectionFn = pubFn('projection', [selfRef()], projection, {
    stmts: [],
    tail: {
      kind: 'struct',
      path: path(`${N}Projection`),
      fields: projected.map((p) => ({ name: p.name, value: x.own(b.value(p.fn, 'self')) })),
    },
  });
  const accept = (deliver: boolean): Stmt[] =>
    changed
      ? [
          { kind: 'let', pat: rIdent('changed'), init: changed },
          assign(rField(self, 'props'), rPath('props')),
          stmt({
            kind: 'if',
            cond: rPath('changed'),
            then: {
              stmts: deliver
                ? [
                    stmt(rCall('p::begin_delivery', [cx])),
                    ...b.acceptInputs(),
                    notify,
                    mark(self, true),
                  ]
                : [...b.acceptInputs(), notify],
            },
          }),
        ]
      : [assign(rField(self, 'props'), rPath('props'))];
  if (scoped) {
    const obsRel = sites.length > 0 || mod.unitStyled;
    const preflight = (span: SourceSpan | undefined): Stmt[] =>
      span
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
        : [];
    const childPropExpr = (
      site: (typeof sites)[number],
      childBody: RustBody,
      cp: InputBinding
    ): Expr => {
      const sup = site.props.find((sp) => sp.name === cp.name);
      if (!sup) {
        if (cp.default) return x.own(x.expr({ kind: 'lit', value: cp.default }, emptyEnv));
        if (types.data(cp.type)?.kind === 'presence') return rPath('None');
        throw new Error(`Missing required child prop ${cp.name} for ${childBody.name}`);
      }
      const val = b.value(sup.fn, 'self');
      if (cp.type === 'text' && types.data(val.t)?.kind === 'text-literal')
        return rCall('String::from', [rMethod(val.e, 'as_str')]);
      return x.own(val);
    };
    const app = rPath('app');
    const releaseStmts: Stmt[] = [
      stmt({
        kind: 'if',
        cond: rCall('::core::mem::replace', [mutBorrow(rField(self, 'retired')), rBool(true)]),
        then: { stmts: [returnStmt()] },
      }),
      ...sites.map((_, si) =>
        stmt({
          kind: 'if',
          cond: {
            kind: 'let',
            pat: somePat(tuplePat({ kind: 'wild' }, rIdent('ch'))),
            expr: rMethod(rField(self, `child_${si}`), 'take'),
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
      stmt(rMethod(rField(self, 'scope'), 'withdraw', [app])),
      stmt(rCall('p::replace_opt', [app, mutBorrow(rField(self, 'appearance')), rPath('None')])),
    ];
    const mountClosure: Expr = {
      kind: 'closure',
      params: [{ pat: rIdent('cx') }],
      body: {
        kind: 'block',
        block: {
          stmts: [
            ...b.fieldInits(),
            ...(obsRel ? [stmt(rCall('Self::__pui_observe_release', [cx]))] : []),
            {
              kind: 'let',
              pat: rIdent('owner', sites.length > 0),
              init: {
                kind: 'struct',
                path: path('Self'),
                fields: [
                  { name: 'props' },
                  { name: 'appearance', value: rPath('None') },
                  ...body.fields.map((_, i) => ({ name: `field_${i}` })),
                  ...(focus ? [{ name: 'focus_handle', value: rMethod(cx, 'focus_handle') }] : []),
                  { name: 'scope', value: rMethod(rPath('scope'), 'clone') },
                  { name: 'retired', value: rBool(false) },
                  ...sites.map((_, si) => ({ name: `child_${si}`, value: rPath('None') })),
                ],
              },
            },
            ...(sites.length > 0
              ? [stmt(rMethod(rPath('owner'), '__pui_children', [cx]))]
              : []),
          ],
          tail: rPath('owner'),
        },
      },
    };
    const syncChangedThen: Block = changed
      ? {
          stmts: [
            { kind: 'let', pat: rIdent('c'), init: changed },
            assign(rField(self, 'props'), rPath('props')),
          ],
          tail: { kind: 'binary', op: '||', left: rPath('moved'), right: rPath('c') },
        }
      : {
          stmts: [assign(rField(self, 'props'), rPath('props'))],
          tail: rPath('moved'),
        };
    methods.push(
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
      fn('__pui_retire', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: [stmt(rMethod(self, '__pui_release', [cx]))],
      }),
      pubFn(
        'mount',
        [param('props', rType(`${N}Props`)), param('scope', scopeRef), param('app', appType)],
        rType('Result', [rType('g::Entity', [rType('Self')]), missingCtx]),
        {
          stmts: preflight(b.reqStyle),
          tail: rCall('Ok', [
            rCall('Self::__pui_mount', [rPath('props'), rPath('scope'), app]),
          ]),
        }
      ),
      fn(
        '__pui_mount',
        [param('props', rType(`${N}Props`)), param('scope', scopeRef), param('app', appType)],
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
      pubFn(
        'set_appearance',
        [
          selfRef(true),
          param('style', { kind: 'impl', bounds: [...appearance.bounds, lt('static')] }),
          param('cx', cxType),
        ],
        undefined,
        {
          stmts: [
            stmt({
              kind: 'if',
              cond: rField(self, 'retired'),
              then: {
                stmts: [
                  stmt(rCall('p::release_after_update', [cx, rPath('style')])),
                  returnStmt(),
                ],
              },
            }),
            ...(!obsRel
              ? [
                  stmt({
                    kind: 'if',
                    cond: rMethod(rField(self, 'appearance'), 'is_none'),
                    then: { stmts: [stmt(rCall('Self::__pui_observe_release', [cx]))] },
                  }),
                ]
              : []),
            stmt(
              rCall('p::replace_opt', [
                cx,
                mutBorrow(rField(self, 'appearance')),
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
          fields: mod.unitStyled
            ? [
                {
                  name: 'resolve_token',
                  value: rMethod(rField(rField(self, 'scope'), 'resolve_token'), 'clone'),
                },
              ]
            : [],
        },
      }),
      pubFn(
        'rebind',
        [selfRef(true), param('scope', scopeRef), param('cx', cxType)],
        rType('Result', [{ kind: 'tuple', items: [] }, missingCtx]),
        {
          stmts: [
            ...preflight(b.reqStyle),
            stmt({
              kind: 'if',
              cond: { kind: 'unary', op: '!', expr: rField(self, 'retired') },
              then: {
                stmts: [
                  stmt(
                    rMethod(self, '__pui_sync', [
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
                    cond: rMethod(rField(self, 'scope'), 'same', [rPath('scope')]),
                    then: { stmts: [], tail: rBool(false) },
                    else: {
                      stmts: [
                        stmt(rMethod(rField(self, 'scope'), 'withdraw', [cx])),
                        assign(rField(self, 'scope'), rMethod(rPath('scope'), 'clone')),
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
                cond: { kind: 'let', pat: somePat(rIdent('props')), expr: rPath('pr') },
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
                stmts: [
                  ...b.acceptInputs(),
                  stmt(rMethod(self, '__pui_refresh', [rPath('moved'), cx])),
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
            ...(sites.length > 0
              ? b.reactiveChildren
                ? [stmt(rMethod(self, '__pui_children', [cx]))]
                : [
                    stmt({
                      kind: 'if',
                      cond: rPath('moved'),
                      then: { stmts: [stmt(rMethod(self, '__pui_children', [cx]))] },
                    }),
                  ]
              : []),
          ],
        }
      )
    );
    if (sites.length > 0) {
      const childStmts: Stmt[] = [retiredGuard()];
      const byTarget = new Map<number, number[]>();
      sites.forEach((s, si) => {
        const keyVal = b.value(s.key, 'self');
        const keyArg =
          types.data(keyVal.t)?.kind === 'text-literal' ? rMethod(keyVal.e, 'as_str') : keyVal.e;
        childStmts.push({
          kind: 'let',
          pat: rIdent(`key_${si}`),
          init: rCall('Str::from', [keyArg]),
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
        init: rMethod(self, 'child_scope'),
      });
      for (const [ci, indices] of byTarget) {
        childStmts.push({
          kind: 'let',
          pat: rIdent(`prev_${ci}`, true),
          init: {
            kind: 'array',
            items: indices.map((si) => rMethod(rField(self, `child_${si}`), 'take')),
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
                  rField(self, `child_${si}`),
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
          param('props', rType(`${N}Props`)),
          param('scope', scopeRef),
          param('cx', cxType),
        ],
        undefined,
        {
          stmts: [
            stmt(
              rMethod(self, '__pui_sync', [
                rCall('Some', [rPath('scope')]),
                rCall('Some', [rPath('props')]),
                cx,
              ])
            ),
          ],
        }
      ),
      projectionFn,
      pubFn(
        'set_props',
        [selfRef(true), param('props', rType(`${N}Props`)), param('cx', cxType)],
        hasEntries ? outcome : undefined,
        {
          stmts: [
            retiredGuard(hasEntries ? rPath('ActionOutcome::Disposed') : undefined),
            stmt(rMethod(self, '__pui_sync', [rPath('None'), rCall('Some', [rPath('props')]), cx])),
          ],
          tail: hasEntries ? rPath('ActionOutcome::Committed') : undefined,
        }
      )
    );
  } else {
    methods.push(
      pubFn('new', storage!.ctorParams, rType('Self'), {
        stmts: b.fieldInits(),
        tail: { kind: 'struct', path: path('Self'), fields: storage!.ctorFields },
      }),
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
      projectionFn
    );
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
  }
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
    items.push({
      kind: 'enum',
      name: `${N}Command`,
      variants: [
        { name: 'Props', fields: { kind: 'tuple', fields: [{ type: rType(`${N}Props`) }] } },
        ...b.entries.map((e) => ({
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
            ...b.entries.map((e) =>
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
      const entryBody: Block = scoped
        ? {
            stmts: [retiredGuard(rPath('ActionOutcome::Disposed')), ...a.body.stmts],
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
                    cond: rField(self, 'retired'),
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
                    cond: publishing(self),
                    then: {
                      stmts: [
                        stmt(
                          rMethod(rField(rField(self, 'publication'), 'q'), 'push_back', [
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
                rMethod(self, `__pui_value_${a.index}`, [cx, ...a.args]),
              ])
            ),
          ],
        }
      )
    );
  }

  // Render tree: text values are read first, then element builders in view order.
  // Text under a button is its bare label child and names it unless `accessible.name` overrides.
  const texts: Stmt[] = [];
  const labels: string[] = [];
  let seq = 0;
  const pointerButtons = (event: string): Expr =>
    event === 'pointer.move'
      ? {
          kind: 'if',
          cond: rMethod(rField(rPath('ev'), 'pressed_button'), 'is_some'),
          then: { stmts: [], tail: rStr('active') },
          else: { stmts: [], tail: rStr('none') },
        }
      : event === 'pointer.down'
        ? rStr('active')
        : event === 'pointer.up'
          ? rStr('unknown')
          : rField(rPath('ev'), 'buttons');
  const pointerRecord = (event: string, payloadType: ValueType): Expr => {
    const index = b.types.index(payloadType);
    const record = b.types.record(payloadType);
    const members = b.types.members[index]!;
    const pointerType =
      event === 'pointer.enter' || event === 'pointer.leave' ? 'unknown' : 'mouse';
    return {
      kind: 'struct',
      path: path(b.types.names[index]!),
      fields: record.fields.map((field, j) => ({
        name: members[j]!,
        value: rCall('String::from', [
          field.name === 'pointerButtons' ? pointerButtons(event) : rStr(pointerType),
        ]),
      })),
    };
  };
  const eventStatements = (
    event: string,
    connections: readonly EventConnection[],
    guard?: Expr
  ): Stmt[] => {
    const stmts: Stmt[] = [];
    if (guard)
      stmts.push(
        stmt({
          kind: 'if',
          cond: guard,
          then: { stmts: [stmt({ kind: 'return' })] },
        })
      );
    const inputs: (Val | undefined)[] = [];
    connections.forEach((connection, i) => {
      if (!connection.payload) {
        inputs.push(undefined);
        return;
      }
      const name = `input_${i}`;
      stmts.push({
        kind: 'let',
        pat: rIdent(name),
        init: pointerRecord(event, connection.payload),
      });
      inputs.push({ e: rPath(name), t: connection.payload, owned: true });
    });
    connections.forEach((connection, i) => {
      if (!connection.response) return;
      const when = b.body.behaviors.find((fn) => fn.binding.id === connection.response!.when);
      const arg = inputs[i];
      const args = when && when.params.length > 0 && arg ? [arg] : [];
      stmts.push(
        stmt({
          kind: 'if',
          cond: b.value(connection.response.when, 'view', args).e,
          then: { stmts: [stmt(rMethod(rPath('window'), 'prevent_default'))] },
        })
      );
    });
    connections.forEach((connection, i) => {
      const entry = b.entry(connection.fn);
      const input = inputs[i];
      stmts.push(dispatchEntry(connection.fn, input && entry.params.length > 0 ? [input.e] : []));
    });
    return stmts;
  };
  let childSeq = 0;
  const element = (view: ViewNode, root: boolean, inButton: boolean): Block => {
    const i = seq++;
    const id = i === 0 ? body.name : `${body.name}/${i}`;
    const el = view as HtmlView;
    const rootConnections = root ? (body.connections ?? []) : [];
    const presses = rootConnections.filter((c) => c.event === 'press.commit');
    const pointerConnections = !scoped
      ? rootConnections.filter((c) => NATIVE_POINTER_EVENTS.has(c.event))
      : [];
    const button = gpuiElementButtonRole(el, root, presses, caps);
    const disabledFn = gpuiDisabledFn(el, root, caps);
    const named = labels.length;
    const children = el.children.map((child): { multi: boolean; expr: Expr } => {
      if (child.kind === 'child') {
        seq++;
        const ci = childSeq++;
        return {
          multi: true,
          expr: rMethod(rMethod(rField(self, `child_${ci}`), 'as_ref'), 'map', [
            {
              kind: 'closure',
              params: [{ pat: tuplePat({ kind: 'wild' }, rIdent('c')) }],
              body: rMethod(rPath('c'), 'clone'),
            },
          ]),
        };
      }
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
          return { multi: false, expr: rPath(name) };
        }
        return {
          multi: false,
          expr: rCall('g::Text::new', [elementId(x.text(`${body.name}/${t}`)), rPath(name)]),
        };
      }
      return {
        multi: false,
        expr: { kind: 'block', block: element(child, false, button || inButton) },
      };
    });
    const label = labels.slice(named);
    if (!inButton) labels.length = named;
    let base: Expr = rCall('g::div');
    if (el.tag === 'span' || el.tag === 'i') base = rMethod(rMethod(base, 'flex'), 'flex_row');
    if (gpuiNeedsStatefulId(el, root, button, caps) || (root && pointerConnections.length > 0)) {
      base = rMethod(base, 'id', [
        { kind: 'tuple', items: [x.text(id), rMethod(cx, 'entity_id')] },
      ]);
      if (button || el.tag === 'section')
        base = rMethod(base, 'role', [rPath(button ? 'g::Role::Button' : 'g::Role::Section')]);
    }
    const lines: Stmt[] = [{ kind: 'let', pat: rIdent('node', true), init: base }];
    const pointerInputs = (): Stmt[] => {
      if (!root || !pointerConnections.length) return [];
      const guard = disabledFn ? b.value(disabledFn, 'view').e : undefined;
      const inputs: Stmt[] = [];
      const pointerListener = (
        event: string,
        eventType: Type,
        connections: readonly EventConnection[]
      ): Expr =>
        rMethod(cx, 'listener', [
          {
            kind: 'closure',
            params: [
              { pat: rIdent('view') },
              { pat: rIdent('ev'), type: { kind: 'ref', to: eventType } },
              { pat: rIdent('window') },
              { pat: rIdent('cx') },
            ],
            body: {
              kind: 'block',
              block: { stmts: eventStatements(event, connections, guard) },
            },
          },
        ]);
      for (const [event, method, eventType] of [
        ['pointer.down', 'on_any_mouse_down', 'g::MouseDownEvent'],
        ['pointer.move', 'on_mouse_move', 'g::MouseMoveEvent'],
      ] as const) {
        const connections = pointerConnections.filter((c) => c.event === event);
        if (connections.length)
          inputs.push(
            setNode(
              rMethod(node, method, [
                pointerListener(event, rType(eventType), connections),
              ])
            )
          );
      }
      const up = pointerConnections.filter((c) => c.event === 'pointer.up');
      if (up.length)
        inputs.push(
          stmt(
            rMethod(rMethod(node, 'interactivity'), 'on_any_mouse_up', [
              pointerListener('pointer.up', rType('g::MouseUpEvent'), up),
            ])
          )
        );
      return inputs;
    };
    if (!scoped) {
      lines.push(...applyGpuiPreChildCapabilities(b, el, root, button, label, caps));
      lines.push(...bindGpuiElementEvents(b, el, root, button, disabledFn, presses, caps));
      lines.push(...pointerInputs());
    } else {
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
      const resolveCall = (resolver: Expr): Stmt[] => [
        { kind: 'let', pat: rIdent('tokens'), init: b.value(el.style!, 'self').e },
        stmt({
          kind: 'for',
          pat: rIdent('t'),
          iter: rMethod(rPath('tokens'), 'iter'),
          body: {
            stmts: [stmt(rCall(resolver, [rMethod(rPath('t'), 'as_str'), rMethod(node, 'style')]))],
          },
        }),
      ];
      if (scoped) {
        lines.push(
          stmt({
            kind: 'if',
            cond: {
              kind: 'let',
              pat: somePat(rIdent('r')),
              expr: rBorrow(rField(rField(self, 'scope'), 'resolve_token')),
            },
            then: { stmts: resolveCall(rPath('r')) },
          })
        );
      } else {
        lines.push(...resolveCall(rField(self, 'resolve_token')));
      }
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
      const unavailable: Expr[] = [
        ...(scoped ? [rField(rPath('view'), 'retired')] : []),
        ...(el.disabled ? [b.value(el.disabled, 'view').e] : []),
      ];
      const guard: Stmt[] = unavailable.length
        ? [
            stmt({
              kind: 'if',
              cond: unavailable.reduce((a, c) => ({ kind: 'binary', op: '||', left: a, right: c })),
              then: { stmts: [returnStmt()] },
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
        body: { kind: 'block', block: { stmts: [...guard, ...presses.map(dispatchEntry)] } },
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
    }
    if (!scoped) lines.push(...applyGpuiPostChildCapabilities(b, root, caps));
    for (const child of children)
      lines.push(setNode(rMethod(node, child.multi ? 'children' : 'child', [child.expr])));
    let tail: Expr = wrapGpuiElement(b, root, disabledFn, caps);
    const enters = pointerConnections.filter((c) => c.event === 'pointer.enter');
    const leaves = pointerConnections.filter((c) => c.event === 'pointer.leave');
    if (enters.length || leaves.length) {
      const guard = disabledFn ? b.value(disabledFn, 'view').e : undefined;
      const boundary = rMethod(cx, 'listener', [
        {
          kind: 'closure',
          params: [
            { pat: rIdent('view') },
            {
              pat: rIdent('ev'),
              type: { kind: 'ref', to: rType('p::input_boundary::PointerBoundaryEvent') },
            },
            { pat: rIdent('window') },
            { pat: rIdent('cx') },
          ],
          body: {
            kind: 'block',
            block: {
              stmts: [
                ...(guard
                  ? [
                      stmt({
                        kind: 'if',
                        cond: guard,
                        then: { stmts: [stmt({ kind: 'return' })] },
                      }),
                    ]
                  : []),
                stmt({
                  kind: 'if',
                  cond: rField(rPath('ev'), 'entered'),
                  then: { stmts: eventStatements('pointer.enter', enters) },
                  else: { stmts: eventStatements('pointer.leave', leaves) },
                }),
              ],
            },
          },
        },
      ]);
      tail = rCall('p::input_boundary::pointer_boundary', [tail, boundary]);
    }
    return {
      stmts: lines,
      tail,
    };
  };
  // One delivered commit: the entry runs now, or after the delivery in progress.
  const dispatchEntry = (fnId: string, args: readonly Expr[] = []): Stmt => {
    const e = b.entry(fnId);
    const v = rPath('__pui_v'),
      c = rPath('__pui_c');
    const run: Expr =
      e.type === 'unit'
        ? queued
          ? enqueue(v, variant(`Action${e.index}`, entryArgs(e, ...args)), c)
          : rMethod(v, `__pui_action_${e.index}`, [c, ...args])
        : {
            kind: 'if',
            cond: {
              kind: 'let',
              pat: {
                kind: 'tupleStruct',
                path: path('p::ValueCompletion::Failed'),
                items: [rIdent('f')],
              },
              expr: rMethod(v, `__pui_value_${e.index}`, [c, ...args]),
            },
            then: { stmts: [], tail: rCall('ActionOutcome::Failed', [rPath('f')]) },
            else: { stmts: [], tail: rPath('ActionOutcome::Committed') },
          };
    const call = rCall('p::dispatch_action', [
      scoped ? { kind: 'unary', op: '!', expr: rField(rPath('view'), 'retired') } : rBool(true),
      rPath('view'),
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
              ...(queued ? [mark(rPath('view'), false)] : []),
            ],
          },
        })
      : stmt(call);
  };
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
          tail: root.tail,
        }
      ),
    ],
  };
  items.push({ kind: 'impl', self: rType(N), items: [...methods, ...b.helpers()] }, render);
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
  storage: gpuiStorage,
  repaint: (scoped) =>
    scoped
      ? [stmt(rMethod(rPath('self'), '__pui_refresh', [rBool(false), cx])), notify]
      : [notify],
  committed: () => rPath('ActionOutcome::Committed'),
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
  scope: scopeItems,
  component,
  module: (name, items, mod) => [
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
            group: [{ path: ['self'], alias: 'p' }, { path: ['ActionOutcome'] }],
          },
        },
        {
          kind: 'type',
          name: 'Cx',
          generics: [lt('a'), { kind: 'type', name: 'T' }],
          type: rType('g::Context', [lt('a'), rType('T')]),
        },
        { kind: 'type', name: 'Str', type: rType('g::SharedString') },
        { kind: 'type', name: 'Sty', type: rType('g::StyleRefinement') },
        ...(mod.scoped && mod.unitStyled
          ? [
              {
                kind: 'type' as const,
                name: 'Res',
                type: rType('::std::rc::Rc', [
                  {
                    kind: 'dyn' as const,
                    bounds: [fnBound([{ kind: 'ref', to: rType('str') }, sty])],
                  },
                ]),
              },
            ]
          : []),
        ...items,
      ],
    },
    { kind: 'use', vis: 'pub', tree: { path: ['self', name], glob: true } },
  ],
};
