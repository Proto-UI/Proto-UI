/// Liquid Glass, drawn from an Impeller backdrop or an app-provided picture.
library;

import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/physics.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import 'proto_optics.dart';

/// Sampling precision for glass. Shape, optical radius, tint and input stay in logical pixels.
enum ProtoGlassQuality { full, balanced, economy }

/// Sets a ceiling on the cost of glass in a subtree. Fixed full precision is the default.
///
/// When [adaptive] is on, compare raster times with the display's frame interval.
/// Flutter reports engine-wide timings in batches. One batch can cause at most
/// one step. A host without frame timings continues at the requested precision.
class ProtoGlassPerformance extends StatefulWidget {
  const ProtoGlassPerformance({
    super.key,
    this.quality = ProtoGlassQuality.full,
    this.adaptive = false,
    required this.child,
  });

  final ProtoGlassQuality quality;
  final bool adaptive;
  final Widget child;

  /// The current precision, including any automatic reduction.
  static ProtoGlassQuality of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<_Precision>()?.quality ??
      ProtoGlassQuality.full;

  @override
  State<ProtoGlassPerformance> createState() => _PerformanceState();
}

class _Precision extends InheritedWidget {
  const _Precision(this.quality, {required super.child});
  final ProtoGlassQuality quality;

  @override
  bool updateShouldNotify(_Precision old) => old.quality != quality;
}

class _PerformanceState extends State<ProtoGlassPerformance> {
  late ProtoGlassQuality _quality = widget.quality;
  int _pressure = 0;
  double _rate = 0;
  late ui.FlutterView _view;

  @override
  void initState() {
    super.initState();
    if (widget.adaptive) WidgetsBinding.instance.addTimingsCallback(_timings);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _view = View.of(context);
  }

  @override
  void didUpdateWidget(ProtoGlassPerformance old) {
    super.didUpdateWidget(old);
    if (widget.adaptive != old.adaptive) {
      if (widget.adaptive) {
        WidgetsBinding.instance.addTimingsCallback(_timings);
      } else {
        WidgetsBinding.instance.removeTimingsCallback(_timings);
      }
    }
    if (widget.adaptive != old.adaptive || widget.quality != old.quality) {
      _pressure = 0;
      _quality = widget.quality;
    }
  }

  void _timings(List<ui.FrameTiming> frames) {
    if (!mounted || !widget.adaptive) return;
    final rate = _view.display.refreshRate;
    if (rate <= 0 || !rate.isFinite) return;
    if (_rate != rate) {
      _rate = rate;
      _pressure = 0;
    }
    final budget = Duration.microsecondsPerSecond / rate;
    for (final frame in frames) {
      final time = frame.rasterDuration.inMicroseconds;
      if (time <= 0) continue;
      if (time > budget && _quality != ProtoGlassQuality.economy) {
        _pressure = math.max(_pressure, 0) + 1;
      } else if (time < budget * glassQualityHeadroom &&
          _quality != widget.quality) {
        _pressure = math.min(_pressure, 0) - 1;
      } else {
        _pressure = 0;
      }
      if (_pressure >= glassQualitySlow || _pressure <= -glassQualityFast) {
        setState(() {
          _quality = ProtoGlassQuality.values[_quality.index + _pressure.sign];
          _pressure = 0;
        });
        // All remaining samples were still rendered at the previous precision.
        break;
      }
    }
  }

  @override
  Widget build(BuildContext context) =>
      _Precision(_quality, child: widget.child);

  @override
  void dispose() {
    if (widget.adaptive) {
      WidgetsBinding.instance.removeTimingsCallback(_timings);
    }
    super.dispose();
  }
}

/// Build the three discrete sampling kernels once, outside the fragment and frame loops.
/// A lens uses a separable Gaussian. The two axes share the same four symmetric weights.
class _Sampling {
  _Sampling(this.scale) {
    final radius = (3 * scale).floor();
    final weights = List.generate(
      4,
      (i) => i > radius ? 0.0 : math.exp(-0.32 * i * i / (scale * scale)),
    );
    final total = 1 + 2 * (weights[1] + weights[2] + weights[3]);
    uniforms = [
      (24 * scale).roundToDouble(),
      (34 * scale).roundToDouble(),
      0.8 / scale,
      for (final weight in weights) weight / total,
    ];
  }
  final double scale;
  late final List<double> uniforms;
  static final plans = {
    ProtoGlassQuality.full: _Sampling(1),
    ProtoGlassQuality.balanced: _Sampling(glassQualityBalanced),
    ProtoGlassQuality.economy: _Sampling(glassQualityEconomy),
  };
}

