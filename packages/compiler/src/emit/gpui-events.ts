import type { EventConnection } from '../ir.ts';
import { GPUI_GLOBAL_EVENTS } from '../targets/gpui-admission.ts';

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
    const items = group(event!);
    let code = calls(
      items,
      event === 'pointer.move'
        ? '(if ev.pressed_button.is_some() { "active" } else { "none" })'
        : event === 'pointer.down'
          ? '"active"'
          : '"unknown"'
    );
    if (event === 'key.down' && boundary) {
      if (boundary.when && items.length > 0) {
        code = `let __pui_close_escape = ${pure(boundary.when, [])}; ${code} if ev.keystroke.key == "escape" && __pui_close_escape { ${action(boundary.callback, [])} }`;
      } else {
        code += ` if ${boundary.when ? `${pure(boundary.when, [])} && ` : ''}ev.keystroke.key == "escape" { ${action(boundary.callback, [])} }`;
      }
    }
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
          `match ev.kind { ${[...GPUI_GLOBAL_EVENTS].map((event) => `"${event}" => { ${calls(group(event, true), 'ev.buttons')} }`).join(', ')} _ => {} }`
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
