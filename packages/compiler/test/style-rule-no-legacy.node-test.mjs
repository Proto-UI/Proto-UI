import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

test('style-rule roots compile without the old React and Vue emitters', async (t) => {
  const legacy = ['react', 'vue'].map(
    (name) => new URL(`../src/emit/${name}.ts`, import.meta.url).href
  );
  const targets = ['react', 'vue'].map(
    (name) => new URL(`../src/targets/${name}.ts`, import.meta.url).href
  );
  const wired = new Set();
  const shim =
    'data:text/javascript,' +
    encodeURIComponent(`
    export { supportsEarlierReact } from ${JSON.stringify(legacy[0])};
    export let calls = 0;
    function trap() {
      calls++;
      throw new Error('unexpected legacy emission');
    }
    export { trap as emitReactModule, trap as emitVueModule };
  `);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (legacy.includes(result.url) && context.parentURL !== shim) {
        if (targets.includes(context.parentURL)) wired.add(context.parentURL);
        return { url: shim, shortCircuit: true };
      }
      return result;
    },
  });
  t.after(() => hooks.deregister());
  const trap = await import(legacy[1]);
  assert.throws(() => trap.emitVueModule(), /unexpected legacy emission/);
  assert.equal(trap.calls, 1);
  const emit = {
    react: (await import('@proto.ui/compiler/targets/react')).emitReact,
    vue3: (await import('@proto.ui/compiler/targets/vue3')).emitVue3,
    vue2: (await import('@proto.ui/compiler/targets/vue2')).emitVue2,
  };
  assert.deepEqual([...wired], [targets[0]], 'guard intercepts the React target import');
  const { authoredSource } = await import('./fixtures/authoring-source.mjs');
  const { styleRuleSource } = await import('./fixtures/style-rule-source.mjs');
  const fixture = (path, name) => {
    const result = authoredSource(new URL(path, import.meta.url), name, name);
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  };
  const cohort = {
    StyleRules: styleRuleSource(),
    Wrapper: fixture('./fixtures/authoring-feedback/feedback.proto.ts.txt', 'Wrapper'),
    Search: fixture('./fixtures/authoring-overlay/overlay.proto.ts.txt', 'Search'),
  };
  for (const [name, component] of Object.entries(cohort)) {
    assert.ok(
      component.capabilities.length &&
        component.capabilities.every((cap) => cap.kind === 'style-rule'),
      `${name} is a style-rule cohort member`
    );
    for (const [target, run] of Object.entries(emit)) {
      assert.ok(run(component).includes('mergeTwTokensV0'), `${target} ${name}`);
      assert.equal(trap.calls, 1, `${target} ${name} reentered the old emitter`);
    }
  }
  // An unrealized kind beside the rule still leaves the native path.
  const mixed = {
    ...cohort.Search,
    capabilities: [
      ...cohort.Search.capabilities,
      { kind: 'preferences', inputs: [], source: cohort.Search.capabilities[0].source },
    ],
  };
  for (const target of ['react', 'vue3', 'vue2']) {
    assert.throws(() => emit[target](mixed), /no legacy fallback/, target);
  }
});
