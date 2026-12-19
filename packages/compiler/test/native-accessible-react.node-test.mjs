// Bounded native React lowering for activation-bearing `accessible` roots and callback-bearing
// `control-label` targets driven by `TargetDescription.realizations` and `BodyAnalysis`.
// Preserves bounded admission (disjoint from callback-free a11y/label roots, sibling capabilities,
// composed modules, and non-opted-in targets) and verifies compile-time and runtime
// malformed-consumer controls.
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const resolveDir = fileURLToPath(new URL('../', import.meta.url));
const traitsEntry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const traitsProject = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);
const nativeTraitsEntry = fileURLToPath(
  new URL('./fixtures/authoring-native-traits/traits.proto.ts.txt', import.meta.url)
);
const nativeTraitsProject = fileURLToPath(
  new URL('./fixtures/authoring-native-traits/tsconfig.json', import.meta.url)
);

const accessibleActionSource = `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'accessible-action-button',
  setup(def) {
    const props = def.props.define({
      disabled: { type: 'boolean', default: false },
      label: { type: 'string', default: 'Mute' },
    });
    const on = def.state.define<boolean>('on', { initialize: () => false });
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const flip = def.action('flip', (run) => {
      run.set(on, !run.get(on));
      run.set(count, run.get(count) + 1);
    });
    const accessible = asAccessible();
    accessible.role('button');
    accessible.name(props.label);
    accessible.state('pressed', on);
    accessible.state('disabled', props.disabled);
    accessible.action('activate', flip);
    def.expose.state('on', on);
    def.expose.state('count', count);
    return (view) => view.el('button', {}, ['Mute']);
  },
});`;

const deduplicatedPressSource = `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'accessible-press-button',
  setup(def) {
    const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const flip = def.action('flip', (run) => {
      run.set(count, run.get(count) + 1);
    });
    const accessible = asAccessible();
    accessible.role('button');
    accessible.state('disabled', props.disabled);
    accessible.action('activate', flip);
    def.event.on('press.commit', flip);
    def.expose.state('count', count);
    return (view) => view.el('button', {}, ['Flip']);
  },
});`;

const pairedTargetSource = `import { asAccessible, asControlLabel, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'paired-accessible-target',
  setup(def) {
    const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    const on = def.state.define<boolean>('on', { initialize: () => false });
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const toggle = def.action('toggle', (run) => {
      run.set(on, !run.get(on));
      run.set(count, run.get(count) + 1);
    });
    const accessible = asAccessible();
    accessible.role('switch');
    accessible.state('pressed', on);
    accessible.state('disabled', props.disabled);
    accessible.action('activate', toggle);
    asControlLabel().target(toggle);
    def.expose.state('on', on);
    def.expose.state('count', count);
    return (view) => view.el('div', {}, [view.get(on) ? 'On' : 'Off']);
  },
});`;

const callbackFreeAccessibleSource = `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'callback-free-accessible',
  setup(def) {
    const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    const accessible = asAccessible();
    accessible.role('button');
    accessible.state('disabled', props.disabled);
    return (view) => view.el('button', {}, ['Plain']);
  },
});`;

const siblingFocusSource = `import { asAccessible, asControlLabel, asFocusable, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'focus-and-target',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const activate = def.action('activate', (run) => { run.set(count, run.get(count) + 1); });
    const focus = asFocusable();
    asAccessible().action('activate', activate);
    asControlLabel().target(activate);
    def.expose.state('count', count);
    def.expose.state('focused', focus.focused);
    return (view) => view.el('div', {}, ['Focused']);
  },
});`;

const composedTargetSource = `import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';
const Leaf = definePrototype({
  name: 'target-leaf',
  setup() {
    return (view) => view.el('span', {}, ['Leaf']);
  },
});
export default definePrototype({
  name: 'composed-target',
  setup(def) {
    const activate = def.action('activate', () => {});
    asControlLabel().target(activate);
    return (view) => view.el('div', {}, [view.child(Leaf, { key: 'leaf', props: {} })]);
  },
});`;

