/** Layers above the page on Flutter: their place, what closes them, their phases and the focus. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

/** A layer with a path of two channels, and one that slides in without a layer. */
const PATHS = `
import { definePrototype } from '@proto.ui/core/authoring';
export const Falls = definePrototype({
  name: 'falls',
  setup(def) {
    const props = def.props.define({
      open: { type: 'boolean', default: false },
      interrupt: { type: 'enum', options: ['reverse', 'wait', 'immediate'], default: 'reverse' },
    });
    def.view.overlay({ open: props.open, availableSpace: true });
    def.view.presence({
      present: props.open,
      mode: 'transition',
      duration: 200,
      interrupt: props.interrupt,
      closed: { opacity: 0, top: { px: 0, rootText: 0, containingBlock: -0.25 } },
      entered: { opacity: 0.8, top: { px: 0, rootText: 0, containingBlock: 0.1 } },
      easing: [0, 0, 1, 1],
    });
    return (view) => view.el('div', {}, [view.slot()]);
  },
});
export const Slides = definePrototype({
  name: 'slides',
  setup(def) {
    const { open } = def.props.define({ open: { type: 'boolean', default: false } });
    def.view.presence({
      present: open,
      mode: 'transition',
      duration: 200,
      closed: { translate: [{ px: 10, rootText: 0, ownBox: 1 }, { px: 0, rootText: 0, ownBox: 0 }] },
      entered: { translate: [{ px: 0, rootText: 0, ownBox: 0 }, { px: 0, rootText: 0, ownBox: 0 }] },
      easing: [0, 0, 1, 1],
    });
    return (view) => view.el('div', {}, [view.slot()]);
  },
});
`;

/** A layer that opens from below its size and leaves when it is still again. */
const SPRINGS = `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'springs',
  setup(def) {
    const { open } = def.props.define({ open: { type: 'boolean', default: false } });
    const scale = def.derive<number>('scale', (read) => (read.get(open) ? 1 : 0.5));
    const opacity = def.derive<number>('opacity', (read) => (read.get(open) ? 1 : 0));
    const response = def.derive<number>('response', () => 0.3);
    const damping = def.derive<number>('damping', () => 0.8);
    def.view.overlay({ open });
    def.view.presence({ present: open, mode: 'transition', until: 'motion' });
    def.view.motion({ scale, opacity, response, damping });
    return (view) => view.el('div', {}, [view.slot()]);
  },
});
`;

