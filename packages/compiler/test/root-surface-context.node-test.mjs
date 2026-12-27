import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as authoring from '../../core/src/authoring.ts';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { componentBodies } from '../src/ir.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitters } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const entry = new URL('./fixtures/authoring-context/owner.proto.ts.txt', import.meta.url);
const fileName = fileURLToPath(entry);
// Reuse the live Context fixture, including its two identity-distinct keys and reader.
// Only OTHER moves into a zero-node hook; LEVEL remains the standalone provider's own offer.
const source = readFileSync(entry, 'utf8')
  .replace('createContextKey, definePrototype', 'createContextKey, defineAsHook, definePrototype')
  .replace(
    'export default definePrototype({',
    `export const asContextProvider = defineAsHook({
      name: 'context-provider-hook',
      setup(def) { def.context.provide(OTHER, () => 'other'); }
    });
    export default definePrototype({`
  )
  .replace("    def.context.provide(OTHER, () => 'other');", '    asContextProvider();');

function produce(text) {
  const program = createProtoProgram({
    rootNames: [fileName],
    project: fileURLToPath(new URL('tsconfig.json', entry)),
    sourceOverrides: { [fileName]: text },
  });
  return produceComponentIR(program, { fileName, publicName: 'LevelOwner' });
}

function evaluate(text) {
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((id) => {
    assert.equal(id, '@proto.ui/core/authoring');
    return authoring;
  }, exports);
  return exports;
}

const allEmitters = { ...emitters, gpui: emitGpui, flutter: emitFlutter };

test('Context hook and standalone provider share one explicit owner across six target admissions', async (t) => {
  // C-ROOT-SURFACE-0001-ZERO-NODE: a hook is not another standalone carrier.
  const runtime = evaluate(source);
  assert.equal(runtime.asContextProvider.kind, 'asHook');
  assert.equal(Object.hasOwn(runtime.asContextProvider, 'rootSurface'), false);
  assert.equal(Object.hasOwn(runtime.asContextProvider.definition, 'rootSurface'), false);
  assert.deepEqual(runtime.default.rootSurface, {
    resolution: { kind: 'host' },
    layout: { kind: 'neutral' },
  });

  const result = produce(source);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(result.diagnostics, []);
  const component = result.component;
  assert.deepEqual(
    componentBodies(component).map((body) => body.id),
    ['LevelOwner', 'LevelReader']
  );
  assert.deepEqual(
    component.provides.map(
      (offer) => component.keys.find((key) => key.binding.id === offer.key).exportName
    ),
    ['OTHER', 'LEVEL'],
    'hook effects belong to the standalone provider, not a synthetic hook component'
  );
  assert.equal(component.view.kind, 'fragment');
  assert.equal(component.view.children.length, 1);
  assert.equal(component.view.children[0].kind, 'child');
  assert.equal(component.view.children[0].component, 'LevelReader');

  for (const [target, emit] of Object.entries(allEmitters)) {
    await t.test(target, () => {
      // The existing fixture's neutral provider has composed children. GPUI must not
      // silently turn this into a box or claim a supported native boxless carrier.
      if (target === 'gpui') {
        const unsupported = (error) => {
          assert.equal(error.code, 'host-lowering');
          assert.match(
            error.message,
            /gpui: Root Surface boxless conditional or composed children; no faithful native carrier mapping is implemented/
          );
          return true;
        };
        assert.throws(() => analyzeComponent(component, target), unsupported);
        assert.throws(() => emit(component), unsupported);
        return;
      }
      const unit = analyzeComponent(component, target);
      assert.equal(unit.bodies.size, 2, 'only the provider and its existing reader own surfaces');
      const owner = unit.bodies.get(component.id).resolvedRootSurface;
      assert.equal(owner.owner, 'root-surface');
      assert.deepEqual(owner.resolution, { kind: 'host' });
      assert.equal(owner.layout, target === 'flutter' ? 'boxless' : 'contents');
      assert.equal(owner.shell, 'same');
      assert.equal(owner.splitSurface, false, 'the standalone provider has no second carrier');
      const generated = emit(component);
      assert.ok(generated.length > 0);
      if (target !== 'flutter') typecheckNativeModule(generated, target);
    });
  }

  // A hook cannot supply a standalone surface implicitly, in source or raw IR.
  const missingSource = source.replace(
    "  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },\n",
    ''
  );
  assert.notEqual(missingSource, source);
  assert.throws(
    () => evaluate(missingSource),
    /Standalone authoring requires an explicit rootSurface contract/
  );
  const rejected = produce(missingSource);
  assert.equal(rejected.status, 'unavailable');
  assert.deepEqual(
    rejected.diagnostics.map((diagnostic) => diagnostic.code),
    ['PUI_TYPESCRIPT_2345']
  );
  assert.match(rejected.diagnostics[0].message, /Property 'rootSurface' is missing/);
  const missing = { ...component };
  delete missing.rootSurface;
  for (const [target, emit] of Object.entries(allEmitters)) {
    assert.throws(
      () => emit(missing),
      (error) =>
        error.code === 'root-surface' && /require explicit rootSurface/.test(error.message),
      target
    );
  }
});
