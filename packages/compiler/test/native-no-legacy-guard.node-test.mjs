// Cross-target guard: admitted React, Vue 3, Vue 2, and Web Components emissions must not
// reach the legacy string emitters. Directional checks against the cohort baseline accept
// forward progress without rewriting JSON and fail on regressions or ID set drift. A
// preferences capability drops NativeLocal out of native admission and must hit the same
// trap on every target.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';

const NATIVE_LOCAL_ID = 'override/local-only-web/NativeLocal-d16d9049';
const COHORT_URL = new URL('./golden/no-legacy-cohort.json', import.meta.url);
const REAL_EMITTER_QUERY = 'real-emitter';

const compareIds = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

function formatStatus(status) {
  return status.kind === 'diagnostic' ? `diagnostic(${status.code})` : status.kind;
}

function createEmitterTrap({ legacyUrl, emitExport, errorMessage }) {
  const realUrl = new URL(legacyUrl);
  assert.equal(realUrl.search, '', `expected unsuffixed legacy emitter URL: ${legacyUrl}`);
  realUrl.searchParams.set(REAL_EMITTER_QUERY, '1');
  const shimUrl =
    'data:text/javascript,' +
    encodeURIComponent(
      [
        `export * from ${JSON.stringify(realUrl.href)};`,
        'export let calls = 0;',
        ...(emitExport
          ? [
              `export function ${emitExport}() {`,
              '  calls++;',
              `  throw new Error(${JSON.stringify(errorMessage)});`,
              '}',
            ]
          : []),
      ].join('\n')
    );
  return { realUrl: realUrl.href, shimUrl };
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

  const allIds = [
    ...new Set([...baselineById.keys(), ...currentById.keys(), ...producedIds]),
  ].sort(compareIds);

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

test('admitted web targets never fall back to the legacy string emitters', async (t) => {
  const emitterSpecs = {
    react: {
      id: 'react',
      legacyUrl: new URL('../src/emit/react.ts', import.meta.url).href,
      targetUrl: new URL('../src/targets/react.ts', import.meta.url).href,
      errorMessage: 'no legacy fallback',
    },
    vue: {
      id: 'vue',
      legacyUrl: new URL('../src/emit/vue.ts', import.meta.url).href,
      targetUrl: new URL('../src/targets/vue.ts', import.meta.url).href,
      emitExport: 'emitVueModule',
      errorMessage: 'unexpected legacy vue emission',
    },
    'web-components': {
      id: 'web-components',
      legacyUrl: new URL('../src/emit/web-components.ts', import.meta.url).href,
      targetUrl: new URL('../src/targets/web-components.ts', import.meta.url).href,
      emitExport: 'emitWebComponentsModule',
      errorMessage: 'unexpected legacy web-components emission',
    },
  };
  const wired = { react: false, vue: false, 'web-components': false };
  const emitterByLegacyUrl = new Map();
  for (const spec of Object.values(emitterSpecs)) {
    const { realUrl, shimUrl } = createEmitterTrap(spec);
    spec.realUrl = realUrl;
    spec.shimUrl = shimUrl;
    emitterByLegacyUrl.set(spec.legacyUrl, spec);
  }

  // Only intercept exact unsuffixed legacy emitter URLs. Each wrapper re-exports from
  // `<legacyUrl>?real-emitter=1`, which never matches `emitterByLegacyUrl` and therefore
  // loads the real source module without recursing through this hook.
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      const spec = emitterByLegacyUrl.get(result.url);
      if (!spec) return result;
      if (context.parentURL === spec.targetUrl) wired[spec.id] = true;
      return { url: spec.shimUrl, shortCircuit: true };
    },
  });
  t.after(() => hooks.deregister());

  const reactTrap = await import(emitterSpecs.react.legacyUrl);
  const vueTrap = await import(emitterSpecs.vue.legacyUrl);
  const wcTrap = await import(emitterSpecs['web-components'].legacyUrl);
  const { emitReact, supportsEarlierReact } = await import('@proto.ui/compiler/targets/react');
  const { emitVue3 } = await import('@proto.ui/compiler/targets/vue3');
  const { emitVue2 } = await import('@proto.ui/compiler/targets/vue2');
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  assert.deepEqual(wired, { react: true, vue: true, 'web-components': true });

  const realReact = await import(emitterSpecs.react.realUrl);
  const realVue = await import(emitterSpecs.vue.realUrl);
  const realWc = await import(emitterSpecs['web-components'].realUrl);
  assert.equal(typeof realReact.supportsEarlierReact, 'function');
  assert.equal(
    supportsEarlierReact,
    realReact.supportsEarlierReact,
    'react target should re-export supportsEarlierReact from the real emitter'
  );
  for (const [spec, trap, real] of [
    [emitterSpecs.vue, vueTrap, realVue],
    [emitterSpecs['web-components'], wcTrap, realWc],
  ]) {
    assert.equal(typeof real[spec.emitExport], 'function', `${spec.id} real emit export`);
    assert.equal(typeof trap[spec.emitExport], 'function', `${spec.id} trap emit export`);
    assert.notEqual(
      trap[spec.emitExport],
      real[spec.emitExport],
      `${spec.id} trap must override only the legacy emit export`
    );
  }

  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { externBindings, loadProgram, normalize } = await import('./golden/harness.mjs');
  const targets = [
    {
      id: 'react',
      file: 'react.tsx.golden',
      emit: emitReact,
      trap: reactTrap,
      re: /no legacy fallback/,
    },
    {
      id: 'vue3',
      file: 'vue3.ts.golden',
      emit: emitVue3,
      trap: vueTrap,
      re: /unexpected legacy vue emission/,
    },
    {
      id: 'vue2',
      file: 'vue2.ts.golden',
      emit: emitVue2,
      trap: vueTrap,
      re: /unexpected legacy vue emission/,
    },
    {
      id: 'web-components',
      file: 'web-components.ts.golden',
      emit: emitWebComponents,
      trap: wcTrap,
      re: /unexpected legacy web-components emission/,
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

      const before = target.trap.calls;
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
          assert.equal(
            target.trap.calls,
            before,
            `${entry.id} ${target.id} diagnostic reached legacy`
          );
          record({ kind: 'diagnostic', code: error.code });
          continue;
        }
        if (!target.re.test(message)) throw error;
        if (target.id === 'react') throw error;
        assert.equal(target.trap.calls, before + 1, entry.id);
        record({ kind: 'legacy' });
        continue;
      }
      assert.equal(target.trap.calls, before, `${entry.id} ${target.id} reached a legacy emitter`);
      const goldenUrl = new URL(
        `./golden/baseline/snapshots/${entry.id}/${target.file}`,
        import.meta.url
      );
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
    const beforeNative = target.trap.calls;
    assert.doesNotThrow(() => target.emit(native.component), `${target.id} NativeLocal`);
    assert.equal(target.trap.calls, beforeNative, `${target.id} NativeLocal count`);
    const beforeDrop = target.trap.calls;
    assert.throws(() => target.emit(dropped), target.re, `${target.id} admission drop`);
    assert.equal(
      target.trap.calls,
      target.id === 'react' ? beforeDrop : beforeDrop + 1,
      `${target.id} admission drop count`
    );
  }
});
