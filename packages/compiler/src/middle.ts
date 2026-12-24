/**
 * Checked lowering and analysis over Structured HIR (IR_VERSION): domain storage, action expansion,
 * controlled inputs and explicit segment commits precede shared host facts,
 * observer/publication plans, task continuations and native move analysis.
 */
import { runComponentPasses, type CheckedComponent, type PassTrace } from './passes.ts';
import {
  TARGET_DESCRIPTIONS,
  type CapabilityImplementation,
  type ReservedHostProp,
  type TargetDescription,
} from './target-description.ts';
import { CAPABILITY_REGISTRY } from './capabilities.ts';
import { lowerDomains } from './domains.ts';
import { expandActionHelpers, ownExpressionOccurrences, resolveSegments } from './segments.ts';
import {
  capabilityActionIds,
  accessibleKeys,
  capabilityOf,
  componentBodies,
  childExprs,
  inputFields,
  lookupDataType,
  rootBehaviorIds,
  viewNodes,
  walkExpr,
  walkStmts,
  type CapabilityKind,
  type CapabilityUse,
  type ChangeObserver,
  type ComponentBody,
  type ComponentIR,
  type ControlledPair,
  type DataType,
  type EventConnection,
  type Expr,
  type ProtoTarget,
  type SourceSpan,
  type ViewNode,
  type Stmt,
  type ValueType,
} from './ir.ts';
import { styleVariables, type StyleVariable } from './style-variables.ts';
import { HOST_UNEXPRESSED } from './diagnostic-catalog.ts';
import {
  ComponentIRDiagnostic,
  reject,
  validateComponent,
  type EmitWarningOptions,
} from './targets/validate.ts';

export { TARGET_DESCRIPTIONS } from './target-description.ts';
export type { TargetDescription } from './target-description.ts';

/** Host-independent decisions consumed by printers; they do not infer transaction rules. */
export interface ExecutionPlan {
  resolved: boolean;
  stageWrites: boolean;
  reenter: boolean;
  effects: boolean;
}
export interface BehaviorFacts {
  reads: ReadonlySet<string>;
  writes: ReadonlySet<string>;
  /** Fields appearing in successful realized commits; failed-only writes are excluded. */
  publishedFields: ReadonlySet<string>;
  calls: ReadonlySet<string>;
  emits: ReadonlySet<string>;
  starts: ReadonlySet<string>;
  cancels: ReadonlySet<string>;
  awaits: ReadonlySet<string>;
  capOps: ReadonlySet<string>;
  /** Live capability-operation expressions of this behavior alone, in source order. */
  capOpSites: readonly Extract<Expr, { kind: 'capOp' }>[];
  hasEffects: boolean;
  mayFail: boolean;
  readsInputs: boolean;
  /** Locals referenced by live expressions, independent of native move semantics. */
  usedLocals: ReadonlySet<string>;
  /** Lexical helper labels reached by a live exit; used by host label emission. */
  exitedScopes: ReadonlySet<string>;
  lastUse: ReadonlySet<Expr>;
  execution: ExecutionPlan;
  task?: TaskPlan; // owned tasks only
}
export interface TaskContinuation {
  /** Local ids read from here through enclosing continuations, in first-use order. */
  readonly locals: readonly string[];
  /** Statements through the next transfer, preserving occurrence identity. */
  readonly body: readonly Stmt[];
}
/**
 * Where an owned task suspends; every printer that splits a task body at its awaits reads it.
 * Keyed by statement identity on the lowered IR the printers walk, so no pass may clone statements after it.
 */
export interface TaskPlan {
  /** A suspending branch either owns a nonempty join body or inherits the enclosing tail (null). */
  splits: ReadonlyMap<Stmt, TaskContinuation | null>;
  /** Every await resumes in a fresh segment, even when its local body is empty. */
  resumes: ReadonlyMap<Stmt, TaskContinuation>;
  /** Storage touched before suspension from each possible entry, including writes on failed paths. */
  segmentFields: ReadonlyMap<Stmt, readonly string[]>;
  /** Exact field groups from successful commits, shared by every task printer. */
  publications: readonly (readonly string[])[];
  /** Static publication selection for each commit on the realized IR. */
  publicationIndex: ReadonlyMap<Stmt, number>;
}
export interface ObserverPlan {
  observers: readonly ChangeObserver[];
  reads: ReadonlyMap<string, ReadonlySet<string>>;
  fieldDependencies: ReadonlySet<string>;
  inputDependencies: readonly string[];
}
type DynamicPair = ControlledPair & { local: string };
export interface InputPublication {
  /** Supplied inputs update these locals in declaration order. Withdrawal retains them. */
  controlled: readonly DynamicPair[];
  /** Inputs and local fields whose observers compare across this publication. */
  bindings: readonly string[];
}
/**
 * A body's part in a control-label association. The partner is whichever participant holds the
 * same reference at run time; everything else about the part is decided here, once.
 */
export interface ControlLabelFact {
  readonly source: SourceSpan;
  /** Only a declared label labels. Every other participant is a target. */
  readonly role: 'label' | 'target';
  /** What a label does for its target: fixed, or decided by a behavior. Never set on a target. */
  readonly naming: boolean | { readonly fn: string };
  readonly activation: boolean | { readonly fn: string };
  /** The target entry that a label's activation runs. */
  readonly activate?: string;
  /** The body's authored accessible name. It wins over an associated one when it is not empty. */
  readonly authoredName?: string;
  /** The text that the body itself renders, in order. */
  readonly text: readonly Extract<ViewNode, { kind: 'text' }>[];
  /** The first view node whose text another component or the caller supplies. */
  readonly opaqueText?: ViewNode;
  /** The first descendant, or own press input, that takes a press before the label would. */
  readonly ownPress?: SourceSpan;
  readonly nestedPress?: SourceSpan;
}

function controlLabelFact(body: ComponentBody): ControlLabelFact | undefined {
  const cap = capabilityOf(body.capabilities, 'control-label');
  if (!cap) return undefined;
  const label = cap.meta?.kind === 'label';
  const input = (use: CapabilityUse | undefined, name: string) =>
    use?.inputs.find((entry) => entry.name === name)?.fn;
  const option = (name: 'naming' | 'activation') => {
    const fn = label ? input(cap, name) : undefined;
    return fn ? { fn } : label && cap.meta?.[name] === true;
  };
  const nodes = [...viewNodes(body.view)];
  const root = body.view.kind === 'element' ? body.view : undefined;
  return {
    source: cap.source,
    role: label ? 'label' : 'target',
    naming: option('naming'),
    activation: option('activation'),
    activate: cap.callback,
    authoredName: input(capabilityOf(body.capabilities, 'accessible'), 'name'),
    text: nodes.filter((node) => node.kind === 'text'),
    opaqueText: nodes.find((node) => node.kind === 'child' || node.kind === 'slot'),
    ownPress:
      root && (root.activate || root.tag === 'button')
        ? root.source
        : (
            body.connections?.find((use) => !use.scope && use.event.startsWith('press.')) ??
            body.capabilities?.find((use) => use.kind === 'accessible' && use.callback)
          )?.source,
    nestedPress: nodes.find(
      (node) =>
        node !== root &&
        (node.kind === 'child' ||
          node.kind === 'slot' ||
          (node.kind === 'element' &&
            (Boolean(node.activate) || node.tag === 'button' || node.tag === 'native-control')))
    )?.source,
  };
}

/** Capabilities that need a root apart from its host. An overlay or positioned root leaves the
 * place of its owner, a window root draws rows of its own, and a presence root withholds its
 * content. */
const DETACHED_ROOT_CAPABILITIES: ReadonlySet<CapabilityKind> = new Set([
  'overlay',
  'positioning',
  'window',
  'presence',
]);

/**
 * The root adds nothing to the element that a host creates for the component: it is a slot, or a
 * plain div or span that draws no node of its own. A tag with meaning, a style, disabled or
 * tabIndex needs an element in the view. The authoring bridge (`renderWith` in @proto.ui/core)
 * applies the same element conditions for the Adapters. A root with nodes of its own is still
 * drawn, because a host that is also the root cannot tell those nodes from the caller's.
 *
 * An empty root on which nothing is set (no rule, role, attribute, event or other capability) is
 * drawn too. It shows nothing, so it is not worth the support code of a shared root.
 */
function standsForHost({ view, capabilities, connections }: ComponentBody): boolean {
  if (view.kind === 'slot') return true;
  return (
    view.kind === 'element' &&
    (view.tag === 'div' || view.tag === 'span') &&
    !view.style &&
    !view.disabled &&
    !view.tabIndex &&
    view.children.every((child) => child.kind === 'slot') &&
    Boolean(view.children.length || view.activate || connections?.length || capabilities.length) &&
    !capabilities.some((use) => DETACHED_ROOT_CAPABILITIES.has(use.kind))
  );
}

/** An accessible relation to the part that has `partKey` in one role of a family. */
export interface PartRelation {
  readonly key: string;
  readonly family: string;
  readonly role: string;
  readonly partKey: string | { readonly fn: string };
}

