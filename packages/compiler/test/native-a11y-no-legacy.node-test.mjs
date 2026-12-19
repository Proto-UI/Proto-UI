import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

test('accessible and label components compile without the earlier React and Vue emitters', async (t) => {
  const shims = new Map(
    [
      ['react', 'emitReactModule', 'export { supportsEarlierReact } from'],
      ['vue', 'emitVueModule', '//'],
    ].map(([host, emitter, keep]) => {
      const legacy = new URL(`../src/emit/${host}.ts`, import.meta.url).href;
      const shim =
        'data:text/javascript,' +
        encodeURIComponent(`
        ${keep} ${JSON.stringify(legacy)};
        export let calls = 0;
        export function ${emitter}() {
          calls++;
          throw new Error('unexpected legacy ${host} emission');
        }
      `);
      return [legacy, { shim, emitter, wired: false }];
    })
  );
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      const entry = shims.get(result.url);
      if (!entry || context.parentURL === entry.shim) return result;
      if (context.parentURL?.includes('/src/targets/')) entry.wired = true;
      return { url: entry.shim, shortCircuit: true };
    },
  });
  t.after(() => hooks.deregister());
  const traps = [];
  for (const [legacy, { emitter }] of shims) {
    const trap = await import(legacy);
    assert.throws(() => trap[emitter](), /unexpected legacy \w+ emission/);
    traps.push(trap);
  }
  const emitters = {
    react: (await import('@proto.ui/compiler/targets/react')).emitReact,
    vue2: (await import('@proto.ui/compiler/targets/vue2')).emitVue2,
    vue3: (await import('@proto.ui/compiler/targets/vue3')).emitVue3,
  };
  for (const [legacy, { wired }] of shims) {
    if (legacy.endsWith('/react.ts')) assert.ok(wired, 'guard intercepts the React target import');
    else assert.equal(wired, false, 'Vue target no longer imports emit/vue.ts at runtime');
  }
  const { a11yPrograms } = await import('./fixtures/a11y-programs.mjs');
  const programs = a11yPrograms();
  for (const [host, emit] of Object.entries(emitters)) {
    assert.match(emit(programs.button), /"aria-pressed"/, host);
    assert.match(emit(programs.label), /instanceAssociations/, host);
  }
  assert.deepEqual(
    traps.map((trap) => trap.calls),
    [1, 1],
    'a component reentered an earlier emitter'
  );
});
