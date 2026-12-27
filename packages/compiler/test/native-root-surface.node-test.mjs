import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitters } from './fixtures/input-consumer.mjs';
import { capableSource } from './fixtures/root-surface-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { resolveRustTools } from './fixtures/rust-tools.mjs';

const entry = path.join(import.meta.dirname, 'native-surface.proto.ts');
function produced(source, publicName = 'Fixture') {
  const program = createProtoProgram({
    rootNames: [entry],
    sourceOverrides: { [entry]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return produceComponentIR(program, { fileName: entry, publicName });
}
function compile(source, publicName) {
  const result = produced(source, publicName);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}
const native = { gpui: emitGpui, flutter: emitFlutter };
const layout = {
  kind: 'explicit',
  targets: {
    react: 'block',
    vue3: 'block',
    vue2: 'block',
    'web-components': 'block',
    gpui: 'box',
    flutter: 'box',
  },
};
function source(surface, setup = '', template = "r.el('span', {}, ['child'])") {
  return `import { definePrototype, asAccessible, asFocusable, asTrigger, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'surface', rootSurface: ${JSON.stringify(surface)},
      setup(def) { ${setup} return r => ${template}; } });`;
}
const neutral = { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } };

const controlSource = (tag, lineMode) =>
  source(
    { resolution: { kind: 'declared', tag }, layout },
    `
  const focus = asFocusable(); def.expose.method('focusSelf', focus.focusSelf);
  def.native.textControl({ lineMode: '${lineMode}', defaultValue: 'initial' });`,
    'null'
  );

test('neutral native carriers preserve a physical element without allocating an extra layout box', () => {
  for (const template of ["r.el('span', {}, ['child'])", 'r.slot()', 'null']) {
    const ir = compile(source(neutral, '', template));
    const rust = emitGpui(ir);
    assert.match(rust, /p::carrier_neutral/);
    assert.doesNotMatch(rust, /style_projection/);
    assert.equal(
      (rust.match(/let mut node = g::div/g) ?? []).length,
      template.startsWith('r.el') ? 1 : 0,
      'only authored template elements allocate GPUI Div layout'
    );
    const dart = emitFlutter(ir);
    assert.match(dart, /KeyedSubtree\(/);
    assert.doesNotMatch(dart, /Container\(/);
    for (const target of Object.keys(native)) {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.ir.view.kind, ir.view.kind, 'portable TemplateChildren are not rewritten');
      const carrier = unit.bodies.get(ir.id).nativeRootView;
      assert.equal(carrier.style, undefined);
      assert.equal(carrier.children.length, ir.view.kind === 'empty' ? 0 : 1);
      if (carrier.children.length) assert.equal(carrier.children[0].kind, ir.view.kind);
    }
  }
});

test('non-neutral native ownership and layout are independent of template-local style and disabled state', () => {
  const ir = compile(
    capableSource(
      { kind: 'materialized' },
      {
        template: "r.el('section', { disabled: true, style: tw('template-only') }, ['real child'])",
      }
    )
  );
  for (const [target, emit] of Object.entries(native)) {
    const unit = analyzeComponent(ir, target);
    const carrier = unit.bodies.get(ir.id).nativeRootView;
    assert.equal(carrier.tag, 'div');
    assert.equal(carrier.disabled, undefined);
    assert.equal(carrier.style, undefined);
    assert.ok(carrier.children[0].disabled);
    const text = emit(ir);
    assert.equal((text.match(/template-only/g) ?? []).length, 1);
    assert.match(text, /Owned surface/);
    assert.match(text, /root-rule/);
    if (target === 'gpui') {
      assert.match(text, /track_focus\(&self.focus_handle\)/);
      assert.match(text, /on_key_down\(cx.listener/);
    } else {
      assert.match(text, /SemanticsRole.region/);
      assert.match(text, /ProtoFocus\(/);
      assert.match(text, /SizedBox\([\s\S]*ValueKey\('Fixture-root'\)/);
    }
  }
  const row = compile(
    source({
      resolution: { kind: 'declared', tag: 'section' },
      layout: { kind: 'explicit', targets: { gpui: 'row', flutter: 'row' } },
    })
  );
  assert.match(emitGpui(row), /let mut node = g::div\(\).flex\(\).flex_row\(\)/);
  assert.match(emitFlutter(row), /Row\([\s\S]*ValueKey\('Fixture-root'\)/);
});

test('declared input and textarea select real native controls with empty TemplateChildren on all targets', () => {
  for (const [tag, mode] of [
    ['input', 'single'],
    ['textarea', 'multiline'],
  ]) {
    const ir = compile(controlSource(tag, mode));
    assert.equal(ir.view.kind, 'empty');
    for (const [target, emit] of Object.entries(emitters)) {
      const text = emit(ir);
      typecheckNativeModule(text, target);
      assert.match(text, new RegExp(`(?:createElement|h)\\("${tag}"`), target);
      assert.doesNotMatch(text, /(?:createElement|h)\("native-control"/);
    }
    assert.match(emitGpui(ir), /text_control.element\(&self.focus_handle\)/);
    const dart = emitFlutter(ir);
    assert.match(dart, /TextField\(/);
    assert.match(dart, mode === 'single' ? /maxLines: 1/ : /maxLines: null/);
  }
  const badTag = produced(controlSource('textarea', 'single'));
  assert.equal(badTag.status, 'unavailable');
  assert.ok(
    badTag.diagnostics.some(
      (d) => d.code === 'PUI_NATIVE_ROOT' && /declared\(input\)/.test(d.message)
    )
  );
  const badTemplate = produced(
    controlSource('input', 'single').replace('return r => null', 'return r => r.nativeControl()')
  );
  assert.equal(badTemplate.status, 'unavailable');
  assert.ok(
    badTemplate.diagnostics.some(
      (d) => d.code === 'PUI_TYPESCRIPT_2339' && /nativeControl.*does not exist/.test(d.message)
    )
  );
});

test('tag-only replaced native surfaces reject non-null source TemplateChildren', async (t) => {
  for (const tag of ['input', 'img', 'textarea']) {
    await t.test(tag, () => {
      for (const template of ["'text'", 'r.slot()', "r.el('span', {}, ['child'])"]) {
        const result = produced(
          source({ resolution: { kind: 'declared', tag }, layout }, '', template)
        );
        assert.equal(result.status, 'unavailable', `${tag}: ${template}`);
        assert.ok(
          result.diagnostics.some(
            (diagnostic) =>
              diagnostic.code === 'PUI_NATIVE_ROOT' &&
              diagnostic.message === 'A native control Root Surface requires null TemplateChildren.'
          ),
          JSON.stringify(result.diagnostics)
        );
      }
    });
  }
});

test('tag-only replaced native surfaces cannot bypass null children admission through raw IR', () => {
  const donors = ["'text'", 'r.slot()', "r.el('span', {}, ['child'])"].map((template) =>
    compile(source({ resolution: { kind: 'host' }, layout }, '', template))
  );
  for (const tag of ['input', 'img', 'textarea']) {
    const ir = compile(source({ resolution: { kind: 'declared', tag }, layout }, '', 'null'));
    assert.equal(ir.capabilities.length, 0, 'a declared tag must not infer a native capability');
    for (const donor of donors) {
      const malformed = { ...donor, rootSurface: ir.rootSurface };
      const nullChildren = (error) =>
        error.code === 'ir-shape' &&
        error.message.endsWith('A native control Root Surface requires null TemplateChildren.');
      assert.throws(() => validateComponent(malformed), nullChildren, tag);
      for (const [target, emit] of Object.entries({ ...emitters, ...native })) {
        assert.throws(() => analyzeComponent(malformed, target), nullChildren, `${tag}/${target}`);
        assert.throws(() => emit(malformed), nullChildren, `${tag}/${target}`);
      }
    }
    const sentinel = {
      ...ir,
      view: { kind: 'element', tag: 'native-control', children: [], source: ir.source },
    };
    for (const [target, emit] of Object.entries({ ...emitters, ...native }))
      assert.throws(
        () => emit(sentinel),
        (error) =>
          error.code === 'ir-shape' &&
          /renderer\.nativeControl\(\) cannot appear in TemplateChildren/.test(error.message),
        `${tag}/${target}`
      );
  }
});

test('explicit textarea with null children remains admitted without inferring a native capability', () => {
  for (const withNative of [false, true]) {
    const ir = compile(
      withNative
        ? controlSource('textarea', 'multiline')
        : source({ resolution: { kind: 'declared', tag: 'textarea' }, layout }, '', 'null')
    );
    assert.equal(ir.view.kind, 'empty');
    assert.equal(
      ir.capabilities.filter((cap) => cap.kind === 'text-control').length,
      withNative ? 1 : 0
    );
    for (const [target, emit] of Object.entries({ ...emitters, ...native })) {
      if (!withNative && target in native) {
        const noInferredControl = (error) =>
          error.code === 'host-lowering' &&
          error.message.endsWith(
            `${target}: Root Surface declared textarea without a native-control capability; no faithful native carrier mapping is implemented.`
          );
        assert.throws(() => analyzeComponent(ir, target), noInferredControl);
        assert.throws(() => emit(ir), noInferredControl);
      } else {
        analyzeComponent(ir, target);
        const generated = emit(ir);
        assert.ok(generated.length > 0, target);
        if (target in emitters) typecheckNativeModule(generated, target);
      }
    }
  }
});

test('DOM content-model tags are declared carriers; unsupported native parent-dependent models fail closed', () => {
  for (const [tag, model] of [
    ['tr', 'table-row'],
    ['td', 'table-cell'],
    ['li', 'list-item'],
    ['option', 'select-option'],
    ['select', undefined],
  ]) {
    const surface = {
      resolution: { kind: 'declared', tag },
      layout: { kind: 'explicit', targets: {} },
      ...(model ? { contentModel: model } : {}),
    };
    const ir = compile(source(surface, '', 'r.slot()'));
    for (const [target, emit] of Object.entries(emitters)) {
      const text = emit(ir);
      assert.match(text, new RegExp(`(?:createElement|h)\\("${tag}"`), target);
      typecheckNativeModule(text, target);
    }
    for (const [target, emit] of Object.entries(native))
      assert.throws(
        () => emit(ir),
        (error) => {
          assert.equal(error.category, 'backend-missing');
          assert.deepEqual(error.source, ir.rootSurface.source);
          assert.match(error.message, /no faithful native carrier mapping/);
          return true;
        },
        `${target}/${tag}`
      );
  }
  for (const token of ['cell', 'item', 'option']) {
    const ir = compile(
      source({
        resolution: { kind: 'materialized' },
        layout: { kind: 'explicit', targets: { gpui: token, flutter: token } },
      })
    );
    for (const emit of Object.values(native))
      assert.throws(() => emit(ir), /no faithful native carrier mapping/);
  }
});

test('declared table and caption keep faithful DOM layout and have no native fallback', () => {
  for (const [tag, display] of [
    ['table', 'table'],
    ['caption', 'table-caption'],
  ]) {
    const ir = compile(
      source(
        {
          resolution: { kind: 'declared', tag },
          layout: {
            kind: 'explicit',
            targets: { react: display, vue3: display, vue2: display, 'web-components': display },
          },
        },
        '',
        "r.el('span', {}, ['content'])"
      )
    );
    for (const [target, emit] of Object.entries(emitters)) {
      const text = emit(ir);
      assert.match(text, new RegExp(`(?:createElement|h)\\("${tag}"`));
      assert.ok(text.includes(display));
      typecheckNativeModule(text, target);
    }
    for (const emit of Object.values(native))
      assert.throws(() => emit(ir), /no (faithful native carrier|explicit layout) mapping/);
  }
});

test('explicit native carriers admit slots and declared buttons without borrowing template capabilities', () => {
  const plainButton = compile(source({ resolution: { kind: 'declared', tag: 'button' }, layout }));
  assert.match(emitGpui(plainButton), /role\(g::Role::Button\)/);
  assert.match(emitFlutter(plainButton), /button: true/);
  for (const template of ['r.slot()', "r.el('span', {}, ['press'])"]) {
    const ir = compile(
      source(
        { resolution: { kind: 'declared', tag: 'button' }, layout },
        `
      asTrigger(); const n = def.state.define<number>('count', { initialize: () => 0 });
      def.expose.state('count', n);
      def.event.on('press.commit', def.action('press', run => run.set(n, run.get(n) + 1)));`,
        template
      )
    );
    assert.match(emitGpui(ir), /role\(g::Role::Button\)/);
    assert.match(emitFlutter(ir), /button: true/);
  }
});

// This validates the actual Flutter widget graph, not just emitted spelling.
test('Flutter SDK preserves neutral element identity, root focus/semantics and declared controls', (t) => {
  const flutter = process.env.PUI_FLUTTER;
  if (!flutter) {
    t.skip('Set PUI_FLUTTER to execute native SDK validation.');
    return;
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'root-surface-flutter-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'lib'));
  mkdirSync(path.join(dir, 'test'));
  copyFileSync(
    new URL('./consumers/flutter/pubspec.yaml', import.meta.url),
    path.join(dir, 'pubspec.yaml')
  );
  for (const file of ['proto_support.dart', 'proto_async.dart'])
    copyFileSync(
      new URL(`../support/flutter/${file}`, import.meta.url),
      path.join(dir, 'lib', file)
    );
  writeFileSync(
    path.join(dir, 'lib/neutral.dart'),
    emitFlutter(compile(source(neutral), 'Neutral'))
  );
  writeFileSync(
    path.join(dir, 'lib/editor.dart'),
    emitFlutter(compile(controlSource('input', 'single'), 'Editor'))
  );
  writeFileSync(
    path.join(dir, 'lib/panel.dart'),
    emitFlutter(
      compile(
        source(
          { resolution: { kind: 'declared', tag: 'section' }, layout },
          `
    asAccessible().role('region'); asAccessible().name('Root panel');
    const f = asFocusable(); def.expose.method('focusSelf', f.focusSelf);
    const count = def.state.define<number>('count', { initialize: () => 0 }); def.expose.state('count', count);
    def.event.on('key.down', def.action('key', run => run.set(count, run.get(count) + 1))); `,
          "r.el('span', {}, ['child'])"
        ),
        'Panel'
      )
    )
  );
  writeFileSync(
    path.join(dir, 'test/root_test.dart'),
    `
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/services.dart';
import '../lib/neutral.dart'; import '../lib/editor.dart'; import '../lib/panel.dart';
void main() {
  testWidgets('native carriers retain identity and capabilities', (tester) async {
    final panelKey = GlobalKey<PanelState>();
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: Column(children: [Neutral(), Panel(key: panelKey), Editor()]))));
    expect(tester.widget(find.byKey(const ValueKey('Neutral-root'))), isA<KeyedSubtree>());
    expect(find.text('child'), findsNWidgets(2));
    expect(find.byType(TextField), findsOneWidget);
    expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, 'initial');
    final semantics = tester.widgetList<Semantics>(find.byType(Semantics));
    expect(semantics.any((s) => s.properties.label == 'Root panel'), isTrue);
    panelKey.currentState!.handle.focusSelf(); await tester.pump();
    expect(FocusManager.instance.primaryFocus!.context!.findAncestorWidgetOfExactType<Panel>(), isNotNull);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.keyA); await tester.sendKeyUpEvent(LogicalKeyboardKey.keyA); await tester.pump();
    expect(panelKey.currentState!.handle.count, 1);
    await tester.enterText(find.byType(TextField), 'typed'); await tester.pump();
    expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, 'typed');
    await tester.pumpWidget(const SizedBox()); await tester.pump();
    expect(tester.takeException(), isNull);
  });
}`
  );
  const run = (args) => {
    const result = spawnSync(flutter, ['--suppress-analytics', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, BOT: 'true', CI: 'true' },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  run(['pub', 'get', '--offline']);
  run(['test', '--reporter', 'expanded', 'test/root_test.dart']);
});

test('new GPUI carrier and control outputs are accepted by the native Rust parser', (t) => {
  const tools = resolveRustTools(t, ['rustfmt'], 'new Root Surface native outputs');
  if (!tools) return;
  const dir = mkdtempSync(path.join(tmpdir(), 'root-surface-rustfmt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const programs = [
    compile(source(neutral)),
    compile(source(neutral, '', 'r.slot()')),
    compile(source(neutral, '', 'null')),
    compile(capableSource({ kind: 'materialized' })),
    compile(controlSource('input', 'single')),
    compile(controlSource('textarea', 'multiline')),
  ];
  for (const [index, ir] of programs.entries()) {
    const file = path.join(dir, `fixture_${index}.rs`);
    writeFileSync(file, emitGpui(ir));
    const result = spawnSync(tools.rustfmt, ['--edition', '2021', '--check', file], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
});

test('declared image and file controls retain supported target mappings and reject missing native mechanisms', () => {
  const picture = compile(
    source(
      { resolution: { kind: 'declared', tag: 'img' }, layout },
      "def.native.imageView({ src: '', alt: 'picture' });",
      'null'
    )
  );
  const picker = compile(
    source(
      { resolution: { kind: 'declared', tag: 'input' }, layout },
      'def.native.filePicker({});',
      'null'
    )
  );
  for (const [target, emit] of Object.entries(emitters)) {
    const imageText = emit(picture),
      fileText = emit(picker);
    typecheckNativeModule([imageText, fileText], target);
    assert.match(imageText, /(?:createElement|h)\("img"/);
    assert.match(fileText, /type[:= ]+"file"/);
  }
  assert.match(emitFlutter(picture), /ProtoImage\(/);
  assert.throws(() => emitGpui(picture), /image-view|image/i);
  for (const emit of Object.values(native))
    assert.throws(() => emit(picker), /file-picker|file selection/);
  const bareInput = compile(
    source({ resolution: { kind: 'declared', tag: 'input' }, layout }, '', 'null')
  );
  for (const emit of Object.values(native))
    assert.throws(() => emit(bareInput), /without a native-control capability/);
});