function partRelations(body: ComponentBody): PartRelation[] {
  const all = capabilityOf(body.capabilities, 'accessible')?.meta?.relations ?? [];
  return all.flatMap((relation) => {
    const { key, target } = relation;
    const replacing = all.findLast((other) => other.key === key && other.mode === 'replace');
    return typeof target === 'object' && 'kind' in target && (replacing ?? relation) === relation
      ? [{ key, family: target.family, role: target.role, partKey: target.key }]
      : [];
  });
}

export interface BodyAnalysis {
  /** One implementation per reached kind. The IR retains every individual rule and claim. */
  realizations: ReadonlyMap<CapabilityKind, CapabilityImplementation>;
  reservedProps: readonly ReservedHostProp[];
  /** Direct window or forwarding through a composed child, including slot-based hosts. */
  rendersWindow: boolean;
  behaviors: ReadonlyMap<string, BehaviorFacts>;
  reachedBehaviors: ReadonlySet<string>;
  /** All mutable storage, including locals written only by accepted host inputs. */
  writtenFields: ReadonlySet<string>;
  inputPublication: InputPublication;
  emittedSignals: ReadonlySet<string>;
  observedFields: ReadonlySet<string>;
  /** Inputs and fields that rendered or projected output reads, so a change must repaint:
   * projections, providers, observed and response predicates, capability inputs, view nodes
   * and accepted controlled inputs. */
  viewReads: ReadonlySet<string>;
  /** Inputs and fields that the host's own render reads: view nodes, providers and capability
   * inputs. Projections, observers and responses are excluded; a host whose handle and observers
   * read state directly repaints only on this set. */
  renderReads: ReadonlySet<string>;
  /** Inputs of presentation capabilities that read a field or context the drawn view may not
   * read. A host that renders only for what its render reads must read these there too, or it
   * never commits a change to them. */
  undrawnInputs: readonly string[];
  needsSyncRecord: boolean;
  /** Some entry may re-enter while its own publication is delivered, so every entry and input
   * publication of the body runs behind one publication queue. Entries are actions, lifecycle
   * hooks, observers, input connections, capability callbacks and view activations. */
  serialized: boolean;
  /** Some reached behavior commits an effect, whichever entry reaches it. */
  commitsEffects: boolean;
  /** Actions that look up related parts or the items of a roving group, or call a part, themselves or through an observer their
   * writes wake or a task they start. A host runs them only while the parts are in place. */
  partActions: ReadonlyMap<string, 'reads' | 'calls'>;
  /** No escaped handles, host inputs, effects or lifetime resources; native event callbacks own execution. */
  localOnly: boolean;
  publicationCells: readonly (readonly string[])[];
  observers: ObserverPlan;
  controlLabel?: ControlLabelFact;
  /** The accessible relations to parts that hold. As on the Web, one that replaces drops every
   * other one with its key, and the last of those wins. */
  partRelations: readonly PartRelation[];
  /** The target's own component element is this root, so the view draws no element for it. */
  hostRoot: boolean;
}
/** A context key a mounted body needs from its scope: its own read, or one of a composed
 * descendant's reads that the body does not provide itself. */
export interface ContextRequirement {
  key: string;
  /** The first read that needs the key. */
  source: SourceSpan;
}
export interface LoweredUnit extends CheckedComponent {
  target: ProtoTarget;
  description: TargetDescription;
  passes: readonly PassTrace[];
  /** Accepted facts that the target does not express. */
  warnings: readonly ComponentIRDiagnostic[];
  bodies: ReadonlyMap<string, BodyAnalysis>;
  /** Per body, in first-need order: own reads, then each child site's unprovided needs. */
  contextRequirements: ReadonlyMap<string, readonly ContextRequirement[]>;
  /** Per anatomy family, the roles some body of this module looks up. A part of any other role
   * has to register only when another module can look it up. */
  readRoles: ReadonlyMap<string, ReadonlySet<string>>;
  /** Per body, the number states its root publishes because a style reads them. */
  styleVariables: ReadonlyMap<string, readonly StyleVariable[]>;
}

function readRoles(
  ir: ComponentIR,
  bodies: ReadonlyMap<string, BodyAnalysis>
): Map<string, Set<string>> {
  const roles = new Map((ir.families ?? []).map((family) => [family.id, new Set<string>()]));
  const text = (expr?: Expr) =>
    expr?.kind === 'lit' && expr.value.kind === 'text' ? expr.value.value : undefined;
  for (const body of componentBodies(ir)) {
    const read = (family: string | undefined, role: string | undefined) => {
      if (family && role) roles.get(family)?.add(role);
    };
    const own = (family: string | undefined) =>
      body.capabilities.find((cap) => cap.kind === 'anatomy' && cap.meta?.family === family)?.meta;
    for (const cap of body.capabilities) {
      if (cap.kind === 'anatomy')
        for (const sub of cap.meta?.subscriptions ?? []) read(cap.meta?.family, sub.role);
      else if (cap.kind === 'overlay' || cap.kind === 'axis') {
        const { family, ...regions } = cap.meta?.regions ?? {};
        for (const role of Object.values(regions)) read(family, role);
      } else if (cap.kind === 'accessible')
        for (const { target } of cap.meta?.relations ?? [])
          if (typeof target === 'object' && 'kind' in target) read(target.family, target.role);
    }
    for (const facts of bodies.get(body.id)!.behaviors.values())
      for (const { cap, op, args } of facts.capOpSites) {
        if (cap !== 'anatomy') continue;
        const family = text(args[0]);
        if (op === 'partsOf') read(family, text(args[1]));
        else if (op === 'indexOfSelf' || op === 'idOfSelf') {
          const claim = own(family);
          if (claim && 'role' in claim) read(family, claim.role);
        } else if (op === 'tableCell') {
          read(family, text(args[1]));
          read(family, text(args[2]));
        }
      }
  }
  return roles;
}

/** Context needs propagated bottom-up across child links until no body gains a key. */
function contextRequirements(ir: ComponentIR): Map<string, readonly ContextRequirement[]> {
  const bodies = componentBodies(ir);
  const byId = new Map(bodies.map((b) => [b.id, b]));
  const needs = new Map(
    bodies.map((b) => {
      const own = new Map<string, SourceSpan>();
      for (const c of b.consumes)
        if (!c.optional && !own.has(c.key)) own.set(c.key, c.binding.source);
      return [b.id, own];
    })
  );
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of bodies) {
      const provided = new Set(b.provides.map((p) => p.key));
      const own = needs.get(b.id)!;
      for (const child of childIds(b)) {
        if (!byId.has(child)) continue;
        for (const [key, source] of needs.get(child)!)
          if (!provided.has(key) && !own.has(key)) {
            own.set(key, source);
            changed = true;
          }
      }
    }
  }
  return new Map(
    [...needs].map(([id, own]) => [id, [...own].map(([key, source]) => ({ key, source }))])
  );
}

/** The facts of its input event that a connection's listener and response can read. */
export function factsRead(
  body: ComponentBody,
  { event, fn, response }: EventConnection
): ReadonlySet<string> {
  const read = new Set<string>();
  for (const id of [fn, ...(response ? [response.when] : [])]) {
    const behavior = body.behaviors.find((candidate) => candidate.binding.id === id);
    const param = behavior?.params[0]?.id;
    const visit = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const { kind, id, field, value } = node as Partial<Record<string, unknown>>;
      if (
        kind === 'field' &&
        (value as Expr).kind === 'ref' &&
        (value as { id: string }).id === param
      )
        read.add(field as string);
      // The record leaves the behavior whole.
      else if (kind === 'ref' && id === param)
        for (const name of Object.keys(inputFields(event) ?? {})) read.add(name);
      else Object.values(node).forEach(visit);
    };
    if (param) visit(behavior!.body);
  }
  return read;
}

export { expandActionHelpers } from './segments.ts';

const dynamicPairs = (body: ComponentBody): readonly DynamicPair[] =>
  body.controlled?.filter((pair): pair is DynamicPair => pair.local !== undefined) ?? [];

