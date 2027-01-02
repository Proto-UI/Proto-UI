// Parts compiled into separate Dart libraries find each other through the library that declares their
// anatomy family. The real SDK runs the widgets; each mutant fails exactly the cases it breaks.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { text } from '../../core/src/authoring.ts';
import { compile, official, project } from './fixtures/flutter-parts.mjs';
import { flutter, sdk } from './fixtures/flutter-sdk.mjs';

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
    // Closed content is not in the tree, so the trigger is the only part with an identifier.
    final trigger = tester.getSemantics(find.bySemanticsIdentifier(RegExp('^proto-'))).identifier;
    Set<String>? controls() =>
        tester.getSemantics(find.bySemanticsIdentifier(trigger)).getSemanticsData().controlsNodes;
    expect(controls(), anyOf(isNull, isEmpty));
    await tester.tap(find.text('a trigger'));
    await tester.pumpAndSettle();
    final content = tester.getSemantics(find.text('a content')).getSemanticsData();
    expect(content.identifier, isNotEmpty);
    expect(controls(), {content.identifier});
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

const PICKER = `import { asAccessible, asFocusable, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
export const PICKER_FAMILY = createAnatomyFamily('test-picker', {
  roles: {
    root: { actions: { pick: ['string'], note: ['string'] } },
    item: {
      states: { label: 'string', disabled: 'boolean', seen: 'number' },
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
    const first = def.expose.event<number>('first');
    def.anatomy.subscribeParts(PICKER_FAMILY, 'item', (run, items) => {
      if (items.length > 0) run.emit(first, items.at(0).get('seen'));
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
    const picked = def.state.define<string>('picked', { initialize: () => '' });
    def.expose.action('pick', def.action('pick', (run, label: string) => run.set(picked, label)));
    const noted = def.expose.event<string>('noted');
    const props = def.props.define({ change: { type: 'number', default: 0 } });
    def.observe([props.change], def.action('tick', (run) =>
      run.emit(noted, run.anatomy.order.partsOf(PICKER_FAMILY, 'item').length > 0 ? 'some' : 'none')));
    def.expose.action('note', def.action('note', (run, label: string) => run.emit(noted, label)));
    const accessible = asAccessible();
    accessible.role('group');
    accessible.name(picked);
    for (const key of ['a', 'b'])
      accessible.relation('controls', {
        target: { kind: 'part', family: PICKER_FAMILY, role: 'item', key },
      });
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
      change: { type: 'number', default: 0 },
    });
    const marks = def.state.define<number>('marks', { initialize: () => 0 });
    const index = def.state.define<number>('index', { initialize: () => -1 });
    def.expose.state('label', props.label);
    def.expose.state('disabled', props.disabled);
    def.expose.state('marks', marks);
    def.expose.state('index', index);
    const seen = def.state.define<number>('seen', { initialize: () => 0 });
    def.expose.state('seen', seen);
    const scheme = def.meta.preference('preference.colorScheme');
    const themed = def.state.define<string>('themed', { initialize: () => '' });
    def.expose.state('themed', themed);
    def.observe([scheme], def.action('theme', (run) => {
      run.set(themed, run.get(scheme));
      run.set(index, run.anatomy.order.indexOfSelf(PICKER_FAMILY));
    }));
    def.expose.action('mark', def.action('mark', (run, by: number) => run.set(marks, by)));
    def.expose.action('locate', def.action('locate', (run) => {
      run.set(index, run.anatomy.order.indexOfSelf(PICKER_FAMILY));
    }));
    const order = def.state.define<string>('order', { initialize: () => '' });
    def.expose.state('order', order);
    def.observe([props.change], def.action('sync', (run) => {
      run.set(order, run.get(order) + '1');
      run.set(seen, run.get(props.change));
      run.set(index, run.anatomy.order.indexOfSelf(PICKER_FAMILY));
      run.anatomy.order.partsOf(PICKER_FAMILY, 'root').at(0).call('pick', run.get(props.label));
    }));
    def.observe([props.change], def.action('after', (run) => run.set(order, run.get(order) + '2')));
    def.lifecycle.onUnmounted(def.action('leave', (run) => {
      const roots = run.anatomy.order.partsOf(PICKER_FAMILY, 'root');
      if (roots.length === 0) return;
      roots.at(0).call('note', run.get(props.label));
      roots.at(0).call('pick', 'left ' + run.get(props.label));
    }));
    asAccessible().part(PICKER_FAMILY, { key: props.label });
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
  const files = compile(parts, { sources: { [file]: PICKER } });
  const run = project(
    t,
    'picker',
    files,
    `
