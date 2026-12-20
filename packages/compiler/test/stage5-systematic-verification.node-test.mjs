// Compiler 99 Stage 5 Systematic Verification Suite (C47-C51) — PR Core Lane.
//
// Satisfies #2519 Stage 5 acceptance contracts:
//   - C47: Deterministic seeded AST generator for well-typed valid Proto 0.4 programs +
//          strictly separated explicit-rejection negative corpus with full replay metadata.
//   - C48: Multi-target differential execution comparing Independent Expected Model,
//          Reference interpreter, React Adapter (where supported), and real compiled
//          React, Vue 3, Vue 2, and Web Components (plus GPUI/Flutter emission audit),
//          recording per-event raw traces and explicitly separating allowed host differences.
//   - C49: Semantics-preserving metamorphic transforms (alpha renaming, branch inversion &
//          independent statement reordering, pure helper extraction/inlining, equivalent
//          composition structuring) + inequivalent negative controls across Reference + 4 Web targets.
//   - C50: Deterministic multi-axis counterexample minimizer (schedule, components, dependencies,
//          statements, expressions) preserving type-validity and exact failure signature,
//          retaining original input + full reduction trace.
//   - C51: AST-based generated-code mutation testing across all 7 required semantic classes
//          (commit order, missed observer, stale owner/view epoch, capture identity, response
//          deadline, task continuation, value semantics) + explicit equivalent mutants and
//          open killed/equivalent/survived/unrun reporting.
//
// Scale seed depth via `PUI_FUZZ_SEEDS=<N>` and `PUI_FUZZ_BASE_SEED=<hex>`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { emitVue3 } from '../src/targets/vue3.ts';
import { lowerReference } from './reference/lower.mjs';
import { deepSame, parseFuzzConfig, stripIrSpans } from './fixtures/stage5/prng.mjs';
import {
  emitProgramSource,
  generateAsyncTasksSpec,
  generateCaptureConstraintSpec,
  generateCompositionContextSpec,
  generateNegativeCorpus,
  generateValidCorpus,
  generateValuesBranchesSpec,
  generateViewInputSpec,
} from './fixtures/stage5/ast-program-generator.mjs';
import {
  ALLOWED_HOST_DIFFERENCES,
  closeHappyDom,
  compileAuthoredSource,
  mountWebTarget,
  readValuesSnapshot,
  runAsyncTasksDifferential,
  runCaptureConstraintDifferential,
  runCompositionContextDifferential,
  runValuesBranchesDifferential,
  runViewInputDifferential,
  WEB_EMITTERS,
} from './fixtures/stage5/differential-runner.mjs';
import {
  buildCompositionMetamorphicVariant,
  buildInequivalentControls,
  buildValuesMetamorphicVariants,
} from './fixtures/stage5/metamorphic-transforms.mjs';
import { minimizeCounterexample } from './fixtures/stage5/counterexample-minimizer.mjs';
import {
  mutateCaptureIdentity,
  mutateCommitOrder,
  mutateEquivalentBooleanTautology,
  mutateEquivalentStringSplit,
  mutateMissedObserver,
  mutateResponseDeadline,
  mutateStaleOwnerEpoch,
  mutateTaskContinuationPolicy,
  mutateValueObjectIs,
  mutateValueStructuralEquals,
  summarizeMutationResults,
} from './fixtures/stage5/generated-mutation-suite.mjs';

test.after(() => closeHappyDom());

const FUZZ_CONFIG = parseFuzzConfig();
const WEB_TARGETS = ['react', 'vue3', 'vue2', 'web-components'];

// ============================================================================
// C47: Type-correct random Proto programs + strictly separated negative corpus
// ============================================================================

