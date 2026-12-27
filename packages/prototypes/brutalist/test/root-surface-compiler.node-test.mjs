import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../../../compiler/src/frontend.ts';
import { produceComponentIR } from '../../../compiler/src/producer.ts';

const repository = path.resolve(import.meta.dirname, '../../../..');
const cases = [
  ['button/button', 'slot'],
  ['text/root', 'slot'],
  ['input/root', 'empty'],
  ['textarea/root', 'empty'],
  ['image/root', 'empty'],
  ['popover/content', 'slot'],
  ['dropdown/trigger', 'fragment'],
  ['accordion/trigger', 'fragment'],
  ['autocomplete/trigger', 'fragment'],
  ['checkbox/indicator', 'fragment'],
  ['radio-group/indicator', 'fragment'],
  ['scroll-area/scrollbar', 'fragment'],
  ['progress/value', 'fragment'],
];
const source = (part) =>
  path.join(repository, `packages/prototypes/brutalist/src/${part}.proto.ts`);
const program = createProtoProgram({
  rootNames: cases.map(([part]) => source(part)),
  project: path.join(repository, 'tsconfig.json'),
});

for (const [part, viewKind] of cases) {
  test(`Brutalist ${part} lowers explicit surface children without an obsolete wrapper`, () => {
    const result = produceComponentIR(program, {
      fileName: source(part),
      publicName: 'BrutalistRootSurface',
    });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.ok(result.component.rootSurface);
    assert.equal(result.component.view.kind, viewKind);
    if (part === 'input/root' || part === 'textarea/root' || part === 'image/root') {
      assert.deepEqual(result.component.rootSurface.resolution, {
        kind: 'declared',
        tag: part === 'image/root' ? 'img' : part.split('/')[0],
      });
    }
  });
}
