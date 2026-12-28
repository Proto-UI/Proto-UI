// PR-level and cross-OS guard of the Web corpus. Every manifest program is emitted for React,
// Vue 3, Vue 2 and Web Components and must produce a native output or a declared rejection,
// byte for byte where the scoped corpus holds full text, by diagnostic code where it holds a
// rejection. The number of rejected programs is pinned per target, so refreshing the goldens
// alone cannot turn native output into a rejection. Programs outside the scoped corpus are
// still emitted and counted here; their bytes are governed by the full-manifest hash gate.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { readBaseline, SCOPED_IDS } from './golden/harness.mjs';
import { externBindings, loadProgram, normalize, TARGETS } from './golden/harness.mjs';
import { MANIFEST } from './golden/manifest.mjs';

const REJECTED = { react: 96, vue3: 134, vue2: 138, 'web-components': 120 };
const NATIVE_LOCAL_ID = 'override/local-only-web/NativeLocal-d16d9049';
const EMIT_DIR_URL = new URL('../src/emit/', import.meta.url);
const ORTHOGONAL_EMIT_FILE_RE = /^(?:(?:dart|rust|typescript)-[a-z-]+\.ts|flow\.ts|names\.ts)$/;
const ORTHOGONAL_EMIT_SUBDIR_RE = /^(?:dart|rust|typescript)-[a-z-]+$/;
const EMIT_SUBMODULE_FILE_RE = /^[a-z][a-z0-9-]*\.ts$/;

const targets = TARGETS.filter(({ id }) => Object.hasOwn(REJECTED, id));

function emitOutcome(target, component) {
  const bindings = externBindings(component, target.id);
  const options = Object.keys(bindings).length > 0 ? { bindings } : {};
  try {
    return { output: normalize(target.emit(component, options)) };
  } catch (error) {
    if (error?.name !== 'ComponentIRDiagnostic' || !error.code) throw error;
    return { code: error.code };
  }
}

function baselineOutcome(baseline, id, target) {
  const output = baseline.get(`${id}/${target.file}`);
  const rejected = baseline.get(`${id}/${target.id}.rejected.json.golden`);
  if (output !== undefined && rejected !== undefined) return { code: '(two baselines)' };
  if (output !== undefined) return { output: normalize(output) };
  return { code: rejected === undefined ? '(no baseline)' : JSON.parse(rejected).code };
}

test('src/emit holds only orthogonal language modules', () => {
  const entries = readdirSync(EMIT_DIR_URL, { withFileTypes: true });
  const invalidTopLevel = entries
    .filter((entry) =>
      entry.isDirectory()
        ? !ORTHOGONAL_EMIT_SUBDIR_RE.test(entry.name)
        : !ORTHOGONAL_EMIT_FILE_RE.test(entry.name)
    )
    .map((entry) => entry.name);
  assert.deepEqual(invalidTopLevel, []);
  const emitFiles = entries.flatMap((entry) => {
    if (!entry.isDirectory()) return [entry.name];
    const subEntries = readdirSync(new URL(`${entry.name}/`, EMIT_DIR_URL), {
      withFileTypes: true,
    });
    assert.deepEqual(
      subEntries
        .filter((sub) => sub.isDirectory() || !EMIT_SUBMODULE_FILE_RE.test(sub.name))
        .map((sub) => `${entry.name}/${sub.name}`),
      []
    );
    return subEntries.map((sub) => `${entry.name}/${sub.name}`);
  });
  for (const file of emitFiles)
    assert.doesNotMatch(
      readFileSync(new URL(file, EMIT_DIR_URL), 'utf8'),
      /\bclass CodeWriter\b|code-writer\.ts/,
      `${file} must not define or import CodeWriter`
    );
});

test('every web target reproduces its golden output or its golden rejection', async (t) => {
  assert.equal(targets.length, Object.keys(REJECTED).length);
  assert.equal(new Set(MANIFEST.map(({ id }) => id)).size, MANIFEST.length, 'duplicate program id');
  const baseline = readBaseline();
  const recorded = new Set(
    [...baseline.keys()].map((name) => name.slice(0, name.lastIndexOf('/')))
  );
  assert.deepEqual([...recorded].sort(), [...SCOPED_IDS].sort());
  const rejected = Object.fromEntries(targets.map(({ id }) => [id, 0]));
  const failures = [];
  const cache = new Map();
  for (const entry of MANIFEST) {
    const produced = await loadProgram(entry, cache);
    if (produced.status !== 'produced') {
      failures.push(`${entry.id}: not produced (${produced.status})`);
      continue;
    }
    for (const target of targets) {
      const actual = emitOutcome(target, produced.component);
      if (actual.code) rejected[target.id]++;
      if (!SCOPED_IDS.has(entry.id)) continue;
      const expected = baselineOutcome(baseline, entry.id, target);
      if (actual.code !== expected.code)
        failures.push(
          `${entry.id} ${target.id}: ${expected.code ?? 'native'} -> ${actual.code ?? 'native'}`
        );
      else if (actual.output !== expected.output)
        failures.push(`${entry.id} ${target.id}: output drifted from its golden`);
    }
  }
  t.diagnostic(`${MANIFEST.length} programs, rejected ${JSON.stringify(rejected)}`);
  assert.deepEqual(failures, []);
  assert.deepEqual(rejected, REJECTED, 'explain and record a changed number of web rejections');
});

test('a capability without native admission fails closed on every web target', async () => {
  const { component } = await loadProgram(MANIFEST.find(({ id }) => id === NATIVE_LOCAL_ID));
  const dropped = {
    ...component,
    capabilities: [{ kind: 'preferences', inputs: [], source: component.source }],
  };
  for (const target of targets) {
    assert.doesNotThrow(() => target.emit(component), `${target.id} NativeLocal`);
    assert.throws(
      () => target.emit(dropped),
      /does not lower this component/,
      `${target.id} admission drop`
    );
  }
});
