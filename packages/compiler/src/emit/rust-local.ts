/** Native Rust lowering of one or more component bodies whose entries commit directly. Multi-body
 * units share data types and compose keyed child components through a host's scoped lifecycle;
 * a serialized body runs its entries behind the host's publication queue. Behaviors and data stay
 * plain Rust while the host binds the lowered pieces to its framework. */
import {
  capabilityActionIds,
  componentBodies,
  inputFields,
  lookupDataType,
  trivialPureValue,
  viewNodes,
  type Behavior,
  type CapabilityUse,
  type ChildView,
  type ComponentBody,
  type ComponentIR,
  type DataType,
  type EventConnection,
  type SourceSpan,
  type ValueType,
} from '../ir.ts';
import {
  affectedObservers,
  type BodyAnalysis,
  type ContextRequirement,
  type LoweredUnit,
} from '../middle.ts';
import {
  path,
  withRustOrigin,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Stmt,
  type Type,
} from './rust-ast.ts';
import { rustExprs, type RustEnv, type RustExprs, type Val } from './rust-expr.ts';
import {
  finishBlock,
  rustFlow,
  type FlowMode,
  type RustFlowHost,
  type RustFlowTaskHost,
  type RustTaskSegment,
} from './rust-flow.ts';
import { rBorrow, rCall, rDeref, rField, rIdent, rMethod, rPath, RustTypes } from './rust-data.ts';
import { argument, memberName, rustName } from './rust-names.ts';
import { rustShared, type RustShared } from './rust-shared.ts';
import {
  ANATOMY_LOOKUPS,
  privatePartItems,
  rustBodyParts,
  rustLookups,
  rustPartRoles,
  type RustBodyParts,
  type RustPartRole,
} from './rust-anatomy.ts';
import type { SharedModules } from '../shared-declarations.ts';

/** Capability realizations a body may use here; every other kind stays with its old printer. */
const CAPABILITIES = new Set([
  'focus',
  'positioning',
  'accessible',
  'style-rule',
  'overlay',
  'boundary',
  'geometry',
  'control-label',
  'trigger',
  'preferences',
  'anatomy',
]);
const OPERATIONS = new Set([
  'text.contains',
  'text.fromNumber',
  'clock.now',
  ...[...ANATOMY_LOOKUPS].map((op) => `anatomy.${op}`),
]);
const GEOMETRY_SAMPLE_FIELDS: Readonly<Record<string, ValueType>> = {
  generation: 'number',
  revision: 'number',
  requested: 'number',
  status: 'text',
  measurable: 'bool',
  width: 'number',
  height: 'number',
};
const GEOMETRY_SAMPLE_FIELD_COUNT = Object.keys(GEOMETRY_SAMPLE_FIELDS).length;

function supportsRustGeometryCallback(ir: ComponentIR, fn: Behavior | undefined): boolean {
  if (!fn) return false;
  if (fn.params.length === 0) return true;
  if (fn.params.length !== 1) return false;
  const payload = lookupDataType(ir.types, fn.params[0]!.type);
  return (
    payload?.kind === 'record' &&
    payload.fields.length === GEOMETRY_SAMPLE_FIELD_COUNT &&
    new Set(payload.fields.map((field) => field.name)).size === GEOMETRY_SAMPLE_FIELD_COUNT &&
    payload.fields.every(
      (field) =>
        Object.hasOwn(GEOMETRY_SAMPLE_FIELDS, field.name) &&
        field.type === GEOMETRY_SAMPLE_FIELDS[field.name]
    )
  );
}

function supportsRustCapability(
  ir: ComponentIR,
  body: ComponentBody,
  info: BodyAnalysis,
  c: CapabilityUse,
  scoped: boolean
): boolean {
  if (!CAPABILITIES.has(c.kind)) return false;
  if (c.callback === undefined) return true;
  const fn = body.behaviors.find((behavior) => behavior.binding.id === c.callback);
  if (c.kind === 'control-label') return fn !== undefined && fn.params.length === 0;
  if (c.kind === 'boundary') return !scoped && fn !== undefined && fn.params.length === 0;
  // A native callback has nowhere to return a value a serialized body completes later.
  if (c.kind === 'accessible')
    return fn?.params.length === 0 && !(info.serialized && fn.binding.type !== 'unit');
  if (c.kind === 'geometry')
    return (
      supportsRustGeometryCallback(ir, fn) &&
      !(info.serialized && fn !== undefined && fn.binding.type !== 'unit')
    );
  return false;
}

/** Local pointer events a native host binds through mouse listeners. */
export const NATIVE_POINTER_EVENTS = new Set([
  'pointer.down',
  'pointer.move',
  'pointer.up',
  'pointer.enter',
  'pointer.leave',
  'pointer.cancel',
]);

/** Window-scoped pointer events a native host binds through global pointer boundaries. */
export const NATIVE_GLOBAL_POINTER_EVENTS = new Set(['pointer.down', 'pointer.move', 'pointer.up']);

/** Press outcomes a native host reports without facts. */
const NATIVE_PRESS_EVENTS = new Set(['press.commit', 'press.cancel']);

/** Local key events a native host binds through key listeners. */
export const NATIVE_KEY_EVENTS = new Set(['key.down', 'key.up']);

