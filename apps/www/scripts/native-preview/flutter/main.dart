import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'package:flutter/widgets.dart';

import 'demos.dart';
import 'host.dart';
import 'proto_glass.dart';
import 'proto_style.dart';

Future<void> main() async {
  final binding = WidgetsFlutterBinding.ensureInitialized();
  final demo = demos[page.demo];
  if (demo == null) return page.fail('This engine has no demo ${page.demo}.');
  FlutterError.onError = (details) {
    FlutterError.presentError(details);
    page.fail(details.exceptionAsString());
  };
  try {
    await ProtoGlass.load();
  } catch (error) {
    // The component retains its own same-state opaque fill.
    debugPrint('Glass unavailable: $error');
  }
  if (Uri.base.queryParameters['profile'] == '1') {
    final frames = JSArray<JSNumber>();
    globalContext['flutterFrames'] = frames;
    binding.addPersistentFrameCallback(
      (time) => frames.add((time.inMicroseconds / 1000).toJS),
    );
  }
  final host = DemoHost(demo);
  page.attach(createJSInteropWrapper(host));
  runApp(
    WidgetsApp(
      color: const Color(0xff18181b),
      builder: (context, _) => Overlay(
        initialEntries: [
          OverlayEntry(
            builder: (_) => ListenableBuilder(
              listenable: host,
              builder: (_, _) => DemoStage(demo: demo, host: host),
            ),
          ),
        ],
      ),
    ),
  );
}

class DemoStage extends StatefulWidget {
  const DemoStage({super.key, required this.demo, required this.host});
  final Demo demo;
  final DemoHost host;

  @override
  State<DemoStage> createState() => _DemoStageState();
}

class _DemoStageState extends State<DemoStage> {
  late final _font = styles[widget.demo.theme]!.$1;
  late final _records =
      jsonDecode(styles[widget.demo.theme]!.$2) as Map<String, dynamic>;

  @override
  void initState() {
    super.initState();
    final binding = WidgetsBinding.instance;
    binding.waitUntilFirstFrameRasterized.then((_) => page.ready());
    // Flutter Web batches raster timing reports for 100 ms. A static scene
    // may otherwise receive its first report only after the first click.
    binding.addPostFrameCallback((_) async {
      while (mounted && !binding.firstFrameRasterized) {
        await Future<void>.delayed(const Duration(milliseconds: 120));
        if (mounted && !binding.firstFrameRasterized) binding.scheduleFrame();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final host = widget.host;
    final scheme = host.dark ? Brightness.dark : Brightness.light;
    final styles = ProtoStyles(
      _records[scheme.name] as Map<String, dynamic>,
      scheme,
      families: {'sans': _font, 'mono': 'Geist Mono'},
      viewport: host.width,
    );
    return MediaQuery(
      data: MediaQuery.of(
        context,
      ).copyWith(platformBrightness: scheme, highContrast: host.contrast),
      child: Stack(
        fit: StackFit.expand,
        children: [
          // The picture has the size of the frame in device pixels, so nothing scales it.
          RawImage(image: host.image, fit: BoxFit.fill),
          ProtoGlassPreferences(
            reducedTransparency: host.opaque || host.forcedColors,
            child: ProtoGlassBackdrop(
              image: host.image,
              pixelRatio: host.image == null
                  ? null
                  : host.image!.width / MediaQuery.sizeOf(context).width,
              onRefusal: (reason) => page.material(reason?.name ?? 'glass'),
              child: ProtoStyleTheme(
                styles: styles,
                child: DefaultTextStyle(
                  style: TextStyle(
                    fontFamily: _font,
                    // Letters that the subset of a library's font does not have.
                    fontFamilyFallback: const ['Geist'],
                    fontSize: 16,
                    height: 1.5,
                    leadingDistribution: TextLeadingDistribution.even,
                    color: host.dark
                        ? const Color(0xffffffff)
                        : const Color(0xff121216),
                  ),
                  child: Center(
                    // A share of the width is a share of the frame.
                    child: SizedBox(
                      width: double.infinity,
                      child: ProtoFlowStyle(
                        style: const {
                          'display': 'flex',
                          'flexDirection': 'column',
                          'alignItems': 'center',
                        },
                        child: ProtoFlow(children: [widget.demo.build(host)]),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
