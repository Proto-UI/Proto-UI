// The timing that style tokens declare reaches a Flutter theme, which animates with it.
import assert from 'node:assert/strict';
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { flutter, sdk } from './fixtures/flutter-sdk.mjs';

test('the official Brutalist Button moves to its pressed style in the SDK', async (t) => {
  const env = sdk(t);
  if (!env) return;
  const { createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const { emitFlutter } = await import('@proto.ui/compiler/targets/flutter');
  const root = path.resolve(import.meta.dirname, '../../..');
  const fileName = path.join(root, 'packages/prototypes/brutalist/src/button/button.proto.ts');
  const program = createProtoProgram({
    rootNames: [fileName],
    project: path.join(root, 'tsconfig.json'),
  });
  const produced = produceComponentIR(program, { fileName, publicName: 'Button' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  writeFileSync(path.join(env.dir, 'lib/button.dart'), emitFlutter(produced.component));
  writeFileSync(
    path.join(env.dir, 'test/transition_test.dart'),
    `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/button.dart';
import 'package:ledger_probe/proto_support.dart';

void main() {
  test('a later token replaces an earlier one', () {
    (int, String) timing(String tokens) {
      final value = TokenTransition.of(tokens.split(' '));
      return (value.duration.inMilliseconds, '\${value.curve}');
    }

    const raised = 'transition-all duration-200 ease-[cubic-bezier(0.34,1.8,0.64,1)]';
    expect(timing(raised), (200, '\${const Cubic(0.34, 1.8, 0.64, 1)}'));
    expect(timing('\$raised duration-100 ease-out'), (100, '\${const Cubic(0, 0, 0.2, 1)}'));
    expect(timing('transition-[color,box-shadow] duration-[90ms]').\$1, 90);
    expect(timing('\$raised transition-none').\$1, 0);
    // A presence state is no transition.
    expect(timing('transition-present duration-200').\$1, 0);
  });

  Widget app({bool still = false}) => MediaQuery(
    data: MediaQueryData(disableAnimations: still),
    child: Directionality(
      textDirection: TextDirection.ltr,
      child: Center(
        // The theme knows only the press travel.
        child: TokenTheme.animated(
          animated: (tokens, transition, child) => AnimatedContainer(
            duration: transition.duration,
            curve: transition.curve,
            width: 80,
            height: 40,
            transform: Matrix4.translationValues(
              tokens.contains('translate-x-1') ? 4 : 0,
              0,
              0,
            ),
            child: child,
          ),
          child: const Button(),
        ),
      ),
    ),
  );
  double travel(WidgetTester tester) => tester
      .widget<Transform>(
        find.descendant(
          of: find.byType(AnimatedContainer),
          matching: find.byType(Transform),
        ).first,
      )
      .transform
      .getTranslation()
      .x;

  testWidgets('a press sinks and a release passes the rest position', (tester) async {
    await tester.pumpWidget(app());
    final press = await tester.startGesture(tester.getCenter(find.byType(Button)));
    await tester.pump();
    expect(travel(tester), 0);
    await tester.pump(const Duration(milliseconds: 40));
    expect(travel(tester), inExclusiveRange(0, 4));
    await tester.pump(const Duration(milliseconds: 60));
    expect(travel(tester), 4);

    await press.up();
    await tester.pump();
    var lowest = travel(tester);
    for (var i = 0; i < 20; i++) {
      await tester.pump(const Duration(milliseconds: 10));
      final now = travel(tester);
      if (now < lowest) lowest = now;
    }
    expect(lowest, lessThan(0));
    await tester.pumpAndSettle();
    expect(travel(tester), 0);
  });

  testWidgets('a press is immediate when animations are off', (tester) async {
    await tester.pumpWidget(app(still: true));
    final press = await tester.startGesture(tester.getCenter(find.byType(Button)));
    await tester.pump();
    expect(travel(tester), 4);
    await press.up();
    await tester.pumpAndSettle();
  });
}
`
  );
  env.ok(env.dart, ['analyze', '--fatal-infos']);
  env.ok(flutter, ['--suppress-analytics', 'test', '--no-pub', 'test/transition_test.dart']);
});

test('the native style records have the CSS size and move in the declared time', (t) => {
  const env = sdk(t);
  if (!env) return;
  for (const file of ['proto_style.dart', 'proto_layout.dart'])
    copyFileSync(
      path.join(import.meta.dirname, '../support/flutter', file),
      path.join(env.dir, 'lib', file)
    );
  writeFileSync(
    path.join(env.dir, 'test/style_transition_test.dart'),
    `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/proto_layout.dart';
import 'package:ledger_probe/proto_style.dart';
import 'package:ledger_probe/proto_support.dart';

const records = <String, dynamic>{
  'opacity-50': {'order': 0, 'set': {'opacity': 0.5}},
  'row': {'order': 0, 'set': {'display': 'flex', 'width': [256, 0], 'height': [80, 0]}},
  'list': {'order': 0, 'set': {'display': 'grid', 'width': [256, 0]}},
  'low': {'order': 0, 'set': {'maxHeight': [20, 0]}},
  'gone': {'order': 0, 'set': {'display': 'none'}},
  'front': {'order': 0, 'set': {'zIndex': 1, 'width': [40, 0]}},
  'over': {'order': 0, 'set': {'marginLeft': [-40, 0], 'width': [40, 0]}},
  'all': {'order': 0, 'set': {'width': [0, 1]}},
  'wide': {'order': 0, 'set': {'paddingLeft': [40, 0]}},
  'fixed': {'order': 0, 'set': {'width': [64, 0], 'height': [50, 0]}},
  'full': {'order': 0, 'set': {'width': [0, 1], 'height': [50, 0]}},
  'narrow': {'order': 0, 'set': {'maxWidth': [30, 0], 'maxHeight': [20, 0]}},
  'grows': {
    'order': 0,
    'set': {'flexGrow': 1, 'width': [10, 0], 'maxWidth': [20, 0], 'marginLeft': [5, 0], 'marginRight': [5, 0]},
  },
  'limits': {'order': 0, 'set': {'display': 'flex', 'width': [100, 0], 'columnGap': [20, 0]}},
  'half': {'order': 0, 'set': {'flexGrow': 1, 'maxWidth': [0, 0.5]}},
  'part': {'order': 0, 'set': {'flexGrow': 0.5, 'width': [20, 0]}},
  'share': {'order': 0, 'set': {'flexGrow': 1, 'flexBasis': [0, 0]}},
  'least': {'order': 1, 'set': {'minWidth': [60, 0]}},
  'broad': {'order': 0, 'set': {'width': [200, 0]}},
  'low-end': {'order': 0, 'set': {'marginTop': 'auto'}},
  'zero': {'order': 1, 'set': {'gridTracks': [[0], [10, 0]]}},
  'absolute': {'order': 0, 'set': {'position': 'absolute'}},
  'square': {'order': 0, 'set': {'height': [40, 0], 'aspectRatio': 1, 'flexShrink': 0}},
  'line': {'order': 0, 'set': {'fontSize': 20, 'lineHeight': [40, 0]}},
  'small': {'order': 1, 'set': {'fontSize': 10}},
  'pair': {'order': 0, 'set': {'display': 'grid', 'gridColumns': 2, 'height': [40, 0]}},
  'short': {'order': 2, 'set': {'height': [30, 0], 'minHeight': 'auto'}},
  'narrow-first': {'order': 1, 'set': {'gridTracks': [[50, 0], [1]], 'textShadow': <dynamic>[]}},
  'wide-first': {
    'order': 1,
    'set': {
      'gridTracks': [[90, 0], [1]],
      'textShadow': [{'inset': false, 'x': 0, 'y': 1, 'blur': 0, 'spread': 0, 'color': 0xff000000}],
    },
  },
  'centred': {'order': 1, 'set': {'gridColumns': 1, 'height': [80, 0], 'alignItems': 'center'}},
  'self-auto': {'order': 2, 'set': {'alignSelf': 'auto'}},
  'w-15': {'order': 1, 'set': {'width': [15, 0]}},
  'inline-block': {'order': 0, 'set': {'display': 'inline-block'}},
  'raised': {'order': 0, 'set': {'zIndex': 10}},
  'relative': {'order': 1, 'set': {'position': 'relative'}},
  'clip-x': {'order': 0, 'set': {'overflowX': 'clip', 'width': [20, 0], 'height': [20, 0]}},
  'inline-grid': {'order': 0, 'set': {'display': 'inline-grid'}},
  'fixed-first': {'order': 1, 'set': {'gridTracks': [[50, 0], [2], [1]]}},
  'on-baseline': {'order': 2, 'set': {'alignItems': 'baseline'}},
  'two-columns': {'order': 1, 'set': {'gridColumns': 2}},
  'text-10': {'order': 0, 'set': {'fontSize': 10, 'lineHeight': [10, 0]}},
  'text-30': {'order': 0, 'set': {'fontSize': 30, 'lineHeight': [30, 0]}},
  'gone-red': {'order': 0, 'set': {'clip': 'all', 'background': 0xffff0000}},
  'shrinks': {'order': 1, 'set': {'flexShrink': 1}},
  'capital': {'order': 0, 'set': {'textTransform': 'capitalize'}},
  'fixed-pair': {'order': 1, 'set': {'gridTracks': [[20, 0], [20, 0]]}},
  'around': {'order': 1, 'set': {'justifyContent': 'space-around'}},
  'apart': {'order': 1, 'set': {'justifyContent': 'space-between'}},
  'to-end': {'order': 0, 'set': {'textAlign': 'right'}},
  'one-line': {'order': 0, 'set': {'whiteSpace': 'nowrap'}},
  'as-written': {'order': 0, 'set': {'whiteSpace': 'pre-wrap'}},
  'half-high': {'order': 0, 'set': {'height': [0, 0.5]}},
  'block': {'order': 0, 'set': {'width': [100, 0]}},
  'up': {'order': 0, 'set': {'marginTop': [-10, 0]}},
  'middle': {
    'order': 0,
    'set': {'display': 'flex', 'alignItems': 'center', 'justifyContent': 'center', 'minHeight': [80, 0]},
  },
  'column': {'order': 1, 'set': {'flexDirection': 'column'}},
  'tall': {'order': 0, 'set': {'display': 'grid', 'width': [100, 0], 'height': [80, 0]}},
  'offset': {'order': 0, 'set': {'background': 0xffffffff, 'ringOffsetWidth': 2}},
  'ring': {'order': 0, 'set': {'ringWidth': 2, 'ringFallback': 0xff0000ff}},
  'moved': {'order': 0, 'set': {'translateX': [16, 0], 'scaleX': 0.5, 'scaleY': 0.5}},
  'transition-all': {'order': 0, 'set': <String, dynamic>{}},
  'transition-opacity': {'order': 0, 'set': <String, dynamic>{}},
  'duration-200': {'order': 0, 'set': <String, dynamic>{}},
  'ease-linear': {'order': 0, 'set': <String, dynamic>{}},
};

void main() {
  Widget app(
    List<String> tokens, {
    bool still = false,
    Widget child = const SizedBox(width: 10, height: 10),
  }) => MediaQuery(
    data: MediaQueryData(disableAnimations: still),
    child: Directionality(
      textDirection: TextDirection.ltr,
      child: ProtoStyleTheme(
        styles: const ProtoStyles(records, Brightness.light),
        child: Center(
          child: TokenStyle(
            tokens: tokens,
            child: child,
          ),
        ),
      ),
    ),
  );
  double opacity(WidgetTester tester) =>
      tester.widgetList<Opacity>(find.byType(Opacity)).firstOrNull?.opacity ?? 1;
  const timed = ['transition-opacity', 'duration-200', 'ease-linear'];

  testWidgets('only the named property moves', (tester) async {
    await tester.pumpWidget(app(timed));
    await tester.pumpWidget(app([...timed, 'opacity-50', 'wide']));
    await tester.pump(const Duration(milliseconds: 100));
    expect(opacity(tester), closeTo(0.75, 0.01));
    expect(tester.getSize(find.byType(TokenStyle)).width, 50);
    await tester.pumpAndSettle();
    expect(opacity(tester), 0.5);
  });

  testWidgets('a box is scaled before it is moved', (tester) async {
    await tester.pumpWidget(app(const []));
    final rest = tester.getCenter(find.byType(SizedBox));
    await tester.pumpWidget(app(const ['moved']));
    expect(tester.getCenter(find.byType(SizedBox)), rest + const Offset(16, 0));
  });

  testWidgets('a size does not collapse on its way from pixels to a share', (tester) async {
    const timed = ['transition-all', 'duration-200', 'ease-linear'];
    await tester.pumpWidget(app(const [...timed, 'fixed']));
    await tester.pumpWidget(app(const [...timed, 'full']));
    await tester.pump(const Duration(milliseconds: 100));
    expect(tester.getSize(find.byType(TokenStyle)).width, 800);
    await tester.pumpAndSettle();
  });

  testWidgets('a motion takes the opacity of the root over at once', (tester) async {
    Widget fading(double opacity) => app(
      const [],
      child: ProtoRootMotion(
        response: 0.3,
        damping: 1,
        opacity: opacity,
        child: const TokenStyle(
          tokens: [...timed, 'opacity-50'],
          motionRoot: true,
          child: SizedBox(width: 10, height: 10),
        ),
      ),
    );
    double root() => tester
        .widgetList<Opacity>(
          find.descendant(of: find.byType(TokenStyle).last, matching: find.byType(Opacity)),
        )
        .fold(1, (all, box) => all * box.opacity);
    await tester.pumpWidget(fading(1));
    expect(root(), 0.5);
    await tester.pumpWidget(fading(0.2));
    await tester.pump(const Duration(milliseconds: 16));
    await tester.pump(const Duration(milliseconds: 16));
    expect(tester.takeException(), isNull);
    expect(root(), 1);
    await tester.pumpAndSettle();
    await tester.pumpWidget(fading(1));
    await tester.pumpAndSettle();
    expect(root(), 0.5);
  });

  testWidgets('a row gives shares of its own width and stretches its children', (tester) async {
    await tester.pumpWidget(
      app(
        const ['row'],
        child: const ProtoFlow(
          children: [TokenStyle(tokens: ['all'], child: SizedBox(height: 10))],
        ),
      ),
    );
    expect(tester.getSize(find.byType(TokenStyle).last), const Size(256, 80));
    await tester.pumpWidget(
      app(
        const ['row'],
        child: const ProtoFlow(children: [TokenStyle(tokens: ['low'], child: SizedBox(width: 10))]),
      ),
    );
    expect(tester.getSize(find.byType(TokenStyle).last), const Size(10, 20));
  });

  testWidgets('an item grows up to its maximum, without its margins', (tester) async {
    await tester.pumpWidget(
      app(
        const ['row'],
        child: const ProtoFlow(children: [TokenStyle(tokens: ['grows'], child: SizedBox())]),
      ),
    );
    expect(tester.getSize(find.byType(TokenStyle).last).width, 20);
  });

  testWidgets('a container places its children as CSS does', (tester) async {
    Future<Rect> last(List<String> tokens, List<Widget> children) async {
      await tester.pumpWidget(app(tokens, child: ProtoFlow(children: children)));
      final origin = tester.getTopLeft(find.byType(TokenStyle).first);
      final box = tester.renderObject<RenderBox>(find.byType(SizedBox).last);
      return (box.localToGlobal(Offset.zero) - origin) & box.size;
    }

    const box = SizedBox(width: 10, height: 10);
    const plain = TokenStyle(tokens: [], child: SizedBox(height: 20));
    // A limit in percent is a share of the container and not of the room beside the gaps.
    final half = await last(
      ['limits'],
      [const TokenStyle(tokens: ['half'], child: SizedBox(height: 10)), box],
    );
    expect(half.left, 70);
    Future<double> width(List<List<String>> items) async {
      await last(['limits'], [
        for (final tokens in items) TokenStyle(tokens: tokens, child: const SizedBox(height: 10)),
      ]);
      return tester.getSize(find.byType(TokenStyle).last).width;
    }

    // Half a share leaves the other half of the room.
    expect(await width([['part']]), 60);
    // The room is shared from the base size, and a minimum takes from the others.
    expect(await width([['share', 'least'], ['share']]), 20);
    // A stated width shrinks down to the content.
    expect(await width([['broad']]), 100);
    // A ratio gives a width to an item that states its height.
    expect(await width([['square']]), 40);
    // And it keeps the item from shrinking below that width.
    await last(['middle', 'w-15'], [
      const TokenStyle(tokens: ['square', 'shrinks'], child: SizedBox()),
    ]);
    expect(tester.getSize(find.byType(TokenStyle).last).width, 40);
    // A grid without a width takes its fixed tracks, and shares that hold the widest item.
    const wide = SizedBox(width: 30, height: 10);
    const grids = TokenStyle(
      tokens: ['inline-grid', 'fixed-first'],
      child: ProtoFlow(children: [box, wide, box]),
    );
    await last(['block'], [grids]);
    expect(tester.getSize(find.byType(TokenStyle).last).width, 95);
    // A negative margin makes neighbours overlap.
    final up = await last(
      ['block'],
      [plain, const TokenStyle(tokens: ['up'], child: SizedBox(height: 20))],
    );
    expect(up.top, 10);
    // A minimum height is room for the alignment, across a row and along a column.
    expect((await last(['middle'], [box])).top, 35);
    expect((await last(['middle', 'column'], [box])).top, 35);
    // An auto margin takes the free room, so the item is not stretched into it.
    const end = TokenStyle(tokens: ['low-end'], child: box);
    expect((await last(['row'], [end])).top, 70);
    expect((await last(['tall'], [end])).top, 70);
    // A track without a weight has no width.
    expect((await last(['tall', 'zero'], [box, box])).left, 0);
    // Fixed tracks share the room that they leave.
    expect((await last(['tall', 'fixed-pair', 'around'], [box, box])).left, 65);
    expect((await last(['tall', 'fixed-pair', 'apart'], [box, box])).left, 80);
    // An absolute box without a place rests where the flow would put it.
    const free = TokenStyle(tokens: ['absolute'], child: box);
    expect((await last(['middle'], [free])).top, 35);
    expect((await last(['block'], [plain, free])).top, 20);
    // A column shrinks a grid down to its rows, and not to all its items.
    const two = [SizedBox(width: 10, height: 20), SizedBox(width: 10, height: 20)];
    final grid = const TokenStyle(tokens: ['pair'], child: ProtoFlow(children: two));
    await last(['middle', 'column', 'short'], [grid]);
    expect(tester.getSize(find.byType(TokenStyle).last).height, closeTo(30, 0.01));
    // An item without an alignment of its own takes the one of the grid.
    const mid = TokenStyle(tokens: ['self-auto'], child: SizedBox(width: 10, height: 10));
    expect((await last(['pair', 'centred'], [mid])).top, 35);
    // A box without line breaks keeps its inline boxes on one line.
    const inline = TokenStyle(tokens: ['inline-block'], child: box);
    expect((await last(['block', 'w-15'], [inline, inline])).left, 0);
    expect((await last(['block', 'w-15', 'one-line'], [inline, inline])).left, 10);
    // The inline boxes take the alignment of a box farther out.
    const around = TokenStyle(tokens: ['fixed'], child: ProtoFlow(children: [inline]));
    final alone = (await last(['block'], [around])).left;
    expect(alone, 0);
    final ended = (await last(['block', 'to-end'], [around])).left;
    expect(ended, tester.getSize(find.byType(TokenStyle).at(1)).width - 10);
    // The rows of a grid fill its height.
    await last(['tall'], [const TokenStyle(tokens: [], child: box)]);
    expect(tester.getSize(find.byType(TokenStyle).last).height, closeTo(80, 0.01));
    await last(['tall'], [const TokenStyle(tokens: ['half-high'], child: box)]);
    expect(tester.getSize(find.byType(TokenStyle).last).height, closeTo(40, 0.01));
  });

  testWidgets('a box is over its neighbours and clips as in CSS', (tester) async {
    var seen = '';
    Widget box(String name, List<String> tokens) => TokenStyle(
      tokens: tokens,
      child: Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: (_) => seen = name,
        child: const SizedBox(width: 20, height: 20),
      ),
    );
    Future<String> front(List<String> tokens) async {
      final items = [box('first', tokens), box('second', const ['up'])];
      await tester.pumpWidget(app(const ['block'], child: ProtoFlow(children: items)));
      final corner = tester.getTopLeft(find.byType(TokenStyle).first);
      await tester.tapAt(corner + const Offset(5, 15));
      return seen;
    }

    expect(await front(const ['raised']), 'second');
    expect(await front(const ['raised', 'relative']), 'first');
    expect(await front(const ['relative']), 'first');
    // A box that is clipped away takes no pointer.
    expect(await front(const ['relative', 'gone-red']), 'second');

    await tester.pumpWidget(app(const ['clip-x']));
    final open = isPathThat(includes: const [Offset(5, 50)], excludes: const [Offset(50, 5)]);
    expect(find.byType(ProtoBox), paints..clipPath(pathMatcher: open));
  });

  testWidgets('the texts of a grid row stand on one line', (tester) async {
    const row = ProtoFlow(
      children: [
        TokenStyle(tokens: ['text-10'], child: ProtoText('a')),
        TokenStyle(tokens: ['text-30'], child: ProtoText('b')),
      ],
    );
    await tester.pumpWidget(
      app(const ['inline-grid', 'two-columns', 'on-baseline'], child: row),
    );
    double line(String text) {
      final box = tester.renderObject<RenderBox>(find.text(text));
      final base = box.getDryBaseline(box.constraints, TextBaseline.alphabetic)!;
      return box.localToGlobal(Offset.zero).dy + base;
    }

    expect(line('a'), closeTo(line('b'), 0.01));

    // A box that is clipped away has no background either.
    await tester.pumpWidget(app(const ['gone-red']));
    expect(find.byType(ProtoBox), paintsNothing);
  });

  testWidgets('a line height in pixels stays for smaller text', (tester) async {
    await tester.pumpWidget(
      app(['line'], child: const TokenStyle(tokens: ['small'], child: ProtoText('x'))),
    );
    expect(tester.getSize(find.byType(ProtoText)).height, 40);
  });

  testWidgets('a text joins its spaces unless it keeps them', (tester) async {
    Future<String?> shown(
      String mode, [
      String words = ' first\\nsecond  third ',
    ]) async {
      final text = ProtoText(words, alone: true);
      await tester.pumpWidget(app([mode], child: text));
      return tester.widget<Text>(find.byType(Text)).data;
    }

    expect(await shown('one-line'), 'first second third');
    expect(await shown('capital', "(it's) well-known 3d a/b"), "(It's) Well-Known 3d A/B");
    expect(await shown('as-written'), ' first\\nsecond  third ');
  });

  testWidgets('the tracks of a grid change at once in a transition', (tester) async {
    const timed = ['tall', 'transition-all', 'duration-200'];
    const cells = ProtoFlow(children: [SizedBox(width: 10, height: 10), ProtoText('x')]);
    await tester.pumpWidget(app(const [...timed, 'narrow-first'], child: cells));
    await tester.pumpWidget(app(const [...timed, 'wide-first'], child: cells));
    await tester.pump(const Duration(milliseconds: 100));
    final start = tester.getTopLeft(find.byType(TokenStyle)).dx;
    expect(tester.getTopLeft(find.byType(ProtoText)).dx - start, 90);
    await tester.pumpAndSettle();
  });

  testWidgets('a ring offset shows only with a ring', (tester) async {
    Future<void> draws(List<String> tokens, int boxes) async {
      await tester.pumpWidget(app(tokens));
      expect(find.byType(ProtoBox), paintsExactlyCountTimes(#drawRRect, boxes));
    }

    await draws(['offset'], 1);
    await draws(['offset', 'ring'], 3);
  });

  testWidgets('the box in front takes the press', (tester) async {
    final pressed = <String>[];
    Widget part(String name) => TokenStyle(
      tokens: [name],
      child: GestureDetector(
        onTap: () => pressed.add(name),
        behavior: HitTestBehavior.opaque,
        child: const SizedBox(height: 80),
      ),
    );
    await tester.pumpWidget(
      app(const ['row'], child: ProtoFlow(children: [part('front'), part('over')])),
    );
    await tester.tapAt(tester.getTopLeft(find.byType(TokenStyle).first) + const Offset(20, 20));
    expect(pressed, ['front']);
  });

  testWidgets('a change of style keeps the state of the content', (tester) async {
    final builds = <State>{};
    final child = StatefulBuilder(
      builder: (context, _) {
        builds.add((context as StatefulElement).state);
        return const SizedBox(width: 10, height: 10);
      },
    );
    for (final tokens in [<String>[], ['opacity-50'], ['moved'], ['gone'], <String>[]]) {
      await tester.pumpWidget(app(tokens, child: child));
    }
    expect(builds, hasLength(1));
  });

  testWidgets('a stretched box grows with its content', (tester) async {
    final height = ValueNotifier(10.0);
    await tester.pumpWidget(
      app(
        const ['list'],
        child: ProtoFlow(
          children: [
            TokenStyle(
              tokens: const ['all'],
              child: ValueListenableBuilder(
                valueListenable: height,
                builder: (_, value, child) => SizedBox(height: value),
              ),
            ),
          ],
        ),
      ),
    );
    height.value = 50;
    await tester.pump();
    expect(tester.getSize(find.byType(TokenStyle).last).height, closeTo(50, 0.01));
  });

  testWidgets('a maximum limits a size', (tester) async {
    await tester.pumpWidget(app(const ['full', 'narrow']));
    expect(tester.getSize(find.byType(TokenStyle)), const Size(30, 20));
  });

  testWidgets('without a transition, or with reduced motion, it changes at once', (tester) async {
    await tester.pumpWidget(app(const []));
    await tester.pumpWidget(app(const ['opacity-50']));
    expect(opacity(tester), 0.5);
    await tester.pumpWidget(app(timed, still: true));
    await tester.pumpWidget(app([...timed, 'opacity-50'], still: true));
    expect(opacity(tester), 0.5);
  });
}
`
  );
  env.ok(flutter, ['--suppress-analytics', 'test', '--no-pub', 'test/style_transition_test.dart']);
});
