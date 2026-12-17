/**
 * GPUI admission: structural decisions over the analyzed unit, taken before any GPUI printer
 * runs. A printer is entered only with programs it can print, so it carries no rejections of
 * its own for these classes. Order matches the former emit-time checks: every body's
 * connections, pressed role and view nodes, then capability operations.
 */
import {
  capabilityOf,
  componentBodies,
  viewNodes,
  type CapabilityUse,
  type EventConnection,
  type ViewNode,
} from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import { validateGpuiNames } from '../emit/rust-names.ts';
import { reject } from './validate.ts';

/** Window-global pointer phases with a native GPUI route. */
export const GPUI_GLOBAL_EVENTS = new Set(['pointer.down', 'pointer.move', 'pointer.up']);
const LOCAL_EVENTS = new Set([
  'press.commit',
  'key.down',
  'key.up',
  ...GPUI_GLOBAL_EVENTS,
  'pointer.enter',
  'pointer.leave',
]);
/** Expression capability operations with a native binding. */
const CAP_OPS = new Set(['text.contains', 'clock.now']);

export const hasButtonRole = (
  view: ViewNode,
  accessible: CapabilityUse | undefined,
  connections?: readonly EventConnection[]
) =>
  view.kind === 'element' &&
  Boolean(
    view.tag === 'button' ||
    view.activate ||
    view.disabled ||
    accessible?.inputs.find((input) => input.name === 'disabled')?.fn ||
    connections?.some((c) => c.event === 'press.commit')
  );

function connectionReason({ scope, event, payload, response }: EventConnection) {
  if (scope && !GPUI_GLOBAL_EVENTS.has(event))
    return `Window-global ${event} routing is not implemented.`;
  if (!LOCAL_EVENTS.has(event)) return `The native ${event} lifecycle is not implemented.`;
  if (payload && event.startsWith('key.'))
    return 'The pinned GPUI SDK does not expose the portable keyboard code fact.';
  if (response && (event === 'pointer.enter' || event === 'pointer.leave'))
    return 'GPUI hover transitions can occur during layout and have no native default-action deadline.';
}

export function admitGpui(unit: LoweredUnit): void {
  const bodies = componentBodies(unit.ir);
  for (const body of bodies) {
    for (const connection of body.connections ?? []) {
      const reason = connectionReason(connection);
      if (reason)
        reject('host-lowering', connection.source, `GPUI: ${reason}`, [body.id, connection.fn]);
    }
    const accessible = capabilityOf(body.capabilities, 'accessible');
    const pressed = accessible?.inputs.find((input) => input.name === 'pressed');
    if (pressed && !hasButtonRole(body.view, accessible, body.connections))
      reject(
        'host-lowering',
        pressed.source,
        'GPUI: accessible pressed requires a root with a native button role.',
        [body.id, pressed.fn]
      );
    for (const node of viewNodes(body.view)) {
      if (
        node.kind === 'slot' ||
        node.kind === 'svg' ||
        node.kind === 'geometry-choice' ||
        (node.kind === 'element' && node.tag === 'native-control')
      )
        reject(
          'host-lowering',
          node.source,
          `GPUI does not yet support native lowering for ${node.kind === 'element' ? node.tag : node.kind} view nodes.`,
          [body.id]
        );
    }
  }
  for (const body of bodies) {
    const facts = unit.bodies.get(body.id)!.behaviors;
    for (const fn of body.behaviors) {
      for (const site of facts.get(fn.binding.id)?.capOpSites ?? []) {
        if (CAP_OPS.has(`${site.cap}.${site.op}`)) continue;
        reject(
          'host-lowering',
          site.source ?? body.source,
          site.cap === 'text' && site.op === 'fold'
            ? 'GPUI does not yet bind text.fold Unicode NFKD decomposition and Mark removal.'
            : `GPUI does not support capability operation ${site.cap}.${site.op}.`,
          [body.id]
        );
      }
    }
  }
  validateGpuiNames(unit);
}
