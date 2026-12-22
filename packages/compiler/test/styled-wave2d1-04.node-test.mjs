import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram, analyzeProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const entries = [
  ['duostrap/src/image/root.proto.ts', 'DuostrapImageRoot'],
  ['brutalist/src/tabs/list.proto.ts', 'BrutalistTabsList'],
  ['brutalist/src/tabs/trigger.proto.ts', 'BrutalistTabsTrigger'],
];
function produce(relative, publicName) {
  const fileName = path.resolve(root, 'packages/prototypes', relative);
  const program = createProtoProgram({ rootNames: [fileName], currentDirectory: root });
  const analysis = analyzeProtoProgram(program);
  assert.deepEqual(analysis.diagnostics, [], relative);
  const result = produceComponentIR(program, { fileName, publicName, exportName: 'default' });
  return { fileName, result };
}
function failClosed(fn, component) {
  assert.throws(
    () => fn(component),
    (error) => error instanceof ComponentIRDiagnostic
  );
}

test('Wave 2D-1 independently analyzes and produces all migrated prototypes', () => {
  for (const [relative, name] of entries) {
    const { result } = produce(relative, name);
    assert.equal(result.status, 'produced', `${relative}: ${JSON.stringify(result.diagnostics)}`);
    assert.deepEqual(result.diagnostics, [], relative);
  }
});

test('Wave 2D-1 emits all web targets and fails closed natively', () => {
  for (const [relative, name] of entries) {
    const { result } = produce(relative, name);
    for (const emit of [emitReact, emitVue3, emitVue2, emitWebComponents])
      assert.ok(emit(result.component));
    failClosed(emitGpui, result.component);
    failClosed(emitFlutter, result.component);
  }
});
