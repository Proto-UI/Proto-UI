import 'dart:convert';
import 'dart:js_interop';
import 'dart:ui' as ui;
import 'package:flutter/widgets.dart';

@JS('protoHost')
external PageHost get page;

/// `host.ts`, which runs in the page of the frame.
extension type PageHost(JSObject _) implements JSObject {
  external String get demo;
  external void ready();
  external void fail(String message);
  external void material(String state);
  external void signal(String part, String ref, String name, String detail);
  external void attach(JSObject engine);
}

/// One demo of the website: the theme of its library, the texts that its setup can change, and the
/// parts, compiled from the same sources as on the Web.
class Demo {
  const Demo(this.theme, this.texts, this.build);
  final String theme;
  final Map<String, String> texts;
  final Widget Function(DemoHost host) build;
}

/// What the page tells the demo, and what the demo tells the page.
@JSExport()
class DemoHost extends ChangeNotifier {
  DemoHost(Demo demo) : _texts = {...demo.texts};

  final Map<String, Map<String, dynamic>> _props = {};
  final Map<String, String> _texts;
  ui.Image? image;

  /// The width of the page around the frame, which the classes of a page are written for.
  double width = double.infinity;
  bool dark = false, opaque = false, contrast = false, forcedColors = false;

  void setProps(String ref, String json) {
    (_props[ref] ??= {}).addAll(jsonDecode(json) as Map<String, dynamic>);
    notifyListeners();
  }

  void setText(String ref, String text) {
    _texts[ref] = text;
    notifyListeners();
  }

  void scene(JSUint8Array pixels, int width, int height) {
    ui.decodeImageFromPixels(
      pixels.toDart,
      width,
      height,
      ui.PixelFormat.rgba8888,
      (next) {
        final old = image;
        image = next;
        notifyListeners();
        // The frame on the screen can still draw the old picture.
        WidgetsBinding.instance.addPostFrameCallback((_) => old?.dispose());
      },
    );
  }

  void viewport(double next) {
    width = next;
    notifyListeners();
  }

  void preferences(bool dark, bool opaque, bool contrast, bool forcedColors) {
    this
      ..dark = dark
      ..opaque = opaque
      ..contrast = contrast
      ..forcedColors = forcedColors;
    notifyListeners();
  }
}

/// What a generated demo calls. A property that the setup has not set keeps the demo's own value.
extension DemoValues on DemoHost {
  T read<T>(String ref, String name, T own) {
    final props = _props[ref];
    if (props == null || !props.containsKey(name)) return own;
    final value = props[name];
    if (value is List) return value.cast<String>() as T;
    // The page has one kind of number.
    return (value is int && own is! int ? value.toDouble() : value) as T;
  }

  String text(String ref) => _texts[ref]!;

  void signal(String part, String ref, String name, Object? detail) =>
      page.signal(part, ref, name, detail == null ? '' : jsonEncode(detail));
}
