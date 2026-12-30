import 'dart:math' as math;
import 'package:flutter/foundation.dart' show mapEquals;
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import 'proto_support.dart';

/// The style records that `lowerNativeStyles` of the compiler wrote, for one colour scheme.
///
/// A record holds resolved longhands. A token without a record is an error of the build, so it
/// throws here and does not paint an unstyled part.
@immutable
class ProtoStyles {
  const ProtoStyles(this.records, this.scheme, {this.families = const {}});

  final Map<String, dynamic> records;
  final Brightness scheme;

  /// The font of the names `sans` and `mono`.
  final Map<String, String> families;

  /// The longhands of [tokens]. A higher order wins, and then the later token.
  Map<String, dynamic> resolve(List<String> tokens) {
    final found = [
      for (final token in tokens)
        records[token] as Map<String, dynamic>? ??
            (throw FlutterError('No native style record for "$token".')),
    ];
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
      identical(other.families, families);

  @override
  int get hashCode => Object.hash(
    identityHashCode(records),
    scheme,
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

Color? _color(Object? value) => value == null ? null : Color(value as int);

double _px(Object? value) => switch (value) {
  final num px => px.toDouble(),
  [final num px, _] => px.toDouble(),
  _ => 0,
};

double _fraction(Object? value) => switch (value) {
  [_, final num fraction] => fraction.toDouble(),
  _ => 0,
};

/// The layout that the nearest styled box asks of its children.
class _Flow extends InheritedWidget {
  const _Flow({required this.style, required super.child});
  final Map<String, dynamic> style;

  @override
  bool updateShouldNotify(_Flow old) => old.style != style;
}

/// Lays out several children as the styled box around them declares.
class ProtoFlow extends StatelessWidget {
  const ProtoFlow({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final style =
        context.dependOnInheritedWidgetOfExactType<_Flow>()?.style ?? const {};
    final display = style['display'] as String? ?? 'block';
    if (!display.endsWith('flex')) {
      return children.length == 1
          ? children.single
          : Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: children,
            );
    }
    final direction = style['flexDirection'] as String? ?? 'row';
    final column = direction.startsWith('column');
    final ordered = direction.endsWith('reverse')
        ? children.reversed.toList()
        : children;
    final gap = _px(style[column ? 'rowGap' : 'columnGap']);
    final main = style['justifyContent'] as String? ?? 'flex-start';
    final cross = style['alignItems'] as String? ?? 'stretch';
    if ((style['flexWrap'] as String? ?? 'nowrap') != 'nowrap') {
      return Wrap(
        direction: column ? Axis.vertical : Axis.horizontal,
        spacing: gap,
        runSpacing: _px(style[column ? 'columnGap' : 'rowGap']),
        alignment: switch (main) {
          'center' => WrapAlignment.center,
          'flex-end' => WrapAlignment.end,
          'space-between' => WrapAlignment.spaceBetween,
          'space-around' => WrapAlignment.spaceAround,
          _ => WrapAlignment.start,
        },
        crossAxisAlignment: switch (cross) {
          'center' => WrapCrossAlignment.center,
          'flex-end' => WrapCrossAlignment.end,
          _ => WrapCrossAlignment.start,
        },
        children: ordered,
      );
    }
    return Flex(
      direction: column ? Axis.vertical : Axis.horizontal,
      mainAxisSize: display == 'flex' && !column
          ? MainAxisSize.max
          : MainAxisSize.min,
      spacing: gap,
      mainAxisAlignment: switch (main) {
        'center' => MainAxisAlignment.center,
        'flex-end' => MainAxisAlignment.end,
        'space-between' => MainAxisAlignment.spaceBetween,
        'space-around' => MainAxisAlignment.spaceAround,
        _ => MainAxisAlignment.start,
      },
      crossAxisAlignment: switch (cross) {
        'center' => CrossAxisAlignment.center,
        'flex-end' => CrossAxisAlignment.end,
        'baseline' => CrossAxisAlignment.baseline,
        'stretch' when column => CrossAxisAlignment.stretch,
        _ => CrossAxisAlignment.start,
      },
      textBaseline: TextBaseline.alphabetic,
      children: ordered,
    );
  }
}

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
  late var _to = widget.styles.resolve(widget.tokens);
  late var _from = _to;
  late bool _faded;
  Curve _curve = Curves.linear;
  bool Function(String longhand) _moves = _nothing;

  static bool _nothing(String _) => false;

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
  void initState() {
    super.initState();
    _faded = ProtoRootMotion.fadesRoot(context);
  }

  @override
  void didUpdateWidget(_MovingStyle old) {
    super.didUpdateWidget(old);
    final faded = ProtoRootMotion.fadesRoot(context);
    final taken = faded != _faded;
    _faded = faded;
    final next = widget.styles.resolve(widget.tokens);
    if (mapEquals(next, _to)) return;
    _from = _now;
    _to = next;
    final timing = MediaQuery.maybeDisableAnimationsOf(context) ?? false
        ? TokenTransition.none
        : TokenTransition.of(widget.tokens);
    _curve = timing.curve;
    final moves = _moving(widget.tokens);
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
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _clock,
    child: widget.child,
    builder: (_, child) =>
        _StyledBox(styles: widget.styles, style: _now, child: child!),
  );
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
  if (from == to) return to;
  if (name == 'shadow') return _mixShadows(from, to, t);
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
      _fraction(a) != _fraction(b) &&
      (_px(a) != 0 || _px(b) != 0))
    return to;
  double mixed(double Function(Object?) part) =>
      part(a) + (part(b) - part(a)) * t;
  final value = [mixed(_px), mixed(_fraction)];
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
        _px(start[name]) + (_px(end[name]) - _px(start[name])) * t;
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

class _StyledBox extends StatelessWidget {
  const _StyledBox({
    required this.styles,
    required this.style,
    required this.child,
  });
  final ProtoStyles styles;
  final Map<String, dynamic> style;
  final Widget child;

  EdgeInsets _edges(String name) => EdgeInsets.fromLTRB(
    _px(style['${name}Left']),
    _px(style['${name}Top']),
    _px(style['${name}Right']),
    _px(style['${name}Bottom']),
  );

  double? _size(String name) => switch (style[name]) {
    [final num px, 0] => px.toDouble(),
    [0, 1] when !name.startsWith('min') => double.infinity,
    _ => null,
  };

  TextStyle _text(TextStyle inherited) {
    final size =
        (style['fontSize'] as num?)?.toDouble() ?? inherited.fontSize ?? 16;
    // A length needs the font size, because Flutter counts line height in multiples of it.
    double? relative(String name) => switch (style[name]) {
      final List<dynamic> value => _px(value) + _fraction(value) * size,
      _ => null,
    };
    final line = relative('lineHeight');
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
      leadingDistribution: TextLeadingDistribution.even,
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
    if (style['display'] == 'none') return const SizedBox.shrink();
    final inherited = DefaultTextStyle.of(context);
    final text = _text(inherited.style);
    final current = text.color ?? const Color(0xff000000);
    final decoration = _StyleDecoration(style, current);
    Widget box = _Flow(style: style, child: child);
    box = DefaultTextStyle(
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
      child: box,
    );
    final padding = _edges('padding') + decoration.border;
    if (padding != EdgeInsets.zero) box = Padding(padding: padding, child: box);
    if (decoration.paints)
      box = DecoratedBox(decoration: decoration, child: box);
    (double, double) sized(String name, String capital) {
      final least = _px(style['min$capital']);
      final most = _size('max$capital') ?? double.infinity;
      final own = _size(name);
      final low = math.max(least, own == null ? 0.0 : math.min(own, most));
      return (low, own == null ? math.max(least, most) : low);
    }

    final (minWidth, maxWidth) = sized('width', 'Width');
    final (minHeight, maxHeight) = sized('height', 'Height');
    box = ConstrainedBox(
      constraints: BoxConstraints(
        minWidth: minWidth,
        maxWidth: maxWidth,
        minHeight: minHeight,
        maxHeight: maxHeight,
      ),
      child: box,
    );
    final margin = _edges('margin');
    if (margin != EdgeInsets.zero) box = Padding(padding: margin, child: box);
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
        translation: Offset(_fraction(x), _fraction(y)),
        child: Transform.translate(offset: Offset(_px(x), _px(y)), child: box),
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

  EdgeInsets get border => EdgeInsets.fromLTRB(
    _px(style['borderLeftWidth']),
    _px(style['borderTopWidth']),
    _px(style['borderRightWidth']),
    _px(style['borderBottomWidth']),
  );

  bool get paints =>
      style['background'] != null ||
      border != EdgeInsets.zero ||
      style['shadow'] != null ||
      style['ringWidth'] != null;

  Color _or(String name, [String? fallback]) =>
      _color(style[name] ?? style[fallback]) ?? current;

  /// The shadow layers from front to back, as `(inset, offset, blur, spread, colour)`.
  Iterable<(bool, Offset, double, double, Color)> get shadows sync* {
    final ring = _px(style['ringWidth']);
    final offset = _px(style['ringOffsetWidth']);
    final inset = style['ringInset'] == 1;
    if (offset > 0)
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
        Offset(_px(layer['x']), _px(layer['y'])),
        _px(layer['blur']),
        _px(layer['spread']),
        Color(layer['color'] as int),
      );
    }
  }

  RRect shape(Rect rect) => RRect.fromRectAndCorners(
    rect,
    topLeft: Radius.circular(_px(style['radiusTopLeft'])),
    topRight: Radius.circular(_px(style['radiusTopRight'])),
    bottomRight: Radius.circular(_px(style['radiusBottomRight'])),
    bottomLeft: Radius.circular(_px(style['radiusBottomLeft'])),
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
    final rect = offset & configuration.size!;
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
    if (_color(of.style['background']) case final fill?) {
      canvas.drawRRect(box, Paint()..color = fill);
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
