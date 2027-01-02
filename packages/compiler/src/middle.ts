/**
 * Checked lowering and analysis over Structured HIR (IR_VERSION): domain storage, action expansion,
 * controlled inputs and explicit segment commits precede shared host facts,
 * observer/publication plans, task continuations and native move analysis.
 */
import { namesRole } from './ir/plain-roles.ts';
import { foldConstantArguments, foldConstantHelpers } from './middle/constants.ts';
import { dynamicPairs, type DynamicPair } from './middle/controlled-pairs.ts';
import { planComponentPasses, type CheckedComponent, type PassTrace } from './passes.ts';
import {
  TARGET_DESCRIPTIONS,
  anatomyTableGap,
  type CapabilityImplementation,
  type ReservedHostProp,
  type TargetDescription,
} from './target-description.ts';
import { allocateBindingId, lowerDomains, materializeBodyDeclarations } from './domains.ts';
import { expandActionHelpers, ownExpressionOccurrences, resolveSegments } from './segments.ts';
import {
  bitsToNumber,
  capabilityActionIds,
  capabilityOf,
  componentBodies,
  inputFields,
  lookupDataType,
  stmtExprs,
  viewNodes,
  walkExpr,
  walkStmts,
  type CapabilityKind,
  type CapabilityUse,
  type ComponentBody,
  type ComponentIR,
  type ControlledPair,
  type EventConnection,
  type Expr,
  type ProtoTarget,
  type SourceSpan,
  type ViewNode,
  type Stmt,
  type ValueType,
} from './ir.ts';
import {
  collectObservationAndViewReads,
  collectRawBehaviorFacts,
} from './middle/behavior-facts.ts';
import {
  collectReachedBehaviorFacts,
  collectUndrawnInputs,
  selectBodyCapabilities,
} from './middle/body-selection.ts';
import { affectedObservers, buttonCommit, type ObserverPlan } from './middle/body-facts.ts';
import {
  analyzeBodyStyleRules,
  collectInlinedPureBehaviors,
  type StyleRulePlan,
} from './middle/style-rules.ts';
import { styleVariables, type StyleVariable } from './style-variables.ts';
import { HOST_UNEXPRESSED } from './diagnostic-catalog.ts';
import { textChoices } from './semantic/text-choices.ts';
import {
  ComponentIRDiagnostic,
  reject,
  validateComponent,
  type EmitWarningOptions,
} from './targets/validate.ts';

export { TARGET_DESCRIPTIONS } from './target-description.ts';
export type { ObserverPlan };
export type { TargetDescription } from './target-description.ts';
export type {
  StyleExclusiveBranch,
  StylePlanNode,
  StyleRulePlan,
  StyleSwitchTable,
} from './middle/style-rules.ts';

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
  replies: ReadonlySet<string>;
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
  /** The own press input, and the first descendant the body draws, that take a press before the
   * label would. */
  readonly ownPress?: SourceSpan;
  readonly nestedPress?: SourceSpan;
  /** The two roles of a family that pair without a reference. */
  readonly pair?: NonNullable<NonNullable<CapabilityUse<'control-label'>['meta']>['pair']>;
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
  const pressed = (node: ViewNode) =>
    node.kind === 'element' &&
    (Boolean(node.activate) || node.tag === 'button' || node.tag === 'native-control');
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
    nestedPress: nodes.find((node) => node !== root && pressed(node))?.source,
    ...(cap.meta?.pair && { pair: cap.meta.pair }),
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
  /** Target-independent compiled style-rule plan for the root view, when present. */
  styleRulePlan?: StyleRulePlan;
  /** Nullary pure behaviors whose single-return expression inlines directly at call sites. */
  inlinedPureBehaviors: ReadonlySet<string>;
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
  /** What the module asks parts to do, by family and then by role. */
  partCommands: ReadonlyMap<string, ReadonlyMap<string, PartCommands>>;
  /** Per body, the number states its root publishes because a style reads them. */
  styleVariables: ReadonlyMap<string, readonly StyleVariable[]>;
}

