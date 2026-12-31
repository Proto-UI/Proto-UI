/**
 * Explicit typed component lowering context shared across all GPUI component submodules.
 * Replaces the monolithic closure inside `hosts/gpui.ts::component()`.
 */
import { capabilityOf, type ChildView, type ComponentBody, type ValueType } from '../../ir.ts';
import { path, type Expr, type Item, type Stmt, type Type } from '../../emit/rust-ast.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rType } from '../../emit/rust-data.ts';
import type { RustBody, RustModule } from '../../emit/rust-local.ts';
import { hasGpuiActions } from '../../emit/rust-names.ts';
import {
  gpuiCaptures,
  gpuiClosure as closure,
  gpuiEntityStorage,
  gpuiSlotNames,
  resolveGpuiCapabilities,
  type HostCapture,
} from '../gpui-bindings.ts';
import { anatomyBody } from '../gpui-anatomy.ts';
import {
  assign,
  cx,
  cxType,
  fnBound,
  keyType,
  lt,
  mutBorrow,
  notify,
  outcome,
  param,
  pubFn,
  repaintStmts,
  returnStmt,
  selfPath,
  selfRef,
  stmt,
  sty,
} from './rust-ast-helpers.ts';

export interface GpuiProjected {
  readonly name: string;
  readonly type: ValueType;
  readonly fn: string;
}

export interface GpuiFixedProp {
  readonly name: string;
  readonly id: string;
}

export type GpuiCapabilities = ReturnType<typeof resolveGpuiCapabilities>;
export type GpuiStorage = ReturnType<typeof gpuiEntityStorage>;
export type GpuiAnatomy = ReturnType<typeof anatomyBody>;

export interface GpuiComponentContext {
  readonly b: RustBody;
  readonly mod: RustModule;
  readonly body: ComponentBody;
  readonly N: string;
  readonly ty: RustBody['ty'];
  readonly x: RustBody['x'];
  readonly types: RustBody['types'];
  readonly scoped: boolean;
  readonly rooted: boolean;
  readonly keyed: boolean;
  readonly queued: boolean;
  readonly cleanup: boolean;
  /** Whether the part holds the lease of its view: for its hooks, or to tell whether it is current. */
  readonly leased: boolean;
  readonly hasGeometry: boolean;
  readonly hasAxis: boolean;
  readonly hasTextControl: boolean;
  readonly hasScroll: boolean;
  readonly hasEntries: boolean;
  readonly hasFallback: boolean;
  readonly facade: boolean;
  readonly sites: readonly ChildView[];
  readonly projection: Type;
  readonly captures: readonly HostCapture[];
  readonly caps: GpuiCapabilities;
  readonly focus: GpuiCapabilities['focus'];
  readonly slotNames: boolean;
  readonly storage: GpuiStorage | undefined;
  readonly command: Type;
  readonly fixed: readonly GpuiFixedProp[];
  readonly inputError: Type;
  readonly rawPropsName: string;
  readonly resolvedPropsType: Type;
  readonly projected: readonly GpuiProjected[];
  readonly anatomy: GpuiAnatomy;
  readonly createdNow: RustBody['created'];
  readonly repaint: Stmt[];
  readonly setPropsReturn: Type | undefined;
  slotDoc(name: string): { doc?: string };
  variant(name: string, args: Expr[]): Expr;
  entryArgs(e: { args: Expr[] }, ...extra: Expr[]): Expr[];
  publishing(owner: Expr): Expr;
  idle(owner: Expr): Expr;
  enqueue(on: Expr, cmd: Expr, c: Expr): Expr;
  mark(owner: Expr, delivered: boolean): Stmt;
  releaseCaptures(app: Expr): Stmt[];
  captureSetters(guard: (capture: HostCapture) => Stmt[], observe: boolean): Item[];
  inactive(on?: Expr): Expr;
  active(on?: Expr): Expr;
  retiredGuard(value?: Expr, allowEnding?: boolean): Stmt;
  publish(deliver: boolean): Stmt[];
  resolvePropsInit(prev: Expr): Stmt[];
  keyValue(k: number): ValueType;
  contextFieldType(k: number): Type;
  boundProvider(receiver: Expr, k: number): Expr;
  accept(deliver: boolean, changed: Expr | undefined): Stmt[];
  fixedChecks(onError: (err: Expr) => Stmt[]): Stmt[];
  fixedResult(value: Expr | undefined): Expr | undefined;
}

