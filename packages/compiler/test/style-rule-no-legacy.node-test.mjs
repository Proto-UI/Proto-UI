import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { styleRuleSource } from './fixtures/style-rule-source.mjs';

test('style-rule roots compile without the old React and Vue emitters', () => {
  for (const name of ['react', 'vue']) {
    assert.equal(
      existsSync(new URL(`../src/emit/${name}.ts`, import.meta.url)),
      false,
      `legacy emit/${name}.ts must stay deleted`
    );
  }
  const emit = { react: emitReact, vue3: emitVue3, vue2: emitVue2 };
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
    }
  }
  // An unrealized kind beside the rule still leaves the native path and fails closed.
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