void main() {
  late List<String> log;
  late List<double> changes;
  setUp(() {
    log = [];
    changes = [];
  });

  Widget picker(List<String> labels, {Set<String> disabled = const {}, Widget? nested, double change = 0, Key? keyed, ValueChanged<String>? onNoted}) =>
      Directionality(
        textDirection: TextDirection.ltr,
        child: Picker(
          change: change,
          onOrder: (last) => log.add('order $last'),
          onFound: (index) => log.add('found $index'),
          onFirst: (seen) => changes.add(seen),
          onNoted: onNoted,
          child: Column(
            children: [
              for (final label in labels)
                Padding(
                  key: label == 'm' && keyed != null ? keyed : ValueKey(label),
                  padding: EdgeInsets.zero,
                  child: Item(label: label, disabled: disabled.contains(label), change: change),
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
  testWidgets('one frame moves parts and changes what they watch', (tester) async {
    List<double> indexes(String labels) => [for (final l in labels.split('')) item(tester, l).index];
    await tester.pumpWidget(picker(['a', 'b', 'c']));
    await tester.pumpWidget(picker(['c', 'a', 'b'], change: 1));
    expect(indexes('cab'), [0, 1, 2]);
    await tester.pumpWidget(picker(['x', 'c', 'a', 'b'], change: 2));
    expect(indexes('cab'), [1, 2, 3]);
    await tester.pumpWidget(picker(['b'], change: 3));
    expect(item(tester, 'b').index, 0);
    // The root hears of the order after the parts took that frame's change; x is new, so it has none.
    expect(changes, [1, 0, 3]);
  });
  testWidgets('observers of one input keep their order when only the first needs parts', (tester) async {
    await tester.pumpWidget(picker(['a'], change: 1));
    await tester.pumpWidget(picker(['a'], change: 2));
    expect(item(tester, 'a').order, '12');
  });
  testWidgets('a preference and a reorder arrive in one frame', (tester) async {
    Widget app(Brightness scheme, List<String> labels) => MediaQuery(
      data: MediaQueryData(platformBrightness: scheme),
      child: picker(labels),
    );
    List<Object> themes() => [
      for (final l in ['a', 'b']) (item(tester, l).themed, item(tester, l).index),
    ];
    await tester.pumpWidget(app(Brightness.light, ['a', 'b']));
    expect(themes(), [('light', 0), ('light', 1)]);
    await tester.pumpWidget(app(Brightness.dark, ['b', 'a']));
    expect(themes(), [('dark', 1), ('dark', 0)]);
  });
  testWidgets('a call from a watched input repaints the root the part is in now', (tester) async {
    final semantics = tester.ensureSemantics();
    final moving = GlobalKey();
    Widget both(List<String> first, List<String> second, double change) => Directionality(
      textDirection: TextDirection.ltr,
      child: Column(
        children: [
          picker(first, keyed: moving, change: change),
          picker(second, keyed: moving, change: change),
        ],
      ),
    );
    String name(int at) => tester.getSemantics(find.byType(Picker).at(at)).label;
    await tester.pumpWidget(both(['m'], [], 0));
    await tester.pumpWidget(both([], ['m'], 1));
    await tester.pump();
    expect([name(0), name(1)], ['', 'm']);
    semantics.dispose();
  });
  testWidgets('a root names each controlled part while exactly one shows', (tester) async {
    final semantics = tester.ensureSemantics();
    Future<Set<String>?> controls(List<String> labels, {Widget? nested}) async {
      await tester.pumpWidget(picker(labels, nested: nested));
      await tester.pump();
      return tester.getSemantics(find.byType(Picker)).getSemanticsData().controlsNodes;
    }

    String id(String label) =>
        tester.getSemantics(find.text(label)).getSemanticsData().identifier;
    expect(await controls(['c']), anyOf(isNull, isEmpty));
    expect(await controls(['a', 'b', 'c']), {id('a'), id('b')});
    expect(await controls(['b', 'c'], nested: const Item(label: 'b')), anyOf(isNull, isEmpty));
    expect(await controls(['b', '']), {id('b')});
    semantics.dispose();
  });
  testWidgets('a callback inside a build reaches the parts after the frame', (tester) async {
    await tester.pumpWidget(picker(['a', 'b']));
    final handle = root(tester);
    await tester.pumpWidget(
      picker(['b', 'a'], nested: Builder(builder: (_) {
        handle.last();
        return const SizedBox.shrink();
      })),
    );
    expect(tester.takeException(), isNull);
    expect([item(tester, 'a').marks, item(tester, 'b').marks], [2, 0]);
  });
  testWidgets('a part that left refuses calls', (tester) async {
    await tester.pumpWidget(picker(['a']));
    final left = item(tester, 'a');
    await tester.pumpWidget(picker([]));
    expect(() => left.label, throwsStateError);
    root(tester).last();
    expect(log, ['order ']);
  });
  testWidgets('a part that leaves calls and repaints its root after the frame', (tester) async {
    final semantics = tester.ensureSemantics();
    final noted = <String>[];
    await tester.pumpWidget(picker(['a', 'b'], onNoted: noted.add));
    await tester.pumpWidget(picker(['b'], onNoted: noted.add));
    expect(noted, ['a']);
    await tester.pump();
    expect(find.semantics.byLabel('left a'), findsOne);
    // An observer that the same frame asked for first also runs first.
    await tester.pumpWidget(picker([], change: 1, onNoted: noted.add));
    expect(noted, ['a', 'none', 'b']);
    // A root that leaves with its parts hears nothing.
    await tester.pumpWidget(picker(['c'], change: 1, onNoted: noted.add));
    await tester.pumpWidget(const SizedBox());
    expect(noted, ['a', 'none', 'b']);
    semantics.dispose();
  });
}
`
  );
  if (!run) return;
  assert.deepEqual(run.mutant('if (_members.length < 2) ', ''), [
    'a keyed reorder keeps parts and follows the tree',
    'a root hears of each new order once',
    'one frame moves parts and changes what they watch',
    'a callback inside a build reaches the parts after the frame',
  ]);
  assert.deepEqual(run.mutant('    protoFinishFrame();\n', ''), [
    'one frame moves parts and changes what they watch',
  ]);
  assert.deepEqual(run.mutant('_shown[key] == 1', '_shown[key] != null'), [
    'a root names each controlled part while exactly one shows',
  ]);
  // Without the wait, an action in a build finds the tree half built.
  const now = files['item.dart'].replace(/(_sync\(\) \{\s+return _actions\.)runWithParts/, '$1run');
  assert.notEqual(now, files['item.dart']);
  assert.deepEqual(run.failing({ 'item.dart': now }), [
    'one frame moves parts and changes what they watch',
    'observers of one input keep their order when only the first needs parts',
    'a call from a watched input repaints the root the part is in now',
  ]);
  assert.deepEqual(run.mutant('role(parts).leave(part);', '{}'), [
    'a root hears of each new order once',
    'one frame moves parts and changes what they watch',
    'a root names each controlled part while exactly one shows',
    'a part that left refuses calls',
    'a part that leaves calls and repaints its root after the frame',
  ]);
  // Without the wait, the root repaints while the tree is locked.
  assert.deepEqual(run.mutant(' || _cleanups > 0', '', 'proto_async.dart'), [
    'a root hears of each new order once',
    'a root names each controlled part while exactly one shows',
    'a part that left refuses calls',
    'a part that leaves calls and repaints its root after the frame',
  ]);
});

const AUTHORING = `import { asAccessible, asFocusable, createAnatomyFamily, createContextKey, definePrototype } from '@proto.ui/core/authoring';`;
const family = (roles, name = 'fam') =>
  `export const FAM = createAnatomyFamily('${name}', { roles: ${roles} });`;
const ITEM = "{ root: {}, item: { states: { open: 'boolean' }, actions: { mark: ['number'] } } }";
const part = (body, declarations = family(ITEM)) => `${AUTHORING}
${declarations}
export const Probe = definePrototype({ name: 'probe', setup(def) { ${body}
  return (view) => view.el('div', {}, [view.slot()]);
} });`;
const claim = (role, name = 'FAM') => `def.anatomy.claim(${name}, { role: '${role}' });`;

test('Flutter stops at anatomy that it cannot print, at its source', () => {
  const relation = `asAccessible().relation('controls', {
    target: { kind: 'part', family: FAM, role: 'item', key: 'a' } });`;
  const role = (states) => [
    part(
      `${claim('root')} const on = def.state.define('on', { initialize: () => false });
        def.expose.action('go', def.action('go', (run) => {
        run.set(on, run.anatomy.order.partsOf(FAM, 'item').at(0).get('other')); }));`,
      family(`{ root: {}, item: { states: { other: 'boolean', ${states} } } }`)
    ),
  ];
  const tab = (more) => part(`const a = asAccessible(); a.role('tab'); ${more}`);
  for (const [source, message, at] of [
    [
      tab("def.event.on('press.commit', def.action('go', () => {}));"),
      /needs a selected state/,
      'asAccessible()',
    ],
    [
      tab("a.state('selected', def.state.define('on', { initialize: () => true }));"),
      /needs an activation/,
      'asAccessible()',
    ],
    [part(relation), /claims none here/, 'asAccessible()'],
    // Only a tab list and a tab panel do without these facts.
    [
      part(
        "asAccessible().role('group'); asAccessible().relation('labelledBy', { target: 'title' });"
      ),
      /has no labelledBy relation/,
      'asAccessible()',
    ],
    // Without a handler, a warning stops the compile.
    [
      part(
        "asAccessible().role('tablist'); asAccessible().state('orientation', def.state.define<'horizontal' | 'vertical'>('orientation', { initialize: () => 'vertical' }));"
      ),
      /flutter compiles this part without its accessible orientation/,
      'asAccessible()',
    ],
    [...role("__x: 'string', familyX: 'string'"), /Duplicate role member/, 'familyX'],
    [...role("bool: 'boolean'"), /It hides a type of its class/, 'bool'],
    [
      part(
        `${claim('root')} ${claim('root', 'OTHER')} const a = asAccessible();
        a.part(FAM, { key: 'a' }); a.part(OTHER, { key: 'b' });`,
        `${family(ITEM)} export const OTHER = createAnatomyFamily('other', { roles: ${ITEM} });`
      ),
      /one identifier/,
      'asAccessible()',
    ],
    [
      part(
        'def.context.provide(A, () => ({ on: true })); def.context.provide(B, () => ({ on: true }));',
        ['A', 'B']
          .map(
            (key) => `export const ${key} = createContextKey<{ readonly on: boolean }>('${key}');`
          )
          .join('\n')
      ),
      /Two shared declarations carry this data type/,
      "createContextKey<{ readonly on: boolean }>('A')",
    ],
  ]) {
    const file = path.join(import.meta.dirname, '__flutter_parts_probe.proto.ts');
    assert.throws(
      () => compile([['Probe', file, 'Probe']], { sources: { [file]: source } }),
      (error) => {
        assert.equal(error.name, 'ComponentIRDiagnostic', error.stack);
        assert.match(error.message, message);
        assert.equal(source.slice(error.source.start).startsWith(at), true, error.message);
        return true;
      }
    );
  }
});

test('Flutter runs onUnmounted in place when it calls a part', () => {
  const file = path.join(import.meta.dirname, '__flutter_parts_probe.proto.ts');
  const source = part(`${claim('root')}
    def.lifecycle.onUnmounted(def.action('leave', (run) => {
      const items = run.anatomy.order.partsOf(FAM, 'item');
      if (items.length > 0) items.at(0).call('mark', 1); }));`);
  const files = compile([['Probe', file, 'Probe']], { sources: { [file]: source } });
  const dart = files['probe.dart'];
  const endView = dart.slice(dart.indexOf('void _endView('));
  assert.match(endView, /protoCleanup\(\(\) => _\w+\.inPlace\(\(\) => _\w+\(\)\), errors\);/);
  assert.match(dart, /\.mark\(/);
  // The called part holds the call, even one that only writes a state that it draws.
  const called = part(`${claim('item')}
    const by = def.state.define<string>('by', { initialize: () => '' });
    def.expose.state('open', def.state.define<boolean>('open', { initialize: () => false }));
    def.expose.action('mark', def.action('mark', (run, count: number) =>
      run.set(by, count > 0 ? 'some' : 'none')));
    asAccessible().name(by);`);
  const item = compile([['Probe', file, 'Probe']], { sources: { [file]: called } })['probe.dart'];
  assert.match(item, /_mark\(double \w+\) \{\s+return _actions\.run<void>/);
});

test('names that Dart would hide still work across libraries in the SDK', (t) => {
  const file = path.join(import.meta.dirname, '__flutter_parts_probe.proto.ts');
  const source = `${AUTHORING}
${family("{ root: {}, '2nd-item': { states: { off: 'boolean' }, actions: { mark: ['number'] } } }", '3d-tabs')}
export const LEAF_FAMILY = createAnatomyFamily('leaf-of-a-family', { roles: { root: {}, leaf: { states: { shared: 'string' } } } });
export const _3D = createContextKey<{ readonly on: boolean }>('d');
export const Probe = definePrototype({ name: 'probe', setup(def) {
  ${claim('root')} ${claim('leaf', 'LEAF_FAMILY')}
  def.context.provide(_3D, () => ({ on: true }));
  const a = asAccessible();
  for (const [key, mode] of [['a', 'append'], ['b', 'replace']] as const)
    a.relation('controls', { mode, target: { kind: 'part', family: FAM, role: '2nd-item', key } });
  def.expose.state('shared', def.state.define('shared', { initialize: () => '' }));
  const on = def.state.define<{ readonly on: boolean }>('on', { initialize: () => ({ on: true }) });
  def.expose.state('on', on);
  // A field, a focus method and a type name are members too, and none may hide a name of the library.
  const tagged = def.state.define<{ readonly shared: string; readonly by: { readonly on: boolean } }>(
    'tagged', { initialize: () => ({ shared: '', by: { on: true } }) });
  def.expose.state('tagged', tagged);
  def.expose.method('shared_2', asFocusable().focusSelf);
  def.expose.state('Type', def.state.define('named', { initialize: () => '' }));
  def.expose.action('go', def.action('go', (run) => {
    run.anatomy.order.partsOf(FAM, '2nd-item').where('off', false).at(0).call('mark', 1); }));
  return (view) => view.el('div', {}, [view.slot()]);
} });
export const Listener = definePrototype({ name: 'listener', setup(def) {
  ${claim('root')}
  const seen = def.expose.event<number>('seen');
  const wait = def.state.define<number>('wait', { initialize: () => 300 });
  def.anatomy.subscribeParts(FAM, '2nd-item', (run, items) => run.emit(seen, items.length));
  const shown = def.state.define<boolean>('shown', { initialize: () => true });
  def.expose.state('shown', shown);
  def.view.presence({ present: shown, mode: 'immediate', duration: wait });
  return (view) => view.el('div', {}, [view.slot()]);
} });
// A part call is the only effect of these.
export const PressCaller = definePrototype({ name: 'press-caller', setup(def) {
  ${claim('root')}
  def.event.on('press.commit', def.action('press', (run) => {
    run.anatomy.order.partsOf(FAM, '2nd-item').at(0).call('mark', 1); }));
  return (view) => view.el('div', {}, [view.slot()]);
} });
export const CreatedCaller = definePrototype({ name: 'created-caller', setup(def) {
  ${claim('root')}
  def.lifecycle.onCreated(def.action('created', (run) => {
    run.anatomy.order.partsOf(FAM, '2nd-item').at(0).call('mark', 1); }));
  return (view) => view.el('div', {}, [view.slot()]);
} });
export const PartsCaller = definePrototype({ name: 'parts-caller', setup(def) {
  ${claim('root')}
  def.anatomy.subscribeParts(FAM, '2nd-item', (_run, items) => {
    if (items.length > 0) items.at(0).call('mark', items.length); });
  return (view) => view.el('div', {}, [view.slot()]);
} });
export const ProbeWithALongerName = definePrototype({ name: 'silent', setup(def) {
  ${claim('root')} ${claim('root', 'LEAF_FAMILY')}
  return (view) => view.el('div', {}, [view.slot()]);
} });`;
  const parts = [
    ['Probe', file, 'Probe'],
    ['ProbeWithALongerName', file, 'ProbeWithALongerName'],
    ...['Listener', 'PressCaller', 'CreatedCaller', 'PartsCaller'].map((name) => [
      name,
      file,
      name,
    ]),
  ];
  const files = compile(parts, { sources: { [file]: source } });
  assert.match(files['probe.dart'], /shared_\d\.n3dTabs/i);
  // A relation that replaces drops the one before it.
  assert.deepEqual(files['probe.dart'].match(/controlled\('.'\)/g), ["controlled('b')"]);
  project(t, 'names', files, 'void main() => testWidgets("loads", (_) async {});');
});

test('the official Tabs share one tab stop and move by arrow keys in the SDK', async (t) => {
  const warnings = [];
  const probe = path.join(import.meta.dirname, '__flutter_roving_probe.proto.ts');
  const group =
    "const roving = def.view.focusRoving({ navigation: 'arrow', orientation: 'horizontal' });";
  const slot = "return (view) => view.el('div', {}, [view.slot()]);";
  const roving = `
import { asAccessible, asFocusable, definePrototype } from '@proto.ui/core/authoring';
export const Bar = definePrototype({ name: 'bar', setup(def) {
  const props = def.props.define({ last: { type: 'boolean', default: false } });
  ${group}
  def.observe([props.last], def.action('move', () => roving.focusLast()));
  ${slot}
} });
export const Opening = definePrototype({ name: 'opening', setup(def) {
  ${group}
  def.lifecycle.onCreated(def.action('open', () => roving.focusFirst()));
  ${slot}
} });
export const Pressing = definePrototype({ name: 'pressing', setup(def) {
  ${group}
  def.event.on('press.commit', def.action('press', () => roving.focusLast()));
  ${slot}
} });
export const Entry = definePrototype({ name: 'entry', setup(def) {
  const props = def.props.define({ label: { type: 'string', default: '' }, selected: { type: 'boolean', default: false } });
  const focus = asFocusable();
  focus.roving({ selected: props.selected });
  def.expose.state('label', props.label);
  def.expose.state('focused', focus.focused);
  ${slot}
} });
export const Region = definePrototype({ name: 'region', setup(def) {
  asAccessible().role('tabpanel');
  def.view.focusEntry({ strategy: 'descendant-first', fallback: 'self' });
  ${slot}
} });
`;
  const run = project(
    t,
    'tabs',
    compile(
      [
        ['TabsRoot', official('base/tabs/root')],
        ['TabsList', official('base/tabs/list')],
        ['TabsTrigger', official('base/tabs/trigger')],
        ['TabsContent', official('base/tabs/content')],
        ...['Bar', 'Opening', 'Pressing', 'Entry', 'Region'].map((name) => [name, probe, name]),
      ],
      { sources: { [probe]: roving }, onWarning: (warning) => warnings.push(warning) }
    ),
    `
void main() {
  late FocusNode before;
  late FocusNode inside;
  setUp(() {
    before = FocusNode();
    inside = FocusNode();
  });
  tearDown(() {
    before.dispose();
    inside.dispose();
  });

  Widget same(Widget child) => child;
  Widget tabs({
    bool loop = false,
    bool button = false,
    String orientation = 'horizontal',
    Widget Function(Widget)? around,
  }) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => Column(
      children: [
        Focus(focusNode: before, child: const Text('before')),
        TabsRoot(
          defaultValue: 'b',
          orientation: orientation,
          child: Column(
            children: [
              (around ?? same)(TabsList(
                loop: loop,
                a11yLabel: 'Views',
                child: Row(
                  children: [
                    for (final value in ['a', 'b', 'c', 'd'])
                      TabsTrigger(
                        value: value,
                        disabled: value == 'c',
                        child: Text('tab $value'),
                      ),
                  ],
                ),
              )),
              for (final value in ['a', 'b', 'd'])
                TabsContent(
                  value: value,
                  child: button
                      ? Focus(focusNode: inside, child: Text('panel $value'))
                      : Text('panel $value'),
                ),
            ],
          ),
        ),
      ],
    ),
  );
  TabsTriggerHandle tab(WidgetTester tester, String value) => tester
      .stateList<TabsTriggerState>(find.byType(TabsTrigger))
      .map((state) => state.handle)
      .firstWhere((handle) => handle.value == value);
  Future<void> start(WidgetTester tester, Widget app) async {
    await tester.pumpWidget(app);
    await tester.pumpAndSettle();
    before.requestFocus();
    await tester.pump();
  }
  Future<void> press(WidgetTester tester, LogicalKeyboardKey key) async {
    await tester.sendKeyEvent(key);
    await tester.pumpAndSettle();
  }
  String focused(WidgetTester tester) => ['a', 'b', 'c', 'd']
      .where((value) => tab(tester, value).focused)
      .join();

  testWidgets('Tab enters at the active tab and leaves to the panel', (tester) async {
    await start(tester, tabs());
    await press(tester, LogicalKeyboardKey.tab);
    expect(focused(tester), 'b');
    await press(tester, LogicalKeyboardKey.tab);
    expect(focused(tester), '');
    final panel = FocusManager.instance.primaryFocus!.context!;
    expect(panel.findAncestorWidgetOfExactType<TabsContent>()?.value, 'b');
  });
  testWidgets('a panel is no tab stop while it holds one', (tester) async {
    await start(tester, tabs(button: true));
    await press(tester, LogicalKeyboardKey.tab);
    await press(tester, LogicalKeyboardKey.tab);
    expect(inside.hasPrimaryFocus, isTrue);
  });
  testWidgets('arrow keys skip a disabled tab and stop at the ends', (tester) async {
    await start(tester, tabs());
    await press(tester, LogicalKeyboardKey.tab);
    await press(tester, LogicalKeyboardKey.arrowRight);
    expect(focused(tester), 'd');
    expect(find.text('panel d'), findsOneWidget);
    await press(tester, LogicalKeyboardKey.arrowRight);
    expect(focused(tester), 'd');
    await press(tester, LogicalKeyboardKey.home);
    expect(focused(tester), 'a');
    await press(tester, LogicalKeyboardKey.end);
    expect(focused(tester), 'd');
    await press(tester, LogicalKeyboardKey.arrowLeft);
    expect(focused(tester), 'b');
  });
  testWidgets('arrow keys follow the orientation of the root', (tester) async {
    await start(tester, tabs(orientation: 'vertical'));
    await press(tester, LogicalKeyboardKey.tab);
    await press(tester, LogicalKeyboardKey.arrowDown);
    expect(focused(tester), 'd');
    await press(tester, LogicalKeyboardKey.arrowUp);
    expect(focused(tester), 'b');
  });
  testWidgets('a looping list wraps around', (tester) async {
    await start(tester, tabs(loop: true));
    tester.state<TabsListState>(find.byType(TabsList)).handle.focusLast();
    await tester.pumpAndSettle();
    expect(focused(tester), 'd');
    await press(tester, LogicalKeyboardKey.arrowRight);
    expect(focused(tester), 'a');
    await press(tester, LogicalKeyboardKey.arrowLeft);
    expect(focused(tester), 'd');
  });
  testWidgets('an excluded list has no tab stop', (tester) async {
    await start(tester, tabs(around: (list) => ExcludeFocusTraversal(child: list)));
    await press(tester, LogicalKeyboardKey.tab);
    expect(FocusManager.instance.primaryFocus!.context!.findAncestorWidgetOfExactType<TabsContent>(), isNotNull);
  });
  testWidgets('an arrow key scrolls the tab into view', (tester) async {
    final scroll = ScrollController();
    addTearDown(scroll.dispose);
    await start(tester, tabs(around: (list) => SizedBox(
      width: 150,
      child: SingleChildScrollView(controller: scroll, scrollDirection: Axis.horizontal, child: list),
    )));
    await press(tester, LogicalKeyboardKey.tab);
    await press(tester, LogicalKeyboardKey.end);
    expect(scroll.offset, scroll.position.maxScrollExtent);
    await press(tester, LogicalKeyboardKey.home);
    expect(scroll.offset, 0);
  });
  Widget entries(Widget Function(Widget) group) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => Column(
      children: [
        Focus(focusNode: before, child: const Text('before')),
        group(Row(children: [for (final label in ['a', 'b', 'c']) Entry(label: label, child: Text(label))])),
      ],
    ),
  );
  String entered(WidgetTester tester) => tester
      .stateList<EntryState>(find.byType(Entry))
      .where((state) => state.handle.focused)
      .map((state) => state.handle.label)
      .join();
  testWidgets('a group returns to the item it was left at', (tester) async {
    await start(tester, entries((child) => Bar(child: child)));
    await press(tester, LogicalKeyboardKey.tab);
    expect(entered(tester), 'a');
    await press(tester, LogicalKeyboardKey.arrowRight);
    before.requestFocus();
    await tester.pumpAndSettle();
    await press(tester, LogicalKeyboardKey.tab);
    expect(entered(tester), 'b');
  });
  testWidgets('an observer and a created hook move the focus', (tester) async {
    await tester.pumpWidget(entries((child) => Opening(child: child)));
    await tester.pumpAndSettle();
    expect(entered(tester), 'a');
    await tester.pumpWidget(entries((child) => Bar(child: child)));
    await tester.pumpAndSettle();
    await tester.pumpWidget(entries((child) => Bar(last: true, child: child)));
    await tester.pumpAndSettle();
    expect(entered(tester), 'c');
  });
  testWidgets('a focus entry shares the node of its role', (tester) async {
    final semantics = tester.ensureSemantics();
    await start(tester, entries((child) => const Region(child: Text('panel'))));
    final panel = find.semantics.byPredicate((node) => node.role == SemanticsRole.tabPanel);
    expect(panel.evaluate().single.getSemanticsData().hasAction(SemanticsAction.focus), isTrue);
    semantics.dispose();
  });
  testWidgets('a tab bar holds one named node for each tab', (tester) async {
    final semantics = tester.ensureSemantics();
    await start(tester, tabs());
    final bar = tester.getSemantics(find.bySemanticsLabel('Views'));
    expect(bar.getSemanticsData().role, SemanticsRole.tabBar);
    final tabs_ = <SemanticsData>[];
    bar.visitChildren((node) {
      tabs_.add(node.getSemanticsData());
      return true;
    });
    expect([for (final data in tabs_) data.label], ['tab a', 'tab b', 'tab c', 'tab d']);
    expect(tabs_.map((data) => data.role).toSet(), {SemanticsRole.tab});
    final panel = find.semantics.byPredicate((node) => node.role == SemanticsRole.tabPanel);
    expect(tabs_[1].controlsNodes, {panel.evaluate().single.identifier});
    semantics.dispose();
  });
}
`
  );
  assert.deepEqual(
    warnings.map(({ code, category, source, message }) => [
      code,
      category,
      path.basename(source.file),
      message.replace(/^\S+ /, ''),
    ]),
    [
      ['list', 'orientation', 'property'],
      ['content', 'labelledBy', 'relation'],
    ].map(([part, fact, kind]) => [
      'host-unexpressed',
      'host-limit',
      `${part}.proto.ts`,
      `flutter compiles this part without its accessible ${fact}. Flutter Semantics has no ${fact} ${kind}.`,
    ])
  );
  if (!run) return;
  assert.deepEqual(run.mutant('_group != null && _group!._stop != this', 'false'), [
    'Tab enters at the active tab and leaves to the panel',
    'a panel is no tab stop while it holds one',
    'arrow keys skip a disabled tab and stop at the ends',
    'arrow keys follow the orientation of the root',
    'a group returns to the item it was left at',
  ]);
  assert.deepEqual(run.mutant("orientation?.call() ?? 'both'", "'horizontal'"), [
    'arrow keys follow the orientation of the root',
  ]);
  assert.deepEqual(run.mutant('!hasPrimaryFocus && traversalDescendants.isNotEmpty', 'false'), [
    'a panel is no tab stop while it holds one',
  ]);
  for (const from of [
    'if (_last != null) return _last;',
    'if (hasFocus && canRequestFocus) _group?._last = this;',
  ])
    assert.deepEqual(run.mutant(from, ''), ['a group returns to the item it was left at']);
  assert.deepEqual(run.mutant('super.skipTraversal || skipped', 'skipped'), [
    'an excluded list has no tab stop',
  ]);
  assert.deepEqual(
    run.mutant('Scrollable.ensureVisible(item.context!, alignmentPolicy: edge);', ''),
    ['an arrow key scrolls the tab into view']
  );
  assert.deepEqual(run.mutant('loop?.call() ?? false', 'false'), ['a looping list wraps around']);
});

test('official Chips and Virtual List Content expose list semantics in the SDK', (t) => {
  const files = compile(
    Object.entries({
      Base: 'base',
      Brutalist: 'brutalist',
      Duostrap: 'duostrap',
      LiquidGlass: 'liquid-glass',
      Shadcn: 'shadcn',
    }).flatMap(([name, library]) => [
      [`${name}Chips`, official(`${library}/combobox/chips`)],
      [`${name}Content`, official(`${library}/virtual-list/content`)],
    ])
  );
  project(
    t,
    'lists',
    files,
    `
void main() {
  Widget app(Widget child) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => child,
  );

  testWidgets('chips announce their explicit name or their owning combobox name', (tester) async {
    final semantics = tester.ensureSemantics();
    final choices = ComboboxContextData1(
      active: '', activeToken: '', activeValue: '', completionMode: '', completionTarget: '',
      disabled: false, displayQuery: '', id: 'places', label: 'Places', multiple: true,
      open: false, query: '', readOnly: false, value: '', values: ['Oslo', 'Tokyo'],
      visible: [], visibleGroups: [],
    );
    for (final name in ['', 'Cities']) {
      await tester.pumpWidget(app(comboboxContext.provideValue(
        value: choices,
        child: BaseChips(a11yLabel: name, child: const SizedBox.square(dimension: 32)),
      )));
      final node = tester.getSemantics(find.byType(BaseChips)).getSemanticsData();
      expect(node.role, SemanticsRole.list);
      expect(node.label, name.isEmpty ? 'Places' : name);
      expect(tester.state<BaseChipsState>(find.byType(BaseChips)).handle.count, 2);
    }
    semantics.dispose();
  });

  testWidgets('virtual list content retains its slotted item and list role', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(app(const BaseContent(child: Text('Oslo'))));
    final node = tester.getSemantics(find.text('Oslo')).getSemanticsData();
    expect(node.role, SemanticsRole.list);
    expect(node.label, 'Oslo');
    semantics.dispose();
  });
}
`
  );
});

test('the official Tree finds items by letter and tells what Semantics can say in the SDK', (t) => {
  const warnings = [];
  const run = project(
    t,
    'tree',
    compile(
      [
        ['TreeRoot', official('base/tree/root')],
        ['TreeItem', official('base/tree/item')],
        ['SliderRoot', official('base/slider/root')],
        ['SliderThumb', official('base/slider/thumb')],
      ],
      { onWarning: (warning) => warnings.push(warning.message) }
    ),
    `
void main() {
  final before = FocusNode();
  Widget app(Widget child) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => child,
  );
  Widget tree(List<(String, String, String)> items) => app(TreeRoot(
    a11yLabel: 'Places',
    child: Column(
      children: [
        Focus(focusNode: before, child: const SizedBox.shrink()),
        for (final (key, parent, text) in items)
          TreeItem(
            key: ValueKey(key), nodeKey: key, parentKey: parent, textValue: text,
            child: SizedBox(width: 90, height: 20, child: Text(text)),
          ),
      ],
    ),
  ));
  bool focused(WidgetTester tester, String key) =>
      tester.state<TreeItemState>(find.byKey(ValueKey(key))).handle.focused;
  const cities = [
    ('oslo', '', 'Oslo'), ('aarhus', '', 'Århus'), ('malmo', '', 'Malmö'), ('arendal', '', 'Arendal'),
  ];

  testWidgets('a letter finds the next item without accents and goes around', (tester) async {
    await tester.pumpWidget(tree(cities));
    await tester.pumpAndSettle();
    before.requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pump();
    expect(focused(tester, 'oslo'), isTrue);
    for (final (key, item) in [
      (LogicalKeyboardKey.keyA, 'aarhus'),
      (LogicalKeyboardKey.keyA, 'arendal'),
      (LogicalKeyboardKey.keyA, 'aarhus'),
      (LogicalKeyboardKey.keyM, 'malmo'),
      (LogicalKeyboardKey.keyZ, 'malmo'),
      (LogicalKeyboardKey.home, 'oslo'),
    ]) {
      await tester.sendKeyEvent(key);
      await tester.pump();
      expect(focused(tester, item), isTrue, reason: item);
    }
  });

  testWidgets('an invalid tree says so', (tester) async {
    final semantics = tester.ensureSemantics();
    Future<SemanticsValidationResult> result(List<(String, String, String)> items) async {
      await tester.pumpWidget(tree(items));
      await tester.pump();
      final node = tester.getSemantics(find.bySemanticsLabel(RegExp('Places'))).getSemanticsData();
      return node.validationResult;
    }
    expect(await result(cities), SemanticsValidationResult.none);
    expect(await result([('a', 'b', 'A'), ('b', 'a', 'B')]), SemanticsValidationResult.invalid);
    semantics.dispose();
  });

  testWidgets('a slider thumb is a slider', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(app(const SliderRoot(child: SliderThumb())));
    final node = tester.getSemantics(find.byType(SliderThumb)).getSemanticsData();
    expect(node.flagsCollection.isSlider, isTrue);
    expect((node.minValue, node.maxValue), ('0', '100'));
    semantics.dispose();
  });

  test('every character folds as it does in JavaScript', () {
    final expected = jsonDecode(File('test/fold.json').readAsStringSync()) as List<Object?>;
    final different = <String>[];
    var at = 0;
    for (var code = 0; code <= 0x10ffff; code++) {
      if (code >= 0xd800 && code < 0xe000) continue;
      final folded = protoFoldText(String.fromCharCode(code));
      if (folded != expected[at++]) different.add(code.toRadixString(16));
    }
    expect(different, isEmpty);
    expect(protoFoldText('ÅNGSTRÖM ﬁ 한'), 'angstrom fi ${'한'.normalize('NFKD')}');
  });
}
`,
    { 'fold.json': JSON.stringify(foldedCharacters()) },
    [
      "import 'dart:convert';",
      "import 'dart:io';",
      "import 'package:ledger_probe/proto_text.dart';",
    ]
  );
  assert.deepEqual(warnings.map((text) => text.match(/without its accessible (.*?)\./)[1]).sort(), [
    'labelledBy',
    'level',
    'orientation',
    'posInSet',
    'setSize',
    'tree role',
    'treeitem role',
  ]);
  if (!run) return;
  const [letter] = run.failing({
    'proto_text.dart': readFileSync(
      new URL('../support/flutter/proto_text.dart', import.meta.url),
      'utf8'
    ).replace(': _folded[code] ??', ':'),
  });
  assert.equal(letter, 'a letter finds the next item without accents and goes around');
});

/** What `text.fold` gives in JavaScript for every character. */
function foldedCharacters() {
  const all = [];
  for (let code = 0; code <= 0x10ffff; code++)
    if (code < 0xd800 || code >= 0xe000) all.push(text.fold(String.fromCodePoint(code)));
  return all;
}

test('a part that takes no part in the tab order can still hold the focus', (t) => {
  const probe = path.join(import.meta.dirname, '__flutter_stop_probe.proto.ts');
  project(
    t,
    'stop',
    compile([['Stop', probe, 'Stop']], {
      sources: {
        [probe]: `import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
