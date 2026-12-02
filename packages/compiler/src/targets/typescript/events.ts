import type { ComponentBody, PointerEventType } from '../component-ir.ts';

/** The DOM event a pointer medium event reads. Every Web host maps them one to one. */
export const DOM_POINTER_EVENTS: Readonly<Record<PointerEventType, string>> = {
  'pointer.down': 'pointerdown',
  'pointer.move': 'pointermove',
  'pointer.up': 'pointerup',
  'pointer.cancel': 'pointercancel',
  'pointer.enter': 'pointerenter',
  'pointer.leave': 'pointerleave',
};

/** The root's connections by event: events in the order they were first
 * registered, and each event's actions in registration order. */
export function rootConnections(body: ComponentBody): ReadonlyMap<PointerEventType, readonly string[]> {
  const grouped = new Map<PointerEventType, string[]>();
  for (const { event, fn } of body.connections ?? []) {
    const actions = grouped.get(event);
    if (actions) actions.push(fn);
    else grouped.set(event, [fn]);
  }
  return grouped;
}
