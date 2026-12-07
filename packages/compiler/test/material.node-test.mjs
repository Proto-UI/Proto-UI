import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitFlutter } from '../src/probes/flutter.ts';
import { emitQtQuick } from '../src/probes/qt-quick.ts';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import {
  createDefaultWebPreferenceSource,
  PreferenceObserver,
  preferenceSnapshot,
} from '../src/support/preferences.ts';
import { parseOpaqueCssColor, resolveMaterialPolicy } from '../src/support/material.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const fixtureUrl = new URL('./fixtures/authoring-material/material.proto.ts.txt', import.meta.url);
const fixtureConfig = fileURLToPath(
  new URL('./fixtures/authoring-material/tsconfig.json', import.meta.url)
);
const manifest = fileURLToPath(new URL('../targets/gpui/Cargo.toml', import.meta.url));
const generator = process.env.PROTO_UI_GPUI_GENERATOR;

function compileFixture(exportName = 'MaterialHarness') {
  const fileName = fileURLToPath(fixtureUrl);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    project: fixtureConfig,
  });
  return produceComponentIR(program, { fileName, exportName, publicName: exportName });
}

function receiveGpui(input) {
  return spawnSync(
    generator ?? 'cargo',
    generator ? [] : ['run', '--quiet', '--locked', '--manifest-path', manifest],
    { encoding: 'utf8', input: JSON.stringify(input) }
  );
}

function tamperBoth(input, mutate, code, rustText) {
  const copy = structuredClone(input);
  const site = mutate(copy.ir);
  assert.throws(
    () => validateComponent(copy.ir),
    (err) => {
      if (code) assert.equal(err.code, code, err.message);
      assert.deepEqual(err.source, site, err.message);
      return true;
    }
  );
  const res = receiveGpui(copy);
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /invalid-ir/);
  assert.ok(res.stderr.includes(`${site.file}:${site.start}-${site.end}`), res.stderr);
  if (rustText ?? code) assert.ok(res.stderr.includes(rustText ?? code), res.stderr);
}

