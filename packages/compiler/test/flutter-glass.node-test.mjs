// Glass at rest in a backdrop shader, compared with the formulas of the optical model.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  colour,
  direction,
  frostedShadow,
  lens as lensColour,
  lensEdge,
  measures,
  optics,
  outsideShift,
  rim,
  shadow,
  shift,
  sink,
  tintFill,
  withLine,
  withRim,
} from '../../../internal/models/liquid-glass/optics.mjs';
import { compile, project } from './fixtures/flutter-parts.mjs';
import { flutter, sdk } from './fixtures/flutter-sdk.mjs';

const support = path.join(import.meta.dirname, '../support/flutter');
const width = 400;
const height = 300;
const scenes = [
  { name: 'clear', variant: 'clear', scheme: 'light', box: [80, 90, 240, 120], radius: 34 },
  { name: 'light', variant: 'regular', scheme: 'light', box: [80, 90, 240, 120], radius: 34 },
  { name: 'dark', variant: 'regular', scheme: 'dark', box: [80, 90, 240, 120], radius: 34 },
  { name: 'light-small', variant: 'regular', scheme: 'light', box: [160, 120, 56, 56], radius: 28 },
  { name: 'dark-small', variant: 'regular', scheme: 'dark', box: [120, 120, 160, 50], radius: 25 },
  {
    name: 'light-frosted',
    variant: 'frosted',
    scheme: 'light',
    box: [80, 90, 240, 58],
    radius: 13,
  },
  { name: 'dark-frosted', variant: 'frosted', scheme: 'dark', box: [80, 90, 240, 120], radius: 13 },
  {
    name: 'light-tinted',
    variant: 'regular',
    scheme: 'light',
    box: [80, 90, 240, 120],
    radius: 34,
    tint: [0.05, 0.5, 0.98],
  },
  {
    name: 'light-tinted-small',
    variant: 'regular',
    scheme: 'light',
    box: [160, 120, 56, 56],
    radius: 28,
    tint: [0.95, 0.25, 0.3],
  },
  {
    name: 'dark-tinted',
    variant: 'regular',
    scheme: 'dark',
    box: [80, 90, 240, 120],
    radius: 34,
    tint: [0.05, 0.5, 0.98],
  },
  // A lens has its measures on the screen, so the box is the shown one, `grown` times the laid-out one.
  { name: 'lens', variant: 'lens', scheme: 'light', box: [140, 100, 120, 80], radius: 40 },
  {
    name: 'lens-held',
    variant: 'lens',
    scheme: 'light',
    box: [140, 100, 120, 80],
    radius: 40,
    grown: 1.6,
    minify: { x: 0.88, y: 0.77, rest: 1 / 1.6 },
    view: [1 / 0.88, 1 / 0.77],
  },
  {
    name: 'lens-thin',
    variant: 'lens',
    scheme: 'dark',
    box: [140, 110, 116, 73],
    radius: 36.5,
    thin: true,
    grown: 1.25,
    minify: { x: 0.96, y: 0.888, rest: 0.8 },
    view: [1 / 0.96, 1 / 0.888],
  },
  {
    name: 'lens-coming',
    variant: 'lens',
    scheme: 'light',
    box: [140, 110, 121, 44],
    radius: 22,
    thin: true,
    cover: 0.4,
  },
];

