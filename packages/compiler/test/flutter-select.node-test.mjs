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
