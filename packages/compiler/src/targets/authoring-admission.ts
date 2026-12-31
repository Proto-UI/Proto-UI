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
    if (
      type.kind === 'nullable' ||
      (type.kind === 'record' && type.fields.some((field) => field.optional))
    )
      reject(
        'host-lowering',
        type.source,
        `${target} does not support nullable values or optional record fields.`,
        [unit.ir.id]
      );
  }
  for (const body of bodies) {
    const event = body.signals.find((item) => item.legacyCopy);
    if (event)
      reject(
        'host-lowering',
        event.source,
        `${target} does not support mutable legacy event copies.`,
        [body.id, event.id]
      );
    const method = body.actions.find(
      (item) =>
        item.convention === 'synchronous' &&
        body.behaviors.find((fn) => fn.binding.id === item.fn)?.binding.type !== 'unit'
    );
    if (method)
      reject(
        'host-lowering',
        body.behaviors.find((fn) => fn.binding.id === method.fn)?.binding.source ?? body.source,
        `${target} does not support synchronous action methods with return values.`,
        [body.id, method.fn]
      );
    const subscription = body.callbackLists?.[0];
    if (subscription)
      reject('host-lowering', subscription, `${target} does not support def.callbacks.`, [body.id]);
    const analysis = unit.bodies.get(body.id)!;
    for (const id of analysis.reachedBehaviors) {
      const site = analysis.behaviors
        .get(id)
        ?.capOpSites.find(
          (op) =>
            (op.cap === 'value' && op.op === 'coalesce') ||
            (op.cap === 'date' && op.op === 'format') ||
            (op.cap === 'view' && op.op === 'isCurrent')
        );
      if (site)
        reject(
          'host-lowering',
          site.source ?? body.source,
          `${target} does not support ${site.cap === 'view' ? 'run.isCurrentView' : site.cap === 'date' ? 'localized date.format' : `${site.cap}.${site.op}`}.`,
          [body.id, id]
        );
    }
  }
}
