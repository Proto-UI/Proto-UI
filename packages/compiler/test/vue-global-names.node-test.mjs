import assert from 'node:assert/strict';
import test from 'node:test';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { authoredContextSource } from './fixtures/authoring-source.mjs';

test('Vue module declarations do not shadow globals used by generated code', () => {
  const produced = authoredContextSource();
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  for (const [target, emit] of [
    ['vue2', emitVue2],
    ['vue3', emitVue3],
  ]) {
    for (const name of [
      'Object',
      'Boolean',
      'Symbol',
      'RangeError',
      'HTMLElement',
      'globalThis',
      'String',
    ]) {
      const generated = emit(produced.component, { componentName: name });
      assert.doesNotMatch(generated, new RegExp(`\\bconst ${name}\\s*=`), `${target}: ${name}`);
      assert.match(generated, new RegExp(`\\bconst ${name}_\\d+\\s*=`), `${target}: ${name}`);
      assert.match(
        generated,
        /\bSymbol\(/,
        `${target}: Context keys must still call the global Symbol`
      );
    }
  }
});
