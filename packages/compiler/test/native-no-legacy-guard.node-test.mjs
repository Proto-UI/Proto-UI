// Cross-target guard: admitted React, Vue 3, Vue 2, and Web Components emissions lower purely
// through the orthogonal language backends, with no legacy target emitters or CodeWriter left
// in packages/compiler/src/emit/. Directional checks against the cohort baseline accept forward
// progress without rewriting JSON and fail on regressions or ID set drift. A preferences
// capability drops NativeLocal out of native admission and must fail closed on every target.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const NATIVE_LOCAL_ID = 'override/local-only-web/NativeLocal-d16d9049';
const COHORT_URL = new URL('./golden/no-legacy-cohort.json', import.meta.url);
const EMIT_DIR_URL = new URL('../src/emit/', import.meta.url);
const ORTHOGONAL_EMIT_FILE_RE = /^(?:(?:dart|rust|typescript)-[a-z-]+\.ts|flow\.ts|names\.ts)$/;

const compareIds = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

function formatStatus(status) {
  return status.kind === 'diagnostic' ? `diagnostic(${status.code})` : status.kind;
}

function indexBaselineCohort(raw, targetIds, failures) {
  assert.ok(raw && typeof raw === 'object', 'cohort baseline must be a JSON object');
  assert.deepEqual(
    Object.keys(raw).sort(compareIds),
    [...targetIds].sort(compareIds),
    'cohort baseline targets must match guarded targets'
  );

  const indexed = new Map();
  for (const targetId of targetIds) {
    const group = raw[targetId];
    assert.ok(group && typeof group === 'object', `missing cohort baseline for ${targetId}`);
    assert.ok(Array.isArray(group.native), `baseline ${targetId}.native must be an array`);
    assert.ok(Array.isArray(group.legacy), `baseline ${targetId}.legacy must be an array`);
    assert.ok(Array.isArray(group.diagnostic), `baseline ${targetId}.diagnostic must be an array`);

    const byId = new Map();
    const add = (id, status) => {
      assert.ok(typeof id === 'string' && id.length > 0, `invalid baseline id in ${targetId}`);
      if (byId.has(id)) {
        failures.push(
          `duplicate baseline id: ${targetId} ${id} (${formatStatus(byId.get(id))}, ${formatStatus(status)})`
        );
        return;
      }
      byId.set(id, status);
    };

    for (const id of group.native) add(id, { kind: 'native' });
    for (const id of group.legacy) add(id, { kind: 'legacy' });
    for (const item of group.diagnostic) {
      assert.ok(
        item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          item.id.length > 0 &&
          typeof item.code === 'string' &&
          item.code.length > 0,
        `invalid baseline diagnostic entry in ${targetId}`
      );
      add(item.id, { kind: 'diagnostic', code: item.code });
    }
    indexed.set(targetId, byId);
  }
  return indexed;
}

function compareTargetCohort(
  targetId,
  baselineById,
  currentById,
  producedIds,
  failures,
  forwardMoves
) {
  const counts = { native: 0, legacy: 0, diagnostic: 0 };
  for (const status of currentById.values()) counts[status.kind]++;

  const allIds = [...new Set([...baselineById.keys(), ...currentById.keys(), ...producedIds])].sort(
    compareIds
  );

  for (const id of allIds) {
    const expected = baselineById.get(id);
    const actual = currentById.get(id);
    if (!actual) {
      failures.push(
        producedIds.has(id)
          ? `missing target classification: ${targetId} ${id}`
          : `missing produced id: ${targetId} ${id} (baseline ${formatStatus(expected)})`
      );
      continue;
    }
    if (!expected) {
      failures.push(`unexpected produced id: ${targetId} ${id} (current ${formatStatus(actual)})`);
      continue;
    }

    if (expected.kind === actual.kind) {
      if (expected.kind === 'diagnostic' && expected.code !== actual.code) {
        failures.push(
          `diagnostic code changed: ${targetId} ${id} ${formatStatus(expected)} -> ${formatStatus(actual)}`
        );
      }
      continue;
    }

    if (
      expected.kind === 'native' ||
      (expected.kind === 'diagnostic' && actual.kind === 'legacy')
    ) {
      failures.push(
        `regression: ${targetId} ${id} ${formatStatus(expected)} -> ${formatStatus(actual)}`
      );
      continue;
    }

    forwardMoves.push(`${targetId} ${id}: ${formatStatus(expected)} -> ${formatStatus(actual)}`);
  }

  return counts;
}

