// Bounded native lowering for root `material` and `material-rule` capabilities without
// `onSample` callbacks, driven by `TargetDescription.realizations` rather than target-name
// branching. Also checks fallback preservation and malformed-consumer controls.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(
  new URL('./fixtures/authoring-material/material.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-material/tsconfig.json', import.meta.url)
);

const blurPanelSource = `import { definePrototype, tw } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'native-blur-panel',
  setup(def) {
    const props = def.props.define({
      mode: { type: 'enum', options: ['auto', 'opaque'], default: 'auto' },
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => read.get(props.mode) === 'auto',
      material: { intent: 'adaptive-blur', tone: 'light' },
    });
    return (view) => view.el('div', { style: tw('blur-panel') }, ['Blur']);
  },
});`;

const interactiveMaterialSource = `import { definePrototype, tw } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'interactive-material',
  setup(def) {
    const active = def.state.define<boolean>('active', { initialize: () => false });
    def.expose.state('active', active);
    const toggle = def.action('toggle', (run) => {
      run.set(active, !run.get(active));
    });
    def.event.on('press.commit', toggle);
    def.expose.action('toggle', toggle);
    def.view.material({
      source: { kind: 'owned-scene', slot: 'hero-bg' },
      paintReservation: 'required',
    });
    def.rule({
      when: (read) => read.get(active),
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    def.rule({
      when: (read) => !read.get(active),
      material: { intent: 'liquid-glass', variant: 'clear' },
    });
    return (view) => view.el('button', { style: tw('surface-regular') }, ['Glass']);
  },
});`;

