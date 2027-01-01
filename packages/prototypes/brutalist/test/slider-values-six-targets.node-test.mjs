import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram, analyzeProtoProgram } from '../../../compiler/src/frontend.ts';
import { produceComponentIR } from '../../../compiler/src/producer.ts';
import { compileComponent, PROTO_TARGETS } from '../../../compiler/src/browser.ts';

const parts = [
  'field-thumb',
  'values-root',
  'values-track',
  'values-thumb',
  'values-indicator',
  'values-label',
  'values-value',
];
const flutterWarnings = {
  'field-thumb': ['busy', 'describedBy', 'errorMessage', 'labelledBy', 'orientation'],
  'values-root': ['busy', 'describedBy', 'errorMessage', 'labelledBy'],
  'values-thumb': ['labelledBy', 'orientation'],
};

test('Brutalist Slider Values and Field Thumb produce real six-target sources', async () => {
  const files = parts.map((part) =>
    path.resolve(import.meta.dirname, '../src/slider', part + '.proto.ts')
  );
  const project = path.resolve(import.meta.dirname, '../../../../tsconfig.json');
  const program = createProtoProgram({ rootNames: files, project });
  assert.deepEqual(analyzeProtoProgram(program).diagnostics, []);

  for (const [index, part] of parts.entries()) {
    const publicName =
      'BrutalistSlider' +
      part
        .split('-')
        .map((word) => word[0].toUpperCase() + word.slice(1))
        .join('');
    const result = produceComponentIR(program, {
      fileName: files[index],
      exportName: 'default',
      publicName,
    });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const component = result.component;
    await assert.rejects(
      () => compileComponent({ component, target: 'gpui' }),
      /Compile the family as a shared module/
    );
    const shared = new Map(
      [...(component.families ?? []), ...component.keys.map((key) => key.binding)].map(
        ({ id }, i) => [id, 'super::shared_' + i]
      )
    );
    for (const target of PROTO_TARGETS) {
      const { code, warnings } = await compileComponent({
        component,
        target,
        options: target === 'gpui' ? { shared } : {},
      });
      assert.ok(code.trim(), part + ': empty ' + target + ' source');
      // This is the same capability boundary as Base, not a claim of
      // native Flutter or GPUI runtime verification.
      const actual = warnings
        .map(({ message }) => message.match(/without its (?:accessible )?(\w+)/)?.[1])
        .sort();
      assert.deepEqual(
        actual,
        target === 'flutter' ? (flutterWarnings[part] ?? []) : [],
        part + ': ' + target
      );
    }
  }
});