const source = `
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/proto_glass.dart';

/// Coloured checks under thin black lines.
class Scenery extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    for (var y = 0; y * 26 < size.height; y++) {
      for (var x = 0; x * 26 < size.width; x++) {
        final k = (x * 7 + y * 13) % 12;
        final color = HSLColor.fromAHSL(1, k * 30, k.isEven ? .85 : .2, .2 + k * .055);
        canvas.drawRect(Rect.fromLTWH(x * 26, y * 26, 26, 26), Paint()..color = color.toColor());
      }
    }
    for (var x = 0.0; x < size.width; x += 40) {
      canvas.drawRect(Rect.fromLTWH(x, 0, 2, size.height), Paint());
    }
  }

  @override
  bool shouldRepaint(_) => false;
}

class _Started extends StatefulWidget {
  const _Started({super.key, required this.onStart});
  final VoidCallback onStart;
  @override
  State<_Started> createState() => _StartedState();
}

class _StartedState extends State<_Started> {
  @override
  void initState() {
    super.initState();
    widget.onStart();
  }

  @override
  Widget build(BuildContext context) => const SizedBox();
}

class Painted extends CustomPainter {
  static var count = 0;
  @override
  void paint(Canvas canvas, Size size) => count++;
  @override
  bool shouldRepaint(_) => false;
}

void main() {
  final impeller = ui.ImageFilter.isShaderFilterSupported;
  final all = GlobalKey();
  Widget app(Widget? part, {bool? reduced = false, bool contrast = false}) {
    final scene = RepaintBoundary(
      key: all,
      child: Stack(
        children: [
          Positioned.fill(child: CustomPaint(painter: Scenery())),
          if (part != null) part,
        ],
      ),
    );
    return Directionality(
      textDirection: TextDirection.ltr,
      child: MediaQuery(
        data: MediaQueryData(highContrast: contrast),
        child: BackdropGroup(
          child: reduced == null
              ? scene
              : ProtoGlassPreferences(reducedTransparency: reduced, child: scene),
        ),
      ),
    );
  }

  Widget glass(
    Rect box, {
    ProtoGlassVariant variant = ProtoGlassVariant.regular,
    Brightness scheme = Brightness.light,
    double radius = 34,
    Color? tint,
    bool pressed = false,
    bool thin = false,
    ProtoGlassMinify? minify,
    double cover = 0,
    double grown = 1,
    ValueChanged<ProtoGlassRefusal?>? onRefusal,
    ValueChanged<Set<ProtoGlassNotice>>? onNotice,
    Widget? child,
  }) => Positioned.fromRect(
    rect: Rect.fromCenter(
      center: box.center,
      width: box.width / grown,
      height: box.height / grown,
    ),
    child: Transform.scale(scale: grown, child: ProtoGlass(
      variant: variant,
      scheme: scheme,
      radius: radius / grown,
      thin: thin,
      minify: minify,
      cover: cover,
      fallback: const Color(0xFFFF00FF),
      tint: tint,
      pressed: pressed,
      onRefusal: onRefusal,
      onNotice: onNotice,
      child: child,
    )),
  );

  Future<Uint8List> shoot(WidgetTester tester) async => (await tester.runAsync(() async {
    final boundary = all.currentContext!.findRenderObject()! as RenderRepaintBoundary;
    final image = await boundary.toImage(pixelRatio: tester.view.devicePixelRatio);
    return (await image.toByteData())!.buffer.asUint8List();
  }))!;

  void view(WidgetTester tester, double ratio) {
    tester.view.devicePixelRatio = ratio;
    tester.view.physicalSize = const Size(${width}, ${height}) * ratio;
    addTearDown(tester.view.reset);
  }

  testWidgets('it draws the scenes', skip: !impeller, (tester) async {
    await tester.runAsync(ProtoGlass.load);
    for (final ratio in [1, 2]) {
      view(tester, ratio.toDouble());
      await tester.pumpWidget(app(null));
      Directory('out').createSync();
      File('out/behind-\$ratio').writeAsBytesSync(await shoot(tester));
${scenes
  .map(
    ({
      name,
      variant,
      scheme,
      box,
      radius,
      tint,
      thin,
      cover = 0,
      grown = 1,
      minify,
    }) => `      await tester.pumpWidget(app(glass(
        const Rect.fromLTWH(${box.join(', ')}),
        variant: ProtoGlassVariant.${variant},
        scheme: Brightness.${scheme},
        radius: ${radius},
        thin: ${Boolean(thin)},
        cover: ${cover},
        grown: ${grown},
        ${minify ? `minify: (x: ${minify.x}, y: ${minify.y}, rest: ${minify.rest}),` : ''}
        ${tint ? `tint: const Color.fromRGBO(${tint.map((c) => Math.round(c * 255)).join(', ')}, 1),` : ''}
      )));
      File('out/${name}-\$ratio').writeAsBytesSync(await shoot(tester));
