import 'dart:math' as math;
import 'package:flutter/foundation.dart' show mapEquals;
import 'package:flutter/widgets.dart';

import 'proto_layout.dart';
import 'proto_support.dart';

export 'proto_layout.dart' show ProtoFlow, ProtoFlowStyle;

/// The style records that `lowerNativeStyles` of the compiler wrote, for one colour scheme.
///
/// A record holds resolved longhands. A token without a record is an error of the build, so it
/// throws here and does not paint an unstyled part.
@immutable
class ProtoStyles {
  const ProtoStyles(
    this.records,
    this.scheme, {
    this.families = const {},
    this.viewport = double.infinity,
  });

  final Map<String, dynamic> records;
  final Brightness scheme;

  /// The font of the names `sans` and `mono`.
  final Map<String, String> families;

  /// The width that a `from` of a record is compared with.
  final double viewport;

  /// The longhands of an element with [tokens]. The record `~*` is the rule that a website has for
  /// each element.
  Map<String, dynamic> resolve(List<String> tokens) =>
      _merge([if (records.containsKey('~*')) '~*', ...tokens]);

  /// A higher order wins, and then the later token.
  Map<String, dynamic> _merge(List<String> tokens) {
    final found = [
      for (final token in tokens)
        records[token] as Map<String, dynamic>? ??
            (throw FlutterError('No native style record for "$token".')),
    ].where((record) => viewport >= (record['from'] as num? ?? 0));
    final orders = {for (final record in found) record['order'] as num}.toList()
      ..sort();
    return {
      for (final order in orders)
        for (final record in found)
          if (record['order'] == order)
            ...record['set'] as Map<String, dynamic>,
    };
  }

  /// Glass takes the place of the fill and its shadows. A ring stays with the content.
  TokenSurface surface(List<String> tokens) {
    final style = resolve(tokens);
    return TokenSurface(
      fill: _color(style['background']),
      radius: (style['radiusTopLeft'] as num?)?.toDouble() ?? 0,
      scheme: scheme,
      contentTokens: [
        for (final token in tokens)
          if (!_onlySurface(records[token] as Map<String, dynamic>)) token,
      ],
    );
  }

  static bool _onlySurface(Map<String, dynamic> record) {
    final names = (record['set'] as Map<String, dynamic>).keys;
    return names.isNotEmpty &&
        names.every((name) => name == 'background' || name == 'shadow');
  }

  Widget style(List<String> tokens, Widget child) =>
      _MovingStyle(styles: this, tokens: tokens, child: child);

  @override
  bool operator ==(Object other) =>
      other is ProtoStyles &&
      identical(other.records, records) &&
      other.scheme == scheme &&
      other.viewport == viewport &&
      identical(other.families, families);

  @override
  int get hashCode => Object.hash(
    identityHashCode(records),
    scheme,
    viewport,
    identityHashCode(families),
  );
}

/// Gives every compiled part below it the look of [styles].
class ProtoStyleTheme extends StatelessWidget {
  const ProtoStyleTheme({super.key, required this.styles, required this.child});
  final ProtoStyles styles;
  final Widget child;

  @override
  Widget build(BuildContext context) =>
      TokenTheme(style: styles.style, surface: styles.surface, child: child);
}

/// Adds [tokens] to the root of the part in [child]. They win over the tokens of the part, as the
/// classes of a consumer do in CSS.
class ProtoRootStyle extends InheritedWidget {
  const ProtoRootStyle({super.key, required this.tokens, required super.child});
  final List<String> tokens;

  @override
  bool updateShouldNotify(ProtoRootStyle old) => old.tokens != tokens;
}

/// A text of the application in the style of the boxes around it.
class ProtoText extends StatelessWidget {
  const ProtoText(this.text, {super.key, this.alone = false});
  final String text;

  /// Whether the text has no neighbour, so that the spaces at its ends are at the ends of a line.
  final bool alone;

  @override
  Widget build(BuildContext context) {
    final keeps =
        context.dependOnInheritedWidgetOfExactType<_WhiteSpace>()?.keeps ??
        false;
    var words = text;
    if (!keeps) {
      words = words.replaceAll(RegExp(r'[ \t\n\r\f]+'), ' ');
      if (alone) words = words.trim();
    }
    return Text(switch (context
        .dependOnInheritedWidgetOfExactType<_TextTransform>()
        ?.transform) {
      'uppercase' => words.toUpperCase(),
      'lowercase' => words.toLowerCase(),
      'capitalize' => words.replaceAllMapped(
        _firstLetter,
        (match) => match[0]!.toUpperCase(),
      ),
      _ => words,
    });
  }
}

