import type { ComponentBody } from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import { focusRequestTypes } from '../semantic/focus-requests.ts';
import { reject } from './validate.ts';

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
          (op) => op.cap === 'date' && op.op === 'format' && op.args[2]?.kind !== 'record'
        );
      if (site)
        reject(
          'host-lowering',
          site.source ?? body.source,
          `${target} needs the options of date.format written in the call.`,
          [body.id, id]
        );
    }
  }
}
