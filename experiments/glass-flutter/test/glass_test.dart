import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:glass_flutter/glass.dart';

const part = Rect.fromLTWH(110, 90, 180, 110);
const lens = Offset(200, 145), rim = Offset(200, 88), corner = Offset(25, 20);

typedef Shot = ({ByteData raw, int width});
List<int> at(Shot shot, Offset p) => [
  for (var c = 0; c < 4; c++) shot.raw.getUint8((p.dy.toInt() * shot.width + p.dx.toInt()) * 4 + c),
];

/// Pixels with a channel that differs by more than 8 levels.
int different(Shot a, Shot b) => [
  for (var i = 0; i < a.raw.lengthInBytes; i += 4)
    if ([0, 1, 2].any((c) => (a.raw.getUint8(i + c) - b.raw.getUint8(i + c)).abs() > 8)) i,
].length;

void main() {
  final impeller = ui.ImageFilter.isShaderFilterSupported;

  Future<ui.FragmentProgram> load(WidgetTester tester) async =>
      (await tester.runAsync(() => ui.FragmentProgram.fromAsset('shaders/lens.frag')))!;

  /// Paints [over] on the stripes in a view of 400 x 300 and saves the picture under out/.
  Future<Shot> shoot(WidgetTester tester, String name, List<Widget> over, {GlobalKey? back}) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(400, 300);
    addTearDown(tester.view.reset);
    final all = GlobalKey();
    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: RepaintBoundary(
          key: all,
          child: Stack(
            children: [
              Positioned.fill(
                child: RepaintBoundary(
                  key: back,
                  child: CustomPaint(painter: Backdrop()),
                ),
              ),
              ...over,
            ],
          ),
        ),
      ),
    );
    return (await tester.runAsync(() async {
      final boundary = all.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final image = await boundary.toImage();
      final png = (await image.toByteData(format: ui.ImageByteFormat.png))!;
      File('out/$name.png')
        ..createSync(recursive: true)
        ..writeAsBytesSync(png.buffer.asUint8List());
      return (raw: (await image.toByteData())!, width: image.width);
    }))!;
  }

  Glass glass(
    ui.FragmentProgram p, {
    double outset = 48,
    double mode = 0,
    Offset by = Offset.zero,
  }) => Glass(p, part: part.shift(by), outset: outset, mode: mode, texture: part.shift(by));

  testWidgets('Skia refuses a backdrop shader', skip: impeller, (tester) async {
    final program = await load(tester);
    expect(() => ui.ImageFilter.shader(program.fragmentShader()), throwsUnsupportedError);
  });

  testWidgets('the rim outside the part needs a larger filter region', skip: !impeller, (
    tester,
  ) async {
    final program = await load(tester);
    final plain = await shoot(tester, 'plain', []);
    final outside = await shoot(tester, 'outside', [glass(program)]);
    final inside = await shoot(tester, 'inside', [glass(program, outset: 0)]);
    expect(at(outside, rim), [255, 51, 51, 255]);
    expect(at(inside, rim), at(plain, rim));
    expect(at(inside, lens), at(outside, lens));
    expect(at(outside, lens), isNot(at(plain, lens)));
  });

  testWidgets('coordinates belong to the whole texture, not to the part', skip: !impeller, (
    tester,
  ) async {
    final program = await load(tester);
    for (final by in const [Offset.zero, Offset(60, 40)]) {
      final shot = await shoot(tester, 'coordinates-${by.dx}', [
        Transform.translate(
          offset: by,
          child: Stack(children: [glass(program, mode: 1)]),
        ),
      ]);
      final [r, g, ...] = at(shot, const Offset(230, 160));
      expect(r / 255 * 400, closeTo(230.5, 2));
      expect(g / 255 * 300, closeTo(160.5, 2));
    }
    await shoot(tester, 'moved', [
      Transform.translate(
        offset: const Offset(60, 40),
        child: Stack(children: [glass(program)]),
      ),
    ]);
    await shoot(tester, 'two', [glass(program), glass(program, by: const Offset(70, 50))]);
  });

  testWidgets('a clip that saves a layer loses the rest of that layer', skip: !impeller, (
    tester,
  ) async {
    final program = await load(tester);
    final blur = Positioned.fromRect(
      rect: part,
      child: ClipRect(
        child: BackdropFilter(
          filter: ui.ImageFilter.blur(sigmaX: 4, sigmaY: 4),
          child: const SizedBox.expand(),
        ),
      ),
    );
    final white = Positioned.fromRect(
      rect: part,
      child: const ColoredBox(color: Color(0xFFFFFFFF)),
    );
    for (final (name, clip, child, alpha) in [
      ('layer-shader', Clip.antiAliasWithSaveLayer, glass(program), 0),
      ('layer-blur', Clip.antiAliasWithSaveLayer, blur, 0),
      ('layer-plain', Clip.antiAliasWithSaveLayer, white, 255),
      ('clip-shader', Clip.antiAlias, glass(program), 255),
    ]) {
      final shot = await shoot(tester, name, [
        Positioned.fill(
          child: ClipRRect(
            clipBehavior: clip,
            borderRadius: BorderRadius.circular(9),
            child: Stack(children: [child]),
          ),
        ),
      ]);
      expect(at(shot, corner).last, alpha, reason: name);
    }
  });

  testWidgets('a shared backdrop fits only parts that lie apart', skip: !impeller, (tester) async {
    final program = await load(tester);
    const small = Rect.fromLTWH(40, 40, 100, 60);
    Widget one(Rect part, bool grouped) =>
        Glass(program, part: part, outset: 20, texture: part, grouped: grouped);
    final line = Positioned.fromRect(
      rect: const Rect.fromLTWH(0, 150, 400, 20),
      child: const ColoredBox(color: Color(0xFF00FF00)),
    );
    for (final (name, by, between, same) in [
      ('apart', const Offset(200, 100), const SizedBox(), true),
      ('overlapping', const Offset(60, 40), const SizedBox(), false),
      ('content-between', const Offset(200, 100), line, false),
    ]) {
      final shots = [
        for (final grouped in [false, true])
          await shoot(tester, '$name-${grouped ? 'shared' : 'own'}', [
            Positioned.fill(
              child: BackdropGroup(
                child: Stack(
                  children: [one(small, grouped), between, one(small.shift(by), grouped)],
                ),
              ),
            ),
          ]),
      ];
      final count = different(shots.first, shots.last);
      debugPrint('$name: $count of 120000 pixels differ');
      expect(count, same ? 0 : greaterThan(1000), reason: name);
    }
  });

  testWidgets('a captured background gives the same picture', (tester) async {
    final program = await load(tester);
    final back = GlobalKey();
    await shoot(tester, 'plain', [], back: back);
    final behind = (back.currentContext!.findRenderObject()! as RenderRepaintBoundary)
        .toImageSync();
    final captured = await shoot(tester, impeller ? 'captured' : 'captured-skia', [
      Positioned.fill(child: CustomPaint(painter: CapturedGlass(program, behind, part))),
    ]);
    if (impeller) {
      expect(different(captured, await shoot(tester, 'outside', [glass(program)])), 0);
      return;
    }
    // Skia is compared with the picture that the run with Impeller left.
    final file = File('out/captured.png');
    expect(file.existsSync(), isTrue, reason: 'run with --enable-impeller first');
    final reference = (await tester.runAsync(() async {
      final codec = await ui.instantiateImageCodec(file.readAsBytesSync());
      final image = (await codec.getNextFrame()).image;
      return (raw: (await image.toByteData())!, width: image.width);
    }))!;
    expect(different(captured, reference), lessThan(20));
  });
}