/// A `lens` is the glass of a control under a finger: sharp inside, bent at its edge.
enum ProtoGlassVariant { regular, clear, frosted, lens }

/// How much smaller a lens shows its backdrop: by the shares [x] and [y] once the part has grown so
/// far that its laid-out size is the share [rest] of the shown one.
typedef ProtoGlassMinify = ({double x, double y, double rest});

/// Why a part shows its opaque fallback instead of glass.
enum ProtoGlassRefusal {
  /// The renderer has no backdrop shader and no usable picture is available.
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

typedef ProtoGlassSpring = ({double response, double damping});

/// Lets the glass of a part and the look of its style fade into each other. The content keeps its
/// place in the tree, so nothing in it starts anew.
class ProtoGlassFade extends StatefulWidget {
  const ProtoGlassFade({
    super.key,
    required this.glass,
    required this.enter,
    required this.leave,
    this.motionLight = false,
    required this.style,
    required this.child,
  });

  /// The glass that is asked for now, without a child. The last one stays while it leaves.
  final ProtoGlass? glass;

  /// Null changes at once.
  final ProtoGlassSpring? enter, leave;

  /// As [ProtoGlass.motionLight], also while no glass is asked for.
  final bool motionLight;

  /// Draws the style of the part into the box that it gets. It covers the glass.
  final Widget style;
  final Widget child;

  @override
  State<ProtoGlassFade> createState() => _ProtoGlassFadeState();
}

class _ProtoGlassFadeState extends State<ProtoGlassFade>
    with SingleTickerProviderStateMixin {
  late ProtoGlass? _glass = widget.glass;
  late final _cover = AnimationController.unbounded(
    vsync: this,
    value: _glass == null ? 1 : 0,
  )..addListener(_step);

  /// As near as this the end is reached. A spring that passes it does not come back.
  static const _near = 0.003;

  void _step() => setState(() {
    final leaving = widget.glass == null;
    final there = leaving ? _cover.value >= 1 - _near : _cover.value <= _near;
    if (there && _cover.isAnimating) _cover.stop();
  });

  @override
  void didUpdateWidget(ProtoGlassFade old) {
    super.didUpdateWidget(old);
    final leaving = widget.glass == null;
    if (!leaving) _glass = widget.glass;
    if (leaving == (old.glass == null)) return;
    final end = leaving ? 1.0 : 0.0;
    final spring = leaving ? old.leave : widget.enter;
    if (spring == null ||
        (MediaQuery.maybeDisableAnimationsOf(context) ?? false)) {
      _cover.value = end;
      return;
    }
    final speed = 2 * math.pi / spring.response;
    _cover.animateWith(
      SpringSimulation(
        SpringDescription.withDampingRatio(
          mass: 1,
          stiffness: speed * speed,
          ratio: spring.damping,
        ),
        _cover.value,
        end,
        _cover.isAnimating ? _cover.velocity : 0,
      ),
    );
  }

  @override
  void dispose() {
    _cover.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final value = _cover.value;
    final cover = value >= 1 - _near
        ? 1.0
        : value <= _near
        ? 0.0
        : value;
    final glass = _glass;
    return ProtoGlass(
      variant: glass?.variant ?? ProtoGlassVariant.regular,
      scheme: glass?.scheme ?? Brightness.light,
      radius: glass?.radius ?? 0,
      fallback: glass?.fallback ?? const Color(0x00000000),
      tint: glass?.tint,
      pressed: glass?.pressed ?? false,
      motionLight: widget.motionLight,
      thin: glass?.thin ?? false,
      minify: glass?.minify,
      cover: glass == null ? 1 : cover,
      child: Stack(
        fit: StackFit.passthrough,
        clipBehavior: Clip.none,
        children: [
          Positioned.fill(
            child: Visibility(
              visible: cover > 0,
              child: Opacity(opacity: cover, child: widget.style),
            ),
          ),
          widget.child,
        ],
      ),
    );
  }
}

/// A snapshot of the app background for renderers without Impeller (including
/// Flutter Web). Supply an opaque image of the whole view
/// and preload [ProtoGlass.load]. The caller owns the image and replaces it
/// when the background changes. Keep other content out from under the glass.
class ProtoGlassBackdrop extends InheritedWidget {
  const ProtoGlassBackdrop({
    super.key,
    required this.image,
    this.pixelRatio,
    this.onRefusal,
    required super.child,
  });

  final ui.Image? image;

  /// Pixels per logical pixel. Defaults to the device pixel ratio.
  final double? pixelRatio;

  /// Reports changes in the admission of each glass part over this backdrop.
  final ValueChanged<ProtoGlassRefusal?>? onRefusal;

