/// Liquid Glass, drawn from the backdrop that Impeller hands to a shader.
library;

import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import 'proto_optics.dart';

enum ProtoGlassVariant { regular, clear }

/// Why a part shows its opaque fallback instead of glass.
enum ProtoGlassRefusal {
  /// The renderer has no backdrop shader, as Skia and every browser.
  engineUnsupported,

  /// The user asks for less transparency or more contrast.
  preference,
}

/// A preference that a part does not know. It shows glass all the same.
enum ProtoGlassNotice {
  /// The application has not stated it with [ProtoGlassPreferences].
  transparencyUnknown,

  /// There is no [MediaQuery] around the part.
  contrastUnknown,
}

/// States what Flutter cannot report: whether the user asks for less transparency.
class ProtoGlassPreferences extends InheritedWidget {
  const ProtoGlassPreferences({
    super.key,
    required this.reducedTransparency,
    required super.child,
  });
  final bool reducedTransparency;

  @override
  bool updateShouldNotify(ProtoGlassPreferences old) =>
      old.reducedTransparency != reducedTransparency;
}

/// Paints glass below [child]. No ancestor may clip the shadow or save a layer around it with a
/// clip. Parts below one [BackdropGroup] share a copy of the backdrop; they must not overlap.
class ProtoGlass extends StatefulWidget {
  const ProtoGlass({
    super.key,
    required this.variant,
    required this.scheme,
    required this.radius,
    required this.fallback,
    this.tint,
    this.pressed = false,
    this.motionLight = false,
    this.onRefusal,
    this.onNotice,
    this.child,
  });
  final ProtoGlassVariant variant;

  /// Of the theme that the app shows, which can differ from that of the system.
  final Brightness scheme;
  final double radius;

  /// The opaque color that stands in when there is no glass.
  final Color fallback;

  /// The style fill of a tinted regular glass. Null leaves the glass untinted; clear glass ignores it.
  final Color? tint;

  /// Whether the press candidate holds now. Lights the glass under the finger without moving it.
  final bool pressed;

  /// 由根动效统一绘制光斑，避免在玻璃与普通填充之间切换时重复叠加。
  final bool motionLight;

  /// Null once the part shows glass. It runs after the frame that shows something else than the
  /// last one.
  final ValueChanged<ProtoGlassRefusal?>? onRefusal;

  /// What the part does not know while it shows glass. It runs after the frame when that changes.
  final ValueChanged<Set<ProtoGlassNotice>>? onNotice;
  final Widget? child;

  /// Where the app bundles the shader.
  static String asset = 'shaders/proto_glass.frag';
  static ui.FragmentProgram? _program;
  static Future<void>? _loading;

  /// Loads the shader, so that the first frame already shows glass.
  static Future<void> load() => _loading ??= () async {
    try {
      _program = await ui.FragmentProgram.fromAsset(asset);
    } finally {
      if (_program == null) _loading = null;
    }
  }();

  @override
  State<ProtoGlass> createState() => _ProtoGlassState();
}

class _ProtoGlassState extends State<ProtoGlass> {
  ui.FragmentShader? _shader;
  (ProtoGlassRefusal?,)? _reported;
  Set<ProtoGlassNotice> _noticed = const {};
  Offset? _contact;

  @override
  void initState() {
    super.initState();
    if (!ui.ImageFilter.isShaderFilterSupported) return;
    if (ProtoGlass._program == null) {
      ProtoGlass.load().then((_) {
        if (mounted) setState(_attach);
      });
    } else {
      _attach();
    }
  }

  void _attach() => _shader = ProtoGlass._program!.fragmentShader();

  @override
  void dispose() {
    _shader?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduced = context
        .dependOnInheritedWidgetOfExactType<ProtoGlassPreferences>()
        ?.reducedTransparency;
    final contrast = MediaQuery.maybeHighContrastOf(context);
    final refusal = !ui.ImageFilter.isShaderFilterSupported
        ? ProtoGlassRefusal.engineUnsupported
        : reduced == true || contrast == true
        ? ProtoGlassRefusal.preference
        : null;
    final shader = refusal == null ? _shader : null;
    if (refusal != null || shader != null) {
      _report(refusal, {
        if (shader != null && reduced == null)
          ProtoGlassNotice.transparencyUnknown,
        if (shader != null && contrast == null)
          ProtoGlassNotice.contrastUnknown,
      });
    }
    final surface = _GlassSurface(
      shader: shader,
      variant: widget.variant,
      scheme: widget.scheme,
      radius: widget.radius,
      fallback: widget.fallback,
      tint: widget.tint,
      pressed: widget.pressed && !widget.motionLight,
      spot: _contact,
      backdropKey: BackdropGroup.of(context)?.backdropKey,
      child: widget.child,
    );
    if (widget.motionLight) return surface;
    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (event) => _contact = event.localPosition,
      onPointerMove: (event) {
        if (!widget.pressed) return;
        setState(() => _contact = event.localPosition);
      },
      child: surface,
    );
  }

  void _report(ProtoGlassRefusal? refusal, Set<ProtoGlassNotice> notices) {
    final refused = _reported != (refusal,);
    final noticed = !setEquals(_noticed, notices);
    if (!refused && !noticed) return;
    _reported = (refusal,);
    _noticed = notices;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && refused) widget.onRefusal?.call(refusal);
      if (mounted && noticed) widget.onNotice?.call(notices);
    });
  }
}

class _GlassSurface extends SingleChildRenderObjectWidget {
  const _GlassSurface({
    required this.shader,
    required this.variant,
    required this.scheme,
    required this.radius,
    required this.fallback,
    required this.tint,
    required this.pressed,
    required this.spot,
    required this.backdropKey,
    super.child,
  });
  final ui.FragmentShader? shader;
  final ProtoGlassVariant variant;
  final Brightness scheme;
  final double radius;
  final Color fallback;
  final Color? tint;
  final bool pressed;
  final Offset? spot;
  final BackdropKey? backdropKey;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderGlass(this);

