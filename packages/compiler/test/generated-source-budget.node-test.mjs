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
// Web Components entries for #2901's generated setProps withdrawal path. Generated source is the
// artifact consumers receive before bundling; minified retained bundle budgets remain in
// segment-size.node-test.mjs.
const budgets = {
  Badge: {
    react: { bytes: 2544, gzipBytes: 743, brotliBytes: 656 },
    vue3: { bytes: 3191, gzipBytes: 882, brotliBytes: 768 },
    vue2: { bytes: 4504, gzipBytes: 1133, brotliBytes: 984 },
    'web-components': { bytes: 6450, gzipBytes: 1466, brotliBytes: 1279 },
  },
  LatchedVersion: {
    react: { bytes: 2227, gzipBytes: 828, brotliBytes: 706 },
    vue3: { bytes: 2453, gzipBytes: 840, brotliBytes: 714 },
    vue2: { bytes: 3343, gzipBytes: 1041, brotliBytes: 885 },
    'web-components': { bytes: 5560, gzipBytes: 1447, brotliBytes: 1258 },
  },
  LocalCounter: {
    react: { bytes: 1997, gzipBytes: 724, brotliBytes: 632 },
    vue3: { bytes: 1946, gzipBytes: 673, brotliBytes: 571 },
    vue2: { bytes: 2975, gzipBytes: 878, brotliBytes: 745 },
    'web-components': { bytes: 5276, gzipBytes: 1341, brotliBytes: 1168 },
  },
  Toggle: {
    react: { bytes: 4400, gzipBytes: 1285, brotliBytes: 1126 },
    vue3: { bytes: 5271, gzipBytes: 1385, brotliBytes: 1193 },
    vue2: { bytes: 7084, gzipBytes: 1646, brotliBytes: 1433 },
    'web-components': { bytes: 11271, gzipBytes: 2309, brotliBytes: 2012 },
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
