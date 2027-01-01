/** The official Drawer on Flutter: its place on an edge, its way in, and a hand that moves it. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

test('the official Drawer lies on its edge and follows a hand in the SDK', (t) => {
  const run = project(
    t,
    'drawer',
    compile(
      [
        ['DrawerRoot', official('base/drawer/root')],
        ['DrawerContent', official('brutalist/drawer/content')],
        ['DrawerHandle', official('base/drawer/handle')],
      ],
      { onWarning: () => {} }
    ),
    `
const grip = Key('grip');
final start = DateTime(2020);
// An overlay keeps its first builder.
final opened = ValueNotifier<bool?>(null);

void main() {
  Widget app({String side = 'bottom'}) => MediaQuery(
    data: const MediaQueryData(size: Size(800, 600)),
    child: Directionality(
      textDirection: TextDirection.ltr,
      child: Overlay(
        initialEntries: [
          OverlayEntry(
            builder: (_) => ValueListenableBuilder(
              valueListenable: opened,
              builder: (_, open, __) => DrawerRoot(
              open: open,
              defaultOpen: true,
              child: DrawerContent(
                side: side,
                snapPoints: const [0.5, 1.0],
                defaultSnapPoint: 0.5,
                maxExtent: const DrawerContentData3(unit: 'available', value: 1.0),
                inset: 8.0,
                child: const DrawerHandle(child: SizedBox.square(key: grip, dimension: 20)),
              ),
            ),
            ),
          ),
        ],
      ),
    ),
  );
  Finder shown() => find.descendant(
    of: find.byType(ProtoPresenceMove),
    matching: find.byWidgetPredicate((_) => true),
  );
  Rect panel(WidgetTester tester) => tester.getRect(shown().first);

  Future<void> rest(WidgetTester tester) async {
    for (var i = 0; i < 40; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }
  Matcher near(double left, double top, double width, double height) => rectMoreOrLessEquals(
    Rect.fromLTWH(left, top, width, height),
    epsilon: 0.6,
  );

  testWidgets('it comes in from the edge that it lies on', (tester) async {
    for (final (side, rest_, out) in [
      ('bottom', const Rect.fromLTWH(8, 300, 784, 292), const Offset(0, 1)),
      ('top', const Rect.fromLTWH(8, 8, 784, 292), const Offset(0, -1)),
      ('left', const Rect.fromLTWH(8, 8, 392, 584), const Offset(-1, 0)),
      ('right', const Rect.fromLTWH(400, 8, 392, 584), const Offset(1, 0)),
    ]) {
      opened.value = false;
      await tester.pumpWidget(app(side: side));
      opened.value = true;
      await tester.pump();
      await tester.pump();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 60));
      final way = panel(tester).topLeft - rest_.topLeft;
      final share = way.dx / rest_.width * out.dx + way.dy / rest_.height * out.dy;
      expect(share, inExclusiveRange(0.02, 0.98), reason: side);
      await rest(tester);
      expect(panel(tester), near(rest_.left, rest_.top, rest_.width, rest_.height), reason: side);
      await tester.pumpWidget(const SizedBox.shrink());
    }
  });

  Future<TestGesture> hold(WidgetTester tester, List<double> ways) async {
    final from = tester.getCenter(find.byKey(grip));
    final hand = await tester.startGesture(from, kind: PointerDeviceKind.mouse);
    for (final way in ways) {
      await hand.moveTo(from + Offset(0, way), timeStamp: tester.binding.clock.now().difference(start));
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump();
    }
    return hand;
  }
  Future<void> release(WidgetTester tester, TestGesture hand) =>
      hand.up(timeStamp: tester.binding.clock.now().difference(start));

  testWidgets('a hand moves it and a spring ends the way', (tester) async {
    opened.value = true;
    await tester.pumpWidget(app());
    await rest(tester);
    // It keeps 8 px to the edge at half of the page, and 6.4 px at 0.6 of it.
    var hand = await hold(tester, [-60]);
    expect(panel(tester), near(6.4, 240, 787.2, 353.6));
    await release(tester, hand);
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 60));
    expect(panel(tester).top, inExclusiveRange(245, 295));
    await rest(tester);
    expect(panel(tester), near(8, 300, 784, 292));

    hand = await hold(tester, [-60, -240]);
    await release(tester, hand);
    await rest(tester);
    expect(panel(tester), near(0, 0, 800, 600));
  });

  testWidgets('it leaves from the hand', (tester) async {
    opened.value = null;
    await tester.pumpWidget(app());
    await rest(tester);
    final hand = await hold(tester, [60, 210]);
    // Below its lowest place it keeps its size and goes beyond the edge.
    expect(panel(tester), near(8, 510, 784, 292));
    await release(tester, hand);
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 40));
    expect(panel(tester).top, inExclusiveRange(510, 600));
    await rest(tester);
    expect(shown(), findsNothing);
  });
}
`,
    {},
    ["import 'package:flutter/gestures.dart';", "import 'package:ledger_probe/proto_overlay.dart';"]
  );
  if (!run) return;
  for (const [from, to, name] of [
    ['way * gone > 0 ?', 'false ?', 'it leaves from the hand'],
    [
      'shown * gap - displacement * own',
      '-displacement * own',
      'it comes in from the edge that it lies on',
    ],
  ])
    assert.deepEqual(run.mutant(from, to, 'proto_overlay.dart'), [name]);
});
