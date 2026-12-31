/** Native Rust lowering of one or more component bodies whose entries commit directly. Multi-body
 * units share data types and compose keyed child components through a host's scoped lifecycle;
 * a serialized body runs its entries behind the host's publication queue. Behaviors and data stay
 * plain Rust while the host binds the lowered pieces to its framework. */
import { isAxisSampleRecord } from '../targets/axis-sample.ts';
import {
  componentBodies,
  inputFields,
  lookupDataType,
  viewNodes,
  type Behavior,
  type CapabilityUse,
  type ChildView,
  type ComponentBody,
  type ComponentIR,
  type EventConnection,
  type SourceSpan,
  type ValueType,
} from '../ir.ts';
import { affectedObservers } from '../middle/body-facts.ts';
import type { BodyAnalysis, ContextRequirement, LoweredUnit } from '../middle.ts';
import { withRustOrigin, type Expr, type Item, type Stmt, type Type } from './rust-ast.ts';
import type { RustExprs, Val } from './rust-expr.ts';
import { RustTypes } from './rust-data.ts';
import { rustName } from './rust-names.ts';
import { rustShared, type RustShared } from './rust-shared.ts';
import {
  ANATOMY_LOOKUPS,
  privatePartItems,
  rustBodyParts,
  rustPartRoles,
  type RustBodyParts,
  type RustPartRole,
} from './rust-anatomy.ts';
import type { SharedModules } from '../shared-declarations.ts';
import {
  GPUI_CAPABILITIES,
  GPUI_CAP_OPS,
  GPUI_GLOBAL_POINTER_EVENTS,
  GPUI_KEY_EVENTS,
  GPUI_POINTER_EVENTS,
  GPUI_PRESS_EVENTS,
  GPUI_PART_COMMANDS,
  GPUI_ROVING_CAP_OPS,
  isGpuiGeometrySampleRecord,
  isGpuiScrollSampleRecord,
  isGpuiMediaCallback,
  isGpuiTextEditFactsRecord,
} from '../targets/gpui-capabilities.ts';
import type { Receiver, RustAction, RustEntry, RustTaskInfo } from './rust-local/types.ts';
import { createBodyStorageContext } from './rust-local/storage.ts';
import { createBodyObserverContext } from './rust-local/observers.ts';
import { createBodyFlowContext, type BodyLoweringContext } from './rust-local/flow-host.ts';
import { lowerBodyEntries } from './rust-local/entries.ts';
import { lowerBodyTasks } from './rust-local/tasks.ts';
import { createBodyPureHelpers } from './rust-local/helpers.ts';
import { createBodyStorageHooks } from './rust-local/hooks.ts';

/** Capability operations lowered in Rust: shared expression ops plus action/task anatomy and roving calls. */
const OPERATIONS = new Set([
  ...GPUI_CAP_OPS,
  ...GPUI_ROVING_CAP_OPS,
  ...GPUI_PART_COMMANDS,
  ...[...ANATOMY_LOOKUPS].map((op) => `anatomy.${op}`),
]);

function supportsRustGeometryCallback(ir: ComponentIR, fn: Behavior | undefined): boolean {
  if (!fn) return false;
  if (fn.params.length === 0) return true;
  if (fn.params.length !== 1) return false;
  return isGpuiGeometrySampleRecord(ir.types, fn.params[0]!.type);
}

function supportsRustAxisCallback(ir: ComponentIR, fn: Behavior | undefined): boolean {
  if (!fn) return false;
  if (fn.params.length === 0) return true;
  if (fn.params.length !== 1) return false;
  return isAxisSampleRecord(ir.types, fn.params[0]!.type);
}

function supportsRustScrollCallback(ir: ComponentIR, fn: Behavior | undefined): boolean {
  if (!fn) return false;
  if (fn.params.length === 0) return true;
  if (fn.params.length !== 1) return false;
  return isGpuiScrollSampleRecord(ir.types, fn.params[0]!.type);
}

function supportsRustTextControlCallback(ir: ComponentIR, fn: Behavior | undefined): boolean {
  if (!fn) return false;
  if (fn.params.length === 0) return true;
  if (fn.params.length !== 1) return false;
  return isGpuiTextEditFactsRecord(ir.types, fn.params[0]!.type);
}

function supportsRustCapability(
  ir: ComponentIR,
  body: ComponentBody,
  info: BodyAnalysis,
  c: CapabilityUse,
  scoped: boolean
): boolean {
  if (!GPUI_CAPABILITIES.has(c.kind)) return false;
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
  if (c.kind === 'axis')
    return (
      supportsRustAxisCallback(ir, fn) &&
      !(info.serialized && fn !== undefined && fn.binding.type !== 'unit')
    );
  if (c.kind === 'image-view' || c.kind === 'file-picker')
    return Boolean(fn && isGpuiMediaCallback(ir.types, c.kind, fn, info.serialized));
  if (c.kind === 'text-control')
    return (
      supportsRustTextControlCallback(ir, fn) &&
      !(info.serialized && fn !== undefined && fn.binding.type !== 'unit')
    );
  if (c.kind === 'scroll')
    return (
      supportsRustScrollCallback(ir, fn) &&
      !(info.serialized && fn !== undefined && fn.binding.type !== 'unit')
    );
  return false;
}