export const Stop = definePrototype({ name: 'stop', setup(def) {
  const props = def.props.define({
    label: { type: 'string', default: '' },
    active: { type: 'boolean', default: false },
    disabled: { type: 'boolean', default: false },
  });
  const focus = asFocusable();
  focus.configure({ disabled: props.disabled, participates: props.active });
  def.expose.method('focusSelf', focus.focusSelf);
  def.expose.state('focused', focus.focused);
  def.expose.state('label', props.label);
  return (view) => view.el('div', {}, [view.slot()]);
} });
`,
      },
    }),
    `
void main() {
  testWidgets('Tab reaches the active part alone', (tester) async {
    final before = FocusNode();
    addTearDown(before.dispose);
    Widget app(String active) => WidgetsApp(
      color: const Color(0xFF000000),
      builder: (_, __) => Column(children: [
        Focus(focusNode: before, child: const Text('before')),
        for (final label in ['a', 'b', 'c'])
          Stop(label: label, active: label == active, child: Text(label)),
      ]),
    );
    StopHandle at(String label) => tester
        .stateList<StopState>(find.byType(Stop))
        .map((state) => state.handle)
        .firstWhere((handle) => handle.label == label);
    await tester.pumpWidget(app('b'));
    before.requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pumpAndSettle();
    expect(at('b').focused, isTrue);
    at('a').focusSelf();
    await tester.pumpAndSettle();
    expect(at('a').focused, isTrue);
    await tester.pumpWidget(app('c'));
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pumpAndSettle();
    expect(at('c').focused, isTrue);
  });
}
`
  );
});

test('the official Radio Group asks its root before a choice changes in the SDK', async (t) => {
  const warnings = [];
  const run = project(
    t,
    'radio',
    compile(
      [
        ['Radios', official('base/radio-group/root')],
        ['RadioItem', official('base/radio-group/item')],
      ],
      { onWarning: ({ message }) => warnings.push(message) }
    ),
    `
