/** The official Carousel on Flutter: a hand and the keys lead it to a Slide. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

test('a hand and the keys lead the Carousel to a Slide, on Flutter', async (t) => {
  const warnings = [];
  const dart = compile(
    ['Root', 'Viewport', 'Slide'].map((name) => [
      `Carousel${name}`,
      official(`base/carousel/${name.toLowerCase()}`),
    ]),
    { onWarning: (warning) => warnings.push(warning.message) }
  );
  assert.deepEqual(warnings, []);
  project(
    t,
    'carousel',
    dart,
    `
final root = GlobalKey<CarouselRootState>();
final asked = <double>[];

/// Five Slides of 300 x 100. An owner with an [index] keeps it.
Widget carousel({double? index}) => WidgetsApp(
  color: const Color(0xFF000000),
  builder: (_, __) => Align(
    alignment: Alignment.topLeft,
    child: SizedBox(
      width: 300,
      height: 100,
      child: CarouselRoot(
        key: root,
        index: index,
        onIndexChange: (change) => asked.add(change.index),
        child: CarouselViewport(
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (var i = 0; i < 5; i++)
                CarouselSlide(
                  key: ValueKey(i),
                  child: const SizedBox(width: 300, height: 100),
                ),
            ],
          ),
        ),
      ),
    ),
  ),
);

void main() {
  double left(WidgetTester tester) => -tester.getTopLeft(find.byKey(const ValueKey(0))).dx;
  double index() => root.currentState!.handle.index;
  Future<void> rest(WidgetTester tester) async {
    for (final _ in [1, 2, 3]) {
      await tester.pumpAndSettle();
      await tester.pump(const Duration(milliseconds: 120));
    }
    await tester.pump();
  }

  Future<TestGesture> drag(WidgetTester tester) async {
    final finger = await tester.startGesture(const Offset(250, 50));
    await finger.moveBy(const Offset(-50, 0));
    await finger.moveBy(const Offset(-150, 0));
    await tester.pump();
    return finger;
  }

  setUp(asked.clear);

  testWidgets('it takes the nearest Slide and tells its owner once', (tester) async {
    await tester.pumpWidget(carousel());
    await rest(tester);
    expect((root.currentState!.handle.maxIndex, index()), (4, 0));
    final finger = await drag(tester);
    expect(left(tester), moreOrLessEquals(200));
    expect((index(), asked.length), (0, 0));
    await finger.up();
    await rest(tester);
    expect((left(tester), index()), (300, 1));
    expect(asked, [1]);

    Focus.of(tester.element(find.byType(ProtoScrollLine))).requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await rest(tester);
    expect((left(tester), index()), (600, 2));
    await tester.sendKeyEvent(LogicalKeyboardKey.end);
    await rest(tester);
    expect((left(tester), index()), (1200, 4));
    root.currentState!.handle.requestIndex(0);
    await rest(tester);
    expect((left(tester), index()), (0, 0));
    expect(asked, [1, 2, 4, 0]);
  });

  testWidgets('an owner that keeps its index brings the place back', (tester) async {
    await tester.pumpWidget(carousel(index: 2));
    await rest(tester);
    expect((left(tester), index()), (600, 2));
    final finger = await drag(tester);
    expect(left(tester), moreOrLessEquals(800));
    await finger.up();
    await rest(tester);
    expect((left(tester), index()), (600, 2));
    expect(asked, [3]);
  });
}
`,
    {},
    ["import 'package:flutter/services.dart';", "import 'package:ledger_probe/proto_scroll.dart';"]
  );
});