  @override
  bool updateShouldNotify(ProtoGlassBackdrop old) =>
      old.image != image ||
      old.pixelRatio != pixelRatio ||
      old.onRefusal != onRefusal;
}

typedef _Backdrop = ({ui.Image image, double scale, double ratio});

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
    this.thin = false,
    this.minify,
    this.cover = 0,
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

  /// A thin lens bends less, adds no haze and has the rim of clear glass.
  final bool thin;
  final ProtoGlassMinify? minify;

  /// How far the style covers the glass, from 0 to 1. At 1 there is no glass and no fallback.
  final double cover;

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
    final impeller = ui.ImageFilter.isShaderFilterSupported;
    final source = context
        .dependOnInheritedWidgetOfExactType<ProtoGlassBackdrop>();
    final image = source?.image;
    _Backdrop? backdrop;
    if (!impeller && image != null && ProtoGlass._program != null) {
      final view = View.of(context);
      final ratio = source?.pixelRatio ?? view.devicePixelRatio;
      final scale = ratio / view.devicePixelRatio;
      final size = view.physicalSize * scale;
      if (size.isFinite &&
          image.width == size.width.round() &&
          image.height == size.height.round()) {
        backdrop = (image: image, scale: scale, ratio: ratio);
      }
    }
    final refusal = !impeller && backdrop == null
        ? ProtoGlassRefusal.engineUnsupported
        : reduced == true || contrast == true
        ? ProtoGlassRefusal.preference
        : null;
    if (!impeller) {
      if (refusal == null) {
        _shader ??= ProtoGlass._program!.fragmentShader();
      } else {
        _shader?.dispose();
        _shader = null;
      }
    }
    final covered = widget.cover >= 1;
    final shader = refusal == null && !covered ? _shader : null;
    if (covered) {
      // Nothing to report: the part shows its style and asks for no glass.
    } else if (refusal != null || shader != null) {
      _report(refusal, source?.onRefusal, {
        if (shader != null && reduced == null)
          ProtoGlassNotice.transparencyUnknown,
        if (shader != null && contrast == null)
          ProtoGlassNotice.contrastUnknown,
      });
    }
    final surface = _GlassSurface(
      shader: shader,
      quality: shader == null
          ? ProtoGlassQuality.full
          : ProtoGlassPerformance.of(context),
      backdrop: shader == null ? null : backdrop,
      variant: widget.variant,
      scheme: widget.scheme,
      radius: widget.radius,
      fallback: covered ? const Color(0x00000000) : widget.fallback,
      thin: widget.thin,
      minify: widget.minify,
      cover: widget.cover,
      density: View.of(context).devicePixelRatio,
      tint: widget.tint,
      pressed: widget.pressed && !widget.motionLight,
      spot: _contact,
      // A lens lies over other glass, which a shared copy of the backdrop would leave out.
      backdropKey: widget.variant == ProtoGlassVariant.lens
          ? null
          : BackdropGroup.of(context)?.backdropKey,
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

  void _report(
    ProtoGlassRefusal? refusal,
    ValueChanged<ProtoGlassRefusal?>? report,
    Set<ProtoGlassNotice> notices,
  ) {
    final refused = _reported != (refusal,);
    final noticed = !setEquals(_noticed, notices);
    if (!refused && !noticed) return;
    _reported = (refusal,);
    _noticed = notices;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && refused) {
        widget.onRefusal?.call(refusal);
        report?.call(refusal);
      }
      if (mounted && noticed) widget.onNotice?.call(notices);
    });
  }
}

