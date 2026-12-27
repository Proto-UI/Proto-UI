import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { capableSource } from './fixtures/root-surface-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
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
      if (target === 'react') assert.match(source, /data-pui-root-layout["\w\s,:()]*"contents"/);
      if (target === 'vue3' || target === 'vue2')
        assert.match(source, /data-pui-root-layout["\w\s,:()]*"contents"/);
      if (target === 'web-components') {
        assert.match(source, /data-pui-root-layout["\w\s,:()]*"contents"/);
        assert.match(source, /setAttribute\("part", "surface"\)/);
      }
      if (target === 'gpui') {
        assert.match(source, /p::carrier_neutral/);
        assert.match(
          source,
          /flex\(\)\.flex_row\(\)/,
          'template span retains its own native layout'
        );
      }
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
    assert.match(
      emitWebComponents(host.result.component),
      /attribute\("data-pui-root-layout", "contents"\)/
    );

    assert.equal(declared.result.status, 'produced', JSON.stringify(declared.result.diagnostics));
    assert.throws(
      () => analyzeComponent(declared.result.component, 'gpui'),
      /no faithful native carrier mapping/
    );
    const react = emitReact(declared.result.component);
    assert.match(react, /createElement\("tr"/);
    assert.match(react, /"data-pui-root-layout": "table-row"/);
  } finally {
    await rm(host.root, { recursive: true, force: true });
    await rm(declared.root, { recursive: true, force: true });
  }
});

test('explicit root capabilities belong to carriers, never to the element template', async () => {
  for (const resolution of [
    { kind: 'host' },
    { kind: 'materialized' },
    { kind: 'declared', tag: 'article' },
  ]) {
    const { root, result } = await produce(capableSource(resolution));
    try {
      assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
      for (const [target, emit] of [
        ['react', emitReact],
        ['vue3', emitVue3],
        ['vue2', emitVue2],
        ['web-components', emitWebComponents],
      ]) {
        const source = emit(result.component);
        typecheckNativeModule(source, target);
        assert.match(source, /real child/, target);
        assert.match(source, /Owned surface/, target);
        assert.match(source, /root-rule/, target);
        assert.match(source, /template-only/, target);
        // Inspect generated calls, not the compiler implementation: the authored element
        // has only its own class, while all root capabilities are on a different carrier.
        if (target !== 'web-components') {
          const parsed = ts.createSourceFile('output.ts', source, ts.ScriptTarget.Latest, true);
          const calls = [];
          const visit = (node) => {
            if (
              ts.isCallExpression(node) &&
              node.arguments[0] &&
              ts.isStringLiteral(node.arguments[0]) &&
              node.arguments[0].text === 'section'
            )
              calls.push(node);
            ts.forEachChild(node, visit);
          };
          visit(parsed);
          assert.equal(calls.length, 1, target);
          const template = calls[0].getText(parsed);
          assert.match(template, /template-only/);
          assert.doesNotMatch(template, /root-rule|role:|aria-label|tab[Ii]ndex|ref:|hook:/);
          assert.equal(
            source.match(/template-only/g).length,
            1,
            'root rule must not absorb template style'
          );
          assert.match(source, /ref: rootSurfaceLayoutRef\(\$bindView\)|\$viewEpoch\(\$vm.\$el\)/);
          assert.match(source, /tabIndex: 0|tabindex: String\(0\)|tabindex: 0/);
        }
        assert.match(source, /_root(?:_\d+)?.addEventListener\("keydown"/, target);
        if (target === 'web-components') {
          assert.match(source, /createElement\("section"\)/);
          if (resolution.kind === 'host') {
            assert.match(source, /#hostRoot.attribute\("role", "region"\)/);
            assert.match(source, /root: this/);
            assert.match(source, /template: _root/);
            assert.match(source, /view.template.remove\(\)/);
            assert.doesNotMatch(source, /part", "surface/);
          } else {
            assert.match(source, /_root.setAttribute\("part", "surface"\)/);
            assert.match(source, /_root.setAttribute\("role", "region"\)/);
            assert.doesNotMatch(source, /#hostRoot/);
          }
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test('explicit DOM slot templates retain carrier capabilities instead of inheriting slot restrictions', async () => {
  for (const resolution of [
    { kind: 'host' },
    { kind: 'materialized' },
    { kind: 'declared', tag: 'section' },
  ]) {
    const { root, result } = await produce(capableSource(resolution, { template: 'r.slot()' }));
    try {
      assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
      for (const [target, emit] of [
        ['react', emitReact],
        ['vue3', emitVue3],
        ['vue2', emitVue2],
        ['web-components', emitWebComponents],
      ]) {
        const source = emit(result.component);
        assert.match(source, /Owned surface/);
        assert.match(source, /root-rule/);
        assert.match(source, /addEventListener\("keydown"/);
        typecheckNativeModule(source, target);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test('WC host and SVG template have distinct generated types and capability owners', async () => {
  const { root, result } = await produce(capableSource({ kind: 'host' }));
  try {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const component = {
      ...result.component,
      view: {
        kind: 'svg',
        tag: 'svg',
        attributes: [],
        children: [],
        source: result.component.view.source,
      },
    };
    const source = emitWebComponents(component);
    assert.match(source, /createElementNS/);
    assert.match(source, /readonly root: HTMLElement/);
    assert.match(source, /readonly template: SVGElement/);
    assert.match(source, /root: this/);
    assert.match(source, /#hostRoot.attribute\("role", "region"\)/);
    typecheckNativeModule(source, 'web-components');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('WC host window materializes its track without making the track the root owner', async () => {
  const { root, result } = await produce(`
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'host-window',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { 'web-components': 'block' } } },
      setup(def) {
        const props = def.props.define({ items: { type: 'string-list', default: ['a', 'b'] } });
        def.view.scroll({ mode: 'vertical' });
        def.view.window({ keys: props.items, itemExtent: 20 });
        return r => r.el('section');
      }
    });`);
  try {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const source = emitWebComponents(result.component);
    assert.match(source, /ElementWindowRows/);
    assert.match(source, /root: this/);
    assert.match(source, /template: _root/);
    assert.match(source, /#hostRoot.attribute\("data-pui-root-layout", "block"\)/);
    typecheckNativeModule(source, 'web-components');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('standalone overlay binds and gates the explicit carrier rather than its template', async () => {
  for (const resolution of [
    { kind: 'host' },
    { kind: 'materialized' },
    { kind: 'declared', tag: 'article' },
  ]) {
    const { root, result } = await produce(`
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'surface-overlay',
        rootSurface: { resolution: ${JSON.stringify(resolution)}, layout: { kind: 'explicit', targets: {
          react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block'
        } } },
        setup(def) {
          const shown = def.state.define<boolean>('shown', { initialize: () => true });
          def.view.overlay({ open: shown, portal: false });
          def.expose.action('toggle', def.action('toggle', run => run.set(shown, !run.get(shown))));
          return r => r.el('section', {}, ['overlay content']);
        }
      });`);
    try {
      assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
      for (const [target, emit] of [
        ['react', emitReact],
        ['vue3', emitVue3],
        ['vue2', emitVue2],
        ['web-components', emitWebComponents],
      ]) {
        const source = emit(result.component);
        typecheckNativeModule(source, target);
        assert.match(source, /OverlaySurface/);
        assert.match(source, /overlay content/);
        assert.match(source, /\$geometry.attach\(_root/);
        if (target === 'web-components') {
          assert.match(source, /view.bind\(view.root\)/);
          if (resolution.kind === 'host') {
            assert.match(source, /root: this/);
            assert.match(source, /if \(shown\)/);
            assert.match(source, /_root.remove\(\)/);
          } else assert.match(source, /part", "surface/);
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test('missing Root Surface metadata fails before any template shape can select a carrier', async () => {
  for (const template of [
    "r.el('div', {}, [r.slot()])",
    'r.slot()',
    'null',
    "r.el('button', {}, ['Action'])",
  ]) {
    const { root, result } = await produce(`
      import {definePrototype} from '@proto.ui/core/authoring';
      export default definePrototype({name:'missing-surface',setup:()=>r=>${template}});
    `);
    try {
      assert.equal(result.status, 'unavailable');
      assert.ok(
        result.diagnostics.some(
          (d) =>
            d.code === 'PUI_TYPESCRIPT_2345' && /Property 'rootSurface' is missing/.test(d.message)
        )
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test('native outputs retain GPUI and Flutter capability mechanisms, not DOM carriers', async () => {
  const { root, result } = await produce(capableSource({ kind: 'materialized' }));
  try {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const rust = emitGpui(result.component);
    assert.match(rust, /role\(g::Role::Region\)/);
    assert.match(rust, /track_focus\(&self.focus_handle\)/);
    assert.match(rust, /on_key_down\(cx.listener/);
    assert.match(rust, /real child/);
    assert.doesNotMatch(rust, /createElement|display: "|part="surface"|HTMLElement/);
    const dart = emitFlutter(result.component);
    assert.match(dart, /SemanticsRole.region/);
    assert.match(dart, /ProtoFocus\(/);
    assert.match(dart, /Text\('real child'\)/);
    assert.doesNotMatch(dart, /createElement|display: "|part="surface"|HTMLElement/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('declared native-control Root Surfaces own controls independent of template shape', async () => {
  const { root, result } = await produce(`
    import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'declared-input',
      rootSurface: { resolution: { kind: 'declared', tag: 'input' }, layout: { kind: 'explicit', targets: {
        react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box'
      } } },
      setup(def) {
        const focus = asFocusable();
        def.expose.method('focusSelf', focus.focusSelf);
        def.native.textControl({ lineMode: 'single' });
        return () => null;
      }
    });`);
  try {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.equal(result.component.view.kind, 'empty');
    for (const [target, emit] of [
      ['react', emitReact],
      ['vue3', emitVue3],
      ['vue2', emitVue2],
      ['web-components', emitWebComponents],
    ]) {
      const source = emit(result.component);
      typecheckNativeModule(source, target);
      assert.match(source, /input/);
      assert.match(source, target === 'react' ? /createElement\("input"/ : /input/);
    }
    for (const [target, emit] of [
      ['gpui', emitGpui],
      ['flutter', emitFlutter],
    ]) {
      const source = emit(result.component);
      if (target === 'gpui') {
        assert.match(source, /TextInput|text_control|native/);
        assert.doesNotMatch(source, /TemplateChildren|HTMLElement/);
      } else {
        assert.match(source, /TextField/);
        assert.doesNotMatch(source, /HTML|native-control/);
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('unsupported native Root Surface tags fail closed before native printers', async () => {
  const { root, result } = await produce(`
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'table-row-native',
      rootSurface: { resolution: { kind: 'declared', tag: 'canvas' }, layout: { kind: 'explicit', targets: {
        react: 'table-row', vue3: 'table-row', vue2: 'table-row', 'web-components': 'table-row', gpui: 'box', flutter: 'box'
      } } },
      setup: () => r => r.el('span', {}, ['row'])
    });`);
  try {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.throws(
      () => emitGpui(result.component),
      /declared tag|no faithful native carrier mapping/
    );
    assert.throws(
      () => emitFlutter(result.component),
      /declared tag|no faithful native carrier mapping/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('declared buttons carry overlay and Rule paint without becoming native editor roots', async () => {
  const source = (tag) => `
    import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'declared-overlay',
      rootSurface: {
        resolution: { kind: 'declared', tag: '${tag}' },
        layout: { kind: 'explicit', targets: {
          react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block',
          'web-components': 'inline-block', gpui: 'box', flutter: 'box'
        } }
      },
      setup(def) {
        const props = def.props.define({ open: { type: 'boolean', default: false } });
        def.view.overlay({ open: props.open });
        def.rule({ when: () => true, style: tw('opacity-50') });
        return () => null;
      }
    });
  `;
  const button = await produce(source('button'));
  const editor = await produce(source('input'));
  try {
    assert.equal(button.result.status, 'produced', JSON.stringify(button.result.diagnostics));
    assert.equal(editor.result.status, 'produced', JSON.stringify(editor.result.diagnostics));
    for (const [target, emit] of [
      ['react', emitReact],
      ['vue3', emitVue3],
      ['vue2', emitVue2],
      ['web-components', emitWebComponents],
    ]) {
      const output = emit(button.result.component);
      typecheckNativeModule(output, target);
      assert.match(output, /opacity-50/, target);
      assert.throws(() => emit(editor.result.component), /overlay.*native.control/, target);
    }
  } finally {
    await rm(button.root, { recursive: true, force: true });
    await rm(editor.root, { recursive: true, force: true });
  }
});
