/** Checked component rewrites. Plans are validated before the first pass can change an IR. */
import type { ComponentIR, Expr, ValueType } from './ir.ts';
import { validateComponent, type ReachedExtern } from './targets/validate.ts';

export type LoweringFact =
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

export interface ComponentPass {
  readonly id: string;
  readonly requires: readonly LoweringFact[];
  readonly produces: LoweringFact;
  readonly run: (input: CheckedComponent) => ComponentIR;
}

export interface PassTrace {
  readonly id: string;
  readonly requires: readonly LoweringFact[];
  readonly produces: LoweringFact;
}

export function runComponentPasses(
  ir: ComponentIR,
  passes: readonly ComponentPass[]
): CheckedComponent & { readonly passes: readonly PassTrace[] } {
  const available = new Set<LoweringFact>(['semantic']);
  const ids = new Set<string>();
  for (const pass of passes) {
    if (ids.has(pass.id)) throw new Error(`Duplicate compiler pass: ${pass.id}.`);
    if (available.has(pass.produces))
      throw new Error(`Compiler pass ${pass.id} would overwrite fact ${pass.produces}.`);
    const missing = pass.requires.filter((fact) => !available.has(fact));
    if (missing.length) throw new Error(`Compiler pass ${pass.id} requires ${missing.join(', ')}.`);
    if (available.has('host-analysis'))
      throw new Error(`Compiler pass ${pass.id} would invalidate identity-bound host analysis.`);
    ids.add(pass.id);
    available.add(pass.produces);
  }
  let expanded = false,
    realized = false;
  const check = (component: ComponentIR): CheckedComponent => {
    const expressionTypes = new Map<Expr, ValueType>();
    const reachedExterns = validateComponent(component, { expanded, realized, expressionTypes });
    return { ir: component, expressionTypes, reachedExterns };
  };
  let current = check(ir);
  const trace: PassTrace[] = [];
  for (const pass of passes) {
    const result = pass.run(current);
    expanded ||= pass.produces === 'expanded';
    realized ||= pass.produces === 'segments';
    current = check(result);
    trace.push(
      Object.freeze({
        id: pass.id,
        requires: Object.freeze([...pass.requires]),
        produces: pass.produces,
      })
    );
  }
  return { ...current, passes: Object.freeze(trace) };
}