class _GlassSurface extends SingleChildRenderObjectWidget {
  const _GlassSurface({
    required this.shader,
    required this.quality,
    required this.backdrop,
    required this.variant,
    required this.scheme,
    required this.radius,
    required this.fallback,
    required this.thin,
    required this.minify,
    required this.cover,
    required this.density,
    required this.tint,
    required this.pressed,
    required this.spot,
    required this.backdropKey,
    super.child,
  });
  final ui.FragmentShader? shader;
  final ProtoGlassQuality quality;
  final _Backdrop? backdrop;
  final ProtoGlassVariant variant;
  final Brightness scheme;
  final double radius;
  final Color fallback;
  final bool thin;
  final ProtoGlassMinify? minify;
  final double cover;
  final double density;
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
        old.quality == value.quality &&
        old.backdrop == value.backdrop &&
        old.variant == value.variant &&
        old.scheme == value.scheme &&
        old.radius == value.radius &&
        old.fallback == value.fallback &&
        old.thin == value.thin &&
        old.minify == value.minify &&
        old.cover == value.cover &&
        old.density == value.density &&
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
      final frosted = _surface.variant == ProtoGlassVariant.frosted;
      final lens = _surface.variant == ProtoGlassVariant.lens;
      final tint = clear || frosted || lens ? null : _surface.tint;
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
        ..setFloat(19, spot.dy)
        ..setFloat(20, frosted ? 1 : 0)
        ..setFloat(21, lens ? (_surface.thin ? 2 : 1) : 0)
        ..setFloat(22, lens && _surface.thin ? 1 - _surface.cover : 1)
        ..setFloat(23, 1 - _surface.cover)
        ..setFloat(24, 1)
        ..setFloat(25, 1);
      layer
        ..backdropKey = _surface.backdropKey
        ..show(
          shader,
          _Sampling.plans[_surface.quality]!,
          lens
              ? 0
              : clear
              ? glassBlurClear
              : frosted
              ? glassBlurFrosted
              : ui.lerpDouble(
                  glassBlurRegularSmall,
                  glassBlurRegularLarge,
                  ((side - glassBlurSideSmall) /
                          (glassBlurSideLarge - glassBlurSideSmall))
                      .clamp(0.0, 1.0),
                )!,
          offset,
          _surface.backdrop,
          lens
              ? (
                  size: size,
                  radius: radius,
                  density: _surface.density,
                  thin: _surface.thin,
                  minify: _surface.minify,
                )
              : null,
        );
      // Beyond this distance the shadow changes no channel by half a level.
      const shadow = glassShadowGrow + 2.5 * glassShadowBlur;
      _clip.layer = context.pushClipRect(
        true,
        offset,
        clear
            ? (Offset.zero & size).inflate(1)
            : lens
            ? (Offset(0, glassLensShadowDown * side) & size).inflate(
                2.5 * glassLensShadowBlur * side,
              )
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

typedef _Lens = ({
  Size size,
  double radius,
  double density,
  bool thin,
  ProtoGlassMinify? minify,
});

/// How many times as far a lens of this growth reads from its middle, as the Web host has it.
Offset _lensView(_Lens lens, double growth) {
  final minify = lens.minify;
  if (minify == null) return const Offset(1, 1);
  final (:x, :y, :rest) = minify;
  final share = (growth - 1) / (1 / rest - 1);
  if (lens.thin) {
    final most = (share / 0.75).clamp(0.0, 1.0);
    return Offset(1 / (1 - (1 - x) * most), 1 / (1 - (1 - y) * most));
  }
  final tall = (y * share).clamp(0.25, 1.0);
  return Offset(1 / (1 - (1 - x) / (1 - y) * (1 - tall)), 1 / tall);
}

typedef _BlurKey = ({int width, int height, double sigma});

/// A shared, immutable Skia texture. Only a live layer holds a lease. Two
/// different app images, even of the same size, can never share pixels.
class _BlurTexture {
  _BlurTexture(this._pool, this._key, this.image);
  static final _pools = Expando<Map<_BlurKey, _BlurTexture>>();
  final Map<_BlurKey, _BlurTexture> _pool;
  final _BlurKey _key;
  final ui.Image image;
  int _users = 0;

  static _BlurTexture acquire(_Backdrop source, double blur, double precision) {
    final input = source.image;
    final pool = _pools[input] ??= {};
    final key = (
      width: (input.width * precision).ceil(),
      height: (input.height * precision).ceil(),
      sigma: blur * source.ratio,
    );
    final result = pool.putIfAbsent(key, () {
      final recorder = ui.PictureRecorder();
      final canvas = Canvas(recorder);
      // Round each axis independently. Keep the physical blur radius and UV
      // mapping intact even for an odd-sized picture or fractional pixel ratio.
      final paint = Paint()
        ..imageFilter = ui.ImageFilter.blur(
          sigmaX: key.sigma * (key.width / input.width),
          sigmaY: key.sigma * (key.height / input.height),
          tileMode: TileMode.clamp,
        );
      if (key.width == input.width && key.height == input.height) {
        canvas.drawImage(input, Offset.zero, paint);
      } else {
        canvas.drawImageRect(
          input,
          Rect.fromLTWH(0, 0, input.width.toDouble(), input.height.toDouble()),
          Rect.fromLTWH(0, 0, key.width.toDouble(), key.height.toDouble()),
          paint..filterQuality = FilterQuality.low,
        );
      }
      final picture = recorder.endRecording();
      try {
        return _BlurTexture(
          pool,
          key,
          picture.toImageSync(key.width, key.height),
        );
      } finally {
        picture.dispose();
      }
    });
    result._users++;
    return result;
  }

  void release() {
    if (--_users > 0) return;
    _pool.remove(_key);
    image.dispose();
  }
}

/// Finds the part in the backdrop while the scene is put together, so that a scroll or a moving
/// ancestor needs no build and no paint.
class _GlassLayer extends BackdropFilterLayer {
  late ui.FragmentShader _shader;
  double _blur = 0;
  late Offset _corner;
  _Lens? _lens;
  List<double>? _place;
  (double, double)? _seen, _drawn;
  ui.ImageFilter? _current;

  _Backdrop? _backdrop;
  _BlurTexture? _texture;
  _Sampling? _sampling;
  ui.ImageFilter? _filter;
  ui.Picture? _frame;

  @override
  void dispose() {
    _texture?.release();
    _frame?.dispose();
    super.dispose();
  }

  void show(
    ui.FragmentShader shader,
    _Sampling sampling,
    double blur,
    Offset corner,
    _Backdrop? backdrop,
    _Lens? lens,
  ) {
    final changed = sampling != _sampling || shader != _shader;
    if (changed) {
      for (final (i, value) in sampling.uniforms.indexed) {
        shader.setFloat(26 + i, value);
      }
    }
    if (_backdrop != backdrop || _blur != blur || changed) {
      _texture?.release();
      _texture = null;
      _backdrop = backdrop;
      if (backdrop != null) {
        final image = backdrop.image;
        if (blur > 0) {
          _texture = _BlurTexture.acquire(backdrop, blur, sampling.scale);
        }
        // The shader works in original scene coordinates. The GPU normalizes
        // UVs against the smaller texture. A sharp lens reads the source directly.
        shader
          ..setFloat(0, image.width.toDouble())
          ..setFloat(1, image.height.toDouble())
          ..setImageSampler(
            0,
            _texture?.image ?? image,
            filterQuality: FilterQuality.low,
          );
      } else if (_blur != blur) {
        _filter = blur == 0
            ? null
            : ui.ImageFilter.blur(
                sigmaX: blur / _engineBlur,
                sigmaY: blur / _engineBlur,
              );
      }
    }
    _sampling = sampling;
    _shader = shader;
    _blur = blur;
    _corner = corner;
    _lens = lens;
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
    final scale = _backdrop?.scale ?? 1;
    final transform = Matrix4.diagonal3Values(scale, scale, 1);
    for (var i = path.length - 1; i > 0; i--) {
      path[i].applyTransform(path[i - 1], transform);
    }
    Offset at(Offset point) => MatrixUtils.transformPoint(transform, point);
    final corner = at(_corner);
    var across = at(_corner + const Offset(1, 0)) - corner;
    var down = at(_corner + const Offset(0, 1)) - corner;
    final lens = _lens;
    if (lens != null) {
      // Its optics have measures on the screen, so a grown lens counts in shown pixels.
      final density = lens.density * scale;
      final wide = across.distance / density, tall = down.distance / density;
      if (wide > 0 && tall > 0) {
        final view = _lensView(lens, wide);
        across /= wide;
        down /= tall;
        _shader
          ..setFloat(8, lens.size.width * wide)
          ..setFloat(9, lens.size.height * tall)
          ..setFloat(10, lens.radius * math.min(wide, tall))
          ..setFloat(24, view.dx)
          ..setFloat(25, view.dy);
        _seen = (wide, tall);
      }
    }
    final place = [
      corner.dx,
      corner.dy,
      across.dx,
      across.dy,
      down.dx,
      down.dy,
    ];
    if (!listEquals(place, _place) || _seen != _drawn) {
      _drawn = _seen;
      _place = place;
      for (final (index, value) in place.indexed) {
        _shader.setFloat(index + 2, value);
      }
      final image = _backdrop?.image;
      if (image != null) {
        final inverse = Matrix4.tryInvert(transform);
        _frame?.dispose();
        _frame = null;
        if (inverse != null) {
          // Fragment coordinates must address the same physical pixels as the
          // source texture, including during a parent's transform animation.
          final recorder = ui.PictureRecorder();
          Canvas(recorder)
            ..transform(inverse.storage)
            ..drawRect(
              Rect.fromLTWH(
                0,
                0,
                image.width.toDouble(),
                image.height.toDouble(),
              ),
              Paint()..shader = _shader,
            );
          _frame = recorder.endRecording();
        }
      } else {
        final bend = ui.ImageFilter.shader(_shader);
        _current = _filter == null
            ? bend
            : ui.ImageFilter.compose(outer: bend, inner: _filter!);
      }
    }
    if (_backdrop != null) {
      if (_frame != null) builder.addPicture(Offset.zero, _frame!);
      return;
    }
    super.addToScene(builder);
  }
}