/** Whether one event connection is inside the native Rust cohort; decided from structure only. */
function supportsRustConnection(
  ir: ComponentIR,
  body: ComponentBody,
  connection: EventConnection
): boolean {
  const fn = body.behaviors.find((behavior) => behavior.binding.id === connection.fn);
  if (!fn) return false;
  if (connection.scope) {
    if (!NATIVE_GLOBAL_POINTER_EVENTS.has(connection.event) && connection.event !== 'key.down')
      return false;
  } else if (NATIVE_PRESS_EVENTS.has(connection.event)) {
    return !connection.payload && !connection.response && fn.params.length === 0;
  } else if (
    !NATIVE_POINTER_EVENTS.has(connection.event) &&
    !NATIVE_KEY_EVENTS.has(connection.event)
  ) {
    return false;
  }
  if (connection.payload !== undefined) {
    const payload = lookupDataType(ir.types, connection.payload);
    const facts = inputFields(connection.event) ?? {};
    const count = Object.keys(facts).length;
    if (
      payload?.kind !== 'record' ||
      payload.fields.length !== count ||
      new Set(payload.fields.map((field) => field.name)).size !== count ||
      payload.fields.some((field) => field.type !== facts[field.name])
    )
      return false;
    if (
      fn.params.length > 1 ||
      (fn.params.length === 1 && fn.params[0]!.type !== connection.payload)
    )
      return false;
  } else if (fn.params.length) return false;
  if (connection.response) {
    if (connection.event === 'pointer.enter' || connection.event === 'pointer.leave') return false;
    const when = body.behaviors.find(
      (behavior) => behavior.binding.id === connection.response!.when
    );
    if (!when || when.params.length > 1) return false;
    if (
      when.params.length === 1 &&
      (connection.payload === undefined || when.params[0]!.type !== connection.payload)
    )
      return false;
  }
  return true;
}

/** Capabilities a root mounted without the scoped lifecycle can carry. */
const ROOTED_CAPABILITIES = new Set(['geometry', 'accessible', 'control-label', 'anatomy']);

/**
 * How the unit's views are constructed. `plain` takes its props and host closures directly.
 * `rooted` mounts one body into a context scope. `scoped` adds the style resolver, focus handle,
 * tasks, keyed children, registered anatomy parts and shared Context keys to that scope.
 */
function rustShape({ ir }: LoweredUnit, shares: boolean): 'plain' | 'rooted' | 'scoped' {
  if (ir.components.length || ir.tasks.length || shares) return 'scoped';
  if (!ir.keys.length && !ir.created.length && !ir.unmounted?.length) return 'plain';
  return ir.capabilities.every((use) => ROOTED_CAPABILITIES.has(use.kind)) &&
    ![...viewNodes(ir.view)].some((node) => node.kind === 'element' && node.style)
    ? 'rooted'
    : 'scoped';
}

/** Whether a GPUI unit is inside the native Rust cohort; decided from structure and facts only. */
export function supportsRustModule(unit: LoweredUnit, shared?: SharedModules): boolean {
  const ir = unit.ir;
  const bodies = componentBodies(ir);
  const shares =
    rustPartRoles(unit, shared).length > 0 || ir.keys.some((key) => shared?.has(key.binding.id));
  const scoped = rustShape(unit, shares) === 'scoped';
  const byId = new Map(bodies.map((b) => [b.id, b]));
  return bodies.every((body) => {
    const info = unit.bodies.get(body.id);
    if (!info) return false;
    const valueEntry = (id: string) =>
      body.behaviors.some((fn) => fn.binding.id === id && fn.binding.type !== 'unit');
    const paramsOf = (id: string) =>
      body.behaviors.some((fn) => fn.binding.id === id && fn.params.length);
    const plainEntry = (id: string) => !paramsOf(id) && !(info.serialized && valueEntry(id));
    if (
      ![...body.created, ...(body.unmounted ?? [])].every(plainEntry) ||
      body.observers?.some(
        (o) => !info.serialized || valueEntry(o.fn) || o.watched.some(paramsOf)
      ) ||
      body.connections?.some(
        (c) => !supportsRustConnection(ir, body, c) || (info.serialized && valueEntry(c.fn))
      ) ||
      body.capabilities.some((c) => !supportsRustCapability(ir, body, info, c, scoped))
    )
      return false;
    for (const node of viewNodes(body.view)) {
      if (node.kind === 'text' || node.kind === 'slot') continue;
      if (node.kind === 'child') {
        if (bodies.length === 1) return false;
        const child = byId.get(node.component);
        if (!child) return false;
        for (const prop of child.props) {
          if (
            !prop.default &&
            lookupDataType(ir.types, prop.type)?.kind !== 'presence' &&
            !node.props.some((supplied) => supplied.name === prop.name)
          )
            return false;
        }
        continue;
      }
      if (node.kind === 'svg' || node.kind === 'geometry-choice') continue;
      if (node.kind !== 'element') return false;
      if (node.activate && !plainEntry(node.activate)) return false;
    }
    return body.behaviors.every((fn) => {
      const facts = info.behaviors.get(fn.binding.id);
      if (!facts) return true;
      const capOps = [...facts.capOps].filter((op) => !op.startsWith('anatomy:'));
      if (!capOps.every((op) => OPERATIONS.has(op))) return false;
      if (fn.phase === 'pure' || fn.phase === 'init') return true;
      const sites = new Set(facts.capOpSites.map((site) => `${site.cap}.${site.op}`));
      return (fn.phase === 'action' || fn.phase === 'task') && capOps.every((op) => sites.has(op));
    });
  });
}

/** One private entry method; public actions and input connections may share it. */
export interface RustEntry {
  index: number;
  params: Param[];
  args: Expr[];
  type: ValueType;
  mayFail: boolean;
  /** The method body in direct or value mode. */
  body: Block;
}

export interface RustAction extends RustEntry {
  /** Public facade name. */
  name: string;
}

export interface RustTaskInfo {
  readonly index: number;
  readonly fnIndex: number;
  readonly name: string;
  readonly policy: 'latest' | 'serial' | 'parallel';
  readonly retType: ValueType;
  readonly entryMethod: string;
  readonly writtenFields: readonly { index: number; type: ValueType }[];
  readonly segments: readonly RustTaskSegment[];
}