test('admitted web targets lower orthogonally with no legacy emitters or CodeWriter', async (t) => {
  const emitFiles = readdirSync(EMIT_DIR_URL).sort(compareIds);
  const nonOrthogonal = emitFiles.filter((file) => !ORTHOGONAL_EMIT_FILE_RE.test(file));
  assert.deepEqual(
    nonOrthogonal,
    [],
    `packages/compiler/src/emit must contain only orthogonal language modules, found: ${nonOrthogonal.join(', ')}`
  );
  for (const file of emitFiles) {
    const source = readFileSync(new URL(file, EMIT_DIR_URL), 'utf8');
    assert.doesNotMatch(
      source,
      /\bclass CodeWriter\b|code-writer\.ts/,
      `${file} must not define or import CodeWriter`
    );
  }

  const { emitReact, supportsEarlierReact } = await import('@proto.ui/compiler/targets/react');
  const { emitVue3 } = await import('@proto.ui/compiler/targets/vue3');
  const { emitVue2 } = await import('@proto.ui/compiler/targets/vue2');
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  assert.equal(typeof supportsEarlierReact, 'function');

  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { externBindings, loadProgram, normalize } = await import('./golden/harness.mjs');
  const targets = [
    {
      id: 'react',
      file: 'react.tsx.golden',
      emit: emitReact,
      re: /no legacy fallback/,
    },
    {
      id: 'vue3',
      file: 'vue3.ts.golden',
      emit: emitVue3,
      re: /no legacy fallback/,
    },
    {
      id: 'vue2',
      file: 'vue2.ts.golden',
      emit: emitVue2,
      re: /no legacy fallback/,
    },
    {
      id: 'web-components',
      file: 'web-components.ts.golden',
      emit: emitWebComponents,
      re: /no legacy fallback/,
    },
  ];

  const producedIds = new Set();
  const currentByTarget = new Map(targets.map((target) => [target.id, new Map()]));
  const failures = [];

  for (const entry of MANIFEST) {
    const produced = await loadProgram(entry);
    if (produced.status !== 'produced') continue;
    assert.ok(
      typeof entry.id === 'string' && entry.id.length > 0,
      'produced MANIFEST entry must have a non-empty id'
    );
    if (producedIds.has(entry.id)) {
      failures.push(`duplicate produced id: ${entry.id}`);
    }
    producedIds.add(entry.id);

    for (const target of targets) {
      const current = currentByTarget.get(target.id);
      const record = (status) => {
        if (current.has(entry.id)) {
          failures.push(
            `duplicate target classification: ${target.id} ${entry.id} (${formatStatus(current.get(entry.id))}, ${formatStatus(status)})`
          );
          return;
        }
        current.set(entry.id, status);
      };

      const bindings = externBindings(produced.component, target.id);
      const options = Object.keys(bindings).length > 0 ? { bindings } : {};
      let output;
      try {
        output = target.emit(produced.component, options);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (
          error?.name === 'ComponentIRDiagnostic' &&
          typeof error.code === 'string' &&
          error.code.length > 0
        ) {
          record({ kind: 'diagnostic', code: error.code });
          continue;
        }
        if (!target.re.test(message)) throw error;
        throw error;
      }
      const goldenUrl = new URL(
        `./golden/baseline/snapshots/${entry.id}/${target.file}`,
        import.meta.url
      );
      if (entry.id === 'source/authoring-overlay/overlay.Layers' && target.id === 'vue3') {
        console.log(`__PUI_LAYERS_VUE3_GOLDEN__\n${output}\n__PUI_LAYERS_VUE3_GOLDEN_END__`);
      }
      assert.equal(
        normalize(output),
        normalize(readFileSync(goldenUrl, 'utf8')),
        `${entry.id} ${target.id} drifted from its golden`
      );
      record({ kind: 'native' });
    }
  }

  const baseline = JSON.parse(readFileSync(COHORT_URL, 'utf8'));
  const baselineByTarget = indexBaselineCohort(
    baseline,
    targets.map((target) => target.id),
    failures
  );
  const forwardMoves = [];
  const countLines = [];
  for (const target of targets) {
    const counts = compareTargetCohort(
      target.id,
      baselineByTarget.get(target.id),
      currentByTarget.get(target.id),
      producedIds,
      failures,
      forwardMoves
    );
    countLines.push(
      `cohort ${target.id}: native=${counts.native} legacy=${counts.legacy} diagnostic=${counts.diagnostic}`
    );
  }

  for (const line of countLines) t.diagnostic(line);
  if (forwardMoves.length > 0) {
    t.diagnostic(`forward moves (${forwardMoves.length}):`);
    for (const move of forwardMoves) t.diagnostic(`  ${move}`);
  } else {
    t.diagnostic('forward moves (0)');
  }

  assert.equal(
    failures.length,
    0,
    `cohort directional guard failed (${failures.length}):\n${failures.join('\n')}`
  );

  const nativeEntry = MANIFEST.find((item) => item.id === NATIVE_LOCAL_ID);
  assert.ok(nativeEntry, `missing ${NATIVE_LOCAL_ID} in MANIFEST`);
  const native = await loadProgram(nativeEntry);
  assert.equal(native.status, 'produced');
  const dropped = {
    ...native.component,
    capabilities: [{ kind: 'preferences', inputs: [], source: native.component.source }],
  };
  for (const target of targets) {
    assert.doesNotThrow(() => target.emit(native.component), `${target.id} NativeLocal`);
    assert.throws(() => target.emit(dropped), target.re, `${target.id} admission drop`);
  }
});
