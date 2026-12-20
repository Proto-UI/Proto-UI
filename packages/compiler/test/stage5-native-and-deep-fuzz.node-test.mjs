// Compiler 99 Stage 5 Deep Multi-Seed Fuzzing & Native (GPUI/Flutter) Verification — fullOnly Lane.
//
// Deferred to `test:compiler-analysis` and `compiler-04-consumers.yml` where Rust/GPUI
// (`rustc`/`rustfmt`) and Flutter/Dart (`dart`) toolchains are installed and multi-seed
// budgets are unconstrained.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { resolveRustTools } from './fixtures/rust-tools.mjs';
import { externBindings } from './golden/harness.mjs';
import { parseFuzzConfig } from './fixtures/stage5/prng.mjs';
import { generateValidCorpus } from './fixtures/stage5/ast-program-generator.mjs';
import {
  closeHappyDom,
  compileAuthoredSource,
  runAsyncTasksDifferential,
  runCompositionContextDifferential,
  runValuesBranchesDifferential,
} from './fixtures/stage5/differential-runner.mjs';

test.after(() => closeHappyDom());

const DEEP_CONFIG = parseFuzzConfig({
  ...process.env,
  PUI_FUZZ_SEEDS: process.env.PUI_FUZZ_SEEDS || '12',
});

test('Stage 5 deep fuzzing: 12-seed multi-target differential verification across Reference and 4 Web targets', async (t) => {
  const corpus = generateValidCorpus(DEEP_CONFIG);
  let checkedValues = 0;
  let checkedTasks = 0;
  let checkedComp = 0;

  for (const entry of corpus) {
    const { spec, sourceText, schedule } = entry;
    if (spec.archetype === 'values-branches-actions') {
      const res = await runValuesBranchesDifferential(spec, sourceText, schedule, {
        includeRollback: true,
        includeReentry: false,
        includeReactAdapter: false,
        includeNativeAudit: true,
        targets: ['react', 'vue3', 'vue2', 'web-components'],
      });
      assert.deepEqual(res.diffs.referenceVsExpected, []);
      for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
        assert.deepEqual(res.diffs.targetsVsExpected[target], []);
        assert.deepEqual(res.diffs.targetsVsReference[target], []);
      }
      checkedValues += 1;
    } else if (spec.archetype === 'async-tasks-lifecycle' && spec.index < 6) {
      const res = await runAsyncTasksDifferential(spec, sourceText, schedule, {
        includeReactAdapter: false,
        targets: ['react', 'vue3', 'vue2', 'web-components'],
      });
      assert.deepEqual(res.diffs.referenceVsExpected, []);
      for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
        assert.deepEqual(res.diffs.targetsVsExpected[target], []);
        assert.deepEqual(res.diffs.targetsVsReference[target], []);
      }
      checkedTasks += 1;
    } else if (spec.archetype === 'composition-context-keys' && spec.index < 6) {
      const res = await runCompositionContextDifferential(spec, sourceText, schedule, {
        targets: ['react', 'vue3', 'vue2', 'web-components'],
      });
      assert.deepEqual(res.diffs.referenceVsExpected, []);
      for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
        assert.deepEqual(res.diffs.targetsVsExpected[target], []);
      }
      checkedComp += 1;
    }
  }

  t.diagnostic(
    `Stage 5 deep fuzz summary: seeds=${DEEP_CONFIG.seedCount} values=${checkedValues} tasks=${checkedTasks} composition=${checkedComp}`
  );
});

