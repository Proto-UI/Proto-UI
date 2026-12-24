/** GPUI bindings for lowered native Rust components: entity state, construction, scoped
 * keyed child composition, props, appearance, the actions facade and the render tree.
 * Storage, event and capability bindings are delegated to `./gpui-bindings.ts` where shared;
 * scoped lifecycle and keyed child composition remain in this owner shell.
 * Behaviors arrive already lowered. */
import {
  type ComponentIR,
  type EventConnection,
  hasSlot,
  viewNodes,
  type InputBinding,
  type HtmlView,
  type SvgView,
  type GeometryChoice,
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
  type Vis,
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
  RustTypes,
  SHARED_ROOT,
} from '../emit/rust-data.ts';
import { rustNumberInvalid, rustNumberListInvalid } from '../emit/rust-flow.ts';
import type { RustEnv, Val } from '../emit/rust-expr.ts';
import { factsRead } from '../middle.ts';
import type { RustBody, RustHost, RustModule } from '../emit/rust-local.ts';
import { sharedPartItems } from '../emit/rust-anatomy.ts';
import { sharedDeclaration } from '../shared-declarations.ts';
import { GPUI_GLOBAL_POINTER_EVENTS, GPUI_POINTER_EVENTS } from '../targets/gpui-capabilities.ts';
import { svgAttributeName } from '../capabilities.ts';
import { hasGpuiActions, rustName } from '../emit/rust-names.ts';
import {
  applyGpuiPostChildCapabilities,
  applyGpuiPreChildCapabilities,
  bindGpuiElementEvents,
  dispatchGpuiEntry,
  gpuiActivationSurface,
  gpuiClicks,
  gpuiClosure as closure,
  gpuiDisabledFn,
  gpuiElementRole,
  gpuiHasTransition,
  captureFields,
  captureInits,
  gpuiCaptures,
  gpuiEntityStorage,
  gpuiHostFields,
  gpuiGeometryInitStmts,
  gpuiManagesFocus,
  gpuiRootPresses,
  gpuiNamedByContent,
  gpuiNeedsStatefulId,
  gpuiPreferenceStmts,
  gpuiReportFailure as report,
  gpuiStorage,
  resolveGpuiCapabilities,
  gpuiChangingRole,
  gpuiPortal,
  gpuiSlotNames,
  wrapGpuiElement,
  type HostCapture,
} from './gpui-bindings.ts';
import { anatomyBody, sharedScope } from './gpui-anatomy.ts';
import {
  controlLabelField,
  controlLabelInit,
  controlLabelMethods,
  focusTarget,
  presentControlLabel,
  presentsLabel,
} from './gpui-control-label.ts';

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
/** A closure over the view and its context, for a caller that does not fix the view's type. */
const typedClosure = (view: string, body: Expr): Expr => ({
  kind: 'closure',
  params: [
    { pat: rIdent(view), type: { kind: 'ref', mut: true, to: rType('Self') } },
    { pat: rIdent('cx') },
  ],
  body,
});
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

function gpuiSupportUse(items: readonly Item[], hasKeys: boolean): Item[] {
  const hits = new Set<string>(hasKeys ? ['pc'] : []);
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (
      'segments' in value &&
      Array.isArray(value.segments) &&
      !('global' in value && value.global === true)
    ) {
      const first = value.segments[0];
      if (first && typeof first === 'object' && 'name' in first && typeof first.name === 'string') {
        if (
          value.segments.length > 1 &&
          (first.name === 'p' || first.name === 'pc' || first.name === 'ot' || first.name === 'an')
        )
          hits.add(first.name);
        if (first.name === 'ActionOutcome') hits.add('ActionOutcome');
      }
    }
    for (const entry of Object.values(value)) visit(entry);
  };
  visit(items);
  // rustfmt order: `self`, then lower-case names, then types.
  const group: { path: string[]; alias?: string }[] = [
    ...(hits.has('p') ? [{ path: ['self'], alias: 'p' }] : []),
    ...(hits.has('an') ? [{ path: ['anatomy'], alias: 'an' }] : []),
    ...(hits.has('pc') ? [{ path: ['context'], alias: 'pc' }] : []),
    ...(hits.has('ot') ? [{ path: ['owned_tasks'], alias: 'ot' }] : []),
    ...(hits.has('ActionOutcome') ? [{ path: ['ActionOutcome'] }] : []),
  ];
  if (!group.length) return [];
  const tree =
    group.length === 1
      ? group[0]!.path[0] === 'self'
        ? { path: ['proto_ui_gpui_support'], alias: 'p' }
        : {
            path: ['proto_ui_gpui_support', ...group[0]!.path],
            ...(group[0]!.alias ? { alias: group[0]!.alias } : {}),
          }
      : { path: ['proto_ui_gpui_support'], group };
  return [{ kind: 'use', global: true, tree }];
}

