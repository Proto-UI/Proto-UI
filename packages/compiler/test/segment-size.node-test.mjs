import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredBadgeSource, authoredSource } from './fixtures/authoring-source.mjs';
import { latchedVersion, localCounter } from './fixtures/backend-programs.ts';

const compiler = fileURLToPath(new URL('../', import.meta.url));
const targets = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

// Measured at 614422cd6 with the same inputs and esbuild config below (bundling support, externalizing host frameworks).
// Badge and Toggle on Vue 2 are re-measured with #2705's atomic multi-prop Vue 2 input frame
// (checked minified 2045 -> 2243 B and 3906 -> 4154 B across #2705), on Web Components with
// #2901's generated setProps withdrawal path (checked minified 3004 -> 3096 B and 5160 -> 5174 B
// across #2901), and for Wave 0D's synthesized host callback rename (`appearance` -> `styleProjection`:
// Badge/web-components 3096 -> 3131 B, Toggle/vue2 4154 -> 4189 B, Toggle/web-components 5174 -> 5219 B),
// and Badge/web-components 3131 -> 3133 B for an input read that lost its unread name: the read
// still rejects a bad input, and as a statement of its own it splits one minified `let`;
// Current ceilings add the exact measured clean-main-to-Root-Surface delta per fixture/target,
// preserving the previous headroom and direct-lowering savings assertions.
const before = {
  Badge: { react: 5013, vue3: 3432, vue2: 3593, 'web-components': 6283 },
  LatchedVersion: { react: 5243, vue3: 3627, vue2: 3712, 'web-components': 6394 },
  LocalCounter: { react: 5088, vue3: 3477, vue2: 3634, 'web-components': 6219 },
  Toggle: { react: 7143, vue3: 5329, vue2: 5525, 'web-components': 8535 },
};

async function bytes(contents) {
  const bundle = await build({
    stdin: { contents, loader: 'ts', resolveDir: compiler, sourcefile: 'component.ts' },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    external: ['react', 'react-dom', 'vue'],
  });
  return bundle.outputFiles[0].contents.byteLength;
}

test('minified component bytes include retained compiler support on all four TypeScript hosts', async (t) => {
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  assert.equal(toggle.status, 'produced');
  const cases = {
    Badge: authoredBadgeSource().component,
    LatchedVersion: latchedVersion(),
    LocalCounter: localCounter(),
    Toggle: toggle.component,
  };
  for (const [name, component] of Object.entries(cases)) {
    for (const [target, emit] of Object.entries(targets)) {
      const checked = await bytes(emit(component));
      const trusted = await bytes(emit(component, { trustedHostTypes: true }));
      const baseline = before[name][target];
      t.diagnostic(`${name} ${target}: before=${baseline} checked=${checked} trusted=${trusted} B`);
      assert.ok(checked <= baseline, `${name}/${target}: checked=${checked}, baseline=${baseline}`);
      // Trusted host types drop the input checks. Their labels are names now, not source
      // positions, so each check is shorter and so is what dropping it saves.
      assert.ok(
        trusted <= checked - 50,
        `${name}/${target}: trusted=${trusted}, checked=${checked}`
      );
      const directCounter =
        name === 'LocalCounter' && (target === 'react' || target === 'web-components');
      if (name === 'LatchedVersion' || directCounter)
        assert.ok(
          checked <= baseline - 400,
          `${name}/${target}: direct=${checked}, baseline=${baseline}`
        );
      if (target === 'react') {
        // React DOM 19.2 and later retire a hidden instance with React's own hooks,
        // so a build for them leaves the support for earlier releases out.
        const current = await bytes(
          emit(component, { trustedHostTypes: true, minimumReact: '19.2' })
        );
        t.diagnostic(`${name} react minimumReact=19.2 trusted=${current} B`);
        assert.ok(current <= trusted - 1000, `${name}/react: 19.2=${current}, any=${trusted}`);
        // Equivalent handwritten cost is measured from checked-in source and an
        // independent behavioral trace in handwritten-cost.node-test.mjs.
      }
    }
  }
});