test('C47: deterministic seeded AST generator produces valid typed programs with replay records and separate negative corpus', async (t) => {
  // Reject malformed/non-finite fuzz config values before any clamping or bit coercion.
  for (const badSeeds of ['-Infinity', 'Infinity', 'NaN', '0', '-3', '1.5', 'not-a-number']) {
    assert.throws(
      () => parseFuzzConfig({ PUI_FUZZ_SEEDS: badSeeds }),
      /Invalid PUI_FUZZ_SEEDS/,
      `parseFuzzConfig must reject PUI_FUZZ_SEEDS=${badSeeds}`
    );
  }
  for (const badBase of ['not-a-number', 'Infinity', '-Infinity', '-1', '1.5']) {
    assert.throws(
      () => parseFuzzConfig({ PUI_FUZZ_BASE_SEED: badBase }),
      /Invalid PUI_FUZZ_BASE_SEED/,
      `parseFuzzConfig must reject PUI_FUZZ_BASE_SEED=${badBase}`
    );
  }

  const corpusA = generateValidCorpus(FUZZ_CONFIG);
  const corpusB = generateValidCorpus(FUZZ_CONFIG);
  assert.equal(corpusA.length, FUZZ_CONFIG.seedCount * 5, '5 archetypes per seed');
  assert.equal(corpusB.length, corpusA.length);

  const archetypeCounts = {};
  for (let i = 0; i < corpusA.length; i += 1) {
    const a = corpusA[i];
    const b = corpusB[i];
    // Deterministic replay invariance
    assert.equal(a.replay.version, FUZZ_CONFIG.suiteVersion);
    assert.equal(a.replay.seed, b.replay.seed);
    assert.equal(a.replay.sourceHash, b.replay.sourceHash, `seed replay hash mismatch @${i}`);
    assert.equal(a.sourceText, b.sourceText, `seed replay source mismatch @${i}`);
    assert.deepEqual(a.replay.schedule, b.replay.schedule, `seed replay schedule mismatch @${i}`);

    // Every generated valid program MUST compile & validate cleanly
    const ir = compileAuthoredSource(a.sourceText, a.spec.publicName);
    assert.equal(ir.version, 6);
    archetypeCounts[a.spec.archetype] = (archetypeCounts[a.spec.archetype] ?? 0) + 1;
  }

  // Strictly separated negative corpus: every negative case MUST be explicitly rejected
  const negatives = generateNegativeCorpus(FUZZ_CONFIG);
  assert.ok(negatives.length >= 7, 'expected at least 7 distinct negative rejection cases');

  for (const neg of negatives) {
    if (neg.stage === 'produce') {
      const produced = compileAuthoredSource(neg.sourceText, `Neg_${neg.name}`, {
        allowFailure: true,
      });
      assert.equal(
        produced.status,
        'unavailable',
        `negative case ${neg.name} must be rejected at producer stage`
      );
      assert.ok(
        produced.diagnostics.some((d) => d.category === neg.expectedCategory),
        `negative case ${neg.name} expected category ${neg.expectedCategory}, got ${JSON.stringify(produced.diagnostics)}`
      );
    } else if (neg.stage === 'emit') {
      const ir = compileAuthoredSource(neg.sourceText, `Neg_${neg.name}`);
      assert.throws(
        () => emitVue3(ir),
        (err) => err instanceof Error && err.message.length > 0,
        `negative case ${neg.name} must fail closed on unsupported target ${neg.target}`
      );
    } else if (neg.stage === 'runtime') {
      const ir = compileAuthoredSource(neg.sourceText, `Neg_${neg.name}`);
      assert.throws(
        () => lowerReference(ir)({}),
        (err) => err?.code === neg.expectedErrorCode,
        `negative case ${neg.name} must throw ${neg.expectedErrorCode} on reference`
      );
    }
  }

  t.diagnostic(
    `C47 summary: baseSeed=0x${FUZZ_CONFIG.baseSeed.toString(16)} seeds=${FUZZ_CONFIG.seedCount} ` +
      `validPrograms=${corpusA.length} archetypes=${JSON.stringify(archetypeCounts)} ` +
      `negativePrograms=${negatives.length}`
  );
});

// ============================================================================
// C48: Multi-target differential execution testing (Independent Expected Model,
// Reference, React Adapter, React, Vue 3, Vue 2, Web Components, GPUI/Flutter audit)
// ============================================================================