test('Stage 5 native GPUI verification: emitted Rust source passes rustfmt --check for admitted generated programs', (t) => {
  const tools = resolveRustTools(t, ['rustfmt'], 'Stage 5 GPUI generated source check');
  if (!tools) return;

  const corpus = generateValidCorpus({ ...DEEP_CONFIG, seedCount: 4 });
  const dir = mkdtempSync(path.join(os.tmpdir(), 'stage5-gpui-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let emittedCount = 0;
  let failClosedCount = 0;

  for (const entry of corpus) {
    const ir = compileAuthoredSource(entry.sourceText, entry.spec.publicName);
    const bindings = externBindings(ir, 'gpui');
    let rustCode;
    try {
      rustCode = emitGpui(ir, Object.keys(bindings).length > 0 ? { bindings } : {});
    } catch (err) {
      if (err instanceof ComponentIRDiagnostic && err.category === 'backend-missing') {
        failClosedCount += 1;
        continue;
      }
      throw err;
    }
    emittedCount += 1;
    const outFile = path.join(dir, `${entry.spec.publicName}.rs`);
    writeFileSync(outFile, rustCode, 'utf8');
    const fmt = spawnSync(tools.rustfmt, ['--edition', '2021', '--check', outFile], {
      encoding: 'utf8',
    });
    assert.equal(
      fmt.status,
      0,
      `rustfmt failed on generated GPUI ${entry.spec.publicName}: ${fmt.stderr || fmt.stdout}`
    );
  }

  assert.ok(emittedCount > 0, 'expected at least one Stage 5 program admitted by GPUI');
  t.diagnostic(
    `Stage 5 GPUI native summary: emitted=${emittedCount} failClosed=${failClosedCount}`
  );
});

test('Stage 5 native Flutter verification: emitted Dart source passes dart format --output=none --set-exit-if-changed for admitted generated programs', (t) => {
  const flutterEnv = process.env.PUI_FLUTTER?.trim();
  const dartCandidates = [];
  if (flutterEnv) {
    const siblingDart = path.join(
      path.dirname(flutterEnv),
      process.platform === 'win32' ? 'dart.bat' : 'dart'
    );
    if (existsSync(siblingDart)) dartCandidates.push(siblingDart);
  }
  dartCandidates.push('dart');

  let dartBin = null;
  let lastProbe = null;
  for (const candidate of dartCandidates) {
    const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
    lastProbe = probe;
    if (!probe.error && probe.status === 0) {
      dartBin = candidate;
      break;
    }
  }
  if (!dartBin) {
    if (flutterEnv) {
      assert.fail(
        `PUI_FLUTTER=${flutterEnv} set but dart CLI failed (tried ${dartCandidates.join(', ')}): ${lastProbe?.stderr || lastProbe?.error}`
      );
    }
    t.skip('Dart/Flutter SDK unavailable in this environment');
    return;
  }

  const corpus = generateValidCorpus({ ...DEEP_CONFIG, seedCount: 4 });
  const dir = mkdtempSync(path.join(os.tmpdir(), 'stage5-flutter-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let emittedCount = 0;
  let failClosedCount = 0;

  for (const entry of corpus) {
    const ir = compileAuthoredSource(entry.sourceText, entry.spec.publicName);
    const bindings = externBindings(ir, 'flutter');
    let dartCode;
    try {
      dartCode = emitFlutter(ir, Object.keys(bindings).length > 0 ? { bindings } : {});
    } catch (err) {
      if (err instanceof ComponentIRDiagnostic && err.category === 'backend-missing') {
        failClosedCount += 1;
        continue;
      }
      throw err;
    }
    emittedCount += 1;
    const outFile = path.join(dir, `${entry.spec.publicName}.dart`);
    writeFileSync(outFile, dartCode, 'utf8');
    const fmt = spawnSync(
      dartBin,
      ['format', '--language-version=latest', '--output=none', '--set-exit-if-changed', outFile],
      {
        encoding: 'utf8',
      }
    );
    assert.equal(
      fmt.status,
      0,
      `dart format check failed on generated Flutter ${entry.spec.publicName}: ${fmt.stderr || fmt.stdout}`
    );
  }

  assert.ok(emittedCount > 0, 'expected at least one Stage 5 program admitted by Flutter');
  t.diagnostic(
    `Stage 5 Flutter native summary: emitted=${emittedCount} failClosed=${failClosedCount}`
  );
});