test('resolveMaterialPolicy enforces optical eligibility, backend matching, preference fail-closed and fallbacks', () => {
  const baseSlot = {
    version: 2,
    shape: { kind: 'rounded-rect', geometry: 'style' },
    source: { kind: 'in-app-backdrop' },
    fallback: { fill: 'style', foreground: 'style' },
  };
  const okStyle = {
    provenance: 'post-patch-complete',
    fill: [0.9, 0.9, 0.9, 1],
    foreground: [0.1, 0.1, 0.1, 1],
    competingPaint: [],
  };
  const okGeometry = { width: 120, height: 40, radius: 12, dpr: 2, axisAligned: true };
  const okPrefs = {
    reducedTransparency: 'no-preference',
    reducedMotion: 'no-preference',
    contrast: 'no-preference',
    forcedColors: 'none',
  };
  const okSource = {
    kind: 'in-app-backdrop',
    current: true,
    sameScope: true,
    excludesOwnOutput: true,
  };
  const selfOptical = {
    backend: 'self-optical',
    profile: 'glass-v1',
    ready: true,
    sourceKind: 'in-app-backdrop',
    staticSupported: true,
    pressDeformationSupported: true,
    variants: ['regular'],
    styleTintVariants: ['regular'],
    tones: [],
    maxSurfacePixels: 1_000_000,
  };
  const liquidPress = {
    intent: 'liquid-glass',
    variant: 'regular',
    tint: 'style-fill',
    deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
  };

  const baseInput = {
    slot: baseSlot,
    candidates: [liquidPress],
    finalStyle: okStyle,
    geometry: okGeometry,
    preferences: okPrefs,
    source: okSource,
    provider: selfOptical,
  };

  const removed = resolveMaterialPolicy({ ...baseInput, slot: null });
  assert.equal(removed.decision, 'removed');

  const eligible = resolveMaterialPolicy(baseInput);
  assert.equal(eligible.decision, 'eligible');
  assert.equal(eligible.selectedBackend, 'self-optical');
  assert.equal(eligible.effectiveMotion, 'press');

  // Unknown or reduced motion keeps static optical eligibility when other preferences permit it.
  const reducedMotion = resolveMaterialPolicy({
    ...baseInput,
    preferences: { ...okPrefs, reducedMotion: 'reduce' },
  });
  assert.equal(reducedMotion.decision, 'eligible');
  assert.equal(reducedMotion.effectiveMotion, 'static');
  assert.deepEqual(reducedMotion.overrides, ['reduced-motion']);

  const unknownMotion = resolveMaterialPolicy({
    ...baseInput,
    preferences: { ...okPrefs, reducedMotion: 'unknown' },
  });
  assert.equal(unknownMotion.decision, 'eligible');
  assert.equal(unknownMotion.effectiveMotion, 'static');
  assert.deepEqual(unknownMotion.overrides, ['unknown-motion']);

  // Reduced transparency, forced colors, contrast overrides, or unknown values fail closed to opaque fallback.
  for (const patch of [
    { reducedTransparency: 'reduce' },
    { reducedTransparency: 'unknown' },
    { contrast: 'more' },
    { contrast: 'unknown' },
    { forcedColors: 'active' },
    { forcedColors: 'unknown' },
  ]) {
    const blocked = resolveMaterialPolicy({
      ...baseInput,
      preferences: { ...okPrefs, ...patch },
    });
    assert.equal(blocked.decision, 'opaque-fallback');
    assert.deepEqual(blocked.diagnostics, ['transparency-or-contrast-override']);
  }

  // Liquid-glass must NEVER fall back onto browser-compositor backdrop-filter emulation.
  const wrongBackend = resolveMaterialPolicy({
    ...baseInput,
    provider: { ...selfOptical, backend: 'browser-compositor', tones: ['system'] },
  });
  assert.equal(wrongBackend.decision, 'opaque-fallback');
  assert.deepEqual(wrongBackend.diagnostics, ['intent-backend-mismatch']);

  // Adaptive blur works on browser-compositor with in-app-backdrop, not owned-scene.
  const blurOk = resolveMaterialPolicy({
    ...baseInput,
    candidates: [{ intent: 'adaptive-blur', tone: 'light' }],
    provider: { ...selfOptical, backend: 'browser-compositor', tones: ['light'] },
  });
  assert.equal(blurOk.decision, 'eligible');
  assert.equal(blurOk.selectedBackend, 'browser-compositor');
  assert.equal(blurOk.effectiveMotion, 'static');

  const blurOwnedRejected = resolveMaterialPolicy({
    ...baseInput,
    slot: { ...baseSlot, source: { kind: 'owned-scene', slot: 'hero' } },
    source: { ...okSource, kind: 'owned-scene', slot: 'hero' },
    candidates: [{ intent: 'adaptive-blur', tone: 'light' }],
    provider: {
      ...selfOptical,
      backend: 'browser-compositor',
      sourceKind: 'owned-scene',
      tones: ['light'],
    },
  });
  assert.equal(blurOwnedRejected.decision, 'opaque-fallback');
  assert.deepEqual(blurOwnedRejected.diagnostics, ['intent-backend-mismatch']);

  // Candidate conflict and withdrawal.
  const conflict = resolveMaterialPolicy({
    ...baseInput,
    candidates: [{ intent: 'liquid-glass' }, { intent: 'adaptive-blur' }],
  });
  assert.equal(conflict.decision, 'opaque-fallback');
  assert.deepEqual(conflict.diagnostics, ['material-candidate-conflict']);

  const empty = resolveMaterialPolicy({ ...baseInput, candidates: [] });
  assert.equal(empty.decision, 'opaque-fallback');
  assert.deepEqual(empty.diagnostics, ['no-active-material-candidate']);

  // Non-opaque or competing paint is unavailable.
  const transparentBg = resolveMaterialPolicy({
    ...baseInput,
    finalStyle: { ...okStyle, fill: null },
  });
  assert.equal(transparentBg.decision, 'unavailable');
  assert.deepEqual(transparentBg.diagnostics, ['unresolved-owned-opaque-fallback']);

  const competing = resolveMaterialPolicy({
    ...baseInput,
    finalStyle: { ...okStyle, competingPaint: ['background-image'] },
  });
  assert.equal(competing.decision, 'unavailable');

  // paintReservation: 'required' gates eligibility.
  const needsReservation = resolveMaterialPolicy({
    ...baseInput,
    slot: { ...baseSlot, paintReservation: 'required' },
  });
  assert.equal(needsReservation.decision, 'opaque-fallback');
  assert.deepEqual(needsReservation.diagnostics, ['paint-reservation-unavailable']);

  // Style tint checks reject non-supporting providers cleanly.
  const noTint = resolveMaterialPolicy({
    ...baseInput,
    provider: { ...selfOptical, styleTintVariants: [] },
  });
  assert.equal(noTint.decision, 'opaque-fallback');
  assert.deepEqual(noTint.diagnostics, ['style-tint-unavailable']);

  // Pixel budget and transform alignment gates.
  const huge = resolveMaterialPolicy({
    ...baseInput,
    geometry: { ...okGeometry, width: 2000, height: 2000 },
  });
  assert.equal(huge.decision, 'opaque-fallback');
  assert.deepEqual(huge.diagnostics, ['geometry-or-provider-budget-unavailable']);

  const rotated = resolveMaterialPolicy({
    ...baseInput,
    geometry: { ...okGeometry, axisAligned: false },
  });
  assert.equal(rotated.decision, 'opaque-fallback');

  // CSS opaque color parser handles rgb/rgba/color(srgb)/oklch.
  assert.deepEqual(parseOpaqueCssColor('rgb(255, 0, 0)'), [1, 0, 0, 1]);
  assert.equal(parseOpaqueCssColor('rgba(255, 0, 0, 0.5)'), null);
  assert.deepEqual(parseOpaqueCssColor('color(srgb 0.5 0.25 1)'), [0.5, 0.25, 1, 1]);
  assert.ok(parseOpaqueCssColor('oklch(0.7 0.1 200)') !== null);
});

