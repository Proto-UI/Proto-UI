import type { RawBehaviorFacts } from './behavior-facts.ts';
import type {
  CapabilityKind,
  CapabilityUse,
  ChangeObserver,
  ComponentBody,
  ControlledPair,
  Expr,
  Stmt,
} from '../ir.ts';
import type {
  CapabilityImplementation,
  ReservedHostProp,
  TargetDescription,
} from '../target-description.ts';
import { CAPABILITY_REGISTRY } from '../capabilities.ts';
import { capabilityOf, childExprs, rootBehaviorIds, walkStmts } from '../ir.ts';
import { reject } from '../targets/validate.ts';

type BehaviorEntry<TTask> = RawBehaviorFacts & {
  execution: {
    resolved: boolean;
    stageWrites: boolean;
    reenter: boolean;
    effects: boolean;
  };
  task?: TTask;
  hasEffects: boolean;
  readsInputs: boolean;
};

type ReachedBehaviorInput = {
  body: ComponentBody;
  description: TargetDescription;
  byId: ReadonlyMap<string, ComponentBody['behaviors'][number]>;
  rawMap: ReadonlyMap<string, RawBehaviorFacts>;
  observedFields: ReadonlySet<string>;
  controlled: readonly (ControlledPair & { local: string })[];
  obsList: readonly ChangeObserver[];
  hasChildren: boolean;
};

const ANATOMY_INPUT_OPS = new Set([
  'anatomy.partsOf',
  'anatomy.descendantsOf',
  'anatomy.parts',
  'anatomy.indexOfSelf',
  'anatomy.idOfSelf',
  'anatomy.tableCell',
  'anatomy.prevOfSelf',
  'anatomy.nextOfSelf',
  'anatomy.has',
  'anatomy.descendantsOf',
]);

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

export function selectBodyCapabilities(
  body: ComponentBody,
  description: TargetDescription,
  byId: ReadonlyMap<string, ComponentBody['behaviors'][number]>,
  forwardsWindow: boolean
) {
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
  if (body.view.kind === 'element' || body.view.kind === 'svg') {
    for (const name of description.rootProps ?? [])
      if (!reservedProps.includes(name)) reservedProps.push(name);
  }
  return { realizations, reservedProps, needsCapabilityRecord };
}

export function collectReachedBehaviorFacts<TTask>(
  input: ReachedBehaviorInput,
  planTask: (stmts: readonly Stmt[]) => TTask
) {
  const { body, description, byId, rawMap, observedFields, controlled, obsList, hasChildren } =
    input;
  const inputIds = new Set([
    ...body.props.map((prop) => prop.id),
    ...body.consumes.map((ctx) => ctx.binding.id),
  ]);
  const reachedBehaviors = new Set<string>();
  const reach = (id: string) => {
    if (id && rawMap.has(id)) reachedBehaviors.add(id);
  };
  rootBehaviorIds(body).forEach(reach);
  const behaviors = new Map<string, BehaviorEntry<TTask>>(),
    writtenFields = new Set<string>(),
    emittedSignals = new Set<string>();
  const mayReenter =
    hasChildren ||
    obsList.length > 0 ||
    body.provides.length > 0 ||
    body.tasks.length > 0 ||
    (body.mounted?.length ?? 0) > 0 ||
    (body.updated?.length ?? 0) > 0 ||
    (body.unmounted?.length ?? 0) > 0 ||
    (body.beforeDispose?.length ?? 0) > 0;
  // Set iteration visits newly reached behaviors once, in discovery order.
  for (const id of reachedBehaviors) {
    const raw = rawMap.get(id)!;
    raw.calls.forEach(reach);
    raw.replies.forEach(reach);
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
  return { reachedBehaviors, behaviors, writtenFields, emittedSignals };
}

export function collectUndrawnInputs(
  body: ComponentBody,
  rawMap: ReadonlyMap<string, RawBehaviorFacts>,
  writtenFields: ReadonlySet<string>,
  byId: ReadonlyMap<string, ComponentBody['behaviors'][number]>
) {
  if (!body.capabilities.length) return [];
  const drawnReads = new Set<string>();
  const visited = new Set<string>();
  const pending: string[] = [];
  const drawExpr = (expr: Expr): void => {
    if (expr.kind === 'state' || expr.kind === 'context') drawnReads.add(expr.id);
    else if (expr.kind === 'derived') pending.push(expr.id);
    else if (expr.kind === 'call') pending.push(expr.fn);
    if (expr.kind === 'cond') drawExpr(expr.test);
    else if (expr.kind === 'bin' && (expr.op === 'and' || expr.op === 'or')) drawExpr(expr.left);
    else childExprs(expr).forEach(drawExpr);
  };
  // Each body contributes its unconditional reads once, even when many paths reach it.
  // Call arguments still belong to their call site and are visited by drawExpr there.
  const drawBehavior = (root: string): void => {
    pending.push(root);
    while (pending.length) {
      const id = pending.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      for (const stmt of byId.get(id)?.body ?? []) {
        if ((stmt.kind === 'let' || stmt.kind === 'return') && stmt.value) drawExpr(stmt.value);
        if (stmt.kind !== 'let') break;
      }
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
    // A field write applies these at once, so only a Context change waits for a render.
    const immediate =
      use.kind === 'hitParticipation' || use.kind === 'focusEntry' || use.kind === 'motion';
    return use.inputs.flatMap(({ fn }) => {
      const waits = (id: string) =>
        !drawnReads.has(id) && (contexts.has(id) || (!immediate && writtenFields.has(id)));
      if (![...(rawMap.get(fn)?.reads ?? [])].some(waits)) return [];
      drawBehavior(fn);
      return [fn];
    });
  });
  return undrawnInputs;
}
