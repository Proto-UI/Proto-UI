import assert from 'node:assert/strict';
import test from 'node:test';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredBadgeSource, authoredSource } from './fixtures/authoring-source.mjs';
import { latchedVersion, localCounter } from './fixtures/backend-programs.ts';

const targets = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

// Ceilings are the measured byte lengths of the checked-in golden snapshots for
// these fixtures at main 4af3df0d2f74f02a803fd10fdade2c5d1478e8c8, except the multi-prop Vue 2
// entries, re-measured for #2705's atomic Vue 2 input frame (snapshot, observable, watcher), and
// the Badge and Toggle Web Components entries, re-measured for #2767's typed handle getters
// (`get label(): AuthoringBadgeHandle["label"]`; type-only, erased before bundling), then all
// Web Components entries for #2901's generated setProps withdrawal path, and finally re-measured
// for the Wave 0D synthesized host callback rename (`appearance` -> `styleProjection`, +5 bytes
// per emitted occurrence), and the React Toggle for undefined read as an omitted input (+1 gzip byte).
// Root Surface deltas are measured against clean main per fixture/target; each updated ceiling
// adds exactly that delta to the previous ceiling, preserving existing metric headroom.
// Generated source is the artifact consumers receive before bundling;
// minified retained bundle budgets remain in segment-size.node-test.mjs.
const budgets = {
  Badge: {
    react: { bytes: 2676, gzipBytes: 926, brotliBytes: 823 },
    vue3: { bytes: 3403, gzipBytes: 1037, brotliBytes: 908 },
    vue2: { bytes: 5028, gzipBytes: 1328, brotliBytes: 1160 },
    'web-components': { bytes: 7682, gzipBytes: 1819, brotliBytes: 1630 },
  },
  LatchedVersion: {
    react: { bytes: 2536, gzipBytes: 923, brotliBytes: 790 },
    vue3: { bytes: 3260, gzipBytes: 908, brotliBytes: 777 },
    vue2: { bytes: 3786, gzipBytes: 1145, brotliBytes: 993 },
    'web-components': { bytes: 6859, gzipBytes: 1711, brotliBytes: 1502 },
  },
  LocalCounter: {
    react: { bytes: 2306, gzipBytes: 819, brotliBytes: 720 },
    vue3: { bytes: 2153, gzipBytes: 723, brotliBytes: 638 },
    vue2: { bytes: 3394, gzipBytes: 982, brotliBytes: 851 },
    'web-components': { bytes: 6575, gzipBytes: 1605, brotliBytes: 1401 },
  },
  Toggle: {
    react: { bytes: 4602, gzipBytes: 1381, brotliBytes: 1201 },
    vue3: { bytes: 5484, gzipBytes: 1448, brotliBytes: 1253 },
    vue2: { bytes: 7486, gzipBytes: 1731, brotliBytes: 1520 },
    'web-components': { bytes: 12823, gzipBytes: 2635, brotliBytes: 2301 },
  },
};

function measure(source) {
  const bytes = Buffer.from(source, 'utf8');
  return {
    bytes: bytes.byteLength,
    gzipBytes: gzipSync(bytes, { level: 9 }).byteLength,
    brotliBytes: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
      .byteLength,
  };
}

function assertWithinBudget(label, measured, budget) {
  for (const metric of ['bytes', 'gzipBytes', 'brotliBytes'])
    assert.ok(
      measured[metric] <= budget[metric],
      `${label}: generated source ${metric}=${measured[metric]} exceeds budget ${budget[metric]}`
    );
}

function fixtureCases() {
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  assert.equal(toggle.status, 'produced', JSON.stringify(toggle.diagnostics));
  return {
    Badge: authoredBadgeSource().component,
    LatchedVersion: latchedVersion(),
    LocalCounter: localCounter(),
    Toggle: toggle.component,
  };
}

test('generated source stays inside measured bytes, gzip and Brotli budgets on all four TypeScript hosts', (t) => {
  for (const [name, component] of Object.entries(fixtureCases()))
    for (const [target, emit] of Object.entries(targets)) {
      const measured = measure(emit(component));
      assertWithinBudget(`${name}/${target}`, measured, budgets[name][target]);
      t.diagnostic(
        `${name}/${target}: bytes=${measured.bytes} gzip=${measured.gzipBytes} brotli=${measured.brotliBytes}`
      );
    }
});

test('source budget rejects duplicated emitted helpers and each metric ceiling', () => {
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  assert.equal(toggle.status, 'produced', JSON.stringify(toggle.diagnostics));
  const source = emitReact(toggle.component);
  const budget = budgets.Toggle.react;
  const measured = measure(source);
  assertWithinBudget('Toggle/react', measured, budget);

  const duplicate = `\nfunction duplicatedEmission() {\n${'    return "On";\n'.repeat(16)}}\n`;
  assert.throws(
    () => assertWithinBudget('Toggle/react', measure(`${source}${duplicate}`), budget),
    /exceeds budget/
  );
  for (const metric of ['bytes', 'gzipBytes', 'brotliBytes'])
    assert.throws(
      () =>
        assertWithinBudget('Toggle/react', { ...measured, [metric]: budget[metric] + 1 }, budget),
      new RegExp(metric)
    );
});