`
  )
  .join('')}    }
  });

  testWidgets('style and glass fade into each other and the content stays', skip: !impeller, (tester) async {
    await tester.runAsync(ProtoGlass.load);
    view(tester, 1);
    const box = Rect.fromLTWH(140, 100, 120, 80);
    final content = GlobalKey();
    var starts = 0;
    Widget part({required bool held, bool still = false}) => app(Positioned.fromRect(
      rect: box,
      child: MediaQuery(
        data: MediaQueryData(disableAnimations: still),
        child: ProtoGlassFade(
          glass: held
              ? const ProtoGlass(
                  variant: ProtoGlassVariant.lens,
                  scheme: Brightness.light,
                  radius: 40,
                  fallback: Color(0xFFFF00FF),
                )
              : null,
          enter: (response: 0.2, damping: 1),
          leave: (response: 0.4, damping: 0.8),
          style: const ColoredBox(color: Color(0xFFFFFFFF)),
          child: _Started(key: content, onStart: () => starts++),
        ),
      ),
    ));
    Future<int> middle() async {
      final shot = await shoot(tester);
      final i = (140 * ${width} + 190) * 4;
      return shot[i] + shot[i + 1] + shot[i + 2];
    }
    await tester.pumpWidget(part(held: false));
    expect(await middle(), 765);
    await tester.pumpWidget(part(held: true));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    // x(t) = (1 + wt) e^-wt of a critically damped spring, w = 2 pi / 0.2.
    double cover() => tester.widget<ProtoGlass>(find.byType(ProtoGlass)).cover;
    expect(cover(), closeTo(0.5344, 0.001));
    expect(await middle(), lessThan(765));
    await tester.pumpAndSettle();
    expect(cover(), 0);
    final glass = await middle();
    expect(glass, lessThan(600));
    await tester.pumpWidget(part(held: false));
    await tester.pump(const Duration(milliseconds: 40));
    await tester.pump(const Duration(milliseconds: 40));
    expect(cover(), inExclusiveRange(0.0, 1.0));
    await tester.pumpAndSettle();
    expect(await middle(), 765);
    await tester.pumpWidget(part(held: true, still: true));
    await tester.pump();
    expect(cover(), 0);
    expect(starts, 1);
  });

  testWidgets('press lights the glass and keeps outside and the opaque fallback', (tester) async {
    await tester.runAsync(ProtoGlass.load);
    view(tester, 1);
    const box = const Rect.fromLTWH(80, 90, 240, 120);
    await tester.pumpWidget(app(glass(box)));
    final rest = await shoot(tester);
    await tester.pumpWidget(app(glass(box, pressed: true)));
    await tester.pump();
    final held = await shoot(tester);
    int at(Uint8List shot, int x, int y) {
      final i = (y * ${width} + x) * 4;
      return shot[i] + shot[i + 1] + shot[i + 2];
    }
    if (impeller) {
      expect(at(held, 200, 150), greaterThan(at(rest, 200, 150)));
      expect(at(held, 20, 20), at(rest, 20, 20));
    } else {
      expect(held, rest);
    }
    await tester.pumpWidget(app(glass(box, pressed: true), reduced: true));
    await tester.pump();
    final refused = await shoot(tester);
    final i = (150 * ${width} + 200) * 4;
    expect(refused.sublist(i, i + 3), [255, 0, 255]);
  });

  testWidgets('a scroll moves it without a build or a paint', skip: !impeller, (tester) async {
    await tester.runAsync(ProtoGlass.load);
    view(tester, 1);
    var builds = 0;
    final scroll = ScrollController();
    addTearDown(scroll.dispose);
    Widget list(double space) => app(
      Positioned.fill(
        child: SingleChildScrollView(
          controller: scroll,
          child: SizedBox(
            height: 900,
            child: RepaintBoundary(
              child: Stack(
                children: [
                  glass(
                    Rect.fromLTWH(80, space, 240, 120),
                    child: CustomPaint(
                      painter: Painted(),
                      child: Builder(
                        builder: (_) {
                          builds++;
                          return const SizedBox();
                        },
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pumpWidget(list(140));
    final before = await shoot(tester);
    builds = Painted.count = 0;
    scroll.jumpTo(50);
    await tester.pump();
    final moved = await shoot(tester);
    expect((builds, Painted.count), (0, 0));
    expect(moved, isNot(before));
    await tester.pumpWidget(list(90));
    scroll.jumpTo(0);
    await tester.pump();
    expect(await shoot(tester), moved);
  });

  testWidgets('an app picture feeds the shader and losing it restores the current fill',
      skip: impeller, (tester) async {
    await tester.runAsync(ProtoGlass.load);
    view(tester, 2);
    final box = const Rect.fromLTWH(80, 90, 240, 120);
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.drawColor(const Color(0xffcc3322), BlendMode.src);
    canvas.drawRect(const Rect.fromLTWH(200, 0, 200, 300), Paint()..color = const Color(0xff2233cc));
    final picture = recorder.endRecording();
    final image = picture.toImageSync(400, 300);
    picture.dispose();
    addTearDown(image.dispose);
    final log = <ProtoGlassRefusal?>[];
    Future<Uint8List> show({ui.Image? source, double? ratio = 1, bool reduced = false, Color? tint}) async {
      await tester.pumpWidget(ProtoGlassBackdrop(
        image: source,
        pixelRatio: ratio,
        onRefusal: log.add,
        child: app(glass(box, tint: tint), reduced: reduced),
      ));
      return shoot(tester);
    }
    List<int> pixel(Uint8List frame, int x) {
      final i = (300 * 800 + x * 2) * 4;
      return frame.sublist(i, i + 3);
    }
    final fallback = await show();
    expect(pixel(fallback, 140), [255, 0, 255]);
    final glassFrame = await show(source: image);
    final left = pixel(glassFrame, 140), right = pixel(glassFrame, 260);
    expect(left.first, greaterThan(left.last));
    expect(right.last, greaterThan(right.first));
    final tinted = await show(source: image, tint: const Color(0xff0088ff));
    expect(pixel(tinted, 140), isNot(left));
    expect(await show(source: image, reduced: true), fallback);
    expect(await show(source: image), glassFrame);
    expect(await show(source: image, ratio: null), fallback);
    expect(await show(source: image), glassFrame);
    expect(await show(), fallback);
    expect(log, [
      ProtoGlassRefusal.engineUnsupported, null,
      ProtoGlassRefusal.preference, null,
      ProtoGlassRefusal.engineUnsupported, null,
      ProtoGlassRefusal.engineUnsupported,
    ]);
  });

  testWidgets('precision adapts to the display budget only when enabled', (tester) async {
    tester.view.display.refreshRate = 120;
    addTearDown(tester.view.display.resetRefreshRate);
    final previous = tester.platformDispatcher.onReportTimings;
    const full = ProtoGlassQuality.full;
    const balanced = ProtoGlassQuality.balanced;
    const economy = ProtoGlassQuality.economy;
    late ProtoGlassQuality selected;
    final probe = Builder(builder: (context) {
      selected = ProtoGlassPerformance.of(context);
      return const SizedBox();
    });
    Future<void> show({ProtoGlassQuality quality = full, bool adaptive = false}) =>
        tester.pumpWidget(ProtoGlassPerformance(
          adaptive: adaptive,
          quality: quality,
          child: probe,
        ));
    Future<void> report(List<int> samples) async {
      tester.platformDispatcher.onReportTimings!([
        for (final time in samples)
          ui.FrameTiming(vsyncStart: 0, buildStart: 0, buildFinish: 0,
              rasterStart: 0, rasterFinish: time, rasterFinishWallTime: time),
      ]);
      await tester.pump();
    }
    await show();
    expect(selected, full);
    expect(tester.platformDispatcher.onReportTimings, previous);
    await show(adaptive: true);
    await report([9000, 9000, 7000, 9000, 9000]);
    expect(selected, full);
    await report([0, 9000, 9000, 9000, 9000]); // One step per batch.
    expect(selected, balanced);
    await report([9000, 9000, 9000]);
    expect(selected, economy);
    final fast = List.filled(44, 6000);
    await report([...fast, 7000, ...fast]);
    expect(selected, economy);
    await report([6000]);
    expect(selected, balanced);
    await report([...fast, 6000]);
    expect(selected, full);
    await show(adaptive: true, quality: balanced);
    await report([...fast, 6000]);
    expect(selected, balanced);
    tester.view.display.refreshRate = 60;
    await report([9000, 9000, 9000]);
    expect(selected, balanced);
    await report([17000, 17000, 17000]);
    expect(selected, economy);
    await show(quality: balanced);
    expect(selected, balanced);
    expect(tester.platformDispatcher.onReportTimings, previous);
    await show(adaptive: true);
    await tester.pumpWidget(const SizedBox());
    expect(tester.platformDispatcher.onReportTimings, previous);
  });

  testWidgets('one live Skia blur per image, precision and radius', skip: impeller, (tester) async {
    await tester.runAsync(ProtoGlass.load);
    view(tester, 1);
    ui.Image backdrop(Color color) {
      final recorder = ui.PictureRecorder();
      Canvas(recorder).drawColor(color, BlendMode.src);
      final picture = recorder.endRecording();
      final image = picture.toImageSync(400, 300);
      picture.dispose();
      addTearDown(image.dispose);
      return image;
    }
    final red = backdrop(const Color(0xffcc3322));
    final blue = backdrop(const Color(0xff2233cc));
    final textures = <ui.Image>[];
    final previous = ui.Image.onCreate;
    ui.Image.onCreate = (image) {
      previous?.call(image);
      textures.add(image);
    };
    addTearDown(() => ui.Image.onCreate = previous);
    Future<void> show(ui.Image source, ProtoGlassQuality quality,
        {int count = 8, bool contrast = false, ProtoGlassVariant variant = ProtoGlassVariant.regular}) async {
      textures.clear();
      await tester.pumpWidget(ProtoGlassPerformance(
        quality: quality,
        child: ProtoGlassBackdrop(
          image: source,
          pixelRatio: 1,
          child: app(Positioned.fill(child: Stack(children: [
            for (var i = 0; i < count; i++)
              glass(Rect.fromLTWH(10 + 95.0 * (i % 4), 40 + 140.0 * (i ~/ 4), 84, 48),
                  radius: 18, variant: variant),
          ])), contrast: contrast),
        ),
      ));
    }
    final areas = <int>[];
    ui.Image? last;
    for (final (quality, width, height) in [
      (ProtoGlassQuality.full, 400, 300),
      (ProtoGlassQuality.balanced, 300, 225),
      (ProtoGlassQuality.economy, 200, 150),
    ]) {
      await show(red, quality);
      if (last != null) expect(last.debugDisposed, isTrue);
      final blur = textures.single;
      expect((blur.width, blur.height), (width, height));
      areas.add(blur.width * blur.height);
      await show(red, quality, count: 1);
      expect(textures, isEmpty);
      expect(blur.debugDisposed, isFalse);
      last = blur;
    }
    // Real allocations, independent of the machine or the frame scheduler.
    print(['glass-work: 8 panels, derived pixels per refresh', ...areas].join(' '));
    final before = await shoot(tester);
    await show(blue, ProtoGlassQuality.economy);
    expect(last!.debugDisposed, isTrue);
    final replacement = textures.single;
    final after = await shoot(tester);
    const pixel = (64 * 400 + 52) * 4;
    expect(before[pixel], greaterThan(before[pixel + 2]));
    expect(after[pixel], lessThan(after[pixel + 2]));
    await show(blue, ProtoGlassQuality.economy, contrast: true);
    expect(textures, isEmpty);
    expect(replacement.debugDisposed, isTrue);
    await show(blue, ProtoGlassQuality.full, variant: ProtoGlassVariant.lens);
    expect(textures, isEmpty);
    await tester.pumpWidget(const SizedBox());
    expect(red.debugDisposed, isFalse);
    expect(blue.debugDisposed, isFalse);
  });

  testWidgets('changing precision preserves the scene and returns to full exactly', (tester) async {
    await tester.runAsync(ProtoGlass.load);
    view(tester, 1);
    final recorder = ui.PictureRecorder();
    Scenery().paint(Canvas(recorder), const Size(400, 300));
    final picture = recorder.endRecording();
    final image = picture.toImageSync(400, 300);
    picture.dispose();
    addTearDown(image.dispose);
    for (final variant in [ProtoGlassVariant.regular, ProtoGlassVariant.lens]) {
      final child = ProtoGlassBackdrop(
        image: image,
        pixelRatio: 1,
        child: app(glass(const Rect.fromLTWH(80, 90, 240, 120), variant: variant)),
      );
      Future<Uint8List> render(ProtoGlassQuality quality) async {
        await tester.pumpWidget(ProtoGlassPerformance(quality: quality, child: child));
        return shoot(tester);
      }
      final full = await render(ProtoGlassQuality.full);
      for (final quality in [ProtoGlassQuality.balanced, ProtoGlassQuality.economy]) {
        final adjusted = await render(quality);
        var difference = 0;
        for (var y = 90; y < 210; y++) {
          final row = (y * 400 + 80) * 4;
          for (var i = row; i < row + 240 * 4; i += 4) {
            for (var channel = 0; channel < 3; channel++) {
              difference += (adjusted[i + channel] - full[i + channel]).abs();
            }
          }
        }
        final mean = difference / (240 * 120 * 3);
        expect(mean, greaterThan(0), reason: 'A cheaper kernel must be active');
        expect(mean, lessThan(8), reason: 'Keep the original geometry and colours');
      }
      expect(await render(ProtoGlassQuality.full), full);
    }
  });

  testWidgets('it shows glass unless a preference or the engine refuses, and says why', (tester) async {
    await tester.runAsync(ProtoGlass.load);
    view(tester, 1);
    final refused = impeller
        ? ProtoGlassRefusal.preference
        : ProtoGlassRefusal.engineUnsupported;
    final log = <ProtoGlassRefusal?>[];
    final notices = <Set<ProtoGlassNotice>>[];
    Future<void> show({bool? reduced = false, bool contrast = false}) => tester.pumpWidget(
      app(
        glass(const Rect.fromLTWH(80, 90, 240, 120), onRefusal: log.add, onNotice: notices.add),
        reduced: reduced,
        contrast: contrast,
      ),
    );
    Future<bool> opaque() async {
      final raw = await shoot(tester);
      final at = (150 * ${width} + 200) * 4;
      return raw[at] == 255 && raw[at + 1] == 0 && raw[at + 2] == 255;
    }

    await show();
    expect(await opaque(), !impeller);
    await show(contrast: true);
    expect(await opaque(), isTrue);
    await tester.pumpWidget(const SizedBox());
    await show(reduced: true);
    expect(await opaque(), isTrue);
    await tester.pumpWidget(const SizedBox());
    expect(notices, isEmpty);
    await tester.pumpWidget(const SizedBox());
    await show(reduced: null);
    expect(await opaque(), !impeller);
    expect(notices, [
      if (impeller) {ProtoGlassNotice.transparencyUnknown},
    ]);
    expect(log, [
      if (impeller) null,
      refused,
      refused,
      if (impeller) null else refused,
    ]);
  });
}
`;

