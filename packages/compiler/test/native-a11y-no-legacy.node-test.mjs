import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { a11yPrograms } from './fixtures/a11y-programs.mjs';

test('accessible and label components compile without the earlier React and Vue emitters', () => {
  for (const host of ['react', 'vue']) {
    assert.equal(
      existsSync(new URL(`../src/emit/${host}.ts`, import.meta.url)),
      false,
      `legacy emit/${host}.ts must stay deleted`
    );
  }
  const emitters = { react: emitReact, vue2: emitVue2, vue3: emitVue3 };
  const programs = a11yPrograms();
  for (const [host, emit] of Object.entries(emitters)) {
    assert.match(emit(programs.button), /"aria-pressed"/, host);
    assert.match(emit(programs.label), /instanceAssociations/, host);
  }
});
