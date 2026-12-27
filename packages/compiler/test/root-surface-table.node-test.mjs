import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { tableRow } from '../../prototypes/base/src/table/row.proto.ts';
import { tableCell } from '../../prototypes/base/src/table/cell.proto.ts';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitters } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

// Reuse the Row/Cell contracts exercised by the existing Base/adapter Table fixtures.
// Native row/cell tokens are explicit mapping requests, not claims of backend support.
function surface(proto, nativeLayout) {
  assert.ok(proto.rootSurface);
  assert.equal(proto.rootSurface.layout.kind, 'explicit');
  return {
    ...proto.rootSurface,
    layout: {
      kind: 'explicit',
      targets: { ...proto.rootSurface.layout.targets, gpui: nativeLayout, flutter: nativeLayout },
    },
  };
}
const rowSurface = surface(tableRow, 'row');
const cellSurface = surface(tableCell, 'cell');
// Carrier/content-model proof only: native tr/td semantics, not explicit Accessible
// capability ownership on a root that composes another component.
const source = `import { definePrototype } from '@proto.ui/core/authoring';
  export const Cell = definePrototype({
    name: 'surface-table-cell', rootSurface: ${JSON.stringify(cellSurface)},
    setup() { return () => 'Value'; }
  });
  export const Row = definePrototype({
    name: 'surface-table-row', rootSurface: ${JSON.stringify(rowSurface)},
    setup() {
      return renderer => renderer.child(Cell, { key: 'cell', props: {} });
    }
  });`;
const entry = path.join(import.meta.dirname, 'table-surface.proto.ts');
const program = createProtoProgram({
  rootNames: [entry],
  sourceOverrides: { [entry]: source },
  compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
});
const allEmitters = { ...emitters, gpui: emitGpui, flutter: emitFlutter };

for (const [exportName, tag, model] of [
  ['Row', 'tr', 'table-row'],
  ['Cell', 'td', 'table-cell'],
]) {
  test(`Table ${exportName}: explicit content-model owner across six target admissions`, async (t) => {
    const produced = produceComponentIR(program, {
      fileName: entry,
      exportName,
      publicName: exportName,
    });
    assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
    assert.deepEqual(produced.diagnostics, []);
    const ir = produced.component;
    assert.deepEqual(ir.rootSurface.resolution, { kind: 'declared', tag });
    assert.equal(ir.rootSurface.contentModel, model);
    assert.equal(ir.view.kind, 'fragment', 'TemplateChildren do not supply the carrier');
    assert.equal(ir.view.children.length, 1);
    if (exportName === 'Row') {
      assert.equal(ir.view.children[0].kind, 'child');
      assert.equal(ir.components.length, 1);
      assert.equal(ir.view.children[0].component, ir.components[0].id);
      assert.deepEqual(ir.components[0].rootSurface.resolution, { kind: 'declared', tag: 'td' });
      assert.equal(ir.components[0].rootSurface.contentModel, 'table-cell');
    } else {
      assert.equal(ir.components?.length ?? 0, 0);
      assert.equal(ir.view.children[0].kind, 'text');
    }
    for (const [target, emit] of Object.entries(allEmitters)) {
      await t.test(target, () => {
        if (target === 'gpui' || target === 'flutter') {
          const rejectContentModel = (error) => {
            assert.equal(error.code, 'host-lowering');
            assert.equal(error.category, 'backend-missing');
            assert.deepEqual(error.source, ir.rootSurface.source);
            const { file, start, end } = ir.rootSurface.source;
            assert.equal(
              error.message,
              `${file}:${start}-${end}: ${target}: Root Surface content model "${model}"; no faithful native carrier mapping is implemented.`
            );
            return true;
          };
          assert.throws(() => analyzeComponent(ir, target), rejectContentModel);
          assert.throws(() => emit(ir), rejectContentModel);
          return;
        }
        const unit = analyzeComponent(ir, target);
        const expected =
          exportName === 'Row'
            ? [
                ['tr', 'table-row'],
                ['td', 'table-cell'],
              ]
            : [['td', 'table-cell']];
        assert.equal(
          unit.bodies.size,
          expected.length,
          'one owner per authored row/cell, no synthetic wrapper body'
        );
        const owners = [...unit.bodies.values()].map((body) => body.resolvedRootSurface);
        assert.deepEqual(
          owners.map((root) => [root.resolution.tag, root.layout]),
          expected
        );
        for (const root of owners) {
          assert.equal(root.owner, 'root-surface');
          assert.equal(root.resolution.kind, 'declared');
          assert.equal(root.layoutKind, 'explicit');
          assert.equal(root.shell, target === 'web-components' ? 'separate' : 'same');
          assert.equal(root.splitSurface, target === 'web-components');
        }
        const generated = emit(ir);
        typecheckNativeModule(generated, target);
        for (const [carrier, layout] of expected) {
          // Vue2 gives composed bodies hygienic render helper names such as h_2.
          assert.equal(
            (generated.match(new RegExp(`(?:createElement|h(?:_\\d+)?)\\("${carrier}"`, 'g')) ?? [])
              .length,
            1,
            `${target}: one constructed ${carrier} carrier`
          );
          assert.ok(generated.includes(`"${layout}"`), `${target}: explicit ${layout} layout`);
        }
        if (target === 'web-components') {
          assert.equal(
            (generated.match(/setAttribute\("part", "surface"\)/g) ?? []).length,
            expected.length
          );
          assert.doesNotMatch(
            generated,
            /#hostRoot/,
            'custom-element boundaries must not become competing table owners'
          );
        }
      });
    }
  });
}
