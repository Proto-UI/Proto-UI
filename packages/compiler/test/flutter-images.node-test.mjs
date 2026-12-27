// The official Image parts and the glyphs that fill their box, run by the real SDK.
import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

const libraries = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'];
const title = (id) => id.replace(/(?:^|[-/])(\w)/g, (_, letter) => letter.toUpperCase());

test('the official Image parts follow the request of the current source in the SDK', async (t) => {
  const files = compile(
    libraries.map((library) => [`${title(library)}Image`, official(`${library}/image/root`)])
  );
  const run = project(
    t,
    'images',
    files,
    `
import 'package:ledger_probe/proto_support.dart';
import 'dart:async';
import 'dart:ui' as ui;

/// Answers for a source when the test says so.
final class Request {
  final answer = Completer<ImageInfo>();
  Request(String source) {
    imageCache.putIfAbsent(NetworkImage(source), () => OneFrameImageStreamCompleter(answer.future));
  }
}

void main() {
  late List<String> log;
  setUp(() {
    log = [];
    imageCache.clear();
    imageCache.clearLiveImages();
  });
  Widget framed(Widget child) => Directionality(
    textDirection: TextDirection.ltr,
    child: Align(alignment: Alignment.topLeft, child: child),
  );
  Widget image(String source, {String alt = 'A lake', String mode = 'informative'}) => framed(
    BaseImage(
      source: source,
      alternativeText: alt,
      a11yMode: mode,
      onLoadingStatusChange: (change) =>
          log.add('\${change.source}: \${change.previousStatus} > \${change.status}'),
    ),
  );
  Future<ImageInfo> picture(WidgetTester tester) async => ImageInfo(
    image: (await tester.runAsync(() async {
      final recorder = ui.PictureRecorder();
      Canvas(recorder).drawRect(const Rect.fromLTWH(0, 0, 4, 2), Paint());
      return recorder.endRecording().toImage(4, 2);
    }))!,
  );

  testWidgets('a request loads once and its picture shows', (tester) async {
    final request = Request('https://a.test/a.png');
    await tester.pumpWidget(image('https://a.test/a.png'));
    expect(log, ['https://a.test/a.png: idle > loading']);
    request.answer.complete(await picture(tester));
    await tester.pumpAndSettle();
    expect(log.last, 'https://a.test/a.png: loading > loaded');
    expect(log, hasLength(2));
    expect(tester.widget<RawImage>(find.byType(RawImage)).image, isNotNull);
    expect(tester.getSize(find.byType(RawImage)), const Size(4, 2));
  });
  testWidgets('a request that fails says so and throws nothing', (tester) async {
    final request = Request('https://a.test/a.png');
    await tester.pumpWidget(image('https://a.test/a.png'));
    request.answer.completeError('gone');
    await tester.pumpAndSettle();
    expect(log.last, 'https://a.test/a.png: loading > error');
    expect(tester.takeException(), isNull);
  });
  testWidgets('a replaced request is silent', (tester) async {
    final first = Request('https://a.test/a.png');
    final second = Request('https://a.test/b.png');
    await tester.pumpWidget(image('https://a.test/a.png'));
    await tester.pumpWidget(image('https://a.test/b.png'));
    first.answer.complete(await picture(tester));
    await tester.pumpAndSettle();
    expect(log, ['https://a.test/a.png: idle > loading']);
    second.answer.complete(await picture(tester));
    await tester.pumpAndSettle();
    expect(log.last, 'https://a.test/b.png: loading > loaded');
  });
  testWidgets('a cached picture is loaded after one frame', (tester) async {
    Request('https://a.test/a.png').answer.complete(await picture(tester));
    await tester.pump();
    await tester.pumpWidget(image('https://a.test/a.png'));
    expect(log, [
      'https://a.test/a.png: idle > loading',
      'https://a.test/a.png: loading > loaded',
    ]);
  });
  testWidgets('without valid text there is no request', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(image('https://a.test/a.png', alt: ''));
    await tester.pumpWidget(image('https://a.test/a.png', mode: 'decorative'));
    expect(find.byType(Image), findsNothing);
    expect(log, isEmpty);
    await tester.pumpWidget(image('https://a.test/a.png', alt: '', mode: 'decorative'));
    expect(find.byType(Image), findsOneWidget);
    expect(find.bySemanticsLabel('A lake'), findsNothing);
    await tester.pumpWidget(image('https://a.test/a.png'));
    expect(
      tester.getSemantics(find.bySemanticsLabel('A lake')),
      matchesSemantics(isImage: true, label: 'A lake'),
    );
    semantics.dispose();
  });
  testWidgets('a styled image keeps its tokens around the picture', (tester) async {
    for (final part in [
      const BrutalistImage(source: 's', alternativeText: 'A lake'),
      const DuostrapImage(source: 's', alternativeText: 'A lake'),
      const LiquidGlassImage(source: 's', alternativeText: 'A lake'),
      const ShadcnImage(source: 's', alternativeText: 'A lake'),
    ]) {
      final styles = <List<String>>[];
      await tester.pumpWidget(
        framed(
          TokenTheme(
            style: (tokens, child) {
              styles.add(tokens);
              return child;
            },
            child: part,
          ),
        ),
      );
      expect(styles.last, isNotEmpty, reason: '\$part');
      expect(find.descendant(of: find.byType(TokenStyle), matching: find.byType(Image)), findsOneWidget);
    }
  });
}
`
  );
  if (!run) return;
  assert.deepEqual(run.mutant('    _retire?.call();\n    _retire = null;\n', ''), [
    'a replaced request is silent',
  ]);
  assert.deepEqual(run.mutant('building ? _afterFrame(finish) : finish();', 'finish();'), [
    'a cached picture is loaded after one frame',
  ]);
  assert.deepEqual(
    run.mutant("widget.alt.trim().isEmpty == widget.decorative ? widget.src : ''", 'widget.src'),
    ['without valid text there is no request']
  );
});

