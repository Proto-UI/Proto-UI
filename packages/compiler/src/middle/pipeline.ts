import type { ComponentIR, Value } from '../targets/component-ir.ts';
import { validateComponent, type ReachedExtern } from '../targets/validate.ts';
import { analyzeComponent, type BodyFacts } from './analyze.ts';
import { dropUnreachedBehaviors, inlineExpressionCalls, simplifyControlFlow } from './normalize.ts';
import { inlineExpression, structureBehavior, type StructuredBody } from './structure.ts';
import type { TargetDescription } from './target.ts';
import { bodies } from './walk.ts';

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
  readonly target: TargetDescription;
  /** The normalized semantic IR. Every printer can consume it. */
  readonly ir: ComponentIR;
  /** Externs reached by the authored source, with their original call paths. */
  readonly reached: readonly ReachedExtern[];
  /** Reachability with read, write and effect sets of that IR, by component body ID. */
  readonly facts: ReadonlyMap<string, BodyFacts>;
  /** Realization forms by component body ID, then by behavior ID. */
  readonly behaviors: ReadonlyMap<string, ReadonlyMap<string, BehaviorRealization>>;
  /** Names of the passes that changed the IR, in order. */
  readonly applied: readonly string[];
}

/** A realization form beyond the normalized IR. A printer names the forms it
 * consumes, and the middle end derives no other. */
export type RealizationForm = 'structured-bodies' | 'inline-expressions';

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
  target: TargetDescription,
  options: LowerOptions = {}
): Lowered {
  const reached = validateComponent(ir);
  if (options.reference) {
    return { target, ir, reached, facts: analyzeComponent(ir), behaviors: new Map(), applied: [] };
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
  const behaviors = new Map<string, Map<string, BehaviorRealization>>();
  for (const body of bodies(current)) {
    const facts = new Map<string, BehaviorRealization>();
    for (const fn of body.behaviors) {
      // An inline expression is read off the structured body.
      const structured =
        forms.has('structured-bodies') || forms.has('inline-expressions')
          ? structureBehavior(fn)
          : undefined;
      const inline = forms.has('inline-expressions') ? inlineExpression(fn, structured) : undefined;
      facts.set(fn.binding.id, {
        ...(structured && forms.has('structured-bodies') && { structured }),
        ...(inline && { inline }),
      });
    }
    behaviors.set(body.id, facts);
  }
  return { target, ir: current, reached, facts: analyzeComponent(current), behaviors, applied };
}