/** Where storage is read: the instance, a listener's view, or the new props at construction. */
export type Receiver = 'self' | 'view' | 'new';

/** One lowered component, read by its host. */
export interface RustBody {
  readonly unit: LoweredUnit;
  readonly body: ComponentBody;
  readonly index: number;
  readonly info: BodyAnalysis;
  readonly name: string;
  readonly types: RustTypes;
  readonly x: RustExprs;
  readonly propIds: readonly string[];
  readonly projectionIds: readonly string[];
  readonly signalIds: readonly string[];
  readonly actions: readonly RustAction[];
  /** Every private entry, once per behavior: public actions first, then input connections,
   * activations and lifecycle hooks. */
  readonly entries: readonly RustEntry[];
  readonly tasks: readonly RustTaskInfo[];
  readonly observerFields: readonly { name: string; type: Type }[];
  /** Hooks run once after mount, in declaration order; a repeated hook runs again. */
  readonly created: readonly RustEntry[];
  /** Created hooks and observers that look up parts. The host runs them after a frame. */
  readonly afterFrame: readonly { fn: string; index: number; created: boolean }[];
  /** Hooks run when the rendered view leaves its window, in declaration order. */
  readonly unmounted: readonly RustEntry[];
  /** Consumed context keys (indices into the unit's keys), each once, in read order. Storage
   * reads required keys from `context_<key>` and optional keys from `Option<BoundContext>`. */
  readonly contexts: readonly number[];
  /** Consumed context key indices that are optional on this body (not in `requirements`). */
  readonly optionalContexts: ReadonlySet<number>;
  /** Provided context keys and the value each publishes; `fixed` values read no storage. */
  readonly provides: readonly { key: number; fn: string; fixed: boolean }[];
  /** Keys the mount must find in its scope, in first-need order (middle-end fact). */
  readonly requirements: readonly (ContextRequirement & { index: number })[];
  readonly childSites: readonly ChildView[];
  readonly reactiveChildren: boolean;
  readonly styled: boolean;
  readonly reqStyle: SourceSpan | undefined;
  readonly mayFail: boolean;
  readonly parts: RustBodyParts;
  /** The private entry of an action behavior. */
  entry(fn: string): RustEntry;
  ty(t: ValueType): Type;
  /** A root behavior's value, reading storage from a receiver or, at construction, from the
   * new props and the fields initialized before it. */
  value(fn: string, at: Receiver, args?: readonly Val[]): Val;
  fieldInits(): Stmt[];
  observerInits(): Stmt[];
  /** Whether a new props value changes anything a host repaints; undefined: nothing can. */
  propsChanged(): Expr | undefined;
  /** Supplied controlled inputs replace their locals. */
  acceptInputs(): Stmt[];
  /** Observers affected by accepted inputs compare baselines and reserve callbacks. */
  observeInputs(): Stmt[];
  /** Private helpers every lowered piece reached; call after the host lowered its own. */
  helpers(): Item[];
}

/** Host storage layout for component inputs and instance state places. */
export interface RustStorageBinding {
  /** Place expression reading a component prop on `at`. */
  prop(name: string, at: Receiver): Expr;
  /** Place expression reading an instance state field on `at`. */
  field(index: number, at: Receiver): Expr;
  /** Place expression reading the current value of the consumed context key `index` on `at`. */
  context(index: number, at: Receiver): Expr;
  /** Place expression referencing the `Option<BoundContext>` cell of an optional context key. */
  optionalContext(index: number, at: Receiver): Expr;
  /** Assignment expression writing an owned value into an instance state field on `self`. */
  writeField(index: number, value: Expr): Expr;
}

/** Unit-level native Rust lowering context shared across all component bodies. */
export interface RustModule {
  readonly unit: LoweredUnit;
  readonly name: string;
  readonly mod: string;
  readonly types: RustTypes;
  /** Several bodies compose keyed children through the host's scoped child lifecycle. */
  readonly scoped: boolean;
  /** One body mounts as a root into a context scope: it reads or provides context keys or runs
   * lifecycle hooks. Disjoint from `scoped`. */
  readonly rooted: boolean;
  readonly unitStyled: boolean;
  readonly hasMultiChild: boolean;
  readonly hasTasks: boolean;
  readonly reachedExterns: readonly number[];
  readonly externPaths: ReadonlyMap<string, string>;
  /** Anatomy roles whose parts register. */
  readonly partRoles: readonly RustPartRole[];
  readonly shared: RustShared;
  readonly bodies: readonly RustBody[];
  body(id: string): RustBody;
}

export interface RustHost {
  readonly storage: RustStorageBinding;
  /** Statements that publish a repaint after a commit; `publishes`: some provided context
   * value reads storage and is published with it. */
  repaint(scoped: boolean, publishes: boolean, geometry?: boolean): Stmt | Stmt[];
  /** Statements opening and closing one delivered publication of a serialized body. */
  delivery(): [open: Stmt[], close: Stmt[]];
  /** Delivery of a committed signal value. */
  emit(signal: Expr): Stmt;
  /** Reservation of a nullary observer entry behind the current publication. */
  reserve(component: string, entry: number): Stmt;
  /** Request of a nullary entry once the next frame has placed the parts it looks up. */
  afterFrame(entry: number): Stmt;
  /** Terminal outcome expression of a directly committed unit action. */
  committed(): Expr;
  /** Terminal outcome expression of a directly committed action failure. */
  failed(reason: Expr): Expr;
  failure(reason: Expr, file: Expr, start: number, end: number): Expr;
  /** Optional host bindings for owned async tasks. */
  startTask?(taskIndex: number, entryMethod: string, args: readonly Expr[]): Stmt;
  cancelTask?(taskIndex: number): Stmt;
  taskComplete?(value?: Expr): Expr;
  taskFail?(failure: Expr): Expr;
  taskAwait?(
    externIndex: number,
    externIntrinsic: string | undefined,
    externRetType: Type,
    args: readonly Expr[],
    segmentMethod: string,
    carryVars: readonly string[],
    awaitedVar?: string
  ): Expr;
  taskCallJoin?(joinMethod: string, args: readonly Expr[]): Expr;
  taskInitPending?(fieldIndex: number): Stmt;
  scope?(mod: RustModule): Item[];
  component(body: RustBody, mod: RustModule): Item[];
  module(name: string, items: Item[], mod: RustModule): Item[];
}