/// The first letter of a word. An apostrophe does not end a word, and a sign does not start one.
final _firstLetter = RegExp(
  r"(?<![\p{L}\p{N}\p{M}_]|[\p{L}\p{N}\p{M}]['\u2019])\p{L}",
  unicode: true,
);

/// Whether a text keeps the spaces and line breaks of its source.
class _WhiteSpace extends InheritedWidget {
  const _WhiteSpace({required this.keeps, required super.child});
  final bool keeps;

  @override
  bool updateShouldNotify(_WhiteSpace old) => old.keeps != keeps;
}

/// Flutter has no text style for the case of letters.
class _TextTransform extends InheritedWidget {
  const _TextTransform({required this.transform, required super.child});
  final String transform;

  @override
  bool updateShouldNotify(_TextTransform old) => old.transform != transform;
}

/// The line height that an element states as a length. Flutter's text style only has a multiple.
class _LineHeight extends InheritedWidget {
  const _LineHeight({required this.pixels, required super.child});
  final double? pixels;

  @override
  bool updateShouldNotify(_LineHeight old) => old.pixels != pixels;
}

Color? _color(Object? value) => value == null ? null : Color(value as int);

/// Moves to the style of new [tokens] in the time that they declare.
class _MovingStyle extends StatefulWidget {
  const _MovingStyle({
    required this.styles,
    required this.tokens,
    required this.child,
  });
  final ProtoStyles styles;
  final List<String> tokens;
  final Widget child;

  @override
  State<_MovingStyle> createState() => _MovingStyleState();
}

class _MovingStyleState extends State<_MovingStyle>
    with SingleTickerProviderStateMixin {
  late final _clock = AnimationController(vsync: this, value: 1);
  Map<String, dynamic>? _target;
  var _from = const <String, dynamic>{};
  List<String> _root = const [];

  /// Keeps the content when a style adds or takes away a widget around it.
  final _content = GlobalKey();
  bool _faded = false;
  Curve _curve = Curves.linear;
  bool Function(String longhand) _moves = _nothing;

  static bool _nothing(String _) => false;

  Map<String, dynamic> get _to => _target!;
  Map<String, dynamic> get _now => _clock.value == 1
      ? _to
      : {
          for (final name in {..._from.keys, ..._to.keys})
            if (_between(name, _curve.transform(_clock.value))
                case final value?)
              name: value,
        };

  dynamic _between(String name, double t) =>
      _moves(name) ? _mix(name, _from[name], _to[name], t) : _to[name];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _root =
        context.dependOnInheritedWidgetOfExactType<ProtoRootStyle>()?.tokens ??
        const [];
    _move();
  }

  @override
  void didUpdateWidget(_MovingStyle old) {
    super.didUpdateWidget(old);
    _move();
  }

  void _move() {
    final faded = ProtoRootMotion.fadesRoot(context);
    final taken = faded != _faded;
    _faded = faded;
    final next = {
      ...widget.styles.resolve(widget.tokens),
      ...widget.styles._merge(_root),
    };
    if (faded) next.remove('opacity');
    if (_target == null) {
      _target = next;
      return;
    }
    if (mapEquals(next, _to)) return;
    _from = _now;
    _target = next;
    final tokens = [
      for (final token in [...widget.tokens, ..._root])
        token.startsWith('~') ? token.substring(1) : token,
    ];
    final timing = MediaQuery.maybeDisableAnimationsOf(context) ?? false
        ? TokenTransition.none
        : TokenTransition.of(tokens);
    _curve = timing.curve;
    final moves = _moving(tokens);
    // A motion takes the opacity of the root over, and gives it back, at once.
    _moves = taken ? (name) => name != 'opacity' && moves(name) : moves;
    if (timing.duration == Duration.zero) {
      _clock.value = 1;
    } else {
      _clock
        ..duration = timing.duration
        ..forward(from: 0);
    }
  }

  @override
  void dispose() {
    _clock.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final glass = GlassEdge.maybeOf(context);
    // The tokens and the glass belong to this root and not to the parts inside it.
    final content = glass == null
        ? widget.child
        : GlassEdge(shown: false, child: widget.child);
    return AnimatedBuilder(
      animation: _clock,
      child: _root.isEmpty
          ? KeyedSubtree(key: _content, child: content)
          : ProtoRootStyle(key: _content, tokens: const [], child: content),
      builder: (_, child) => _StyleView(widget.styles, {
        ..._now,
        if (glass == true && _to['glassLine'] != null)
          for (final side in ['Top', 'Right', 'Bottom', 'Left'])
            'border${side}Color': 0,
      }, child!),
    );
  }
}

