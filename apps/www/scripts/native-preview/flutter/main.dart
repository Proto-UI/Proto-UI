import 'dart:convert';
import 'dart:js_interop';
import 'dart:ui' as ui;
import 'package:flutter/widgets.dart';

import 'liquid_glass_button.dart';
import 'liquid_glass_toggle.dart';
import 'proto_glass.dart';
import 'proto_support.dart';

@JS('reportPreview')
external void reportPreview(String event, bool pressed);

@JS('observeGlass')
external void observeGlass(JSFunction listener);

@JS('reportMaterial')
external void reportMaterial(String state);

@JS('recordFlutterFrame')
external void recordFlutterFrame(double milliseconds);

final palette = jsonDecode(const String.fromEnvironment('PALETTE'));
final settings = ValueNotifier((
  mode: 'full',
  quality: ProtoGlassQuality.full,
  adaptive: false,
));

Future<void> main() async {
  final binding = WidgetsFlutterBinding.ensureInitialized();
  observeGlass(
    ((String mode, String quality, bool adaptive) {
      settings.value = (
        mode: mode,
        quality: ProtoGlassQuality.values.byName(quality),
        adaptive: adaptive && mode != 'off',
      );
    }).toJS,
  );
  try {
    await ProtoGlass.load();
  } catch (error) {
    // The component retains its own same-state opaque fill.
    debugPrint('Glass unavailable: $error');
  }
  if (Uri.base.queryParameters['profile'] == '1') {
    binding.addPersistentFrameCallback((time) {
      recordFlutterFrame(time.inMicroseconds / 1000);
    });
  }
  runApp(
    WidgetsApp(
      color: const Color(0xff18181b),
      builder: (context, _) => const GlassDemo(),
    ),
  );
}

class GlassDemo extends StatefulWidget {
  const GlassDemo({super.key});

  @override
  State<GlassDemo> createState() => _GlassDemoState();
}

class _GlassDemoState extends State<GlassDemo> {
  final _button = Uri.base.queryParameters['component'] == 'button';
  final _toggle = GlobalKey<LiquidGlassToggleState>();
  ui.Image? _image;
  Brightness? _scheme;

  @override
  void initState() {
    super.initState();
    final binding = WidgetsBinding.instance;
    binding.waitUntilFirstFrameRasterized.then((_) => _report('ready'));
    // Flutter Web batches raster timing reports for 100 ms. A static scene
    // may otherwise receive its first report only after the first click.
    binding.addPostFrameCallback((_) async {
      while (mounted && !binding.firstFrameRasterized) {
        await Future<void>.delayed(const Duration(milliseconds: 120));
        if (mounted && !binding.firstFrameRasterized) binding.scheduleFrame();
      }
    });
  }

  void _report(String event) {
    if (!mounted) return;
    if (_button) {
      reportPreview(event, false);
      return;
    }
    final state = _toggle.currentState;
    if (state != null) reportPreview(event, state.handle.active);
  }

  @override
  void dispose() {
    _image?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
    valueListenable: settings,
    builder: (context, value, _) => ProtoGlassPerformance(
      quality: value.quality,
      adaptive: value.adaptive,
      child: _scene(context, value.mode),
    ),
  );

  Widget _scene(BuildContext context, String mode) {
    final media = MediaQuery.of(context);
    final dark = media.platformBrightness == Brightness.dark;
    final ratio = mode == 'light' ? 1.0 : media.devicePixelRatio;
    final size = media.size * ratio;
    if (!size.isEmpty &&
        (_scheme != media.platformBrightness ||
            _image?.width != size.width.round() ||
            _image?.height != size.height.round())) {
      _image?.dispose();
      _scheme = media.platformBrightness;
      _image = backdrop(size, dark);
    }
    Color color(String name) => Color(
      0xff000000 |
          int.parse(palette[dark ? 1 : 0][name].substring(1), radix: 16),
    );
    return Stack(
      fit: StackFit.expand,
      children: [
        RawImage(image: _image, fit: BoxFit.fill),
        ProtoGlassPreferences(
          reducedTransparency: mode == 'off',
          child: ProtoGlassBackdrop(
            image: _image,
            pixelRatio: ratio,
            onRefusal: (reason) => reportMaterial(reason?.name ?? 'glass'),
            child: TokenTheme(
              surface: (tokens) => TokenSurface(
                scheme: media.platformBrightness,
                radius: 24,
                fill: color(
                  tokens.contains('bg-primary-strong')
                      ? 'primary-strong'
                      : tokens.contains('bg-primary')
                      ? 'primary'
                      : 'secondary',
                ),
                contentTokens: tokens,
              ),
              style: (tokens, child) => Container(
                alignment: Alignment.center,
                width: 96,
                height: 48,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(24),
                  border: tokens.contains('ring-2') || tokens.contains('border')
                      ? Border.all(color: color('ring'), width: 2)
                      : null,
                ),
                child: DefaultTextStyle(
                  style: TextStyle(
                    fontFamily: 'Roboto',
                    fontWeight: FontWeight.w700,
                    fontSize: 18,
                    color: color(
                      tokens.contains('text-strong-foreground')
                          ? 'strong-foreground'
                          : tokens.contains('text-primary-foreground')
                          ? 'primary-foreground'
                          : 'secondary-foreground',
                    ),
                  ),
                  child: child,
                ),
              ),
              child: Center(
                child: _button
                    ? LiquidGlassButton(
                        onClick: () => reportPreview('activate', false),
                        child: const Text('Share'),
                      )
                    : LiquidGlassToggle(
                        key: _toggle,
                        onActiveChange: (_) {
                          WidgetsBinding.instance.addPostFrameCallback(
                            (_) => _report('change'),
                          );
                        },
                        child: const Text('Bold'),
                      ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

ui.Image backdrop(Size size, bool dark) {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  final rect = Offset.zero & size;
  final w = size.width, h = size.height;
  canvas.drawRect(
    rect,
    Paint()
      ..shader = ui.Gradient.linear(
        rect.topLeft,
        rect.bottomRight,
        dark
            ? const [Color(0xff11203e), Color(0xff4b3b86)]
            : const [Color(0xffa9d5ff), Color(0xffe5ceff)],
      ),
  );
  final wave = Path()
    ..moveTo(0, h * .75)
    ..cubicTo(w * .34, h * .98, w * .67, h * .04, w, h * .29)
    ..lineTo(w, h)
    ..lineTo(0, h)
    ..close();
  canvas.drawPath(
    wave,
    Paint()
      ..shader = ui.Gradient.linear(
        rect.topLeft,
        rect.bottomRight,
        dark
            ? const [Color(0xff14678b), Color(0xff242862)]
            : const [Color(0xff46bcd4), Color(0xff5459cf)],
      ),
  );
  final picture = recorder.endRecording();
  final image = picture.toImageSync(w.round(), h.round());
  picture.dispose();
  return image;
}