test('DocumentPreferenceSource requires affirmative single match and leaks zero listeners', async () => {
  const listeners = new Map();
  const state = new Map([
    ['(prefers-reduced-motion: no-preference)', true],
    ['(prefers-reduced-motion: reduce)', false],
    // Conflicting matches report unknown instead of assuming no-preference.
    ['(prefers-contrast: no-preference)', true],
    ['(prefers-contrast: more)', true],
  ]);
  const doc = {
    defaultView: {
      matchMedia(query) {
        const set = new Set();
        listeners.set(query, set);
        return {
          get matches() {
            return state.get(query) === true;
          },
          addEventListener(_type, fn) {
            set.add(fn);
          },
          removeEventListener(_type, fn) {
            set.delete(fn);
          },
        };
      },
    },
  };
  const source = createDefaultWebPreferenceSource(undefined, doc);
  assert.ok(source);
  assert.equal(source.get('preference.reducedMotion'), 'no-preference');
  assert.equal(source.get('preference.contrast'), 'unknown');
  assert.equal(source.get('preference.forcedColors'), 'unknown');

  const snapshot = preferenceSnapshot(source, ['preference.reducedMotion']);
  assert.equal(snapshot['preference.reducedMotion'], 'no-preference');
  assert.equal(snapshot['preference.reducedTransparency'], 'unknown');

  const ac = new AbortController();
  const observed = [];
  const observer = new PreferenceObserver(['preference.reducedMotion']);
  observer.attach({ ownerDocument: doc }, ac.signal, (vals) => observed.push(vals), source);
  assert.deepEqual(observed, [['no-preference']]);
  // Only reduced-motion queries should hold active listeners.
  assert.ok((listeners.get('(prefers-reduced-motion: reduce)')?.size ?? 0) > 0);
  assert.equal(listeners.get('(prefers-contrast: more)')?.size ?? 0, 0);

  state.set('(prefers-reduced-motion: no-preference)', false);
  state.set('(prefers-reduced-motion: reduce)', true);
  for (const fn of listeners.get('(prefers-reduced-motion: reduce)')) fn();
  await new Promise((done) => queueMicrotask(done));
  assert.deepEqual(observed, [['no-preference'], ['reduce']]);

  ac.abort();
  for (const set of listeners.values()) assert.equal(set.size, 0);
});