void main() {
  late FocusNode before;
  late List<String> log;
  late bool shown;
  setUp(() {
    before = FocusNode();
    log = [];
    shown = true;
  });
  tearDown(() => before.dispose());

  Widget radios({String? value, bool readOnly = false, void Function()? onChange}) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => Column(
      children: [
        Focus(focusNode: before, child: const Text('before')),
        Radios(
          value: value,
          defaultValue: 'a',
          readOnly: readOnly,
          a11yLabel: 'Size',
          onValueChange: (change) {
            log.add('change \${change.value}');
            onChange?.call();
          },
          child: Column(
            children: [
              for (final each in shown ? ['a', 'b', 'c', 'd'] : ['a'])
                RadioItem(
                  value: each,
                  disabled: each == 'c',
                  onSelect: (choice) => log.add('select \${choice.value}'),
                  child: Text('radio $each'),
                ),
            ],
          ),
        ),
      ],
    ),
  );
  String checked(WidgetTester tester) => tester
      .stateList<RadioItemState>(find.byType(RadioItem))
      .where((state) => state.handle.checked)
      .map((state) => state.widget.value)
      .join();
  Future<void> press(WidgetTester tester, LogicalKeyboardKey key) async {
    await tester.sendKeyEvent(key);
    await tester.pumpAndSettle();
  }

  testWidgets('a press selects, and the item hears that the root accepted it', (tester) async {
    await tester.pumpWidget(radios());
    await tester.pumpAndSettle();
    expect(checked(tester), 'a');
    await tester.tap(find.text('radio b'));
    await tester.pumpAndSettle();
    expect(checked(tester), 'b');
    expect(log, ['change b', 'select b']);
    await tester.tap(find.text('radio b'));
    await tester.tap(find.text('radio c'));
    await tester.pumpAndSettle();
    expect(checked(tester), 'b');
    expect(log, ['change b', 'select b']);
  });
  testWidgets('a root that refuses gives the item nothing to report', (tester) async {
    await tester.pumpWidget(radios(readOnly: true));
    await tester.pumpAndSettle();
    await tester.tap(find.text('radio b'));
    await tester.pumpAndSettle();
    expect(checked(tester), 'a');
    expect(log, isEmpty);
  });
  testWidgets('an owner keeps its value', (tester) async {
    await tester.pumpWidget(radios(value: 'a'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('radio b'));
    await tester.pumpAndSettle();
    expect(checked(tester), 'a');
    expect(log, ['change b', 'select b']);
  });
  testWidgets('arrow keys move the choice past a disabled item', (tester) async {
    await tester.pumpWidget(radios());
    await tester.pumpAndSettle();
    before.requestFocus();
    await tester.pump();
    await press(tester, LogicalKeyboardKey.tab);
    expect(log, isEmpty);
    await press(tester, LogicalKeyboardKey.arrowDown);
    await press(tester, LogicalKeyboardKey.arrowDown);
    expect(checked(tester), 'd');
    expect(log, ['change b', 'select b', 'change d', 'select d']);
  });
  testWidgets('a caller moves the focus, with a request or without, and no choice changes', (tester) async {
    await tester.pumpWidget(radios());
    final items = tester.stateList<RadioItemState>(find.byType(RadioItem)).toList();
    before.requestFocus();
    await tester.pump();
    items[1].handle.focusSelf(const RadioItemData8(reason: 'programmatic', preventScroll: true));
    await tester.pump();
    expect(items[1].handle.focused, isTrue);
    items[0].handle.focusSelf();
    await tester.pump();
    expect(items[0].handle.focused, isTrue);
    items[2].handle.focusSelf();
    await tester.pump();
    expect(items[0].handle.focused, isTrue);
    expect(log, isEmpty);
  });

  testWidgets('the semantics tree has one group with its choices', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(radios());
    await tester.pumpAndSettle();
    expect(
      tester.getSemantics(find.byType(RadioItem).first),
      isSemantics(
        label: 'radio a',
        isChecked: true,
        hasCheckedState: true,
        isInMutuallyExclusiveGroup: true,
        isEnabled: true,
        hasEnabledState: true,
      ),
    );
    final group = tester.getSemantics(find.byType(Radios)).getSemanticsData();
    expect(group.role, SemanticsRole.radioGroup);
    expect(group.label, 'Size');
    semantics.dispose();
  });

  final parts = ProtoParts<Object>();
  final self = Object();
  final part = Object();
  final actions = ProtoActionDispatcher(() => true);
  void ask(ProtoActionDispatch<bool> Function() answer) => protoRequest<Object, bool>(
    self,
    part,
    (_) => answer(),
    ok: (value) => log.add('ok $value'),
    invalid: () => log.add('invalid'),
    cancelled: () => log.add('cancelled'),
  );
  testWidgets('a part that is gone, or goes, says so; an asker that left hears nothing', (tester) async {
    await tester.pumpWidget(const SizedBox());
    final at = tester.element(find.byType(SizedBox));
    parts.join(at, self);
    ask(() => actions.run(() => true));
    expect(log, isEmpty);
    await tester.pump();
    expect(log, ['invalid']);
    parts.join(at, part);
    ask(() => actions.run(() => true));
    expect(log, ['invalid']);
    await tester.pump();
    expect(log, ['invalid', 'ok true']);
    ask(() => actions.run(() => true));
    parts.leave(part);
    await tester.pump();
    expect(log, ['invalid', 'ok true', 'cancelled']);
    parts.join(at, part);
    ask(() => actions.run(() => true));
    parts.leave(self);
    await tester.pump();
    expect(log, ['invalid', 'ok true', 'cancelled']);
  });
}
`,
    {},
    ["import 'dart:ui' show SemanticsRole;", "import 'package:ledger_probe/proto_support.dart';"]
  );
  assert.deepEqual(
    warnings.map((text) => /without its (.*?)\./.exec(text)[1]),
    ['focusSelf preventScroll']
  );
  if (!run) return;
  const answers = 'a part that is gone, or goes, says so; an asker that left hears nothing';
  assert.deepEqual(run.mutant('completed when _isMounted(part):', 'completed:'), [answers]);
  assert.deepEqual(
    run.mutant('    if (!_isMounted(self)) return;\n    final errors', '    final errors'),
    [answers]
  );
});

test('a label and a target of one family pair in the SDK', (t) => {
  const file = path.join(import.meta.dirname, '__flutter_captions_probe.proto.ts');
  const source = path.join(import.meta.dirname, 'fixtures/authoring-parts/captions.proto.ts.txt');
  const run = project(
    t,
    'pair',
    compile(
      [
        ['FrameRoot', file, 'Frame'],
        ['Caption', file, 'Caption'],
        ['Entry', file, 'Entry'],
      ],
      { sources: { [file]: readFileSync(source, 'utf8') }, onWarning: () => {} }
    ),
    `
