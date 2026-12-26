/** Checked component rewrites. Plans are validated before the first pass can change an IR. */
import type { ComponentIR, Expr, ValueType } from './ir.ts';
import { validateComponent, type ReachedExtern } from './targets/validate.ts';

type LoweringFact =
  | 'semantic'
  | 'domains'
  | 'occurrences'
  | 'expanded'
  | 'controlled'
  | 'segments'
  | 'host-analysis';

export interface CheckedComponent {
  readonly ir: ComponentIR;
  readonly expressionTypes: ReadonlyMap<Expr, ValueType>;
  readonly reachedExterns: readonly ReachedExtern[];
}

interface ComponentPass<Context> extends PassTrace {
  readonly run: (input: CheckedComponent, context: Context) => ComponentIR;
}

export interface PassTrace {
  readonly id: string;
  readonly requires: readonly LoweringFact[];
  readonly produces: LoweringFact;
}

/** Bind prerequisites, validators and the matching operations together before any rewrite. */
export function planComponentPasses<Context = void>(passes: readonly ComponentPass<Context>[]) {
  const available = new Set<LoweringFact>(['semantic']);
  const ids = new Set<string>();
  const trace: PassTrace[] = [];
  const steps = passes.map(({ id, requires, produces, run }) => {
    if (ids.has(id)) throw new Error(`Duplicate compiler pass: ${id}.`);
    if (available.has(produces))
      throw new Error(`Compiler pass ${id} would overwrite fact ${produces}.`);
    const inputs = Object.freeze([...requires]);
    const missing = inputs.filter((fact) => !available.has(fact));
    if (missing.length) throw new Error(`Compiler pass ${id} requires ${missing.join(', ')}.`);
    if (available.has('host-analysis'))
      throw new Error(`Compiler pass ${id} would invalidate identity-bound host analysis.`);
    ids.add(id);
    available.add(produces);
    trace.push(Object.freeze({ id, requires: inputs, produces }));
    return {
      run,
      produces,
      expanded: available.has('expanded'),
      realized: available.has('segments'),
    };
  });
  const checkedTrace = Object.freeze(trace);
  return (
    ir: ComponentIR,
    context: Context
  ): CheckedComponent & { readonly passes: readonly PassTrace[] } => {
    let current = check(ir);
    for (const step of steps) {
      // Calling run as a method would expose the validation flags through `this`.
      const run = step.run;
      current = check(run(current, context), step);
    }
    return { ...current, passes: checkedTrace };
  };
}

function check(
  ir: ComponentIR,
  stage?: { expanded: boolean; realized: boolean }
): CheckedComponent {
  const expressionTypes = new Map<Expr, ValueType>();
  const reachedExterns = validateComponent(ir, {
    expanded: stage?.expanded ?? false,
    realized: stage?.realized ?? false,
    expressionTypes,
  });
  return { ir, expressionTypes, reachedExterns };
}
