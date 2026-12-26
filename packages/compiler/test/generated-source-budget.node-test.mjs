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
// React entries were re-measured for host root className forwarding (root host prop).
// Generated source is the artifact consumers receive before bundling;
// minified retained bundle budgets remain in segment-size.node-test.mjs.
const budgets = {
  Badge: {
    react: { bytes: 2559, gzipBytes: 760, brotliBytes: 675 },
    vue3: { bytes: 3206, gzipBytes: 882, brotliBytes: 768 },
    vue2: { bytes: 4529, gzipBytes: 1133, brotliBytes: 986 },
    'web-components': { bytes: 6520, gzipBytes: 1466, brotliBytes: 1291 },
  },
  LatchedVersion: {
    react: { bytes: 2350, gzipBytes: 855, brotliBytes: 735 },
    vue3: { bytes: 2468, gzipBytes: 840, brotliBytes: 725 },
    vue2: { bytes: 3358, gzipBytes: 1041, brotliBytes: 889 },
    'web-components': { bytes: 5630, gzipBytes: 1447, brotliBytes: 1272 },
  },
  LocalCounter: {
    react: { bytes: 2120, gzipBytes: 755, brotliBytes: 670 },
    vue3: { bytes: 1961, gzipBytes: 673, brotliBytes: 573 },
    vue2: { bytes: 2990, gzipBytes: 878, brotliBytes: 747 },
    'web-components': { bytes: 5346, gzipBytes: 1341, brotliBytes: 1171 },
  },
  Toggle: {
    react: { bytes: 4430, gzipBytes: 1315, brotliBytes: 1150 },
    vue3: { bytes: 5296, gzipBytes: 1385, brotliBytes: 1195 },
    vue2: { bytes: 7119, gzipBytes: 1646, brotliBytes: 1433 },
    'web-components': { bytes: 11351, gzipBytes: 2309, brotliBytes: 2019 },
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