/** What a module asks the parts of one role to do. */
export interface PartCommands {
  readonly actions: ReadonlySet<string>;
  readonly focusSelf: boolean;
}

/** The commands of a module, by family and then by role. */
function partCommands(
  ir: ComponentIR,
  types: ReadonlyMap<Expr, ValueType>
): Map<string, Map<string, PartCommands>> {
  const families = new Map<string, Map<string, { actions: Set<string>; focusSelf: boolean }>>();
  for (const body of componentBodies(ir))
    for (const fn of body.behaviors)
      walkStmts(fn.body, (stmt) => {
        if (stmt.kind !== 'commit') return;
        for (const effect of stmt.effects) {
          if (effect.kind !== 'call' || effect.effect !== 'cap' || effect.cap !== 'anatomy')
            continue;
          const [part, action] = effect.args;
          const data = lookupDataType(ir.types, types.get(part!)!);
          if (data?.kind !== 'part') continue;
          const roles = families.get(data.family) ?? new Map();
          families.set(data.family, roles);
          const role = roles.get(data.role) ?? { actions: new Set(), focusSelf: false };
          roles.set(data.role, role);
          if (effect.op === 'focusSelf') role.focusSelf = true;
          else if (action?.kind === 'lit' && action.value.kind === 'text')
            role.actions.add(action.value.value);
        }
      });
  return families;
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
      if (cap.kind === 'control-label') {
        const pair = cap.meta?.pair;
        read(pair?.family, pair?.labelRole);
      } else if (cap.kind === 'scroll') {
        const { family, scrollbarRole, thumbRole } = cap.meta?.chrome ?? {};
        for (const role of [scrollbarRole, thumbRole]) read(family, role);
      } else if (cap.kind === 'anatomy')
        for (const sub of cap.meta?.subscriptions ?? []) read(cap.meta?.family, sub.role);
      else if (cap.kind === 'overlay' || cap.kind === 'axis' || cap.kind === 'contextMenuInput') {
        const { family, ...regions } = cap.meta?.regions ?? {};
        for (const role of Object.values(regions)) read(family, role);
      } else if (cap.kind === 'accessible') {
        for (const { target } of cap.meta?.relations ?? [])
          if (typeof target === 'object' && 'kind' in target) read(target.family, target.role);
        for (const group of cap.meta?.relationGroups ?? []) read(group.family, group.role);
      }
    }
    for (const facts of bodies.get(body.id)!.behaviors.values())
      for (const { cap, op, args } of facts.capOpSites) {
        if (cap !== 'anatomy') continue;
        const family = text(args[0]);
        if (op === 'partsOf' || op === 'descendantsOf') read(family, text(args[1]));
        else if (op === 'indexOfSelf' || op === 'idOfSelf') {
          const claim = own(family);
          if (claim && 'role' in claim) read(family, claim.role);
        } else if (op === 'tableValidity') {
          for (const role of ['root', 'caption', 'row', 'headerCell', 'cell']) read(family, role);
        } else if (op === 'tableCell') {
          read(family, text(args[1]));
          read(family, text(args[2]));
          if (args.length === 8) read(family, text(args[7]));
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
  const seen = new Set<string>();
  /** What the behavior reads of the record in its parameter at `index`. */
  const follow = (id: string, index: number): void => {
    const behavior = body.behaviors.find((candidate) => candidate.binding.id === id);
    const param = behavior?.params[index]?.id;
    // Parameters of two behaviors may have one id.
    const place = `${id} ${index}`;
    if (!param || seen.has(place)) return;
    seen.add(place);
    const visit = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const { kind, id, field, value, fn, args } = node as Partial<Record<string, unknown>>;
      if (
        kind === 'field' &&
        (value as Expr).kind === 'ref' &&
        (value as { id: string }).id === param
      )
        read.add(field as string);
      // The record leaves the behavior whole.
      else if (kind === 'ref' && id === param)
        for (const name of Object.keys(inputFields(event) ?? {})) read.add(name);
      else if (kind === 'call' && body.behaviors.some(({ binding }) => binding.id === fn))
        (args as readonly Expr[]).forEach((arg, at) =>
          arg.kind === 'ref' && arg.id === param ? follow(fn as string, at) : visit(arg)
        );
      else Object.values(node).forEach(visit);
    };
    visit(behavior!.body);
  };
  follow(fn, 0);
  if (response) follow(response.when, 0);
  return read;
}

