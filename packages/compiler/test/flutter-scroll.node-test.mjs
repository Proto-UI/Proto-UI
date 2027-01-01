/** A Scroll Area on Flutter: its surface moves both ways, and its own scrollbars follow and lead.
 * A surface with one axis, and where its part sends it. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

const area = (part) => official(`shadcn/scroll-area/${part}`);

test('the scrollbars of a Scroll Area follow and move a surface with two axes, on Flutter', async (t) => {
  const warnings = [];
  const dart = compile(
    [
      ['Area', area('root')],
      ['Surface', area('viewport')],
      ['Bar', area('scrollbar')],
      ['Thumb', area('thumb')],
    ],
    { onWarning: (warning) => warnings.push(warning.message) }
  );
  assert.deepEqual(warnings, []);
  const run = project(
    t,
    'scroll',
    dart,
    `
const surface = GlobalObjectKey<SurfaceState>('surface');
const across = GlobalObjectKey<BarState>('across');
const down = GlobalObjectKey<BarState>('down');
const thumbAcross = ValueKey('thumb across');
const thumbDown = ValueKey('thumb down');

/// An area of 200 x 100 with bars of 10. Its bars take their box from the application's tokens.
Widget area(Widget content, {TextDirection way = TextDirection.ltr, bool bars = true}) =>
    WidgetsApp(
      color: const Color(0xFF000000),
      builder: (_, __) => Directionality(
        textDirection: way,
        child: TokenTheme(
          style: (tokens, child) {
            final text = tokens.join(' ');
            final end = RegExp(r'100%_-_([0-9.]+)px').firstMatch(text);
            if (end == null) return child;
            final long = double.parse(end[1]!);
            return text.contains('w-2.5')
                ? SizedBox(width: 10, height: 100 - long, child: child)
                : SizedBox(width: 200 - long, height: 10, child: child);
          },
          child: Align(
            alignment: Alignment.topLeft,
            child: SizedBox(
              width: 200,
              height: 100,
              child: Area(
                child: Stack(
                  children: [
                    Positioned.fill(child: Surface(key: surface, child: content)),
                    if (bars)
                      Positioned(
                        right: 0,
                        top: 0,
                        child: Bar(key: down, child: const Thumb(key: thumbDown)),
                      ),
                    if (bars)
                      Positioned(
                        left: 0,
                        bottom: 0,
                        child: Bar(
                          key: across,
                          orientation: 'horizontal',
                          child: const Thumb(key: thumbAcross),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );

const content = ValueKey('content');
Widget box(double width, double height) => SizedBox(key: content, width: width, height: height);

Rect thumb(WidgetTester tester, Key key) => tester.getRect(
      find.descendant(of: find.byKey(key), matching: find.byType(TokenStyle)),
    );

void main() {
  testWidgets('a thumb is as long as what shows and stands where the surface is', (tester) async {
    await tester.pumpWidget(area(box(400, 400)));
    await tester.pumpAndSettle();
    // Each bar leaves the corner to the other one.
    expect(tester.getSize(find.byKey(down)), const Size(10, 90));
    expect(tester.getSize(find.byKey(across)), const Size(190, 10));
    expect(thumb(tester, thumbDown), const Rect.fromLTWH(190, 0, 10, 22.5));
    expect(thumb(tester, thumbAcross), const Rect.fromLTWH(0, 90, 95, 10));
    final facts = surface.currentState!.handle;
    expect(facts.scrollAxes, 'both');
    expect(facts.scrollProjection, 'composed');
    expect((facts.scrollXVisibleRatio, facts.scrollYVisibleRatio), (0.5, 0.25));
    expect((facts.canScrollLeft, facts.canScrollRight), (false, true));

    // One drag moves both axes.
    await tester.dragFrom(const Offset(100, 60), const Offset(-60, -50));
    await tester.pump();
    final at = tester.getTopLeft(find.byKey(content));
    expect(at.dx, lessThan(0));
    expect(at.dy, lessThan(0));
    expect(facts.scrolling, isTrue);
    expect((facts.canScrollLeft, facts.canScrollUp), (true, true));
    expect(facts.scrollXPosition, moreOrLessEquals(-at.dx / 200));
    expect(facts.scrollYPosition, moreOrLessEquals(-at.dy / 300));
    expect(thumb(tester, thumbDown).top, moreOrLessEquals(67.5 * -at.dy / 300));
    expect(thumb(tester, thumbAcross).left, moreOrLessEquals(95 * -at.dx / 200));
    await tester.pump(const Duration(milliseconds: 119));
    expect(facts.scrolling, isTrue);
    await tester.pump(const Duration(milliseconds: 1));
    expect(facts.scrolling, isFalse);
  });

  testWidgets('a thumb keeps the place where it was taken', (tester) async {
    await tester.pumpWidget(area(box(400, 400)));
    await tester.pumpAndSettle();
    final finger = await tester.startGesture(const Offset(195, 20));
    await finger.moveBy(const Offset(0, 40));
    await tester.pump();
    expect(thumb(tester, thumbDown).top, moreOrLessEquals(40));
    expect(tester.getTopLeft(find.byKey(content)).dy, moreOrLessEquals(-40 / 67.5 * 300));
    await finger.moveBy(const Offset(0, 400));
    await tester.pump();
    expect(tester.getTopLeft(find.byKey(content)).dy, -300);
    await finger.up();
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 120));
  });

  testWidgets('a surface with nothing to scroll shows no thumb until its content grows', (tester) async {
    await tester.pumpWidget(area(box(50, 50)));
    await tester.pumpAndSettle();
    expect(find.descendant(of: find.byKey(thumbDown), matching: find.byType(TokenStyle)).hitTestable(), findsNothing);
    expect(surface.currentState!.handle.canScrollDown, isFalse);
    await tester.pumpWidget(area(box(50, 200)));
    await tester.pumpAndSettle();
    expect(surface.currentState!.handle.canScrollDown, isTrue);
    expect(surface.currentState!.handle.canScrollRight, isFalse);
    expect(thumb(tester, thumbDown).height, 45);
    // What was scrolled away comes back when the content shrinks again.
    await tester.dragFrom(const Offset(60, 60), const Offset(0, -80));
    await tester.pumpAndSettle();
    await tester.pumpWidget(area(box(50, 50)));
    await tester.pumpAndSettle();
    expect(tester.getTopLeft(find.byKey(content)).dy, 0);
    await tester.pump(const Duration(milliseconds: 120));
  });

  testWidgets('a focused surface scrolls with the keys, and leaves them to a field inside', (tester) async {
    final inside = FocusNode();
    addTearDown(inside.dispose);
    await tester.pumpWidget(area(Focus(focusNode: inside, child: box(400, 400))));
    await tester.pumpAndSettle();
    Focus.of(tester.element(find.byType(ProtoScroll))).requestFocus();
    await tester.pump();
    double top() => tester.getTopLeft(find.byKey(content)).dy;
    double left() => tester.getTopLeft(find.byKey(content)).dx;
    for (final (key, y, x) in [
      (LogicalKeyboardKey.arrowDown, -40, 0),
      (LogicalKeyboardKey.arrowRight, -40, -40),
      (LogicalKeyboardKey.pageDown, -127.5, -40),
      (LogicalKeyboardKey.end, -300, -40),
      (LogicalKeyboardKey.home, 0, -40),
    ]) {
      await tester.sendKeyEvent(key);
      await tester.pump();
      expect((top(), left()), (y, x), reason: key.debugName);
    }
    inside.requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
    await tester.pump();
    expect(top(), 0);
    await tester.pump(const Duration(milliseconds: 120));
  });

  testWidgets('from right to left the surface and its thumb begin on the right', (tester) async {
    await tester.pumpWidget(area(box(400, 50), way: TextDirection.rtl));
    await tester.pumpAndSettle();
    expect(tester.getTopRight(find.byKey(content)).dx, 200);
    expect(thumb(tester, thumbAcross).right, moreOrLessEquals(tester.getRect(find.byKey(across)).right));
    await tester.dragFrom(const Offset(100, 40), const Offset(80, 0));
    await tester.pumpAndSettle();
    expect(tester.getTopRight(find.byKey(content)).dx, greaterThan(200));
    expect(surface.currentState!.handle.scrollXPosition, greaterThan(0));
    await tester.pump(const Duration(milliseconds: 120));
  });

  testWidgets('content that builds itself for its width scrolls down, and shows what is asked for', (tester) async {
    await tester.pumpWidget(area(LayoutBuilder(
      builder: (_, room) => Column(children: [
        SizedBox(width: room.maxWidth, height: 400),
        const SizedBox(key: ValueKey('last'), width: 20, height: 20),
      ]),
    )));
    await tester.pumpAndSettle();
    expect(surface.currentState!.handle.canScrollRight, isFalse);
    await tester.ensureVisible(find.byKey(const ValueKey('last')));
    await tester.pumpAndSettle();
    expect(tester.getRect(find.byKey(const ValueKey('last'))).bottom, lessThanOrEqualTo(100));
    await tester.pump(const Duration(milliseconds: 120));
  });
}
`,
    {},
    [
      "import 'package:ledger_probe/proto_support.dart';",
      "import 'package:ledger_probe/proto_scroll.dart';",
    ]
  );
  if (!run) return;
  const thumbs = 'a thumb is as long as what shows and stands where the surface is';
  const taken = 'a thumb keeps the place where it was taken';
  assert.deepEqual(run.mutant('- _grab', '', 'proto_scroll.dart'), [taken]);
  assert.ok(
    run.mutant('milliseconds: 120', 'milliseconds: 20', 'proto_scroll.dart').includes(thumbs)
  );
});

test('a part moves its surface along one axis, on Flutter', async (t) => {
  const file = path.join(import.meta.dirname, '__flutter_scroll_probe.proto.ts');
  const text = readFileSync(
    path.join(import.meta.dirname, 'fixtures/authoring-presentation/presentation.proto.ts.txt'),
    'utf8'
  );
  const warnings = [];
  const dart = compile([['Moves', file, 'ScrollBox']], {
    sources: { [file]: text },
    onWarning: (warning) => warnings.push(warning.message),
  });
  assert.deepEqual(warnings, []);
  const run = project(
    t,
    'moves',
    dart,
    `
final part = GlobalKey<MovesState>();
const content = ValueKey('content');

/// A surface of 100 x 100 around content of 300 x 400.
Widget box({
  String axis = 'vertical',
  TextDirection way = TextDirection.ltr,
  bool still = false,
  bool shown = true,
  double view = 100,
}) => MediaQuery(
  data: MediaQueryData(disableAnimations: still),
  child: Directionality(
    textDirection: way,
    child: Align(
      alignment: Alignment.topLeft,
      child: SizedBox(
        width: view,
        height: view,
        child: shown
            ? Moves(
                key: part,
                axis: axis,
                child: const SizedBox(key: content, width: 300, height: 400),
              )
            : null,
      ),
    ),
  ),
);

void main() {
  Offset at(WidgetTester tester) => tester.getTopLeft(find.byKey(content));
  MovesHandle facts() => part.currentState!.handle;
  Future<void> rest(WidgetTester tester) async {
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 120));
    await tester.pump();
  }

  testWidgets('it moves at once or smoothly, and the last request wins', (tester) async {
    await tester.pumpWidget(box());
    await rest(tester);
    expect((facts().axes, facts().projection), ('vertical', 'system'));
    expect((facts().yRatio, facts().yAfter), (0.25, true));
    expect((facts().x, facts().xRatio, facts().xAfter), (0, 1, false));
    for (final _ in [1, 2]) {
      facts().go(0.5, false);
      await tester.pump();
      expect(at(tester).dy, -150);
      await tester.dragFrom(const Offset(50, 50), const Offset(0, -60));
      await rest(tester);
      expect(at(tester).dy, lessThan(-150));
    }
    facts().go(7, false);
    await rest(tester);
    expect((at(tester).dy, facts().y, facts().yAfter), (-300, 1, false));
    facts().go(0, true);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(at(tester).dy, inExclusiveRange(-300, 0));
    expect(facts().scrolling, isTrue);
    facts().go(0.5, false);
    await rest(tester);
    expect((at(tester).dy, facts().y, facts().scrolling), (-150, 0.5, false));
    facts().go(1, true);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    await tester.dragFrom(const Offset(50, 50), const Offset(0, 90));
    await rest(tester);
    expect(at(tester).dy, greaterThan(-150));
  });

  testWidgets('an axis that changes ends the move of the other one', (tester) async {
    await tester.pumpWidget(box());
    await rest(tester);
    facts().go(1, true);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pumpWidget(box(axis: 'horizontal'));
    await rest(tester);
    expect(at(tester), Offset.zero);
    expect((facts().axes, facts().x, facts().y), ('horizontal', 0, 0));
    expect((facts().yRatio, facts().yAfter, facts().xAfter), (1, false, true));
    facts().go(0.5, true);
    await rest(tester);
    expect((at(tester).dx, facts().x), (-100, 0.5));
  });

  testWidgets('one action chooses an axis and where to go on it', (tester) async {
    await tester.pumpWidget(box());
    await rest(tester);
    facts().turn(0.5, false);
    await rest(tester);
    expect((facts().axes, at(tester)), ('horizontal', const Offset(-100, 0)));
    facts().turn(1, true);
    await tester.pump();
    // The move begins after the frame that turns the surface.
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(at(tester).dy, inExclusiveRange(-300, 0));
    await rest(tester);
    expect((facts().axes, facts().y, at(tester).dy), ('vertical', 1, -300));
    facts().go(0, true);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    facts().turn(0.25, true);
    await rest(tester);
    expect((facts().axes, at(tester).dx), ('horizontal', -50));
    // What the frame that turns the surface asks for itself begins after the turn.
    tester.binding.addPostFrameCallback((_) => facts().go(1, true));
    await tester.pumpWidget(box(axis: 'horizontal'));
    await rest(tester);
    expect((facts().axes, at(tester).dy), ('vertical', -300));
  });

  testWidgets('another axis drops what waits for a place', (tester) async {
    await tester.pumpWidget(box(view: 0));
    facts().go(1, false);
    await tester.pumpWidget(box(view: 0, axis: 'horizontal'));
    await tester.pumpWidget(box(axis: 'horizontal'));
    await rest(tester);
    expect(at(tester), Offset.zero);
    await tester.pumpWidget(box());
    await rest(tester);
    expect(at(tester), Offset.zero);
    await tester.pumpWidget(box(view: 0, axis: 'horizontal'));
    facts().turn(1, false);
    await rest(tester);
    await tester.pumpWidget(box(axis: 'horizontal'));
    await rest(tester);
    expect((facts().axes, at(tester)), ('vertical', const Offset(0, -300)));
  });

  testWidgets('from right to left the start is on the right', (tester) async {
    await tester.pumpWidget(box(axis: 'horizontal', way: TextDirection.rtl));
    await rest(tester);
    expect(tester.getTopRight(find.byKey(content)).dx, 100);
    facts().go(1, false);
    await rest(tester);
    expect((at(tester).dx, facts().x), (0, 1));
  });

  testWidgets('without animations a smooth move is made at once', (tester) async {
    await tester.pumpWidget(box(still: true));
    await rest(tester);
    facts().go(1, true);
    await tester.pump();
    expect(at(tester).dy, -300);
    await rest(tester);
  });

  testWidgets('a request waits for a place, and ends with its view', (tester) async {
    await tester.pumpWidget(box(view: 0));
    await rest(tester);
    facts().go(1, false);
    facts().go(0.5, true);
    await rest(tester);
    await tester.pumpWidget(box(still: true));
    await rest(tester);
    expect(at(tester).dy, -150);
    final gone = facts();
    await tester.pumpWidget(box(shown: false));
    expect(() => gone.go(1, false), throwsStateError);
    await tester.pumpWidget(box());
    await rest(tester);
    expect((at(tester).dy, facts().y), (0, 0));
  });
}
`
  );
  if (!run) return;
  const fails = (from, to) => run.mutant(from, to, 'proto_scroll.dart');
  assert.deepEqual(fails('_asked?.$1 != axis', 'false'), [
    'another axis drops what waits for a place',
  ]);
  assert.ok(
    fails('_turns || asked', 'asked').includes('one action chooses an axis and where to go on it')
  );
  assert.deepEqual(fails('at.jumpTo(at.pixels.clamp(0.0, _range(at)));', ''), [
    'an axis that changes ends the move of the other one',
  ]);
  assert.deepEqual(fails('MediaQuery.maybeDisableAnimationsOf(context) ?? false', 'false'), [
    'without animations a smooth move is made at once',
  ]);
  assert.deepEqual(fails(' && at.viewportDimension > 0', ''), [
    'another axis drops what waits for a place',
    'a request waits for a place, and ends with its view',
  ]);
});

test('a surface stays at its end until it is led away, and keeps what shows, on Flutter', async (t) => {
  const file = path.join(import.meta.dirname, '__flutter_chat_probe.proto.ts');
  const text = readFileSync(
    path.join(import.meta.dirname, 'fixtures/authoring-presentation/presentation.proto.ts.txt'),
    'utf8'
  );
  const warnings = [];
  const dart = compile([['Chat', file, 'ChatBox']], {
    sources: { [file]: text },
    onWarning: (warning) => warnings.push(warning.message),
  });
  assert.deepEqual(warnings, []);
  const run = project(
    t,
    'chat',
    dart,
    `
final part = GlobalKey<ChatState>();

/// Rows of 100 in a surface of 200.
Widget chat(List<String> rows, {double view = 200, double first = 100}) =>
    Directionality(
      textDirection: TextDirection.ltr,
      child: Align(
        alignment: Alignment.topLeft,
        child: SizedBox(
          width: 100,
          height: view,
          child: Chat(
            key: part,
            child: Column(
              children: [
                for (final row in rows)
                  SizedBox(
                    key: ValueKey(row),
                    height: row == rows.first ? first : 100,
                    width: 100,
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
  (bool, bool) facts() {
    final handle = part.currentState!.handle;
    return (handle.atEnd, handle.following);
  }

  Future<void> rest(WidgetTester tester) async {
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 120));
    await tester.pump();
  }

  testWidgets('it is at its end in the frame that lays it out', (tester) async {
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd']));
    expect(top(tester, 'd'), 100);
    await rest(tester);
    expect(facts(), (true, true));
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd', 'e']));
    expect(top(tester, 'e'), 100);
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd', 'e'], view: 150));
    expect(top(tester, 'e'), 50);
    await rest(tester);
    expect(facts(), (true, true));
  });

  testWidgets('a person leads it away and back', (tester) async {
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd', 'e', 'f']));
    await rest(tester);
    await tester.sendEventToBinding(
      const PointerScrollEvent(
        position: Offset(50, 50),
        scrollDelta: Offset(0, -150),
      ),
    );
    await rest(tester);
    expect((facts(), top(tester, 'd')), ((false, false), 50));
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd', 'e', 'f', 'g']));
    expect(top(tester, 'd'), 50);
    await rest(tester);
    await tester.pumpWidget(chat(['y', 'z', 'a', 'b', 'c', 'd', 'e', 'f', 'g']));
    expect(top(tester, 'd'), 50, reason: 'what shows stays in the same frame');
    await rest(tester);
    // Only what comes above counts, not a first row that grows.
    await tester.pumpWidget(
      chat(['y', 'z', 'a', 'b', 'c', 'd', 'e', 'f', 'g'], first: 130),
    );
    expect(top(tester, 'd'), 80);
    await rest(tester);
    final hand = await tester.startGesture(const Offset(50, 150));
    await hand.moveBy(const Offset(0, -30));
    await hand.moveBy(const Offset(0, -20));
    await tester.pump();
    final held = top(tester, 'd');
    await tester.pumpWidget(
      chat(['x', 'y', 'z', 'a', 'b', 'c', 'd', 'e', 'f', 'g']),
    );
    // 'y' is no longer the first row, so it loses 30.
    expect(top(tester, 'd'), held - 30);
    await hand.moveBy(const Offset(0, -600));
    await hand.up();
    await rest(tester);
    expect((facts(), top(tester, 'g')), ((true, true), 100));
  });

  testWidgets('moveTo leads it away and back, and a pause stays', (tester) async {
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd']));
    await rest(tester);
    final handle = part.currentState!.handle;
    handle.go(0, true);
    await rest(tester);
    expect((facts(), top(tester, 'a')), ((false, false), 0));
    handle.go(1, true);
    await rest(tester);
    expect(facts(), (true, true));
    handle.pause();
    await rest(tester);
    expect(facts(), (true, false));
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd', 'e']));
    await rest(tester);
    expect((facts(), top(tester, 'd')), ((false, false), 100));
    handle.go(1, false);
    await rest(tester);
    expect(facts(), (true, false));
    handle.toEnd();
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd', 'e', 'f']));
    expect(top(tester, 'f'), 100);
    await rest(tester);
    expect(facts(), (true, true));
  });

  testWidgets('what is asked for before the first layout counts', (tester) async {
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd'], view: 0));
    part.currentState!.handle.pause();
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd']));
    await rest(tester);
    expect((facts(), top(tester, 'a')), ((false, false), 0));
    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(chat(['a', 'b', 'c', 'd']));
    await rest(tester);
    expect((facts(), top(tester, 'd')), ((true, true), 100));
  });
}
`,
    {},
    ["import 'package:flutter/gestures.dart';"]
  );
  if (!run) return;
  const fails = (from, to) => run.mutant(from, to, 'proto_scroll.dart');
  assert.deepEqual(fails('byPerson || !_paused', 'true'), [
    'moveTo leads it away and back, and a pause stays',
    'what is asked for before the first layout counts',
  ]);
  assert.deepEqual(fails('at.pixels + math.max(0, now - last.$2)', 'at.pixels'), [
    'a person leads it away and back',
  ]);
});