/** Channels from 0 to 1 of a raw picture. */
const picture = (file) => {
  const raw = readFileSync(file);
  return Float32Array.from({ length: (raw.length / 4) * 3 }, (_, i) => {
    return raw[Math.floor(i / 3) * 4 + (i % 3)] / 255;
  });
};

function gaussian(from, w, h, sigma, channels = 3) {
  const reach = Math.ceil(sigma * 4);
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma))
  );
  const total = kernel.reduce((sum, value) => sum + value);
  const pass = (input, across) => {
    const out = new Float32Array(input.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let i = -reach; i <= reach; i++) {
          const at = across
            ? y * w + Math.min(w - 1, Math.max(0, x + i))
            : Math.min(h - 1, Math.max(0, y + i)) * w + x;
          const weight = kernel[i + reach] / total;
          for (let c = 0; c < channels; c++)
            out[(y * w + x) * channels + c] += input[at * channels + c] * weight;
        }
    return out;
  };
  return pass(pass(from, true), false);
}

/** The same for a lens, whose rim is part of its colour and whose shadow is grey. */
function lensDifference(
  { box, radius, view, thin, cover = 0 },
  { ratio, behind, shown, near, read }
) {
  const [w, h] = [width * ratio, height * ratio];
  const [left, top, across, down] = box;
  const size = { width: across, height: down, radius };
  const side = Math.min(across, down);
  const constant = (key) => optics.constants[key][0];
  const middle = { x: left + across / 2, y: top + down / 2 };
  const placeOf = (i) => ({
    x: ((i % w) + 0.5) / ratio - middle.x,
    y: (Math.floor(i / w) + 0.5) / ratio - middle.y,
  });
  const mask = Float32Array.from({ length: w * h }, (_, i) => {
    const { x, y } = placeOf(i);
    const { depth } = lensEdge(size, { x, y: y - constant('lens-shadow-down') * side });
    return Math.min(1, Math.max(0, depth * ratio + 0.5));
  });
  const cast = gaussian(mask, w, h, constant('lens-shadow-blur') * side * ratio, 1);
  const from = (picture) => (x, y) => read(picture, middle.x + x, middle.y + y);
  const out = 1 - cover;
  const sums = {};
  for (let i = 0; i < w * h; i++) {
    const place = placeOf(i);
    const { depth } = lensEdge(size, place);
    if (Math.abs(depth) * ratio < 1) continue;
    const share = constant('lens-shadow') * cast[i] * out;
    const want =
      depth > 0
        ? lensColour(size, place, from(behind), from(near), { view, thin, out: thin ? out : 1 })
        : [0, 1, 2].map(
            (c) => behind[i * 3 + c] * (1 - share) + constant('lens-shadow-grey') * share
          );
    const zone = depth < 0 ? 'outside' : depth < 0.2 * side ? 'edge' : 'middle';
    const sum = (sums[zone] ??= { total: 0, count: 0 });
    for (let c = 0; c < 3; c++, sum.count++) sum.total += (255 * (shown[i * 3 + c] - want[c])) ** 2;
  }
  return Object.fromEntries(
    Object.entries(sums).map(([zone, { total, count }]) => [zone, Math.sqrt(total / count)])
  );
}

