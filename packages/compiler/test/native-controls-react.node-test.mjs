// Bounded native React lowering for R6.4 native controls (`file-picker` and `text-control`)
// driven by `TargetDescription.realizations` and `BodyAnalysis`.
// Verifies actual view/owner lifetime ordering, target-description mutation sensitivity,
// bounded fallback preservation, strict TypeScript checking, malformed-consumer controls,
// and Chromium behavioral traces with discriminating mutants.
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const resolveDir = fileURLToPath(new URL('../', import.meta.url));
const controlsEntry = fileURLToPath(
  new URL('./fixtures/authoring-native-controls/controls.proto.ts.txt', import.meta.url)
);
const controlsProject = fileURLToPath(
  new URL('./fixtures/authoring-native-controls/tsconfig.json', import.meta.url)
);
const boundariesEntry = fileURLToPath(
  new URL('./fixtures/authoring-flutter-boundaries/boundaries.proto.ts.txt', import.meta.url)
);
const boundariesProject = fileURLToPath(
  new URL('./fixtures/authoring-flutter-boundaries/tsconfig.json', import.meta.url)
);

const lifecyclePickerSource = `import {
  definePrototype,
  type FileSelectionFacts,
} from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'lifecycle-picker',
  setup(def) {
    const props = def.props.define({
      accept: { type: 'string', default: '' },
      multiple: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
    });
    const selected = def.expose.event<FileSelectionFacts>('selected');
    const closed = def.expose.event<string>('closed');
    const observe = def.action<[FileSelectionFacts], void>('observe', (run, facts) =>
      run.emit(selected, facts)
    );
    def.lifecycle.onUnmounted(def.action('onClose', (run) => run.emit(closed, 'view-ended')));
    const picker = def.native.filePicker({
      accept: props.accept,
      multiple: props.multiple,
      disabled: props.disabled,
      onSelection: observe,
    });
    def.expose.method('resetSelection', picker.reset);
    return (view) => view.nativeControl();
  },
});`;

const singleEditorSource = `import {
  definePrototype,
  type TextEditFacts,
} from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'single-editor',
  setup(def) {
    const props = def.props.define({
      value: { type: 'string', optional: true, controlMode: 'dynamic' },
      defaultValue: { type: 'string', default: 'seed' },
      disabled: { type: 'boolean', default: false },
      readOnly: { type: 'boolean', default: false },
      placeholder: { type: 'string', default: '' },
      maxLength: { type: 'number', default: 64 },
      fieldName: { type: 'string', default: 'entry' },
    });
    const suffix = def.state.define<string>('suffix', { initialize: () => '' });
    const name = def.derive('name', (read) => read.get(props.fieldName) + read.get(suffix));
    def.expose.action(
      'rename',
      def.action<[string], void>('rename', (run, next) => run.set(suffix, next))
    );
    const edits = def.expose.event<TextEditFacts>('edited');
    const publish = def.action<[TextEditFacts], void>('publish', (run, facts) =>
      run.emit(edits, facts)
    );
    def.native.textControl({
      lineMode: 'single',
      value: props.value,
      defaultValue: props.defaultValue,
      disabled: props.disabled,
      readOnly: props.readOnly,
      placeholder: props.placeholder,
      maxLength: props.maxLength,
      name,
      onEdit: publish,
    });
    return (renderer) => renderer.nativeControl();
  },
});`;

const multiEditorSource = `import {
  definePrototype,
  type TextEditFacts,
} from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'multi-editor',
  setup(def) {
    const props = def.props.define({
      value: { type: 'string', optional: true, controlMode: 'dynamic' },
      defaultValue: { type: 'string', default: 'seed' },
      disabled: { type: 'boolean', default: false },
      readOnly: { type: 'boolean', default: false },
      placeholder: { type: 'string', default: '' },
    });
    const edits = def.expose.event<TextEditFacts>('edited');
    const publish = def.action<[TextEditFacts], void>('publish', (run, facts) =>
      run.emit(edits, facts)
    );
    def.native.textControl({
      lineMode: 'multiline',
      value: props.value,
      defaultValue: props.defaultValue,
      disabled: props.disabled,
      readOnly: props.readOnly,
      placeholder: props.placeholder,
      onEdit: publish,
    });
    return (renderer) => renderer.nativeControl();
  },
});`;

