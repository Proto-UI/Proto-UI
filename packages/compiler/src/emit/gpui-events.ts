import type { ComponentBody, EventConnection } from '../ir.ts';
import { reject } from '../targets/validate.ts';

const LOCAL_EVENTS = new Set([
  'press.commit',
  'key.down',
  'key.up',
  'pointer.down',
  'pointer.up',
  'pointer.move',
  'pointer.enter',
  'pointer.leave',
]);
const GLOBAL_EVENTS = new Set(['pointer.down', 'pointer.move', 'pointer.up']);

export function validateGpuiConnections(body: ComponentBody): void {
  for (const connection of body.connections ?? []) {
    let reason: string | undefined;
    if (connection.scope && !GLOBAL_EVENTS.has(connection.event))
      reason = `Window-global ${connection.event} routing is not implemented.`;
    else if (!LOCAL_EVENTS.has(connection.event))
      reason = `The native ${connection.event} lifecycle is not implemented.`;
    else if (connection.payload && connection.event.startsWith('key.'))
      reason = 'The pinned GPUI SDK does not expose the portable keyboard code fact.';
    else if (connection.response && ['pointer.enter', 'pointer.leave'].includes(connection.event))
      reason =
        'GPUI hover transitions can occur during layout and have no native default-action deadline.';
    if (reason)
      reject('host-lowering', connection.source, `GPUI: ${reason}`, [body.id, connection.fn]);
  }
}

interface NativeInputEmission {
  connections: readonly EventConnection[];
  activate?: string;
  unavailable?: string;
  pure: (behavior: string, args: readonly string[]) => string;
  action: (behavior: string, args: readonly string[]) => string;
  pointerPayload: (connection: EventConnection, buttons: string) => string;
  boundary?: { callback: string; when?: string };
}

/** Native listeners and immutable deadline decisions; action execution stays in the shared plan. */
export function gpuiInputHandlers(options: NativeInputEmission) {
  const { connections, activate, unavailable, pure, action, pointerPayload, boundary } = options;
  const group = (event: string, global = false) =>
    connections.filter(
      (connection) => connection.event === event && Boolean(connection.scope) === global
    );
  const calls = (items: readonly EventConnection[], buttons = '"unknown"') => {
    const inputs = items.flatMap((connection, i) =>
      connection.payload ? [`let input_${i} = ${pointerPayload(connection, buttons)};`] : []
    );
    const deadlines = items.flatMap((connection, i) =>
      connection.response
        ? [
            `if ${pure(connection.response.when, connection.payload ? [`&input_${i}`] : [])} { window.prevent_default(); }`,
          ]
        : []
    );
    const entries = items.map((connection, i) =>
      connection.payload ? action(connection.fn, [`input_${i}`]) : action(connection.fn, [])
    );
    return [...inputs, ...deadlines, ...entries].join(' ');
  };
  const callback = (eventType: string, body: string) =>
    `cx.listener(|view, ev: &${eventType}, window, cx| { ${unavailable ? `if ${unavailable} { return; } ` : ''}${body} })`;
  const lines: string[] = [];
  const commits = group('press.commit');
  if (activate || commits.length) {
    lines.push(
      `node = node.on_click(${callback('g::ClickEvent', `${calls(commits)} ${activate ? action(activate, []) : ''}`)});`
    );
  }
  for (const [event, eventType, method] of [
    ['key.down', 'g::KeyDownEvent', 'on_key_down'],
    ['key.up', 'g::KeyUpEvent', 'on_key_up'],
    ['pointer.down', 'g::MouseDownEvent', 'on_any_mouse_down'],
    ['pointer.move', 'g::MouseMoveEvent', 'on_mouse_move'],
  ]) {
    let code = calls(
      group(event!),
      event === 'pointer.move'
        ? '(if ev.pressed_button.is_some() { "active" } else { "none" })'
        : event === 'pointer.down'
          ? '"active"'
          : '"unknown"'
    );
    if (event === 'key.down' && boundary)
      code += ` if ${boundary.when ? `${pure(boundary.when, [])} && ` : ''}ev.keystroke.key == "escape" { ${action(boundary.callback, [])} }`;
    if (code) lines.push(`node = node.${method}(${callback(eventType!, code)});`);
  }
  const up = calls(group('pointer.up'));
  if (up) lines.push(`node.interactivity().on_any_mouse_up(${callback('g::MouseUpEvent', up)});`);
  const enter = calls(group('pointer.enter'), 'ev.buttons'),
    leave = calls(group('pointer.leave'), 'ev.buttons');
  return {
    lines,
    global: connections.some((connection) => connection.scope)
      ? callback(
          'p::input_boundary::GlobalPointerEvent',
          `match ev.kind { ${[...GLOBAL_EVENTS].map((event) => `"${event}" => { ${calls(group(event, true), 'ev.buttons')} }`).join(', ')} _ => {} }`
        )
      : undefined,
    boundary:
      enter || leave
        ? callback(
            'p::input_boundary::PointerBoundaryEvent',
            `if ev.entered { ${enter} } else { ${leave} }`
          )
        : undefined,
  };
}