const reservedPropSource = `import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'reserved-target-prop',
  setup(def) {
    def.props.define({ instanceAssociations: { type: 'string', default: 'bad' } });
    const activate = def.action('activate', () => {});
    asControlLabel().target(activate);
    return (view) => view.el('div', {}, ['Bad']);
  },
});`;

async function bundleReactHarness(modules) {
  const lines = [
    'export { Component, createElement } from "react";',
    'export { createRoot } from "react-dom/client";',
    'export { flushSync } from "react-dom";',
    'export { createControlLabelRef, createLabelParticipant } from "@proto.ui/compiler/support/control-label";',
    ...Object.keys(modules).map((name) => `export * as ${name} from "generated:${name}";`),
  ];
  const result = await build({
    stdin: { contents: lines.join('\n'), loader: 'ts', resolveDir },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'harness',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'generated-a11y-modules',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path: specifier }) => ({
            path: specifier.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path: name }) => ({
            contents: modules[name],
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

function assertSyntheticTree(file) {
  let statements = 0;
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source position`);
    assert.equal(node.end, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source end`);
    assert.ok(
      node.flags & ts.NodeFlags.Synthesized,
      `${ts.SyntaxKind[node.kind]} is not a synthetic target node`
    );
    if (ts.isStatement(node)) statements++;
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(statements > 5, 'Expected a complete synthetic TypeScript module');
}

test('native React accessible activation and control-label target lowering', async (t) => {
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
        export { supportsEarlierReact } from ${JSON.stringify(legacyUrls.react)};
        export let calls = 0;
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
        if (result.url !== legacy || context.parentURL === shims[id]) continue;
        if (context.parentURL === targetUrls[id]) wired[id] = true;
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
  const { emitVue2 } = await import('@proto.ui/compiler/targets/vue2');
  const { emitVue3 } = await import('@proto.ui/compiler/targets/vue3');
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  const { createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const { analyzeComponent } = await import('../src/middle.ts');
  const { lowerLocalModule, supportsLocalModule } = await import('../src/emit/typescript-local.ts');
  const { reactLocalBinding } = await import('../src/hosts/react.ts');
  const { supportsWebComponentsLocal } = await import('../src/hosts/web-components.ts');
  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');
  const { HostValueError } = require('@proto.ui/compiler/support/values');
  assert.deepEqual(wired, { react: true, vue: false, 'web-components': false });

  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired text generator was reached by the native module path');
    });
  }

  function produce(
    source,
    publicName,
    { entry = traitsEntry, project = traitsProject, exportName = 'default' } = {}
  ) {
    const program = createProtoProgram({
      rootNames: [entry],
      project,
      ...(source !== undefined ? { sourceOverrides: { [entry]: source } } : {}),
    });
    const result = produceComponentIR(program, { fileName: entry, publicName, exportName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  }

  const targetIr = produce(undefined, 'NativeControlTarget', {
    entry: nativeTraitsEntry,
    project: nativeTraitsProject,
    exportName: 'NativeControlTarget',
  });
  const labelIr = produce(undefined, 'NativeControlLabel', {
    entry: nativeTraitsEntry,
    project: nativeTraitsProject,
    exportName: 'NativeControlLabel',
  });
  const actionButtonIr = produce(accessibleActionSource, 'AccessibleActionButton');
  const dedupButtonIr = produce(deduplicatedPressSource, 'AccessiblePressButton');
  const pairedIr = produce(pairedTargetSource, 'PairedAccessibleTarget');
  const focusTargetIr = produce(siblingFocusSource, 'FocusAndTarget');

  await t.test(
    'lowers NativeControlTarget, accessible activation, and paired target natively on React without legacy fallback',
    () => {
      const before = reactTrap.calls;
      const targetReact = emitReact(targetIr);
      const targetReact19 = emitReact(targetIr, { minimumReact: '19.2' });
      const actionReact = emitReact(actionButtonIr);
      const actionReact19 = emitReact(actionButtonIr, { minimumReact: '19.2' });
      const dedupReact = emitReact(dedupButtonIr);
      const pairedReact = emitReact(pairedIr);
      const pairedReact19 = emitReact(pairedIr, { minimumReact: '19.2' });
      const focusTargetReact = emitReact(focusTargetIr);
      const focusTargetReact19 = emitReact(focusTargetIr, { minimumReact: '19.2' });
      assert.equal(reactTrap.calls, before, 'admitted React capabilities reached legacy emitter');

      assert.match(targetReact, /readonly instanceAssociations\?: InstanceAssociations;/);
      assert.match(
        targetReact,
        /const \[\$labelParticipant\] = useState\(\(\) => createLabelParticipant\(\)\);/
      );
      assert.match(
        targetReact,
        /useLayoutEffect\(\(\) => \$labelParticipant\.update\(props\.instanceAssociations\), \[props\.instanceAssociations, props\.instanceAssociations\?\.controlLabel\]\);/
      );
      assert.match(
        targetReact,
        /\$labelParticipant\.attach\(_root, \$signal, \{ naming: false, activation: false \}, cur => \{/
      );
      assert.match(
        targetReact,
        /useInsertionEffect\(\(\) => \(\) => \$bindView\(null\), \[\$bindView\]\);/
      );
      assert.doesNotMatch(targetReact, /\bbindInputView\b|\busePublishedInputs\b/);

      assert.match(actionReact, /role: "button"/);
      assert.match(actionReact, /"aria-label": label/);
      assert.match(actionReact, /"aria-pressed": on \? "true" : "false"/);
      assert.match(actionReact, /"aria-disabled": disabled \? "true" : "false"/);
      assert.match(actionReact, /"data-pui-a11y-actions": "activate"/);
      assert.match(actionReact, /bindPress\(_root, \$signal, \{ commit: \[\(\) => \{/);
      assert.match(actionReact, /return !\$inputs\.disabled;/);
      assert.doesNotMatch(actionReact, /\bonClick:|\bbindInputView\b/);

      const dedupCommits = dedupReact.match(/observeNativeAction\(flip\(\)\)/g) ?? [];
      assert.equal(
        dedupCommits.length,
        1,
        'accessible.activate must deduplicate with press.commit'
      );
      assert.doesNotMatch(dedupReact, /\bonClick:/);

      assert.match(pairedReact, /role: "switch"/);
      assert.match(pairedReact, /"data-pui-a11y-actions": "activate"/);
      assert.match(pairedReact, /readonly instanceAssociations\?: InstanceAssociations;/);
      assert.match(pairedReact, /if \(!cur\(\) \|\| !\$owner\.active\(\)\)/);
      assert.match(pairedReact, /if \(\$inputs\.disabled\)/);
      assert.match(pairedReact, /bindPress\(_root, \$signal/);
      assert.match(focusTargetReact, /createFocusTarget/);
      assert.match(focusTargetReact, /\$focusTarget\.attach\(_root, \$signal/);
      assert.match(focusTargetReact, /createLabelParticipant/);
      assert.match(focusTargetReact, /bindPress\(_root, \$signal/);
      assert.doesNotMatch(focusTargetReact, /\bbindInputView\b/);

      for (const ir of [targetIr, actionButtonIr, dedupButtonIr, pairedIr, focusTargetIr]) {
        const unit = analyzeComponent(ir, 'react');
        const ast = lowerLocalModule(unit, (ctx) => reactLocalBinding(ctx, true), {
          keyedChildren: true,
          capabilities: ['accessible', 'control-label'],
        });
        assert.ok(ast, `expected synthetic AST for ${ir.name}`);
        assertSyntheticTree(ast);
      }

      typecheckNativeModule(
        [
          targetReact,
          targetReact19,
          actionReact,
          actionReact19,
          dedupReact,
          pairedReact,
          pairedReact19,
          focusTargetReact,
          focusTargetReact19,
        ],
        'react'
      );
    }
  );

  await t.test(
    'admission reads TargetDescription realizations and preserves bounded fallback',
    () => {
      for (const unsupportedTarget of ['gpui', 'flutter']) {
        assert.throws(
          () => analyzeComponent(targetIr, unsupportedTarget),
          (error) => error.code === 'host-lowering' && error.category === 'backend-missing',
          `control-label on ${unsupportedTarget}`
        );
      }
      assert.throws(
        () => analyzeComponent(actionButtonIr, 'gpui'),
        (error) => error.code === 'host-lowering' && error.category === 'backend-missing',
        'accessible callback on gpui'
      );

      const opts = { capabilities: ['accessible', 'control-label'] };
      const pairedUnit = analyzeComponent(pairedIr, 'react');
      assert.equal(supportsLocalModule(pairedUnit, opts), true);
      assert.equal(supportsLocalModule(pairedUnit), false, 'requires explicit capability opt-in');

      // Mutating TargetDescription realizations controls admission without target-name branching.
      const withoutAccessible = {
        ...pairedUnit,
        description: {
          ...pairedUnit.description,
          realizations: {
            ...pairedUnit.description.realizations,
            accessible: { role: 'unsupported', reason: 'disabled in probe' },
          },
        },
      };
      assert.equal(supportsLocalModule(withoutAccessible, opts), false);

      const withoutAccessibleCallback = {
        ...pairedUnit,
        description: {
          ...pairedUnit.description,
          realizations: {
            ...pairedUnit.description.realizations,
            accessible: { role: 'translated', reason: 'no callback', callback: 'none' },
          },
        },
      };
      assert.equal(supportsLocalModule(withoutAccessibleCallback, opts), false);

      const withoutAccessibleInput = {
        ...pairedUnit,
        description: {
          ...pairedUnit.description,
          realizations: {
            ...pairedUnit.description.realizations,
            accessible: { role: 'translated', reason: 'name only', inputs: ['name'] },
          },
        },
      };
      assert.equal(supportsLocalModule(withoutAccessibleInput, opts), false);

      const withoutControlLabel = {
        ...pairedUnit,
        description: {
          ...pairedUnit.description,
          realizations: {
            ...pairedUnit.description.realizations,
            'control-label': { role: 'unsupported', reason: 'disabled in probe' },
          },
        },
      };
      assert.equal(supportsLocalModule(withoutControlLabel, opts), false);

      const withoutReservedProp = {
        ...pairedUnit,
        description: {
          ...pairedUnit.description,
          realizations: {
            ...pairedUnit.description.realizations,
            'control-label': { role: 'translated', reason: 'no prop', reservedProps: [] },
          },
        },
      };
      assert.equal(supportsLocalModule(withoutReservedProp, opts), false);

      // A host opting into control-label without implementing `sync` must fail closed.
      assert.throws(
        () =>
          lowerLocalModule(
            analyzeComponent(targetIr, 'react'),
            (ctx) => {
              const host = reactLocalBinding(ctx, true);
              return { ...host, sync: undefined };
            },
            { capabilities: ['control-label'] }
          ),
        (error) => error.code === 'host-lowering' && error.category === 'backend-missing'
      );

      // Callback-free a11y/label roots use the already-admitted callback-free path.
      const callbackFreeAccIr = produce(callbackFreeAccessibleSource, 'CallbackFreeAccessible');
      const siblingIr = produce(siblingFocusSource, 'FocusAndTarget');
      const composedIr = produce(composedTargetSource, 'ComposedTarget');
      const svgIr = structuredClone(actionButtonIr);
      svgIr.view = {
        kind: 'svg',
        tag: 'svg',
        attributes: [],
        children: [],
        source: svgIr.view.source,
      };
      const slotIr = structuredClone(targetIr);
      slotIr.view = { kind: 'slot', source: slotIr.view.source };
      const nonNullaryIr = structuredClone(targetIr);
      nonNullaryIr.behaviors[0].params.push({
        id: 'extra:1',
        name: 'extra',
        type: 'bool',
        source: targetIr.source,
      });

      for (const [label, ir] of [
        ['callback-free accessible', callbackFreeAccIr],
        ['callback-free control-label', labelIr],
      ]) {
        assert.equal(
          supportsLocalModule(analyzeComponent(ir, 'react'), opts),
          true,
          `${label} keeps callback-free native admission`
        );
        const before = reactTrap.calls;
        emitReact(ir);
        assert.equal(reactTrap.calls, before, `${label} trap count`);
      }

      assert.equal(
        supportsLocalModule(analyzeComponent(siblingIr, 'react'), opts),
        true,
        'focus composes with accessible activation and control-label targets'
      );
      const siblingTrapBefore = reactTrap.calls;
      assert.match(emitReact(siblingIr), /createFocusTarget/);
      assert.equal(reactTrap.calls, siblingTrapBefore, 'sibling focus capability trap count');

      // Composed modules, non-element roots and malformed callbacks remain on the fallback path.
      for (const [label, ir] of [
        ['composed module', composedIr],
        ['svg root', svgIr],
        ['slot root', slotIr],
        ['non-nullary target callback', nonNullaryIr],
      ]) {
        assert.equal(
          supportsLocalModule(analyzeComponent(ir, 'react'), opts),
          false,
          `${label} must stay out of this bounded slice`
        );
        const before = reactTrap.calls;
        assert.throws(() => emitReact(ir), /no legacy fallback/, label);
        assert.equal(reactTrap.calls, before, `${label} trap count`);
      }

      // Vue 3, Vue 2, and Web Components now lower NativeControlTarget natively without legacy fallback.
      assert.equal(supportsWebComponentsLocal(analyzeComponent(targetIr, 'web-components')), true);
      for (const [name, emit, trap] of [
        ['vue3', emitVue3, vueTrap],
        ['vue2', emitVue2, vueTrap],
        ['web-components', emitWebComponents, wcTrap],
      ]) {
        const before = trap.calls;
        const out = emit(targetIr);
        assert.doesNotMatch(out, /\bbindInputView\b/, name);
        assert.equal(trap.calls, before, `${name} trap count`);
      }
    }
  );

  await t.test(
    'malformed consumer controls reject reserved prop collisions, invalid IR, and bad runtime props',
    () => {
      // Compile-time reserved host prop collision fails before emission without legacy fallback.
      const collidingIr = produce(reservedPropSource, 'ReservedTargetProp');
      const beforeCollision = reactTrap.calls;
      assert.throws(
        () => emitReact(collidingIr),
        (error) => error.code === 'host-name' && error.category === 'backend-missing'
      );
      assert.equal(reactTrap.calls, beforeCollision, 'reserved prop collision reached legacy');

      // Compile-time invalid IR cases fail closed with invalid-ir before emission.
      const malformedCases = [
        [
          'non-text accessible role',
          actionButtonIr,
          (ir) => {
            ir.capabilities[0].meta.role = 44;
          },
          'ir-shape',
        ],
        [
          'unknown accessible input name',
          actionButtonIr,
          (ir) => {
            ir.capabilities[0].inputs.push({
              name: 'checked',
              fn: ir.capabilities[0].inputs[1].fn,
              source: ir.source,
            });
          },
          'type-mismatch',
        ],
        [
          'non-bool accessible disabled input',
          actionButtonIr,
          (ir) => {
            const nameInput = ir.capabilities[0].inputs.find((i) => i.name === 'name');
            const disabledInput = ir.capabilities[0].inputs.find((i) => i.name === 'disabled');
            disabledInput.fn = nameInput.fn;
          },
          'type-mismatch',
        ],
        [
          'pure behavior passed as accessible callback',
          actionButtonIr,
          (ir) => {
            const pureFn = ir.behaviors.find((fn) => fn.phase === 'pure');
            ir.capabilities[0].callback = pureFn.binding.id;
          },
          'invalid-phase',
        ],
        [
          'unknown control-label callback binding',
          targetIr,
          (ir) => {
            ir.capabilities[0].callback = 'missing_callback';
          },
          'unknown-binding',
        ],
        [
          'invalid control-label metadata kind',
          targetIr,
          (ir) => {
            ir.capabilities[0].meta = { kind: 'target' };
          },
          'ir-shape',
        ],
      ];

      for (const [label, baseIr, mutate, expectedCode] of malformedCases) {
        const malformed = structuredClone(baseIr);
        mutate(malformed);
        const before = reactTrap.calls;
        assert.throws(
          () => emitReact(malformed),
          (error) => error.code === expectedCode && error.category === 'invalid-ir',
          label
        );
        assert.equal(reactTrap.calls, before, `${label} reached legacy`);
      }

      // Runtime malformed React prop controls via SSR execution of generated output.
      const generated = emitReact(actionButtonIr);
      const commonjs = ts.transpileModule(generated, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      }).outputText;
      const mod = { exports: {} };
      new Function('require', 'module', 'exports', commonjs)(require, mod, mod.exports);
      const { AccessibleActionButton } = mod.exports;
      const { createElement } = require('react');
      const { renderToStaticMarkup } = require('react-dom/server');

      assert.equal(
        renderToStaticMarkup(createElement(AccessibleActionButton)),
        '<button type="button" role="button" aria-label="Mute" aria-pressed="false" aria-disabled="false" data-pui-a11y-actions="activate">Mute</button>'
      );
      assert.equal(
        renderToStaticMarkup(
          createElement(AccessibleActionButton, { disabled: true, label: 'Unmute' })
        ),
        '<button type="button" role="button" aria-label="Unmute" aria-pressed="false" aria-disabled="true" data-pui-a11y-actions="activate">Mute</button>'
      );
      for (const badDisabled of ['yes', 1, null]) {
        assert.throws(
          () =>
            renderToStaticMarkup(createElement(AccessibleActionButton, { disabled: badDisabled })),
          (error) =>
            error instanceof HostValueError &&
            error.name === 'HostValueError' &&
            error.code === 'invalid-host-value' &&
            error.origin === 'AccessibleActionButton.disabled'
        );
      }
      for (const badLabel of [42, null, {}]) {
        assert.throws(
          () => renderToStaticMarkup(createElement(AccessibleActionButton, { label: badLabel })),
          (error) =>
            error instanceof HostValueError &&
            error.name === 'HostValueError' &&
            error.code === 'invalid-host-value' &&
            error.origin === 'AccessibleActionButton.label'
        );
      }
    }
  );

  await t.test(
    'Chromium runtime verifies activation, disabled guards, negative-control mutants, and malformed instanceAssociations',
    async (sub) => {
      const actionOriginal = emitReact(actionButtonIr);
      const actionMutant = actionOriginal.replace(/return !\$inputs\.disabled;/, 'return true;');
      assert.notEqual(actionMutant, actionOriginal, 'expected accessible disabled press guard');

      const pairedOriginal = emitReact(pairedIr);
      const pairedMutant = pairedOriginal.replace(
        /if \(\$inputs\.disabled\)\s+return;/,
        'if (false)\n            return;'
      );
      assert.notEqual(pairedMutant, pairedOriginal, 'expected control-label target disabled guard');

      const targetOriginal = emitReact(targetIr);
      const focusOriginal = emitReact(produce(siblingFocusSource, 'FocusAndTarget'));
      const script = await bundleReactHarness({
        actionOriginal,
        actionMutant,
        pairedOriginal,
        pairedMutant,
        targetOriginal,
        focusOriginal,
      });

      const browser = await chromium.launch({
        executablePath: process.env.PUI_CHROMIUM_EXECUTABLE,
      });
      sub.after(() => browser.close());
      const page = await browser.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      sub.after(() => page.close());

      await page.addScriptTag({ content: script });
      const trace = await page.evaluate(async () => {
        const {
          Component,
          createElement,
          createRoot,
          flushSync,
          createControlLabelRef,
          createLabelParticipant,
          actionOriginal,
          actionMutant,
          pairedOriginal,
          pairedMutant,
          targetOriginal,
          focusOriginal,
        } = window.harness;
        const settle = () =>
          new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const runAction = async (Comp) => {
          const steps = [];
          for (const disabled of [true, false]) {
            const host = document.body.appendChild(document.createElement('main'));
            const root = createRoot(host);
            const ref = { current: null };
            flushSync(() => root.render(createElement(Comp, { disabled, label: 'Mute', ref })));
            const el = host.firstElementChild;
            const snap = () => [
              el.getAttribute('role'),
              el.getAttribute('aria-label'),
              el.getAttribute('aria-pressed'),
              el.getAttribute('aria-disabled'),
              el.getAttribute('data-pui-a11y-actions'),
              ref.current.on,
              ref.current.count,
            ];
            steps.push(snap());
            el.click();
            await settle();
            steps.push(snap());
            flushSync(() => root.unmount());
            host.remove();
          }
          return steps;
        };

        const runPaired = async (Comp) => {
          const steps = [];
          for (const disabled of [false, true]) {
            const label = document.body.appendChild(document.createElement('span'));
            label.textContent = 'Enable alerts';
            const controller = new AbortController();
            const labelPart = createLabelParticipant();
            const controlLabel = createControlLabelRef();
            labelPart.attach(label, controller.signal, { naming: true, activation: true });
            labelPart.update({ controlLabel });

            const host = document.body.appendChild(document.createElement('main'));
            const root = createRoot(host);
            const ref = { current: null };
            flushSync(() =>
              root.render(
                createElement(Comp, {
                  disabled,
                  instanceAssociations: { controlLabel },
                  ref,
                })
              )
            );
            await settle();
            const target = host.firstElementChild;
            const named = () => {
              const by = target.getAttribute('aria-labelledby');
              return by ? (document.getElementById(by)?.textContent ?? null) : null;
            };
            const box = label.getBoundingClientRect();
            const at = { clientX: box.x + 2, clientY: box.y + 2, bubbles: true, composed: true };
            const pointer = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true };
            label.dispatchEvent(new PointerEvent('pointerdown', pointer));
            label.dispatchEvent(new PointerEvent('pointerup', pointer));
            label.dispatchEvent(new PointerEvent('click', { ...pointer, detail: 1 }));
            await settle();
            steps.push([
              named(),
              target.getAttribute('role'),
              target.getAttribute('aria-pressed'),
              target.getAttribute('aria-disabled'),
              ref.current.on,
              ref.current.count,
            ]);

            if (!disabled) {
              // Clearing instanceAssociations removes naming and disconnects label activation.
              flushSync(() => root.render(createElement(Comp, { disabled, ref })));
              await settle();
              label.dispatchEvent(new PointerEvent('pointerdown', pointer));
              label.dispatchEvent(new PointerEvent('pointerup', pointer));
              label.dispatchEvent(new PointerEvent('click', { ...pointer, detail: 1 }));
              await settle();
              steps.push([named(), ref.current.count]);
            }

            flushSync(() => root.unmount());
            host.remove();
            controller.abort();
            label.remove();
          }
          return steps;
        };

        const runFocusTarget = async (Comp) => {
          const host = document.body.appendChild(document.createElement('main'));
          const root = createRoot(host);
          const ref = { current: null };
          flushSync(() => root.render(createElement(Comp, { ref })));
          await settle();
          const target = host.firstElementChild;
          const snap = () => [target.tabIndex, ref.current.focused, ref.current.count];
          const steps = [snap()];
          target.focus();
          await settle();
          steps.push(snap());
          target.blur();
          await settle();
          steps.push(snap());
          const box = target.getBoundingClientRect();
          const at = { clientX: box.x + 2, clientY: box.y + 2, bubbles: true, composed: true };
          const pointer = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true };
          target.dispatchEvent(new PointerEvent('pointerdown', pointer));
          target.dispatchEvent(new PointerEvent('pointerup', pointer));
          target.dispatchEvent(new PointerEvent('click', { ...pointer, detail: 1 }));
          await settle();
          steps.push(snap());
          flushSync(() => root.unmount());
          host.remove();
          return steps;
        };

        class Boundary extends Component {
          constructor(props) {
            super(props);
            this.state = { error: null };
          }
          static getDerivedStateFromError(error) {
            return { error };
          }
          componentDidCatch(error) {
            this.props.onError(error);
          }
          render() {
            return this.state.error ? null : this.props.children;
          }
        }

        const malformedMessages = [];
        for (const bad of [null, 'bad', { extra: 1 }, { controlLabel: 'not-a-ref' }]) {
          const host = document.body.appendChild(document.createElement('main'));
          const root = createRoot(host);
          let caught = null;
          flushSync(() =>
            root.render(
              createElement(
                Boundary,
                { onError: (err) => (caught = { name: err.name, message: err.message }) },
                createElement(targetOriginal.NativeControlTarget, { instanceAssociations: bad })
              )
            )
          );
          malformedMessages.push(caught);
          flushSync(() => root.unmount());
          host.remove();
        }

        return {
          actionOriginal: await runAction(actionOriginal.AccessibleActionButton),
          actionMutant: await runAction(actionMutant.AccessibleActionButton),
          pairedOriginal: await runPaired(pairedOriginal.PairedAccessibleTarget),
          pairedMutant: await runPaired(pairedMutant.PairedAccessibleTarget),
          focusOriginal: await runFocusTarget(focusOriginal.FocusAndTarget),
          malformedMessages,
        };
      });

      assert.deepEqual(pageErrors, []);
      assert.deepEqual(trace.actionOriginal, [
        ['button', 'Mute', 'false', 'true', 'activate', false, 0],
        ['button', 'Mute', 'false', 'true', 'activate', false, 0],
        ['button', 'Mute', 'false', 'false', 'activate', false, 0],
        ['button', 'Mute', 'true', 'false', 'activate', true, 1],
      ]);
      // Mutant dropping disabled guard commits while disabled.
      assert.deepEqual(trace.actionMutant[1], [
        'button',
        'Mute',
        'true',
        'true',
        'activate',
        true,
        1,
      ]);

      assert.deepEqual(trace.pairedOriginal, [
        ['Enable alerts', 'switch', 'true', 'false', true, 1],
        [null, 1],
        ['Enable alerts', 'switch', 'false', 'true', false, 0],
      ]);
      // Mutant dropping target disabled guard activates while disabled.
      assert.deepEqual(trace.pairedMutant[2], ['Enable alerts', 'switch', 'true', 'true', true, 1]);
      assert.deepEqual(trace.focusOriginal, [
        [0, false, 0],
        [0, true, 0],
        [0, false, 0],
        [0, false, 1],
      ]);

      assert.equal(trace.malformedMessages.length, 4);
      for (const entry of trace.malformedMessages) {
        assert.ok(entry, 'expected malformed instanceAssociations to throw');
        assert.equal(entry.name, 'TypeError');
        assert.match(entry.message, /\[InstanceAssociations\]/);
      }
    }
  );
});