test('the official Popover stands beside its trigger and closes from the top in the SDK', (t) => {
  const warnings = [];
  const probe = path.join(import.meta.dirname, '__flutter_overlay_probe.proto.ts');
  const run = project(
    t,
    'popover',
    compile(
      [
        ['PopoverRoot', official('base/popover/root')],
        ['PopoverTrigger', official('base/popover/trigger')],
        ['PopoverContent', official('base/popover/content')],
        ['Springs', probe],
      ],
      { sources: { [probe]: SPRINGS }, onWarning: (warning) => warnings.push(warning.message) }
    ),
    `
const box = Key('box');
Widget stop(FocusNode node, [Widget child = const SizedBox(width: 30, height: 20)]) =>
    Focus(focusNode: node, child: child);

void main() {
  late FocusNode before, first, after;
  setUp(() {
    before = FocusNode();
    first = FocusNode();
    after = FocusNode();
  });

  Widget app({
    Offset at = const Offset(300, 200),
    String side = 'bottom',
    String align = 'center',
    double leave = 100,
    void Function(String phase)? onPhase,
    Widget? inner,
  }) {
    final content = Column(
      key: box,
      mainAxisSize: MainAxisSize.min,
      children: [
        stop(first),
        SizedBox(width: 120, height: 40, child: inner),
      ],
    );
    return WidgetsApp(
      color: const Color(0xFF000000),
      builder: (_, __) => Overlay(
        initialEntries: [
          OverlayEntry(
            builder: (_) => Stack(
              children: [
                Positioned(left: 0, top: 0, child: stop(before)),
                Positioned(
                  left: at.dx,
                  top: at.dy,
                  child: PopoverRoot(
                    child: Row(
                      children: [
                        const PopoverTrigger(child: SizedBox(width: 60, height: 20)),
                        PopoverContent(
                            side: side,
                            align: align,
                            enterDuration: 100.0,
                            leaveDuration: leave,
                            onBeforeEnter: () => onPhase?.call('entering'),
                            onAfterEnter: () => onPhase?.call('entered'),
                            onBeforeLeave: () => onPhase?.call('leaving'),
                            onAfterLeave: () => onPhase?.call('left'),
                            child: content,
                          ),
                      ],
                    ),
                  ),
                ),
                Positioned(left: 0, top: 500, child: stop(after)),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Finder shown() => find.byKey(box);
  Future<void> open(WidgetTester tester) async {
    await tester.tap(find.byType(PopoverTrigger).first);
    await tester.pumpAndSettle(const Duration(milliseconds: 10));
    await tester.pump(const Duration(milliseconds: 150));
    await tester.pump();
  }
  Future<void> settle(WidgetTester tester) async {
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 150));
    await tester.pump();
  }

  testWidgets('it stands beside the trigger and keeps inside the page', (tester) async {
    // The surface is 120 by 60, the trigger 60 by 20, the page 800 by 600.
    for (final (at, side, align, expected) in [
      (const Offset(300, 200), 'bottom', 'center', const Offset(270, 224)),
      (const Offset(300, 200), 'bottom', 'start', const Offset(300, 224)),
      (const Offset(300, 200), 'top', 'end', const Offset(240, 136)),
      (const Offset(300, 200), 'right', 'center', const Offset(364, 180)),
      (const Offset(300, 560), 'bottom', 'center', const Offset(270, 496)),
      (const Offset(10, 200), 'bottom', 'center', const Offset(8, 224)),
    ]) {
      await tester.pumpWidget(app(at: at, side: side, align: align));
      expect(shown(), findsNothing);
      await open(tester);
      expect(tester.getTopLeft(shown()), expected, reason: '\$at \$side \$align');
      await tester.pumpWidget(const SizedBox.shrink());
    }
  });

  testWidgets('it follows the trigger in the same frame', (tester) async {
    await tester.pumpWidget(app());
    await open(tester);
    await tester.pumpWidget(app(at: const Offset(200, 100)));
    // The entries of an overlay keep their first builder, so move the page itself.
    final page = tester.getTopLeft(find.byType(PopoverTrigger));
    expect(tester.getTopLeft(shown()), page + const Offset(-30, 24));
  });

  testWidgets('it enters and leaves in phases and stays while it leaves', (tester) async {
    final phases = <String>[];
    await tester.pumpWidget(app(onPhase: phases.add));
    await tester.tap(find.byType(PopoverTrigger));
    await tester.pump();
    await tester.pump();
    expect(shown(), findsOneWidget);
    expect(phases, ['entering']);
    await settle(tester);
    expect(phases, ['entering', 'entered']);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(phases.last, 'leaving');
    expect(shown(), findsOneWidget);
    await settle(tester);
    expect(phases, ['entering', 'entered', 'leaving', 'left']);
    expect(shown(), findsNothing);
  });

  testWidgets('the focus goes in, and back to the trigger', (tester) async {
    await tester.pumpWidget(app());
    await open(tester);
    expect(first.hasPrimaryFocus, isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await settle(tester);
    expect(
      tester.state<PopoverTriggerState>(find.byType(PopoverTrigger)).handle.focused,
      isTrue,
    );
  });

  testWidgets('a press outside closes it, one inside does not', (tester) async {
    await tester.pumpWidget(app());
    await open(tester);
    await tester.tapAt(tester.getBottomRight(shown()) - const Offset(5, 5));
    await settle(tester);
    expect(shown(), findsOneWidget);
    await tester.tapAt(const Offset(700, 500));
    await settle(tester);
    expect(shown(), findsNothing);
    // The trigger belongs to the layer: its press toggles once.
    await open(tester);
    expect(shown(), findsOneWidget);
    await tester.tap(find.byType(PopoverTrigger));
    await settle(tester);
    expect(shown(), findsNothing);
  });

  testWidgets('a focus outside closes it', (tester) async {
    await tester.pumpWidget(app());
    await open(tester);
    after.requestFocus();
    await settle(tester);
    expect(shown(), findsNothing);
    expect(after.hasPrimaryFocus, isTrue);
  });

  testWidgets('only the innermost layer closes', (tester) async {
    const inside = Key('inside');
    await tester.pumpWidget(app(
      inner: const PopoverRoot(
        child: Row(
          children: [
            PopoverTrigger(child: SizedBox(width: 20, height: 20)),
            PopoverContent(
              enterDuration: 0.0,
              leaveDuration: 0.0,
              child: SizedBox(key: inside, width: 50, height: 300),
            ),
          ],
        ),
      ),
    ));
    await open(tester);
    await tester.tap(find.byType(PopoverTrigger).last);
    await settle(tester);
    expect(find.byKey(inside), findsOneWidget);
    // This place is outside the outer layer and inside the inner one.
    await tester.tapAt(tester.getBottomLeft(find.byKey(inside)) + const Offset(5, -5));
    await settle(tester);
    expect(find.byKey(inside), findsOneWidget);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await settle(tester);
    expect(find.byKey(inside), findsNothing);
    expect(shown(), findsOneWidget);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await settle(tester);
    expect(shown(), findsNothing);
  });

  testWidgets('springs open it from its closed size and keep it until they rest', (tester) async {
    double opacity() => tester
        .widget<Opacity>(find.ancestor(of: shown(), matching: find.byType(Opacity)).first)
        .opacity;
    Future<void> show(bool open) => tester.pumpWidget(WidgetsApp(
      color: const Color(0xFF000000),
      home: Springs(open: open, child: const SizedBox(key: box, width: 40, height: 40)),
      pageRouteBuilder: <T>(settings, builder) => PageRouteBuilder<T>(
        settings: settings,
        pageBuilder: (context, _, __) => builder(context),
      ),
    ));
    await show(false);
    await tester.pumpAndSettle();
    expect(shown(), findsNothing);
    await show(true);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 16));
    await tester.pump(const Duration(milliseconds: 16));
    expect(opacity(), allOf(greaterThan(0), lessThan(0.9)));
    await tester.pumpAndSettle(const Duration(milliseconds: 16));
    expect(opacity(), 1);
    await show(false);
    await tester.pump(const Duration(milliseconds: 16));
    await tester.pump(const Duration(milliseconds: 16));
    expect(shown(), findsOneWidget);
    await tester.pumpAndSettle(const Duration(milliseconds: 16));
    expect(shown(), findsNothing);
  });
}
`
  );
  assert.deepEqual(
    [...new Set(warnings.map((message) => message.match(/without its (.+?)\./)[1]))],
    ['accessible hasPopup', 'accessible labelledBy', 'accessible describedBy']
  );
  if (!run) return;
  for (const [from, to, name] of [
    [
      'final flips =',
      'final flips = false &&',
      'it stands beside the trigger and keeps inside the page',
    ],
    [
      '._opened > top._opened) top',
      '._opened < top._opened) top',
      'only the innermost layer closes',
    ],
    ['...?widget.regions?.call()', '', 'a press outside closes it, one inside does not'],
    [
      '_from = widget.motion;',
      '_from = null;',
      'springs open it from its closed size and keep it until they rest',
    ],
  ])
    assert.deepEqual(run.mutant(from, to, 'proto_overlay.dart'), [name]);
});