test('C48: multi-target differential execution matches independent expected model, reference, adapter, and all compiled targets', async (t) => {
  const corpus = generateValidCorpus(FUZZ_CONFIG);
  const diffStats = {
    programsExecuted: 0,
    totalEventsChecked: 0,
    adapterChecked: 0,
    reentryChecked: 0,
    nativeEmitted: { gpui: 0, flutter: 0 },
    nativeFailClosed: { gpui: 0, flutter: 0 },
  };

  // Documented host-difference boundary must stay explicit and non-empty
  assert.ok(Object.keys(ALLOWED_HOST_DIFFERENCES).length >= 5);

  for (const entry of corpus) {
    const { spec, sourceText, schedule, replay } = entry;
    const tag = `${spec.archetype}[seed=0x${replay.seed.toString(16)}]`;

    if (spec.archetype === 'values-branches-actions') {
      // Run React Adapter parity on the first 2 seeds to keep PR runtime fast while proving adapter parity
      const runAdapter = spec.index < 2;
      const result = await runValuesBranchesDifferential(spec, sourceText, schedule, {
        includeRollback: true,
        includeReentry: spec.index < 2,
        includeReactAdapter: runAdapter,
        includeNativeAudit: true,
        targets: WEB_TARGETS,
      });

      assert.deepEqual(
        result.diffs.referenceVsExpected,
        [],
        `${tag}: reference diverged from independent model: ${JSON.stringify(result.diffs.referenceVsExpected)}`
      );
      if (runAdapter) {
        assert.deepEqual(
          result.diffs.adapterVsExpected,
          [],
          `${tag}: React Adapter diverged from independent model: ${JSON.stringify(result.diffs.adapterVsExpected)}`
        );
        diffStats.adapterChecked += 1;
      }
      for (const target of WEB_TARGETS) {
        assert.deepEqual(
          result.diffs.targetsVsExpected[target],
          [],
          `${tag} (${target}): diverged from independent model: ${JSON.stringify(result.diffs.targetsVsExpected[target])}`
        );
        assert.deepEqual(
          result.diffs.targetsVsReference[target],
          [],
          `${tag} (${target}): diverged from reference model: ${JSON.stringify(result.diffs.targetsVsReference[target])}`
        );
        if (spec.index < 2) {
          const re = result.reentryResults[target];
          assert.equal(re.outerStatus, 'committed', `${tag} (${target}): reentry outer committed`);
          assert.equal(
            re.listenerSawCommittedCount,
            re.outerValue,
            `${tag} (${target}): listener must observe committed state before reentry`
          );
          assert.equal(
            re.queuedStatus,
            'queued',
            `${tag} (${target}): reentrant action must queue`
          );
          assert.equal(
            re.completionStatus,
            'committed',
            `${tag} (${target}): queued action commits`
          );
          assert.equal(
            re.finalTag,
            'reentered',
            `${tag} (${target}): queued action effect applied`
          );
          diffStats.reentryChecked += 1;
        }
      }
      for (const nativeTarget of ['gpui', 'flutter']) {
        if (result.nativeAudit[nativeTarget].status === 'emitted') {
          diffStats.nativeEmitted[nativeTarget] += 1;
        } else {
          diffStats.nativeFailClosed[nativeTarget] += 1;
        }
      }
      diffStats.programsExecuted += 1;
      diffStats.totalEventsChecked += result.expectedTrace.length;
    } else if (spec.archetype === 'async-tasks-lifecycle') {
      // Run first 3 seeds (covers all 3 policy pairs: latest/serial, serial/parallel, parallel/latest)
      if (spec.index >= 3) continue;
      const result = await runAsyncTasksDifferential(spec, sourceText, schedule, {
        includeReactAdapter: spec.index === 0,
        targets: WEB_TARGETS,
      });
      assert.deepEqual(
        result.diffs.referenceVsExpected,
        [],
        `${tag}: reference diverged: ${JSON.stringify(result.diffs.referenceVsExpected)}`
      );
      if (spec.index === 0) {
        assert.deepEqual(
          result.diffs.adapterVsExpected,
          [],
          `${tag}: React Adapter async task parity diverged: ${JSON.stringify(result.diffs.adapterVsExpected)}`
        );
        diffStats.adapterChecked += 1;
      }
      for (const target of WEB_TARGETS) {
        assert.deepEqual(
          result.diffs.targetsVsExpected[target],
          [],
          `${tag} (${target}): async task diverged from model: ${JSON.stringify(result.diffs.targetsVsExpected[target])}`
        );
        assert.deepEqual(
          result.diffs.targetsVsReference[target],
          [],
          `${tag} (${target}): async task diverged from reference: ${JSON.stringify(result.diffs.targetsVsReference[target])}`
        );
      }
      for (const nativeTarget of ['gpui', 'flutter']) {
        assert.equal(
          result.nativeAudit[nativeTarget].status,
          'emitted',
          `${tag} (${nativeTarget}): expected async task archetype to emit natively, got ${JSON.stringify(result.nativeAudit[nativeTarget])}`
        );
        diffStats.nativeEmitted[nativeTarget] += 1;
      }
      diffStats.programsExecuted += 1;
      diffStats.totalEventsChecked += result.expectedTrace.length;
    } else if (spec.archetype === 'composition-context-keys') {
      if (spec.index >= 3) continue;
      const result = await runCompositionContextDifferential(spec, sourceText, schedule, {
        targets: WEB_TARGETS,
      });
      assert.deepEqual(result.diffs.referenceVsExpected, [], `${tag}: reference diverged`);
      for (const target of WEB_TARGETS) {
        assert.deepEqual(
          result.diffs.targetsVsExpected[target],
          [],
          `${tag} (${target}): composition/context diverged from model: ${JSON.stringify(result.diffs.targetsVsExpected[target])}`
        );
        assert.deepEqual(
          result.diffs.targetsVsReference[target],
          [],
          `${tag} (${target}): composition/context diverged from reference`
        );
      }
      for (const nativeTarget of ['gpui', 'flutter']) {
        if (result.nativeAudit[nativeTarget].status === 'emitted') {
          diffStats.nativeEmitted[nativeTarget] += 1;
        } else {
          diffStats.nativeFailClosed[nativeTarget] += 1;
        }
      }
      diffStats.programsExecuted += 1;
      diffStats.totalEventsChecked += result.expectedTrace.length;
    } else if (spec.archetype === 'view-owner-input-response') {
      if (spec.index >= 3) continue;
      const result = await runViewInputDifferential(spec, sourceText, schedule, {
        targets: WEB_TARGETS,
      });
      assert.deepEqual(
        result.diffs.referenceVsExpected,
        [],
        `${tag}: view/input reference diverged: ${JSON.stringify(result.diffs.referenceVsExpected)}`
      );
      for (const target of WEB_TARGETS) {
        assert.deepEqual(
          result.diffs.targetsVsExpected[target],
          [],
          `${tag} (${target}): view/input diverged from model: ${JSON.stringify(result.diffs.targetsVsExpected[target])}`
        );
        assert.deepEqual(
          result.diffs.targetsVsReference[target],
          [],
          `${tag} (${target}): view/input diverged from reference`
        );
      }
      diffStats.programsExecuted += 1;
      diffStats.totalEventsChecked += result.expectedTrace.length;
    } else if (spec.archetype === 'capture-identity-and-constraints') {
      if (spec.index >= 3) continue;
      const result = await runCaptureConstraintDifferential(spec, sourceText, schedule, {
        targets: WEB_TARGETS,
      });
      assert.deepEqual(
        result.diffs.referenceVsExpected,
        [],
        `${tag}: capture reference diverged from expected model: ${JSON.stringify(result.diffs.referenceVsExpected)}`
      );
      for (const target of WEB_TARGETS) {
        assert.deepEqual(
          result.diffs.targetsVsExpected[target],
          [],
          `${tag} (${target}): capture/constraints diverged from model: ${JSON.stringify(result.diffs.targetsVsExpected[target])}`
        );
        assert.deepEqual(
          result.diffs.targetsVsReference[target],
          [],
          `${tag} (${target}): capture diverged from reference: ${JSON.stringify(result.diffs.targetsVsReference[target])}`
        );
      }
      diffStats.programsExecuted += 1;
      diffStats.totalEventsChecked += result.expectedTrace.length;
    }
  }

  t.diagnostic(`C48 summary: ${JSON.stringify(diffStats)}`);
});

