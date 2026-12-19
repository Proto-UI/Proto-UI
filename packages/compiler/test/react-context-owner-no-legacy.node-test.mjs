import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { contextProvider, contextReader, lifecycleCounter } from './fixtures/backend-programs.ts';

test('single-body React Context and owner lifecycle compile without emitReactModule', () => {
  assert.equal(
    existsSync(new URL('../src/emit/react.ts', import.meta.url)),
    false,
    'legacy emit/react.ts must stay deleted'
  );

  for (const minimumReact of [undefined, '19.2']) {
    const opts = minimumReact ? { minimumReact } : undefined;
    assert.match(emitReact(contextReader(), opts), /useContextSnapshot/);
    assert.match(emitReact(contextProvider(), opts), /useProvidedContext/);
    assert.match(emitReact(lifecycleCounter(), opts), /useRetainedInputs/);
  }

  // Control: an ownsInstance slot-root Context provider still rejects without a legacy fallback.
  const slotOwner = lifecycleCounter();
  slotOwner.view = { kind: 'slot', source: slotOwner.source };
  slotOwner.keys = contextProvider().keys;
  slotOwner.provides = [
    { key: slotOwner.keys[0].binding.id, fn: 'currentCount', source: slotOwner.source },
  ];
  assert.throws(() => emitReact(slotOwner), /no legacy fallback/);
});