test('the official Dialog keeps the page out and gives the focus back in the SDK', (t) => {
  const run = project(
    t,
    'dialog',
    compile(
      [
        ['DialogRoot', official('base/dialog/root')],
        ['DialogTrigger', official('base/dialog/trigger')],
        ['DialogMask', official('base/dialog/overlay')],
        ['DialogContent', official('base/dialog/content')],
      ],
      { onWarning() {} }
    ),
    `
const box = Key('box');
const maskBox = Key('mask');

void main() {
  late FocusNode before, first, last, after;
  var pressed = 0, inside = 0;
  setUp(() {
    pressed = inside = 0;
    before = FocusNode();
    first = FocusNode();
    last = FocusNode();
    after = FocusNode();
  });
  Widget stop(FocusNode node) =>
      Focus(focusNode: node, child: const SizedBox(width: 30, height: 20));

  Widget app({bool alert = false, bool passthrough = false, bool panel = true}) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => Overlay(
      initialEntries: [
        OverlayEntry(
          builder: (_) => Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              stop(before),
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => pressed++,
                child: const SizedBox(width: 60, height: 60),
              ),
              DialogRoot(
                alert: alert,
                child: Column(
                  children: [
                    const DialogTrigger(child: SizedBox(width: 60, height: 20)),
                    if (panel)
                      DialogContent(
                        child: Column(
                          key: box,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            stop(first),
                            GestureDetector(
                              behavior: HitTestBehavior.opaque,
                              onTap: () => inside++,
                              child: const SizedBox(width: 100, height: 60),
                            ),
                            stop(last),
                          ],
                        ),
                      ),
                    DialogMask(
                      passthrough: passthrough,
                      child: const SizedBox.expand(key: maskBox),
                    ),
                  ],
                ),
              ),
              stop(after),
            ],
          ),
        ),
      ],
    ),
  );

  Finder shown() => find.byKey(box);
  Future<void> settle(WidgetTester tester) async {
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pump();
  }
  Future<void> open(WidgetTester tester) async {
    await tester.tap(find.byType(DialogTrigger));
    await settle(tester);
  }

  testWidgets('it stands in the middle of the free space, above its mask', (tester) async {
    tester.view.viewInsets = const FakeViewPadding(bottom: 600);
    tester.view.padding = const FakeViewPadding(top: 120);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(app());
    await open(tester);
    // The page is 800 by 600, with 40 of bars on top and 200 of keyboard below.
    expect(tester.getCenter(shown()), const Offset(400, 220));
    expect(tester.getSize(find.byKey(maskBox)), const Size(800, 600));
    await tester.tapAt(const Offset(400, 220));
    await settle(tester);
    expect(inside, 1);
    expect(shown(), findsOneWidget);
  });

  testWidgets('a press on the mask closes it and reaches nothing below', (tester) async {
    for (final alert in [false, true]) {
      await tester.pumpWidget(app(alert: alert));
      await open(tester);
      await tester.tapAt(const Offset(20, 40));
      await settle(tester);
      expect(shown(), alert ? findsOneWidget : findsNothing);
      expect(pressed, 0);
      await tester.pumpWidget(const SizedBox.shrink());
    }
    await tester.pumpWidget(app(passthrough: true, panel: false));
    await open(tester);
    await tester.tapAt(const Offset(20, 40));
    expect(pressed, 1);
  });

  testWidgets('Tab goes round in it, and a focus outside comes back', (tester) async {
    await tester.pumpWidget(app());
    before.requestFocus();
    await open(tester);
    expect(first.hasPrimaryFocus, isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pump();
    expect(last.hasPrimaryFocus, isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pump();
    expect(first.hasPrimaryFocus, isTrue);
    after.requestFocus();
    await tester.pump();
    await tester.pump();
    expect(after.hasPrimaryFocus, isFalse);
    expect(shown(), findsOneWidget);
  });

  testWidgets('what had the focus gets it back', (tester) async {
    await tester.pumpWidget(app());
    before.requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pump();
    final trigger = FocusManager.instance.primaryFocus;
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await settle(tester);
    expect(first.hasPrimaryFocus, isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pump();
    await tester.pump();
    expect(shown(), findsOneWidget, reason: 'it leaves');
    expect(FocusManager.instance.primaryFocus, same(trigger));
    await settle(tester);
    expect(shown(), findsNothing);
    expect(FocusManager.instance.primaryFocus, same(trigger));
  });
}
`
  );
  if (!run) return;
  for (const [from, to, ...names] of [
    [
      'when widget.space',
      'when !widget.space',
      'it stands in the middle of the free space, above its mask',
      'a press on the mask closes it and reaches nothing below',
    ],
    [
      'for (final above in [false, true])',
      'for (final above in [true, false])',
      'it stands in the middle of the free space, above its mask',
    ],
    [
      '_scope.hasFocus) return;',
      '_scope.context != null) return;',
      'Tab goes round in it, and a focus outside comes back',
    ],
    ['!top || !widget.restores', 'top || !widget.restores', 'what had the focus gets it back'],
  ])
    assert.deepEqual(run.mutant(from, to, 'proto_overlay.dart'), names);
});

