import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { authoredSource } from './fixtures/authoring-source.mjs';

test('both authored AsyncTabs selections compile without the old React emitter', () => {
  assert.equal(
    existsSync(new URL('../src/emit/react.ts', import.meta.url)),
    false,
    'legacy emit/react.ts must stay deleted'
  );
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
  }
});
