import type { ComponentBody } from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import { reject } from './validate.ts';

export function admitAuthoringOperations(
  unit: LoweredUnit,
  bodies: readonly ComponentBody[],
  target: 'Flutter' | 'GPUI'
): void {
  for (const body of bodies) {
    const subscription = body.callbackLists?.[0];
    if (subscription)
      reject('host-lowering', subscription, `${target} does not support def.callbacks.`, [body.id]);
    const analysis = unit.bodies.get(body.id)!;
    for (const id of analysis.reachedBehaviors) {
      const site = analysis.behaviors
        .get(id)
        ?.capOpSites.find((op) => op.cap === 'date' && op.op === 'format');
      if (site)
        reject(
          'host-lowering',
          site.source ?? body.source,
          `${target} does not support localized date.format.`,
          [body.id, id]
        );
    }
  }
}