test('a root follows its path and turns back on it in the SDK', (t) => {
  const file = path.join(import.meta.dirname, '__flutter_paths_probe.proto.ts');
  const run = project(
    t,
    'paths',
    compile(
      [
        ['Falls', file, 'Falls'],
        ['Slides', file, 'Slides'],
      ],
      { sources: { [file]: PATHS } }
    ),
    `
const box = Key('box');
int taps = 0;

void main() {
  Widget layer({required bool open, String interrupt = 'reverse', bool still = false}) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (context, _) => MediaQuery(
      data: MediaQuery.of(context).copyWith(disableAnimations: still),
      child: Overlay.wrap(
        child: Falls(
          open: open,
          interrupt: interrupt,
          child: GestureDetector(
            onTap: () => taps++,
            child: const SizedBox(key: box, width: 100, height: 100, child: ColoredBox(color: Color(0xFFFFFFFF))),
          ),
        ),
      ),
    ),
  );
  // The page is 600 high, so the way is 210 long and ends at 250.
  double top(WidgetTester tester) => tester.getTopLeft(find.byKey(box)).dy;
  int alpha(WidgetTester tester) => tester.layers.whereType<OpacityLayer>().last.alpha!;
  Future<void> pass(WidgetTester tester, int ms) => tester.pump(Duration(milliseconds: ms));

  testWidgets('it comes along both channels and rests where its style puts it', (tester) async {
    await tester.pumpWidget(layer(open: false));
    await tester.pumpWidget(layer(open: true));
    await pass(tester, 0);
    expect(top(tester), 40);
    await pass(tester, 100);
    expect(top(tester), closeTo(145, 0.5));
    expect(alpha(tester), closeTo(128, 1));
    await tester.tapAt(Offset(400, top(tester) + 4));
    expect(taps, 1);
    await pass(tester, 100);
    await pass(tester, 0);
    expect(top(tester), 250);
    expect(alpha(tester), 255);
  });

  testWidgets('a change of mind goes back in the time that it took', (tester) async {
    await tester.pumpWidget(layer(open: false));
    await tester.pumpWidget(layer(open: true));
    await pass(tester, 0);
    await pass(tester, 60);
    final turned = top(tester);
    expect(turned, closeTo(103, 0.5));
    await tester.pumpWidget(layer(open: false));
    await pass(tester, 0);
    expect(top(tester), closeTo(turned, 0.5));
    await pass(tester, 30);
    expect(top(tester), closeTo(71.5, 0.5));
    await pass(tester, 31);
    await pass(tester, 0);
    expect(find.byKey(box), findsNothing);
  });

  testWidgets('it can end the way first, or skip it', (tester) async {
    for (final (interrupt, after) in [('wait', findsOneWidget), ('immediate', findsNothing)]) {
      await tester.pumpWidget(layer(open: false, interrupt: interrupt));
      await tester.pumpWidget(layer(open: true, interrupt: interrupt));
      await pass(tester, 0);
      await pass(tester, 200);
      await pass(tester, 0);
      await tester.pumpWidget(layer(open: false, interrupt: interrupt));
      if (interrupt == 'wait') {
        await pass(tester, 0);
        await pass(tester, 50);
        await tester.pumpWidget(layer(open: true, interrupt: interrupt));
        await pass(tester, 100);
        expect(top(tester), closeTo(250 - 157.5, 0.5), reason: 'it still leaves');
        await pass(tester, 50);
        await pass(tester, 0);
        await pass(tester, 0);
        await pass(tester, 100);
        expect(top(tester), closeTo(145, 0.5), reason: 'then it comes');
      } else {
        await pass(tester, 0);
        await pass(tester, 0);
      }
      expect(find.byKey(box), after);
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump(const Duration(seconds: 2));
    }
  });

  testWidgets('it takes no way when motion is reduced', (tester) async {
    await tester.pumpWidget(layer(open: false, still: true));
    await tester.pumpWidget(layer(open: true, still: true));
    await pass(tester, 0);
    await pass(tester, 0);
    expect(top(tester), 250);
  });

  testWidgets('a translation adds to the place, in shares of the root', (tester) async {
    Widget slides(bool open) => Align(
      alignment: Alignment.topLeft,
      child: Slides(open: open, child: const SizedBox(key: box, width: 40, height: 20)),
    );
    await tester.pumpWidget(slides(false));
    await tester.pumpWidget(slides(true));
    expect(tester.getTopLeft(find.byKey(box)).dx, 50);
    await pass(tester, 0);
    await pass(tester, 100);
    expect(tester.getTopLeft(find.byKey(box)).dx, closeTo(25, 0.5));
    await pass(tester, 100);
    await pass(tester, 0);
    expect(tester.getTopLeft(find.byKey(box)).dx, 0);
  });
}
`,
    {},
    ["import 'package:flutter/rendering.dart';"]
  );
  if (!run) return;
  for (const [from, to, ...names] of [
    ['if (last.start == to)', 'if (false)', 'a change of mind goes back in the time that it took'],
    [
      "widget.interrupt == 'wait') return;",
      'false) return;',
      'it can end the way first, or skip it',
    ],
  ])
    assert.deepEqual(run.mutant(from, to, 'proto_overlay.dart'), names);
});