/** Normalize controlled prop modes and lower dynamic controlled local state initializers. */
export function lowerControlledInputs(ir: ComponentIR): ComponentIR {
  const rewriteBody = (body: ComponentBody): ComponentBody => {
    if (!body.controlled?.length) return body;
    const paired = new Set(body.controlled.map((pair) => pair.prop));
    const props = body.props.map((prop) =>
      !prop.controlMode && paired.has(prop.id)
        ? { ...prop, controlMode: 'fixed-instance' as const }
        : prop
    );
    const dynamic = dynamicPairs(body);
    if (dynamic.length === 0) return { ...body, props };
    const fields = [...body.fields],
      behaviors = [...body.behaviors];
    for (const pair of dynamic) {
      const idx = fields.findIndex((field) => field.binding.id === pair.local);
      if (idx < 0) continue;
      const field = fields[idx]!;
      const origInit = behaviors.find((fn) => fn.binding.id === field.init);
      const initId = `${pair.prop}:initialize`;
      const accepted = {
        ...field.binding,
        id: `${initId}:accepted`,
        name: 'accepted',
        source: pair.source,
      };
      behaviors.push({
        binding: {
          id: initId,
          name: `initialize_${field.binding.name}`,
          type: field.binding.type,
          source: pair.source,
        },
        phase: 'init',
        params: [],
        dependencies: [...new Set([pair.prop, ...(origInit?.dependencies ?? [])])],
        body: [
          {
            kind: 'match',
            value: { kind: 'prop', id: pair.prop },
            mode: 'presence',
            source: pair.source,
            cases: [
              {
                tag: 'present',
                binding: accepted,
                body: [
                  { kind: 'return', value: { kind: 'ref', id: accepted.id }, source: pair.source },
                ],
              },
              {
                tag: 'omitted',
                body: [
                  {
                    kind: 'return',
                    value: { kind: 'call', fn: field.init, args: [] },
                    source: pair.source,
                  },
                ],
              },
            ],
          },
        ],
      });
      fields[idx] = { ...field, init: initId };
    }
    return { ...body, props, fields, behaviors };
  };
  return { ...ir, ...rewriteBody(ir), components: ir.components.map(rewriteBody) };
}

/** Backward liveness pass marking last-use local references for Rust move semantics. */
function computeLastUse(stmts: readonly Stmt[]): ReadonlySet<Expr> {
  const lastUses = new Set<Expr>();
  const exits = new Map<string, Set<string>>();
  const borrowedFrom = new Map<string, ReadonlySet<string>>();
  const borrowedLocals = (expr: Expr, out = new Set<string>()): Set<string> => {
    if (expr.kind === 'ref') {
      out.add(expr.id);
      const roots = borrowedFrom.get(expr.id);
      if (roots) for (const root of roots) out.add(root);
    } else if (expr.kind === 'field') borrowedLocals(expr.value, out);
    else if (expr.kind === 'cond') {
      borrowedLocals(expr.then, out);
      borrowedLocals(expr.else, out);
    }
    return out;
  };
  const mergeInto = (target: Set<string>, branches: Set<string>[]) => {
    target.clear();
    for (const set of branches) for (const id of set) target.add(id);
  };
  const scanExpr = (expr: Expr, live: Set<string>): void => {
    if (expr.kind === 'ref') {
      const borrowed = borrowedFrom.get(expr.id);
      if (borrowed) {
        for (const root of borrowed) live.add(root);
        live.add(expr.id);
        return;
      }
      if (!live.has(expr.id)) {
        lastUses.add(expr);
        live.add(expr.id);
      }
      return;
    }
    if (expr.kind === 'prepared') {
      live.add(expr.slot);
      return;
    }
    if (expr.kind === 'cond') {
      const thenLive = new Set(live),
        elseLive = new Set(live);
      scanExpr(expr.then, thenLive);
      scanExpr(expr.else, elseLive);
      mergeInto(live, [thenLive, elseLive]);
      scanExpr(expr.test, live);
      return;
    }
    const children = childExprs(expr);
    for (let i = children.length - 1; i >= 0; i--) scanExpr(children[i]!, live);
  };
  const scanStmts = (list: readonly Stmt[], live: Set<string>): void => {
    for (let i = list.length - 1; i >= 0; i--) {
      const stmt = list[i]!;
      if (stmt.kind === 'let') {
        live.delete(stmt.binding.id);
        scanExpr(stmt.value, live);
      } else if (stmt.kind === 'effect-slot') live.delete(stmt.id);
      else if (stmt.kind === 'prepare') {
        live.delete(stmt.slot);
        for (let j = stmt.values.length - 1; j >= 0; j--) scanExpr(stmt.values[j]!, live);
      } else if (stmt.kind === 'scope') {
        exits.set(stmt.label, new Set(live));
        scanStmts(stmt.body, live);
        exits.delete(stmt.label);
      } else if (stmt.kind === 'exit') mergeInto(live, [exits.get(stmt.label) ?? new Set()]);
      else if (stmt.kind === 'set' || stmt.kind === 'emit') scanExpr(stmt.value, live);
      else if (stmt.kind === 'return') {
        if (stmt.value) scanExpr(stmt.value, live);
      } else if (stmt.kind === 'commit') {
        scanStmts(stmt.effects, live);
        for (const effect of stmt.effects) if (effect.guard) live.add(effect.guard);
      } else if (stmt.kind === 'call' || stmt.kind === 'await') {
        if (stmt.kind === 'await' && stmt.binding) live.delete(stmt.binding.id);
        for (let j = stmt.args.length - 1; j >= 0; j--) scanExpr(stmt.args[j]!, live);
      } else if (stmt.kind === 'if') {
        const thenLive = new Set(live),
          elseLive = new Set(live);
        scanStmts(stmt.then, thenLive);
        scanStmts(stmt.else, elseLive);
        mergeInto(live, [thenLive, elseLive]);
        scanExpr(stmt.test, live);
      } else if (stmt.kind === 'match') {
        const borrowed = borrowedLocals(stmt.value);
        const armLives = stmt.cases.map((arm) => {
          const armLive = new Set(live);
          if (arm.binding) borrowedFrom.set(arm.binding.id, borrowed);
          scanStmts(arm.body, armLive);
          if (arm.binding) {
            borrowedFrom.delete(arm.binding.id);
            armLive.delete(arm.binding.id);
          }
          return armLive;
        });
        mergeInto(live, armLives);
        scanExpr(stmt.value, live);
      }
    }
  };
  scanStmts(stmts, new Set());
  return lastUses;
}

/** Authoritative control-flow termination check over checked HIR statements. */
export function statementsTerminate(
  stmts: readonly Stmt[],
  types: readonly DataType[],
  typeOf: (expr: Expr) => ValueType | undefined,
  innerScopes: ReadonlySet<string> = new Set()
): boolean {
  for (const s of stmts) {
    if (s.kind === 'return' || s.kind === 'fail') return true;
    if (s.kind === 'exit') return !innerScopes.has(s.label);
    if (s.kind === 'scope') {
      if (statementsTerminate(s.body, types, typeOf, new Set(innerScopes).add(s.label)))
        return true;
    } else if (s.kind === 'if') {
      if (
        statementsTerminate(s.then, types, typeOf, innerScopes) &&
        statementsTerminate(s.else, types, typeOf, innerScopes)
      )
        return true;
    } else if (s.kind === 'match') {
      const valueType = typeOf(s.value);
      const dt = valueType ? lookupDataType(types, valueType) : undefined;
      const total = s.mode === 'presence' ? 2 : dt?.kind === 'tagged' ? dt.cases.length : undefined;
      if (
        total !== undefined &&
        s.cases.length === total &&
        s.cases.every((arm) => statementsTerminate(arm.body, types, typeOf, innerScopes))
      )
        return true;
    }
  }
  return false;
}

