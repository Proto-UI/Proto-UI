import type { ComponentBody, ElementView, PointerEventType } from '../component-ir.ts';
import { reject } from '../validation/diagnostic.ts';

/** The DOM event a pointer medium event reads. Every Web host maps them one to one. */
export const DOM_POINTER_EVENTS: Readonly<Record<PointerEventType, string>> = {
  'pointer.down': 'pointerdown',
  'pointer.move': 'pointermove',
  'pointer.up': 'pointerup',
  'pointer.cancel': 'pointercancel',
  'pointer.enter': 'pointerenter',
  'pointer.leave': 'pointerleave',
};

function composesChild(view: ElementView): boolean {
  return view.children.some(child => child.kind === 'child' || (child.kind === 'element' && composesChild(child)));
}

/**
 * The Adapter routes `pointer.down` only to the root that owns the input
 * (`C-EVENT-0003-E`): a press on a composed child does not reach its parent's
 * connection. A native listener on the parent's root hears it too, so a body
 * that composes a child refuses the connection until ownership is lowered.
 */
export function requireOwnedPointerDown(target: string, body: ComponentBody): void {
  const connection = body.connections?.find(({ event }) => event === 'pointer.down');
  if (connection && composesChild(body.view)) {
    reject('host-lowering', connection.source, `The ${target} target does not lower ${JSON.stringify(body.name)} yet: it connects pointer.down on a root that composes a child component, which would also hear the child's presses.`, [body.id]);
  }
}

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