// ============================================================================
// C49: Metamorphic testing (equivalent transforms + inequivalent negative controls)
// ============================================================================

test('C49: semantics-preserving metamorphic transforms match across Reference and all 4 Web targets while inequivalent controls are rejected', async (t) => {
  const baseSeed = FUZZ_CONFIG.baseSeed ^ 0x49494949;
  const { spec: baseSpec, schedule } = generateValuesBranchesSpec(baseSeed, 90);
  const baseSource = emitProgramSource(baseSpec);
  const baseResult = await runValuesBranchesDifferential(baseSpec, baseSource, schedule, {
    includeRollback: false,
    includeReentry: false,
    includeReactAdapter: false,
    includeNativeAudit: false,
    targets: WEB_TARGETS,
  });
  assert.deepEqual(baseResult.diffs.referenceVsExpected, []);
  const baseIrJson = JSON.stringify(stripIrSpans(baseResult.irAuthored));

  const variants = buildValuesMetamorphicVariants(baseSpec, baseSeed);
  assert.equal(variants.length, 5, '4 core transform families + combined variant');

  for (const variant of variants) {
    assert.ok(variant.precondition.length > 20, `${variant.name}: precondition must be documented`);
    assert.notEqual(variant.sourceText, baseSource, `${variant.name}: source text must change`);
    const result = await runValuesBranchesDifferential(variant.spec, variant.sourceText, schedule, {
      includeRollback: false,
      includeReentry: false,
      includeReactAdapter: false,
      includeNativeAudit: false,
      targets: WEB_TARGETS,
    });
    const variantIrJson = JSON.stringify(stripIrSpans(result.irAuthored));
    assert.notEqual(
      variantIrJson,
      baseIrJson,
      `${variant.name}: span-stripped IR must genuinely change`
    );
    assert.deepEqual(
      result.referenceTrace,
      baseResult.referenceTrace,
      `${variant.name}: reference trace must match baseline`
    );
    for (const target of WEB_TARGETS) {
      assert.deepEqual(
        result.targetTraces[target],
        baseResult.targetTraces[target],
        `${variant.name} (${target}): target trace must match baseline`
      );
      assert.deepEqual(
        result.diffs.targetsVsExpected[target],
        [],
        `${variant.name} (${target}): must match independent expected model`
      );
    }
  }

  // Also test equivalent composition structuring on Archetype C (keyed child + Context)
  const { spec: compSpec, schedule: compSchedule } = generateCompositionContextSpec(
    baseSeed + 7,
    91
  );
  const compBaseSource = emitProgramSource(compSpec);
  const compBase = await runCompositionContextDifferential(compSpec, compBaseSource, compSchedule, {
    targets: WEB_TARGETS,
  });
  assert.deepEqual(
    compBase.diffs.referenceVsExpected,
    [],
    'composition baseline reference must match independent expected model'
  );
  for (const target of WEB_TARGETS) {
    assert.deepEqual(
      compBase.diffs.targetsVsExpected[target],
      [],
      `composition baseline (${target}) must match independent expected model`
    );
    assert.deepEqual(
      compBase.diffs.targetsVsReference[target],
      [],
      `composition baseline (${target}) must match reference`
    );
  }
  const compVariant = buildCompositionMetamorphicVariant(compSpec, baseSeed + 8);
  assert.notEqual(compVariant.sourceText, compBaseSource);
  const compVarRes = await runCompositionContextDifferential(
    compVariant.spec,
    compVariant.sourceText,
    compSchedule,
    { targets: WEB_TARGETS }
  );
  assert.notEqual(
    JSON.stringify(stripIrSpans(compVarRes.ir)),
    JSON.stringify(stripIrSpans(compBase.ir)),
    'composition wrapper variant must alter span-stripped IR'
  );
  assert.deepEqual(compVarRes.diffs.referenceVsExpected, []);
  assert.deepEqual(compVarRes.referenceTrace, compBase.referenceTrace);
  for (const target of WEB_TARGETS) {
    assert.deepEqual(compVarRes.diffs.targetsVsExpected[target], []);
    assert.deepEqual(compVarRes.diffs.targetsVsReference[target], []);
    assert.deepEqual(compVarRes.targetTraces[target], compBase.targetTraces[target]);
  }

  // Inequivalent negative controls MUST be caught by Reference + all 4 Web targets!
  // Use a deterministic schedule guaranteed to hit both then-branch & observer ordering.
  const controlSpec = structuredClone(baseSpec);
  controlSpec.branchCond = {
    kind: 'cmp',
    op: '>',
    left: { kind: 'var', name: 'delta' },
    right: { kind: 'num', value: 0 },
  };
  controlSpec.thenDeltaExpr = {
    kind: 'bin',
    op: '+',
    left: { kind: 'var', name: 'count' },
    right: { kind: 'var', name: 'delta' },
  };
  controlSpec.elseDeltaExpr = {
    kind: 'bin',
    op: '-',
    left: { kind: 'var', name: 'count' },
    right: { kind: 'var', name: 'delta' },
  };
  controlSpec.scoreExpr = {
    kind: 'bin',
    op: '+',
    left: { kind: 'var', name: 'count' },
    right: { kind: 'var', name: 'second' },
  };
  const controlSchedule = [
    { kind: 'action', name: 'step', args: [2, 'p1'] },
    { kind: 'action', name: 'step', args: [-1, 'p2'] },
  ];
  const controlBaseline = await runValuesBranchesDifferential(
    controlSpec,
    emitProgramSource(controlSpec),
    controlSchedule,
    {
      includeRollback: false,
      includeReentry: false,
      includeReactAdapter: false,
      includeNativeAudit: false,
      targets: WEB_TARGETS,
    }
  );
  assert.deepEqual(controlBaseline.diffs.referenceVsExpected, []);
  for (const target of WEB_TARGETS) {
    assert.deepEqual(controlBaseline.diffs.targetsVsExpected[target], []);
  }

  const controls = buildInequivalentControls(controlSpec, baseSeed + 99);
  for (const ctrl of controls) {
    // Compare full exposed state + derived + text snapshot against the CLEAN baseline expected oracle!
    const ctrlPublicName = `${ctrl.spec.publicName}_${ctrl.name.replaceAll('-', '_')}`;
    const ctrlIr = compileAuthoredSource(ctrl.sourceText, ctrlPublicName);
    const refUnit = lowerReference(ctrlIr)({});
    let refMismatch = false;
    try {
      for (let i = 0; i < controlSchedule.length; i += 1) {
        const op = controlSchedule[i];
        refUnit.handle[op.name](...op.args);
        const expected = controlBaseline.expectedTrace[i + 1].snapshot;
        const actual = readValuesSnapshot(controlSpec, refUnit.handle, () => refUnit.text);
        if (!deepSame(actual, expected)) {
          refMismatch = true;
          break;
        }
      }
    } finally {
      refUnit.dispose();
    }
    assert.equal(refMismatch, true, `${ctrl.name}: reference must reject inequivalent transform`);

    for (const target of WEB_TARGETS) {
      const code = WEB_EMITTERS[target](ctrlIr);
      const unit = await mountWebTarget(target, code, ctrlPublicName);
      let targetMismatch = false;
      try {
        for (let i = 0; i < controlSchedule.length; i += 1) {
          const op = controlSchedule[i];
          await unit.act(() => unit.handle()[op.name](...op.args));
          const expected = controlBaseline.expectedTrace[i + 1].snapshot;
          const actual = readValuesSnapshot(controlSpec, unit.handle(), () => unit.text());
          if (!deepSame(actual, expected)) {
            targetMismatch = true;
            break;
          }
        }
      } finally {
        await unit.dispose();
      }
      assert.equal(
        targetMismatch,
        true,
        `${ctrl.name} (${target}): compiled target must reject inequivalent transform`
      );
    }
  }

  t.diagnostic(
    `C49 summary: equivalentTransforms=${variants.length + 1} inequivalentControls=${controls.length} targets=${WEB_TARGETS.length + 1}`
  );
});