  @override
  void updateRenderObject(BuildContext context, _RenderGlass renderObject) =>
      renderObject.surface = this;
}

class _RenderGlass extends RenderProxyBox {
  _RenderGlass(this._surface);
  _GlassSurface _surface;
  set surface(_GlassSurface value) {
    final old = _surface;
    _surface = value;
    if (old.shader == value.shader &&
        old.variant == value.variant &&
        old.scheme == value.scheme &&
        old.radius == value.radius &&
        old.fallback == value.fallback &&
        old.tint == value.tint &&
        old.pressed == value.pressed &&
        old.spot == value.spot &&
        old.backdropKey == value.backdropKey) {
      return;
    }
    if ((old.shader == null) != (value.shader == null)) {
      markNeedsCompositingBitsUpdate();
    }
    markNeedsPaint();
  }

  final _clip = LayerHandle<ClipRectLayer>();
  final _glass = LayerHandle<_GlassLayer>();

  @override
  bool get alwaysNeedsCompositing => _surface.shader != null;

  @override
  void dispose() {
    _clip.layer = null;
    _glass.layer = null;
    super.dispose();
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    final box = offset & size;
    final radius = _surface.radius.clamp(0.0, size.shortestSide / 2);
    final shader = _surface.shader;
    if (shader == null || size.isEmpty) {
      _clip.layer = null;
      _glass.layer = null;
      context.canvas.drawRRect(
        RRect.fromRectAndRadius(box, Radius.circular(radius)),
        Paint()..color = _surface.fallback,
      );
    } else {
      final clear = _surface.variant == ProtoGlassVariant.clear;
      final tint = clear ? null : _surface.tint;
      final spot = _surface.spot ?? Offset(size.width / 2, size.height / 2);
      final side = size.shortestSide;
      final layer = _glass.layer ??= _GlassLayer();
      shader
        ..setFloat(8, size.width)
        ..setFloat(9, size.height)
        ..setFloat(10, radius)
        ..setFloat(11, clear ? 1 : 0)
        ..setFloat(12, _surface.scheme == Brightness.dark ? 1 : 0)
        ..setFloat(13, tint != null ? 1 : 0)
        ..setFloat(14, tint?.r ?? 0)
        ..setFloat(15, tint?.g ?? 0)
        ..setFloat(16, tint?.b ?? 0)
        ..setFloat(17, _surface.pressed ? 1 : 0)
        ..setFloat(18, spot.dx)
        ..setFloat(19, spot.dy);
      layer
        ..backdropKey = _surface.backdropKey
        ..show(
          shader,
          clear
              ? glassBlurClear
              : ui.lerpDouble(
                  glassBlurRegularSmall,
                  glassBlurRegularLarge,
                  ((side - glassBlurSideSmall) /
                          (glassBlurSideLarge - glassBlurSideSmall))
                      .clamp(0.0, 1.0),
                )!,
          offset,
        );
      // Beyond this distance the shadow changes no channel by half a level.
      const shadow = glassShadowGrow + 2.5 * glassShadowBlur;
      _clip.layer = context.pushClipRect(
        true,
        offset,
        clear
            ? (Offset.zero & size).inflate(1)
            : (const Offset(0, glassShadowDown) & size).inflate(shadow),
        (context, _) => context.addLayer(layer),
        oldLayer: _clip.layer,
      );
    }
    super.paint(context, offset);
  }
}

/// Impeller cuts its blur off early. The result is as wide as a Gaussian with this share of the
/// sigma that it was given.
const _engineBlur = 0.85;

/// Finds the part in the backdrop while the scene is put together, so that a scroll or a moving
/// ancestor needs no build and no paint.
class _GlassLayer extends BackdropFilterLayer {
  late ui.FragmentShader _shader;
  late double _blur;
  late Offset _corner;
  List<double>? _place;
  ui.ImageFilter? _current;

  void show(ui.FragmentShader shader, double blur, Offset corner) {
    _shader = shader;
    _blur = blur;
    _corner = corner;
    _place = null;
  }

  @override
  ui.ImageFilter? get filter => _current;

  @override
  bool get alwaysNeedsAddToScene => true;

  /// The setters of the base class ask for it; this layer never needs asking.
  @override
  void markNeedsAddToScene() {}

  @override
  void addToScene(ui.SceneBuilder builder) {
    final path = <ContainerLayer>[this];
    for (var at = parent; at != null; at = at.parent) {
      path.add(at);
    }
    final transform = Matrix4.identity();
    for (var i = path.length - 1; i > 0; i--) {
      path[i].applyTransform(path[i - 1], transform);
    }
    Offset at(Offset point) => MatrixUtils.transformPoint(transform, point);
    final corner = at(_corner);
    final across = at(_corner + const Offset(1, 0)) - corner;
    final down = at(_corner + const Offset(0, 1)) - corner;
    final place = [
      corner.dx,
      corner.dy,
      across.dx,
      across.dy,
      down.dx,
      down.dy,
    ];
    if (!listEquals(place, _place)) {
      _place = place;
      for (final (index, value) in place.indexed) {
        _shader.setFloat(index + 2, value);
      }
      _current = ui.ImageFilter.compose(
        outer: ui.ImageFilter.shader(_shader),
        inner: ui.ImageFilter.blur(
          sigmaX: _blur / _engineBlur,
          sigmaY: _blur / _engineBlur,
        ),
      );
    }
    super.addToScene(builder);
  }
}