test('producer rejects invalid preference keys, material rules without slots, and invalid candidates', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'proto-material-diag-'));
  try {
    writeFileSync(
      path.join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          paths: {
            '@proto.ui/core/authoring': [
              path.join(repoRoot, 'packages/compiler/prelude/authoring.d.ts'),
            ],
          },
        },
        files: ['bad.proto.ts.txt'],
      })
    );
    const badCase = (sourceText, expectedCode) => {
      const fileName = path.join(dir, 'bad.proto.ts.txt');
      writeFileSync(fileName, sourceText);
      const program = createProtoProgram({
        rootNames: [fileName],
        currentDirectory: dir,
        project: path.join(dir, 'tsconfig.json'),
      });
      const result = produceComponentIR(program, {
        fileName,
        exportName: 'Bad',
        publicName: 'Bad',
      });
      assert.notEqual(result.status, 'produced');
      assert.ok(
        result.diagnostics.some((d) => d.code === expectedCode),
        JSON.stringify(result.diagnostics)
      );
    };

    badCase(
      `import { definePrototype } from '@proto.ui/core/authoring';
       export const Bad = definePrototype({
         name: 'bad-pref',
         setup(def) {
           def.meta.preference('preference.bogus' as 'preference.reducedMotion');
           return (v) => v.el('div', {}, []);
         },
       });`,
      'PUI_PREFERENCE_KEY'
    );
    badCase(
      `import { definePrototype } from '@proto.ui/core/authoring';
       export const Bad = definePrototype({
         name: 'bad-rule',
         setup(def) {
           def.rule({ when: () => true, material: { intent: 'liquid-glass' } });
           return (v) => v.el('div', {}, []);
         },
       });`,
      'PUI_MATERIAL_SLOT'
    );
    badCase(
      `import { definePrototype } from '@proto.ui/core/authoring';
       export const Bad = definePrototype({
         name: 'bad-slot',
         setup(def) {
           def.view.material({ source: { kind: 'owned-scene', slot: '   ' } });
           return (v) => v.el('div', {}, []);
         },
       });`,
      'PUI_MATERIAL_SLOT'
    );
    badCase(
      `import { definePrototype } from '@proto.ui/core/authoring';
       export const Bad = definePrototype({
         name: 'bad-cand',
         setup(def) {
           def.view.material({ source: { kind: 'in-app-backdrop' } });
           def.rule({ when: () => true, material: { intent: 'liquid-glass', tone: 'dark' } as never });
           return (v) => v.el('div', {}, []);
         },
       });`,
      'PUI_MATERIAL_CANDIDATE'
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('TypeScript, GPUI Rust, and probes validate preferences and material feedback independently', async () => {
  const glassResult = compileFixture('GlassButton');
  assert.equal(glassResult.status, 'produced', JSON.stringify(glassResult.diagnostics));
  validateComponent(glassResult.component);

  const wire = JSON.parse(await emitGpui(glassResult.component, { generator: '/usr/bin/tee' }));
  // Valid wire reaches host-lowering at exact source span.
  const validOut = receiveGpui(wire);
  assert.equal(validOut.status, 1, validOut.stderr);
  assert.match(validOut.stderr, /host-lowering/);
  assert.deepEqual(JSON.parse(validOut.stderr).source, wire.ir.presentation[0].source);

  const prefOnly = structuredClone(wire);
  delete prefOnly.ir.presentation;
  delete prefOnly.ir.materialRules;
  const prefOut = receiveGpui(prefOnly);
  assert.equal(prefOut.status, 1, prefOut.stderr);
  assert.match(prefOut.stderr, /host-lowering/);
  assert.deepEqual(JSON.parse(prefOut.stderr).source, wire.ir.traits.preferences.source);

  // Tampering preferences, material slot, callback signature, or materialRules fails both TS and Rust with source spans.
  tamperBoth(
    wire,
    (ir) => {
      ir.traits.preferences.items[1].key = ir.traits.preferences.items[0].key;
      return ir.traits.preferences.items[1].source;
    },
    'duplicate-binding',
    'duplicate preference key'
  );
  tamperBoth(
    wire,
    (ir) => {
      ir.actions.push({ name: 'leakPref', fn: ir.traits.preferences.publish });
      return ir.traits.preferences.source;
    },
    'illegal-effect',
    'preference publication is private'
  );
  tamperBoth(
    wire,
    (ir) => {
      ir.presentation[0].material.source.slot = ' ';
      return ir.presentation[0].source;
    },
    'ir-shape',
    'unknown field `slot`'
  );
  tamperBoth(
    wire,
    (ir) => {
      ir.materialRules[0].candidate.variant = 'bogus';
      return ir.materialRules[0].source;
    },
    'ir-shape',
    'ir-shape: invalid liquid-glass variant'
  );
  const sceneResult = compileFixture('SceneSurface');
  assert.equal(sceneResult.status, 'produced');
  const sceneWire = JSON.parse(
    await emitGpui(sceneResult.component, { generator: '/usr/bin/tee' })
  );
  tamperBoth(
    sceneWire,
    (ir) => {
      ir.presentation[0].material.source.slot = '   ';
      return ir.presentation[0].source;
    },
    'ir-shape',
    'owned-scene material source requires a nonempty slot'
  );
  tamperBoth(
    wire,
    (ir) => {
      delete ir.presentation;
      return ir.materialRules[0].source;
    },
    'ir-shape',
    'material rules require a material declaration'
  );

  // Probes refuse preferences/material with source-bound diagnostics.
  const blurResult = compileFixture('BlurPanel');
  assert.equal(blurResult.status, 'produced');
  for (const emit of [emitFlutter, emitQtQuick]) {
    assert.throws(
      () => emit(glassResult.component),
      (err) => {
        assert.deepEqual(err.source, glassResult.component.presentation[0].source);
        return true;
      }
    );
    assert.throws(
      () => emit(blurResult.component),
      (err) => {
        assert.deepEqual(err.source, blurResult.component.presentation[0].source);
        return true;
      }
    );
  }
});
