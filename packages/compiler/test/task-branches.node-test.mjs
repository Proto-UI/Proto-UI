import assert from 'node:assert/strict';
import test from 'node:test';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredSource } from './fixtures/authoring-source.mjs';

const fixture = new URL(
  './fixtures/authoring-task-branches/branches.proto.ts.txt',
  import.meta.url
);
// The golden pins the printed text; these counts name what the shared walker's split path must keep.
const targets = [
  ['react', emitReact],
  ['vue3', emitVue3],
  ['vue2', emitVue2],
  ['web-components', emitWebComponents],
];
const count = (text, needle) => text.split(needle).length - 1;

test('an await inside a branch resumes one join per split on every TypeScript target', () => {
  const result = authoredSource(fixture, 'TaskBranches');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  for (const [name, emit] of targets) {
    const out = emit(result.component);
    // guarded, retried and nested each split once with statements after the branch.
    assert.equal(count(out, 'const cont = '), 3, name);
    // Every arm and await callback that falls off resumes its join, including after the partial switch.
    assert.equal(count(out, 'return cont('), 7, name);
    assert.equal(count(out, 'return $task.complete('), 3, name);
    // A split with nothing after it reuses the enclosing join instead of forwarding to a new one.
    assert.equal(count(out, 'cont_2'), 0, name);
  }
});
