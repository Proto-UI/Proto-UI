import assert from 'node:assert/strict';
import { authoredSource } from './authoring-source.mjs';
import { capturedPair } from './native-semantics.ts';

export function observerProbe() {
  const source = new URL('./authoring-ownership/owner.proto.ts.txt', import.meta.url);
  const result = authoredSource(source, 'ObserverProbe');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  delete ir.unmounted;
  delete ir.connections;
  const discard = ir.behaviors.find((behavior) => behavior.binding.name === 'discard');
  discard.body.push({ kind: 'fail', reason: 'discarded', source: discard.binding.source });
  const field = ir.fields.find((entry) => entry.binding.name === 'left').binding;
  const restore = { id: 'restore', name: 'restore', type: 'unit', source: field.source };
  ir.behaviors.push({
    binding: restore,
    phase: 'action',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'let',
        binding: { ...field, id: 'before' },
        value: { kind: 'state', id: field.id },
        source: field.source,
      },
      {
        kind: 'set',
        target: field.id,
        value: { kind: 'lit', value: { kind: 'number', bits: '4022000000000000' } },
        source: field.source,
      },
      { kind: 'set', target: field.id, value: { kind: 'ref', id: 'before' }, source: field.source },
    ],
  });
  ir.actions.push({ name: 'restore', fn: restore.id });
  return ir;
}

export function observedTask() {
  const ir = capturedPair(),
    source = ir.source;
  ir.signals = [{ id: 'snapshot', name: 'snapshot', type: 'text', source }];
  ir.behaviors.push({
    binding: { id: 'observe', name: 'observe', type: 'unit', source },
    phase: 'action',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'emit',
        target: 'snapshot',
        source,
        value: {
          kind: 'bin',
          op: 'concat',
          left: {
            kind: 'bin',
            op: 'concat',
            left: { kind: 'state', id: 'first' },
            right: { kind: 'lit', value: { kind: 'text', value: ':' } },
          },
          right: { kind: 'state', id: 'second' },
        },
      },
    ],
  });
  ir.observers = [{ watched: ['readFirst', 'readSecond'], fn: 'observe', source }];
  const task = ir.behaviors.find((behavior) => behavior.binding.id === 'capture');
  task.body.splice(1, 0, {
    kind: 'set',
    target: 'second',
    value: { kind: 'ref', id: 'b' },
    source,
  });
  task.body.unshift({ kind: 'set', target: 'first', value: { kind: 'ref', id: 'a' }, source });
  return ir;
}