/** Plan where a task body suspends: the branches that split at an await and the locals each continuation carries. */
export function planTask(stmts: readonly Stmt[]): TaskPlan {
  const splits = new Map<Stmt, TaskContinuation | null>(),
    resumes = new Map<Stmt, TaskContinuation>();
  const publications: (readonly string[])[] = [];
  const publicationIndex = new Map<Stmt, number>();
  const publicationKeys = new Map<string, number>();
  // Each block contributes its own free reads in reverse first-use order. An arm asks for
  // its enclosing continuation only if it suspends. Sibling arms share that snapshot.
  const captures = new Map<Stmt, TaskContinuation>();
  const scan = (list: readonly Stmt[], outer: () => readonly string[]): Set<string> => {
    const live = new Set<string>();
    const use = (id: string) => {
      live.delete(id);
      live.add(id);
    };
    const snapshot = () => {
      const result = [...live].reverse();
      for (const id of outer()) if (!live.has(id)) result.push(id);
      return result;
    };
    const reads: string[] = [];
    const read = (expr: Expr) =>
      walkExpr(expr, (n) => {
        if (n.kind === 'ref') reads.push(n.id);
        else if (n.kind === 'prepared') reads.push(n.slot);
      });
    // Include the next transfer itself. Its own continuation owns everything beyond it.
    // Keep liveness scanning through transfers even though the emitted bodies are disjoint.
    let end = list.length;
    const capture = (index: number, locals: readonly string[]) => {
      captures.set(list[index]!, { locals, body: list.slice(index + 1, end) });
      end = index + 1;
    };
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i]!;
      if (s.kind === 'if' || s.kind === 'match') {
        let tail: readonly string[] | undefined;
        const after = () => (tail ??= snapshot());
        const arms =
          s.kind === 'if'
            ? [scan(s.then, after), scan(s.else, after)]
            : s.cases.map((arm) => {
                const uses = scan(arm.body, after);
                if (arm.binding) uses.delete(arm.binding.id);
                return uses;
              });
        if (tail) capture(i, tail);
        for (let j = arms.length - 1; j >= 0; j--) arms[j]!.forEach(use);
        read(s.kind === 'if' ? s.test : s.value);
      } else if (s.kind === 'scope') scan(s.body, snapshot).forEach(use);
      else if (s.kind === 'effect-slot') live.delete(s.id);
      else if (s.kind === 'await' || s.kind === 'call') {
        if (s.kind === 'await') {
          if (s.binding) live.delete(s.binding.id);
          capture(i, snapshot());
        }
        s.args.forEach(read);
      } else if (s.kind === 'prepare') {
        reads.push(s.slot);
        s.values.forEach(read);
      } else if (s.kind === 'commit') {
        for (const effect of s.effects) if (effect.guard) reads.push(effect.guard);
        for (const effect of s.effects) {
          if (effect.kind === 'emit') read(effect.value);
          else effect.args.forEach(read);
        }
      } else {
        if (s.kind === 'let') live.delete(s.binding.id);
        if ('value' in s && s.value) read(s.value);
      }
      for (let j = reads.length - 1; j >= 0; j--) use(reads[j]!);
      reads.length = 0;
    }
    return live;
  };
  scan(stmts, () => []);
  walkStmts(stmts, (statement) => {
    const continuation = captures.get(statement);
    if (continuation) {
      if (statement.kind === 'await') resumes.set(statement, continuation);
      else splits.set(statement, continuation.body.length ? continuation : null);
    }
    if (statement.kind !== 'commit') return;
    const key = JSON.stringify(statement.fields);
    let index = publicationKeys.get(key);
    if (index === undefined) {
      index = publications.length;
      publicationKeys.set(key, index);
      publications.push(statement.fields);
    }
    publicationIndex.set(statement, index);
  });
  const segmentFields = new Map<Stmt, readonly string[]>();
  const exits = new Map<string, ReadonlySet<string>>();
  const storage = (list: readonly Stmt[], continuation: ReadonlySet<string>): Set<string> => {
    let fields = new Set(continuation);
    for (let index = list.length - 1; index >= 0; index--) {
      const statement = list[index]!;
      if (statement.kind === 'await' || statement.kind === 'return' || statement.kind === 'fail') {
        fields = new Set();
      } else if (statement.kind === 'set') {
        fields = new Set([statement.target, ...fields]);
      } else if (statement.kind === 'commit') {
        fields = new Set([...statement.fields, ...fields]);
      } else if (statement.kind === 'scope') {
        exits.set(statement.label, fields);
        fields = storage(statement.body, fields);
        exits.delete(statement.label);
      } else if (statement.kind === 'exit') {
        fields = new Set(exits.get(statement.label));
      } else if (statement.kind === 'if') {
        fields = new Set([...storage(statement.then, fields), ...storage(statement.else, fields)]);
      } else if (statement.kind === 'match') {
        fields = new Set(statement.cases.flatMap((arm) => [...storage(arm.body, fields)]));
      }
      segmentFields.set(statement, [...fields]);
    }
    return fields;
  };
  storage(stmts, new Set());
  return { splits, resumes, segmentFields, publications, publicationIndex };
}

/** A dynamic local shares a cell with its accepted inputs, even when it is the
 * only field. Keep transitive action/task co-writes in the same publication. */