final _isColor = RegExp(r'^background$|^color$|Color$|Fallback$');
final _isShadow = RegExp('^(?:shadow|ring)');
final _isTransform = RegExp('^(?:translate|scale|rotate)');

/// The longhands that the last `transition-*` of [tokens] names.
bool Function(String longhand) _moving(List<String> tokens) {
  final name = tokens.lastWhere(
    (token) =>
        (token == 'transition' || token.startsWith('transition-')) &&
        token != 'transition-present',
    orElse: () => 'transition-none',
  );
  bool named(String property, String longhand) => switch (property) {
    'all' => true,
    'none' => false,
    'colors' => _isColor.hasMatch(longhand),
    'shadow' || 'box-shadow' => _isShadow.hasMatch(longhand),
    'transform' || 'translate' || 'scale' || 'rotate' =>
      property == 'transform'
          ? _isTransform.hasMatch(longhand)
          : longhand.startsWith(property),
    'background-color' => longhand == 'background',
    'border-radius' => longhand.startsWith('radius'),
    'padding' || 'margin' => longhand.startsWith(property),
    'border-color' =>
      longhand.startsWith('border') && longhand.endsWith('Color'),
    _ =>
      longhand ==
          property.replaceAllMapped(
            RegExp('-(.)'),
            (match) => match[1]!.toUpperCase(),
          ),
  };
  final properties = switch (name) {
    'transition' => ['colors', 'opacity', 'shadow', 'transform'],
    _ when name.startsWith('transition-[') =>
      name.substring(12, name.length - 1).split(','),
    _ => [name.substring(11)],
  };
  return (longhand) =>
      properties.any((property) => named(property.trim(), longhand));
}

final _startsAtZero = RegExp(
  r'^(?:padding|margin|radius|ring|translate|rotate)|^border.*Width$',
);
final _staysPositive = RegExp(
  r'^(?:padding|radius|ring|width|height|fontSize)|^border.*Width$',
);
final _startsAtOne = RegExp('^(?:opacity|scale)');

/// The value of [name] between two styles. One that has no value in between changes at once.
dynamic _mix(String name, dynamic from, dynamic to, double t) {
  if (from == to || name == 'zIndex' || name.startsWith('grid')) return to;
  if (name == 'shadow' || name == 'textShadow') return _mixShadows(from, to, t);
  if (_isColor.hasMatch(name)) {
    if (name != 'background' && (from == null || to == null)) return to;
    final clear = Color((from ?? to) as int).withValues(alpha: 0);
    return Color.lerp(
      _color(from) ?? clear,
      _color(to) ?? Color(from as int).withValues(alpha: 0),
      t,
    )!.toARGB32();
  }
  final rest = _startsAtOne.hasMatch(name)
      ? 1
      : _startsAtZero.hasMatch(name)
      ? 0
      : null;
  final a = from ?? rest, b = to ?? rest;
  if (a is num && b is num) {
    final value = a + (b - a) * t;
    // A curve can pass the end, where these have no value.
    if (name == 'opacity') return value.clamp(0, 1);
    return _staysPositive.hasMatch(name) ? math.max(0, value) : value;
  }
  final both = [a, b];
  if (!both.every((value) => value is num || value is List)) return to;
  // A box takes pixels or a share of the room, and not a sum of both.
  if (!name.startsWith('translate') &&
      fraction(a) != fraction(b) &&
      (px(a) != 0 || px(b) != 0))
    return to;
  double mixed(double Function(Object?) part) =>
      part(a) + (part(b) - part(a)) * t;
  final value = [mixed(px), mixed(fraction)];
  return _staysPositive.hasMatch(name)
      ? [for (final part in value) math.max(0, part)]
      : value;
}

