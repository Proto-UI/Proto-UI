import assert from 'node:assert/strict';
import { authoredSource } from './authoring-source.mjs';

export function nativeInputs() {
  const result = authoredSource(
    new URL('./authoring-input/input.proto.ts.txt', import.meta.url),
    'NativeInputs'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component,
    source = ir.source;
  ir.connections = ir.connections.filter(
    (connection) =>
      !connection.scope &&
      [
        'pointer.down',
        'pointer.move',
        'pointer.up',
        'pointer.enter',
        'pointer.leave',
        'key.down',
        'key.up',
        'press.commit',
      ].includes(connection.event)
  );
  const entry = ir.signals.find((signal) => signal.name === 'entry');
  const eligible = ir.fields.find((field) => field.binding.name === 'eligible');
  const response = 'response-eligible';
  ir.behaviors.push({
    binding: { id: response, name: response, type: 'bool', source },
    phase: 'pure',
    params: [],
    dependencies: [eligible.binding.id],
    body: [{ kind: 'return', value: { kind: 'state', id: eligible.binding.id }, source }],
  });
  for (const connection of ir.connections) {
    if (!connection.event.startsWith('pointer.')) continue;
    const original = ir.behaviors.find((behavior) => behavior.binding.id === connection.fn);
    const behavior = structuredClone(original);
    behavior.binding.id = `input-${connection.event}`;
    behavior.body.unshift({
      kind: 'emit',
      target: entry.id,
      source,
      value: { kind: 'lit', value: { kind: 'text', value: connection.event } },
    });
    ir.behaviors.push(behavior);
    connection.fn = behavior.binding.id;
  }
  const move = ir.connections.find((connection) => connection.event === 'pointer.move');
  move.response = { kind: 'prevent-default', when: response };
  const deadline = ir.behaviors.find((behavior) => behavior.binding.id === response);
  deadline.params = [{ id: 'sample-facts', name: 'sample', type: move.payload, source }];
  deadline.body[0].value = {
    kind: 'bin',
    op: 'and',
    left: deadline.body[0].value,
    right: {
      kind: 'bin',
      op: 'eq',
      left: { kind: 'field', value: { kind: 'ref', id: 'sample-facts' }, field: 'pointerButtons' },
      right: { kind: 'lit', value: { kind: 'text', value: 'none' } },
    },
  };
  const disable = ir.actions.find((action) => action.name === 'disable');
  ir.connections.unshift({ event: 'pointer.move', fn: disable.fn, source });
  ir.connections.push({ ...move, response: undefined });
  return ir;
}

export function nativeGlobalInputs() {
  const ir = nativeInputs();
  ir.id = ir.name = 'NativeGlobalInputs';
  ir.connections = ir.connections
    .filter((connection) =>
      ['pointer.down', 'pointer.move', 'pointer.up'].includes(connection.event)
    )
    .map((connection) => ({ ...connection, scope: 'global' }));
  return ir;
}
