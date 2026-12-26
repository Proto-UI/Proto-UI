import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';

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
      rootSurface: { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } },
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
      rootSurface: { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } },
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

test('explicit Root Surface resolution reaches all six emitters with target-faithful carriers', async () => {
  const { root, result } = await produce(`
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'six-target-neutral',
      rootSurface: { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } },
      setup(def) { return render => render.el('span', {}, ['child']); }
    });
  `);
  try {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const emitters = [
      ['react', emitReact],
      ['vue3', emitVue3],
      ['vue2', emitVue2],
      ['web-components', emitWebComponents],
      ['gpui', emitGpui],
      ['flutter', emitFlutter],
    ];
    for (const [target, emit] of emitters) {
      const unit = analyzeComponent(result.component, target);
      const resolved = unit.bodies.get(result.component.id)?.resolvedRootSurface;
      assert.equal(resolved?.resolution.kind, 'materialized', target);
      assert.equal(
        resolved?.layout,
        target === 'gpui' || target === 'flutter' ? 'boxless' : 'contents',
        target
      );
      const source = emit(result.component);
      assert.ok(source.length > 0, target);
      if (target === 'react') assert.match(source, /display: "contents"/);
      if (target === 'vue3' || target === 'vue2') assert.match(source, /display: "contents"/);
      if (target === 'web-components') {
        assert.match(source, /display: "contents"/);
        assert.match(source, /setAttribute\("part", "surface"\)/);
      }
      if (target === 'gpui') assert.doesNotMatch(source, /flex\(\)\.flex_row\(\)/);
      if (target === 'flutter') assert.match(source, /Text\('child'\)/);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Web Components host and declared content-model surfaces remain distinct', async () => {
  const host = await produce(`
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'wc-host',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def) { return render => render.slot(); }
    });
  `);
  const declared = await produce(`
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'table-row',
      rootSurface: {
        resolution: { kind: 'declared', tag: 'tr' },
        contentModel: 'table-row',
        layout: { kind: 'explicit', targets: {} }
      },
      setup(def) { return render => render.slot(); }
    });
  `);
  try {
    assert.equal(host.result.status, 'produced', JSON.stringify(host.result.diagnostics));
    const hostUnit = analyzeComponent(host.result.component, 'web-components');
    assert.deepEqual(hostUnit.bodies.get(host.result.component.id)?.resolvedRootSurface, {
      owner: 'root-surface',
      resolution: { kind: 'host' },
      layout: 'contents',
      layoutKind: 'neutral',
      shell: 'same',
      splitSurface: false,
    });
    assert.doesNotMatch(emitWebComponents(host.result.component), /part", "surface/);
    assert.match(emitWebComponents(host.result.component), /styles\(\{ display: "contents" \}\)/);

    assert.equal(declared.result.status, 'produced', JSON.stringify(declared.result.diagnostics));
    const rowUnit = analyzeComponent(declared.result.component, 'gpui');
    assert.equal(
      rowUnit.bodies.get(declared.result.component.id)?.resolvedRootSurface?.layout,
      'row'
    );
    const react = emitReact(declared.result.component);
    assert.match(react, /createElement\("tr"/);
    assert.match(react, /display: "table-row"/);
  } finally {
    await rm(host.root, { recursive: true, force: true });
    await rm(declared.root, { recursive: true, force: true });
  }
});
