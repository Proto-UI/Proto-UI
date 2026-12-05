import type { ComponentIR, Value } from '../targets/component-ir.ts';
import { validateComponent, type ReachedExtern } from '../targets/validate.ts';
import { analyzeComponent, type BodyFacts } from './analyze.ts';
import { lowerControlledInputs, planObservers, type ObserverPlan } from './observers.ts';
import { observedFields, publicationCells } from './cells.ts';
import { dropUnreachedBehaviors, inlineExpressionCalls, simplifyControlFlow } from './normalize.ts';
import { analyzeReentry, hostReadEntries, type ReentryFacts } from './reentry.ts';
import { resolveSegment, type EffectOperands, type SegmentResolution } from './segments.ts';
import { inlineExpression, structureBehavior, type StructuredBody } from './structure.ts';
import type { TargetDescription } from './target.ts';
import { bodies, segmentEntries } from './walk.ts';

/** A target-independent rewrite of the semantic IR. It returns its input when
 * it changes nothing, and its output is valid semantic IR. */
export interface IrPass {
  readonly name: string;
  readonly run: (ir: ComponentIR) => ComponentIR;
}

/** Order matters: inlining exposes straight-line code to simplification, and
 * both leave behaviors that nothing reaches any more. */
export const NORMALIZATION: readonly IrPass[] = [
  { name: 'inline-expression-calls', run: inlineExpressionCalls },
  { name: 'simplify-control-flow', run: simplifyControlFlow },
  { name: 'drop-unreached-behaviors', run: dropUnreachedBehaviors },
];

/** What a printer needs to know about one behavior beyond its CFG. */
export interface BehaviorRealization {
  /** Present when control nests; absent for suspending or non-nesting bodies. */
  readonly structured?: StructuredBody;
  /** Present when the behavior is one small expression to print at its uses. */
  readonly inline?: Value;
}

export interface Lowered {
  readonly target: TargetDescription<string>;
  /** The normalized semantic IR. Every printer can consume it. */
  readonly ir: ComponentIR;
  /** Externs reached by the authored source, with their original call paths. */
  readonly reached: readonly ReachedExtern[];
  /** Reachability with read, write and effect sets of that IR, by component body ID. */
  readonly facts: ReadonlyMap<string, BodyFacts>;
  /** Realization forms by component body ID, then by behavior ID. */
  readonly behaviors: ReadonlyMap<string, ReadonlyMap<string, BehaviorRealization>>;
  /** With `resolved-segments`: every action entry by component body ID, then by
   * behavior ID, resolved or blocked with its reason. */
  readonly segments: ReadonlyMap<string, ReadonlyMap<string, SegmentResolution>>;
  readonly observers: ReadonlyMap<string, ObserverPlan>;
  readonly reentry: ReadonlyMap<string, ReentryFacts>;
  /** For a target that notifies inside a write: the publication cells of each
   * component body, by body ID. Another target has none. */
  readonly cells: ReadonlyMap<string, readonly (readonly string[])[]>;
  /** Names of the passes that changed the IR, in order. */
  readonly applied: readonly string[];
}

/** A realization form beyond the normalized IR. A printer names the forms it
 * consumes, and the middle end derives no other. */
export type RealizationForm = 'structured-bodies' | 'inline-expressions' | 'resolved-segments';

export interface LowerOptions {
  /** Run no pass. Differential tests compare this lowering with the optimized one. */
  readonly reference?: boolean;
  readonly forms?: readonly RealizationForm[];
}

/**
 * Run the middle end for one target. The input is validated as authored, so a
 * rejected source reports the same diagnostic it always did. The IR is validated
 * again after every pass that changed it; a failure there is a compiler defect.
 */
