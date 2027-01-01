import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram, analyzeProtoProgram } from '../../../compiler/src/frontend.ts';
import { produceComponentIR } from '../../../compiler/src/producer.ts';
import { compileComponent, PROTO_TARGETS } from '../../../compiler/src/browser.ts';

test('Brutalist Resizable produces all three real parts on all six targets', async () => {
  const fileName = path.resolve(import.meta.dirname, '../src/resizable/resizable.proto.ts');
  const project = path.resolve(import.meta.dirname, '../../../../tsconfig.json');
  const program = createProtoProgram({ rootNames: [fileName], project });
  assert.deepEqual(analyzeProtoProgram(program).diagnostics, []);
  for (const part of ['Root', 'Panel', 'Handle']) {
    const exportName = 'resizable' + part;
    const publicName = 'BrutalistResizable' + part;
    const result = produceComponentIR(program, { fileName, exportName, publicName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const component = result.component;
    // GPUI siblings share one group context and anatomy module in an application.
    const shared = new Map(
      [...(component.families ?? []), ...component.keys.map((key) => key.binding)].map(
        ({ id }, index) => [id, 'super::shared_' + index]
      )
    );
    for (const target of PROTO_TARGETS) {
      const { code, warnings } = await compileComponent({
        component,
        target,
        options: target === 'gpui' ? { shared } : {},
      });
      assert.ok(code.trim(), part + ': empty ' + target + ' source');
      // Flutter Semantics has neither concept; matching Base's explicit warnings
      // is different from claiming these accessibility affordances on Flutter.
      if (target === 'flutter' && part === 'Handle') {
        assert.equal(warnings.length, 2);
        assert.ok(warnings.some(({ message }) => message.includes('accessible orientation')));
        assert.ok(warnings.some(({ message }) => message.includes('accessible separator role')));
      } else {
        assert.deepEqual(warnings, [], part + ': ' + target);
      }
    }
  }
});