test('a layer stands at a point or at its part, and changes between them, in the SDK', (t) => {
  const file = path.join(import.meta.dirname, '__flutter_bubble_probe.proto.ts');
  const source = path.join(import.meta.dirname, 'fixtures/authoring-parts/bubble.proto.ts.txt');
  const run = project(
    t,
    'point',
    compile(
      [
        ['BubbleRoot', file, 'Bubble'],
        ['Pin', file, 'Pin'],
        ['Panel', file, 'Panel'],
      ],
      { sources: { [file]: readFileSync(source, 'utf8') }, onWarning: () => {} }
    ),
    `
void main() {
  testWidgets('the point holds only while it is asked for', (tester) async {
    for (final atPoint in [false, true, false]) {
      await tester.pumpWidget(WidgetsApp(
        color: const Color(0xFF000000),
        builder: (_, __) => Overlay(initialEntries: [
          OverlayEntry(
            builder: (_) => ValueListenableBuilder(
              valueListenable: at,
              builder: (_, value, __) => Align(
                alignment: Alignment.topLeft,
                child: BubbleRoot(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Pin(child: SizedBox(width: 60, height: 20)),
                      Panel(
                        open: true, x: 300, y: 200, atPoint: value,
                        child: const SizedBox(key: box, width: 60, height: 40),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ]),
      ));
      at.value = atPoint;
      await tester.pump();
      await tester.pump();
      expect(tester.getTopLeft(find.byKey(box)), atPoint ? const Offset(300, 210) : const Offset(4, 30));
    }
  });
}

const box = Key('box');
final at = ValueNotifier(false);
`
  );
  if (run)
    assert.deepEqual(
      run.mutant('return widget.position!.anchor;', 'return null;', 'proto_overlay.dart'),
      ['the point holds only while it is asked for']
    );
});

