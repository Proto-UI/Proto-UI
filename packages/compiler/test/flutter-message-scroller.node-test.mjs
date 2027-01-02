/** The official Message Scroller on Flutter: it stays at the newest message until a person leaves. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

test('it stays at the newest message, lets a person go and comes back with Jump, on Flutter', async (t) => {
  const warnings = [];
  const dart = compile(
    ['Root', 'Viewport', 'Jump'].map((name) => [
      `MessageScroller${name}`,
      official(`base/message-scroller/${name.toLowerCase()}`),
    ]),
    { onWarning: (warning) => warnings.push(warning.message) }
  );
  assert.deepEqual(warnings, []);
  project(
    t,
    'messages',
    dart,
    `
final viewport = GlobalKey<MessageScrollerViewportState>();
final jump = GlobalKey<MessageScrollerJumpState>();

/// Messages of 100 in a Viewport of 200, and a Jump below it.
Widget messages(List<String> rows) => Directionality(
  textDirection: TextDirection.ltr,
  child: Align(
    alignment: Alignment.topLeft,
    child: SizedBox(
      width: 300,
      child: MessageScrollerRoot(
        newContentCount: 2.5,
        a11yLabel: 'Team',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 300,
              height: 200,
              child: MessageScrollerViewport(
                key: viewport,
                child: Column(
                  children: [
                    for (final row in rows)
                      SizedBox(key: ValueKey(row), width: 300, height: 100),
                  ],
                ),
              ),
            ),
            MessageScrollerJump(
              key: jump,
              child: const SizedBox(width: 300, height: 40),
            ),
          ],
        ),
      ),
    ),
  ),
);

void main() {
  double top(WidgetTester tester, String row) =>
      tester.getTopLeft(find.byKey(ValueKey(row))).dy;

  /// Whether it is at its end and follows it, and what Jump has heard.
  (bool, bool, bool) facts() {
    final handle = viewport.currentState!.handle;
    return (handle.atEnd, handle.following, jump.currentState!.handle.atEnd);
  }

  Future<void> show(WidgetTester tester, String rows) async {
    await tester.pumpWidget(messages(rows.split('')));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 120));
    await tester.pump();
  }

  testWidgets('it follows, pauses and comes back', (tester) async {
    await show(tester, 'abcde');
    expect((top(tester, 'e'), facts()), (100, (true, true, true)));
    expect(jump.currentState!.handle.newContentCount, 2);
    expect(find.bySemanticsLabel('Team'), findsOneWidget);
    await show(tester, 'abcdef');
    expect((top(tester, 'f'), facts()), (100, (true, true, true)));

    await tester.sendEventToBinding(
      const PointerScrollEvent(
        position: Offset(150, 100),
        scrollDelta: Offset(0, -250),
      ),
    );
    await show(tester, 'abcdefg');
    expect((top(tester, 'c'), facts()), (50, (false, false, false)));
    await show(tester, 'zabcdefg');
    expect((top(tester, 'c'), facts()), (50, (false, false, false)));

    await tester.tapAt(const Offset(150, 220));
    await show(tester, 'zabcdefg');
    expect((top(tester, 'g'), facts()), (100, (true, true, true)));
    viewport.currentState!.handle.pauseFollowing();
    await show(tester, 'zabcdefgh');
    expect((top(tester, 'g'), facts()), (100, (false, false, false)));
    viewport.currentState!.handle.jumpToEnd();
    await show(tester, 'zabcdefgh');
    expect((top(tester, 'h'), facts()), (100, (true, true, true)));
  });
}
`,
    {},
    ["import 'package:flutter/gestures.dart';"]
  );
});