void main() {
  Widget text(String text) => Text(text, textDirection: TextDirection.ltr);
  Future<List<double>> press(WidgetTester tester, List<Widget> children, String label) async {
    await tester.pumpWidget(WidgetsApp(
      color: const Color(0xFF000000),
      builder: (_, __) => Column(children: children),
    ));
    await tester.tap(find.text(label));
    await tester.pump();
    return tester.stateList<EntryState>(find.byType(Entry)).map((state) => state.handle.calls).toList();
  }

  testWidgets('a press on the label runs the target of its own root', (tester) async {
    Widget field(String label) => FrameRoot(
      child: Column(children: [Caption(child: text(label)), const Entry()]),
    );
    expect(await press(tester, [field('one'), field('two')], 'two'), [0.0, 1.0]);
    final entries = tester.stateList<EntryState>(find.byType(Entry)).toList();
    expect(entries[1].handle.focused, isTrue);
  });

  testWidgets('a second target, a label that is off and a label without a root run nothing', (tester) async {
    Widget field(Widget label, int targets) => FrameRoot(
      child: Column(children: [label, for (var i = 0; i < targets; i++) const Entry()]),
    );
    expect(await press(tester, [field(Caption(child: text('two')), 2)], 'two'), [0.0, 0.0]);
    expect(await press(tester, [field(Caption(active: false, child: text('off')), 1)], 'off'), [0.0]);
    expect(await press(tester, [Caption(child: text('alone')), field(const SizedBox(), 1)], 'alone'), [0.0]);
  });
}
`
  );
  if (!run) return;
  assert.deepEqual(
    run.mutant('[(label, target)] ??= ControlLabelRef()', '[(label, target)] = ControlLabelRef()'),
    ['a press on the label runs the target of its own root']
  );
});

test('Flutter native mixed Table role ordering uses one actual Element traversal', (t) => {
  const env = sdk(t);
  if (!env) return;
  const testFile = 'test/mixed_table_order_test.dart';
  writeFileSync(
    path.join(env.dir, testFile),
    `
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/proto_support.dart';