const emptyMaterialSource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'empty-material',
  setup(def) {
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    return (view) => view.el('section', {}, ['Plain']);
  },
});`;

const sampledMaterialSource = `import { definePrototype, tw, type MaterialSample } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'sampled-blur-panel',
  setup(def) {
    const props = def.props.define({
      mode: { type: 'enum', options: ['auto', 'opaque'], default: 'auto' },
    });
    const sample = def.expose.event<MaterialSample>('sample');
    def.view.material({
      source: { kind: 'in-app-backdrop' },
      onSample: def.action('recordBlur', (run, value) => {
        run.emit(sample, value);
      }),
    });
    def.rule({
      when: (read) => read.get(props.mode) === 'auto',
      material: { intent: 'adaptive-blur', tone: 'light' },
    });
    return (view) => view.el('div', { style: tw('blur-panel') }, ['Blur']);
  },
});`;

const siblingStyleMaterialSource = `import { definePrototype, tw } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'styled-material',
  setup(def) {
    const props = def.props.define({
      active: { type: 'boolean', default: false },
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => read.get(props.active),
      style: tw('is-active'),
    });
    def.rule({
      when: (read) => read.get(props.active),
      material: { intent: 'adaptive-blur', tone: 'light' },
    });
    return (view) => view.el('div', { style: tw('blur-panel') }, ['Blur']);
  },
});`;

const composedMaterialSource = `import { definePrototype, tw } from '@proto.ui/core/authoring';
const Leaf = definePrototype({
  name: 'material-leaf',
  setup() {
    return (view) => view.el('span', {}, ['Leaf']);
  },
});
export default definePrototype({
  name: 'composed-material',
  setup(def) {
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: () => true,
      material: { intent: 'adaptive-blur', tone: 'light' },
    });
    return (view) => view.el('div', { style: tw('blur-panel') }, [view.child(Leaf, { key: 'leaf', props: {} })]);
  },
});`;

const reservedPropSource = (
  propName
) => `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'reserved-material-prop',
  setup(def) {
    def.props.define({ ${JSON.stringify(propName)}: { type: 'string', default: 'x' } });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    return (view) => view.el('div', {}, ['Bad']);
  },
});`;

test('bounded root material and material-rule native lowering', async (t) => {
  const legacyUrls = {
    react: new URL('../src/emit/react.ts', import.meta.url).href,
    vue: new URL('../src/emit/vue.ts', import.meta.url).href,
  };
  const targetUrls = {
    react: new URL('../src/targets/react.ts', import.meta.url).href,
    vue: new URL('../src/targets/vue.ts', import.meta.url).href,
  };
  const wired = { react: false, vue: false };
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
  const { emitReact } = await import('@proto.ui/compiler/targets/react');
  const { emitVue2 } = await import('@proto.ui/compiler/targets/vue2');
  const { emitVue3 } = await import('@proto.ui/compiler/targets/vue3');
  const { createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const { analyzeComponent } = await import('../src/middle.ts');
  const { lowerLocalModule, supportsLocalModule } = await import('../src/emit/typescript-local.ts');
  const { reactLocalBinding } = await import('../src/hosts/react.ts');
  const { supportsWebComponentsLocal, webComponentsLocalBinding } =
    await import('../src/hosts/web-components.ts');
  const { HostValueError } = require('@proto.ui/compiler/support/values');
  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  assert.deepEqual(wired, { react: true, vue: true });

  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired text generator was reached by the native module path');
    });
  }

  function produce(source, publicName) {
    const program = createProtoProgram({
      rootNames: [entry],
      project,
      sourceOverrides: { [entry]: source },
    });
    const result = produceComponentIR(program, { fileName: entry, publicName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  }

  const blurIr = produce(blurPanelSource, 'NativeBlurPanel');
  const interactiveIr = produce(interactiveMaterialSource, 'InteractiveMaterial');
  const emptyIr = produce(emptyMaterialSource, 'EmptyMaterial');
  const webTargets = [
    { id: 'react', emit: emitReact, trap: reactTrap, re: /no legacy fallback/ },
    { id: 'vue3', emit: emitVue3, trap: vueTrap, re: /unexpected legacy vue emission/ },
    { id: 'vue2', emit: emitVue2, trap: vueTrap, re: /unexpected legacy vue emission/ },
  ];

  await t.test(
    'prop-driven root material slot and material-rule lower natively on React, Vue 3, and Vue 2 without legacy emitters',
    () => {
      assert.deepEqual(
        blurIr.capabilities.map((cap) => cap.kind),
        ['material', 'material-rule']
      );
      const outputs = {};
      for (const target of webTargets) {
        const unit = analyzeComponent(blurIr, target.id);
        const facts = unit.bodies.get(blurIr.id);
        assert.equal(facts.realizations.get('material')?.role, 'translated', target.id);
        assert.equal(facts.realizations.get('material-rule')?.role, 'translated', target.id);
        assert.deepEqual(facts.reservedProps, ['preferenceSource', 'materialProvider'], target.id);
        assert.equal(supportsLocalModule(unit), true, target.id);

        const before = target.trap.calls;
        const generated = target.emit(blurIr);
        assert.equal(target.trap.calls, before, `${target.id} fell back to legacy emitter`);
        assert.match(generated, /@proto\.ui\/compiler\/support\/material/, target.id);
        assert.match(generated, /@proto\.ui\/compiler\/support\/view-geometry/, target.id);
        assert.match(generated, /@proto\.ui\/compiler\/support\/preferences/, target.id);
        assert.match(generated, /new ViewGeometry\(\)/, target.id);
        assert.match(generated, /new MaterialSurface\(\)/, target.id);
        assert.match(generated, /\$material\.update\(/, target.id);
        assert.match(generated, /\$material\.attach\(\$geometry, _root, \$signal/, target.id);
        assert.match(generated, /\$geometry\.attach\(_root, \$signal, undefined\)/, target.id);
        assert.match(generated, /\$geometry\.publishInputs\(/, target.id);
        assert.match(generated, /\$geometry\.commit\(/, target.id);
        assert.match(generated, /intent:\s*"adaptive-blur"/, target.id);
        assert.match(generated, /tone:\s*"light"/, target.id);
        assert.doesNotMatch(generated, /\bbindInputView\b/, target.id);
        outputs[target.id] = generated;
      }

      assert.match(outputs.react, /readonly preferenceSource\?: WebPreferenceSource;/);
      assert.match(outputs.react, /readonly materialProvider\?: MaterialHostProvider;/);
      assert.match(outputs.react, /useInsertionEffect\(/);
      assert.match(outputs.react, /useLayoutEffect\(/);
      assert.match(outputs.react, /ref: \$bindView/);
      assert.match(outputs.vue3, /\bonUpdated\b/);
      assert.match(outputs.vue3, /\bwatch\(/);
      assert.match(outputs.vue2, /\$vm\.\$watch\(/);
      assert.match(outputs.vue2, /\bupdated\(\)/);

      const file = lowerLocalModule(analyzeComponent(blurIr, 'react'), reactLocalBinding);
      assert.ok(file, 'expected synthesized React AST');
      const checkSynthesized = (node) => {
        assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retains a parsed position`);
        assert.ok(node.flags & ts.NodeFlags.Synthesized, `${ts.SyntaxKind[node.kind]} was parsed`);
        ts.forEachChild(node, checkSynthesized);
      };
      checkSynthesized(file);
    }
  );

  await t.test(
    'stateful press-driven material rules preserve bindPress and authored rule order, and prop-less material reserves host props',
    () => {
      for (const target of webTargets) {
        const before = target.trap.calls;
        const generated = target.emit(interactiveIr);
        assert.equal(target.trap.calls, before, `${target.id} interactive material hit legacy`);
        assert.match(generated, /bindPress\(_root, \$signal/, target.id);
        assert.doesNotMatch(generated, /\bonClick:/, target.id);
        assert.match(generated, /kind:\s*"owned-scene"/, target.id);
        assert.match(generated, /slot:\s*"hero-bg"/, target.id);
        assert.match(generated, /paintReservation:\s*"required"/, target.id);
        const regularAt = generated.indexOf('variant: "regular"');
        const clearAt = generated.indexOf('variant: "clear"');
        assert.ok(regularAt > 0 && clearAt > regularAt, `${target.id} lost authored rule order`);
        if (target.id === 'vue3' || target.id === 'vue2') {
          assert.match(
            generated,
            /\n\s*\$geometry\.publishInputs\([\s\S]*?\);\n\s*function toggle/,
            `${target.id} publishes material inputs during render setup`
          );
        }

        const emptyCode = target.emit(emptyIr);
        assert.equal(target.trap.calls, before, `${target.id} empty material hit legacy`);
        assert.match(emptyCode, /preferenceSource/, target.id);
        assert.match(emptyCode, /materialProvider/, target.id);
        assert.match(emptyCode, /new MaterialSurface\(\)/, target.id);
      }

      const reactCode = emitReact(interactiveIr);
      assert.match(reactCode, /forwardRef<InteractiveMaterialHandle, InteractiveMaterialProps>/);
    }
  );

  await t.test(
    'generated React material modules type-check under strict TypeScript and reject malformed runtime consumer props',
    async (sub) => {
      const directory = await mkdtemp(path.join(tmpdir(), 'proto-native-material-react-'));
      sub.after(() => rm(directory, { recursive: true, force: true }));
      for (const [name, sourceDir] of [
        ['@proto.ui/compiler', compiler],
        ...['react', 'react-dom', '@types/react', '@types/react-dom'].map((pkg) => [
          pkg,
          path.dirname(require.resolve(`${pkg}/package.json`)),
        ]),
      ]) {
        const destination = path.join(directory, 'node_modules', name);
        await mkdir(path.dirname(destination), { recursive: true });
        await symlink(sourceDir, destination, 'dir');
      }

      const blurEarlier = emitReact(blurIr);
      const blurCurrent = emitReact(blurIr, { minimumReact: '19.2' });
      const interactiveCode = emitReact(interactiveIr);
      const emptyCode = emitReact(emptyIr);
      const sampledCode = emitReact(produce(sampledMaterialSource, 'SampledBlurPanel'));
      const files = [
        ['NativeBlurPanel.tsx', blurEarlier],
        ['NativeBlurPanelCurrent.tsx', blurCurrent],
        ['InteractiveMaterial.tsx', interactiveCode],
        ['EmptyMaterial.tsx', emptyCode],
        ['SampledBlurPanel.tsx', sampledCode],
      ];
      const paths = [];
      for (const [name, text] of files) {
        const filePath = path.join(directory, name);
        await writeFile(filePath, text);
        paths.push(filePath);
      }

      const diagnostics = ts.getPreEmitDiagnostics(
        ts.createProgram(paths, {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
          jsx: ts.JsxEmit.ReactJSX,
          types: [],
          allowImportingTsExtensions: true,
          strict: true,
          noEmit: true,
        })
      );
      assert.equal(
        diagnostics.length,
        0,
        ts.formatDiagnostics(diagnostics, {
          getCanonicalFileName: (file) => file,
          getCurrentDirectory: () => directory,
          getNewLine: () => '\n',
        })
      );

      const commonjs = ts.transpileModule(blurEarlier, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      }).outputText;
      const mod = { exports: {} };
      new Function('require', 'module', 'exports', commonjs)(require, mod, mod.exports);
      const { NativeBlurPanel } = mod.exports;
      const { createElement } = require('react');
      const { renderToStaticMarkup } = require('react-dom/server');

      assert.equal(
        renderToStaticMarkup(createElement(NativeBlurPanel)),
        '<div class="blur-panel">Blur</div>'
      );
      assert.equal(
        renderToStaticMarkup(createElement(NativeBlurPanel, { mode: 'opaque' })),
        '<div class="blur-panel">Blur</div>'
      );
      for (const badMode of ['bogus', 42, null]) {
        assert.throws(
          () => renderToStaticMarkup(createElement(NativeBlurPanel, { mode: badMode })),
          (error) =>
            error instanceof HostValueError &&
            error.name === 'HostValueError' &&
            error.code === 'invalid-host-value' &&
            error.origin === 'NativeBlurPanel.mode'
        );
      }
    }
  );

  await t.test(
    'admission reads TargetDescription realizations and preserves fallback for out-of-slice material shapes',
    () => {
      for (const unsupportedTarget of ['gpui', 'flutter']) {
        assert.throws(
          () => analyzeComponent(blurIr, unsupportedTarget),
          (error) => error.code === 'host-lowering' && error.category === 'backend-missing'
        );
      }

      const wcUnit = analyzeComponent(blurIr, 'web-components');
      assert.equal(supportsWebComponentsLocal(wcUnit), true);
      assert.ok(lowerLocalModule(wcUnit, webComponentsLocalBinding));
      const withoutCommitView = (ctx) => ({
        ...webComponentsLocalBinding(ctx),
        commitView: undefined,
      });
      assert.equal(lowerLocalModule(wcUnit, withoutCommitView), undefined);

      // Admission responds to TargetDescription realizations and reservedProps, never target name.
      const reactUnit = analyzeComponent(blurIr, 'react');
      assert.equal(supportsLocalModule(reactUnit), true);
      const withoutMaterial = {
        ...reactUnit,
        description: {
          ...reactUnit.description,
          realizations: {
            ...reactUnit.description.realizations,
            material: { role: 'unsupported', reason: 'disabled in probe' },
          },
        },
      };
      assert.equal(supportsLocalModule(withoutMaterial), false);
      const withoutMaterialRule = {
        ...reactUnit,
        description: {
          ...reactUnit.description,
          realizations: {
            ...reactUnit.description.realizations,
            'material-rule': { role: 'unsupported', reason: 'disabled in probe' },
          },
        },
      };
      assert.equal(supportsLocalModule(withoutMaterialRule), false);
      const withoutReservedProps = {
        ...reactUnit,
        description: {
          ...reactUnit.description,
          realizations: {
            ...reactUnit.description.realizations,
            material: {
              role: 'translated',
              reason: 'no provider prop',
              reservedProps: ['preferenceSource'],
            },
          },
        },
      };
      assert.equal(supportsLocalModule(withoutReservedProps), false);

      const sampledIr = produce(sampledMaterialSource, 'SampledBlurPanel');
      const siblingIr = produce(siblingStyleMaterialSource, 'StyledMaterial');
      const composedIr = produce(composedMaterialSource, 'ComposedMaterial');
      const svgIr = structuredClone(blurIr);
      svgIr.view = {
        kind: 'svg',
        tag: 'svg',
        attributes: [],
        children: [],
        source: svgIr.view.source,
      };
      const orphanRuleIr = structuredClone(blurIr);
      orphanRuleIr.capabilities = orphanRuleIr.capabilities.filter(
        (cap) => cap.kind === 'material-rule'
      );

      for (const target of webTargets) {
        const unit = analyzeComponent(sampledIr, target.id);
        assert.equal(supportsLocalModule(unit), true, `${target.id} onSample callback`);
        const before = target.trap.calls;
        const generated = target.emit(sampledIr);
        assert.equal(target.trap.calls, before, `${target.id} sampled material hit legacy`);
        assert.match(generated, /observeNativeAction\(recordBlur\(\$sample\)\)/, target.id);
      }

      const malformedSample = structuredClone(sampledIr);
      const sampleCap = malformedSample.capabilities.find((cap) => cap.kind === 'material');
      const sampleCallback = malformedSample.behaviors.find(
        (fn) => fn.binding.id === sampleCap.callback
      );
      sampleCallback.params.push({
        ...sampleCallback.params[0],
        id: 'extra_sample',
        name: 'extra',
      });
      assert.equal(
        supportsLocalModule(analyzeComponent(malformedSample, 'react')),
        false,
        'wide material sample callback should stay on fallback'
      );
      for (const target of webTargets) {
        assert.equal(
          supportsLocalModule(analyzeComponent(siblingIr, target.id)),
          true,
          `sibling style-rule capability on ${target.id} lowers natively`
        );
        const before = target.trap.calls;
        const generated = target.emit(siblingIr);
        assert.equal(target.trap.calls, before, `${target.id} sibling material hit legacy`);
        assert.match(generated, /is-active/, target.id);
      }

      for (const [label, ir] of [
        ['composed module', composedIr],
        ['svg root', svgIr],
        ['orphan material-rule without material slot', orphanRuleIr],
      ]) {
        for (const target of webTargets) {
          assert.equal(
            supportsLocalModule(analyzeComponent(ir, target.id)),
            false,
            `${label} on ${target.id} should stay on fallback`
          );
          const before = target.trap.calls;
          assert.throws(() => target.emit(ir), target.re, `${label} on ${target.id}`);
          assert.equal(
            target.trap.calls,
            target.id === 'react' ? before : before + 1,
            `${label} on ${target.id} trap count`
          );
        }
      }
    }
  );

  await t.test(
    'malformed consumer controls reject reserved prop collisions and invalid material IR before emission',
    () => {
      for (const propName of ['preferenceSource', 'materialProvider']) {
        const colliding = produce(reservedPropSource(propName), 'ReservedPropMaterial');
        for (const target of webTargets) {
          const before = target.trap.calls;
          assert.throws(
            () => target.emit(colliding),
            (error) => error.code === 'host-name' && error.category === 'backend-missing',
            `${propName} on ${target.id}`
          );
          assert.equal(target.trap.calls, before, `${propName} on ${target.id} reached legacy`);
        }
      }
      for (const kebabProp of ['preference-source', 'material-provider']) {
        const colliding = produce(reservedPropSource(kebabProp), 'ReservedKebabMaterial');
        for (const target of webTargets.slice(1)) {
          const before = target.trap.calls;
          assert.throws(
            () => target.emit(colliding),
            (error) => error.code === 'host-name' && error.category === 'backend-missing',
            `${kebabProp} on ${target.id}`
          );
          assert.equal(target.trap.calls, before, `${kebabProp} on ${target.id} reached legacy`);
        }
      }

      const malformedCases = [
        [
          'invalid material slot source',
          (ir) => {
            ir.capabilities[0].meta.material = { source: { kind: 'not-a-source' } };
          },
          'ir-shape',
        ],
        [
          'invalid material-rule candidate',
          (ir) => {
            ir.capabilities[1].meta.candidate = {
              intent: 'liquid-glass',
              deformation: { kind: 'press', phase: 'hovered' },
            };
          },
          'ir-shape',
        ],
        [
          'missing material-rule candidate metadata',
          (ir) => {
            delete ir.capabilities[1].meta;
          },
          'ir-shape',
        ],
        [
          'material capability on slot root',
          (ir) => {
            ir.view = { kind: 'slot', source: ir.view.source };
          },
          'ir-shape',
        ],
        [
          'non-bool material-rule when predicate',
          (ir) => {
            const textFn = ir.behaviors.find((fn) => fn.binding.type === 'text');
            ir.capabilities[1].inputs[0].fn = textFn.binding.id;
          },
          'type-mismatch',
        ],
      ];

      for (const [label, mutate, expectedCode] of malformedCases) {
        const malformed = structuredClone(blurIr);
        mutate(malformed);
        for (const target of webTargets) {
          const before = target.trap.calls;
          assert.throws(
            () => target.emit(malformed),
            (error) => error.code === expectedCode && error.category === 'invalid-ir',
            `${label} on ${target.id}`
          );
          assert.equal(target.trap.calls, before, `${label} on ${target.id} reached legacy`);
        }
      }
    }
  );
});