function scopeItems(mod: RustModule): Item[] {
  if (!mod.scoped) return [];
  const keys = mod.unit.ir.keys;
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
  const { keyItems, scopeKeyTrait, withMethod } = contextKeyItems(mod);
  items.push(...keyItems);
  const self = rPath('self');
  const shared = sharedScope(mod);
  const scopeFields = [
    ...keys.map((_, k) => ({ name: `provider_${k}`, type: rType('Option', [provType(k)]) })),
    ...shared.fields,
    ...(mod.unitStyled ? [{ name: 'resolve_token', type: rType('Option', [rType('Res')]) }] : []),
  ];
  const sameChecks: Expr[] = [
    ...shared.same,
    ...keys.map(
      (_, k): Expr => ({
        kind: 'binary',
        op: '==',
        left: rField(self, `provider_${k}`),
        right: rField(rPath('o'), `provider_${k}`),
      })
    ),
    ...(mod.unitStyled
      ? [
          {
            kind: 'match' as const,
            on: {
              kind: 'tuple' as const,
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
              { pat: { kind: 'wild' as const }, body: rBool(false) },
            ],
          },
        ]
      : []),
  ];
  const withdrawStmts: Stmt[] = [
    ...shared.withdraw,
    ...keys.map((_, k) => stmt(rMethod(rField(self, `provider_${k}`), 'take'))),
    ...(mod.unitStyled
      ? [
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
        ]
      : []),
  ];
  items.push({
    kind: 'struct',
    vis: 'pub',
    attrs: derive('Clone'),
    name: 'ContextScope',
    fields: { kind: 'named', fields: scopeFields },
  });
  if (!mod.unitStyled) {
    items.push({
      kind: 'impl',
      trait: path('Default'),
      self: rType('ContextScope'),
      items: [
        fn('default', [], rType('Self'), {
          stmts: [],
          tail: {
            kind: 'struct',
            path: path('Self'),
            fields: [
              ...keys.map((_, k) => ({ name: `provider_${k}`, value: rPath('None') })),
              ...shared.inits,
            ],
          },
        }),
      ],
    });
  }
  if (scopeKeyTrait) items.push(scopeKeyTrait);
  const scopeMethods: Item[] = [
    ...(mod.unitStyled
      ? [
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
                  ...keys.map((_, k) => ({ name: `provider_${k}`, value: rPath('None') })),
                  ...shared.inits,
                  {
                    name: 'resolve_token',
                    value: rCall('Some', [rCall('::std::rc::Rc::new', [rPath('r')])]),
                  },
                ],
              },
            }
          ),
        ]
      : []),
    ...(withMethod ? [withMethod] : []),
    ...shared.methods,
    fn('same', [selfRef(), param('o', { kind: 'ref', to: rType('Self') })], rType('bool'), {
      stmts: [],
      tail: sameChecks.length
        ? sameChecks.reduce((l, r) => ({ kind: 'binary', op: '&&', left: l, right: r }))
        : rBool(true),
    }),
    fn('withdraw', [selfRef(true), param('cx', appType)], undefined, { stmts: withdrawStmts }),
  ];
  items.push({ kind: 'impl', self: rType('ContextScope'), items: scopeMethods });
  for (const idx of mod.reachedExterns) {
    const ext = mod.unit.ir.externs[idx]!;
    if (ext.intrinsic) continue;
    const extPath = mod.externPaths.get(ext.name);
    if (!extPath) continue;
    items.push({
      kind: 'const',
      name: `__pui_ext_${idx}`,
      type: {
        kind: 'fn',
        params: [
          ...ext.params.map((p) => mod.types.type(p.type)),
          { kind: 'ref', mut: true, to: rType('g::AsyncApp') },
        ],
        ret: rType('ot::TaskOperation', [mod.types.type(ext.binding.type)]),
      },
      value: rPath(extPath),
    });
  }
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
  const captures = gpuiCaptures(body, appearance.bounds);
  const caps = resolveGpuiCapabilities(body, b.info);
  const focus = caps.focus;
  const slotNames = gpuiSlotNames(body, caps);
  const slotDoc = (name: string) =>
    name === 'content' && slotNames
      ? { doc: 'The text inside is the accessible name. Nested text must be a `gpui::Text`.' }
      : {};
  const hasGeometry = Boolean(caps.geometry);
  const storage = scoped ? undefined : gpuiEntityStorage(b, captures, caps);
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
  // A rooted body mounts into a ContextScope: it reads and provides context and runs its
  // lifecycle hooks. Only a parent's retirement could end it before release, and a root has none.
  const rooted = mod.rooted;
  const keyed = !scoped && b.unit.ir.keys.length > 0;
  const cleanup = b.unmounted.length > 0;
  if (cleanup && !queued)
    throw new Error(`GPUI internal error: ${N} has unmounted hooks outside a publication queue.`);
  const releaseCaptures = (app: Expr): Stmt[] =>
    captures.map(({ name }) =>
      stmt(rCall('p::replace_opt', [app, mutBorrow(rField(self, name)), rPath('None')]))
    );
  /** `observe` registers the release observer with the first capture, when mounting did not. */
  const captureSetters = (guard: (capture: HostCapture) => Stmt[], observe: boolean): Item[] =>
    captures.map((capture) => {
      const { name, param: value, bounds } = capture;
      return pubFn(
        `set_${name}`,
        [
          selfRef(true),
          param(value, { kind: 'impl', bounds: [...bounds, lt('static')] }),
          param('cx', cxType),
        ],
        undefined,
        {
          stmts: [
            ...guard(capture),
            ...(observe
              ? [
                  stmt({
                    kind: 'if',
                    cond: captures
                      .map(({ name: held }): Expr => rMethod(rField(self, held), 'is_none'))
                      .reduce((left, right) => ({ kind: 'binary', op: '&&', left, right })),
                    then: { stmts: [stmt(rCall('Self::__pui_observe_release', [cx]))] },
                  }),
                ]
              : []),
            stmt(
              rCall('p::replace_opt', [
                cx,
                mutBorrow(rField(self, name)),
                rCall('Some', [rCall('Box::new', [rPath(value)])]),
              ])
            ),
            notify,
          ],
        },
        slotDoc(name)
      );
    });
  const inactive = (on: Expr = self): Expr =>
    cleanup
      ? { kind: 'binary', op: '||', left: rField(on, 'retired'), right: rField(on, 'ending') }
      : rField(on, 'retired');
  const active = (on: Expr = self): Expr =>
    cleanup
      ? {
          kind: 'binary',
          op: '&&',
          left: { kind: 'unary', op: '!', expr: rField(on, 'retired') },
          right: { kind: 'unary', op: '!', expr: rField(on, 'ending') },
        }
      : { kind: 'unary', op: '!', expr: rField(on, 'retired') };
  const retiredGuard = (value?: Expr, allowEnding = false): Stmt =>
    stmt({
      kind: 'if',
      cond: allowEnding ? rField(self, 'retired') : inactive(self),
      then: { stmts: [returnStmt(value)] },
    });
  const repaint = repaintStmts(
    b.provides.some((p) => !p.fixed),
    hasGeometry
  );
  // One accepted publication of new inputs, a new scope or a changed context value.
  const publish = (deliver: boolean): Stmt[] =>
    deliver
      ? [
          stmt(rCall('p::begin_delivery', [cx])),
          ...b.acceptInputs(),
          ...b.observeInputs(),
          ...repaint,
          mark(self, true),
        ]
      : [...b.acceptInputs(), ...b.observeInputs(), ...repaint];

  // Props and their constructor.
  const hasFallback = body.props.some((p) => p.empty === 'fallback');
  const rawPropsName = hasFallback ? 'raw_props' : 'props';
  const resolvedPropsType = rType(`${N}ResolvedProps`);
  const resolvePropsInit = (prev: Expr): Stmt[] =>
    hasFallback
      ? [
          {
            kind: 'let',
            pat: rIdent('props'),
            init: rCall('Self::__pui_resolve_props', [rPath(rawPropsName), prev]),
          },
        ]
      : [];
  const required: Param[] = [];
  const inits = body.props.map((p, i) => {
    const id = b.propIds[i]!;
    if (p.empty === 'fallback') return { name: id, value: rPath('None') };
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
            p.empty === 'fallback' ? rType('Option', [rType('Option', [ty(p.type)])]) : ty(p.type),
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
  const keyValue = (k: number) => b.unit.ir.keys[k]!.binding.type;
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

  const contextFieldType = (k: number): Type =>
    b.optionalContexts.has(k)
      ? rType('Option', [rType('pc::BoundContext', [keyType(k)])])
      : rType('pc::BoundContext', [keyType(k)]);
  const boundProvider = (receiver: Expr, k: number): Expr =>
    b.optionalContexts.has(k)
      ? rMethod(rMethod(rField(receiver, `context_${k}`), 'as_ref'), 'and_then', [
          closure(['c'], rMethod(rPath('c'), 'provider')),
        ])
      : rMethod(rField(receiver, `context_${k}`), 'provider');
  const anatomy = anatomyBody(b, mod, inactive);
  const createdNow = b.created.filter(
    ({ index }) => !b.afterFrame.some((entry) => entry.created && entry.index === index)
  );
  // Scoped state: the view epoch, the forwarded scope, bound contexts and own providers.
  const scopeFields = [
    ...(cleanup ? [{ name: 'view_epoch', type: rType('p::view_epoch::ViewEpoch') }] : []),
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
        ...(cleanup
          ? [
              { name: 'view_epoch', type: rType('p::view_epoch::ViewEpoch') },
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

  // Actions facade.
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
              tail: rMethod(rField(rField(self, 'owner'), `owned_task_${t.index}`), 'latest'),
            }
          )
        ),
      }
    );
  }
  const methods: Item[] = [];
  const facade = hasGpuiActions(body);
  if (facade) {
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
        items: [
          ...b.actions.map((a) => {
            const ps = [selfRef(true), ...a.params];
            if (a.type === 'unit') {
              const run = queued
                ? enqueue(rPath('__pui_v'), variant(`Action${a.index}`, a.args), rPath('__pui_c'))
                : rMethod(rPath('__pui_v'), `__pui_action_${a.index}`, [
                    rPath('__pui_c'),
                    ...a.args,
                  ]);
              return pubFn(a.name, ps, outcome, {
                stmts: [],
                tail: rCall('p::dispatch_action', [
                  scoped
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
                      ...caps.focusBlocks.map((fn) =>
                        stmt({
                          kind: 'if',
                          cond: b.value(fn, 'view').e,
                          then: { stmts: [returnStmt()] },
                        })
                      ),
                      { kind: 'let', pat: rIdent('cx'), init: mutBorrow(rDeref(ctx)) },
                      focusTarget(),
                    ],
                  }
                ),
              ]
            : []),
        ],
      }
    );
  }

  // Scoped mount: the scope supplies every required provider before the entity exists, and
  // the mounted body keeps its scope only when the unit has context keys to forward.
  function rootConstruction(): Item[] {
    const missing = b.contexts.filter(
      (k) => !b.optionalContexts.has(k) && !b.requirements.some((r) => r.index === k)
    );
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
              ? rMethod(rMethod(rField(scopeRef, `provider_${k}`), 'as_ref'), 'map', [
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
            ...(hasGeometry ? [stmt(rMethod(rField(self, 'view_geometry'), 'dispose'))] : []),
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
                left: boundProvider(self, k),
                right: rMethod(rField(scopeRef, `provider_${k}`), 'as_ref'),
              },
              then: {
                stmts: [
                  assign(
                    rField(self, `context_${k}`),
                    rMethod(rMethod(rField(scopeRef, `provider_${k}`), 'as_ref'), 'map', [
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
      out.push(
        // The view left its window. The epoch's lease holds the entity through this update,
        // and its effect flush runs every deferred or queued hook before the handle drops.
        fn('__pui_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
          stmts: [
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
            ...b.unmounted.map((e) =>
              stmt(rMethod(q, 'push_back', [variant(`Unmounted${e.index}`, [])]))
            ),
            stmt({
              kind: 'if',
              cond: { kind: 'unary', op: '!', expr: publishing(self) },
              then: { stmts: [stmt(rMethod(self, '__pui_resume', [cx]))] },
            }),
          ],
        })
      );
    }
    return out;
  }

  // Construction, appearance, scoped lifecycle, projection and props.
  const changed = b.propsChanged();
  const hasEntries = b.entries.length > 0;
  const projectionFn = pubFn('projection', [selfRef()], projection, {
    stmts: [],
    tail: {
      kind: 'struct',
      path: path(`${N}Projection`),
      fields: projected.map((p) => ({ name: p.name, value: x.own(b.value(p.fn, 'self'), p.type) })),
    },
  });
  const accept = (deliver: boolean): Stmt[] =>
    changed
      ? [
          ...resolvePropsInit(rCall('Some', [rBorrow(rField(self, 'props'))])),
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
      : [
          ...resolvePropsInit(rCall('Some', [rBorrow(rField(self, 'props'))])),
          assign(rField(self, 'props'), rPath('props')),
        ];
  const fixedChecks = (onError: (err: Expr) => Stmt[]): Stmt[] =>
    fixed.map(({ name, id }) => {
      const present = (on: Expr) => rMethod(rField(on, id), 'is_some');
      const was = present(rField(self, 'props'));
      const requested = present(rPath(rawPropsName));
      const err: Expr = {
        kind: 'struct',
        path: path(`${N}InputError`),
        fields: [
          { name: 'field', value: x.text(name) },
          { name: 'was_present', value: was },
          { name: 'requested_present', value: requested },
        ],
      };
      return stmt({
        kind: 'if',
        cond: { kind: 'binary', op: '!=', left: was, right: requested },
        then: { stmts: onError(err) },
      });
    });
  const fixedResult = (value: Expr | undefined): Expr | undefined =>
    fixed.length ? rCall('Ok', [value ?? rPath('ActionOutcome::Committed')]) : value;
  const setPropsReturn = fixed.length
    ? rType('Result', [outcome, inputError])
    : queued || hasEntries
      ? outcome
      : undefined;
  if (scoped) {
    const obsRel =
      sites.length > 0 || mod.unitStyled || b.tasks.length > 0 || cleanup || hasGeometry;
    const preflight = (span: SourceSpan | undefined): Stmt[] => [
      ...b.requirements.map((req) =>
        stmt({
          kind: 'if',
          cond: rMethod(rField(rPath('scope'), `provider_${req.index}`), 'is_none'),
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
    const childPropExpr = (
      site: (typeof sites)[number],
      childBody: RustBody,
      cp: InputBinding
    ): Expr => {
      const sup = site.props.find((sp) => sp.name === cp.name);
      if (!sup) {
        if (cp.empty === 'fallback') return rPath('None');
        if (cp.default) return x.own(x.expr({ kind: 'lit', value: cp.default }, emptyEnv), cp.type);
        if (types.data(cp.type)?.kind === 'presence') return rPath('None');
        throw new Error(`Missing required child prop ${cp.name} for ${childBody.name}`);
      }
      const owned = x.own(b.value(sup.fn, 'self'), cp.type);
      return cp.empty === 'fallback' ? rCall('Some', [rCall('Some', [owned])]) : owned;
    };
    const app = rPath('app');
    const releaseStmts: Stmt[] = [
      stmt({
        kind: 'if',
        cond: rCall('::core::mem::replace', [mutBorrow(rField(self, 'retired')), rBool(true)]),
        then: { stmts: [returnStmt()] },
      }),
      ...(queued ? [stmt(rMethod(rField(self, 'publication'), 'retire', [app]))] : []),
      ...(hasGeometry ? [stmt(rMethod(rField(self, 'view_geometry'), 'dispose'))] : []),
      ...b.tasks.map((t) => stmt(rMethod(rField(self, `owned_task_${t.index}`), 'retire', [app]))),
      ...b.contexts.map((k) =>
        b.optionalContexts.has(k)
          ? stmt({
              kind: 'if',
              cond: {
                kind: 'let',
                pat: somePat(rIdent('c')),
                expr: mutBorrow(rField(self, `context_${k}`)),
              },
              then: { stmts: [stmt(rMethod(rPath('c'), 'retire'))] },
            })
          : stmt(rMethod(rField(self, `context_${k}`), 'retire'))
      ),
      ...anatomy.release,
      ...b.provides.map((pr) => stmt(rMethod(rField(self, `provider_${pr.key}`), 'take'))),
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
                  ? rMethod(rMethod(rField(rPath('scope'), `provider_${k}`), 'as_ref'), 'map', [
                      closure(['p'], rCall(`Self::__pui_bind_${k}`, [rPath('p'), cx])),
                    ])
                  : rCall(`Self::__pui_bind_${k}`, [
                      rMethod(
                        rMethod(rField(rPath('scope'), `provider_${k}`), 'as_ref'),
                        'expect',
                        [x.text('Context')]
                      ),
                      cx,
                    ]),
              })
            ),
            ...b.fieldInits(),
            ...b.observerInits(),
            ...gpuiGeometryInitStmts(b, caps),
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
                        rMethod(rPath(`__PuiContextKey${pr.key}::KEY`), 'provider', [
                          rPath('value'),
                        ])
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
                  ...(cleanup
                    ? [
                        { name: 'view_epoch', value: rCall('p::view_epoch::ViewEpoch::default') },
                        { name: 'ending', value: rBool(false) },
                        { name: 'cleanup_pending', value: { kind: 'int' as const, value: 0 } },
                        { name: 'cleanup_owner', value: rPath('None') },
                      ]
                    : []),
                  ...gpuiHostFields(caps).map(({ name, value }) => ({ name, value })),
                  ...(caps.controlLabel ? [controlLabelInit] : []),
                  ...(hasGeometry ? [{ name: 'view_geometry' }] : []),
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
    const syncChangedThen: Block = changed
      ? {
          stmts: [
            ...resolvePropsInit(rCall('Some', [rBorrow(rField(self, 'props'))])),
            { kind: 'let', pat: rIdent('c'), init: changed },
            assign(rField(self, 'props'), rPath('props')),
          ],
          tail: { kind: 'binary', op: '||', left: rPath('moved'), right: rPath('c') },
        }
      : {
          stmts: [
            ...resolvePropsInit(rCall('Some', [rBorrow(rField(self, 'props'))])),
            assign(rField(self, 'props'), rPath('props')),
          ],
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
      ...(cleanup
        ? [
            fn('__pui_queue_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
              stmts: [
                stmt({
                  kind: 'binary',
                  op: '-=',
                  left: rField(self, 'cleanup_pending'),
                  right: { kind: 'int', value: 1 },
                }),
                ...b.unmounted.map((e) =>
                  stmt(
                    rMethod(rField(rField(self, 'publication'), 'q'), 'push_back', [
                      variant(`Unmounted${e.index}`, []),
                    ])
                  )
                ),
                stmt({
                  kind: 'if',
                  cond: { kind: 'unary', op: '!', expr: publishing(self) },
                  then: { stmts: [stmt(rMethod(self, '__pui_resume', [cx]))] },
                }),
              ],
            }),
            fn('__pui_unmounted', [selfRef(true), param('cx', cxType)], undefined, {
              stmts: [
                retiredGuard(),
                assign(rField(self, 'cleanup_owner'), rCall('Some', [rMethod(cx, 'entity')])),
                stmt({
                  kind: 'binary',
                  op: '+=',
                  left: rField(self, 'cleanup_pending'),
                  right: { kind: 'int', value: 1 },
                }),
                stmt(
                  rCall('p::dispatch_action', [
                    rBool(true),
                    self,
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
                    left: rField(self, 'cleanup_pending'),
                    right: { kind: 'int', value: 0 },
                  },
                  then: { stmts: [returnStmt()] },
                }),
                stmt({
                  kind: 'if',
                  cond: rField(self, 'ending'),
                  then: { stmts: [stmt(rMethod(self, '__pui_release', [cx]))] },
                }),
                stmt(
                  rCall('p::replace_opt', [
                    cx,
                    mutBorrow(rField(self, 'cleanup_owner')),
                    rPath('None'),
                  ])
                ),
              ],
            }),
            fn('__pui_retire', [selfRef(true), param('cx', cxType)], undefined, {
              stmts: [
                retiredGuard(),
                assign(rField(self, 'ending'), rBool(true)),
                ...(hasGeometry ? [stmt(rMethod(rField(self, 'view_geometry'), 'dispose'))] : []),
                ...b.tasks.map((t) =>
                  stmt(rMethod(rField(self, `owned_task_${t.index}`), 'retire', [cx]))
                ),
                {
                  kind: 'let',
                  pat: tuplePat(rIdent('cleanup'), rIdent('discarded')),
                  type: {
                    kind: 'tuple',
                    items: [
                      rType('::std::collections::VecDeque', [rType('_')]),
                      rType('::std::collections::VecDeque', [rType('_')]),
                    ],
                  },
                  init: rMethod(
                    rMethod(rField(rField(self, 'publication'), 'q'), 'drain', [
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
                assign(rField(rField(self, 'publication'), 'q'), rPath('cleanup')),
                stmt(rCall('p::release_after_update', [cx, rPath('discarded')])),
                {
                  kind: 'let',
                  pat: rIdent('cleanup'),
                  init: rMethod(rField(self, 'view_epoch'), 'end'),
                },
                stmt({
                  kind: 'binary',
                  op: '+=',
                  left: rField(self, 'cleanup_pending'),
                  right: { kind: 'int', value: 1 },
                }),
                { kind: 'let', pat: rIdent('owner'), init: rMethod(cx, 'entity') },
                assign(
                  rField(self, 'cleanup_owner'),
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
                                                      rField(
                                                        rField(rPath('owner'), 'publication'),
                                                        'q'
                                                      ),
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
              stmts: [stmt(rMethod(self, '__pui_release', [cx]))],
            }),
          ]),
      pubFn(
        'mount',
        [param(rawPropsName, rType(`${N}Props`)), param('scope', scopeRef), param('app', appType)],
        rType('Result', [rType('g::Entity', [rType('Self')]), missingCtx]),
        {
          stmts: preflight(b.reqStyle),
          tail: rCall('Ok', [
            rCall('Self::__pui_mount', [rPath(rawPropsName), rPath('scope'), app]),
          ]),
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
            cond: inactive(self),
            then: {
              stmts: [stmt(rCall('p::release_after_update', [cx, rPath(value)])), returnStmt()],
            },
          }),
        ],
        !obsRel
      ),
      pubFn('child_scope', [selfRef()], rType('ContextScope'), {
        stmts: [],
        tail: {
          kind: 'struct',
          path: path('ContextScope'),
          fields: [
            ...b.unit.ir.keys.map((_, k) => ({
              name: `provider_${k}`,
              value: rMethod(
                b.provides.some((pr) => pr.key === k)
                  ? rField(self, `provider_${k}`)
                  : rField(rField(self, 'scope'), `provider_${k}`),
                'clone'
              ),
            })),
            ...anatomy.childScope,
            ...(mod.unitStyled
              ? [
                  {
                    name: 'resolve_token',
                    value: rMethod(rField(rField(self, 'scope'), 'resolve_token'), 'clone'),
                  },
                ]
              : []),
          ],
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
              cond: active(self),
              then: {
                stmts: [
                  stmt(
                    queued
                      ? enqueue(
                          self,
                          variant('Sync', [
                            rCall('Some', [rMethod(rPath('scope'), 'clone')]),
                            rPath('None'),
                          ]),
                          cx
                        )
                      : rMethod(self, '__pui_sync', [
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
                        ...b.contexts.map((k) =>
                          b.optionalContexts.has(k)
                            ? stmt({
                                kind: 'if',
                                cond: {
                                  kind: 'binary',
                                  op: '!=',
                                  left: boundProvider(self, k),
                                  right: rMethod(rField(rPath('scope'), `provider_${k}`), 'as_ref'),
                                },
                                then: {
                                  stmts: [
                                    assign(
                                      rField(self, `context_${k}`),
                                      rMethod(
                                        rMethod(rField(rPath('scope'), `provider_${k}`), 'as_ref'),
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
                                  left: rMethod(rField(self, `context_${k}`), 'provider'),
                                  right: rMethod(rField(rPath('scope'), `provider_${k}`), 'as_ref'),
                                },
                                then: {
                                  stmts: [
                                    assign(
                                      rField(self, `context_${k}`),
                                      rCall(`Self::__pui_bind_${k}`, [
                                        rMethod(
                                          rMethod(
                                            rField(rPath('scope'), `provider_${k}`),
                                            'as_ref'
                                          ),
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
                        stmt(rMethod(rField(self, 'scope'), 'withdraw', [cx])),
                        assign(rField(self, 'scope'), rMethod(rPath('scope'), 'clone')),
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
                      stmt(rMethod(self, '__pui_refresh', [rPath('moved'), cx])),
                      notify,
                      mark(self, true),
                    ]
                  : [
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
            ...(hasGeometry ? [stmt(rMethod(self, '__pui_publish_geometry'))] : []),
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
                          expr: rBorrow(rField(self, `provider_${pr.key}`)),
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
                        cond: { kind: 'unary', op: '!', expr: rField(self, 'ending') },
                        then: { stmts: [stmt(rMethod(self, '__pui_children', [cx]))] },
                      }),
                    ]
                  : [stmt(rMethod(self, '__pui_children', [cx]))]
                : [
                    stmt({
                      kind: 'if',
                      cond: cleanup
                        ? {
                            kind: 'binary',
                            op: '&&',
                            left: { kind: 'unary', op: '!', expr: rField(self, 'ending') },
                            right: rPath('moved'),
                          }
                        : rPath('moved'),
                      then: { stmts: [stmt(rMethod(self, '__pui_children', [cx]))] },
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
      })
    );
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
                    self,
                    variant('Sync', [
                      rCall('Some', [rMethod(rPath('scope'), 'clone')]),
                      rCall('Some', [rPath(rawPropsName)]),
                    ]),
                    cx
                  )
                : rMethod(self, '__pui_sync', [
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
                  self,
                  variant('Sync', [rPath('None'), rCall('Some', [rPath(rawPropsName)])]),
                  cx
                )
              ),
            }
          : {
              stmts: [
                retiredGuard(
                  fixedResult(hasEntries ? rPath('ActionOutcome::Disposed') : undefined)
                ),
                ...fixedChecks((err) => [returnStmt(rCall('Err', [err]))]),
                stmt(
                  rMethod(self, '__pui_sync', [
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
  } else {
    methods.push(
      ...(rooted
        ? rootConstruction()
        : [
            pubFn('new', storage!.ctorParams, rType('Self'), {
              stmts: [
                ...resolvePropsInit(rPath('None')),
                ...b.fieldInits(),
                ...b.observerInits(),
                ...gpuiGeometryInitStmts(b, caps),
              ],
              tail: { kind: 'struct', path: path('Self'), fields: storage!.ctorFields },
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
                    assign(
                      rField(self, name),
                      rCall('Some', [rCall('Box::new', [rPath(name[0]!)])])
                    ),
                  ],
                  tail: self,
                },
                slotDoc(name)
              )
            ),
          ]),
      projectionFn
    );
    const checks = fixedChecks((err) => [returnStmt(rCall('Err', [err]))]);
    const setProps: Block = queued
      ? {
          stmts: checks,
          tail: fixedResult(enqueue(self, variant('Props', [rPath(rawPropsName)]), cx)),
        }
      : {
          stmts: [...checks, ...accept(false)],
          tail: fixedResult(hasEntries ? rPath('ActionOutcome::Committed') : undefined),
        };
    methods.push(
      pubFn(
        'set_props',
        [selfRef(true), param(rawPropsName, rType(`${N}Props`)), param('cx', cxType)],
        setPropsReturn,
        setProps
      )
    );
  }
  if (hasFallback) {
    methods.push(
      fn(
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
              if (p.empty !== 'fallback') return { name: id, value: rField(rPath('raw'), id) };
              const makeDefaultVal = () =>
                x.own(x.expr({ kind: 'lit', value: p.default! }, emptyEnv), p.type);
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
              let guard: Expr | undefined;
              if (p.options) {
                guard = rMethod(
                  { kind: 'array', items: p.options.map((opt) => x.text(opt)) },
                  'contains',
                  [rBorrow(rMethod(rPath('v'), 'as_str'))]
                );
              } else if (p.type === 'number') {
                guard = p.constraints
                  ? { kind: 'unary', op: '!', expr: rustNumberInvalid(rPath('v'), p.constraints) }
                  : rMethod(rPath('v'), 'is_finite');
              } else if (types.data(p.type)?.kind === 'number-list') {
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
                      body: rPath('v'),
                    },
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
      )
    );
  }
  if (b.tasks.length > 0)
    methods.push(
      pubFn('tasks', [selfRef()], rType(`${N}Tasks`, [lt('_')]), {
        stmts: [],
        tail: { kind: 'struct', path: path(`${N}Tasks`), fields: [{ name: 'owner', value: self }] },
      })
    );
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
    const tuple = (...types: Type[]) => ({
      kind: 'tuple' as const,
      fields: types.map((type) => ({ type })),
    });
    items.push({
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
          ...(scoped ? [retiredGuard(rPath('ActionOutcome::Disposed'))] : []),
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
          ...(scoped ? [retiredGuard(undefined, true)] : []),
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
          ...(scoped && cleanup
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
            scoped
              ? {
                  pat: pattern('Sync', [rIdent('s'), rIdent('p')]),
                  body: {
                    kind: 'block',
                    block: {
                      stmts: [
                        stmt(
                          rMethod(self, '__pui_sync', [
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
                        left: boundProvider(self, k),
                        right: rCall('Some', [rBorrow(rPath('provider'))]),
                      },
                      then: {
                        stmts: [
                          stmt(
                            scoped
                              ? rMethod(self, '__pui_sync', [rPath('None'), rPath('None'), cx])
                              : rMethod(self, '__pui_publish', [cx])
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
  const pointerButtons = (event: string, global = false): Expr =>
    global
      ? rField(rPath('ev'), 'buttons')
      : event === 'pointer.move'
        ? {
            kind: 'if',
            cond: rMethod(rField(rPath('ev'), 'pressed_button'), 'is_some'),
            then: { stmts: [], tail: rStr('active') },
            else: { stmts: [], tail: rStr('none') },
          }
        : event === 'pointer.down'
          ? rStr('active')
          : event === 'pointer.up' || event === 'pointer.cancel'
            ? rStr('unknown')
            : rField(rPath('ev'), 'buttons');
  const pointerRecord = (event: string, payloadType: ValueType, global = false): Expr => {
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
          field.name === 'pointerButtons' ? pointerButtons(event, global) : rStr(pointerType),
        ]),
      })),
    };
  };
  /** The key facts of `ev`. Admission rejects a listener that reads a fact GPUI does not have. */
  const keyRecord = (connection: EventConnection, payloadType: ValueType): Expr => {
    const index = b.types.index(payloadType);
    const members = b.types.members[index]!;
    const read = factsRead(body, connection);
    const stroke = rField(rPath('ev'), 'keystroke');
    const facts: Record<string, Expr> = {
      key: read.has('key') ? rCall('p::portable_key', [rBorrow(stroke)]) : rCall('String::new'),
      code: rCall('String::new'),
      repeat:
        connection.event === 'key.down' && !connection.scope
          ? rField(rPath('ev'), 'is_held')
          : rBool(false),
      altKey: rField(rField(stroke, 'modifiers'), 'alt'),
      ctrlKey: rField(rField(stroke, 'modifiers'), 'control'),
      metaKey: rField(rField(stroke, 'modifiers'), 'platform'),
      shiftKey: rField(rField(stroke, 'modifiers'), 'shift'),
    };
    return {
      kind: 'struct',
      path: path(b.types.names[index]!),
      fields: b.types
        .record(payloadType)
        .fields.map((field, j) => ({ name: members[j]!, value: facts[field.name]! })),
    };
  };
  const eventStatements = (
    event: string,
    connections: readonly EventConnection[],
    guard?: Expr,
    global = false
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
        init: event.startsWith('key.')
          ? keyRecord(connection, connection.payload)
          : pointerRecord(event, connection.payload, global),
      });
      inputs.push({ e: rPath(name), t: connection.payload, owned: true });
    });
    connections.forEach((connection, i) => {
      if (!connection.response) return;
      const when = b.body.behaviors.find((fn) => fn.binding.id === connection.response!.when);
      const arg = inputs[i];
      const args = when && when.params.length > 0 && arg ? [arg] : [];
      const read = factsRead(body, { ...connection, fn: connection.response.when });
      const readsModifier = ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'].some((k) => read.has(k));
      stmts.push(
        stmt({
          kind: 'if',
          cond: b.value(connection.response.when, 'view', args).e,
          then: {
            stmts: [
              stmt(
                event === 'key.down' && global
                  ? rMethod(
                      rPath('ev'),
                      gpuiRootPresses(body) && !readsModifier
                        ? 'prevent_used_default'
                        : 'prevent_default'
                    )
                  : rMethod(rPath('window'), 'prevent_default')
              ),
            ],
          },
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
  const svgGeometry = (view: SvgView): Expr => {
    let out: Expr = rCall('p::SvgBuilder::new', [rStr(view.tag)]);
    for (const attribute of view.attributes) {
      out = rMethod(out, 'attr', [
        rStr(svgAttributeName(attribute.name)),
        b.value(attribute.fn, 'self').e,
      ]);
    }
    for (const child of view.children) {
      out = rMethod(out, 'child', [child.kind === 'svg' ? svgGeometry(child) : svgChoice(child)]);
    }
    return out;
  };
  const svgChoice = (view: GeometryChoice): Expr => {
    const selector = b.value(view.selector, 'self');
    const selected = selector.owned ? rMethod(selector.e, 'as_str') : selector.e;
    const cases = view.cases.map((arm) => {
      let out: Expr = rCall('p::SvgBuilder::new', [rStr('g')]);
      for (const child of arm.children)
        out = rMethod(out, 'child', [child.kind === 'svg' ? svgGeometry(child) : svgChoice(child)]);
      return {
        pat: { kind: 'lit' as const, value: { kind: 'str' as const, value: arm.key } },
        body: out,
      };
    });
    return {
      kind: 'match',
      on: selected,
      arms: [
        ...cases,
        {
          pat: { kind: 'wild' as const },
          body: rCall('p::SvgBuilder::new', [rStr('g')]),
        },
      ],
    };
  };
  const svgElement = (view: SvgView | GeometryChoice): Expr => {
    const geometry = view.kind === 'svg' ? svgGeometry(view) : svgChoice(view);
    return rMethod(geometry, 'build');
  };
  const svgHtmlView = (source: SourceSpan): HtmlView => ({
    kind: 'element',
    tag: 'div',
    children: [],
    source,
  });
  const element = (view: ViewNode, root: boolean, inButton: boolean): Block => {
    const svgView = view.kind === 'svg' ? view : undefined;
    const geometryChoice = view.kind === 'geometry-choice' ? view : undefined;
    const geometryView = svgView ?? geometryChoice;
    const i = seq++;
    const id = i === 0 ? body.name : `${body.name}/${i}`;
    const el = geometryView ? svgHtmlView(geometryView.source) : (view as HtmlView);
    const rootConnections = root ? (body.connections ?? []) : [];
    const presses = rootConnections.filter((c) => !c.scope && c.event === 'press.commit');
    const pointerConnections = rootConnections.filter(
      (c) => !c.scope && GPUI_POINTER_EVENTS.has(c.event)
    );
    const localKeyDowns = rootConnections.filter((c) => !c.scope && c.event === 'key.down');
    const localKeyUps = rootConnections.filter((c) => !c.scope && c.event === 'key.up');
    const globalPointers = rootConnections.filter(
      (c) => Boolean(c.scope) && GPUI_GLOBAL_POINTER_EVENTS.has(c.event)
    );
    // The support crate receives these in an element around the root and finds it by its id.
    const enters = pointerConnections.filter((c) => c.event === 'pointer.enter');
    const leaves = pointerConnections.filter((c) => c.event === 'pointer.leave');
    const cancels = rootConnections.filter((c) => !c.scope && c.event === 'press.cancel');
    const pointerCancels = pointerConnections.filter((c) => c.event === 'pointer.cancel');
    const globalKeys = rootConnections.filter((c) => c.scope && c.event === 'key.down');
    const wrapped = cancels.length > 0 || globalKeys.length > 0;
    const button = gpuiActivationSurface(el, root, presses, caps);
    const role = gpuiElementRole(el, root, presses, caps);
    const namedByContent = gpuiNamedByContent(el, root, role, caps);
    const clicks = gpuiClicks(el, root, presses, caps);
    const disabledFn = gpuiDisabledFn(el, root, caps);
    const controlLabel = root ? caps.controlLabel : undefined;
    const labelRoot = presentsLabel(controlLabel, button);
    const singleText = namedByContent || inButton || labelRoot;
    const named = labels.length;
    const children = geometryView
      ? [{ multi: false, expr: svgElement(geometryView) }]
      : el.children.map((child): { multi: boolean; expr: Expr } => {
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
          if (child.kind === 'slot') return { multi: true, expr: content };
          if (child.kind === 'text') {
            const t = seq++;
            const name = `text_${t}`;
            texts.push({
              kind: 'let',
              pat: rIdent(name),
              init: rCall('Str::from', [b.value(child.value, 'self').e]),
            });
            if (singleText) {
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
            expr: { kind: 'block', block: element(child, false, singleText) },
          };
        });
    const ownText = labels.slice(named);
    const label = namedByContent ? ownText : [];
    if (!inButton) labels.length = named;
    const before: Stmt[] = [];
    let base: Expr = rCall('g::div');
    if (el.tag === 'span' || el.tag === 'i') base = rMethod(rMethod(base, 'flex'), 'flex_row');
    if (gpuiNeedsStatefulId(el, root, presses, caps) || pointerConnections.length > 0 || wrapped) {
      base = rMethod(base, 'id', [
        { kind: 'tuple', items: [x.text(id), rMethod(cx, 'entity_id')] },
      ]);
      const changing = root ? caps.accessibleRole : undefined;
      if (role && changing) before.push(...gpuiChangingRole(b, role, changing, '__pui_role'));
      if (role) base = rMethod(base, 'role', [rPath(changing ? '__pui_role' : `g::Role::${role}`)]);
    }
    const lines: Stmt[] = [...before, { kind: 'let', pat: rIdent('node', true), init: base }];
    const pointerInputs = (): Stmt[] => {
      if (!root || (!pointerConnections.length && !localKeyDowns.length && !localKeyUps.length))
        return [];
      const unavailable: Expr[] = [
        ...(scoped ? [inactive(rPath('view'))] : []),
        ...(disabledFn ? [b.value(disabledFn, 'view').e] : []),
      ];
      const guard = unavailable.length
        ? unavailable.reduce((a, c) => ({ kind: 'binary', op: '||', left: a, right: c }))
        : undefined;
      const inputs: Stmt[] = [];
      const eventListener = (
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
      if (localKeyDowns.length && !(!scoped && caps.boundary?.callback))
        inputs.push(
          setNode(
            rMethod(node, 'on_key_down', [
              eventListener('key.down', rType('g::KeyDownEvent'), localKeyDowns),
            ])
          )
        );
      if (localKeyUps.length)
        inputs.push(
          setNode(
            rMethod(node, 'on_key_up', [
              eventListener('key.up', rType('g::KeyUpEvent'), localKeyUps),
            ])
          )
        );
      for (const [event, method, eventType] of [
        ['pointer.down', 'on_any_mouse_down', 'g::MouseDownEvent'],
        ['pointer.move', 'on_mouse_move', 'g::MouseMoveEvent'],
      ] as const) {
        const connections = pointerConnections.filter((c) => c.event === event);
        if (connections.length)
          inputs.push(
            setNode(rMethod(node, method, [eventListener(event, rType(eventType), connections)]))
          );
      }
      const up = pointerConnections.filter((c) => c.event === 'pointer.up');
      if (up.length)
        inputs.push(
          stmt(
            rMethod(rMethod(node, 'interactivity'), 'on_any_mouse_up', [
              eventListener('pointer.up', rType('g::MouseUpEvent'), up),
            ])
          )
        );
      return inputs;
    };
    lines.push(...applyGpuiPreChildCapabilities(b, el, root, label, caps, scoped, `${id}/style`));
    if (!scoped) {
      lines.push(
        ...bindGpuiElementEvents(
          b,
          el,
          root,
          button,
          disabledFn,
          clicks,
          caps,
          localKeyDowns,
          (conns) => eventStatements('key.down', conns)
        )
      );
      lines.push(...pointerInputs());
    } else {
      // A button is focusable and commits on click unless its disabled value holds, which the
      // listener reads again from the view it is delivered to.
      const inputs: Stmt[] = [];
      if (button && !el.tabIndex && !gpuiManagesFocus(root, caps))
        inputs.push(setNode(rMethod(node, 'tab_index', [{ kind: 'int', value: 0 }])));
      if (clicks.length) {
        const unavailable: Expr[] = [
          ...(scoped ? [inactive(rPath('view'))] : []),
          ...(disabledFn ? [b.value(disabledFn, 'view').e] : []),
        ];
        const guard: Stmt[] = unavailable.length
          ? [
              stmt({
                kind: 'if',
                cond: unavailable.reduce((a, c) => ({
                  kind: 'binary',
                  op: '||',
                  left: a,
                  right: c,
                })),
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
          body: {
            kind: 'block',
            block: { stmts: [...guard, ...clicks.map((fnId) => dispatchEntry(fnId))] },
          },
        };
        inputs.push(setNode(rMethod(node, 'on_click', [rMethod(cx, 'listener', [listener])])));
      }
      inputs.push(...pointerInputs());
      if (disabledFn) {
        lines.push({ kind: 'let', pat: rIdent('disabled'), init: b.value(disabledFn, 'self').e });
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
    lines.push(...applyGpuiPostChildCapabilities(b, root, caps));
    const associationGuard = [
      ...(scoped ? [inactive(rPath('view'))] : []),
      ...(disabledFn ? [b.value(disabledFn, 'view').e] : []),
    ];
    const association =
      controlLabel &&
      presentControlLabel(
        b,
        controlLabel,
        ownText,
        labelRoot ? role : undefined,
        controlLabel.activate
          ? [
              ...(associationGuard.length
                ? [
                    stmt({
                      kind: 'if',
                      cond: associationGuard.reduce((a, c) => ({
                        kind: 'binary',
                        op: '||',
                        left: a,
                        right: c,
                      })),
                      then: { stmts: [returnStmt()] },
                    }),
                  ]
                : []),
              ...(focus ? [focusTarget()] : []),
              dispatchEntry(controlLabel.activate),
            ]
          : []
      );
    if (association) lines.push(...association.stmts);
    for (const child of children)
      lines.push(setNode(rMethod(node, child.multi ? 'children' : 'child', [child.expr])));
    const plain = wrapGpuiElement(b, root, disabledFn, clicks.length > 0, caps, association?.wrap);
    let tail = plain;
    /** A window listener on the view, which stops listening while it is unavailable. */
    const windowListener = (event: string, eventType: Type, run: Stmt[] | Expr): Expr => {
      const unavailable: Expr[] = [
        ...(scoped ? [inactive(rPath('view'))] : []),
        ...(disabledFn ? [b.value(disabledFn, 'view').e] : []),
      ];
      const guard: Stmt[] = unavailable.length
        ? [
            stmt({
              kind: 'if',
              cond: unavailable.reduce((a, c) => ({ kind: 'binary', op: '||', left: a, right: c })),
              then: { stmts: [stmt({ kind: 'return' })] },
            }),
          ]
        : [];
      return rMethod(cx, 'listener', [
        {
          kind: 'closure',
          params: [
            { pat: rIdent('view') },
            {
              pat: event === '_' ? { kind: 'wild' } : rIdent(event),
              type: { kind: 'ref', to: eventType },
            },
            { pat: rIdent('window') },
            { pat: rIdent('cx') },
          ],
          body:
            Array.isArray(run) || guard.length
              ? {
                  kind: 'block',
                  block: { stmts: [...guard, ...(Array.isArray(run) ? run : [stmt(run)])] },
                }
              : run,
        },
      ]);
    };
    if (enters.length || leaves.length)
      tail = rCall('p::input_boundary::pointer_boundary', [
        tail,
        windowListener('ev', rType('p::input_boundary::PointerBoundaryEvent'), [
          stmt({
            kind: 'if',
            cond: rField(rPath('ev'), 'entered'),
            then: { stmts: eventStatements('pointer.enter', enters) },
            else: { stmts: eventStatements('pointer.leave', leaves) },
          }),
        ]),
      ]);
    if (globalPointers.length)
      tail = rCall('p::input_boundary::global_pointer_input', [
        tail,
        windowListener('ev', rType('p::input_boundary::GlobalPointerEvent'), {
          kind: 'match',
          on: rField(rPath('ev'), 'kind'),
          arms: [
            ...[...GPUI_GLOBAL_POINTER_EVENTS].map((event) => ({
              pat: { kind: 'lit' as const, value: { kind: 'str' as const, value: event } },
              body: {
                kind: 'block' as const,
                block: {
                  stmts: eventStatements(
                    event,
                    globalPointers.filter((c) => c.event === event),
                    undefined,
                    true
                  ),
                },
              },
            })),
            { pat: { kind: 'wild' as const }, body: { kind: 'block', block: { stmts: [] } } },
          ],
        }),
      ]);
    // A drag cancels the pointer and its press. Every other interruption cancels the press alone.
    if (cancels.length || pointerCancels.length)
      tail = rCall('p::input_boundary::press_interruption', [
        tail,
        windowListener('ev', rType('p::input_boundary::Interruption'), [
          ...(pointerCancels.length
            ? [
                stmt({
                  kind: 'if',
                  cond: {
                    kind: 'binary',
                    op: '==',
                    left: rDeref(rPath('ev')),
                    right: rPath('p::input_boundary::Interruption::Dragged'),
                  },
                  then: { stmts: eventStatements('pointer.cancel', pointerCancels) },
                }),
              ]
            : []),
          ...eventStatements('press.cancel', cancels),
        ]),
      ]);
    if (globalKeys.length)
      tail = rCall('p::input_boundary::global_keys', [
        tail,
        focus ? rCall('Some', [rMethod(rField(self, 'focus_handle'), 'clone')]) : rPath('None'),
        windowListener(
          'ev',
          rType('p::input_boundary::GlobalKeyEvent'),
          eventStatements('key.down', globalKeys, undefined, true)
        ),
      ]);
    if (tail !== plain && caps.overlay?.portal) {
      lines.push({ kind: 'let', pat: rIdent('shown'), init: tail });
      tail = rPath('shown');
    }
    return { stmts: lines, tail: gpuiPortal(b, root, caps, tail) };
  };
  // One delivered commit: the entry runs now, or after the delivery in progress.
  const dispatchEntry = (
    fnId: string,
    args: readonly Expr[] = [],
    owner: Expr = rPath('view')
  ): Stmt => {
    const e = b.entry(fnId);
    const v = rPath('__pui_v'),
      c = rPath('__pui_c');
    const run: Expr =
      e.type === 'unit'
        ? queued
          ? enqueue(v, variant(`Action${e.index}`, [...args]), c)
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
      scoped ? active(owner) : rBool(true),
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
  };
  if (caps.geometry) {
    const rev = b.value(caps.geometry.revision, 'self').e;
    const req = caps.geometry.request ? b.value(caps.geometry.request, 'self').e : undefined;
    const pubStmts: Stmt[] = req
      ? [stmt(rMethod(rField(self, 'view_geometry'), 'publish', [rev, req]))]
      : rev.kind === 'path' || rev.kind === 'field'
        ? [stmt(rMethod(rField(self, 'view_geometry'), 'publish', [rev, rev]))]
        : [
            { kind: 'let', pat: rIdent('revision'), init: rev },
            stmt(
              rMethod(rField(self, 'view_geometry'), 'publish', [
                rPath('revision'),
                rPath('revision'),
              ])
            ),
          ];
    methods.push(fn('__pui_publish_geometry', [selfRef()], undefined, { stmts: pubStmts }));
    if (caps.geometry.callback) {
      const cbFn = body.behaviors.find((f) => f.binding.id === caps.geometry!.callback)!;
      const sampleStmts: Stmt[] = [...(scoped ? [retiredGuard()] : [])];
      let args: Expr[] = [];
      if (cbFn.params.length === 1) {
        const paramType = cbFn.params[0]!.type;
        const index = b.types.index(paramType);
        const record = b.types.record(paramType);
        const members = b.types.members[index]!;
        sampleStmts.push({
          kind: 'let',
          pat: rIdent('sample'),
          init: {
            kind: 'struct',
            path: path(b.types.names[index]!),
            fields: record.fields.map((field, j) => ({
              name: members[j]!,
              value:
                field.name === 'status'
                  ? rCall('String::from', [rField(rPath('sample'), 'status')])
                  : rField(rPath('sample'), field.name),
            })),
          },
        });
        args = [rPath('sample')];
      }
      sampleStmts.push(dispatchEntry(caps.geometry.callback, args, self));
      methods.push(
        fn(
          '__pui_geometry_sample',
          [
            selfRef(true),
            param('cx', cxType),
            param('sample', rType('p::view_geometry::GeometrySample')),
          ],
          undefined,
          { stmts: sampleStmts }
        )
      );
    }
  }
  methods.push(...anatomy.methods);
  if (caps.focusPublish)
    methods.push(
      fn(
        '__pui_focus_changed',
        [
          selfRef(true),
          param('focused', rType('bool')),
          param('visible', rType('bool')),
          param('cx', cxType),
        ],
        undefined,
        {
          stmts: [
            ...(scoped ? [retiredGuard()] : []),
            dispatchEntry(caps.focusPublish, [rPath('focused'), rPath('visible')], self),
          ],
        }
      )
    );
  // A handle that stops being focusable also gives up the focus it has.
  const hostStmts: Stmt[] = [
    ...gpuiPreferenceStmts(caps, dispatchEntry),
    ...(caps.focus ? caps.focusBlocks : []).map((fn) =>
      stmt({
        kind: 'if',
        cond: {
          kind: 'binary',
          op: '&&',
          left: b.value(fn, 'self').e,
          right: rMethod(rField(self, 'focus_handle'), 'is_focused', [rPath('window')]),
        },
        then: { stmts: [stmt(rMethod(rPath('window'), 'blur', [cx]))] },
      })
    ),
    ...(caps.focusPublish
      ? [
          stmt(
            rMethod(rField(self, 'focus_events'), 'watch', [
              rBorrow(rField(self, 'focus_handle')),
              rPath('window'),
              cx,
              rPath('Self::__pui_focus_changed'),
            ])
          ),
        ]
      : []),
  ];
  if (caps.controlLabel) methods.push(...controlLabelMethods(!scoped && !rooted));
  const slotCall = rCall('content', [rPath('window'), cx]);
  const content = rMethod(rMethod(rField(self, 'content'), 'as_ref'), 'map', [
    closure(['content'], slotNames ? rCall('p::slot_text', [slotCall]) : slotCall),
  ]);
  const root: Block =
    body.view.kind === 'slot'
      ? {
          stmts: [],
          tail: rMethod(content, 'unwrap_or_else', [
            closure([], rMethod(rPath('g::Empty'), 'into_any_element')),
          ]),
        }
      : element(body.view, true, false);
  const traits = [
    'InteractiveElement',
    'IntoElement',
    'ParentElement',
    'StatefulInteractiveElement',
    'Styled',
  ];
  const renderGeometryStmts: Stmt[] = caps.geometry
    ? [
        {
          kind: 'let',
          pat: rIdent('__pui_geometry_revision'),
          init: b.value(caps.geometry.revision, 'self').e,
        },
        stmt(
          rMethod(rField(self, 'view_geometry'), 'publish', [
            rPath('__pui_geometry_revision'),
            caps.geometry.request
              ? b.value(caps.geometry.request, 'self').e
              : rPath('__pui_geometry_revision'),
          ])
        ),
      ]
    : [];
  const joined = b.parts.joins.length > 0 || b.parts.owns.length > 0;
  const wrappedTail = (): Expr => {
    let wrapped = anatomy.wrap(root.tail!);
    if (caps.geometry) {
      const { callback } = caps.geometry;
      const wrap =
        callback && b.info.partActions.has(callback) ? 'view_geometry_with_parts' : 'view_geometry';
      wrapped = rCall(`p::view_geometry::${wrap}`, [
        wrapped,
        rMethod(rField(self, 'view_geometry'), 'handle'),
        rPath('__pui_geometry_revision'),
        rMethod(cx, 'weak_entity'),
        rMethod(cx, 'entity_id'),
        caps.geometry.callback
          ? rCall('Some', [rPath('Self::__pui_geometry_sample')])
          : rPath('None'),
      ]);
    }
    if (cleanup) {
      wrapped = rCall('p::view_epoch::view_epoch', [
        wrapped,
        rMethod(rField(self, 'view_epoch'), 'clone'),
        rMethod(cx, 'entity'),
        rPath('Self::__pui_unmounted'),
      ]);
    }
    return wrapped;
  };
  const render: Item = {
    kind: 'impl',
    trait: path('g::Render'),
    self: rType(N),
    items: [
      fn(
        'render',
        [
          selfRef(true),
          param(
            hasSlot(body.view) ||
              hostStmts.length ||
              anatomy.drawn.length ||
              gpuiHasTransition(body, caps)
              ? 'window'
              : '_window',
            {
              kind: 'ref',
              mut: true,
              to: rType('g::Window'),
            }
          ),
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
            // A fact that is published here can leave a hook for the frame being drawn.
            ...hostStmts,
            ...anatomy.drawn,
            ...renderGeometryStmts,
            ...texts,
            ...root.stmts,
          ],
          // View geometry binds layout bounds to revisions; view epoch reports window departure;
          // a part stays joined, and a root is watched, while its view is drawn.
          tail:
            cleanup || hasGeometry || joined
              ? scoped
                ? {
                    kind: 'if',
                    cond: inactive(self),
                    then: { stmts: [], tail: rMethod(root.tail!, 'into_any_element') },
                    else: {
                      stmts: [],
                      tail: rMethod(wrappedTail(), 'into_any_element'),
                    },
                  }
                : wrappedTail()
              : root.tail,
        }
      ),
    ],
  };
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
  items.push({ kind: 'impl', self: rType(N), items: [...methods, ...b.helpers()] }, render);
  return items;
}

const keyType = (k: number) => rType(`__PuiContextKey${k}`);
const provType = (k: number) => rType('Prov', [keyType(k)]);
const repaintStmts = (publishes: boolean, geometry = false): Stmt[] => [
  ...(publishes ? [stmt(rMethod(rPath('self'), '__pui_refresh', [cx]))] : []),
  ...(geometry ? [stmt(rMethod(rPath('self'), '__pui_publish_geometry'))] : []),
  notify,
];

const SHARED_KEY = 'Key';

/** The id a mount reports for a missing key. A shared key has one id in every module. */
const missingKey = ({ index }: { index: number }, mod: RustModule, own: Expr): Expr =>
  mod.shared.keys.has(index) ? rMethod(rPath(`__PuiContextKey${index}::KEY`), 'binding_id') : own;

/** The nominal type of one Context key, which makes its providers. */
function nominalKey(
  K: string,
  { type }: { type: ValueType },
  id: string,
  types: RustTypes,
  vis: Vis
): Item[] {
  const value = types.type(type);
  const ref: Type = { kind: 'ref', to: value };
  return [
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
          tail: types.differs(type, rDeref(rPath('a')), rDeref(rPath('b'))),
        }),
      ],
    },
    {
      kind: 'impl',
      self: rType(K),
      items: [
        {
          kind: 'const',
          vis,
          name: 'KEY',
          type: rType('Self'),
          value: rCall('Self', [{ kind: 'tuple', items: [] }]),
        },
        {
          ...pubFn('binding_id', [{ kind: 'self' }], staticStr, {
            stmts: [],
            tail: { kind: 'str', value: id },
          }),
          const: true,
        } as Item,
        pubFn(
          'provider',
          [{ kind: 'self' }, param('v', value)],
          rType('pc::Provider', [rType('Self')]),
          { stmts: [], tail: rCall('pc::Provider::new', [rPath('v')]) }
        ),
      ],
    },
  ];
}

/** Nominal context keys, `ScopeKey`, and `ContextScope::with` shared by rooted and scoped units. */
function contextKeyItems(mod: RustModule): {
  keyItems: Item[];
  scopeKeyTrait?: Item;
  withMethod?: Item;
} {
  const { unit, types } = mod;
  const keys = unit.ir.keys;
  if (!keys.length) return { keyItems: [] };
  const scope = rType('ContextScope');
  const sRef = (mut = false): Type => ({ kind: 'ref', mut, to: scope });
  const keyItems: Item[] = [];
  const slot = (k: number) => rField(rPath('s'), `provider_${k}`);
  keys.forEach((key, k) => {
    const K = `__PuiContextKey${k}`;
    const module = mod.shared.keys.get(k);
    keyItems.push(
      ...(module === undefined
        ? nominalKey(K, key.binding, key.binding.id, types, 'pub(super)')
        : [
            {
              kind: 'use' as const,
              vis: 'pub' as const,
              tree: { path: [...module.split('::'), SHARED_KEY], alias: K },
            },
          ]),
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
              stmts: [
                ...(module === undefined
                  ? []
                  : [
                      assign(
                        rField(rPath('s'), 'shared'),
                        rMethod(rField(rPath('s'), 'shared'), 'with', [rBorrow(rPath('v'))])
                      ),
                    ]),
                assign(slot(k), rCall('Some', [rPath('v')])),
              ],
            }
          ),
        ],
      }
    );
  });
  const kParam = {
    kind: 'type' as const,
    name: 'K',
    bounds: [{ kind: 'path' as const, path: path('ScopeKey') }],
  };
  const scopeKeyTrait: Item = {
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
  };
  const withMethod: Item = {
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
  } as Item;
  return { keyItems, scopeKeyTrait, withMethod };
}

/** The scope a rooted unit mounts into: one provider slot per context key, the nominal key
 * types a host uses to supply them, and the error a mount reports for a missing one. */
function rootScopeItems(mod: RustModule): Item[] {
  if (!mod.rooted) return [];
  const keys = mod.unit.ir.keys;
  const scope = rType('ContextScope');
  const { keyItems, scopeKeyTrait, withMethod } = contextKeyItems(mod);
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
    ...keyItems,
    {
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
    },
  ];
  if (scopeKeyTrait && withMethod) {
    items.push(scopeKeyTrait, {
      kind: 'impl',
      self: scope,
      items: [
        withMethod,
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
    });
  }
  return items;
}

const emptyEnv: RustEnv = {
  locals: new Map(),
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

const generatedModule = (name: string, items: Item[]): Item => ({
  kind: 'mod',
  attrs: [{ meta: { path: path('allow'), args: ALLOW.map((a) => ({ path: path(a) })) } }],
  name,
  items,
});

/** The module that declares one Context key or anatomy family for the modules that share it. */
export function lowerGpuiDeclaration(ir: ComponentIR, id: string): Item[] {
  const { key, family, types } = sharedDeclaration(ir, id);
  const own = { ...ir, types: [...types], keys: key ? [key] : [], externs: [] };
  const data = new RustTypes(own, SHARED_ROOT, [], undefined, { exported: true });
  const items = [
    ...data.items(),
    ...(key
      ? nominalKey(SHARED_KEY, key.binding, key.binding.name, data, 'pub')
      : sharedPartItems(family, data)),
  ];
  const name = '__pui_generated';
  return [
    generatedModule(name, [
      { kind: 'use', global: true, tree: { path: ['gpui'], alias: 'g' } },
      ...gpuiSupportUse(items, false),
      { kind: 'type', name: 'Str', type: rType('g::SharedString') },
      ...items,
    ]),
    { kind: 'use', vis: 'pub', tree: { path: ['self', name], glob: true } },
  ];
}

export const gpuiHost: RustHost = {
  storage: gpuiStorage,
  repaint: (scoped, publishes, geometry) =>
    scoped
      ? [stmt(rMethod(rPath('self'), '__pui_refresh', [rBool(false), cx])), notify]
      : repaintStmts(publishes, Boolean(geometry)),
  committed: () => rPath('ActionOutcome::Committed'),
  failed: (reason) => rCall('ActionOutcome::Failed', [reason]),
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
  reserve: (component, entry) =>
    stmt(
      rMethod(rField(rField(rPath('self'), 'publication'), 'q'), 'push_back', [
        rPath(`${component}Command::Action${entry}`),
      ])
    ),
  afterFrame: (entry) =>
    stmt(
      rMethod(rField(rPath('self'), 'after_frame'), 'wait', [{ kind: 'int', value: entry }, cx])
    ),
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
  startTask: (taskIndex, entryMethod, args) =>
    stmt({
      kind: 'block',
      block: {
        stmts: [
          {
            kind: 'let',
            pat: rIdent('start'),
            init: {
              kind: 'closure',
              move: true,
              params: [
                { pat: rIdent('owner'), type: { kind: 'ref', mut: true, to: rType('Self') } },
                { pat: rIdent('cx'), type: cxType },
              ],
              body: rMethod(rPath('owner'), entryMethod, [cx, ...args]),
            },
          },
          stmt(
            rMethod(rField(rPath('self'), `owned_task_${taskIndex}`), 'defer', [cx, rPath('start')])
          ),
        ],
      },
    }),
  cancelTask: (taskIndex) =>
    stmt(rMethod(rField(rPath('self'), `owned_task_${taskIndex}`), 'defer_cancel', [cx])),
  taskComplete: (value) =>
    rCall('Ok', [rCall('ot::TaskStep::complete', [value ?? { kind: 'tuple', items: [] }])]),
  taskFail: (failure) => rCall('Err', [failure]),
  taskAwait: (
    externIndex,
    externIntrinsic,
    externRetType,
    args,
    segmentMethod,
    carryVars,
    awaitedVar
  ) => {
    const start: Expr =
      externIntrinsic === 'delay'
        ? {
            kind: 'closure',
            move: true,
            params: [{ pat: rIdent('cx') }],
            body: {
              kind: 'block',
              block: {
                stmts: [
                  { kind: 'let', pat: rIdent('ms'), init: args[0]! },
                  {
                    kind: 'let',
                    pat: rIdent('bg'),
                    init: rMethod(cx, 'background_executor'),
                  },
                  {
                    kind: 'let',
                    pat: rIdent('dur'),
                    init: rCall('::std::time::Duration::from_secs_f64', [
                      {
                        kind: 'binary',
                        op: '/',
                        left: rMethod(rPath('ms'), 'max', [{ kind: 'float', value: 0 }]),
                        right: { kind: 'float', value: 1000 },
                      },
                    ]),
                  },
                  {
                    kind: 'let',
                    pat: rIdent('timer'),
                    init: rMethod(rPath('bg'), 'timer', [rPath('dur')]),
                  },
                  {
                    kind: 'let',
                    pat: rIdent('task'),
                    init: rMethod(rPath('bg'), 'spawn', [
                      {
                        kind: 'block',
                        async: true,
                        move: true,
                        block: {
                          stmts: [stmt({ kind: 'await', expr: rPath('timer') })],
                          tail: {
                            kind: 'call',
                            fn: {
                              kind: 'path',
                              path: {
                                segments: [
                                  ...(externRetType as Extract<Type, { kind: 'path' }>).path
                                    .segments,
                                  { name: 'ok' },
                                ],
                              },
                            },
                            args: [rPath('ms')],
                          },
                        },
                      },
                    ]),
                  },
                ],
                tail: rCall('ot::TaskOperation::cancellable', [rPath('task')]),
              },
            },
          }
        : {
            kind: 'closure',
            move: true,
            params: [{ pat: rIdent('cx') }],
            body: rCall(`__pui_ext_${externIndex}`, [...args, cx]),
          };
    const resume: Expr = {
      kind: 'closure',
      move: true,
      params: [
        { pat: rIdent('owner'), type: { kind: 'ref', mut: true, to: rType('Self') } },
        { pat: rIdent('cx') },
        { pat: awaitedVar ? rIdent(awaitedVar) : { kind: 'wild' } },
      ],
      body: rMethod(rPath('owner'), segmentMethod, [
        cx,
        ...carryVars.map(rPath),
        ...(awaitedVar ? [rPath(awaitedVar)] : []),
      ]),
    };
    return rCall('Ok', [rCall('ot::TaskStep::awaiting', [start, resume])]);
  },
  taskCallJoin: (joinMethod, args) => rMethod(rPath('self'), joinMethod, [cx, ...args]),
  taskInitPending: (fieldIndex) => ({
    kind: 'let',
    pat: rIdent(`pending_${fieldIndex}`, true),
    init: rCall('p::PendingWrite::new', [rBorrow(rField(rPath('self'), `field_${fieldIndex}`))]),
  }),
  scope: (mod) => [...scopeItems(mod), ...rootScopeItems(mod)],
  component,
  module: (name, items, mod) => [
    generatedModule(name, [
      { kind: 'use', global: true, tree: { path: ['gpui'], alias: 'g' } },
      ...gpuiSupportUse(items, mod.unit.ir.keys.length > 0),
      {
        kind: 'type',
        name: 'Cx',
        generics: [lt('a'), { kind: 'type', name: 'T' }],
        type: rType('g::Context', [lt('a'), rType('T')]),
      },
      ...(mod.unit.ir.keys.length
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
    ]),
    { kind: 'use', vis: 'pub', tree: { path: ['self', name], glob: true } },
    // Exported context keys are constants of their nominal key types.
    ...mod.unit.ir.keys.flatMap((key, k): Item[] =>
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
