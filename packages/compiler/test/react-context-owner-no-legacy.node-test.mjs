import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

test('single-body React Context and owner lifecycle compile without emitReactModule', async (t) => {
  const legacy = new URL('../src/emit/react.ts', import.meta.url).href;
  const target = new URL('../src/targets/react.ts', import.meta.url).href;
  let targetWired = false;
  const shim =
    'data:text/javascript,' +
    encodeURIComponent(`
    export { supportsEarlierReact } from ${JSON.stringify(legacy)};
    export let calls = 0;
    export function emitReactModule() {
      calls++;
      throw new Error('unexpected legacy React emission');
    }
  `);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (result.url === legacy && context.parentURL !== shim) {
        if (context.parentURL === target) targetWired = true;
        return { url: shim, shortCircuit: true };
      }
      return result;
    },
  });
  t.after(() => hooks.deregister());
  const trap = await import(legacy);
  assert.throws(() => trap.emitReactModule(), /unexpected legacy React emission/);
  assert.equal(trap.calls, 1);

  const { emitReact } = await import('@proto.ui/compiler/targets/react');
  assert.ok(targetWired, 'guard intercepts the actual React target import');
  const { contextProvider, contextReader, lifecycleCounter } =
    await import('./fixtures/backend-programs.ts');

  for (const minimumReact of [undefined, '19.2']) {
    const opts = minimumReact ? { minimumReact } : undefined;
    assert.match(emitReact(contextReader(), opts), /useContextSnapshot/);
    assert.match(emitReact(contextProvider(), opts), /useProvidedContext/);
    assert.match(emitReact(lifecycleCounter(), opts), /useRetainedInputs/);
    assert.equal(
      trap.calls,
      1,
      `minimumReact=${minimumReact ?? 'default'} reentered emitReactModule`
    );
  }

  // Control: an ownsInstance slot-root Context provider still selects the trapped fallback.
  const slotOwner = lifecycleCounter();
  slotOwner.view = { kind: 'slot', source: slotOwner.source };
  slotOwner.keys = contextProvider().keys;
  slotOwner.provides = [
    { key: slotOwner.keys[0].binding.id, fn: 'currentCount', source: slotOwner.source },
  ];
  assert.throws(() => emitReact(slotOwner), /unexpected legacy React emission/);
  assert.equal(trap.calls, 2);
});
