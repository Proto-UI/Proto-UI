import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

test('both authored AsyncTabs selections compile without the old React emitter', async (t) => {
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
  const { authoredSource } = await import('./fixtures/authoring-source.mjs');
  const bindings = { 'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' } };
  for (const [name, selection] of [
    ['AsyncTabsOwner', 'default'],
    ['AsyncTabPanel', 'AsyncTabPanel'],
  ]) {
    const result = authoredSource('context-owned-async-tabs.proto.ts.txt', name, selection);
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.throws(() => emitReact(result.component), { code: 'extern-unbound' });
    const output = emitReact(result.component, { bindings });
    assert.ok(output.includes(name), name);
    assert.equal(trap.calls, 1, `${name} reentered the old emitter`);
  }
});