type Place = { kind: 'p' | 'f' | 'c'; index: number; type: ValueType; optional?: boolean };
const orChanged = (changed: Expr, test: Expr): Stmt => ({
  kind: 'expr',
  expr: { kind: 'binary', op: '|=', left: changed, right: test },
});

function lowerBody(
  unit: LoweredUnit,
  body: ComponentBody,
  index: number,
  host: RustHost,
  types: RustTypes,
  scoped: boolean,
  childSites: readonly ChildView[],
  styled: boolean,
  reqStyle: SourceSpan | undefined,
  partRoles: readonly RustPartRole[]
): RustBody {
  const parts = rustBodyParts(body, partRoles);
  const info = unit.bodies.get(body.id)!;
  const name = rustName(body.name);
  const behIdx = new Map(body.behaviors.map((fn, i) => [fn.binding.id, i]));
  const beh = (id: string) => body.behaviors[behIdx.get(id)!]!;
  const facts = (id: string) => info.behaviors.get(id)!;
  const propIds = body.props.map((p) => rustName(p.name));
  const projectionIds = body.projections.map((p) => rustName(p.name));
  const actionIds = body.actions.map((a) => rustName(a.name));
  const signalIds = body.signals.map((s) => rustName(s.name));
  const places = new Map<string, Place>();
  body.props.forEach((p, index) => places.set(p.id, { kind: 'p', index, type: p.type }));
  body.fields.forEach((f, index) =>
    places.set(f.binding.id, { kind: 'f', index, type: f.binding.type })
  );
  const keyIdx = new Map(unit.ir.keys.map((k, i) => [k.binding.id, i]));
  const requirements = (unit.contextRequirements.get(body.id) ?? []).map((r) => ({
    ...r,
    index: keyIdx.get(r.key)!,
  }));
  const requiredContextIdx = new Set(requirements.map((r) => r.index));
  const contexts: number[] = [];
  for (const c of body.consumes) {
    const index = keyIdx.get(c.key)!;
    if (!contexts.includes(index)) contexts.push(index);
    places.set(c.binding.id, {
      kind: 'c',
      index,
      type: c.binding.type,
      optional: Boolean(c.optional),
    });
  }
  const optionalContexts = new Set<number>(contexts.filter((k) => !requiredContextIdx.has(k)));
  const reads = (id: string) => [...facts(id).reads].filter((r) => places.has(r));
  const ty = (t: ValueType) => types.type(t);
  const copy = (t: ValueType) => types.copy(t);
  /** Parameter type of a borrowed input. */
  const input = (t: ValueType): Type =>
    t === 'text'
      ? { kind: 'ref', to: { kind: 'path', path: path('str') } }
      : copy(t)
        ? ty(t)
        : { kind: 'ref', to: ty(t) };
  const asInput = (place: Expr, t: ValueType): Val =>
    copy(t)
      ? { e: place, t, owned: true }
      : { e: t === 'text' ? rMethod(place, 'as_str') : rBorrow(place), t, owned: false };

  const requested = new Set<number>();
  const call = (id: string, args: readonly Val[], env: RustEnv): Val => {
    const fn = beh(id);
    const leaf = args.length ? undefined : trivialPureValue(fn);
    if (leaf) {
      const val = x.expr(leaf, env);
      withRustOrigin(val.e, fn.binding.source, fn.binding.name);
      return val;
    }
    requested.add(behIdx.get(id)!);
    return {
      e: withRustOrigin(
        {
          kind: 'call',
          fn: rPath(`Self::__pui_fn_${behIdx.get(id)!}`),
          args: [
            ...args.map((arg, i) => x.pass(arg, fn.params[i]!.type)),
            ...reads(id).map((r) => x.bor(env.read(r))),
          ],
        },
        fn.binding.source,
        fn.binding.name
      ),
      t: fn.binding.type,
      owned: true,
    };
  };
  const x = rustExprs(types, body.source, call, rustLookups(types, partRoles, body, parts));

  const storage = (id: string, at: Receiver): Expr => {
    const p = places.get(id)!;
    if (p.kind === 'p') return host.storage.prop(propIds[p.index]!, at);
    if (p.kind === 'c') return host.storage.context(p.index, at);
    return host.storage.field(p.index, at);
  };
  const readOptionalContext = (p: Place, at: Receiver): Val => {
    const i = types.index(p.type);
    const dt = types.ir.types[i] as Extract<DataType, { kind: 'tagged' }>;
    const noneIdx = dt.cases.findIndex((c) => c.tag === 'none');
    const someIdx = dt.cases.findIndex((c) => c.tag === 'some');
    const nonePi = types.index(dt.cases[noneIdx]!.payload);
    const somePi = types.index(dt.cases[someIdx]!.payload);
    const valField = types.members[somePi]![0]!;
    const someCtor = (valExpr: Expr): Expr =>
      rCall(`${types.names[i]!}::Case${someIdx}`, [
        {
          kind: 'struct',
          path: path(types.names[somePi]!),
          fields: [{ name: valField, value: valExpr }],
        },
      ]);
    const noneCtor: Expr = rCall(`${types.names[i]!}::Case${noneIdx}`, [
      { kind: 'struct', path: path(types.names[nonePi]!), fields: [] },
    ]);
    if (!optionalContexts.has(p.index)) {
      return {
        e: someCtor(rMethod(host.storage.context(p.index, at), 'clone')),
        t: p.type,
        owned: true,
      };
    }
    return {
      e: {
        kind: 'match',
        on: rBorrow(host.storage.optionalContext(p.index, at)),
        arms: [
          {
            pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('c')] },
            body: someCtor(rMethod(rDeref(rMethod(rPath('c'), 'read')), 'clone')),
          },
          { pat: { kind: 'path', path: path('None') }, body: noneCtor },
        ],
      },
      t: p.type,
      owned: true,
    };
  };
  const pending = (id: string) => rPath(`pending_${places.get(id)!.index}`);
  /** Storage reads; a staged field reads its pending value. */
  const env = (
    at: Receiver,
    lastUse: RustEnv['lastUse'] = new Set(),
    staged: ReadonlySet<string> = new Set()
  ): RustEnv => ({
    locals: new Map(),
    narrowed: new Map(),
    read: (id) => {
      const p = places.get(id)!;
      const t = p.type;
      if (!staged.has(id)) {
        if (p.kind === 'c' && p.optional) return readOptionalContext(p, at);
        return asInput(storage(id, at), t);
      }
      const e = rMethod(pending(id), 'read');
      return copy(t)
        ? { e: { kind: 'unary', op: '*', expr: e }, t, owned: true }
        : { e: t === 'text' ? rMethod(e, 'as_str') : e, t, owned: false };
    },
    lastUse,
  });
  const value = (fn: string, at: Receiver, args: readonly Val[] = []) =>
    x.read(call(fn, args, env(at)));
  const watched = [...new Set(info.observers.observers.flatMap((o) => o.watched))];
  const watchedIdx = new Map(watched.map((id, i) => [id, i]));
  const observerValue = (id: string, at: Receiver): Expr =>
    x.own(value(id, at), beh(id).binding.type);
  const orExprs = (exprs: readonly Expr[]): Expr =>
    exprs.reduce((a, b) => ({ kind: 'binary', op: '||', left: a, right: b }));
  // A hook that looks up parts waits for a frame, and so does one of a part that emits, because
  // its listener can look them up. Those authored after it wait too, in order.
  const fromFirstLookup = (fns: readonly string[]) => {
    const first = fns.findIndex(
      (fn) => info.partActions.has(fn) || (parts.joins.length > 0 && facts(fn).emits.size > 0)
    );
    return first < 0 ? [] : fns.slice(first);
  };
  const createdWaits = fromFirstLookup(body.created);
  const observerWaits = fromFirstLookup((body.observers ?? []).map((o) => o.fn));
  const afterFrame = [...new Set([...createdWaits, ...observerWaits])].map((fn) => ({
    fn,
    index: behIdx.get(fn)!,
    created: createdWaits.includes(fn),
  }));
  const prepareObservers = (published: readonly string[]) => {
    const matched = affectedObservers(info.observers, published);
    const affected = [...new Set(matched.flatMap((o) => o.watched))];
    const flag = (id: string) => rPath(`observer_changed_${watchedIdx.get(id)!}`);
    const checks: Stmt[] = affected.map((id) => {
      const pos = watchedIdx.get(id)!;
      const slot = rField(rPath('self'), `observer_value_${pos}`);
      const next = rPath('next');
      const watchedFn = beh(id);
      return withRustOrigin(
        {
          kind: 'let',
          pat: rIdent(`observer_changed_${pos}`),
          init: {
            kind: 'block',
            block: {
              stmts: [
                { kind: 'let', pat: rIdent('next'), init: observerValue(id, 'self') },
                {
                  kind: 'let',
                  pat: rIdent('changed'),
                  init: types.differs(watchedFn.binding.type, slot, next),
                },
                { kind: 'expr', expr: { kind: 'binary', op: '=', left: slot, right: next } },
              ],
              tail: rPath('changed'),
            },
          },
        },
        watchedFn.binding.source,
        watchedFn.binding.name
      );
    });
    const schedule: Stmt[] = matched.map((obs) =>
      withRustOrigin(
        {
          kind: 'expr',
          expr: {
            kind: 'if',
            cond: orExprs([...new Set(obs.watched)].map(flag)),
            then: {
              stmts: [
                withRustOrigin(
                  observerWaits.includes(obs.fn)
                    ? host.afterFrame(behIdx.get(obs.fn)!)
                    : host.reserve(name, behIdx.get(obs.fn)!),
                  obs.source,
                  beh(obs.fn).binding.name
                ),
              ],
            },
          },
        },
        obs.source,
        beh(obs.fn).binding.name
      )
    );
    const flags = affected.map(flag);
    return { checks, schedule, flags };
  };

  const extIdx = new Map(unit.ir.externs.map((e, i) => [e.binding.id, i]));
  const taskIdx = new Map(body.tasks.map((t, i) => [t.fn, i]));
  const [open, close] = info.serialized ? host.delivery() : [[], []];
  const flowHost = (
    observed: ReadonlySet<string>,
    staged: ReadonlySet<string> = new Set(),
    taskHost?: RustFlowTaskHost
  ): RustFlowHost => ({
    write: (field, v) =>
      staged.has(field)
        ? rMethod(pending(field), 'write', [v])
        : host.storage.writeField(places.get(field)!.index, v),
    commit: (fields, effects) => {
      const changed = rPath('changed');
      const stagedObserved = fields.some((id) => staged.has(id) && observed.has(id));
      const out: Stmt[] = stagedObserved
        ? [{ kind: 'let', pat: rIdent('changed', true), init: { kind: 'bool', value: false } }]
        : [];
      const tests: Expr[] = [];
      for (const id of fields) {
        const p = places.get(id)!;
        const field = storage(id, 'self');
        if (staged.has(id)) {
          const next = rPath('next');
          out.push({
            kind: 'expr',
            expr: {
              kind: 'if',
              cond: {
                kind: 'let',
                pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('next')] },
                expr: rMethod(pending(id), 'finish'),
              },
              then: {
                stmts: [
                  ...(observed.has(id)
                    ? [orChanged(changed, types.differs(p.type, field, next))]
                    : []),
                  { kind: 'expr', expr: { kind: 'binary', op: '=', left: field, right: next } },
                ],
              },
            },
          });
        } else if (observed.has(id)) {
          const test = types.differs(p.type, rPath(`__prev_${p.index}`), field);
          if (stagedObserved) out.push(orChanged(changed, test));
          else tests.push(test);
        }
      }
      const test = stagedObserved ? changed : tests.length ? orExprs(tests) : undefined;
      const obs = prepareObservers(fields);
      out.push(...obs.checks);
      const publish = (cond: Expr, stmts: Stmt[]): Stmt => ({
        kind: 'expr',
        expr: { kind: 'if', cond, then: { stmts } },
      });
      const hasGeometry = body.capabilities.some((c) => c.kind === 'geometry');
      const repaintStmts = (): Stmt[] => {
        const value = host.repaint(
          scoped,
          body.provides.some((p) => reads(p.fn).length > 0),
          hasGeometry
        );
        return Array.isArray(value) ? value : [value];
      };
      if (effects.length)
        return [
          ...out,
          ...open,
          ...obs.schedule,
          ...(test ? [publish(test, repaintStmts())] : []),
          ...effects,
          ...close,
        ];
      if (!obs.flags.length)
        return test ? [...out, publish(test, [...open, ...repaintStmts(), ...close])] : out;
      const any = orExprs([...(test ? [test] : []), ...obs.flags]);
      return [
        ...out,
        publish(any, [
          ...open,
          ...obs.schedule,
          ...(test ? [publish(test, repaintStmts())] : []),
          ...close,
        ]),
      ];
    },
    typeOf: (id) => places.get(id)?.type ?? body.signals.find((signal) => signal.id === id)!.type,
    emit: (signal, v) =>
      host.emit(
        rCall(`${name}Signal::${signalIds[body.signals.findIndex((s) => s.id === signal)]!}`, [v])
      ),
    startTask: host.startTask
      ? (fnId, args) =>
          host.startTask!(taskIdx.get(fnId)!, `__pui_task_${behIdx.get(fnId)!}_entry`, args)
      : undefined,
    cancelTask: host.cancelTask ? (fnId) => host.cancelTask!(taskIdx.get(fnId)!) : undefined,
    committed: () => host.committed(),
    failed: (reason) => host.failed(reason),
    failure: (reason, source) =>
      withRustOrigin(
        host.failure(
          withRustOrigin(x.text(reason), source),
          x.text(source.file),
          source.start,
          source.end
        ),
        source
      ),
    fieldConstraints: (fieldId) => {
      const f = body.fields.find((item) => item.binding.id === fieldId);
      if (!f?.constraints) return undefined;
      return {
        constraints: f.constraints,
        isList: types.data(f.binding.type)?.kind === 'number-list',
      };
    },
    task: taskHost,
  });
  const fnInfo = (id: string) => ({
    phase: beh(id).phase,
    params: beh(id).params.map((p) => p.type),
  });
  const lowerFlow = (
    id: string,
    mode: FlowMode,
    observed: ReadonlySet<string>,
    base: RustEnv,
    staged?: ReadonlySet<string>
  ) =>
    rustFlow(
      types,
      x,
      flowHost(observed, staged),
      facts(id),
      fnInfo,
      beh(id).binding.type
    )(beh(id).body, mode, base);

  const lowered = new Map<number, RustEntry>();
  const entry = (id: string): RustEntry => {
    const index = behIdx.get(id)!;
    let e = lowered.get(index);
    if (!e) lowered.set(index, (e = lowerEntry(id, index)));
    return e;
  };
  const lowerEntry = (id: string, index: number): RustEntry => {
    const fn = beh(id),
      f = facts(id);
    const observed = new Set([...f.writes].filter((w) => info.viewReads.has(w)));
    // Staged writes become visible at their commit only; otherwise the previous values of
    // observed fields decide the repaint.
    const written = [...f.writes].filter((w) => places.get(w)?.kind === 'f');
    const staged = new Set(f.execution.stageWrites ? written : []);
    const prev: Stmt[] = staged.size
      ? written.map((w) => ({
          kind: 'let',
          pat: rIdent(`pending_${places.get(w)!.index}`, true),
          init: rCall('p::PendingWrite::new', [rBorrow(storage(w, 'self'))]),
        }))
      : [...observed].map((w) => {
          const p = places.get(w)!;
          const current = storage(w, 'self');
          return {
            kind: 'let',
            pat: rIdent(`__prev_${p.index}`),
            init: copy(p.type) ? current : rMethod(current, 'clone'),
          };
        });
    const mode: FlowMode = fn.binding.type === 'unit' ? 'direct' : 'value';
    const base = env('self', f.lastUse, staged);
    const locals = base.locals as Map<string, Val>;
    fn.params.forEach((p, j) =>
      locals.set(p.id, { e: rPath(argument(j)), t: p.type, owned: true })
    );
    const { stmts, terminal } = lowerFlow(id, mode, observed, base, staged);
    return {
      index,
      params: fn.params.map((p, j) => ({
        kind: 'param',
        pat: rIdent(argument(j)),
        type: ty(p.type),
      })),
      args: fn.params.map((_, j) => rPath(argument(j))),
      type: fn.binding.type,
      mayFail: f.mayFail,
      body: finishBlock([...prev, ...stmts], terminal ? undefined : host.committed()),
    };
  };
  const actions = body.actions.map((a, i): RustAction => ({ name: actionIds[i]!, ...entry(a.fn) }));
  for (const c of body.connections ?? []) entry(c.fn);
  for (const cap of body.capabilities) capabilityActionIds(cap).forEach(entry);
  for (const node of viewNodes(body.view))
    if (node.kind === 'element' && node.activate) entry(node.activate);
  for (const o of body.observers ?? []) entry(o.fn);
  const created = body.created.map(entry);
  const unmounted = (body.unmounted ?? []).map(entry);
  const entries = [...lowered.values()];

  let segSeq = 0;
  const usedTaskNames = new Set<string>();
  const tasks: RustTaskInfo[] = body.tasks.map((t, ti) => {
    const fnIndex = behIdx.get(t.fn)!;
    const fn = body.behaviors[fnIndex]!;
    const f = facts(t.fn);
    const written = [...f.writes].filter((w) => places.get(w)?.kind === 'f');
    const writtenFields = written.map((w) => {
      const p = places.get(w)!;
      return { index: p.index, type: p.type };
    });
    const staged = new Set(written);
    const observed = new Set([...f.writes].filter((w) => info.viewReads.has(w)));
    const segments: RustTaskSegment[] = [];
    const taskHost: RustFlowTaskHost = {
      fnIndex,
      writtenFields,
      nextSegId: () => ++segSeq,
      complete: (value) => host.taskComplete!(value),
      fail: (failure) => host.taskFail!(failure),
      awaiting: (externId, args, segmentMethod, carryVars, awaitedVar) => {
        const ei = extIdx.get(externId)!;
        const ext = unit.ir.externs[ei]!;
        return host.taskAwait!(
          ei,
          ext.intrinsic,
          ty(ext.binding.type),
          args,
          segmentMethod,
          carryVars,
          awaitedVar
        );
      },
      externParams: (id) => unit.ir.externs[extIdx.get(id)!]!.params.map((p) => p.type),
      callJoin: (joinMethod, args) => host.taskCallJoin!(joinMethod, args),
      initPending: (fieldIndex) => host.taskInitPending!(fieldIndex),
      addSegment: (seg) => segments.push(seg),
    };
    const entryMethod = `__pui_task_${fnIndex}_entry`;
    const base = env('self', f.lastUse, staged);
    rustFlow(types, x, flowHost(observed, staged, taskHost), f, fnInfo, fn.binding.type).taskEntry(
      entryMethod,
      fn.params.map((p) => ({ kind: 'local', id: p.id, type: p.type })),
      fn.body,
      base.read
    );
    return {
      index: ti,
      fnIndex,
      name: memberName(usedTaskNames, fn.binding.name, `__pui_task_${ti}`),
      policy: t.policy,
      retType: fn.binding.type,
      entryMethod,
      writtenFields,
      segments,
    };
  });

  const helper = (i: number): Item => {
    const fn = body.behaviors[i]!;
    const id = fn.binding.id;
    const readParams = reads(id).map((r) => {
      const p = places.get(r)!;
      return { name: `${p.kind}${p.index}`, type: p.type };
    });
    const base: RustEnv = {
      locals: new Map(
        fn.params.map((p, j) => [p.id, { e: rPath(argument(j)), t: p.type, owned: copy(p.type) }])
      ),
      narrowed: new Map(),
      read: (r) => {
        const p = places.get(r)!;
        return { e: rPath(`${p.kind}${p.index}`), t: p.type, owned: copy(p.type) };
      },
      lastUse: facts(id).lastUse,
    };
    const { stmts } = lowerFlow(id, 'pure', new Set(), base);
    return withRustOrigin(
      {
        kind: 'fn',
        name: `__pui_fn_${i}`,
        params: [
          ...fn.params.map((p, j) => ({
            kind: 'param' as const,
            pat: rIdent(argument(j)),
            type: input(p.type),
          })),
          ...readParams.map((p) => ({
            kind: 'param' as const,
            pat: rIdent(p.name),
            type: input(p.type),
          })),
        ],
        ret: ty(fn.binding.type),
        body: finishBlock(stmts),
      },
      fn.binding.source,
      fn.binding.name
    );
  };

  const reactiveChildren = childSites.some((site) =>
    [site.key, ...site.props.map((p) => p.fn)].some((id) =>
      Boolean(info.behaviors.get(id)?.reads.size)
    )
  );

  return {
    unit,
    body,
    index,
    info,
    name,
    types,
    x,
    propIds,
    projectionIds,
    signalIds,
    actions,
    entries,
    tasks,
    observerFields: watched.map((id, i) => ({
      name: `observer_value_${i}`,
      type: ty(beh(id).binding.type),
    })),
    created,
    afterFrame,
    unmounted,
    contexts,
    optionalContexts,
    provides: body.provides.map((p) => ({
      key: keyIdx.get(p.key)!,
      fn: p.fn,
      fixed: reads(p.fn).length === 0,
    })),
    requirements,
    childSites,
    reactiveChildren,
    styled,
    reqStyle,
    mayFail: entries.some((e) => e.mayFail),
    parts,
    entry,
    ty,
    value,
    fieldInits: () =>
      body.fields.map((f, i) =>
        withRustOrigin(
          {
            kind: 'let',
            pat: rIdent(`field_${i}`),
            init: x.own(value(f.init, 'new'), f.binding.type),
          },
          f.binding.source,
          f.binding.name
        )
      ),
    observerInits: () =>
      watched.map((id, i) =>
        withRustOrigin(
          {
            kind: 'let',
            pat: rIdent(`observer_value_${i}`),
            init: observerValue(id, 'new'),
          },
          beh(id).binding.source,
          beh(id).binding.name
        )
      ),
    propsChanged: () => {
      const tests = body.props.flatMap((p, i) =>
        info.viewReads.has(p.id)
          ? [
              types.differs(
                p.type,
                host.storage.prop(propIds[i]!, 'self'),
                host.storage.prop(propIds[i]!, 'new')
              ),
            ]
          : []
      );
      return tests.length ? orExprs(tests) : undefined;
    },
    acceptInputs: () =>
      info.inputPublication.controlled.map((pair): Stmt => {
        const v = rPath('value');
        const local = places.get(pair.local)!;
        return withRustOrigin(
          {
            kind: 'expr',
            expr: {
              kind: 'if',
              cond: {
                kind: 'let',
                pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('value')] },
                expr: rBorrow(storage(pair.prop, 'self')),
              },
              then: {
                stmts: [
                  {
                    kind: 'expr',
                    expr: host.storage.writeField(
                      local.index,
                      copy(local.type) ? { kind: 'unary', op: '*', expr: v } : rMethod(v, 'clone')
                    ),
                  },
                ],
              },
            },
          },
          pair.source
        );
      }),
    observeInputs: () => {
      const obs = prepareObservers(info.inputPublication.bindings);
      return [...obs.checks, ...obs.schedule];
    },
    helpers: () => {
      const out = new Map<number, Item>();
      for (
        let pending = [...requested];
        pending.length;
        pending = [...requested].filter((i) => !out.has(i))
      )
        for (const i of pending) out.set(i, helper(i));
      return [...out.keys()].sort((a, b) => a - b).map((i) => out.get(i)!);
    },
  };
}