const reservedRefPickerSource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'reserved-ref-picker',
  setup(def) {
    def.props.define({ ref: { type: 'string', default: 'bad' } });
    def.native.filePicker({});
    return (view) => view.nativeControl();
  },
});`;

async function bundleReactHarness(modules) {
  const lines = [
    'export { Component, createElement } from "react";',
    'export { createRoot } from "react-dom/client";',
    'export { flushSync } from "react-dom";',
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
        name: 'generated-native-control-modules',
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

test('native React file-picker and text-control lowering', async (t) => {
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
  const { validateComponent } = await import('../src/targets/validate.ts');
  const { lowerLocalModule, supportsLocalModule } = await import('../src/emit/typescript-local.ts');
  const { reactLocalBinding } = await import('../src/hosts/react.ts');
  const { supportsWebComponentsLocal } = await import('../src/hosts/web-components.ts');
  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');
  const { HostValueError } = require('@proto.ui/compiler/support/values');
  assert.deepEqual(wired, { react: true, vue: true, 'web-components': true });

  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired text generator was reached by the native module path');
    });
  }

  function produce(
    source,
    publicName,
    { entry = controlsEntry, project = controlsProject, exportName = 'default' } = {}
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

  const pickerIr = produce(undefined, 'Picker', { exportName: 'Picker' });
  const pictureIr = produce(undefined, 'Picture', { exportName: 'Picture' });
  const stateEditorIr = produce(undefined, 'StateEditor', {
    entry: boundariesEntry,
    project: boundariesProject,
    exportName: 'StateEditor',
  });
  const lifecyclePickerIr = produce(lifecyclePickerSource, 'LifecyclePicker');
  const singleEditorIr = produce(singleEditorSource, 'SingleEditor');
  const multiEditorIr = produce(multiEditorSource, 'MultiEditor');

  const pickerReact = emitReact(pickerIr);
  const pickerReact19 = emitReact(pickerIr, { minimumReact: '19.2' });
  const pictureReact = emitReact(pictureIr);
  const pictureReact19 = emitReact(pictureIr, { minimumReact: '19.2' });
  const stateEditorReact = emitReact(stateEditorIr);
  const stateEditorReact19 = emitReact(stateEditorIr, { minimumReact: '19.2' });
  const lifecyclePickerReact = emitReact(lifecyclePickerIr);
  const singleEditorReact = emitReact(singleEditorIr);
  const singleEditorReact19 = emitReact(singleEditorIr, { minimumReact: '19.2' });
  const multiEditorReact = emitReact(multiEditorIr);
  const multiEditorReact19 = emitReact(multiEditorIr, { minimumReact: '19.2' });

  await t.test(
    'lowers file-picker, image-view and text-control natively on React without legacy fallback',
    () => {
      assert.equal(reactTrap.calls, 0, 'admitted native controls reached legacy react emitter');

      assert.match(pickerReact, /createFilePicker\(true\)/);
      assert.match(pickerReact, /bindViewEpoch\(\(_root, \$signal\) => \{/);
      assert.match(pickerReact, /\$nativeControl\.attach\(_root, \$signal, \$facts => \{/);
      assert.match(
        pickerReact,
        /useInsertionEffect\(\(\) => \(\) => \$bindView\(null\), \[\$bindView\]\);/
      );
      assert.match(
        pickerReact,
        /\$nativeControl\.update\(\{ accept: accept, multiple: multiple, disabled: disabled \}\);/
      );
      assert.match(pickerReact, /resetSelection\(\): void;/);
      assert.match(
        pickerReact,
        /if \(!\$owner\.active\(\)\)\n\s+return;\n\s+\$nativeControl\.reset\(\);/
      );
      assert.match(
        pickerReact,
        /createElement\("input", \{\n\s+ref: \$bindView,\n\s+type: "file"\n\s+\}\)/
      );
      assert.doesNotMatch(
        pickerReact,
        /\bbindInputView\b|\busePublishedInputs\b|\$updateNativeControl/
      );

      assert.match(pictureReact, /createImageView\(\)/);
      assert.match(pictureReact, /\$nativeControl\.attach\(_root, \$signal, \$facts => \{/);
      assert.match(pictureReact, /observeNativeAction\(observe\(\$facts\)\);/);
      assert.match(pictureReact, /createElement\("img", \{/);
      assert.doesNotMatch(pictureReact, /\bbindInputView\b|\bFieldStore\b/);

      assert.match(stateEditorReact, /createTextControl\(true\)/);
      assert.match(stateEditorReact, /\$nativeControl\.attach\(_root, \$signal\);/);
      assert.match(stateEditorReact, /function \$updateNativeControl\(\): void \{/);
      assert.match(
        stateEditorReact,
        /\$nativeControl\.update\(\{ defaultValue: initialRef\.current \}\);/
      );
      assert.match(stateEditorReact, /\$updateNativeControl\(\);/);
      assert.match(stateEditorReact, /createElement\("input", \{/);
      assert.doesNotMatch(stateEditorReact, /type: "file"|\bbindInputView\b/);

      assert.match(singleEditorReact, /createTextControl\(true\)/);
      assert.match(singleEditorReact, /const \$inputs = \$owner\.read\(\);/);
      assert.match(singleEditorReact, /\$nativeControl\.attach\(_root, \$signal, \$facts => \{/);
      assert.match(singleEditorReact, /observeNativeAction\(publish\(\$facts\)\);/);
      assert.match(singleEditorReact, /createElement\("input", \{/);

      assert.match(multiEditorReact, /createTextControl\(true\)/);
      assert.match(multiEditorReact, /createElement\("textarea", \{/);

      for (const ir of [
        pickerIr,
        pictureIr,
        stateEditorIr,
        lifecyclePickerIr,
        singleEditorIr,
        multiEditorIr,
      ]) {
        const unit = analyzeComponent(ir, 'react');
        const ast = lowerLocalModule(unit, (ctx) => reactLocalBinding(ctx, true), {
          keyedChildren: true,
          capabilities: ['file-picker', 'image-view', 'text-control'],
        });
        assert.ok(ast, `expected synthetic AST for ${ir.name}`);
        assertSyntheticTree(ast);
      }

      typecheckNativeModule(
        [
          pickerReact,
          pickerReact19,
          pictureReact,
          pictureReact19,
          stateEditorReact,
          stateEditorReact19,
          lifecyclePickerReact,
          singleEditorReact,
          singleEditorReact19,
          multiEditorReact,
          multiEditorReact19,
        ],
        'react'
      );
    }
  );

  await t.test(
    'admission reads TargetDescription realizations and preserves bounded fallback',
    () => {
      for (const target of ['gpui', 'flutter']) {
        assert.throws(
          () => analyzeComponent(pickerIr, target),
          (error) => error.code === 'host-lowering' && error.category === 'backend-missing',
          `file-picker on ${target}`
        );
      }
      assert.throws(
        () => analyzeComponent(stateEditorIr, 'gpui'),
        (error) => error.code === 'host-lowering' && error.category === 'backend-missing',
        'text-control on gpui'
      );
      assert.throws(
        () => analyzeComponent(singleEditorIr, 'flutter'),
        (error) => error.code === 'host-lowering' && error.category === 'backend-missing',
        'text-control callback/name on flutter'
      );

      const opts = { capabilities: ['file-picker', 'image-view', 'text-control'] };
      const pickerUnit = analyzeComponent(pickerIr, 'react');
      const pictureUnit = analyzeComponent(pictureIr, 'react');
      const stateUnit = analyzeComponent(stateEditorIr, 'react');
      const singleUnit = analyzeComponent(singleEditorIr, 'react');
      const multiUnit = analyzeComponent(multiEditorIr, 'react');

      assert.equal(supportsLocalModule(pickerUnit, opts), true);
      assert.equal(supportsLocalModule(pictureUnit, opts), true);
      assert.equal(supportsLocalModule(stateUnit, opts), true);
      assert.equal(supportsLocalModule(singleUnit, opts), true);
      assert.equal(supportsLocalModule(multiUnit, opts), true);
      assert.equal(supportsLocalModule(pickerUnit), false, 'requires explicit capability opt-in');
      assert.equal(supportsLocalModule(stateUnit), false, 'requires explicit capability opt-in');

      const withRealization = (unit, kind, patch) => {
        const nextRealization = patch(unit.description.realizations[kind]);
        const nextBodies = new Map(unit.bodies);
        const body = unit.bodies.get(unit.ir.id);
        const nextBodyRealizations = new Map(body.realizations);
        if (nextRealization.role === 'unsupported') nextBodyRealizations.delete(kind);
        else nextBodyRealizations.set(kind, nextRealization);
        nextBodies.set(unit.ir.id, { ...body, realizations: nextBodyRealizations });
        return {
          ...unit,
          bodies: nextBodies,
          description: {
            ...unit.description,
            realizations: {
              ...unit.description.realizations,
              [kind]: nextRealization,
            },
          },
        };
      };

      // TargetDescription mutations genuinely govern admission for file-picker.
      for (const [label, patch] of [
        ['unsupported role', () => ({ role: 'unsupported', reason: 'disabled in probe' })],
        ['missing factory', (r) => ({ ...r, factory: undefined })],
        ['missing tag', (r) => ({ ...r, tag: undefined })],
        ['missing inputType', (r) => ({ ...r, inputType: undefined })],
        ['callback none', (r) => ({ ...r, callback: 'none' })],
        ['callback nullary', (r) => ({ ...r, callback: 'nullary' })],
        ['restricted inputs', (r) => ({ ...r, inputs: ['accept'] })],
        ['restricted metadata', (r) => ({ ...r, metadata: [] })],
        ['excluding native-control root', (r) => ({ ...r, roots: ['element'] })],
      ]) {
        assert.equal(
          supportsLocalModule(withRealization(pickerUnit, 'file-picker', patch), opts),
          false,
          `file-picker: ${label}`
        );
      }

      // TargetDescription mutations genuinely govern admission for text-control.
      assert.equal(
        supportsLocalModule(
          withRealization(multiUnit, 'text-control', (r) => ({ ...r, multiline: undefined })),
          opts
        ),
        false,
        'multiline text-control requires realization.multiline'
      );
      assert.equal(
        supportsLocalModule(
          withRealization(stateUnit, 'text-control', (r) => ({ ...r, multiline: undefined })),
          opts
        ),
        true,
        'single-line text-control does not require realization.multiline'
      );
      assert.equal(
        supportsLocalModule(
          withRealization(singleUnit, 'text-control', (r) => ({ ...r, callback: 'none' })),
          opts
        ),
        false,
        'callback-bearing text-control rejects callback: none'
      );
      assert.equal(
        supportsLocalModule(
          withRealization(stateUnit, 'text-control', (r) => ({ ...r, callback: 'none' })),
          opts
        ),
        true,
        'callback-free text-control stays admitted with callback: none'
      );
      assert.equal(
        supportsLocalModule(
          withRealization(multiUnit, 'text-control', (r) => ({ ...r, modes: ['single'] })),
          opts
        ),
        false,
        'multiline text-control rejects single-only modes'
      );

      // A host opting into native controls without implementing `sync` must fail closed.
      for (const ir of [pickerIr, stateEditorIr]) {
        assert.throws(
          () =>
            lowerLocalModule(
              analyzeComponent(ir, 'react'),
              (ctx) => {
                const host = reactLocalBinding(ctx, true);
                return { ...host, sync: undefined };
              },
              opts
            ),
          (error) => error.code === 'host-lowering' && error.category === 'backend-missing',
          `${ir.name} without host.sync`
        );
      }

      // Bounded fallback preserves sibling capabilities, composed modules, and other targets.
      const focusEditorIr = produce(undefined, 'Single', { exportName: 'Single' });
      const composedControlsIr = produce(undefined, 'Controls', { exportName: 'default' });
      assert.equal(
        supportsLocalModule(analyzeComponent(focusEditorIr, 'react'), opts),
        true,
        'focus + text-control must lower natively'
      );
      const focusEditorReact = emitReact(focusEditorIr);
      assert.match(focusEditorReact, /createFocusTarget\(\)/);
      assert.match(focusEditorReact, /\$focusTarget\.attach\(_root, \$signal, /);
      assert.match(focusEditorReact, /\$nativeControl\.attach\(_root, \$signal, \$facts => \{/);
      assert.match(focusEditorReact, /focusSelf\(options\?: FocusRequestOptions\): void/);
      assert.equal(reactTrap.calls, 0, 'focus + text-control reached legacy react emitter');
      assert.equal(
        supportsLocalModule(analyzeComponent(composedControlsIr, 'react'), {
          ...opts,
          keyedChildren: true,
        }),
        true,
        'composed native controls now lower natively'
      );
      const beforeControls = reactTrap.calls;
      const composedControlsReact = emitReact(composedControlsIr);
      assert.match(composedControlsReact, /createTextControl\(true\)/);
      assert.doesNotMatch(composedControlsReact, /\bbindInputView\b/);
      assert.equal(
        reactTrap.calls,
        beforeControls,
        'composed Controls must not reach legacy react emitter'
      );

      assert.equal(supportsWebComponentsLocal(analyzeComponent(pickerIr, 'web-components')), true);
      assert.equal(
        supportsWebComponentsLocal(analyzeComponent(stateEditorIr, 'web-components')),
        true
      );
      for (const [name, emit, trap] of [
        ['vue3', emitVue3, vueTrap],
        ['vue2', emitVue2, vueTrap],
      ]) {
        for (const ir of [pickerIr, stateEditorIr, focusEditorIr, composedControlsIr]) {
          const before = trap.calls;
          const out = emit(ir);
          assert.doesNotMatch(out, /\bbindInputView\b/, `${name}/${ir.name}`);
          assert.equal(trap.calls, before, `${name}/${ir.name} trap count`);
        }
      }
      {
        const before = wcTrap.calls;
        assert.throws(
          () => emitWebComponents(focusEditorIr),
          /unexpected legacy web-components emission/,
          'web-components/focus + text-control'
        );
        assert.equal(wcTrap.calls, before + 1, 'web-components/focus + text-control trap count');
      }
    }
  );

  await t.test(
    'malformed consumer controls reject reserved props, invalid IR, and bad runtime props',
    () => {
      const collidingIr = produce(reservedRefPickerSource, 'ReservedRefPicker');
      const beforeCollision = reactTrap.calls;
      assert.throws(
        () => emitReact(collidingIr),
        (error) => error.code === 'host-name' && error.category === 'backend-missing'
      );
      assert.equal(reactTrap.calls, beforeCollision, 'reserved prop collision reached legacy');

      const malformedCases = [
        [
          'non-native-control root tag',
          pickerIr,
          (ir) => {
            ir.view.tag = 'div';
          },
          'ir-shape',
        ],
        [
          'non-empty native-control children',
          pickerIr,
          (ir) => {
            ir.view.children.push({ kind: 'slot', source: ir.view.source });
          },
          'ir-shape',
        ],
        [
          'empty file-picker reset command',
          pickerIr,
          (ir) => {
            ir.capabilities[0].meta.reset = '';
          },
          'ir-shape',
        ],
        [
          'duplicate file-picker reset name',
          pickerIr,
          (ir) => {
            ir.actions.push({
              name: ir.capabilities[0].meta.reset,
              fn: ir.capabilities[0].callback,
            });
          },
          'ir-shape',
        ],
        [
          'malformed file-picker callback names field',
          pickerIr,
          (ir) => {
            ir.types[1].fields.find((f) => f.name === 'names').type = 'tokens';
          },
          'type-mismatch',
        ],
        [
          'unknown text-control lineMode',
          stateEditorIr,
          (ir) => {
            ir.capabilities[0].mode = 'rows';
          },
          'ir-shape',
        ],
        [
          'duplicate native control capabilities',
          stateEditorIr,
          (ir) => {
            ir.capabilities.push({ kind: 'file-picker', inputs: [], source: ir.source });
          },
          'ir-shape',
        ],
        [
          'malformed text-control callback selection domain',
          singleEditorIr,
          (ir) => {
            const cb = ir.behaviors.find((b) => b.binding.id === ir.capabilities[0].callback);
            const rec = ir.types[Number(cb.params[0].type.slice(5))];
            const selType =
              ir.types[Number(rec.fields.find((f) => f.name === 'selection').type.slice(5))];
            selType.cases.find((c) => c.tag === 'none').tag = 'omitted';
          },
          'type-mismatch',
        ],
      ];
      for (const [label, base, mutate, expectedCode] of malformedCases) {
        const copy = structuredClone(base);
        mutate(copy);
        const before = reactTrap.calls;
        assert.throws(
          () => {
            validateComponent(copy);
            emitReact(copy);
          },
          (error) => error.code === expectedCode && error.category === 'invalid-ir',
          label
        );
        assert.equal(reactTrap.calls, before, `${label} reached legacy emitter`);
      }

      // Runtime prop boundary rejects non-string/non-boolean consumer props with HostValueError.
      const compiledPicker = require('esbuild').transformSync(pickerReact, {
        loader: 'ts',
        format: 'cjs',
      }).code;
      const compiledSingle = require('esbuild').transformSync(singleEditorReact, {
        loader: 'ts',
        format: 'cjs',
      }).code;
      const loadCjs = (code) => {
        const mod = { exports: {} };
        new Function('require', 'module', 'exports', code)(require, mod, mod.exports);
        return mod.exports;
      };
      const { renderToStaticMarkup } = require('react-dom/server');
      const { createElement } = require('react');
      const { Picker } = loadCjs(compiledPicker);
      const { SingleEditor } = loadCjs(compiledSingle);
      for (const badProps of [{ accept: 123 }, { multiple: 'yes' }, { disabled: 0 }]) {
        assert.throws(
          () => renderToStaticMarkup(createElement(Picker, badProps)),
          (error) => error instanceof HostValueError,
          JSON.stringify(badProps)
        );
      }
      assert.throws(
        () => renderToStaticMarkup(createElement(SingleEditor, { defaultValue: 42 })),
        (error) => error instanceof HostValueError
      );
    }
  );

  await t.test(
    'Chromium runtime verifies file-picker, text-control, view/owner lifetime, and mutants',
    async (sub) => {
      const pickerUpdateMutant = pickerReact.replace(
        '$nativeControl.update({ accept: accept, multiple: multiple, disabled: disabled });',
        'void accept;'
      );
      assert.notEqual(
        pickerUpdateMutant,
        pickerReact,
        'picker mutant must change generated output'
      );

      const lifecycleMutant = lifecyclePickerReact.replace(
        'useInsertionEffect(() => () => $bindView(null), [$bindView]);',
        ''
      );
      assert.notEqual(
        lifecycleMutant,
        lifecyclePickerReact,
        'lifecycle mutant must change generated output'
      );

      const stateSyncMutant = stateEditorReact.replace('$updateNativeControl();', '');
      assert.notEqual(
        stateSyncMutant,
        stateEditorReact,
        'state-editor mutant must change generated output'
      );

      const script = await bundleReactHarness({
        pickerOriginal: pickerReact,
        pickerMutant: pickerUpdateMutant,
        lifecycleOriginal: lifecyclePickerReact,
        lifecycleMutant,
        stateOriginal: stateEditorReact,
        stateMutant: stateSyncMutant,
        multiOriginal: multiEditorReact,
      });

      const browser = await chromium.launch({
        executablePath: process.env.PUI_CHROMIUM_EXECUTABLE,
      });
      sub.after(() => browser.close());
      const page = await browser.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.setContent('<!doctype html><meta charset="utf-8"><body></body>');
      await page.addScriptTag({ content: script });

      const trace = await page.evaluate(async () => {
        const {
          createElement,
          createRoot,
          flushSync,
          pickerOriginal,
          pickerMutant,
          lifecycleOriginal,
          lifecycleMutant,
          stateOriginal,
          stateMutant,
          multiOriginal,
        } = window.harness;
        const settle = () =>
          new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

        const runPicker = async (Comp) => {
          const host = document.body.appendChild(document.createElement('main'));
          const root = createRoot(host);
          const ref = { current: null };
          const events = [];
          const frozen = [];
          const onSelected = (facts) => {
            events.push(facts);
            frozen.push([Object.isFrozen(facts), Object.isFrozen(facts.names)]);
          };
          flushSync(() =>
            root.render(
              createElement(Comp, {
                ref,
                accept: '.txt',
                multiple: true,
                disabled: false,
                onSelected,
              })
            )
          );
          const input = host.firstElementChild;
          const initialAttrs = [
            input.tagName,
            input.type,
            input.accept,
            input.multiple,
            input.disabled,
          ];

          const dt = new DataTransfer();
          dt.items.add(new File(['12345'], 'alpha.txt', { type: 'text/plain' }));
          dt.items.add(new File(['678'], 'beta.txt', { type: 'text/plain' }));
          input.files = dt.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          const afterSelect = events.length;

          const staleHandle = ref.current;
          staleHandle.resetSelection();
          const afterResetFiles = input.files.length;

          flushSync(() =>
            root.render(
              createElement(Comp, {
                ref,
                accept: 'image/*',
                multiple: false,
                disabled: true,
                onSelected,
              })
            )
          );
          const updatedAttrs = [input.accept, input.multiple, input.disabled];
          const dt2 = new DataTransfer();
          dt2.items.add(new File(['9'], 'blocked.png', { type: 'image/png' }));
          input.files = dt2.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          const countAfterDisabledChange = events.length;

          flushSync(() => root.unmount());
          staleHandle.resetSelection();
          input.disabled = false;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          const countAfterUnmount = events.length;
          host.remove();
          return {
            initialAttrs,
            afterSelect,
            afterResetFiles,
            updatedAttrs,
            countAfterDisabledChange,
            countAfterUnmount,
            events,
            frozen,
          };
        };

        const runLifecyclePicker = async (Comp) => {
          const host = document.body.appendChild(document.createElement('main'));
          const root = createRoot(host);
          const ref = { current: null };
          const closed = [];
          const selected = [];
          flushSync(() =>
            root.render(
              createElement(Comp, {
                ref,
                accept: '.txt',
                onSelected: (f) => selected.push(f),
                onClosed: (msg) => closed.push(msg),
              })
            )
          );
          const input = host.firstElementChild;
          const staleHandle = ref.current;
          flushSync(() => root.unmount());
          staleHandle.resetSelection();
          input.dispatchEvent(new Event('change', { bubbles: true }));
          host.remove();
          return { closed, selectedCount: selected.length };
        };

        const runStateEditor = async (Comp) => {
          const host = document.body.appendChild(document.createElement('main'));
          const root = createRoot(host);
          const ref = { current: null };
          const projections = [];
          flushSync(() =>
            root.render(
              createElement(Comp, {
                ref,
                appearance: (p) => {
                  projections.push(p.initial);
                  return {};
                },
              })
            )
          );
          const input = host.firstElementChild;
          const initialDefault = input.defaultValue;
          const handle = ref.current;
          const result = handle.changeInitial('updated');
          // Immediate synchronous read before React flushes layout effects.
          const immediateDefault = input.defaultValue;
          const immediateProjection = handle.initial;
          await settle();
          const settledDefault = input.defaultValue;
          flushSync(() => root.unmount());
          const disposedResult = handle.changeInitial('late');
          const afterUnmountDefault = input.defaultValue;
          host.remove();
          return {
            tagName: input.tagName,
            initialDefault,
            commitStatus: result.status,
            immediateDefault,
            immediateProjection,
            settledDefault,
            disposedStatus: disposedResult.status,
            afterUnmountDefault,
            projections,
          };
        };

        const runMultiEditor = async (Comp) => {
          const host = document.body.appendChild(document.createElement('main'));
          const root = createRoot(host);
          const edits = [];
          const frozenEdits = [];
          const onEdited = (f) => {
            edits.push(f);
            frozenEdits.push(Object.isFrozen(f));
          };
          flushSync(() =>
            root.render(
              createElement(Comp, {
                defaultValue: 'seed',
                placeholder: 'notes',
                onEdited,
              })
            )
          );
          const area = host.firstElementChild;
          const initial = [area.tagName, area.value, area.placeholder];

          flushSync(() =>
            root.render(
              createElement(Comp, {
                value: 'a\nb',
                defaultValue: 'seed',
                placeholder: 'notes',
                onEdited,
              })
            )
          );
          area.focus();
          area.setSelectionRange(1, 2, 'backward');
          flushSync(() =>
            root.render(
              createElement(Comp, {
                value: 'x\ny',
                defaultValue: 'seed',
                placeholder: 'notes',
                onEdited,
              })
            )
          );
          const preservedSelection = [
            area.value,
            area.selectionStart,
            area.selectionEnd,
            area.selectionDirection,
          ];

          area.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
          area.value = 'draft';
          area.setSelectionRange(1, 5, 'forward');
          area.dispatchEvent(new CompositionEvent('compositionupdate', { data: 'draft' }));
          area.dispatchEvent(
            new InputEvent('input', {
              data: 't',
              inputType: 'insertCompositionText',
              isComposing: true,
            })
          );
          flushSync(() =>
            root.render(
              createElement(Comp, {
                value: 'accepted',
                defaultValue: 'seed',
                placeholder: 'notes',
                onEdited,
              })
            )
          );
          const duringComposition = area.value;
          area.dispatchEvent(new CompositionEvent('compositionend', { data: 'draft' }));
          await settle();
          const afterComposition = area.value;
          const countBeforeUnmount = edits.length;

          flushSync(() => root.unmount());
          area.value = 'post-unmount';
          area.dispatchEvent(new InputEvent('input', { data: 'x', inputType: 'insertText' }));
          area.dispatchEvent(new Event('change'));
          const countAfterUnmount = edits.length;
          host.remove();
          return {
            initial,
            preservedSelection,
            duringComposition,
            afterComposition,
            countBeforeUnmount,
            countAfterUnmount,
            types: edits.map((e) => e.type),
            allFrozen: frozenEdits.every(Boolean),
          };
        };

        return {
          pickerOriginal: await runPicker(pickerOriginal.Picker),
          pickerMutant: await runPicker(pickerMutant.Picker),
          lifecycleOriginal: await runLifecyclePicker(lifecycleOriginal.LifecyclePicker),
          lifecycleMutant: await runLifecyclePicker(lifecycleMutant.LifecyclePicker),
          stateOriginal: await runStateEditor(stateOriginal.StateEditor),
          stateMutant: await runStateEditor(stateMutant.StateEditor),
          multiOriginal: await runMultiEditor(multiOriginal.MultiEditor),
        };
      });

      assert.deepEqual(pageErrors, []);

      assert.deepEqual(trace.pickerOriginal.initialAttrs, ['INPUT', 'file', '.txt', true, false]);
      assert.equal(trace.pickerOriginal.afterSelect, 1);
      assert.equal(trace.pickerOriginal.afterResetFiles, 0);
      assert.deepEqual(trace.pickerOriginal.updatedAttrs, ['image/*', false, true]);
      assert.equal(trace.pickerOriginal.countAfterDisabledChange, 2);
      assert.equal(trace.pickerOriginal.countAfterUnmount, 2);
      assert.deepEqual(trace.pickerOriginal.events, [
        { count: 2, names: ['alpha.txt', 'beta.txt'], totalBytes: 8 },
        { count: 0, names: [], totalBytes: 0 },
      ]);
      assert.deepEqual(trace.pickerOriginal.frozen, [
        [true, true],
        [true, true],
      ]);
      // Mutant dropping $nativeControl.update leaves disabled=false and leaks a blocked change.
      assert.deepEqual(trace.pickerMutant.updatedAttrs, ['', false, false]);
      assert.equal(trace.pickerMutant.countAfterDisabledChange, 3);

      // View epoch cleanup runs before owner lease release on unmount.
      assert.deepEqual(trace.lifecycleOriginal, { closed: ['view-ended'], selectedCount: 0 });
      // Mutant dropping $bindView(null) early view retirement misses onUnmounted cleanup.
      assert.deepEqual(trace.lifecycleMutant, { closed: [], selectedCount: 0 });

      // StateEditor updates DOM defaultValue synchronously on action commit and rejects post-unmount writes.
      assert.equal(trace.stateOriginal.tagName, 'INPUT');
      assert.equal(trace.stateOriginal.initialDefault, 'ready');
      assert.equal(trace.stateOriginal.commitStatus, 'committed');
      assert.equal(trace.stateOriginal.immediateDefault, 'updated');
      assert.equal(trace.stateOriginal.immediateProjection, 'updated');
      assert.equal(trace.stateOriginal.settledDefault, 'updated');
      assert.equal(trace.stateOriginal.disposedStatus, 'disposed');
      assert.equal(trace.stateOriginal.afterUnmountDefault, 'updated');
      assert.equal(trace.stateOriginal.projections[0], 'ready');
      // Mutant dropping $updateNativeControl leaves DOM defaultValue stale immediately after commit.
      assert.equal(trace.stateMutant.immediateDefault, 'ready');
      assert.equal(trace.stateMutant.settledDefault, 'ready');

      // Multiline text-control renders <textarea>, preserves caret, defers IME, and detaches on unmount.
      assert.deepEqual(trace.multiOriginal.initial, ['TEXTAREA', 'seed', 'notes']);
      assert.deepEqual(trace.multiOriginal.preservedSelection, ['x\ny', 1, 2, 'backward']);
      assert.equal(trace.multiOriginal.duringComposition, 'draft');
      assert.equal(trace.multiOriginal.afterComposition, 'accepted');
      assert.equal(trace.multiOriginal.countAfterUnmount, trace.multiOriginal.countBeforeUnmount);
      assert.ok(trace.multiOriginal.types.includes('compositionStart'));
      assert.ok(trace.multiOriginal.types.includes('compositionUpdate'));
      assert.ok(trace.multiOriginal.types.includes('input'));
      assert.ok(trace.multiOriginal.types.includes('compositionEnd'));
      assert.equal(trace.multiOriginal.allFrozen, true);
    }
  );
});