export function lower(
  ir: ComponentIR,
  target: TargetDescription<string>,
  options: LowerOptions = {}
): Lowered {
  const reached = validateComponent(ir);
  const controlled = lowerControlledInputs(ir);
  if (controlled !== ir) validateComponent(controlled);
  ir = controlled;
  if (options.reference) {
    const none = new Map<string, never>();
    const facts = analyzeComponent(ir);
    return {
      target,
      ir,
      reached,
      facts,
      observers: new Map(
        bodies(ir).map((body) => [body.id, planObservers(body, facts.get(body.id)!)])
      ),
      behaviors: none,
      segments: none,
      reentry: none,
      cells: none,
      applied: [],
    };
  }
  const forms = new Set(options.forms);
  let current = ir;
  const applied: string[] = [];
  for (const pass of NORMALIZATION) {
    const next = pass.run(current);
    if (next === current) continue;
    try {
      validateComponent(next);
    } catch (cause) {
      throw new Error(`Middle-end pass ${pass.name} produced invalid IR.`, { cause });
    }
    current = next;
    applied.push(pass.name);
  }
  const analysis = analyzeComponent(current);
  const behaviors = new Map<string, Map<string, BehaviorRealization>>();
  const segments = new Map<string, Map<string, SegmentResolution>>();
  const observers = new Map<string, ObserverPlan>();
  const reentry = new Map<string, ReentryFacts>();
  const cells = new Map<string, readonly (readonly string[])[]>();
  const structures = forms.size > 0;
  // A watcher that runs inside a write can read a projection between two writes.
  const synchronous = target.framework.notification === 'synchronous';
  for (const body of bodies(current)) {
    const known = analysis.get(body.id)!;
    const observation = planObservers(body, known);
    observers.set(body.id, observation);
    const synchronousProvider = target.framework.synchronousProviders && body.provides.length > 0;
    const observed = new Set(synchronous || synchronousProvider ? observedFields(body, known) : []);
    for (const dep of observation.fieldDependencies) observed.add(dep);
    if (synchronous) cells.set(body.id, publicationCells(body, known, observed));
    const facts = new Map<string, BehaviorRealization>();
    const structured = new Map<string, StructuredBody | undefined>();
    for (const fn of body.behaviors) {
      // An inline expression and a resolved segment are both read off the structured body.
      const nested = structures ? structureBehavior(fn) : undefined;
      structured.set(fn.binding.id, nested);
      const inline = forms.has('inline-expressions') ? inlineExpression(fn, nested) : undefined;
      facts.set(fn.binding.id, {
        ...(nested && forms.has('structured-bodies') && { structured: nested }),
        ...(inline && { inline }),
      });
    }
    behaviors.set(body.id, facts);
    if (!forms.has('resolved-segments')) continue;
    const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    const find = (id: string) => {
      const nested = structured.get(id);
      return nested && { fn: byId.get(id)!, body: nested };
    };
    const signals = new Map(body.signals.map((signal) => [signal.id, signal.type]));
    const operands: EffectOperands = {
      partParams: (id) => body.anatomy!.edges.find((edge) => edge.id === id)!.params,
      signal: (id) => signals.get(id)!,
      taskParams: (id) => byId.get(id)!.params,
    };
    const hostReads = hostReadEntries(body, known);
    const resolved = new Map<string, SegmentResolution>();
    for (const id of segmentEntries(body)) {
      const entry = find(id);
      resolved.set(
        id,
        entry
          ? resolveSegment(entry, find, observed, hostReads.has(id), operands)
          : {
              kind: 'blocked',
              reason: 'the entry keeps the block form',
              source: byId.get(id)!.binding.source,
            }
      );
    }
    segments.set(body.id, resolved);
    reentry.set(
      body.id,
      analyzeReentry(
        body,
        current.types,
        known,
        resolved,
        target.framework,
        hostReads,
        observation.fieldDependencies
      )
    );
  }
  return {
    target,
    ir: current,
    reached,
    facts: analysis,
    observers,
    behaviors,
    segments,
    reentry,
    cells,
    applied,
  };
}