/** Root mean square difference to the model in levels of 255, for each zone of one scene. */
function difference(out, ratio, scene) {
  const { name, variant, scheme, box, radius, tint } = scene;
  const [w, h] = [width * ratio, height * ratio];
  const [left, top, across, down] = box;
  const side = Math.min(across, down);
  const lens = measures(variant, side);
  const constant = (key) => optics.constants[key][0];
  const behind = picture(path.join(out, `behind-${ratio}`));
  const shown = picture(path.join(out, `${name}-${ratio}`));
  const near = gaussian(behind, w, h, lens.blur * ratio);
  const wide = lens.wideBlur && gaussian(behind, w, h, lens.wideBlur * ratio);
  const read = (from, x, y) => {
    const place = (value, length) => Math.min(length - 1.001, Math.max(0, value * ratio - 0.5));
    const [u, v] = [place(x, w), place(y, h)];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    return [0, 1, 2].map((c) => {
      const row = (at) => {
        const a = from[(at * w + i) * 3 + c];
        return a + (from[(at * w + i + 1) * 3 + c] - a) * (u - i);
      };
      return row(j) + (row(j + 1) - row(j)) * (v - j);
    });
  };
  const edge = (x, y) => {
    const place = { x: x - left - across / 2, y: y - top - down / 2 };
    const q = [Math.abs(place.x) - across / 2 + radius, Math.abs(place.y) - down / 2 + radius];
    const out =
      q[0] > 0 && q[1] > 0
        ? { x: q[0] / Math.hypot(...q), y: q[1] / Math.hypot(...q) }
        : { x: Number(q[0] > q[1]), y: Number(q[0] <= q[1]) };
    if (place.x < 0) out.x *= -1;
    if (place.y < 0) out.y *= -1;
    const depth =
      radius -
      Math.hypot(...q.map((v) => Math.max(v, 0))) -
      Math.min(Math.max(...q), 0) -
      sink({ width: across, height: down, radius }, place, { x: -out.x, y: -out.y });
    return { place, out, depth };
  };
  let average = 0;
  if (side < constant('turn-side') || (tint && scheme === 'light')) {
    const margin = constant('small-margin') * side;
    let count = 0;
    for (let y = top - margin; y < top + down + margin; y++)
      for (let x = left - margin; x < left + across + margin; x++, count++) {
        const [red, green, blue] = read(behind, x, y);
        average += 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      }
    average /= count;
  }
  const frosted = variant === 'frosted';
  const [blurred, lower, grown] = frosted
    ? [constant('frosted-shadow-blur'), constant('frosted-shadow-down'), 0]
    : [constant('shadow-blur'), constant('shadow-down'), constant('shadow-grow')];
  const mask = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const { depth } = edge(((i % w) + 0.5) / ratio, (Math.floor(i / w) + 0.5) / ratio - lower);
    mask[i] = Math.min(1, Math.max(0, (depth + grown) * ratio + 0.5));
  }
  const cover = wide && gaussian(mask, w, h, blurred * ratio, 1);
  if (variant === 'lens') return lensDifference(scene, { ratio, behind, shown, near, read });
  const sums = {};
  for (let i = 0; i < w * h; i++) {
    const [x, y] = [((i % w) + 0.5) / ratio, (Math.floor(i / w) + 0.5) / ratio];
    const { place, out, depth } = edge(x, y);
    if (Math.abs(depth) * ratio < 1) continue; // only partly covered
    const far = wide ? read(wide, x, y) : [0, 0, 0];
    let want = [0, 1, 2].map((c) => behind[i * 3 + c]);
    if (depth > 0) {
      const inward = direction(variant, { x: -out.x, y: -out.y }, place, {
        width: across,
        height: down,
      });
      const reach = shift(lens, depth);
      const local = read(near, x + inward.x * reach, y + inward.y * reach);
      if (tint) {
        const fill = tintFill({ scheme, side, average }, tint);
        want = withRim(
          { variant: 'tinted', look: scheme },
          fill,
          { local, outside: local },
          rim(depth, out)
        );
      } else if (frosted) {
        want = withLine(scheme, colour({ variant, scheme, side }, local, far), depth);
      } else {
        want = colour({ variant, scheme, side, average }, local, far);
        const beyond = outsideShift(side);
        const outside = read(near, x + out.x * beyond, y + out.y * beyond);
        want = withRim({ variant, look: scheme }, want, { local, outside }, rim(depth, out));
      }
    } else if (frosted) {
      const line = Math.min(1, Math.max(0, (depth + constant('rim-width')) * ratio + 0.5));
      want = frostedShadow(scheme, want, cover[i], line);
    } else if (wide) want = shadow({ look: scheme, side, average }, want, far, cover[i]);
    const zone = depth < 0 ? 'outside' : depth < lens.zone ? 'edge' : 'middle';
    const sum = (sums[zone] ??= { total: 0, count: 0 });
    for (let c = 0; c < 3; c++, sum.count++) sum.total += (255 * (shown[i * 3 + c] - want[c])) ** 2;
  }
  return Object.fromEntries(
    Object.entries(sums).map(([zone, { total, count }]) => [zone, Math.sqrt(total / count)])
  );
}

