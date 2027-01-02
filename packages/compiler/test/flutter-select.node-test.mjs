/** A whole Select on Flutter: its content opens beside the trigger, or says why it cannot. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

const PARTS = ['root', 'trigger', 'value', 'content', 'surface', 'viewport', 'item', 'item-text'];

test('the content of a Select opens, leaves and answers for its place on Flutter', async (t) => {
  const pascal = (id) => id.replace(/(^|-)(.)/g, (_, dash, letter) => letter.toUpperCase());
  const warnings = [];
  const files = compile(
    PARTS.map((id) => [`Select${pascal(id)}`, official(`base/select/${id}`)]),
    { onWarning: (warning) => warnings.push(warning.message) }
  );
  assert.equal(warnings.filter((message) => /its target alignment/.test(message)).length, 1);
  assert.ok(!warnings.some((message) => message.includes('without its accessible id')));
  assert.match(files['selectcontent.dart'], /identifier: /);
  const run = project(
    t,
    'select',
    files,
    `
void main() {
  final root = GlobalKey<SelectRootState>(), content = GlobalKey<SelectContentState>();
  final rows = {for (final name in ['a', 'b']) name: GlobalKey<SelectItemState>()};
  Future<void> show(WidgetTester tester, String position, {double time = 0}) => tester.pumpWidget(
        WidgetsApp(
          color: const Color(0xFF000000),
          builder: (_, __) => Overlay(
            initialEntries: [
              OverlayEntry(
                builder: (_) => SelectRoot(
                  key: root,
                  defaultValue: 'b',
                  child: Stack(
                    children: [
                      const Positioned(
                        left: 100,
                        top: 50,
                        child: SelectTrigger(
                          child: SizedBox(width: 80, height: 30, child: SelectValue()),
                        ),
                      ),
                      SelectContent(
                        key: content,
                        position: position,
                        enterDuration: time,
                        leaveDuration: time,
                        child: SelectSurface(
                          child: SelectViewport(
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                for (final MapEntry(key: name, value: key) in rows.entries)
                                  SelectItem(
                                    key: key,
                                    value: name,
                                    child: SizedBox(
                                      width: 80,
                                      height: 20,
                                      child: SelectItemText(child: Text(name, key: Key(name))),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      );
  Future<void> settle(WidgetTester tester) async {
    for (var frame = 0; frame < 6; frame++) {
      await tester.pump(const Duration(milliseconds: 1));
    }
  }
  Future<void> open(WidgetTester tester) async {
    await tester.tapAt(const Offset(120, 60));
    await settle(tester);
  }
  (String, String, String) state() {
    final shown = content.currentState!.handle;
    return (shown.placedBy, shown.transitionState, shown.alignmentDiagnostic);
  }
  List<bool> focused() => [for (final row in rows.values) row.currentState!.handle.focused];

  // \`auto\` asks for an alignment first, and takes the place beside the trigger instead.
  for (final position in ['popper', 'auto']) {
    testWidgets('$position opens beside the trigger with the focus on the value', (tester) async {
      await show(tester, position);
      expect(find.byKey(const Key('a')), findsNothing);
      await open(tester);
      expect(state(), ('popper', 'entered', ''));
      expect(find.bySemanticsIdentifier('\${root.currentState!.handle.rootId}-content'), findsOneWidget);
      expect(tester.getTopLeft(find.byType(SelectSurface)), const Offset(100, 84));
      expect(focused(), [false, true]);
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
      await settle(tester);
      expect(focused(), [true, false]);
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await settle(tester);
      expect(root.currentState!.handle.value, 'a');
      expect(state().$2, 'closed');
      expect(find.byKey(const Key('a')), findsNothing);
    });
  }

  testWidgets('an alignment that Flutter lacks is reported and shows nothing', (tester) async {
    await show(tester, 'item-aligned');
    await open(tester);
    expect(state(), ('item-aligned', 'closed', 'select.geometry.unsupported-host'));
    expect(find.byKey(const Key('a')), findsNothing);
  });

  testWidgets('an action leads the content through its phases', (tester) async {
    await show(tester, 'popper', time: 200);
    final handle = content.currentState!.handle;
    await open(tester);
    expect(state().$2, 'entering');
    handle.complete();
    await settle(tester);
    expect(state().$2, 'entered');
    handle.leave();
    await settle(tester);
    expect(state().$2, 'leaving');
    handle.enter();
    await settle(tester);
    expect(state().$2, 'entering', reason: 'it turns back');
    handle.complete();
    await settle(tester);
    handle.complete();
    await settle(tester);
    expect(state().$2, 'entered', reason: 'nothing runs');
    handle.leave();
    await settle(tester);
    handle.complete();
    await settle(tester);
    expect(find.byKey(const Key('a')), findsNothing);
  });
}
`
  );
  if (!run) return;
  // Without these, the surface would never stand to be measured, or a phase would run its time.
  run.mutant('widget.early && _asked == null', 'false', 'proto_overlay.dart');
  run.mutant("_phase == 'mounting' || _phase == 'unmounting'", 'false', 'proto_overlay.dart');
});

test('retained Select content preserves the same native items while closed', (t) => {
  const pascal = (id) => id.replace(/(^|-)(.)/g, (_, dash, letter) => letter.toUpperCase());
  const files = compile(
    PARTS.map((id) => [
      `Select${pascal(id)}`,
      official(`base/select/${id}`),
      id === 'content' ? 'webRetainedSelectContent' : 'default',
    ]),
    {
      onWarning(warning) {
        t.diagnostic(warning.message);
      },
    }
  );
  // This exercises the authored capability lowering rather than constructing a native-only
  // duplicate of the Select. Passing emission is not the SDK acceptance result.
  assert.match(files['selectcontent.dart'], /retainContent: true/);
  project(
    t,
    'retained_select',
    files,
    `
void main() {
  testWidgets('closed labels, no focus or press, same items on reopen and true retirement',
      (tester) async {
    final root = GlobalKey<SelectRootState>();
    final display = GlobalKey<SelectValueState>();
    final alpha = GlobalKey<SelectItemState>();
    final beta = GlobalKey<SelectItemState>();
    final label = ValueNotifier('Beta');
    final semantics = tester.ensureSemantics();
    addTearDown(label.dispose);
    addTearDown(semantics.dispose);
    Widget page() => WidgetsApp(
          color: const Color(0xFF000000),
          builder: (_, __) => Overlay(
            initialEntries: [
              OverlayEntry(
                builder: (_) => SelectRoot(
                  key: root,
                  defaultValue: 'b',
                  child: Stack(
                    children: [
                      Positioned(
                        left: 100,
                        top: 50,
                        child: SelectTrigger(
                          child: SizedBox(
                            width: 80,
                            height: 30,
                            child: SelectValue(key: display),
                          ),
                        ),
                      ),
                      SelectContent(
                        position: 'popper',
                        enterDuration: 0,
                        leaveDuration: 0,
                        child: SelectSurface(
                          child: SelectViewport(
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                SelectItem(
                                  key: alpha,
                                  value: 'a',
                                  textValue: 'Alpha',
                                  child: const SizedBox(
                                    key: Key('alpha-row'),
                                    width: 80,
                                    height: 20,
                                    child: SelectItemText(
                                      child: Semantics(
                                        label: 'alpha row only',
                                        child: Text('Alpha'),
                                      ),
                                    ),
                                  ),
                                ),
                                ValueListenableBuilder<String>(
                                  valueListenable: label,
                                  builder: (_, name, __) => SelectItem(
                                    key: beta,
                                    value: 'b',
                                    textValue: name,
                                    child: SizedBox(
                                      key: const Key('beta-row'),
                                      width: 80,
                                      height: 20,
                                      child: SelectItemText(child: Text(name)),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        );
    Future<void> settle() async {
      for (var frame = 0; frame < 8; frame++) {
        await tester.pump(const Duration(milliseconds: 1));
      }
    }
    final row = find.byKey(const Key('alpha-row'));
    final logicalRow = find.byKey(const Key('alpha-row'), skipOffstage: false);
    final rowSemantics = find.semantics.byLabel(RegExp('alpha row only'));
    await tester.pumpWidget(page());
    await settle();
    expect(display.currentState!.handle.displayValue, 'Beta');
    expect(find.text('Beta'), findsOneWidget);
    expect(root.currentState!.handle.count, 2);
    expect(row, findsNothing);
    expect(logicalRow, findsOneWidget);
    expect(rowSemantics, findsNothing);
    final a = alpha.currentState!;
    final b = beta.currentState!;
    final stale = a.handle;
    final element = tester.element(logicalRow);
    stale.focusSelf();
    await settle();
    expect(stale.focused, false);
    await tester.tapAt(const Offset(120, 94));
    await settle();
    expect(root.currentState!.handle.value, 'b');

    label.value = 'Beta revised';
    await settle();
    expect(display.currentState!.handle.displayValue, 'Beta revised');
    expect(beta.currentState, same(b));
    await tester.tapAt(const Offset(120, 60));
    await settle();
    expect(row, findsOneWidget);
    expect(rowSemantics, findsWidgets);
    expect(alpha.currentState, same(a));
    expect(tester.element(logicalRow), same(element));
    expect(b.handle.focused, true);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
    await settle();
    expect(stale.focused, true);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await settle();
    expect(root.currentState!.handle.value, 'a');
    expect(display.currentState!.handle.displayValue, 'Alpha');
    expect(root.currentState!.handle.count, 2);
    expect(row, findsNothing);
    expect(logicalRow, findsOneWidget);
    expect(rowSemantics, findsNothing);
    expect(stale.focused, false);
    expect(alpha.currentState, same(a));
    expect(tester.element(logicalRow), same(element));

    await tester.tapAt(const Offset(120, 60));
    await settle();
    expect(row, findsOneWidget);
    expect(beta.currentState, same(b));
    expect(stale.focused, true);
    await tester.tapAt(tester.getCenter(find.byKey(const Key('beta-row'))));
    await settle();
    expect(root.currentState!.handle.value, 'b');
    expect(display.currentState!.handle.displayValue, 'Beta revised');
    expect(beta.currentState, same(b));
    await tester.tapAt(const Offset(120, 60));
    await settle();
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await settle();
    expect(row, findsNothing);
    expect(alpha.currentState, same(a));
    await tester.pumpWidget(const SizedBox.shrink());
    await settle();
    expect(alpha.currentState, isNull);
    expect(beta.currentState, isNull);
    expect(() => stale.liveValue, throwsStateError);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a retained closed layer withdraws its active geometry and dismissal routes',
      (tester) async {
    final opened = ValueNotifier(false);
    final stop = FocusNode();
    final samples = <ProtoGeometrySample>[];
    final retainedKey = GlobalKey();
    var retainedDismissals = 0, otherDismissals = 0;
    addTearDown(opened.dispose);
    addTearDown(stop.dispose);
    Widget page() => WidgetsApp(
          color: const Color(0xFF000000),
          builder: (_, __) => Overlay(
            initialEntries: [
              OverlayEntry(
                builder: (_) => Stack(
                  children: [
                    ValueListenableBuilder<bool>(
                      valueListenable: opened,
                      builder: (_, visible, __) => ProtoOverlay(
                        open: visible,
                        retainContent: true,
                        child: ProtoLayer(
                          escape: true,
                          onDismiss: (_) => retainedDismissals++,
                          child: ProtoGeometry(
                            revision: 1,
                            onSample: samples.add,
                            child: Align(
                              alignment: Alignment.topLeft,
                              child: Focus(
                                focusNode: stop,
                                child: SizedBox(
                                  key: retainedKey,
                                  width: 80,
                                  height: 20,
                                  child: const Text('Retained'),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    ProtoOverlay(
                      open: true,
                      child: ProtoLayer(
                        escape: true,
                        onDismiss: (_) => otherDismissals++,
                        child: const SizedBox.shrink(),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
    Future<void> settle() async {
      for (var frame = 0; frame < 5; frame++) {
        await tester.pump(const Duration(milliseconds: 1));
      }
    }
    await tester.pumpWidget(page());
    await settle();
    final original = retainedKey.currentContext;
    expect(original, isNotNull);
    expect(samples.last.measurable, false);
    expect((samples.last.width, samples.last.height), (0.0, 0.0));
    stop.requestFocus();
    await settle();
    expect(stop.hasFocus, false);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    expect((retainedDismissals, otherDismissals), (0, 1));
    opened.value = true;
    await settle();
    expect(retainedKey.currentContext, same(original));
    expect(samples.last.measurable, true);
    expect(samples.last.width, greaterThan(0));
    stop.requestFocus();
    await settle();
    expect(stop.hasFocus, true);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    expect((retainedDismissals, otherDismissals), (1, 1));
    opened.value = false;
    await settle();
    expect(retainedKey.currentContext, same(original));
    expect(samples.last.measurable, false);
    expect(stop.hasFocus, false);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    expect((retainedDismissals, otherDismissals), (1, 2));
    await tester.pumpWidget(const SizedBox.shrink());
    await settle();
    expect(retainedKey.currentContext, isNull);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    expect((retainedDismissals, otherDismissals), (1, 2));
    expect(tester.takeException(), isNull);
  });
}
`,
    {},
    [
      "import 'package:ledger_probe/proto_overlay.dart';",
      "import 'package:ledger_probe/proto_support.dart';",
    ]
  );
});
