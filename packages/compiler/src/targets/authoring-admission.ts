import type { ComponentBody, Expr } from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import { focusRequestTypes } from '../semantic/focus-requests.ts';
import { reject } from './validate.ts';

/** The native hosts write English themselves, so they take the options that name a whole date. */
function writesDate(options: Expr | undefined): boolean {
  if (options?.kind !== 'record') return false;
  const has = (name: string) => options.fields.some((field) => field.name === name);
  if (has('dateStyle')) return options.fields.length === 1;
  return has('day')
    ? !has('year') || has('month')
    : !has('weekday') || !(has('month') || has('year'));
}

export function admitAuthoringOperations(
  unit: LoweredUnit,
  bodies: readonly ComponentBody[],
  target: 'Flutter' | 'GPUI'
): void {
  const requests = focusRequestTypes(unit, bodies);
  for (const [i, type] of unit.ir.types.entries()) {
    if (requests.has(`data:${i}`)) continue;
    if (type.kind === 'optional')
      reject(
        'host-lowering',
        type.source,
        `${target} does not support optional action arguments.`,
        [unit.ir.id]
      );
  }
  for (const body of bodies) {
    const analysis = unit.bodies.get(body.id)!;
    for (const id of analysis.reachedBehaviors) {
      const site = analysis.behaviors
        .get(id)
        ?.capOpSites.find(
          (op) => op.cap === 'date' && op.op === 'format' && !writesDate(op.args[2])
        );
      if (site)
        reject(
          'host-lowering',
          site.source ?? body.source,
          `${target} needs the options of date.format written in the call. A dateStyle stands alone, a weekday with a month or a year needs a day, and a day with a year needs a month.`,
          [body.id, id]
        );
    }
  }
}