/** Whether one event connection is inside the native Rust cohort; decided from structure only. */
function supportsRustConnection(
  ir: ComponentIR,
  body: ComponentBody,
  connection: EventConnection
): boolean {
  const fn = body.behaviors.find((behavior) => behavior.binding.id === connection.fn);
  if (!fn) return false;
  if (connection.scope) {
    if (!GPUI_GLOBAL_POINTER_EVENTS.has(connection.event) && connection.event !== 'key.down')
      return false;
  } else if (GPUI_PRESS_EVENTS.has(connection.event)) {
    if (connection.event !== 'press.commit' && connection.payload) return false;
  } else if (!GPUI_POINTER_EVENTS.has(connection.event) && !GPUI_KEY_EVENTS.has(connection.event)) {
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
const ROOTED_CAPABILITIES = new Set([
  'geometry',
  'axis',
  'scroll',
  'accessible',
  'control-label',
  'anatomy',
]);

/**
 * How the unit's views are constructed. `plain` takes its props and host closures directly.
 * `rooted` mounts one body into a context scope. `scoped` adds the style resolver, focus handle,
 * tasks, keyed children, registered anatomy parts and shared Context keys to that scope.
 */
function rustShape({ ir }: LoweredUnit, shares: boolean): 'plain' | 'rooted' | 'scoped' {
  if (
    componentBodies(ir).some((body) =>
      body.capabilities.some(
        (cap) =>
          cap.kind === 'focusRoving' ||
          (cap.kind === 'focus' &&
            cap.inputs.some((input) => input.name === 'selected' || input.name === 'active'))
      )
    )
  )
    return 'scoped';
  if (ir.components.length || ir.tasks.length || shares) return 'scoped';
  if (
    !ir.keys.length &&
    !ir.created.length &&
    !ir.mounted?.length &&
    !ir.unmounted?.length &&
    !ir.updated?.length &&
    !ir.beforeDispose?.length
  )
    return 'plain';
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
      body.updated?.length ||
      body.beforeDispose?.length ||
      ![...body.created, ...(body.mounted ?? []), ...(body.unmounted ?? [])].every(plainEntry) ||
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
      if (node.kind === 'view-choice') {
        if (
          [...node.whenTrue, ...node.whenFalse].some((branch) =>
            [...viewNodes(branch)].some((inner) => inner.kind === 'text')
          )
        )
          return false;
        continue;
      }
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
      return (
        (fn.phase === 'action' || fn.phase === 'task') &&
        capOps.every(
          (op) => sites.has(op) || GPUI_ROVING_CAP_OPS.has(op) || GPUI_PART_COMMANDS.has(op)
        )
      );
    });
  });
}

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
  readonly mounted: readonly RustEntry[];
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
  repaint(
    scoped: boolean,
    publishes: boolean,
    geometry?: boolean,
    axis?: boolean,
    textControl?: boolean,
    scroll?: boolean,
    media?: boolean
  ): Stmt | Stmt[];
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
  capEffect?(cap: string, op: string, args: readonly Expr[]): Stmt;
  /** Delivery of a command to the part behind `target`, after the effects before it. */
  callPart?(target: Expr, command: Expr): Stmt;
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
  const storage = createBodyStorageContext({
    unit,
    body,
    index,
    host,
    types,
    scoped,
    childSites,
    styled,
    reqStyle,
    partRoles,
  });
  const observers = createBodyObserverContext(storage, (published) =>
    affectedObservers(storage.info.observers, published)
  );
  const flows = createBodyFlowContext({ ...storage, ...observers });
  const ctx: BodyLoweringContext = { ...storage, ...observers, ...flows };
  const { entry, actions, created, mounted, unmounted, entries } = lowerBodyEntries(ctx);
  const tasks = lowerBodyTasks(ctx);
  const { helpers } = createBodyPureHelpers(ctx);
  const { fieldInits, observerInits, propsChanged, acceptInputs, observeInputs } =
    createBodyStorageHooks(ctx);
  const {
    info,
    name,
    x,
    propIds,
    projectionIds,
    signalIds,
    watched,
    beh,
    afterFrame,
    contexts,
    optionalContexts,
    keyIdx,
    reads,
    requirements,
    parts,
    ty,
    value,
  } = ctx;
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
    mounted,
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
    fieldInits,
    observerInits,
    propsChanged,
    acceptInputs,
    observeInputs,
    helpers,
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
