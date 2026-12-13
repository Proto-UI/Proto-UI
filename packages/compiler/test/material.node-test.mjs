import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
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

function compileFixture(exportName = 'MaterialHarness') {
  const fileName = fileURLToPath(fixtureUrl);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    project: fixtureConfig,
  });
  return produceComponentIR(program, { fileName, exportName, publicName: exportName });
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
  assert.deepEqual(parseOpaqueCssColor('rgb(255 0 0 / 100%)'), [1, 0, 0, 1]);
  for (const color of [
    'rgba(255, 0, 0, 0.999)',
    'color(srgb 0.5 0.25 1 / 99.99%)',
    'oklch(0.7 0.1 200 / 0.9999)',
    'rgb(255 0 0 / 1 / 0)',
  ]) assert.equal(parseOpaqueCssColor(color), null, color);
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

test('a failed media alternative withdraws the whole key without losing other observations', async () => {
  const listeners = new Map();
  let fail = true;
  let readable = true;
  const source = createDefaultWebPreferenceSource(undefined, {
    defaultView: {
      matchMedia(query) {
        return {
          get matches() {
            if (!readable && query === '(forced-colors: active)') throw new Error('offline');
            return query.endsWith(': no-preference)') || query === '(forced-colors: none)';
          },
          addEventListener(_type, fn) {
            listeners.set(query, fn);
            if (fail && query === '(prefers-reduced-transparency: reduce)')
              throw new Error('observation unavailable');
          },
          removeEventListener(_type, fn) {
            if (listeners.get(query) === fn) listeners.delete(query);
          },
        };
      },
    },
  });
  const transparency = 'preference.reducedTransparency';
  const colors = 'preference.forcedColors';
  const changes = [];
  const off = source.subscribe([transparency, colors], () => changes.push(source.get(colors)));
  assert.equal(source.get(transparency), 'unknown');
  assert.equal(source.get(colors), 'none');
  assert.deepEqual([...listeners.keys()].sort(), ['(forced-colors: active)', '(forced-colors: none)']);
  for (readable of [false, true]) {
    listeners.get('(forced-colors: active)')();
    await Promise.resolve();
  }
  assert.deepEqual(changes, ['unknown', 'none']);
  off();
  assert.equal(listeners.size, 0);
  fail = false;
  const release = source.subscribe([transparency], () => {});
  assert.equal(source.get(transparency), 'no-preference');
  release();
  assert.equal(listeners.size, 0);
});

test('producer rejects invalid preference keys, material rules without slots, and invalid candidates', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'proto-material-diag-'));
  try {
    writeFileSync(
      path.join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          paths: {
            '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS],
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
    // Values outside core's literal domains are rejected at the source, not later by the host snapshot.
    for (const [opts, material, code] of [
      [`{ source: { kind: 'not-a-source' } }`, `{ intent: 'adaptive-blur' }`, 'PUI_MATERIAL_SLOT'],
      [`{ paintReservation: 'maybe' }`, `{ intent: 'adaptive-blur' }`, 'PUI_MATERIAL_SLOT'],
      [
        `{}`,
        `{ intent: 'liquid-glass', variant: 'frosted', tint: 'red' }`,
        'PUI_MATERIAL_CANDIDATE',
      ],
      [
        `{}`,
        `{ intent: 'liquid-glass', deformation: { kind: 'press', phase: 'hovered' } }`,
        'PUI_MATERIAL_CANDIDATE',
      ],
      [`{}`, `{ intent: 'adaptive-blur', tone: 'sepia' }`, 'PUI_MATERIAL_CANDIDATE'],
    ]) {
      badCase(
        `import { definePrototype } from '@proto.ui/core/authoring';
         export const Bad = definePrototype({
           name: 'bad-domain',
           setup(def) {
             def.view.material(${opts} as never);
             def.rule({ when: () => true, material: ${material} as never });
             return (v) => v.el('div', {}, []);
           },
         });`,
        code
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('native targets diagnose unsupported material slices and preserve supported preference lowering', () => {
  const glassResult = compileFixture('GlassButton');
  assert.equal(glassResult.status, 'produced', JSON.stringify(glassResult.diagnostics));
  validateComponent(glassResult.component);

  const glassCaps = glassResult.component.capabilities;
  // Hand-built IR is held to core's portable material domains, not only to the meta keys.
  for (const [kind, spoil, pattern] of [
    ['material-rule', (cap) => delete cap.meta, /candidate/],
    [
      'material-rule',
      (cap) =>
        (cap.meta.candidate = {
          intent: 'liquid-glass',
          deformation: { kind: 'press', phase: 'hovered' },
        }),
      /candidate/,
    ],
    ['material', (cap) => (cap.meta.material = { source: { kind: 'not-a-source' } }), /slot/],
  ]) {
    const spoiled = structuredClone(glassResult.component);
    const cap = spoiled.capabilities.find((c) => c.kind === kind);
    assert.ok(cap);
    spoil(cap);
    assert.throws(
      () => validateComponent(spoiled),
      (err) => err.code === 'ir-shape' && pattern.test(err.message)
    );
  }
  const prefCap = glassCaps.find((c) => c.kind === 'preferences');
  assert.ok(prefCap);
  assert.throws(
    () => emitGpui(glassResult.component),
    (err) => {
      assert.equal(err.code, 'host-lowering');
      assert.deepEqual(err.source, prefCap.source);
      return true;
    }
  );
  const glassMatCap = glassCaps.find((cap) => cap.kind === 'material');
  assert.ok(glassMatCap);
  assert.throws(
    () => emitFlutter(glassResult.component),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, glassMatCap.source);
      return true;
    }
  );
  // Flutter can still realize the preference-only slice; the full material/observer
  // component above must fail explicitly instead of dropping those declarations.
  const preferenceOnly = structuredClone(glassResult.component);
  preferenceOnly.capabilities = preferenceOnly.capabilities.filter(
    (cap) => cap.kind === 'preferences'
  );
  preferenceOnly.observers = [];
  delete preferenceOnly.connections;
  assert.match(emitFlutter(preferenceOnly), /protoPreference/);

  const sceneResult = compileFixture('SceneSurface');
  assert.equal(sceneResult.status, 'produced', JSON.stringify(sceneResult.diagnostics));
  validateComponent(sceneResult.component);
  const sceneMatCap = sceneResult.component.capabilities.find((c) => c.kind === 'material');
  assert.ok(sceneMatCap);
  assert.throws(
    () => emitGpui(sceneResult.component),
    (err) => {
      assert.equal(err.code, 'host-lowering');
      assert.deepEqual(err.source, sceneMatCap.source);
      return true;
    }
  );
  assert.throws(
    () => emitFlutter(sceneResult.component),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, sceneMatCap.source);
      return true;
    }
  );

  const blurResult = compileFixture('BlurPanel');
  assert.equal(blurResult.status, 'produced', JSON.stringify(blurResult.diagnostics));
  validateComponent(blurResult.component);
  const blurMatCap = blurResult.component.capabilities.find((c) => c.kind === 'material');
  assert.ok(blurMatCap);
  assert.throws(
    () => emitGpui(blurResult.component),
    (err) => {
      assert.equal(err.code, 'host-lowering');
      assert.deepEqual(err.source, blurMatCap.source);
      return true;
    }
  );
  assert.throws(
    () => emitFlutter(blurResult.component),
    (error) => {
      assert.equal(error.code, 'host-lowering');
      assert.equal(error.category, 'backend-missing');
      assert.deepEqual(error.source, blurMatCap.source);
      return true;
    }
  );
});