final class Header {
  Header(this.label);
  final String label;
}

final class Cell {
  Cell(this.label);
  final String label;
}

final class Member<T extends Object> extends StatefulWidget {
  const Member({super.key, required this.parts, required this.part});
  final ProtoParts<T> parts;
  final T part;

  @override
  State<Member<T>> createState() => _MemberState<T>();
}

final class _MemberState<T extends Object> extends State<Member<T>> {
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    widget.parts.join(context, widget.part);
  }

  @override
  void didUpdateWidget(covariant Member<T> oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(widget.parts, oldWidget.parts) ||
        !identical(widget.part, oldWidget.part)) {
      oldWidget.parts.leave(oldWidget.part);
      widget.parts.join(context, widget.part);
    }
  }

  @override
  void dispose() {
    widget.parts.leave(widget.part);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => const SizedBox(width: 10, height: 10);
}

typedef Projection = ({String label, String id, bool isHeader});

void main() {
  testWidgets('mixed role order follows keyed sibling moves, not role order', (tester) async {
    final headers = ProtoParts<Header>();
    final cells = ProtoParts<Cell>();
    final unrelatedHeaders = ProtoParts<Header>();
    final unrelatedCells = ProtoParts<Cell>();
    final h1 = Header('A');
    final h2 = Header('B');
    final c1 = Cell('C');
    final c2 = Cell('D');
    final c3 = Cell('E');
    final outside = Header('outside');
    final outsideCell = Cell('other');
    Widget header(Header part) =>
        Member(key: ValueKey(part.label), parts: headers, part: part);
    Widget cell(Cell part) =>
        Member(key: ValueKey(part.label), parts: cells, part: part);
    Widget app(List<Widget> first, List<Widget> second) => Directionality(
      textDirection: TextDirection.ltr,
      child: Column(children: [
        Row(children: first),
        Row(children: second),
        Row(children: [
          Member(parts: unrelatedHeaders, part: outside),
          Member(parts: unrelatedCells, part: outsideCell),
        ]),
      ]),
    );
    final projected = <String>[];
    List<Projection> mixed() {
      projected.clear();
      return headers.orderedTogether<Cell, Projection>(
        cells,
        (header) {
          projected.add(header.label);
          return (label: header.label, id: headers.idOfSelf(header), isHeader: true);
        },
        (cell) {
          projected.add(cell.label);
          return (label: cell.label, id: cells.idOfSelf(cell), isHeader: false);
        },
      );
    }
    List<String> labels(List<Projection> parts) =>
        parts.map((part) => part.label).toList();

    await tester.pumpWidget(app([header(h1), cell(c1), header(h2), cell(c2)], [cell(c3)]));
    final initial = mixed();
    expect(labels(initial), ['A', 'C', 'B', 'D', 'E']);
    expect(projected, labels(initial));
    expect(initial.map((part) => part.isHeader), [true, false, true, false, false]);
    expect(initial.map((part) => part.id).toSet(), hasLength(5));
    expect(initial.every((part) => part.id.isNotEmpty), isTrue);
    expect(headers.ordered, [h1, h2]);
    expect(cells.ordered, [c1, c2, c3]);
    expect(unrelatedHeaders.ordered, [outside]);
    expect(unrelatedCells.ordered, [outsideCell]);

    final previousIds = {for (final part in initial) part.label: part.id};
    await tester.pumpWidget(app([cell(c2), header(h2), cell(c1), header(h1)], [cell(c3)]));
    final reordered = mixed();
    expect(labels(reordered), ['D', 'B', 'C', 'A', 'E']);
    expect(projected, labels(reordered));
    expect(headers.ordered, [h2, h1]);
    expect(cells.ordered, [c2, c1, c3]);
    expect({for (final part in reordered) part.label: part.id}, previousIds);

    final replacement = Header('F');
    await tester.pumpWidget(app([cell(c2), header(replacement), cell(c1)], []));
    final replaced = mixed();
    expect(labels(replaced), ['D', 'F', 'C']);
    expect(previousIds.values, isNot(contains(headers.idOfSelf(replacement))));
    expect(headers.idOfSelf(h1), isEmpty);
    expect(headers.idOfSelf(h2), isEmpty);
    expect(cells.idOfSelf(c3), isEmpty);
    expect(labels(initial), ['A', 'C', 'B', 'D', 'E']);

    await tester.pumpWidget(app([cell(c1)], []));
    expect(labels(mixed()), ['C']);
    await tester.pumpWidget(app([], []));
    expect(mixed(), isEmpty);
    expect(headers.ordered, isEmpty);
    expect(cells.ordered, isEmpty);
    expect(unrelatedHeaders.ordered, [outside]);
    expect(unrelatedCells.ordered, [outsideCell]);
    expect(tester.takeException(), isNull);
  });

  testWidgets('mixed role order refuses an ambiguous shared Element', (tester) async {
    final headers = ProtoParts<Header>();
    final cells = ProtoParts<Cell>();
    final header = Header('A');
    final cell = Cell('B');
    const key = ValueKey('shared');
    await tester.pumpWidget(const Directionality(
      textDirection: TextDirection.ltr,
      child: SizedBox(key: key),
    ));
    final at = tester.element(find.byKey(key));
    headers.join(at, header);
    cells.join(at, cell);
    expect(
      () => headers.orderedTogether(cells, (part) => part.label, (part) => part.label),
      throwsStateError,
    );
    expect(
      () => headers.orderedTogether(headers, (part) => part.label, (part) => part.label),
      throwsArgumentError,
    );
    headers.leave(header);
    cells.leave(cell);
  });
}
`
  );
  env.ok(env.dart, ['analyze', '--fatal-infos', 'lib/proto_support.dart', testFile]);
  const result = env.run(flutter, ['--suppress-analytics', 'test', '-r', 'expanded', testFile]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  t.diagnostic(result.stdout.trim().split('\n').at(-1));
});
