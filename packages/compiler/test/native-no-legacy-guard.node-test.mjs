// Cross-target guard: admitted React, Vue 3, Vue 2, and Web Components emissions must not
// reach the legacy string emitters. A preferences capability drops NativeLocal out of native
// admission and must hit the same trap on every target.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';

const NATIVE_LOCAL_ID = 'override/local-only-web/NativeLocal-d16d9049';
const COHORT_URL = new URL('./golden/no-legacy-cohort.json', import.meta.url);
// #2670 native coverage was 201. Admitting native slot lowering promotes
// source/authoring-feedback/feedback.OnlyContent and virtual/react-ast/Content-3d3b8296
// to native (203). Slice 3 adds Context, SVG and controlled inputs: of the 325
// produced programs, native 230, legacy 71 (shared-backend rejects), and 24
// ComponentIRDiagnostic results. Any other throw fails the test.
const WC_NATIVE = 230;

test('admitted web targets never fall back to the legacy string emitters', async (t) => {
  const legacyUrls = {
    react: new URL('../src/emit/react.ts', import.meta.url).href,
    vue: new URL('../src/emit/vue.ts', import.meta.url).href,
    'web-components': new URL('../src/emit/web-components.ts', import.meta.url).href,
  };
  const targetUrls = {
    react: new URL('../src/targets/react.ts', import.meta.url).href,
    vue: new URL('../src/targets/vue.ts', import.meta.url).href,
    'web-components': new URL('../src/targets/web-components.ts', import.meta.url).href,
  };
  const wired = { react: false, vue: false, 'web-components': false };
  const shims = {
    react:
      'data:text/javascript,' +
      encodeURIComponent(`
        export let calls = 0;
        export function supportsEarlierReact(minimum) {
          if (minimum === undefined) return true;
          const match = /^(\\d+)\\.(\\d+)$/.exec(minimum);
          if (!match) {
            throw new TypeError(
              'minimumReact must be a major.minor release such as "19.2", not ' +
                JSON.stringify(minimum) +
                '.'
            );
          }
          const major = Number(match[1]);
          const minor = Number(match[2]);
          if (major < 18 || (major === 18 && minor < 3)) {
            throw new RangeError(
              'minimumReact ' + minimum + ' is before React 18.3, the earliest supported release.'
            );
          }
          return major < 19 || (major === 19 && minor < 2);
        }
        export function emitReactModule() {
          calls++;
          throw new Error('unexpected legacy react emission');
        }
      `),
    vue:
      'data:text/javascript,' +
      encodeURIComponent(`
        export let calls = 0;
        export function emitVueModule() {
          calls++;
          throw new Error('unexpected legacy vue emission');
        }
      `),
    'web-components':
      'data:text/javascript,' +
      encodeURIComponent(`
        export let calls = 0;
        export function emitWebComponentsModule() {
          calls++;
          throw new Error('unexpected legacy web-components emission');
        }
      `),
  };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      for (const [id, legacy] of Object.entries(legacyUrls)) {
        if (result.url !== legacy) continue;
        const parent = targetUrls[id];
        if (context.parentURL === parent) wired[id] = true;
        return { url: shims[id], shortCircuit: true };
      }
      return result;
    },
  });
  t.after(() => hooks.deregister());

  const reactTrap = await import(legacyUrls.react);
  const vueTrap = await import(legacyUrls.vue);
  const wcTrap = await import(legacyUrls['web-components']);
  const { emitReact } = await import('@proto.ui/compiler/targets/react');
  const { emitVue3 } = await import('@proto.ui/compiler/targets/vue3');
  const { emitVue2 } = await import('@proto.ui/compiler/targets/vue2');
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  assert.deepEqual(wired, { react: true, vue: true, 'web-components': true });

  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired text generator was reached by the native module path');
    });
  }

  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { externBindings, loadProgram, normalize } = await import('./golden/harness.mjs');
  const targets = [
    {
      id: 'react',
      file: 'react.tsx.golden',
      emit: emitReact,
      trap: reactTrap,
      re: /unexpected legacy react emission/,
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
  const cohort = {
    react: { native: [], legacy: [], diagnostic: [] },
    vue3: { native: [], legacy: [], diagnostic: [] },
    vue2: { native: [], legacy: [], diagnostic: [] },
    'web-components': { native: [], legacy: [], diagnostic: [] },
  };

  for (const entry of MANIFEST) {
    const produced = await loadProgram(entry);
    if (produced.status !== 'produced') continue;
    for (const target of targets) {
      const before = target.trap.calls;
      const bindings = externBindings(produced.component, target.id);
      const options = Object.keys(bindings).length > 0 ? { bindings } : {};
      let output;
      try {
        output = target.emit(produced.component, options);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (error?.name === 'ComponentIRDiagnostic' && typeof error.code === 'string') {
          assert.equal(
            target.trap.calls,
            before,
            `${entry.id} ${target.id} diagnostic reached legacy`
          );
          cohort[target.id].diagnostic.push({ id: entry.id, code: error.code });
          continue;
        }
        if (!target.re.test(message)) throw error;
        assert.equal(target.trap.calls, before + 1, entry.id);
        cohort[target.id].legacy.push(entry.id);
        continue;
      }
      assert.equal(target.trap.calls, before, `${entry.id} ${target.id} reached a legacy emitter`);
      assert.doesNotMatch(output, /^  [^ ]/m, `${entry.id} ${target.id} uses legacy indentation`);
      const goldenUrl = new URL(
        `./golden/baseline/snapshots/${entry.id}/${target.file}`,
        import.meta.url
      );
      assert.equal(
        normalize(output),
        normalize(readFileSync(goldenUrl, 'utf8')),
        `${entry.id} ${target.id} drifted from its golden`
      );
      cohort[target.id].native.push(entry.id);
    }
  }

  for (const group of Object.values(cohort)) {
    group.native.sort();
    group.legacy.sort();
    group.diagnostic.sort(
      (left, right) => left.id.localeCompare(right.id) || left.code.localeCompare(right.code)
    );
  }
  const wc = cohort['web-components'];
  assert.equal(
    wc.native.length,
    WC_NATIVE,
    `web-components native ${wc.native.length} is not the admitted ${WC_NATIVE}`
  );
  assert.deepEqual(cohort, JSON.parse(readFileSync(COHORT_URL, 'utf8')));

  const nativeEntry = MANIFEST.find((item) => item.id === NATIVE_LOCAL_ID);
  const native = await loadProgram(nativeEntry);
  assert.equal(native.status, 'produced');
  const dropped = {
    ...native.component,
    capabilities: [{ kind: 'preferences', inputs: [], source: native.component.source }],
  };
  for (const target of targets) {
    assert.doesNotThrow(() => target.emit(native.component), `${target.id} NativeLocal`);
    const before = target.trap.calls;
    assert.throws(() => target.emit(dropped), target.re, `${target.id} admission drop`);
    assert.equal(target.trap.calls, before + 1, `${target.id} admission drop count`);
  }
});