/// CSS pairs the layers of two lists, and a missing one is clear.
dynamic _mixShadows(dynamic from, dynamic to, double t) {
  final a = from as List<dynamic>? ?? const [];
  final b = to as List<dynamic>? ?? const [];
  Map<String, dynamic> clear(dynamic layer) => {
    'inset': layer['inset'],
    'x': 0,
    'y': 0,
    'blur': 0,
    'spread': 0,
    'color': 0,
  };
  final layers = <Map<String, dynamic>>[];
  for (var at = 0; at < math.max(a.length, b.length); at++) {
    final start = at < a.length ? a[at] : clear(b[at]);
    final end = at < b.length ? b[at] : clear(a[at]);
    if (start['inset'] != end['inset']) return to;
    double mixed(String name) =>
        px(start[name]) + (px(end[name]) - px(start[name])) * t;
    layers.add({
      'inset': end['inset'],
      for (final name in const ['x', 'y', 'blur', 'spread']) name: mixed(name),
      'color': Color.lerp(
        Color(start['color'] as int),
        Color(end['color'] as int),
        t,
      )!.toARGB32(),
    });
  }
  return layers;
}

class _StyleView extends StatelessWidget {
  const _StyleView(this.styles, this.style, this.child);
  final ProtoStyles styles;
  final Map<String, dynamic> style;
  final Widget child;