/** The unit as Rust items; every body shares one RustTypes table and host scope. */
export function lowerRustModule(
  unit: LoweredUnit,
  host: RustHost,
  externPaths: ReadonlyMap<string, string> = new Map(),
  shared?: SharedModules
): Item[] {
  const partRoles = rustPartRoles(unit, shared);
  const rawBodies = componentBodies(unit.ir);
  const hasTasks = rawBodies.some((b) => b.tasks.length > 0);
  const imports = rustShared(unit.ir, shared);
  const shape = rustShape(unit, partRoles.length > 0 || imports.keys.size > 0);
  const scoped = shape === 'scoped';
  const rootName = rustName(unit.ir.name);
  const extIdx = new Map(unit.ir.externs.map((e, i) => [e.binding.id, i]));
  const reachedExterns = [
    ...new Set(
      unit.reachedExterns
        .map((r) => extIdx.get(r.extern.binding.id)!)
        .filter((i) => i !== undefined)
    ),
  ];
  const types = new RustTypes(
    unit.ir,
    rootName,
    reachedExterns,
    (family, role) =>
      partRoles.find((entry) => entry.family === family && entry.role === role)!.part,
    { imported: imports.types }
  );
  const sitesByBody = rawBodies.map((body) =>
    [...viewNodes(body.view)].filter((n): n is ChildView => n.kind === 'child')
  );
  const styleSpans = rawBodies.map((body) => {
    let span = body.capabilities.find((c) => c.kind === 'style-rule')?.source;
    for (const node of viewNodes(body.view)) {
      if (node.kind === 'element' && node.style) {
        span ??=
          body.behaviors.find((fn) => fn.binding.id === node.style)?.binding.source ?? node.source;
      }
    }
    return span;
  });
  const bodyIdx = new Map(rawBodies.map((b, i) => [b.id, i]));
  const reqStyles = [...styleSpans];
  for (let pass = 0; pass < rawBodies.length; pass++) {
    rawBodies.forEach((_, i) => {
      for (const site of sitesByBody[i]!) {
        const ci = bodyIdx.get(site.component);
        if (ci !== undefined && !reqStyles[i] && reqStyles[ci]) reqStyles[i] = reqStyles[ci];
      }
    });
  }
  const loweredBodies = rawBodies.map((body, index) =>
    lowerBody(
      unit,
      body,
      index,
      host,
      types,
      scoped,
      sitesByBody[index]!,
      Boolean(styleSpans[index]),
      reqStyles[index],
      partRoles
    )
  );
  const byId = new Map(loweredBodies.map((b) => [b.body.id, b]));
  const bodyNames = loweredBodies.map((b) => b.name);
  let mod = '__pui_generated';
  while (bodyNames.includes(mod)) mod += '_';
  const moduleInfo: RustModule = {
    unit,
    name: rootName,
    mod,
    types,
    scoped,
    rooted: shape === 'rooted',
    unitStyled: styleSpans.some(Boolean),
    hasMultiChild: sitesByBody.some((sites) => sites.length > 1),
    hasTasks,
    reachedExterns,
    externPaths,
    partRoles,
    shared: imports,
    bodies: loweredBodies,
    body: (id) => {
      const found = byId.get(id);
      if (!found) throw new Error(`Unknown lowered Rust body ${id}`);
      return found;
    },
  };
  const items = [
    ...types.items(),
    ...privatePartItems(partRoles, types),
    ...(host.scope?.(moduleInfo) ?? []),
    ...loweredBodies.flatMap((b) => host.component(b, moduleInfo)),
  ];
  const emitted = host.module(mod, items, moduleInfo);
  if (emitted.length > 0) withRustOrigin(emitted[0]!, unit.ir.source, rootName);
  return emitted;
}