export function createComponentContext(b: RustBody, mod: RustModule): GpuiComponentContext {
  const { body, name: N, ty, x, types } = b;
  const scoped = mod.scoped;
  const sites = b.childSites;
  const projection = rType(`${N}Projection`);
  const appearance: Type = {
    kind: 'dyn',
    bounds: [fnBound([{ kind: 'ref', to: projection }, sty])],
  };
  const captures = gpuiCaptures(body, appearance.bounds);
  const caps = resolveGpuiCapabilities(body, b.info, b.unit.styleVariables.get(body.id) ?? []);
  const focus = caps.focus;
  const slotNames = gpuiSlotNames(body, caps);
  const slotDoc = (name: string) =>
    name !== 'content'
      ? {}
      : slotNames
        ? { doc: 'The text inside is the accessible name. Nested text must be a `gpui::Text`.' }
        : capabilityOf(body.capabilities, 'accessible')?.meta?.parts?.length
          ? {
              doc: 'The text inside can name the root of this part, where nested text must be a `gpui::Text`. Only a plain string can describe it.',
            }
          : caps.controlLabel?.role === 'label'
            ? {
                doc: 'The text inside names the control. Nested text must be a `gpui::Text`, and reaches only a control that comes after the label.',
              }
            : {};
  const hasGeometry = Boolean(caps.geometry);
  const hasAxis = Boolean(caps.axis);
  const hasTextControl = Boolean(caps.textControl);
  const hasScroll = Boolean(caps.scroll);
  const storage = scoped ? undefined : gpuiEntityStorage(b, captures, caps);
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
  const fixed: GpuiFixedProp[] = body.props.flatMap((p, i) =>
    p.controlMode === 'fixed-instance' ? [{ name: p.name, id: b.propIds[i]! }] : []
  );
  const inputError = rType(`${N}InputError`);
  // A rooted body mounts into a ContextScope: it reads and provides context and runs its
  // lifecycle hooks. Only a parent's retirement could end it before release, and a root has none.
  const rooted = mod.rooted;
  const keyed = !scoped && b.unit.ir.keys.length > 0;
  const cleanup = b.mounted.length > 0 || b.updated.length > 0 || b.unmounted.length > 0;
  const leased =
    cleanup ||
    [...b.unit.bodies.get(body.id)!.behaviors.values()].some((facts) =>
      facts.capOpSites.some((site) => site.cap === 'view' && site.op === 'isCurrent')
    );
  if (cleanup && !queued)
    throw new Error(`GPUI internal error: ${N} has view hooks outside a publication queue.`);

  const releaseCaptures = (app: Expr): Stmt[] =>
    captures.map(({ name }) =>
      stmt(rCall('p::replace_opt', [app, mutBorrow(rField(selfPath, name)), rPath('None')]))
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
                      .map(({ name: held }): Expr => rMethod(rField(selfPath, held), 'is_none'))
                      .reduce((left, right) => ({ kind: 'binary', op: '&&', left, right })),
                    then: { stmts: [stmt(rCall('Self::__pui_observe_release', [cx]))] },
                  }),
                ]
              : []),
            stmt(
              rCall('p::replace_opt', [
                cx,
                mutBorrow(rField(selfPath, name)),
                rCall('Some', [rCall('Box::new', [rPath(value)])]),
              ])
            ),
            notify,
          ],
        },
        slotDoc(name)
      );
    });

  const inactive = (on: Expr = selfPath): Expr =>
    cleanup
      ? { kind: 'binary', op: '||', left: rField(on, 'retired'), right: rField(on, 'ending') }
      : rField(on, 'retired');

  const active = (on: Expr = selfPath): Expr =>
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
      cond: allowEnding ? rField(selfPath, 'retired') : inactive(selfPath),
      then: { stmts: [returnStmt(value)] },
    });

  const repaint = repaintStmts(
    b.provides.some((p) => !p.fixed),
    hasGeometry,
    hasAxis,
    hasTextControl,
    hasScroll,
    Boolean(caps.media)
  );

  // One accepted publication of new inputs, a new scope or a changed context value.
  const publish = (deliver: boolean): Stmt[] =>
    deliver
      ? [
          stmt(rCall('p::begin_delivery', [cx])),
          ...b.acceptInputs(),
          ...b.observeInputs(),
          ...repaint,
          mark(selfPath, true),
        ]
      : [...b.acceptInputs(), ...b.observeInputs(), ...repaint];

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

  const keyValue = (k: number) => b.unit.ir.keys[k]!.binding.type;

  const projected: GpuiProjected[] = body.projections.map((p, i) => ({
    name: b.projectionIds[i]!,
    type: body.behaviors.find((beh) => beh.binding.id === p.fn)!.binding.type,
    fn: p.fn,
  }));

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

  const anatomy = anatomyBody(b, mod, inactive, caps.focusBlocks);
  const createdNow = b.created.filter(
    ({ index }) => !b.afterFrame.some((entry) => entry.created && entry.index === index)
  );
  const facade = hasGpuiActions(body);
  const hasEntries = b.entries.length > 0;

  const accept = (deliver: boolean, changed: Expr | undefined): Stmt[] =>
    changed
      ? [
          ...resolvePropsInit(rCall('Some', [rBorrow(rField(selfPath, 'props'))])),
          { kind: 'let', pat: rIdent('changed'), init: changed },
          assign(rField(selfPath, 'props'), rPath('props')),
          stmt({
            kind: 'if',
            cond: rPath('changed'),
            then: {
              stmts: keyed ? [stmt(rMethod(selfPath, '__pui_publish', [cx]))] : publish(deliver),
            },
          }),
        ]
      : [
          ...resolvePropsInit(rCall('Some', [rBorrow(rField(selfPath, 'props'))])),
          assign(rField(selfPath, 'props'), rPath('props')),
        ];

  const fixedChecks = (onError: (err: Expr) => Stmt[]): Stmt[] =>
    fixed.map(({ name, id }) => {
      const present = (on: Expr) => rMethod(rField(on, id), 'is_some');
      const was = present(rField(selfPath, 'props'));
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

  return {
    b,
    mod,
    body,
    N,
    ty,
    x,
    types,
    scoped,
    rooted,
    keyed,
    queued,
    cleanup,
    leased,
    hasGeometry,
    hasAxis,
    hasTextControl,
    hasScroll,
    hasEntries,
    hasFallback,
    facade,
    sites,
    projection,
    captures,
    caps,
    focus,
    slotNames,
    storage,
    command,
    fixed,
    inputError,
    rawPropsName,
    resolvedPropsType,
    projected,
    anatomy,
    createdNow,
    repaint,
    setPropsReturn,
    slotDoc,
    variant,
    entryArgs,
    publishing,
    idle,
    enqueue,
    mark,
    releaseCaptures,
    captureSetters,
    inactive,
    active,
    retiredGuard,
    publish,
    resolvePropsInit,
    keyValue,
    contextFieldType,
    boundProvider,
    accept,
    fixedChecks,
    fixedResult,
  };
}