export { expandActionHelpers } from './segments.ts';

/** Normalize controlled prop modes and lower dynamic controlled local state initializers. */
export function lowerControlledInputs(ir: ComponentIR): ComponentIR {
  if (!ir.controlled?.length && !ir.components.some((body) => body.controlled?.length)) return ir;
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
    const allocate = allocateBindingId(body);
    const fields = [...body.fields],
      behaviors = [...body.behaviors];
    for (const pair of dynamic) {
      const idx = fields.findIndex((field) => field.binding.id === pair.local);
      if (idx < 0) continue;
      const field = fields[idx]!;
      const origInit = behaviors.find((fn) => fn.binding.id === field.init);
      const initId = allocate(`${pair.prop}:initialize`);
      const accepted = {
        ...field.binding,
        id: allocate(`${initId}:accepted`),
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
    if (
      ops.includes('anatomy.call') ||
      ops.includes('anatomy.request') ||
      ops.includes('anatomy.focusSelf') ||
      ops.includes('positioning.targetAlignment')
    )
      actions.set(id, 'calls');
    else if (ops.some((op) => /^(anatomy|focusRoving)\./.test(op))) actions.set(id, 'reads');
  }
  return actions;
}

function childIds(body: ComponentBody): string[] {
  const result: string[] = [];
  for (const node of viewNodes(body.view)) if (node.kind === 'child') result.push(node.component);
  return result;
}

function selectBody(
  body: ComponentBody,
  description: TargetDescription,
  hasChildren: boolean,
  forwardsWindow: boolean,
  expressionTypes: ReadonlyMap<Expr, ValueType>
): BodyAnalysis {
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const { realizations, reservedProps, needsCapabilityRecord } = selectBodyCapabilities(
    body,
    description,
    byId,
    forwardsWindow
  );
  const rawMap = collectRawBehaviorFacts(body, description);
  const controlled = dynamicPairs(body);
  const { obsList, dynamicProps, observers, observedFields, renderReads, viewReads } =
    collectObservationAndViewReads(body, rawMap, controlled);
  const { reachedBehaviors, behaviors, writtenFields, emittedSignals } =
    collectReachedBehaviorFacts(
      { body, description, byId, rawMap, observedFields, controlled, obsList, hasChildren },
      planTask
    );
  const undrawnInputs = collectUndrawnInputs(body, rawMap, writtenFields, byId);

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
    ...(body.mounted ?? []),
    ...(body.updated ?? []),
    ...(body.unmounted ?? []),
    ...(body.beforeDispose ?? []),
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
    !body.mounted?.length &&
    !body.updated?.length &&
    !body.unmounted?.length &&
    !body.beforeDispose?.length &&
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

  const styleRulePlan = analyzeBodyStyleRules(body, byId, expressionTypes);
  const inlinedPureBehaviors = collectInlinedPureBehaviors(body, reachedBehaviors, styleRulePlan);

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
    ...(styleRulePlan ? { styleRulePlan } : {}),
    inlinedPureBehaviors,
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

const standardPrototypes = () =>
  hasSameOwnKeys(Reflect.ownKeys(Object.prototype), standardObjectProtoKeys) &&
  hasSameOwnKeys(Reflect.ownKeys(Array.prototype), standardArrayProtoKeys);

type DataShape = {
  prototype: object | null;
  array: boolean;
  keys: readonly string[];
  flags: readonly number[];
  values: readonly unknown[];
};

type InputShape = ReadonlyMap<object, DataShape>;

function descriptorFlags(d: PropertyDescriptor): number {
  return (d.enumerable ? 1 : 0) | (d.writable ? 2 : 0) | (d.configurable ? 4 : 0);
}

/** Record each plain data node once, without sorting or serializing its descendants. */
function inputShape(ir: ComponentIR): InputShape | undefined {
  const shapes = new Map<object, DataShape>();
  const active = new Set<object>();
  let remaining = MAX_CONTENT_KEY_NODES;
  const visit = (value: unknown, depth: number): boolean => {
    if (depth > MAX_CONTENT_KEY_DEPTH || --remaining < 0) return false;
    if (value === null || typeof value !== 'object')
      return typeof value !== 'function' && typeof value !== 'symbol';
    if (shapes.has(value)) return true;
    if (active.has(value)) return false;
    const array = Array.isArray(value);
    const prototype = Object.getPrototypeOf(value);
    if (
      array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null
    )
      return false;
    const keys = Reflect.ownKeys(value);
    if (keys.length > remaining) return false;
    const flags: number[] = [];
    const values: unknown[] = [];
    active.add(value);
    for (const key of keys) {
      if (typeof key !== 'string') return false;
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (!d || !Object.hasOwn(d, 'value')) return false;
      if (array && key === 'length' && d.value > MAX_CONTENT_KEY_NODES) return false;
      if (!visit(d.value, depth + 1)) return false;
      flags.push(descriptorFlags(d));
      values.push(d.value);
    }
    active.delete(value);
    shapes.set(value, { prototype, array, keys: keys as string[], flags, values });
    return true;
  };
  return visit(ir, 0) ? shapes : undefined;
}

// An exhausted comparison is inconclusive. Never report it as an authored mutation.
function matchesInput(shapes: InputShape): 'same' | 'equal' | false | undefined {
  let same = true;
  // Capture counts the root once and then one visit per own property.
  let remaining = MAX_CONTENT_KEY_NODES - 1;
  const matches = (original: object, current: object, depth: number): boolean | undefined => {
    const { prototype, array, keys, flags, values } = shapes.get(original)!;
    remaining -= keys.length;
    if (depth > MAX_CONTENT_KEY_DEPTH || remaining < 0) return undefined;
    if (
      Array.isArray(current) !== array ||
      Object.getPrototypeOf(current) !== prototype ||
      // The descriptor loop checks every recorded own key. Count any extras,
      // including symbols, without making insertion order significant.
      Reflect.ownKeys(current).length !== keys.length
    )
      return false;
    for (let i = 0; i < keys.length; i++) {
      const d = Object.getOwnPropertyDescriptor(current, keys[i]);
      if (!d || !Object.hasOwn(d, 'value') || descriptorFlags(d) !== flags[i]) return false;
      const before = values[i];
      if (Object.is(before, d.value)) continue;
      if (
        before === null ||
        typeof before !== 'object' ||
        d.value === null ||
        typeof d.value !== 'object'
      )
        return false;
      const nested = matches(before, d.value, depth + 1);
      if (!nested) return nested;
      same = false;
    }
    return true;
  };
  // Rewrites may retain a view even after an equal replacement. Check the retained graph too.
  for (const original of shapes.keys()) {
    const match = matches(original, original, 0);
    if (!match) return match;
  }
  return same ? 'same' : 'equal';
}

interface CachedAnalysis {
  readonly shape: InputShape;
  readonly unit: LoweredUnit;
}

/** The number that a behavior of `body` always returns, if it is one. */
function constantNumber(body: ComponentBody, id: string): number | undefined {
  const [only, ...more] = body.behaviors.find((fn) => fn.binding.id === id)?.body ?? [];
  if (more.length || only?.kind !== 'return' || only.value?.kind !== 'lit') return undefined;
  const { value } = only.value;
  return value.kind === 'number' ? bitsToNumber(value.bits) : undefined;
}

const analyzedUnits = new WeakMap<ComponentIR, Map<ProtoTarget, CachedAnalysis>>();

/**
 * Drop what the target never uses, before the analysis finds what the component reads. An immediate
 * presence ends at once on every target, so nothing reads its duration. A fact that the target lists
 * as unexpressed gives a warning.
 */
function dropUnusedFacts(
  authored: ComponentIR,
  { name: target, realizations }: TargetDescription,
  warnings: ComponentIRDiagnostic[]
): ComponentIR {
  const ir = materializeBodyDeclarations(authored);
  let changed = false;
  const trim = <T extends ComponentBody>(body: T): T => {
    const warn = (fact: string, reason: string, source: SourceSpan) => {
      const detail = `${target} compiles this part without its ${fact}. ${reason}`;
      const { file, start, end } = source;
      const span = Object.freeze({ file, start, end });
      const diagnostic = new ComponentIRDiagnostic(
        HOST_UNEXPRESSED.code,
        span,
        detail,
        Object.freeze([body.id])
      );
      warnings.push(Object.freeze(diagnostic));
    };
    const focus = realizations.focus;
    const reason = focus.role === 'unsupported' ? undefined : focus.unexpressedPreventScroll;
    if (reason && body.capabilities.some((cap) => cap.kind === 'focus')) {
      for (const fn of body.behaviors)
        walkStmts(fn.body, (stmt) => {
          if (
            stmt.kind !== 'call' ||
            stmt.effect !== 'cap' ||
            stmt.cap !== 'focus' ||
            stmt.op !== 'focusSelf'
          )
            return;
          // Validation has checked this static options object. Keep the focus request.
          const options = stmt.args[0];
          if (
            options?.kind === 'lit' &&
            options.value.kind === 'text' &&
            JSON.parse(options.value.value).preventScroll === true
          )
            warn('focusSelf preventScroll', reason, stmt.source);
        });
    }
    const takesPlain = focus.role !== 'unsupported' && focus.plainRequests;
    const { positioning } = realizations;
    const unaligned =
      'unexpressedAlignment' in positioning ? positioning.unexpressedAlignment : undefined;
    let requests = 0;
    const plainRequests = (stmts: readonly Stmt[]): Stmt[] =>
      stmts.map((stmt): Stmt => {
        if (stmt.kind === 'if')
          return { ...stmt, then: plainRequests(stmt.then), else: plainRequests(stmt.else) };
        if (stmt.kind === 'match')
          return {
            ...stmt,
            cases: stmt.cases.map((arm) => ({ ...arm, body: plainRequests(arm.body) })),
          };
        if (stmt.kind !== 'call') return stmt;
        if (unaligned && stmt.cap === 'positioning' && stmt.args.length) {
          requests++;
          // The host answers without a look at what should line up.
          return { ...stmt, args: [{ kind: 'lit', value: { kind: 'bool', value: true } }] };
        }
        // A request to another part names that part first.
        const first = stmt.cap === 'anatomy' ? 1 : 0;
        if (!takesPlain || stmt.op !== 'focusSelf') return stmt;
        const options = stmt.args[first];
        if (!options || options.kind === 'lit') return stmt;
        requests++;
        if (reason) warn('focusSelf preventScroll', reason, stmt.source);
        return { ...stmt, args: stmt.args.slice(0, first) };
      });
    const behaviors =
      takesPlain || unaligned
        ? body.behaviors.map((fn) => ({ ...fn, body: plainRequests(fn.body) }))
        : body.behaviors;
    // Several rules can ask for the same glass. One warning per part says it.
    const told = new Set<string>();
    const warnGlass = (fact: string, reason: string, source: SourceSpan) => {
      if (!told.has(fact)) warn(fact, reason, source);
      told.add(fact);
    };
    const drawn = body.capabilities.flatMap((cap): readonly CapabilityUse[] => {
      if (cap.kind !== 'material-rule') return [cap];
      const binding = realizations[cap.kind];
      const missing = 'unexpressedGlass' in binding ? binding.unexpressedGlass : undefined;
      const candidate = cap.meta?.candidate;
      if (!missing || candidate?.intent !== 'liquid-glass') return [cap];
      if (candidate.variant === 'lens' && missing.lens) {
        warnGlass('lens glass', missing.lens, cap.source);
        return [];
      }
      const rest = { ...candidate };
      for (const fact of ['fade', 'labels'] as const) {
        if (!candidate[fact] || !missing[fact]) continue;
        warnGlass(`glass ${fact}`, missing[fact], cap.source);
        delete rest[fact];
      }
      return [{ ...cap, meta: { ...cap.meta, candidate: rest } }];
    });
    // A slot that no glass is left for shows its fill, as without a slot.
    const bare =
      drawn.length < body.capabilities.length &&
      !drawn.some(({ kind }) => kind === 'material-rule');
    const known = bare ? drawn.filter(({ kind }) => kind !== 'material') : drawn;
    const capabilities = known.map((cap): CapabilityUse => {
      if (cap.kind === 'presence' && cap.mode === 'immediate') {
        const inputs = cap.inputs.filter((input) => input.name !== 'duration');
        return inputs.length === cap.inputs.length ? cap : { ...cap, inputs };
      }
      if (unaligned && cap.kind === 'positioning' && cap.meta?.targetAlignment)
        warn('target alignment', unaligned, cap.source);
      const binding = realizations[cap.kind];
      if (!('unexpressed' in binding)) return cap;
      if (cap.kind !== 'accessible') {
        const facts = binding.unexpressed?.filter(({ role }) => role === undefined) ?? [];
        if (!facts.length) return cap;
        const inputs = cap.inputs.filter(({ name, fn, source }) => {
          const fact = facts.find((fact) => 'input' in fact && fact.input === name);
          if (!fact) return true;
          const neutral = 'neutral' in fact ? fact.neutral : undefined;
          if (neutral === undefined || constantNumber(body, fn) !== neutral)
            warn(name, fact.reason, source);
          return false;
        });
        return inputs.length === cap.inputs.length ? cap : { ...cap, inputs };
      }
      const facts =
        binding.unexpressed?.filter(
          ({ role, withPart }) =>
            (role === undefined || role === cap.meta?.role) &&
            (!withPart || !!cap.meta?.parts?.length)
        ) ?? [];
      const relations = cap.meta?.relations ?? [];
      let sourceInputs = cap.inputs;
      const roleInput = sourceInputs.find((input) => input.name === 'role');
      if (roleInput) {
        const choices = textChoices(ir.types, body)(roleInput.fn);
        const nonEmpty = choices ? [...choices].filter(namesRole) : [];
        const supported = binding.metadataValues?.role;
        const missing =
          supported === undefined ? [] : nonEmpty.filter((value) => !supported.includes(value));
        if (
          nonEmpty.length > 0 &&
          missing.length === nonEmpty.length &&
          missing.every((value) => binding.unexpressedRoles?.[value])
        ) {
          for (const value of new Set(missing))
            warn(`accessible ${value} role`, binding.unexpressedRoles![value]!, roleInput.source);
          sourceInputs = sourceInputs.filter((input) => input !== roleInput);
        }
      }
      const inputs = sourceInputs.filter(({ name, source }) => {
        const fact = facts.find((fact) => 'input' in fact && fact.input === name);
        if (fact) warn(`accessible ${name}`, fact.reason, source);
        return !fact;
      });
      const kept = relations.filter(({ key, target }) => {
        const fact = facts.find((fact) => 'relation' in fact && fact.relation === key);
        const related = typeof target === 'object' && 'kind' in target ? target.key : target;
        const reader =
          typeof related === 'object' &&
          body.behaviors.find((fn) => fn.binding.id === related.fn)?.binding.source;
        if (fact) warn(`accessible ${key}`, fact.reason, reader || cap.source);
        return !fact;
      });
      const authorId = cap.meta?.id;
      const unavailableId = facts.find((fact) => 'input' in fact && fact.input === 'id');
      const dropId = authorId !== undefined && unavailableId;
      if (dropId) warn('accessible id', dropId.reason, cap.source);
      const roleName = cap.meta?.role;
      const roleReason = roleName ? binding.unexpressedRoles?.[roleName] : undefined;
      if (roleReason) warn(`accessible ${roleName} role`, roleReason, cap.source);
      if (
        inputs.length === cap.inputs.length &&
        kept.length === relations.length &&
        !roleReason &&
        !dropId
      )
        return cap;
      const meta: NonNullable<typeof cap.meta> = {};
      if (authorId !== undefined && !dropId) meta.id = authorId;
      if (roleName !== undefined && !roleReason) meta.role = roleName;
      if (cap.meta?.nameFromContent !== undefined) meta.nameFromContent = cap.meta.nameFromContent;
      if (cap.meta?.parts !== undefined) meta.parts = cap.meta.parts;
      if (cap.meta?.relationGroups !== undefined) meta.relationGroups = cap.meta.relationGroups;
      if (kept.length) meta.relations = kept;
      return { ...cap, inputs, meta };
    });
    if (
      !requests &&
      capabilities.length === body.capabilities.length &&
      capabilities.every((cap, index) => cap === body.capabilities[index])
    )
      return body;
    changed = true;
    return { ...body, behaviors: requests ? behaviors : body.behaviors, capabilities };
  };
  const trimmed = { ...trim(ir), components: ir.components.map(trim) };
  return changed ? trimmed : ir;
}

interface LoweringContext {
  readonly description: TargetDescription;
  readonly bodies: Map<string, BodyAnalysis>;
}

/** Target-independent lowering through segment realization, shared across targets. */
const lowerToSegments = planComponentPasses<null>([
  {
    id: 'domains',
    requires: ['semantic'],
    produces: 'domains',
    run: ({ ir }) => foldConstantHelpers(lowerDomains(ir)),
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
    run: ({ ir, expressionTypes }) =>
      foldConstantArguments(expandActionHelpers(ir, expressionTypes)),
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
]);

const hostSelectionTrace: PassTrace = Object.freeze({
  id: 'host-selection',
  requires: Object.freeze(['segments' as const]),
  produces: 'host-analysis',
});
const loweringPasses = Object.freeze([...lowerToSegments.trace, hostSelectionTrace]);

function selectHost(
  ir: ComponentIR,
  expressionTypes: ReadonlyMap<Expr, ValueType>,
  { description, bodies }: LoweringContext
): ComponentIR {
  const all = componentBodies(ir);
  const children = new Map<string, string[]>();
  const windows = new Set<string>();
  for (const body of all) {
    if (
      (body.mounted?.length || body.updated?.length || body.beforeDispose?.length) &&
      body.view.kind === 'slot' &&
      !description.hostRoot
    )
      reject(
        'host-lowering',
        body.view.source ?? body.source,
        `The ${description.name} target cannot confirm a mounted action without a physical root.`,
        [body.id]
      );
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
      windows.has(body.id),
      expressionTypes
    );
    bodies.set(body.id, analysis);
    if (!body.tasks.length) return body;
    const tasks = body.tasks.filter((task) => analysis.reachedBehaviors.has(task.fn));
    return tasks.length === body.tasks.length ? body : { ...body, tasks };
  };
  return { ...select(ir), components: ir.components.map(select) };
}

interface CachedPreHost {
  readonly shape: InputShape;
  readonly checked: CheckedComponent;
}

// Cross-target lowering shares the target-independent passes when a target keeps
// the authored IR unchanged. Shape checks detect in-place edits before reuse.
const preHostUnits = new WeakMap<ComponentIR, CachedPreHost>();

/** Analyze `ir` for `target`. Every emitter passes its `onWarning` here. */
export function analyzeComponent(
  ir: ComponentIR,
  target: ProtoTarget = 'react',
  onWarning: EmitWarningOptions['onWarning'] = (warning) => {
    throw warning;
  }
): LoweredUnit {
  const unit = lowerUnit(ir, target);
  if (!unit.warnings.length) return unit;
  const cached = analyzedUnits.get(ir)?.get(target);
  for (const warning of unit.warnings) onWarning(warning);
  const match = cached && standardPrototypes() && matchesInput(cached.shape);
  if (match) return unit;
  if (match === undefined) {
    // Non-data and oversized inputs can still be valid. Recheck them without calling
    // user code twice or emitting a result with new, undisclosed warnings.
    const checked = lowerUnit(ir, target);
    if (
      checked.warnings.length === unit.warnings.length &&
      checked.warnings.every((next, index) => {
        const prior = unit.warnings[index]!;
        return (
          next.code === prior.code &&
          next.message === prior.message &&
          hasSameOwnKeys(next.bindings, prior.bindings)
        );
      })
    )
      return checked;
  }
  reject('ir-shape', ir.source, 'The component changed during warning delivery.', [ir.id]);
}

function lowerUnit(ir: ComponentIR, target: ProtoTarget): LoweredUnit {
  // Validate before cache lookup, matching the initial plan boundary, so invalid IR
  // (including prototype-visible, BigInt, and cyclic mutations) reaches its located diagnostic.
  validateComponent(ir);
  const description = TARGET_DESCRIPTIONS[target];
  const missingValidity = anatomyTableGap(description, 'tableValidity');
  const accessibleBinding = description.realizations.accessible;
  const missingGroups =
    accessibleBinding.role === 'unsupported' ||
    (accessibleBinding.metadata !== undefined &&
      !accessibleBinding.metadata.includes('relationGroups'));
  // These facts are indivisible. Refuse them before host trimming can drop
  // related inputs or individual relations and silently change the result.
  if (missingValidity || missingGroups) {
    for (const body of componentBodies(ir)) {
      if (missingValidity)
        for (const fn of body.behaviors)
          walkStmts(fn.body, (stmt) => {
            for (const value of stmtExprs(stmt))
              walkExpr(value, (expr) => {
                if (expr.kind === 'capOp' && expr.cap === 'anatomy' && expr.op === 'tableValidity')
                  reject(
                    'host-lowering',
                    expr.source,
                    target + ': Table domain validity is not supported.',
                    [body.id],
                    'backend-missing',
                    missingValidity
                  );
              });
          });
      const accessible = capabilityOf(body.capabilities, 'accessible');
      if (missingGroups && accessible?.meta?.relationGroups?.length)
        reject(
          'host-lowering',
          accessible.source,
          `${target}: ordered accessible part relationship groups are not supported.`,
          [body.id],
          'backend-missing',
          {
            criterion: ['capability-lowering'],
            capabilityKey: 'accessible.partGroup',
            trackingRef: 'github:Proto-UI/Proto-UI#3899',
          }
        );
    }
  }
  let units = analyzedUnits.get(ir);
  let shape: InputShape | undefined;
  if (standardPrototypes()) {
    const cached = units?.get(target);
    const prior = cached ?? units?.values().next().value;
    const match = prior && matchesInput(prior.shape);
    if (cached && match) return cached.unit;
    // Equivalent replacements may reuse an existing target, but a new lowering can
    // retain the replacement itself. Only share snapshots for the same object graph.
    shape = match === 'same' ? prior!.shape : inputShape(ir);
  }
  const bodies = new Map<string, BodyAnalysis>();
  const warnings: ComponentIRDiagnostic[] = [];
  const trimmed = dropUnusedFacts(ir, description, warnings);
  const cachedPreHost =
    shape && trimmed === ir && standardPrototypes() ? preHostUnits.get(ir) : undefined;
  let checked: CheckedComponent;
  // The lowering keeps objects of its input, so an equal copy must not reuse it.
  if (cachedPreHost && matchesInput(cachedPreHost.shape) === 'same')
    checked = cachedPreHost.checked;
  else {
    checked = lowerToSegments(trimmed, null);
    if (shape && trimmed === ir) preHostUnits.set(ir, { shape, checked });
  }
  const selected = selectHost(checked.ir, checked.expressionTypes, { description, bodies });
  const expressionTypes = new Map<Expr, ValueType>();
  const reachedExterns = validateComponent(selected, {
    expanded: true,
    realized: true,
    expressionTypes,
  });
  const result = {
    ir: selected,
    expressionTypes,
    reachedExterns,
    passes: loweringPasses,
  };
  const unit = {
    ...result,
    target,
    description,
    warnings: Object.freeze(warnings),
    bodies,
    contextRequirements: contextRequirements(result.ir),
    readRoles: readRoles(result.ir, bodies),
    partCommands: partCommands(result.ir, result.expressionTypes),
    styleVariables: styleVariables(result.ir),
  };
  if (shape) {
    if (!units) {
      units = new Map();
      analyzedUnits.set(ir, units);
    }
    units.set(target, { shape, unit: Object.freeze(unit) });
  } else analyzedUnits.delete(ir);
  return unit;
}
