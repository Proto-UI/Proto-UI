import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { emitReact } from '../src/targets/react.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const positionedSource = `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'positioned-box',
  setup(def) {
    def.view.positioning({ x: 1, y: 2 });
    return (r) => r.el('div');
  },
});
`;

const focusScopeSource = `
import { asFocusScope, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'scoped-box',
  setup() {
    asFocusScope({});
    return (r) => r.el('div');
  },
});
`;

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-view-inputs-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = path.join(directory, 'entry.ts');
  await writeFile(fileName, contents);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('native positioning and focusScope publish view inputs through geometry', async (t) => {
  const positioned = await authored(t, positionedSource, 'PositionedBox');
  const scoped = await authored(t, focusScopeSource, 'ScopedBox');

  for (const [ir, capability, expected] of [
    [positioned, 'positioning', /publishInputs\(1, 2\)/],
    [scoped, 'focusScope', /publishInputs\(\)/],
  ]) {
    const unit = analyzeComponent(ir, 'react');
    assert.equal(supportsLocalModule(unit), false, capability);
    assert.equal(supportsLocalModule(unit, { capabilities: [capability] }), true, capability);
    const source = emitReact(ir);
    assert.match(source, /new ViewGeometry\(\)/, capability);
    assert.match(source, /\$geometry\.attach\(_root, \$signal, undefined\);/, capability);
    assert.match(source, expected, capability);
    assert.match(source, /useLayoutEffect\(\(\) => \{\s+\$geometry\.commit\(\$revision\);/, capability);
    assert.doesNotMatch(source, /\bbindInputView\b/, capability);
    typecheckNativeModule([source], 'react');
  }
});
