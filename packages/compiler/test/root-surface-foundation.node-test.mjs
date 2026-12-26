import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '../src/producer.ts';

async function produce(source) {
  const root = await mkdtemp(path.join(tmpdir(), 'proto-root-surface-'));
  await writeFile(path.join(root, 'entry.ts'), source);
  const program = createProtoProgram({
    currentDirectory: root,
    rootNames: ['entry.ts'],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return {
    root,
    result: produceComponentIR(program, { fileName: 'entry.ts', publicName: 'Fixture' }),
  };
}

test('producer emits rootSurface metadata separately from TemplateChildren', async () => {
  const { root, result } = await produce(`
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'neutral',
      rootSurface: { layout: { kind: 'neutral' } },
      setup(def) { return render => render.el('div', {}, ['child']); }
    });
  `);
  try {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const component = result.component;
    assert.deepEqual(component.rootSurface?.layout, { kind: 'neutral' });
    assert.equal(component.view.kind, 'element');
    assert.equal(component.view.tag, 'div');
    assert.notEqual(component.rootSurface, component.view);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('producer rejects neutral Root Surface declarations carrying root capabilities', async () => {
  const { root, result } = await produce(`
    import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'focused',
      rootSurface: { layout: { kind: 'neutral' } },
      setup(def) {
        const focus = asFocusable();
        def.expose.method('focusSelf', focus.focusSelf);
        return render => render.el('div', {}, ['child']);
      }
    });
  `);
  try {
    assert.equal(result.status, 'unavailable');
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === 'PUI_ROOT_SURFACE'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