/** A place with a menu of its own. It takes a request only while it is told to. */
const ZONE = `
import { createAnatomyFamily, definePrototype, asFocusable } from '@proto.ui/core/authoring';
import type { ContextMenuInputIntent } from '@proto.ui/core/authoring';
export const ZONE_FAMILY = createAnatomyFamily('zone-family', { roles: { root: {} } });
export default definePrototype({
  name: 'zone',
  setup(def) {
    def.anatomy.claim(ZONE_FAMILY, { role: 'root' });
    const props = def.props.define({
      disabled: { type: 'boolean', default: false },
      takes: { type: 'boolean', default: true },
    });
    const origin = def.state.define<string>('origin', { initialize: () => '' });
    const x = def.state.define<number>('x', { initialize: () => 0 });
    const y = def.state.define<number>('y', { initialize: () => 0 });
    const presses = def.state.define<number>('presses', { initialize: () => 0 });
    def.expose.state('origin', origin);
    def.expose.state('x', x);
    def.expose.state('y', y);
    def.expose.state('presses', presses);
    def.expose.method('focusSelf', asFocusable().focusSelf);
    def.event.on('press.commit', def.action('press', (run) => run.set(presses, run.get(presses) + 1)));
    def.view.contextMenuInput({
      anatomy: ZONE_FAMILY,
      inputRole: 'root',
      disabled: props.disabled,
      onIntent: def.action<[ContextMenuInputIntent], boolean>('ask', (run, intent) => {
        run.set(origin, intent.origin);
        run.set(x, intent.x);
        run.set(y, intent.y);
        return run.get(props.takes);
      }),
    });
    return (view) => view.el('div', {}, [view.slot()]);
  },
});
`;

