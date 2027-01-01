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
  const up = ir.connections.find((connection) => connection.event === 'pointer.up');
  const cancel = structuredClone(ir.behaviors.find(({ binding }) => binding.id === up.fn));
  cancel.binding.id = 'input-pointer.cancel';
  cancel.body[0].value.value.value = 'pointer.cancel';
  ir.behaviors.push(cancel);
  ir.connections.push({ ...up, event: 'pointer.cancel', fn: cancel.binding.id });
  return ir;
}

export function withSameScopeResponses(ir) {
  const { source } = ir;
  const move = ir.connections.find(
    (connection) => connection.event === 'pointer.move' && connection.response
  );
  const eligible = ir.fields.find((field) => field.binding.name === 'eligible').binding;
  const observation = { id: 'eligibility', name: 'eligibility', type: eligible.type, source };
  ir.signals.push(observation);

  // The two button states require opposite eligibility at entry. Both actions
  // then change the value the next predicate would see if sampled too late.
  const active = structuredClone(
    ir.behaviors.find((behavior) => behavior.binding.id === move.response.when)
  );
  active.binding.id = active.binding.name = 'response-active';
  const test = active.body[0].value;
  test.left = { kind: 'unary', op: 'not', value: test.left };
  test.right.right.value.value = 'active';
  ir.behaviors.push(active);

  function registration(name, when) {
    const action = ir.actions.find((action) => action.name === name);
    const behavior = structuredClone(
      ir.behaviors.find((candidate) => candidate.binding.id === action.fn)
    );
    behavior.binding.id = behavior.binding.name = `move-${name}`;
    behavior.dependencies = [eligible.id];
    const exit = behavior.body.findIndex((stmt) => stmt.kind === 'return');
    behavior.body.splice(exit < 0 ? behavior.body.length : exit, 0, {
      kind: 'emit',
      target: observation.id,
      value: { kind: 'state', id: eligible.id },
      source,
    });
    ir.behaviors.push(behavior);
    return { ...move, fn: behavior.binding.id, response: { kind: 'prevent-default', when } };
  }

  // Give each button case exactly one cancelling registration so neither can mask the other.
  const enable = registration('enable', move.response.when);
  const disable = registration('disable', active.binding.id);
  ir.connections.find((c) => c.event === 'pointer.move').fn = disable.fn;
  delete move.response;
  ir.connections.splice(ir.connections.indexOf(move) + 1, 0, enable, disable);
  return ir;
}