// ============================================================================
// C50: Automatic multi-axis counterexample minimization
// ============================================================================

test('C50: deterministic multi-axis minimizer shrinks failing programs across schedule, components, dependencies, statements, and expressions', async (t) => {
  const seed = FUZZ_CONFIG.baseSeed ^ 0x50505050;
  const { spec: rawSpec, schedule: rawSchedule } = generateValuesBranchesSpec(seed, 50);
  // Start with a bloated, fully-enabled wrapped program so all 5 reduction axes have real work to do.
  const bloatedSpec = structuredClone(rawSpec);
  bloatedSpec.options.wrapViewElement = true;
  bloatedSpec.options.useHelper = true;
  bloatedSpec.branchCond = {
    kind: 'cmp',
    op: '>',
    left: {
      kind: 'bin',
      op: '+',
      left: { kind: 'var', name: 'delta' },
      right: { kind: 'num', value: 1 },
    },
    right: { kind: 'num', value: 0 },
  };
  bloatedSpec.thenDeltaExpr = {
    kind: 'bin',
    op: '+',
    left: { kind: 'var', name: 'count' },
    right: {
      kind: 'bin',
      op: '*',
      left: { kind: 'var', name: 'delta' },
      right: { kind: 'num', value: 2 },
    },
  };

  // --- Proof 1: Synthetic injected missed-observer bug on compiled Vue 3 ---
  const evalObserverBug = async ({ spec, sourceText, schedule }) => {
    const res = await runValuesBranchesDifferential(spec, sourceText, schedule, {
      includeRollback: false,
      includeReentry: false,
      includeReactAdapter: false,
      includeNativeAudit: false,
      targets: ['vue3'],
      mutateTargetCode: (target, code) => mutateMissedObserver(code, target).code,
    });
    const mismatches = res.diffs.targetsVsExpected.vue3;
    if (!mismatches.length) return { failed: false, signature: null };
    return {
      failed: true,
      signature: `vue3:${mismatches[0].field}`,
      details: mismatches[0],
    };
  };

  const run1 = await minimizeCounterexample(
    { spec: bloatedSpec, schedule: rawSchedule },
    evalObserverBug
  );
  const run2 = await minimizeCounterexample(
    { spec: bloatedSpec, schedule: rawSchedule },
    evalObserverBug
  );

  // Determinism across repeated runs
  assert.deepEqual(run2, run1, 'C50 minimizer must be 100% deterministic across runs');
  assert.ok(run1.reductionTrace.length > 0, 'reduction trace must record accepted steps');
  assert.ok(
    run1.minimized.size.total < run1.original.size.total,
    'minimizer must strictly reduce total counterexample size'
  );
  assert.ok(
    run1.minimized.schedule.length < run1.original.schedule.length,
    'minimizer must shrink schedule steps'
  );
  assert.equal(
    run1.minimized.spec.options.wrapViewElement,
    false,
    'minimizer must unwrap component'
  );
  assert.ok(
    run1.minimized.size.dependencies < run1.original.size.dependencies,
    'minimizer must drop irrelevant dependencies'
  );
  assert.ok(
    run1.minimized.size.statements < run1.original.size.statements,
    'minimizer must prune irrelevant statements'
  );
  assert.ok(
    run1.minimized.size.expressions < run1.original.size.expressions,
    'minimizer must simplify expressions'
  );
  assert.equal(
    run1.minimized.spec.options.enableObservers,
    true,
    'must preserve bug-bearing observer'
  );

  // Verify 1-minimality on schedule
  for (let i = 0; i < run1.minimized.schedule.length; i += 1) {
    const shorter = [
      ...run1.minimized.schedule.slice(0, i),
      ...run1.minimized.schedule.slice(i + 1),
    ];
    const check = await evalObserverBug({
      spec: run1.minimized.spec,
      sourceText: run1.minimized.sourceText,
      schedule: shorter,
    });
    assert.equal(
      check.failed && check.signature === run1.failureSignature,
      false,
      `minimized schedule must be 1-minimal (removing step ${i})`
    );
  }

  // --- Proof 2: Synthetic injected structural-equality bug on compiled React ---
  const evalStructuralBug = async ({ spec, sourceText, schedule }) => {
    const res = await runValuesBranchesDifferential(spec, sourceText, schedule, {
      includeRollback: false,
      includeReentry: false,
      includeReactAdapter: false,
      includeNativeAudit: false,
      targets: ['react'],
      mutateTargetCode: (target, code) => mutateValueStructuralEquals(code, target).code,
    });
    const mismatches = res.diffs.targetsVsExpected.react;
    if (!mismatches.length) return { failed: false, signature: null };
    return {
      failed: true,
      signature: `react:${mismatches[0].field}`,
      details: mismatches[0],
    };
  };

  const structMin = await minimizeCounterexample(
    { spec: bloatedSpec, schedule: rawSchedule },
    evalStructuralBug
  );
  assert.equal(
    structMin.minimized.schedule.length,
    0,
    'initial-state bug shrinks schedule to 0 steps'
  );
  assert.equal(structMin.minimized.spec.options.enableRecordCheck, true, 'preserves record check');
  assert.equal(structMin.minimized.spec.options.enableObservers, false, 'drops all observers');
  assert.equal(structMin.minimized.spec.options.enableSignal, false, 'drops unused signal');

  // Refusal on clean non-failing input
  await assert.rejects(
    () =>
      minimizeCounterexample(
        { spec: bloatedSpec, schedule: rawSchedule },
        async ({ spec, sourceText, schedule }) => {
          const res = await runValuesBranchesDifferential(spec, sourceText, schedule, {
            includeRollback: false,
            includeReentry: false,
            includeReactAdapter: false,
            includeNativeAudit: false,
            targets: ['react'],
          });
          const m = res.diffs.targetsVsExpected.react;
          return { failed: m.length > 0, signature: m[0]?.field ?? null };
        }
      ),
    /requires a failing input counterexample/
  );

  const axesCovered = [...new Set(run1.reductionTrace.map((s) => s.axis))];
  t.diagnostic(
    `C50 summary: proof1(${run1.failureSignature}) size ${run1.original.size.total}->${run1.minimized.size.total} ` +
      `steps=${run1.reductionTrace.length} axes=${JSON.stringify(axesCovered)}; ` +
      `proof2(${structMin.failureSignature}) size ${structMin.original.size.total}->${structMin.minimized.size.total} ` +
      `schedule=${structMin.original.schedule.length}->${structMin.minimized.schedule.length}`
  );
});