test('a part is asked for its context menu by a right press, a long press and the keys, on Flutter', async (t) => {
  const file = path.resolve('zone.proto.ts');
  const run = project(
    t,
    'context_menu_input',
    compile([['Zone', file]], { sources: { [file]: ZONE } }),
    `
void main() {
  final outer = GlobalKey<ZoneState>(), inner = GlobalKey<ZoneState>();
  Widget page({bool disabled = false, bool takes = true}) => WidgetsApp(
        color: const Color(0xFF000000),
        builder: (_, __) => Align(
          alignment: Alignment.topLeft,
          child: Zone(
            key: outer,
            child: SizedBox(
              width: 200,
              height: 200,
              child: Align(
                alignment: Alignment.topLeft,
                child: Zone(
                  key: inner,
                  disabled: disabled,
                  takes: takes,
                  child: const SizedBox(width: 50, height: 40),
                ),
              ),
            ),
          ),
        ),
      );
  (String, double, double) asked(GlobalKey<ZoneState> key) {
    final zone = key.currentState!.handle;
    return (zone.origin, zone.x, zone.y);
  }
  const none = ('', 0.0, 0.0);
  Future<void> rightPress(WidgetTester tester) async {
    await tester.tapAt(const Offset(20, 10), buttons: kSecondaryButton, kind: PointerDeviceKind.mouse);
    await tester.pump();
  }

  testWidgets('the inner part takes a right press, or leaves it to the outer one', (tester) async {
    await tester.pumpWidget(page());
    await rightPress(tester);
    expect(asked(inner), ('pointer', 20.0, 10.0));
    expect(asked(outer), none);
    await tester.pumpWidget(page(takes: false));
    await rightPress(tester);
    expect(asked(outer), ('pointer', 20.0, 10.0));
  });

  testWidgets('a disabled part is not asked', (tester) async {
    await tester.pumpWidget(page(disabled: true));
    await rightPress(tester);
    expect(asked(inner), none);
    expect(asked(outer), ('pointer', 20.0, 10.0));
  });

  testWidgets('a finger that rests asks and does not press', (tester) async {
    await tester.pumpWidget(page());
    final finger = await tester.startGesture(const Offset(20, 10));
    await tester.pump(const Duration(milliseconds: 599));
    expect(asked(inner), none);
    await tester.pump(const Duration(milliseconds: 1));
    expect(asked(inner), ('long-press', 20.0, 10.0));
    expect(asked(outer), none);
    await finger.up();
    await tester.pump();
    expect(inner.currentState!.handle.presses, 0);
    await tester.tapAt(const Offset(20, 10));
    await tester.pump();
    expect(inner.currentState!.handle.presses, 1);
    // A mouse that rests asks for nothing.
    final mouse = await tester.startGesture(const Offset(100, 100), kind: PointerDeviceKind.mouse);
    await tester.pump(const Duration(seconds: 1));
    await mouse.up();
    expect(asked(outer), none);
  });

  testWidgets('the menu key and Shift+F10 ask at the lower left corner', (tester) async {
    await tester.pumpWidget(page());
    inner.currentState!.handle.focusSelf();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.f10);
    await tester.pump();
    expect(asked(inner), none);
    await tester.sendKeyEvent(LogicalKeyboardKey.contextMenu);
    await tester.pump();
    expect(asked(inner), ('keyboard', 0.0, 40.0));
    expect(asked(outer), none);
    await tester.pumpWidget(page(takes: false));
    await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.f10);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
    await tester.pump();
    expect(asked(outer), ('keyboard', 0.0, 200.0));
  });

  testWidgets('assistive technology can ask with its long press', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(page());
    tester.semantics.longPress(find.semantics.byAction(SemanticsAction.longPress).last);
    await tester.pump();
    expect(asked(inner).\$1, 'keyboard');
    handle.dispose();
  });
}
`,
    {},
    ["import 'package:flutter/gestures.dart';"]
  );
  if (!run) return;
  assert.deepEqual(run.mutant('|| _taken == event.pointer', '', 'proto_overlay.dart'), [
    'the inner part takes a right press, or leaves it to the outer one',
  ]);
});