test('glass on Impeller follows the optical model, and Skia keeps the fallback', (t) => {
  const env = sdk(t);
  if (!env) return;
  const files = {
    lib: ['proto_glass.dart', 'proto_optics.dart'],
    shaders: ['proto_glass.frag', 'proto_optics.glsl'],
  };
  mkdirSync(path.join(env.dir, 'shaders'));
  for (const [dir, names] of Object.entries(files))
    for (const name of names) copyFileSync(path.join(support, name), path.join(env.dir, dir, name));
  const manifest = path.join(env.dir, 'pubspec.yaml');
  const text = readFileSync(manifest, 'utf8');
  writeFileSync(
    manifest,
    `${text}\n${/^flutter:/m.test(text) ? '' : 'flutter:\n'}  shaders:\n    - shaders/proto_glass.frag\n`
  );
  writeFileSync(path.join(env.dir, 'test/glass_test.dart'), source);
  env.ok(env.dart, [
    'format',
    '--language-version=latest',
    '--output=none',
    '--set-exit-if-changed',
    'lib/proto_glass.dart',
    'lib/proto_optics.dart',
  ]);
  env.ok(env.dart, ['analyze', '--fatal-infos', 'lib/proto_glass.dart', 'lib/proto_optics.dart']);
  const run = (...options) =>
    env.run(flutter, [
      '--suppress-analytics',
      'test',
      '-r',
      'expanded',
      ...options,
      'test/glass_test.dart',
    ]);
  const passes = (...options) => {
    const { status, stdout, stderr } = run(...options);
    assert.equal(status, 0, stdout + stderr);
    for (const line of stdout.split('\n')) if (line.includes('glass-work:')) t.diagnostic(line);
    t.diagnostic(stdout.trim().split('\n').at(-1));
  };
  passes();
  passes('--enable-impeller');
  const out = path.join(env.dir, 'out');
  const limits = { outside: 1, edge: 5, middle: 4 };
  const compare = () =>
    scenes.flatMap((scene) =>
      [1, 2].flatMap((ratio) => {
        const zones = difference(out, ratio, scene);
        const row = Object.entries(zones).map(([zone, value]) => `${zone} ${value.toFixed(2)}`);
        t.diagnostic(`${scene.name} at ${ratio}: ${row.join(', ')}`);
        return Object.entries(zones)
          .filter(([zone, value]) => value > limits[zone])
          .map(([zone]) => `${scene.name} ${zone}`);
      })
    );
  assert.deepEqual(compare(), []);

  // Without the shift only the edge is wrong.
  const shader = path.join(env.dir, 'shaders/proto_glass.frag');
  const original = readFileSync(shader, 'utf8');
  const flat = original.replace('place + inward * reach *', 'place + 0.0 * reach *');
  assert.notEqual(flat, original);
  writeFileSync(shader, flat);
  run('--enable-impeller');
  assert.deepEqual([...new Set(compare().map((entry) => entry.split(' ')[1]))], ['edge']);
  writeFileSync(shader, original);

  // A place that is found only once stays behind when the page scrolls.
  const widget = path.join(env.dir, 'lib/proto_glass.dart');
  const dart = readFileSync(widget, 'utf8');
  const stuck = dart.replace('!listEquals(place, _place) ||', '_place == null ||');
  assert.notEqual(stuck, dart);
  writeFileSync(widget, stuck);
  const { stdout } = run('--enable-impeller');
  assert.deepEqual(
    [...new Set([...stdout.matchAll(/: ([^:\n]+) \[E\]/g)].map((match) => match[1]))],
    ['a scroll moves it without a build or a paint']
  );
});