  TextStyle _text(TextStyle inherited, double? around) {
    final size =
        (style['fontSize'] as num?)?.toDouble() ?? inherited.fontSize ?? 16;
    // A length needs the font size, because Flutter counts line height in multiples of it.
    double? relative(String name) => switch (style[name]) {
      final List<dynamic> value => px(value) + fraction(value) * size,
      _ => null,
    };
    // A length keeps its height for the texts inside, and a multiple follows their size.
    final line = relative('lineHeight') ?? around;
    final weight = style['fontWeight'] as num?;
    final family = style['fontFamily'] as String?;
    return inherited.copyWith(
      color: _color(style['color']),
      fontSize: size,
      height: line == null ? null : line / size,
      letterSpacing: relative('letterSpacing'),
      fontWeight: weight == null
          ? null
          : FontWeight.values[(weight / 100).round().clamp(1, 9) - 1],
      fontFamily: family == null ? null : styles.families[family],
      fontStyle: switch (style['fontStyle']) {
        'italic' => FontStyle.italic,
        'normal' => FontStyle.normal,
        _ => null,
      },
      fontFeatures: switch (style['fontVariantNumeric']) {
        'tabular-nums' => const [FontFeature.tabularFigures()],
        'normal' => const [],
        _ => null,
      },
      // A browser chooses the optical size from the text size.
      fontVariations: [FontVariation.opticalSize(size)],
      leadingDistribution: TextLeadingDistribution.even,
      shadows: switch (style['textShadow']) {
        final List<dynamic> layers => [
          for (final layer in layers)
            Shadow(
              color: Color(layer['color'] as int),
              offset: Offset(px(layer['x']), px(layer['y'])),
              // Flutter turns a radius into a deviation with a factor of its own.
              blurRadius: math.max(0, (px(layer['blur']) / 2 - 0.5) / 0.57735),
            ),
        ],
        _ => null,
      },
      decoration: switch (style['textDecoration']) {
        'underline' => TextDecoration.underline,
        'line-through' => TextDecoration.lineThrough,
        'none' => TextDecoration.none,
        _ => null,
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    if (style['display'] == 'none') {
      return ProtoHidden(child: ExcludeFocus(child: child));
    }
    final inherited = DefaultTextStyle.of(context);
    final around = context
        .dependOnInheritedWidgetOfExactType<_LineHeight>()
        ?.pixels;
    final text = _text(inherited.style, around);
    final current = text.color ?? const Color(0xff000000);
    final decoration = _StyleDecoration(style, current);
    Widget box = DefaultTextStyle(
      style: text,
      textAlign: switch (style['textAlign']) {
        'center' => TextAlign.center,
        'right' => TextAlign.right,
        'end' => TextAlign.end,
        'left' => TextAlign.left,
        'start' => TextAlign.start,
        _ => inherited.textAlign,
      },
      softWrap: style.containsKey('whiteSpace')
          ? style['whiteSpace'] != 'nowrap'
          : inherited.softWrap,
      overflow: switch (style['textOverflow']) {
        'ellipsis' => TextOverflow.ellipsis,
        'clip' => TextOverflow.clip,
        _ => inherited.overflow,
      },
      child: ProtoBox(
        style: style,
        decoration:
            decoration.paints ||
                style['overflowX'] != null ||
                style['overflowY'] != null
            ? decoration
            : null,
        child: ProtoFlowStyle(
          style: style,
          child: ProtoFlow(children: [child]),
        ),
      ),
    );
    if (style['lineHeight'] case final List<dynamic> height) {
      box = _LineHeight(
        pixels: fraction(height) == 0 ? px(height) : null,
        child: box,
      );
    }
    if (style['whiteSpace'] case final String space) {
      box = _WhiteSpace(
        keeps: space != 'normal' && space != 'nowrap',
        child: box,
      );
    }
    if (style['textTransform'] case final String transform) {
      box = _TextTransform(transform: transform, child: box);
    }
    // CSS scales the box and then moves it.
    final scaleX = style['scaleX'] as num?, scaleY = style['scaleY'] as num?;
    if (scaleX != null || scaleY != null) {
      box = Transform.scale(
        scaleX: scaleX?.toDouble() ?? 1,
        scaleY: scaleY?.toDouble() ?? 1,
        child: box,
      );
    }
    final x = style['translateX'], y = style['translateY'];
    if (x != null || y != null) {
      box = FractionalTranslation(
        translation: Offset(fraction(x), fraction(y)),
        child: Transform.translate(offset: Offset(px(x), px(y)), child: box),
      );
    }
    if (style['rotate'] case final num degrees) {
      box = Transform.rotate(angle: degrees * math.pi / 180, child: box);
    }
    final cursor = switch (style['cursor']) {
      'pointer' => SystemMouseCursors.click,
      'not-allowed' => SystemMouseCursors.forbidden,
      'text' => SystemMouseCursors.text,
      'default' => SystemMouseCursors.basic,
      _ => null,
    };
    if (cursor != null)
      box = MouseRegion(cursor: cursor, opaque: false, child: box);
    if (style['pointerEvents'] == 'none') box = IgnorePointer(child: box);
    // TokenStyle takes over the root opacity during a motion, so it has to be the outer widget.
    if (style['opacity'] case final num opacity) {
      box = Opacity(opacity: opacity.toDouble(), child: box);
    }
    return box;
  }
}

/// Fill, borders and shadows as CSS paints them: an outer shadow never shows through the box.
class _StyleDecoration extends Decoration {
  const _StyleDecoration(this.style, this.current);
  final Map<String, dynamic> style;
  final Color current;

  EdgeInsets get border => edges(style, 'border', 'Width');

  bool get paints =>
      style['background'] != null ||
      border != EdgeInsets.zero ||
      style['shadow'] != null ||
      _ring;

  /// The tokens of a ring draw it. A token that only states its offset draws nothing.
  bool get _ring =>
      style['ringWidth'] != null || style.containsKey('ringFallback');

  Color _or(String name, [String? fallback]) =>
      _color(style[name] ?? style[fallback]) ?? current;

  /// The shadow layers from front to back, as `(inset, offset, blur, spread, colour)`.
  Iterable<(bool, Offset, double, double, Color)> get shadows sync* {
    final ring = px(style['ringWidth']);
    final offset = px(style['ringOffsetWidth']);
    final inset = style['ringInset'] == 1;
    if (_ring && offset > 0)
      yield (
        false,
        Offset.zero,
        0,
        offset,
        _or('ringOffsetColor', 'ringOffsetFallback'),
      );
    if (ring > 0)
      yield (
        inset,
        Offset.zero,
        0,
        ring + offset,
        _or('ringColor', 'ringFallback'),
      );
    for (final layer in style['shadow'] as List<dynamic>? ?? const []) {
      yield (
        layer['inset'] as bool,
        Offset(px(layer['x']), px(layer['y'])),
        px(layer['blur']),
        px(layer['spread']),
        Color(layer['color'] as int),
      );
    }
  }

  RRect shape(Rect rect) => RRect.fromRectAndCorners(
    rect,
    topLeft: Radius.circular(px(style['radiusTopLeft'])),
    topRight: Radius.circular(px(style['radiusTopRight'])),
    bottomRight: Radius.circular(px(style['radiusBottomRight'])),
    bottomLeft: Radius.circular(px(style['radiusBottomLeft'])),
  ).scaleRadii();

  @override
  Path getClipPath(Rect rect, TextDirection textDirection) =>
      Path()..addRRect(shape(rect));

  @override
  BoxPainter createBoxPainter([VoidCallback? onChanged]) => _StylePainter(this);

  @override
  bool operator ==(Object other) =>
      other is _StyleDecoration &&
      other.style == style &&
      other.current == current;

  @override
  int get hashCode => Object.hash(style, current);
}

class _StylePainter extends BoxPainter {
  _StylePainter(this.of);
  final _StyleDecoration of;

  static Paint _soft(Color color, double blur) {
    final paint = Paint()..color = color;
    // CSS states the blur as twice the standard deviation.
    if (blur > 0)
      paint.maskFilter = MaskFilter.blur(BlurStyle.normal, blur / 2);
    return paint;
  }

  static final _far = const Rect.fromLTRB(-1e5, -1e5, 1e5, 1e5);

  @override
  void paint(Canvas canvas, Offset offset, ImageConfiguration configuration) {
    // As a browser does. A border between two pixels leaves a line on its other sides.
    final ratio = configuration.devicePixelRatio ?? 1;
    double snap(double at) => (at * ratio).round() / ratio;
    final placed = offset & configuration.size!;
    final rect = Rect.fromLTRB(
      snap(placed.left),
      snap(placed.top),
      snap(placed.right),
      snap(placed.bottom),
    );
    if (rect.isEmpty) return;
    final box = of.shape(rect);
    final layers = of.shadows.toList().reversed;
    final outer = layers.where((layer) => !layer.$1);
    if (outer.isNotEmpty) {
      canvas.save();
      canvas.clipPath(
        Path()
          ..fillType = PathFillType.evenOdd
          ..addRect(_far)
          ..addRRect(box),
      );
      for (final (_, shift, blur, spread, color) in outer) {
        canvas.drawRRect(box.shift(shift).inflate(spread), _soft(color, blur));
      }
      canvas.restore();
    }
    final border = of.border;
    final padding = RRect.fromRectAndCorners(
      border.deflateRect(rect),
      topLeft: (box.tlRadius - Radius.elliptical(border.left, border.top))
          .clamp(minimum: Radius.zero),
      topRight: (box.trRadius - Radius.elliptical(border.right, border.top))
          .clamp(minimum: Radius.zero),
      bottomRight:
          (box.brRadius - Radius.elliptical(border.right, border.bottom)).clamp(
            minimum: Radius.zero,
          ),
      bottomLeft: (box.blRadius - Radius.elliptical(border.left, border.bottom))
          .clamp(minimum: Radius.zero),
    );
    if (_color(of.style['background']) case final fill?) {
      final clipped = of.style['backgroundClip'] == 'padding-box';
      canvas.drawRRect(clipped ? padding : box, Paint()..color = fill);
    }
    for (final (_, shift, blur, spread, color) in layers.where((l) => l.$1)) {
      canvas.save();
      canvas.clipRRect(padding);
      canvas.drawPath(
        Path()
          ..fillType = PathFillType.evenOdd
          ..addRect(_far)
          ..addRRect(padding.shift(shift).deflate(spread)),
        _soft(color, blur),
      );
      canvas.restore();
    }
    if (border == EdgeInsets.zero) return;
    final colors = [
      for (final side in const ['Top', 'Right', 'Bottom', 'Left'])
        of._or('border${side}Color'),
    ];
    if (colors.every((color) => color == colors.first)) {
      canvas.drawDRRect(box, padding, Paint()..color = colors.first);
      return;
    }
    // Sides of different colours meet at the diagonals between the outer and the inner corners.
    final inner = padding.outerRect;
    final corners = [
      (rect.topLeft, rect.topRight, inner.topRight, inner.topLeft),
      (rect.topRight, rect.bottomRight, inner.bottomRight, inner.topRight),
      (rect.bottomRight, rect.bottomLeft, inner.bottomLeft, inner.bottomRight),
      (rect.bottomLeft, rect.topLeft, inner.topLeft, inner.bottomLeft),
    ];
    for (final (index, (a, b, c, d)) in corners.indexed) {
      canvas.save();
      canvas.clipPath(Path()..addPolygon([a, b, c, d], true));
      canvas.drawDRRect(box, padding, Paint()..color = colors[index]);
      canvas.restore();
    }
  }
}