test('a drawing of 100% by 100% fills the box of its parent in the SDK', async (t) => {
  const glyph = '/virtual/glyph.proto.ts';
  const files = compile(
    [
      ['Glyph', glyph, 'default'],
      ...['brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
        [`${title(library)}Indicator`, official(`${library}/checkbox/indicator`)],
      ]),
    ],
    {
      sources: {
        [glyph]: `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } },
  name: 'glyph',
  setup() {
    return (r) => r.svg.root(
      { viewBox: '0 0 20 10', width: '100%', height: '100%' },
      [r.svg.rect({ x: 0, y: 0, width: 20, height: 10 })]
    );
  },
});
`,
      },
    }
  );
  const run = project(
    t,
    'glyphs',
    files,
    `
import 'package:ledger_probe/proto_support.dart';

void main() {
  Future<Size> size(WidgetTester tester, Widget Function(Widget) box) async {
    await tester.pumpWidget(
      Directionality(textDirection: TextDirection.ltr, child: box(const Glyph())),
    );
    expect(tester.takeException(), isNull);
    return tester.getSize(find.descendant(of: find.byType(Glyph), matching: find.byType(CustomPaint)));
  }

  testWidgets('it fills a box and follows its ratio where there is no end', (tester) async {
    Widget box(double width, double height, Widget child) =>
        Center(child: SizedBox(width: width, height: height, child: child));
    expect(await size(tester, (child) => box(60, 60, child)), const Size(60, 60));
    expect(await size(tester, (child) => box(60, 60, Center(child: child))), const Size(60, 60));
    expect(
      await size(tester, (child) => box(60, 90, Column(children: [child]))),
      const Size(60, 30),
    );
  });
  testWidgets('the official Checkbox glyphs fill their token box', (tester) async {
    for (final part in const [BrutalistIndicator(), DuostrapIndicator(), ShadcnIndicator()])
      for (final checked in [false, true]) {
        await tester.pumpWidget(
          Center(
            child: Directionality(
              textDirection: TextDirection.ltr,
              child: checkboxContext.provideValue(
                value: CheckboxContextData0(checked: checked, disabled: false, indeterminate: false),
                child: TokenTheme(
                  style: (_, child) => SizedBox.square(dimension: 14, child: child),
                  child: part,
                ),
              ),
            ),
          ),
        );
        final glyph = find.descendant(
          of: find.byWidget(part),
          matching: find.byType(CustomPaint),
        );
        expect(tester.getSize(glyph), const Size.square(14), reason: '\$part');
        expect(tester.renderObject(glyph), checked ? (paints..path()) : isNot(paints..path()));
      }
  });
  testWidgets('a glyph is centred in its box', (tester) async {
    await size(tester, (child) => Center(child: SizedBox.square(dimension: 60, child: child)));
    expect(
      tester.renderObject(find.descendant(of: find.byType(Glyph), matching: find.byType(CustomPaint))),
      paints..translate(x: 0, y: 15)..scale(x: 3)..rect(rect: const Rect.fromLTWH(0, 0, 20, 10)),
    );
  });
}
`
  );
  if (!run) return;
  const center = /Center\(child: (AspectRatio\(aspectRatio: \S+\))\)/;
  assert.match(files['glyph.dart'], center);
  assert.deepEqual(run.failing({ 'glyph.dart': files['glyph.dart'].replace(center, '$1') }), [
    'it fills a box and follows its ratio where there is no end',
  ]);
});