// ============================================================================
// C51: AST-based generated-code mutation testing across all 7 semantic classes
// ============================================================================

test('C51: generated-code AST mutations across all 7 semantic classes are caught by independent oracle with explicit equivalent/unrun reporting', async (t) => {
  const mutSeed = FUZZ_CONFIG.baseSeed ^ 0x51515151;
  const records = [];

  // Prepare deterministic probe programs covering all 7 mutation domains
  const { spec: valSpec, schedule: valSched } = generateValuesBranchesSpec(mutSeed, 51);
  // Guarantee step(1, 'outer') changes count so commit-order listener observes mismatch, and -0 -> 0 triggers Object.is
  valSpec.branchCond = { kind: 'bool', value: true };
  valSpec.thenDeltaExpr = {
    kind: 'bin',
    op: '+',
    left: { kind: 'var', name: 'count' },
    right: { kind: 'num', value: 1 },
  };
  const valSource = emitProgramSource(valSpec);
  const valProbeSchedule = [
    { kind: 'action', name: 'step', args: [1, 'm1'] },
    { kind: 'action', name: 'setScalar', args: [-0] },
    { kind: 'action', name: 'setScalar', args: [0] },
  ];

  const { spec: taskSpec, schedule: taskSched } = generateAsyncTasksSpec(mutSeed + 1, 0);
  // Ensure primaryPolicy is 'latest' for task-continuation mutation
  taskSpec.primaryPolicy = 'latest';
  const taskSource = emitProgramSource(taskSpec);

  const { spec: viewSpec, schedule: viewSched } = generateViewInputSpec(mutSeed + 2, 52);
  const viewSource = emitProgramSource(viewSpec);

  const { spec: capSpec, schedule: capSched } = generateCaptureConstraintSpec(mutSeed + 3, 53);
  const capSource = emitProgramSource(capSpec);

  for (const target of WEB_TARGETS) {
    // --- 1. Commit order ---
    {
      let applied = 0;
      const res = await runValuesBranchesDifferential(valSpec, valSource, valProbeSchedule, {
        includeRollback: false,
        includeReentry: true,
        includeReactAdapter: false,
        includeNativeAudit: false,
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateCommitOrder(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: commit-order mutant must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      const re = res.reentryResults[target];
      const killed =
        res.diffs.targetsVsExpected[target].length > 0 ||
        !Object.is(re.listenerSawCommittedCount, re.outerValue);
      records.push({
        id: `commit-order:${target}`,
        category: 'commit-order',
        target,
        kind: 'non-equivalent',
        applied,
        status: killed ? 'killed' : 'survived',
      });
    }

    // --- 2. Missed observer notification ---
    {
      let applied = 0;
      const res = await runValuesBranchesDifferential(valSpec, valSource, valProbeSchedule, {
        includeRollback: false,
        includeReentry: false,
        includeReactAdapter: false,
        includeNativeAudit: false,
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateMissedObserver(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: missed-observer mutant must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      const killed = res.diffs.targetsVsExpected[target].length > 0;
      records.push({
        id: `missed-observer:${target}`,
        category: 'missed-observer',
        target,
        kind: 'non-equivalent',
        applied,
        status: killed ? 'killed' : 'survived',
      });
    }

    // --- 3. Stale owner / view-epoch guard ---
    {
      let applied = 0;
      const res = await runViewInputDifferential(viewSpec, viewSource, viewSched, {
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateStaleOwnerEpoch(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: stale-owner-epoch mutant must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      const killed = res.diffs.targetsVsExpected[target].length > 0;
      records.push({
        id: `stale-owner-epoch:${target}`,
        category: 'stale-owner-epoch',
        target,
        kind: 'non-equivalent',
        applied,
        status: killed ? 'killed' : 'survived',
      });
    }

    // --- 4. Capture identity ---
    {
      let applied = 0;
      const res = await runCaptureConstraintDifferential(capSpec, capSource, capSched, {
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateCaptureIdentity(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: capture-identity mutant must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      const killed = res.diffs.targetsVsExpected[target].length > 0;
      records.push({
        id: `capture-identity:${target}`,
        category: 'capture-identity',
        target,
        kind: 'non-equivalent',
        applied,
        status: killed ? 'killed' : 'survived',
      });
    }

    // --- 5. Response deadline (deferred preventDefault) ---
    {
      let applied = 0;
      const res = await runViewInputDifferential(viewSpec, viewSource, viewSched, {
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateResponseDeadline(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: response-deadline mutant must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      const killed = res.diffs.targetsVsExpected[target].length > 0;
      records.push({
        id: `response-deadline:${target}`,
        category: 'response-deadline',
        target,
        kind: 'non-equivalent',
        applied,
        status: killed ? 'killed' : 'survived',
      });
    }

    // --- 6. Task continuation / cancellation policy ---
    {
      let applied = 0;
      const res = await runAsyncTasksDifferential(taskSpec, taskSource, taskSched, {
        includeReactAdapter: false,
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateTaskContinuationPolicy(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: task-continuation mutant must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      const killed = res.diffs.targetsVsExpected[target].length > 0;
      records.push({
        id: `task-continuation:${target}`,
        category: 'task-continuation',
        target,
        kind: 'non-equivalent',
        applied,
        status: killed ? 'killed' : 'survived',
      });
    }

    // --- 7a. Value semantics: Object.is -> === (signed zero observer gating) ---
    {
      let applied = 0;
      const res = await runValuesBranchesDifferential(valSpec, valSource, valProbeSchedule, {
        includeRollback: false,
        includeReentry: false,
        includeReactAdapter: false,
        includeNativeAudit: false,
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateValueObjectIs(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: value-object-is mutant must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      const killed = res.diffs.targetsVsExpected[target].length > 0;
      records.push({
        id: `value-object-is:${target}`,
        category: 'value-semantics',
        target,
        kind: 'non-equivalent',
        applied,
        status: killed ? 'killed' : 'survived',
      });
    }

    // --- 7b. Value semantics: structural equalData* -> === ---
    {
      let applied = 0;
      const res = await runValuesBranchesDifferential(valSpec, valSource, valProbeSchedule, {
        includeRollback: false,
        includeReentry: false,
        includeReactAdapter: false,
        includeNativeAudit: false,
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateValueStructuralEquals(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: value-structural-eq mutant must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      const killed = res.diffs.targetsVsExpected[target].length > 0;
      records.push({
        id: `value-structural-eq:${target}`,
        category: 'value-semantics',
        target,
        kind: 'non-equivalent',
        applied,
        status: killed ? 'killed' : 'survived',
      });
    }

    // --- 8a. Explicit Equivalent Mutant: boolean tautology `true && (cond)` ---
    {
      let applied = 0;
      const res = await runValuesBranchesDifferential(valSpec, valSource, valProbeSchedule, {
        includeRollback: false,
        includeReentry: false,
        includeReactAdapter: false,
        includeNativeAudit: false,
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateEquivalentBooleanTautology(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: equiv-boolean-tautology must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      assert.deepEqual(
        res.diffs.targetsVsExpected[target],
        [],
        `${target}: equivalent boolean tautology mutant must produce zero diffs`
      );
      records.push({
        id: `equiv-boolean-tautology:${target}`,
        category: 'equivalent-control',
        target,
        kind: 'equivalent',
        applied,
        status: 'equivalent',
        note: 'Rewrites `if (cond)` to `if (true && (cond))` without altering semantics.',
      });
    }

    // --- 8b. Explicit Equivalent Mutant: string literal split `'C;'` -> `('C' + ';')` ---
    {
      let applied = 0;
      const res = await runValuesBranchesDifferential(valSpec, valSource, valProbeSchedule, {
        includeRollback: false,
        includeReentry: false,
        includeReactAdapter: false,
        includeNativeAudit: false,
        targets: [target],
        mutateTargetCode: (tgt, code) => {
          const m = mutateEquivalentStringSplit(code, tgt);
          applied = m.applied;
          assert.ok(applied > 0, `${target}: equiv-string-split must apply`);
          assert.notEqual(m.code, code);
          return m.code;
        },
      });
      assert.deepEqual(
        res.diffs.targetsVsExpected[target],
        [],
        `${target}: equivalent string split mutant must produce zero diffs`
      );
      records.push({
        id: `equiv-string-split:${target}`,
        category: 'equivalent-control',
        target,
        kind: 'equivalent',
        applied,
        status: 'equivalent',
        note: 'Rewrites string literal `"C;"` to `("C" + ";")` without altering semantics.',
      });
    }
  }

  // Explicitly report native targets as `unrun` in lightweight PR lane (never silently omitted!)
  for (const nativeTarget of ['gpui', 'flutter']) {
    records.push({
      id: `native-execution-mutation:${nativeTarget}`,
      category: 'native-toolchain',
      target: nativeTarget,
      kind: 'unrun',
      applied: 0,
      status: 'unrun',
      reason:
        'Native Rust/GPUI and Flutter/Dart SDK execution is deferred to fullOnly lane (stage5-native-and-deep-fuzz.node-test.mjs) in compiler-04-consumers.',
    });
  }

  const summary = summarizeMutationResults(records);
  assert.equal(
    summary.counts.killed,
    32,
    `expected 32/32 non-equivalent web mutants killed: ${JSON.stringify(summary.byCategory)}`
  );
  assert.equal(summary.counts.equivalent, 8, 'expected 8 explicit equivalent mutants verified');
  assert.equal(
    summary.counts.survived,
    0,
    `unexpected survived mutants: ${JSON.stringify(records.filter((r) => r.status === 'survived'))}`
  );
  assert.equal(
    summary.counts.unrun,
    2,
    'expected 2 native targets explicitly reported as unrun in PR lane'
  );

  t.diagnostic(
    `C51 summary: ${JSON.stringify(summary.counts)} byCategory=${JSON.stringify(summary.byCategory)}`
  );
});
