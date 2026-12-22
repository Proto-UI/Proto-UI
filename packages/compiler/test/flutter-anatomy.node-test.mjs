// Parts compiled into separate Dart libraries find each other through the library that declares their
// anatomy family. The real SDK runs the widgets; each mutant fails exactly the cases it breaks.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter, emitFlutterDeclaration } from '../src/targets/flutter.ts';
import { flutter, sdk } from './fixtures/flutter-sdk.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const official = (id) =>
  path.join(root, 'packages/prototypes', `${id.replace('/', '/src/')}.proto.ts`);

/** Libraries of `[name, file, exportName]` parts and of the declarations they share. */
function compile(parts, { sources = {}, share = true } = {}) {
  const program = createProtoProgram({
    rootNames: [...new Set(parts.map(([, file]) => file))],
    project: path.join(root, 'tsconfig.json'),
    sourceOverrides: sources,
  });
  const files = {};
  for (const [publicName, fileName, exportName] of parts) {
    const result = produceComponentIR(program, { fileName, exportName, publicName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const shared = new Map();
    for (const [id, site] of share ? result.declarations : []) {
      const file = `${site.name.toLowerCase()}.dart`;
      const text = emitFlutterDeclaration(result.component, id);
      // Every part has to print the same library for one declaration.
      assert.equal(files[file] ?? text, text);
      files[file] = text;
      shared.set(id, file);
    }
    files[`${publicName.toLowerCase()}.dart`] = emitFlutter(result.component, { shared });
  }
  return files;
}

function project(t, name, compiled, source) {
  const env = sdk(t);
  if (!env) return undefined;
  const write = (files) => {
    for (const [file, text] of Object.entries(files))
      writeFileSync(path.join(env.dir, 'lib', file), text);
  };
  write(compiled);
  const libraries = Object.keys(compiled).map((file) => `lib/${file}`);
  env.ok(env.dart, [
    'format',
    '--language-version=latest',
    '--output=none',
    '--set-exit-if-changed',
    ...libraries,
  ]);
  env.ok(env.dart, ['analyze', '--fatal-infos', ...libraries, 'lib/proto_support.dart']);
  const imports = libraries
    .map((file) => `import 'package:ledger_probe/${file.slice('lib/'.length)}';`)
    .join('\n');
  writeFileSync(
    path.join(env.dir, `test/${name}_test.dart`),
    `import 'package:flutter/widgets.dart';\nimport 'package:flutter_test/flutter_test.dart';\n${imports}\n${source}`
  );
  const run = () =>
    env.run(flutter, ['--suppress-analytics', 'test', '-r', 'expanded', `test/${name}_test.dart`]);
  const passed = run();
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  t.diagnostic(passed.stdout.trim().split('\n').at(-1));
  /** The names of the cases that fail with some libraries replaced. */
  const failing = (files) => {
    write(files);
    const failed = run();
    write(compiled);
    return [...new Set([...failed.stdout.matchAll(/: ([^:\n]+) \[E\]/g)].map((match) => match[1]))];
  };
  const support = readFileSync(path.join(env.dir, 'lib/proto_support.dart'), 'utf8');
  const mutant = (from, to) => {
    const text = support.replace(from, to);
    assert.notEqual(text, support, `${from} mutant applies`);
    const names = failing({ 'proto_support.dart': text });
    write({ 'proto_support.dart': support });
    return names;
  };
  return { failing, mutant };
}

test('the official Collapsible parts work from separate Dart libraries in the SDK', async (t) => {
  const parts = ['root', 'trigger', 'content'].map((part) => [
    `Collapsible${part[0].toUpperCase()}${part.slice(1)}`,
    official(`base/collapsible/${part}`),
  ]);
  const files = compile(parts);
  const run = project(
    t,
    'collapsible',
    files,
    `
void main() {
  late List<String> log;
  setUp(() => log = []);

  Widget collapsible(String name, {bool second = false}) => CollapsibleRoot(
    onOpenChange: (change) => log.add('$name \${change.open} \${change.reason}'),
    child: Column(
      children: [
        CollapsibleTrigger(child: Text('$name trigger')),
        if (second) CollapsibleTrigger(child: Text('$name second')),
        CollapsibleContent(child: Text('$name content')),
      ],
    ),
  );
  Widget app(List<Widget> children) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => Column(children: children),
  );

  testWidgets('a trigger opens the content of its own root', (tester) async {
    await tester.pumpWidget(app([collapsible('a'), collapsible('b')]));
    await tester.pump();
    expect(find.text('b content'), findsNothing);
    await tester.tap(find.text('b trigger'));
    await tester.pumpAndSettle();
    expect(log, ['b true pointer']);
    expect(find.text('a content'), findsNothing);
    expect(find.text('b content'), findsOneWidget);
    await tester.tap(find.text('b trigger'));
    await tester.pumpAndSettle();
    expect(log, ['b true pointer', 'b false pointer']);
    expect(find.text('b content'), findsNothing);
  });
  testWidgets('a root refuses a second trigger that joins later', (tester) async {
    await tester.pumpWidget(app([collapsible('a')]));
    await tester.pump();
    expect(tester.takeException(), isNull);
    final errors = <String>[];
    final report = FlutterError.onError;
    FlutterError.onError = (details) => errors.add('\${details.exception}');
    await tester.pumpWidget(app([collapsible('a', second: true)]));
    FlutterError.onError = report;
    // The root hears of it, and the second trigger looks when it is created.
    expect(errors, hasLength(2));
    expect(errors.toSet().single, contains('permits only one trigger'));
  });
  testWidgets('a trigger names the content it controls', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(app([collapsible('a')]));
    await tester.pump();
    await tester.tap(find.text('a trigger'));
    await tester.pumpAndSettle();
    final trigger = tester
        .getSemantics(find.bySemanticsIdentifier(RegExp('trigger')))
        .getSemanticsData();
    final content = tester.getSemantics(find.text('a content')).getSemanticsData();
    expect(content.identifier, isNotEmpty);
    expect(trigger.controlsNodes, {content.identifier});
    semantics.dispose();
  });
}
`
  );
  if (!run) return;
  // Without the shared libraries each part joins a family of its own, and finds no root.
  assert.deepEqual(run.failing(compile(parts, { share: false })), [
    'a trigger opens the content of its own root',
    'a root refuses a second trigger that joins later',
    'a trigger names the content it controls',
  ]);
  assert.deepEqual(run.mutant('changed(parts);', '{}'), [
    'a root refuses a second trigger that joins later',
  ]);
});

const PICKER = `import { asFocusable, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
export const PICKER_FAMILY = createAnatomyFamily('test-picker', {
  roles: {
    root: {},
    item: {
      states: { label: 'string', disabled: 'boolean' },
      actions: { mark: ['number'] },
      focusSelf: true,
    },
  },
});
export const Picker = definePrototype({
  name: 'picker',
  setup(def) {
    def.anatomy.claim(PICKER_FAMILY, { role: 'root' });
    const order = def.expose.event<string>('order');
    const found = def.expose.event<number>('found');
    def.anatomy.subscribeParts(PICKER_FAMILY, 'item', (run, items) => {
      run.emit(order, items.length === 0 ? '' : items.at(items.length - 1).get('label'));
    });
    def.expose.action('last', def.action('last', (run) => {
      const items = run.anatomy.order.partsOf(PICKER_FAMILY, 'item').where('disabled', false);
      if (items.length === 0) return;
      const target = items.at(items.length - 1);
      run.emit(found, items.indexOfState('label', target.get('label')));
      target.call('mark', items.length);
      target.focusSelf({ preventScroll: true });
    }));
    return (view) => view.el('div', {}, [view.slot()]);
  },
});
export const Item = definePrototype({
  name: 'item',
  setup(def) {
    def.anatomy.claim(PICKER_FAMILY, { role: 'item' });
    const props = def.props.define({
      label: { type: 'string', default: '' },
      disabled: { type: 'boolean', default: false },
    });
    const marks = def.state.define<number>('marks', { initialize: () => 0 });
    const index = def.state.define<number>('index', { initialize: () => -1 });
    def.expose.state('label', props.label);
    def.expose.state('disabled', props.disabled);
    def.expose.state('marks', marks);
    def.expose.state('index', index);
    def.expose.action('mark', def.action('mark', (run, by: number) => run.set(marks, by)));
    def.expose.action('locate', def.action('locate', (run) => {
      run.set(index, run.anatomy.order.indexOfSelf(PICKER_FAMILY));
    }));
    const focus = asFocusable();
    def.expose.method('focusSelf', focus.focusSelf);
    def.expose.state('focused', focus.focused);
    return (view) => view.el('div', {}, [view.get(props.label)]);
  },
});
`;

test('Flutter orders parts by the tree and reaches them across libraries in the SDK', async (t) => {
  const file = path.join(import.meta.dirname, '__flutter_parts_probe.proto.ts');
  const parts = [
    ['Picker', file, 'Picker'],
    ['Item', file, 'Item'],
  ];
  const run = project(
    t,
    'picker',
    compile(parts, { sources: { [file]: PICKER } }),
    `
void main() {
  late List<String> log;
  setUp(() => log = []);

  Widget picker(List<String> labels, {Set<String> disabled = const {}, Widget? nested}) =>
      Directionality(
        textDirection: TextDirection.ltr,
        child: Picker(
          onOrder: (last) => log.add('order $last'),
          onFound: (index) => log.add('found $index'),
          child: Column(
            children: [
              for (final label in labels)
                Padding(
                  key: ValueKey(label),
                  padding: EdgeInsets.zero,
                  child: Item(label: label, disabled: disabled.contains(label)),
                ),
              if (nested != null) nested,
            ],
          ),
        ),
      );
  ItemHandle item(WidgetTester tester, String label) => tester
      .stateList<ItemState>(find.byType(Item))
      .map((state) => state.handle)
      .firstWhere((handle) => handle.label == label);
  PickerHandle root(WidgetTester tester) =>
      tester.state<PickerState>(find.byType(Picker).first).handle;

  testWidgets('an action and focus reach the last enabled part', (tester) async {
    await tester.pumpWidget(picker(['a', 'b', 'c'], disabled: {'c'}));
    root(tester).last();
    await tester.pump();
    expect(log, ['found 1.0']);
    expect([for (final l in ['a', 'b', 'c']) item(tester, l).marks], [0, 2, 0]);
    expect(item(tester, 'b').focused, isTrue);
  });
  testWidgets('a keyed reorder keeps parts and follows the tree', (tester) async {
    await tester.pumpWidget(picker(['a', 'b', 'c']));
    final kept = item(tester, 'c');
    await tester.pumpWidget(picker(['c', 'a', 'b']));
    expect(item(tester, 'c'), same(kept));
    kept.locate();
    expect(kept.index, 0);
    root(tester).last();
    expect(item(tester, 'b').marks, 3);
  });
  testWidgets('a root hears of each new order once', (tester) async {
    await tester.pumpWidget(picker(['a', 'b']));
    await tester.pumpWidget(picker(['a', 'b']));
    expect(log, isEmpty);
    await tester.pumpWidget(picker(['b', 'a']));
    await tester.pumpWidget(picker(['b', 'a']));
    expect(log, ['order a']);
    await tester.pumpWidget(picker(['b']));
    expect(log, ['order a', 'order b']);
  });
  testWidgets('a nested root keeps its own parts', (tester) async {
    await tester.pumpWidget(picker(['a'], nested: picker(['x', 'y'])));
    root(tester).last();
    expect(item(tester, 'a').marks, 1);
    expect(item(tester, 'y').marks, 0);
  });
  testWidgets('a part that left refuses calls', (tester) async {
    await tester.pumpWidget(picker(['a']));
    final left = item(tester, 'a');
    await tester.pumpWidget(picker([]));
    expect(() => left.label, throwsStateError);
    root(tester).last();
    expect(log, ['order ']);
  });
}
`
  );
  if (!run) return;
  assert.deepEqual(run.mutant('parts.sort(', '[].sort('), [
    'a keyed reorder keeps parts and follows the tree',
    'a root hears of each new order once',
  ]);
  assert.deepEqual(run.mutant('role(parts).leave(part);', '{}'), [
    'a root hears of each new order once',
    'a part that left refuses calls',
  ]);
});