export function publicationCells(
  body: ComponentBody,
  facts: ReadonlyMap<string, BehaviorFacts>,
  observed: ReadonlySet<string>,
  controlled = dynamicPairs(body)
): readonly (readonly string[])[] {
  const locals = new Set(controlled.map((pair) => pair.local));
  const ordered = body.fields
    .map((field) => field.binding.id)
    .filter((id) => observed.has(id) || locals.has(id));
  if (!locals.size && ordered.length < 2) return [];
  const parent = new Map(ordered.map((id) => [id, id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const writeSets = body.behaviors
    .filter((fn) => fn.phase === 'action' || fn.phase === 'task')
    .map((fn) => facts.get(fn.binding.id)?.writes)
    .filter((set): set is ReadonlySet<string> => Boolean(set && set.size > 1));
  if (locals.size > 1) writeSets.push(locals);
  for (const writes of writeSets) {
    const touched = ordered.filter((id) => writes.has(id));
    for (const id of touched.slice(1)) parent.set(find(id), find(touched[0]!));
  }
  const groups = new Map<string, string[]>();
  for (const id of ordered) {
    const root = find(id);
    (groups.get(root) ?? groups.set(root, []).get(root)!).push(id);
  }
  return [...groups.values()].filter((group) => group.length > 1 || locals.has(group[0]!));
}

export const affectedObservers = (
  plan: ObserverPlan,
  published: readonly string[]
): ChangeObserver[] =>
  plan.observers.flatMap((obs) => {
    const matched = obs.watched.filter((fnId) =>
      published.some((id) => plan.reads.get(fnId)?.has(id))
    );
    return matched.length > 0 ? [{ ...obs, watched: matched }] : [];
  });

function planPartActions(
  behaviors: ReadonlyMap<string, BehaviorFacts>,
  observers: ObserverPlan
): BodyAnalysis['partActions'] {
  const actions = new Map<string, 'reads' | 'calls'>();
  for (const id of behaviors.keys()) {
    const run = new Set([id]);
    // Set iteration also visits what is added here.
    for (const next of run) {
      const facts = behaviors.get(next);
      for (const woken of affectedObservers(observers, [...(facts?.writes ?? [])]))
        run.add(woken.fn);
      // A task runs in place up to its first wait.
      facts?.starts.forEach((task) => run.add(task));
    }
    const ops = [...run].flatMap((next) => [...(behaviors.get(next)?.capOps ?? [])]);
    if (ops.includes('anatomy.call') || ops.includes('anatomy.focusSelf')) actions.set(id, 'calls');
    else if (ops.some((op) => /^(anatomy|focusRoving)\./.test(op))) actions.set(id, 'reads');
  }
  return actions;
}

const ANATOMY_INPUT_OPS = new Set([
  'anatomy.partsOf',
  'anatomy.parts',
  'anatomy.indexOfSelf',
  'anatomy.idOfSelf',
  'anatomy.tableCell',
  'anatomy.prevOfSelf',
  'anatomy.nextOfSelf',
  'anatomy.has',
  'anatomy.descendantsOf',
]);

/** A single nullary button commit needs no native sampling or press phases. */
export function buttonCommit(body: ComponentBody) {
  const connections = body.connections;
  if (connections?.length !== 1 || body.view.kind !== 'element' || body.view.tag !== 'button')
    return;
  const connection = connections[0]!;
  if (
    connection.event === 'press.commit' &&
    !connection.scope &&
    !connection.payload &&
    !connection.response &&
    !body.unmounted?.length &&
    !body.tasks.some((task) => task.lifetime === 'view') &&
    body.behaviors.find((fn) => fn.binding.id === connection.fn)?.params.length === 0
  )
    return connection;
}

function childIds(body: ComponentBody): string[] {
  const result: string[] = [];
  for (const node of viewNodes(body.view)) if (node.kind === 'child') result.push(node.component);
  return result;
}

/** Portable IR validation has already checked the kind and callback binding. */
function selectCapability(
  use: CapabilityUse,
  description: TargetDescription,
  callbackArity: number | undefined
): CapabilityImplementation | string {
  const { name: target, realizations } = description;
  const binding = realizations[use.kind];
  if (binding.role === 'unsupported')
    return `${target} does not implement capability ${use.kind}. ${binding.reason}`;
  for (const input of use.inputs) {
    if (binding.inputs && !binding.inputs.includes(input.name))
      return [
        `${target} does not implement ${use.kind} input ${input.name}.`,
        binding.hostLimits?.[input.name],
      ]
        .filter(Boolean)
        .join(' ');
  }
  if (use.mode && binding.modes && !binding.modes.includes(use.mode))
    return `${target} does not implement ${use.kind} mode ${use.mode}.`;
  for (const [name, value] of Object.entries(use.policies ?? {})) {
    if (binding.policies && !binding.policies[name]?.includes(value))
      return `${target} does not implement ${use.kind} policy ${name}=${value}.`;
  }
  for (const [name, value] of Object.entries(use.meta ?? {})) {
    if (value !== undefined && binding.metadata && !binding.metadata.includes(name))
      return `${target} does not implement ${use.kind} metadata ${name}.`;
    const choices = binding.metadataValues?.[name];
    if (value !== undefined && choices && !choices.some((candidate) => candidate === value))
      return `${target} does not implement ${use.kind} metadata ${name}=${String(value)}.`;
  }
  if (use.callback) {
    if (binding.callback === 'none') return `${target} does not implement ${use.kind} callbacks.`;
    if (binding.callback === 'nullary' && callbackArity !== 0)
      return `${target} implements ${use.kind} callbacks without a payload only.`;
  }
  return binding;
}

function selectBody(
  body: ComponentBody,
  description: TargetDescription,
  hasChildren: boolean,
  forwardsWindow: boolean
): BodyAnalysis {
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const realizations = new Map<CapabilityKind, CapabilityImplementation>();
  const reservedProps: ReservedHostProp[] = [];
  const reserve = (binding: CapabilityImplementation) => {
    for (const name of binding.reservedProps ?? [])
      if (!reservedProps.includes(name)) reservedProps.push(name);
  };
  let needsCapabilityRecord = false;
  for (const cap of body.capabilities) {
    const binding = selectCapability(
      cap,
      description,
      cap.callback ? byId.get(cap.callback)?.params.length : 0
    );
    if (typeof binding === 'string')
      reject('host-lowering', cap.source, binding, [
        body.id,
        ...(cap.callback ? [cap.callback] : []),
      ]);
    if (binding.roots) {
      const root = body.view;
      const kind = root.kind === 'element' && root.tag === 'native-control' ? root.tag : root.kind;
      if (!binding.roots.includes(kind))
        reject(
          'host-lowering',
          cap.source,
          `${description.name} does not implement ${cap.kind} on root kind ${kind}. Supported roots: ${binding.roots.join(', ')}.`,
          [body.id]
        );
    }
    realizations.set(cap.kind, binding);
    reserve(binding);
    needsCapabilityRecord ||= binding.needsSyncRecord === true;
  }
  if (forwardsWindow && !realizations.has('window')) {
    const binding = description.realizations.window;
    if (binding.role !== 'unsupported') reserve(binding);
  }
  const fieldIds = new Set(body.fields.map((field) => field.binding.id));
  const inputIds = new Set([
    ...body.props.map((prop) => prop.id),
    ...body.consumes.map((ctx) => ctx.binding.id),
  ]);
  const keys = [
    'reads',
    'writes',
    'publishedFields',
    'emits',
    'starts',
    'cancels',
    'awaits',
    'capOps',
  ] as const;
  type Raw = Record<(typeof keys)[number] | 'calls', Set<string>> & {
    mayFail: boolean;
    usedLocals: Set<string>;
    exitedScopes: Set<string>;
    capOpSites: Extract<Expr, { kind: 'capOp' }>[];
    lastUse: ReadonlySet<Expr>;
  };
  // A language without exceptions leaves the action where a lookup fails, before its commit.
  const returnsFailures = description.ownership === 'move';
  const ownRoots = new Set(
    body.capabilities.flatMap((cap) =>
      cap.kind === 'anatomy' && cap.meta?.role === 'root' ? [cap.meta.family] : []
    )
  );
  const lookupMayFail = ({ op, args: [family] }: Extract<Expr, { kind: 'capOp' }>) =>
    op === 'at' ||
    ((op === 'partsOf' || op === 'indexOfSelf') &&
      !(
        family?.kind === 'lit' &&
        family.value.kind === 'text' &&
        ownRoots.has(family.value.value)
      ));
  const constrainedFields = new Set(
    body.fields.filter((field) => field.constraints !== undefined).map((field) => field.binding.id)
  );
  const rawMap = new Map<string, Raw>();

  for (const fn of body.behaviors) {
    const raw: Raw = {
      reads: new Set(),
      writes: new Set(),
      publishedFields: new Set(),
      calls: new Set(),
      emits: new Set(),
      starts: new Set(),
      cancels: new Set(),
      awaits: new Set(),
      capOps: new Set(),
      mayFail: false,
      usedLocals: new Set(),
      exitedScopes: new Set(),
      capOpSites: [],
      lastUse: description.ownership === 'move' ? computeLastUse(fn.body) : new Set(),
    };
    // Arguments before their operation, matching evaluation order.
    const capOpSites = (expr: Expr): void => {
      childExprs(expr).forEach(capOpSites);
      if (expr.kind === 'capOp') raw.capOpSites.push(expr);
    };
    const scanExpr = (expr: Expr) => {
      capOpSites(expr);
      walkExpr(expr, (node) => {
        if (
          node.kind === 'prop' ||
          node.kind === 'state' ||
          node.kind === 'capture' ||
          node.kind === 'context'
        )
          raw.reads.add(node.id);
        else if (node.kind === 'ref') raw.usedLocals.add(node.id);
        else if (node.kind === 'prepared') raw.usedLocals.add(node.slot);
        else if (node.kind === 'derived') raw.calls.add(node.id);
        else if (node.kind === 'call') raw.calls.add(node.fn);
        else if (node.kind === 'capOp') {
          raw.capOps.add(`${node.cap}.${node.op}`);
          if (
            node.cap === 'anatomy' &&
            (node.op === 'partsOf' || node.op === 'indexOfSelf') &&
            node.args[0]?.kind === 'lit' &&
            node.args[0].value.kind === 'text'
          )
            raw.capOps.add(`anatomy:${node.args[0].value.value}`);
          if (node.cap === 'anatomy' && returnsFailures && lookupMayFail(node)) raw.mayFail = true;
        }
      });
    };
    const walkLive = (stmts: readonly Stmt[]): boolean => {
      for (const stmt of stmts) {
        if (stmt.kind === 'let' || stmt.kind === 'match') scanExpr(stmt.value);
        else if (stmt.kind === 'if') scanExpr(stmt.test);
        else if (stmt.kind === 'set') {
          raw.writes.add(stmt.target);
          if (constrainedFields.has(stmt.target)) raw.mayFail = true;
          scanExpr(stmt.value);
        } else if (stmt.kind === 'emit') {
          raw.emits.add(stmt.target);
          scanExpr(stmt.value);
        } else if (stmt.kind === 'return') {
          if (stmt.value) scanExpr(stmt.value);
          return true;
        } else if (stmt.kind === 'fail') {
          raw.mayFail = true;
          return true;
        } else if (stmt.kind === 'commit') {
          stmt.fields.forEach((field) => raw.publishedFields.add(field));
          for (const effect of stmt.effects) if (effect.guard) raw.usedLocals.add(effect.guard);
          walkLive(stmt.effects);
        } else if (stmt.kind === 'prepare') {
          stmt.values.forEach(scanExpr);
        } else if (stmt.kind === 'scope') {
          walkLive(stmt.body);
        } else if (stmt.kind === 'exit') {
          raw.exitedScopes.add(stmt.label);
          return true;
        } else if (stmt.kind === 'await') {
          raw.awaits.add(stmt.extern);
          stmt.args.forEach(scanExpr);
        } else if (stmt.kind === 'call') {
          const bucket =
            stmt.effect === 'start'
              ? raw.starts
              : stmt.effect === 'cancel'
                ? raw.cancels
                : stmt.effect === 'cap'
                  ? raw.capOps
                  : raw.calls;
          bucket.add(
            stmt.effect === 'cap' ? `${stmt.cap ?? 'cap'}.${stmt.op ?? stmt.fn}` : stmt.fn
          );
          stmt.args.forEach(scanExpr);
        }
        if (stmt.kind === 'if') {
          const tDone = walkLive(stmt.then),
            eDone = walkLive(stmt.else);
          if (tDone && eDone) return true;
        }
        if (stmt.kind === 'match') {
          // Partial matches fall through; typed normalization removes exhaustive dead tails.
          stmt.cases.forEach((arm) => walkLive(arm.body));
        }
      }
      return false;
    };
    walkLive(fn.body);
    rawMap.set(fn.binding.id, raw);
  }

  for (let changed = true; changed; ) {
    changed = false;
    for (const raw of rawMap.values())
      for (const calleeId of raw.calls) {
        const callee = rawMap.get(calleeId);
        if (!callee) continue;
        for (const key of keys)
          for (const item of callee[key])
            if (!raw[key].has(item)) {
              raw[key].add(item);
              changed = true;
            }
        for (const site of callee.capOpSites)
          if (!raw.capOpSites.includes(site)) {
            raw.capOpSites.push(site);
            changed = true;
          }
        if (callee.mayFail && !raw.mayFail) {
          raw.mayFail = true;
          changed = true;
        }
      }
  }

  // Observers, projections, providers and response predicates are all behavior roots.
  const obsList = body.observers ?? [];
  const obsReads = new Map(
    obsList.flatMap((obs) =>
      obs.watched.map((fnId) => [fnId, rawMap.get(fnId)?.reads ?? new Set<string>()] as const)
    )
  );
  const obsDeps = new Set([...obsReads.values()].flatMap((set) => [...set]));
  const controlled = dynamicPairs(body);
  const dynamicProps = new Set(controlled.map((pair) => pair.prop));
  const observers: ObserverPlan = {
    observers: obsList,
    reads: obsReads,
    fieldDependencies: new Set(
      body.fields.map((field) => field.binding.id).filter((id) => obsDeps.has(id))
    ),
    inputDependencies: [
      ...body.props.map((prop) => prop.id).filter((id) => obsDeps.has(id) || dynamicProps.has(id)),
      ...body.consumes.map((ctx) => ctx.binding.id).filter((id) => obsDeps.has(id)),
    ],
  };
  const observedFields = new Set<string>(observers.fieldDependencies);
  for (const fnId of [
    ...body.projections.map((p) => p.fn),
    ...body.provides.map((p) => p.fn),
    ...(body.connections?.flatMap((c) => (c.response ? [c.response.when] : [])) ?? []),
  ]) {
    for (const id of rawMap.get(fnId)?.reads ?? []) if (fieldIds.has(id)) observedFields.add(id);
  }

  const renderRoots = [
    ...body.provides.map((p) => p.fn),
    ...body.capabilities.flatMap((cap) => cap.inputs.map((input) => input.fn)),
    ...accessibleKeys(body),
  ];
  for (const node of viewNodes(body.view)) {
    if (node.kind === 'text') renderRoots.push(node.value);
    else if (node.kind === 'child') renderRoots.push(node.key, ...node.props.map((p) => p.fn));
    else if (node.kind === 'element')
      for (const id of [node.style, node.disabled, node.tabIndex]) if (id) renderRoots.push(id);
  }
  const readsOf = (roots: readonly string[]) =>
    new Set(roots.flatMap((id) => [...(rawMap.get(id)?.reads ?? [])]));
  const renderReads = readsOf(renderRoots);
  const viewReads = readsOf([
    ...body.projections.map((p) => p.fn),
    ...obsList.flatMap((obs) => obs.watched),
    ...(body.connections?.flatMap((c) => (c.response ? [c.response.when] : [])) ?? []),
    ...renderRoots,
  ]);
  for (const id of dynamicProps) viewReads.add(id);

  const reachedBehaviors = new Set<string>();
  const reach = (id: string) => {
    if (id && rawMap.has(id)) reachedBehaviors.add(id);
  };
  rootBehaviorIds(body).forEach(reach);
  const behaviors = new Map<string, BehaviorFacts>(),
    writtenFields = new Set<string>(),
    emittedSignals = new Set<string>();
  const mayReenter =
    hasChildren ||
    obsList.length > 0 ||
    body.provides.length > 0 ||
    body.tasks.length > 0 ||
    (body.unmounted?.length ?? 0) > 0;
  // Set iteration visits newly reached behaviors once, in discovery order.
  for (const id of reachedBehaviors) {
    const raw = rawMap.get(id)!;
    raw.calls.forEach(reach);
    raw.starts.forEach(reach);
    raw.cancels.forEach(reach);
    raw.writes.forEach((fieldId) => writtenFields.add(fieldId));
    raw.emits.forEach((sigId) => emittedSignals.add(sigId));

    const behavior = byId.get(id)!;
    const effects = raw.emits.size + raw.starts.size + raw.cancels.size + raw.capOps.size > 0;
    const synchronousWrite =
      description.publication === 'synchronous' &&
      [...raw.writes].some((field) => observedFields.has(field));
    let writes = 0;
    if (synchronousWrite)
      walkStmts(behavior.body, (statement) => {
        if (statement.kind === 'set') writes++;
      });
    // A proven local, infallible write can use native storage directly. Synchronous host
    // observers still require staging when more than one write may be visible in a segment.
    const stageWrites =
      raw.writes.size > 0 &&
      (behavior.phase === 'task' ||
        raw.mayFail ||
        effects ||
        obsList.length > 0 ||
        [...raw.reads].some((id) => body.consumes.some((context) => context.binding.id === id)) ||
        writes > 1);
    behaviors.set(id, {
      ...raw,
      execution: {
        resolved: behavior.phase === 'action' || behavior.phase === 'task',
        stageWrites,
        effects,
        reenter: effects || mayReenter || synchronousWrite,
      },
      ...(behavior.phase === 'task' ? { task: planTask(behavior.body) } : {}),
      hasEffects: effects || raw.awaits.size > 0,
      readsInputs:
        [...raw.reads].some((item) => inputIds.has(item)) ||
        [...raw.capOps].some((operation) => ANATOMY_INPUT_OPS.has(operation)),
    });
  }
  // Input acceptance is its own publication, even when no action writes the local.
  // Keep behavior write sets specific to their actual segments.
  for (const pair of controlled) writtenFields.add(pair.local);
  const drawnReads = new Set<string>();
  const drawExpr = (expr: Expr): void => {
    if (expr.kind === 'state' || expr.kind === 'context') drawnReads.add(expr.id);
    else if (expr.kind === 'derived') drawBehavior(expr.id);
    else if (expr.kind === 'call') drawBehavior(expr.fn);
    if (expr.kind === 'cond') drawExpr(expr.test);
    else if (expr.kind === 'bin' && (expr.op === 'and' || expr.op === 'or')) drawExpr(expr.left);
    else childExprs(expr).forEach(drawExpr);
  };
  /** Only what every evaluation reads: the values up to the first branch. */
  const drawBehavior = (id: string): void => {
    for (const stmt of byId.get(id)?.body ?? []) {
      if ((stmt.kind === 'let' || stmt.kind === 'return') && stmt.value) drawExpr(stmt.value);
      if (stmt.kind !== 'let') return;
    }
  };
  const gate =
    capabilityOf(body.capabilities, 'overlay')?.inputs.find((input) => input.name === 'open') ??
    capabilityOf(body.capabilities, 'presence')?.inputs.find((input) => input.name === 'present');
  // A closed gate draws no child, so only the gate itself is always read.
  for (const node of body.view.kind === 'element' ? body.view.children : []) {
    if (gate) drawBehavior(gate.fn);
    else if (node.kind === 'text') drawBehavior(node.value);
  }
  const contexts = new Set(body.consumes.map((read) => read.binding.id));
  const undrawnInputs = body.capabilities.flatMap((use) => {
    if (CAPABILITY_REGISTRY[use.kind].category !== 'presentation' && use.kind !== 'material-rule')
      return [];
    // A field write applies these two at once, so only a Context change waits for a render.
    const immediate = use.kind === 'hitParticipation' || use.kind === 'focusEntry';
    return use.inputs.flatMap(({ fn }) => {
      const waits = (id: string) =>
        !drawnReads.has(id) && (contexts.has(id) || (!immediate && writtenFields.has(id)));
      if (![...(rawMap.get(fn)?.reads ?? [])].some(waits)) return [];
      drawBehavior(fn);
      return [fn];
    });
  });
  const needsSyncRecord =
    body.tasks.some((task) => reachedBehaviors.has(task.fn)) ||
    obsList.length > 0 ||
    body.provides.length > 0 ||
    dynamicProps.size > 0 ||
    needsCapabilityRecord ||
    [...behaviors.values()].some(
      (facts) =>
        [...facts.writes].filter((id) => observedFields.has(id)).length > 1 ||
        (facts.mayFail && facts.writes.size > 0)
    );
  const serialized = [
    ...body.actions.map((a) => a.fn),
    ...body.created,
    ...(body.unmounted ?? []),
    ...obsList.map((o) => o.fn),
    ...(body.connections?.map((c) => c.fn) ?? []),
    ...body.capabilities.flatMap(capabilityActionIds),
    ...[...viewNodes(body.view)].flatMap((n) =>
      n.kind === 'element' && n.activate ? [n.activate] : []
    ),
  ].some((id) => behaviors.get(id)?.execution.reenter);
  let commitsEffects = false;
  for (const id of reachedBehaviors)
    walkStmts(byId.get(id)!.body, (stmt) => {
      if (stmt.kind === 'commit' && stmt.effects.length) commitsEffects = true;
    });
  const localOnly =
    !body.props.length &&
    !body.signals.length &&
    !body.actions.length &&
    !body.projections.length &&
    !body.consumes.length &&
    !body.provides.length &&
    !body.created.length &&
    !body.unmounted?.length &&
    !obsList.length &&
    !body.tasks.length &&
    !body.capabilities.length &&
    !hasChildren &&
    body.fields.every(
      (field) => field.binding.type === 'number' || field.binding.type === 'bool'
    ) &&
    (!body.connections?.length || Boolean(buttonCommit(body))) &&
    [...behaviors.entries()].every(
      ([id, facts]) =>
        !facts.mayFail &&
        !facts.hasEffects &&
        (byId.get(id)!.phase !== 'action' || byId.get(id)!.params.length === 0)
    );

  return {
    realizations,
    reservedProps,
    rendersWindow: forwardsWindow || realizations.has('window'),
    behaviors,
    reachedBehaviors,
    writtenFields,
    inputPublication: {
      controlled,
      bindings: [...observers.inputDependencies, ...controlled.map((pair) => pair.local)],
    },
    emittedSignals,
    observedFields,
    viewReads,
    renderReads,
    undrawnInputs,
    needsSyncRecord,
    serialized,
    commitsEffects,
    localOnly,
    publicationCells:
      description.publication === 'synchronous'
        ? publicationCells(body, behaviors, observedFields, controlled)
        : [],
    observers,
    partActions: planPartActions(behaviors, observers),
    controlLabel: controlLabelFact(body),
    partRelations: partRelations(body),
    hostRoot: description.hostRoot === true && standsForHost(body),
  };
}

/** Admit composed root input once, using the actual host routing mechanism. */
function checkComposedRootInput(
  bodies: readonly ComponentBody[],
  children: ReadonlyMap<string, readonly string[]>,
  description: TargetDescription
): void {
  const routing = description.composedRootInput;
  if (bodies.length === 1 && !children.get(bodies[0]!.id)!.length) return;
  const byId = new Map(bodies.map((body) => [body.id, body]));
  const hasTrigger = (body: ComponentBody) => capabilityOf(body.capabilities, 'trigger');
  const nextTrigger = (body: ComponentBody) =>
    hasTrigger(body)
      ? children
          .get(body.id)!
          .map((id) => byId.get(id)!)
          .find(hasTrigger)
      : undefined;
  /** A trigger anywhere below, also behind components that are none. */
  const innerTrigger = (body: ComponentBody): ComponentBody | undefined => {
    for (const id of children.get(body.id)!) {
      const child = byId.get(id)!;
      const found = hasTrigger(child) ? child : innerTrigger(child);
      if (found) return found;
    }
    return undefined;
  };
  const hasInput = (cap: CapabilityUse | undefined, name: string) =>
    cap?.inputs.some((input) => input.name === name) ?? false;
  for (const body of bodies) {
    if (!children.get(body.id)!.length) continue;
    // The native targets have separate, more restrictive input bindings today.
    if (routing === 'native') {
      const inner = hasTrigger(body) && innerTrigger(body);
      if (inner)
        reject(
          'host-lowering',
          hasTrigger(body)!.source,
          `The ${description.name} target needs a shared activation route for a trigger that composes a trigger.`,
          [body.id, inner.id]
        );
      continue;
    }
    const childTrigger = routing === 'verified-trigger' ? nextTrigger(body) : undefined;
    if (childTrigger) {
      let leaf = childTrigger;
      for (let child = nextTrigger(leaf); child; child = nextTrigger(leaf)) leaf = child;
      const acc = capabilityOf(body.capabilities, 'accessible');
      const projection = capabilityOf(leaf.capabilities, 'accessible');
      const incomplete =
        (body.view.kind === 'element' && body.view.tag === 'button') ||
        (capabilityOf(body.capabilities, 'focus') && !capabilityOf(leaf.capabilities, 'focus')) ||
        (acc &&
          ((acc.meta?.role !== undefined && acc.meta.role !== projection?.meta?.role) ||
            acc.inputs.some((input) => input.name !== 'disabled') ||
            (hasInput(acc, 'disabled') && !hasInput(projection, 'disabled')) ||
            (acc.callback && !projection?.callback)));
      if (incomplete)
        reject(
          'host-lowering',
          acc?.source ?? hasTrigger(body)!.source,
          `The ${description.name} target needs a shared focus and accessibility projection for this trigger surface.`,
          [body.id, leaf.id]
        );
    }
    const ownsPress =
      routing === 'isolated-press' ||
      Boolean(childTrigger) ||
      (routing === 'declared-trigger' && Boolean(hasTrigger(body)));
    const connection = body.connections?.find(
      ({ event, scope }) =>
        !scope &&
        (event === 'pointer.down' ||
          event.startsWith('key.') ||
          (event.startsWith('press.') && !ownsPress))
    );
    if (!connection) continue;
    const message =
      routing === 'verified-trigger'
        ? `The ${description.name} target does not lower ${JSON.stringify(body.name)} yet: it connects ${connection.event} on a root that composes a child component, which would also hear the child's input.`
        : `The ${description.name} target cannot lower ${connection.event} on a root that composes a child component.`;
    reject('host-lowering', connection.source, message, [body.id]);
  }
}

const MAX_CONTENT_KEY_DEPTH = 256;
const MAX_CONTENT_KEY_NODES = 250_000;
const standardObjectProtoKeys = Reflect.ownKeys(Object.prototype);
const standardArrayProtoKeys = Reflect.ownKeys(Array.prototype);

const hasSameOwnKeys = (left: readonly PropertyKey[], right: readonly PropertyKey[]): boolean =>
  left.length === right.length && left.every((key, index) => key === right[index]);

// Length-prefixed netstring framing: no character inside a payload can blur field or element edges.
const contentToken = (tag: string, body = ''): string => `${tag}${body.length}:${body}`;

const holeToken = contentToken('h');
const dataDescriptorToken = (descriptor: PropertyDescriptor): string =>
  contentToken(
    'd',
    `${descriptor.enumerable ? '1' : '0'}${descriptor.writable ? '1' : '0'}${
      descriptor.configurable ? '1' : '0'
    }`
  );

/**
 * Canonical key over plain own-data IR graphs (including data descriptor flags and array
 * length and extra own properties), or undefined when caching is declined.
 * Custom prototypes, accessors, symbol keys, symbol/function values, cycles, oversized or
 * deep graphs, and modified root prototypes bypass the cache so every such call runs the
 * checked passes on the actual IR instead of risking a collision or serialization failure.
 */
function analysisContentKey(value: unknown): string | undefined {
  if (
    !hasSameOwnKeys(Reflect.ownKeys(Object.prototype), standardObjectProtoKeys) ||
    !hasSameOwnKeys(Reflect.ownKeys(Array.prototype), standardArrayProtoKeys)
  )
    return undefined;
  const ancestors = new Set<object>();
  let remaining = MAX_CONTENT_KEY_NODES;

  const encode = (current: unknown, depth: number): string | undefined => {
    if (depth > MAX_CONTENT_KEY_DEPTH || remaining-- <= 0) return undefined;
    if (current === undefined) return contentToken('u');
    if (current === null) return contentToken('z');
    if (typeof current === 'boolean') return contentToken(current ? 't' : 'f');
    if (typeof current === 'number')
      return contentToken('n', Object.is(current, -0) ? '-0' : String(current));
    if (typeof current === 'bigint') return contentToken('i', current.toString());
    if (typeof current === 'string') return contentToken('s', current);
    if (typeof current !== 'object') return undefined;
    if (ancestors.has(current)) return undefined;

    ancestors.add(current);
    try {
      if (Array.isArray(current)) {
        if (Object.getPrototypeOf(current) !== Array.prototype) return undefined;
        if (Object.getOwnPropertySymbols(current).length > 0) return undefined;
        if (current.length > MAX_CONTENT_KEY_NODES) return undefined;
        const lengthDescriptor = Object.getOwnPropertyDescriptor(current, 'length');
        if (lengthDescriptor === undefined || !('value' in lengthDescriptor)) return undefined;

        const items: string[] = [];
        for (let i = 0; i < current.length; i++) {
          if (remaining-- <= 0) return undefined;
          const descriptor = Object.getOwnPropertyDescriptor(current, i);
          if (descriptor === undefined) {
            items.push(holeToken);
            continue;
          }
          if (!('value' in descriptor)) return undefined;
          const encoded = encode(descriptor.value, depth + 1);
          if (encoded === undefined) return undefined;
          items.push(dataDescriptorToken(descriptor), encoded);
        }

        // Canonical array indices were encoded positionally above; only extra own keys remain.
        const extraKeys = Object.getOwnPropertyNames(current).filter((key) => {
          if (key === 'length') return false;
          const index = Number(key);
          return !(
            Number.isInteger(index) &&
            index >= 0 &&
            index < 4_294_967_295 &&
            String(index) === key
          );
        });
        extraKeys.sort();
        const extras: string[] = [];
        for (const key of extraKeys) {
          if (remaining-- <= 0) return undefined;
          const descriptor = Object.getOwnPropertyDescriptor(current, key)!;
          if (!('value' in descriptor)) return undefined;
          const encoded = encode(descriptor.value, depth + 1);
          if (encoded === undefined) return undefined;
          extras.push(contentToken('k', key), dataDescriptorToken(descriptor), encoded);
        }

        return contentToken(
          'a',
          dataDescriptorToken(lengthDescriptor) +
            contentToken('v', items.join('')) +
            contentToken('x', extras.join(''))
        );
      }
      const prototype = Object.getPrototypeOf(current);
      if (prototype !== Object.prototype && prototype !== null) return undefined;
      if (Object.getOwnPropertySymbols(current).length > 0) return undefined;
      const fields: string[] = [];
      for (const key of Object.getOwnPropertyNames(current).sort()) {
        const descriptor = Object.getOwnPropertyDescriptor(current, key)!;
        if (!('value' in descriptor)) return undefined;
        const encoded = encode(descriptor.value, depth + 1);
        if (encoded === undefined) return undefined;
        fields.push(contentToken('k', key), dataDescriptorToken(descriptor), encoded);
      }
      return contentToken(prototype === null ? 'l' : 'o', fields.join(''));
    } finally {
      ancestors.delete(current);
    }
  };

  return encode(value, 0);
}

interface CachedAnalysis {
  readonly contentKey: string;
  readonly unit: LoweredUnit;
}

/** Every rewrite crosses a checked boundary before the next pass or any printer. */
const analyzedUnits = new WeakMap<ComponentIR, Map<ProtoTarget, CachedAnalysis>>();

/**
 * Drop what the target never uses, before the analysis finds what the component reads. An immediate
 * presence ends at once on every target, so nothing reads its duration. A fact that the target lists
 * as unexpressed gives a warning.
 */
function dropUnusedFacts(
  ir: ComponentIR,
  { name: target, realizations }: TargetDescription,
  warnings: ComponentIRDiagnostic[]
): ComponentIR {
  let changed = false;
  const trim = <T extends ComponentBody>(body: T): T => {
    const warn = (fact: string, reason: string, source: SourceSpan) => {
      const detail = `${target} compiles this part without its accessible ${fact}. ${reason}`;
      warnings.push(new ComponentIRDiagnostic(HOST_UNEXPRESSED.code, source, detail, [body.id]));
    };
    const capabilities = body.capabilities.map((cap): CapabilityUse => {
      if (cap.kind === 'presence' && cap.mode === 'immediate') {
        const inputs = cap.inputs.filter((input) => input.name !== 'duration');
        return inputs.length === cap.inputs.length ? cap : { ...cap, inputs };
      }
      const binding = realizations[cap.kind];
      if (cap.kind !== 'accessible' || !('unexpressed' in binding)) return cap;
      const facts = binding.unexpressed?.filter(({ role }) => role === cap.meta?.role) ?? [];
      const relations = cap.meta?.relations ?? [];
      const inputs = cap.inputs.filter(({ name, source }) => {
        const fact = facts.find((fact) => 'input' in fact && fact.input === name);
        if (fact) warn(name, fact.reason, source);
        return !fact;
      });
      const kept = relations.filter(({ key, target }) => {
        const fact = facts.find((fact) => 'relation' in fact && fact.relation === key);
        const related = typeof target === 'object' && 'kind' in target ? target.key : target;
        const reader =
          typeof related === 'object' &&
          body.behaviors.find((fn) => fn.binding.id === related.fn)?.binding.source;
        if (fact) warn(key, fact.reason, reader || cap.source);
        return !fact;
      });
      if (inputs.length === cap.inputs.length && kept.length === relations.length) return cap;
      const { relations: _, ...meta } = cap.meta ?? {};
      return { ...cap, inputs, meta: kept.length ? { ...meta, relations: kept } : meta };
    });
    if (capabilities.every((cap, index) => cap === body.capabilities[index])) return body;
    changed = true;
    return { ...body, capabilities };
  };
  const trimmed = { ...trim(ir), components: ir.components.map(trim) };
  return changed ? trimmed : ir;
}

/** Analyze `ir` for `target`. Every emitter passes its `onWarning` here. */
export function analyzeComponent(
  ir: ComponentIR,
  target: ProtoTarget = 'react',
  onWarning: EmitWarningOptions['onWarning'] = (warning) => {
    throw warning;
  }
): LoweredUnit {
  const unit = lowerUnit(ir, target);
  unit.warnings.forEach(onWarning);
  return unit;
}

function lowerUnit(ir: ComponentIR, target: ProtoTarget): LoweredUnit {
  // Validate before cache lookup, matching runComponentPasses' initial boundary, so invalid IR
  // (including prototype-visible, BigInt, and cyclic mutations) reaches its located diagnostic.
  validateComponent(ir);
  const contentKey = analysisContentKey(ir);
  const cachedUnits = analyzedUnits.get(ir);
  const cached = contentKey === undefined ? undefined : cachedUnits?.get(target);
  if (cached && cached.contentKey === contentKey) return cached.unit;
  const description = TARGET_DESCRIPTIONS[target];
  const bodies = new Map<string, BodyAnalysis>();
  const warnings: ComponentIRDiagnostic[] = [];
  const result = runComponentPasses(ir, [
    {
      id: 'domains',
      requires: ['semantic'],
      produces: 'domains',
      run: ({ ir }) => lowerDomains(dropUnusedFacts(ir, description, warnings)),
    },
    {
      id: 'expression-occurrences',
      requires: ['domains'],
      produces: 'occurrences',
      run: ({ ir, expressionTypes }) => ownExpressionOccurrences(ir, expressionTypes),
    },
    {
      id: 'action-expansion',
      requires: ['occurrences'],
      produces: 'expanded',
      run: ({ ir, expressionTypes }) => expandActionHelpers(ir, expressionTypes),
    },
    {
      id: 'controlled-inputs',
      requires: ['expanded'],
      produces: 'controlled',
      run: ({ ir }) => lowerControlledInputs(ir),
    },
    {
      id: 'segment-realization',
      requires: ['controlled'],
      produces: 'segments',
      run: ({ ir, expressionTypes }) => resolveSegments(ir, expressionTypes),
    },
    {
      id: 'host-selection',
      requires: ['segments'],
      produces: 'host-analysis',
      run: ({ ir }) => {
        const all = componentBodies(ir);
        const children = new Map<string, string[]>();
        const windows = new Set<string>();
        for (const body of all) {
          children.set(body.id, childIds(body));
          if (capabilityOf(body.capabilities, 'window')) windows.add(body.id);
        }
        checkComposedRootInput(all, children, description);
        if (windows.size && all.length > 1) {
          const parents = new Map<string, string[]>();
          for (const [id, ids] of children)
            for (const child of ids) {
              const list = parents.get(child);
              if (list) list.push(id);
              else parents.set(child, [id]);
            }
          // Set iteration visits appended ancestors once, independent of declaration order.
          for (const id of windows) for (const parent of parents.get(id) ?? []) windows.add(parent);
        }
        const select = <T extends ComponentBody>(body: T): T => {
          const analysis = selectBody(
            body,
            description,
            children.get(body.id)!.length > 0,
            windows.has(body.id)
          );
          bodies.set(body.id, analysis);
          if (!body.tasks.length) return body;
          const tasks = body.tasks.filter((task) => analysis.reachedBehaviors.has(task.fn));
          return tasks.length === body.tasks.length ? body : { ...body, tasks };
        };
        return { ...select(ir), components: ir.components.map(select) };
      },
    },
  ]);
  const unit = {
    ...result,
    target,
    description,
    warnings,
    bodies,
    contextRequirements: contextRequirements(result.ir),
    readRoles: readRoles(result.ir, bodies),
    styleVariables: styleVariables(result.ir),
  };
  if (contentKey !== undefined) {
    const entry = { contentKey, unit };
    if (cachedUnits) cachedUnits.set(target, entry);
    else analyzedUnits.set(ir, new Map([[target, entry]]));
  }
  return unit;
}

const PURE_LEAF_EXPR = /^(lit|ref|prop|state|capture|prepared)$/;

/**
 * Live fields and per-behavior live locals after eliminating dead stores and locals whose
 * values only feed unread storage.
 */
export function liveStorage(
  body: ComponentBody,
  info: BodyAnalysis
): {
  readonly liveFields: ReadonlySet<string>;
  readonly liveLocals: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const read = new Set([...info.behaviors.values()].flatMap((f) => [...f.reads]));
  const liveFields = new Set(body.fields.map((f) => f.binding.id).filter((id) => read.has(id)));
  const liveLocals = new Map<string, Set<string>>(
    body.behaviors.map((fn) => [
      fn.binding.id,
      new Set(info.behaviors.get(fn.binding.id)?.usedLocals ?? []),
    ])
  );
  const recordExpr = (
    e: Expr,
    fieldsOut: Set<string>,
    localsOut: Set<string>,
    origLocals: ReadonlySet<string>
  ) => {
    walkExpr(e, (node) => {
      if ((node.kind === 'state' || node.kind === 'capture') && read.has(node.id))
        fieldsOut.add(node.id);
      else if (node.kind === 'ref' && origLocals.has(node.id)) localsOut.add(node.id);
      else if (node.kind === 'prepared' && origLocals.has(node.slot)) localsOut.add(node.slot);
    });
  };
  for (;;) {
    const nextFields = new Set<string>();
    let changed = false;
    for (const fn of body.behaviors) {
      if (!info.reachedBehaviors.has(fn.binding.id)) continue;
      const origLocals = info.behaviors.get(fn.binding.id)?.usedLocals ?? new Set<string>();
      const prevLocals = liveLocals.get(fn.binding.id)!;
      const nextLocals = new Set<string>();
      walkStmts(fn.body, (stmt) => {
        if (stmt.kind === 'set') {
          if (liveFields.has(stmt.target) || !PURE_LEAF_EXPR.test(stmt.value.kind))
            recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'let') {
          if (prevLocals.has(stmt.binding.id) || !PURE_LEAF_EXPR.test(stmt.value.kind))
            recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'if') {
          recordExpr(stmt.test, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'match') {
          recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'return') {
          if (stmt.value) recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'emit') {
          recordExpr(stmt.value, nextFields, nextLocals, origLocals);
        } else if (stmt.kind === 'prepare') {
          stmt.values.forEach((v) => recordExpr(v, nextFields, nextLocals, origLocals));
        } else if (stmt.kind === 'call' || stmt.kind === 'await') {
          stmt.args.forEach((a) => recordExpr(a, nextFields, nextLocals, origLocals));
        } else if (stmt.kind === 'commit') {
          for (const effect of stmt.effects) {
            if (effect.guard && origLocals.has(effect.guard)) nextLocals.add(effect.guard);
            if (effect.kind === 'emit')
              recordExpr(effect.value, nextFields, nextLocals, origLocals);
            else if (effect.kind === 'call')
              effect.args.forEach((a) => recordExpr(a, nextFields, nextLocals, origLocals));
          }
        }
      });
      if (nextLocals.size !== prevLocals.size) changed = true;
      liveLocals.set(fn.binding.id, nextLocals);
    }
    if (nextFields.size !== liveFields.size) changed = true;
    liveFields.clear();
    for (const id of nextFields) liveFields.add(id);
    if (!changed) break;
  }
  return { liveFields, liveLocals };
}