const knob = path.join(import.meta.dirname, '__flutter_glass_knob.proto.ts');
const knobSource = `
  import { definePrototype, tw } from '@proto.ui/core/authoring';
  export default definePrototype({ name: 'knob', setup(def) {
    const props = def.props.define({
      held: { type: 'boolean', default: false },
      small: { type: 'boolean', default: false },
    });
    const fade = { in: { response: 0.2, damping: 1 }, out: { response: 0.2, damping: 1 } };
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({ when: () => true, style: tw('absolute left-2 w-10 h-6 bg-background shadow-sm') });
    def.rule({
      when: (read) => read.get(props.held) && !read.get(props.small),
      material: { intent: 'liquid-glass', variant: 'lens', fade },
    });
    def.rule({
      when: (read) => read.get(props.held) && read.get(props.small),
      material: {
        intent: 'liquid-glass', variant: 'lens', thickness: 'thin', fade,
        minify: { x: 0.9, y: 0.8, rest: 0.75 }, labels: { grow: 1.1 },
      },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  } });`;

test('a held control turns to a lens in its own place and back, on Flutter', (t) => {
  const warnings = [];
  const run = project(
    t,
    'knob',
    {
      ...compile([['Knob', knob]], {
        sources: { [knob]: knobSource },
        onWarning: ({ message }) => warnings.push(message),
      }),
      'proto_glass.dart': readFileSync(path.join(support, 'proto_glass.dart'), 'utf8'),
      'proto_optics.dart': readFileSync(path.join(support, 'proto_optics.dart'), 'utf8'),
    },
    `
Widget themed(List<String> tokens, Widget child) => Padding(
  padding: EdgeInsets.only(left: tokens.contains('left-2') ? 8 : 0),
  child: SizedBox(
    width: tokens.contains('w-10') ? 40 : null,
    height: tokens.contains('h-6') ? 24 : null,
    child: tokens.contains('bg-background')
        ? ColoredBox(key: const Key('fill'), color: const Color(0xFFFFFFFF), child: child)
        : child,
  ),
);

void main() {
  testWidgets('the lens takes the place of the fill', (tester) async {
    Widget page(bool held, {bool small = false}) => Directionality(
      textDirection: TextDirection.ltr,
      child: MediaQuery(
        data: const MediaQueryData(),
        child: TokenTheme(
          style: themed,
          surface: (tokens) => TokenSurface(
            fill: const Color(0xFFFFFFFF),
            radius: 12,
            scheme: Brightness.light,
            contentTokens: tokens.where((token) => !token.startsWith('bg-')).toList(),
          ),
          child: Align(
            alignment: Alignment.topLeft,
            child: Knob(held: held, small: small, child: const _Count()),
          ),
        ),
      ),
    );
    ProtoGlass glass() => tester.widget<ProtoGlass>(find.byType(ProtoGlass));
    final fill = find.byKey(const Key('fill'));
    const place = Rect.fromLTWH(8, 0, 40, 24);
    await tester.pumpWidget(page(false));
    expect(glass().cover, 1);
    expect(tester.getRect(fill), place);
    expect(tester.getRect(find.byType(ProtoGlass)), place);
    await tester.pumpWidget(page(true));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(glass().cover, inExclusiveRange(0.0, 1.0));
    expect(glass().variant, ProtoGlassVariant.lens);
    expect((glass().thin, glass().minify), (false, null));
    await tester.pumpAndSettle();
    expect(glass().cover, 0);
    expect(fill, findsNothing);
    expect(tester.getRect(find.byType(ProtoGlass)), place);
    await tester.pumpWidget(page(true, small: true));
    expect((glass().thin, glass().minify), (true, (x: 0.9, y: 0.8, rest: 0.75)));
    await tester.pumpWidget(page(false, small: true));
    await tester.pumpAndSettle();
    expect(glass().cover, 1);
    expect(tester.getRect(fill), place);
    expect(_Count.starts, 1);
  });
}

class _Count extends StatefulWidget {
  const _Count();
  static var starts = 0;
  @override
  State<_Count> createState() => _CountState();
}

class _CountState extends State<_Count> {
  @override
  void initState() {
    super.initState();
    _Count.starts++;
  }

  @override
  Widget build(BuildContext context) => const SizedBox();
}
`,
    {},
    ["import 'package:ledger_probe/proto_support.dart';"]
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /glass labels/);
  if (!run) return;
  // With every token inside the glass, the part stands beside its place.
  assert.deepEqual(run.mutant('!_places.hasMatch(token)', 'token.isNotEmpty'), [
    'the lens takes the place of the fill',
  ]);
});
