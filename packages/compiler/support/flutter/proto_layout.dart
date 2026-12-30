import 'dart:math' as math;
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

/// CSS block, flex and grid layout of styled boxes, from the longhands of `lowerNativeStyles`.
///
/// Widgets between two boxes, such as focus, semantics and glass, do not change the layout: their
/// render objects have the size of their child. A container looks through them for the box that
/// carries the item's own style.

double px(Object? value) => switch (value) {
  final num px => px.toDouble(),
  [final num px, _] => px.toDouble(),
  _ => 0,
};

double fraction(Object? value) => switch (value) {
  [_, final num fraction] => fraction.toDouble(),
  _ => 0,
};

/// A length in a container of [available] pixels. Null for `auto`, and for a share of a container
/// that has no size yet.
double? resolveLength(Object? value, double available) {
  if (value is num) return value.toDouble();
  if (value is! List) return null;
  final share = fraction(value);
  if (share == 0) return px(value);
  return available.isFinite ? px(value) + share * available : null;
}

EdgeInsets edges(Map<String, dynamic> style, String name, [String end = '']) =>
    EdgeInsets.fromLTRB(
      px(style['${name}Left$end']),
      px(style['${name}Top$end']),
      px(style['${name}Right$end']),
      px(style['${name}Bottom$end']),
    );

/// The size that a box asks for in a container with [available] room. [stretch] fills the width.
BoxConstraints _sizing(
  Map<String, dynamic> style,
  Size available,
  BoxConstraints given, {
  bool stretch = false,
  double margin = 0,
}) {
  double low(String name, double room) =>
      math.max(0, resolveLength(style[name], room) ?? 0);
  double high(String name, double room) =>
      resolveLength(style[name], room) ?? double.infinity;
  final minWidth = low('minWidth', available.width);
  final minHeight = low('minHeight', available.height);
  final maxWidth = math.max(minWidth, high('maxWidth', available.width));
  final maxHeight = math.max(minHeight, high('maxHeight', available.height));
  final width = resolveLength(style['width'], available.width);
  final height = resolveLength(style['height'], available.height);
  final filled =
      stretch && style['width'] != 'content' && available.width.isFinite
      ? math.max(0.0, available.width - margin)
      : null;
  final ratio = (style['aspectRatio'] as num?)?.toDouble();
  final w =
      (width ??
              (ratio != null && height != null ? height * ratio : null) ??
              filled)
          ?.clamp(minWidth, maxWidth);
  final h = (height ?? (ratio != null && w != null ? w / ratio : null))?.clamp(
    minHeight,
    maxHeight,
  );
  return BoxConstraints(
    minWidth: w ?? minWidth,
    maxWidth: w ?? math.max(minWidth, math.min(maxWidth, given.maxWidth)),
    minHeight: h ?? minHeight,
    maxHeight: h ?? math.max(minHeight, math.min(maxHeight, given.maxHeight)),
  );
}

/// One styled box: margin, decoration, padding and the content.
class ProtoBox extends SingleChildRenderObjectWidget {
  const ProtoBox({
    super.key,
    required this.style,
    this.decoration,
    required Widget super.child,
  });
  final Map<String, dynamic> style;
  final Decoration? decoration;

  @override
  RenderProtoBox createRenderObject(BuildContext context) =>
      RenderProtoBox(style, decoration, createLocalImageConfiguration(context));

  @override
  void updateRenderObject(BuildContext context, RenderProtoBox box) => box
    ..configuration = createLocalImageConfiguration(context)
    ..decoration = decoration
    ..style = style;
}

class RenderProtoBox extends RenderShiftedBox {
  RenderProtoBox(this._style, this._decoration, this.configuration)
    : super(null);

  ImageConfiguration configuration;

  Map<String, dynamic> _style;
  Map<String, dynamic> get style => _style;
  set style(Map<String, dynamic> next) {
    if (identical(next, _style)) return;
    _style = next;
    markNeedsLayout();
  }

  Decoration? _decoration;
  BoxPainter? _painter;
  set decoration(Decoration? next) {
    if (next == _decoration) return;
    _decoration = next;
    _painter?.dispose();
    _painter = null;
    markNeedsPaint();
  }

  /// A container around this box takes care of the margin and of the size.
  bool _managed = false;

  EdgeInsets get _margin =>
      _managed ? EdgeInsets.zero : edges(_style, 'margin');
  EdgeInsets get _inner =>
      edges(_style, 'padding') + edges(_style, 'border', 'Width');

  @override
  void performLayout() {
    final margin = _margin;
    var given = constraints.deflate(margin);
    if (!_managed) {
      given = _sizing(_style, given.biggest, given).enforce(given);
    }
    final inner = _inner;
    child!.layout(given.deflate(inner), parentUsesSize: true);
    (child!.parentData! as BoxParentData).offset =
        margin.topLeft + inner.topLeft;
    size = constraints.constrain(
      margin.inflateSize(given.constrain(inner.inflateSize(child!.size))),
    );
  }

  double _intrinsic(String name, double insets, double Function() content) {
    // A ratio gives the size that is not stated from the one that is.
    final ratio = (_style['aspectRatio'] as num?)?.toDouble();
    final other = resolveLength(
      _style[name == 'width' ? 'height' : 'width'],
      double.infinity,
    );
    final own =
        resolveLength(_style[name], double.infinity) ??
        (ratio == null || other == null
            ? null
            : name == 'width'
            ? other * ratio
            : other / ratio);
    final capital = '${name[0].toUpperCase()}${name.substring(1)}';
    final low = resolveLength(_style['min$capital'], double.infinity) ?? 0;
    final high =
        resolveLength(_style['max$capital'], double.infinity) ??
        double.infinity;
    return (own ?? content() + insets).clamp(low, math.max(low, high));
  }

  /// The least width that the content needs, whatever this box states for itself.
  double get _contentWidth =>
      _inner.horizontal + child!.getMinIntrinsicWidth(double.infinity);

  @override
  double computeMinIntrinsicWidth(double height) =>
      _margin.horizontal +
      _intrinsic(
        'width',
        _inner.horizontal,
        () => child!.getMinIntrinsicWidth(double.infinity),
      );
  @override
  double computeMaxIntrinsicWidth(double height) =>
      _margin.horizontal +
      _intrinsic(
        'width',
        _inner.horizontal,
        () => child!.getMaxIntrinsicWidth(double.infinity),
      );

  /// CSS clips both axes as soon as one of them hides what is outside. `clip` is for one axis.
  bool get _hides =>
      _style['overflowX'] == 'hidden' || _style['overflowY'] == 'hidden';
  bool _clips(String axis) => _hides || _style['overflow$axis'] == 'clip';

  final _clip = LayerHandle<ClipPathLayer>();

  /// A box that is clipped away takes no pointer. It keeps its focus and its semantics.
  @override
  bool hitTest(BoxHitTestResult result, {required Offset position}) =>
      _style['clip'] != 'all' && super.hitTest(result, position: position);

  @override
  void paint(PaintingContext context, Offset offset) {
    if (_style['clip'] == 'all') return;
    final margin = _margin;
    final box = margin.deflateRect(offset & size);
    final decoration = _decoration;
    if (decoration != null) {
      _painter ??= decoration.createBoxPainter(markNeedsPaint);
      _painter!.paint(
        context.canvas,
        box.topLeft,
        configuration.copyWith(size: box.size),
      );
    }
    final across = _clips('X'), down = _clips('Y');
    if (!across && !down) {
      _clip.layer = null;
      return super.paint(context, offset);
    }
    final own = margin.deflateRect(Offset.zero & size);
    const open = 1e5;
    // Only a box that clips both axes has round corners there.
    final rounded = across && down
        ? decoration?.getClipPath(own, TextDirection.ltr)
        : null;
    final shape =
        rounded ??
        (Path()..addRect(
          EdgeInsets.symmetric(
            horizontal: across ? 0 : open,
            vertical: down ? 0 : open,
          ).inflateRect(own),
        ));
    _clip.layer = context.pushClipPath(
      needsCompositing,
      offset,
      Offset.zero & size,
      shape,
      super.paint,
      oldLayer: _clip.layer,
    );
  }

  @override
  void dispose() {
    _clip.layer = null;
    _painter?.dispose();
    super.dispose();
  }
}

/// The container style of the nearest box around a [ProtoFlow].
class ProtoFlowStyle extends InheritedWidget {
  const ProtoFlowStyle({super.key, required this.style, required super.child});
  final Map<String, dynamic> style;

  @override
  bool updateShouldNotify(ProtoFlowStyle old) => !identical(old.style, style);
}

/// Lays out children as the styled box around them declares. In another flow of the same box it
/// adds its children to that flow only when it is alone there.
class ProtoFlow extends MultiChildRenderObjectWidget {
  const ProtoFlow({super.key, required super.children});

  static Map<String, dynamic> _styleOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<ProtoFlowStyle>()?.style ??
      const {};

  @override
  RenderProtoFlow createRenderObject(BuildContext context) => RenderProtoFlow(
    _styleOf(context),
    DefaultTextStyle.of(context).style,
    DefaultTextStyle.of(context).softWrap,
    DefaultTextStyle.of(context).textAlign,
  );

  @override
  void updateRenderObject(BuildContext context, RenderProtoFlow flow) => flow
    ..style = _styleOf(context)
    ..text = DefaultTextStyle.of(context).style
    ..breaks = DefaultTextStyle.of(context).softWrap
    ..align = DefaultTextStyle.of(context).textAlign;
}

/// A box with `display: none`. It takes no place in a flow, and no gap.
class ProtoHidden extends SingleChildRenderObjectWidget {
  const ProtoHidden({super.key, super.child});

  @override
  RenderProtoHidden createRenderObject(BuildContext context) =>
      RenderProtoHidden();
}

/// The content keeps its state, but nobody sees, touches or hears it.
class RenderProtoHidden extends RenderBox
    with RenderObjectWithChildMixin<RenderBox> {
  @override
  Size computeDryLayout(BoxConstraints constraints) => constraints.smallest;

  @override
  void performLayout() {
    child?.layout(const BoxConstraints());
    size = constraints.smallest;
  }

  @override
  void paint(PaintingContext context, Offset offset) {}

  @override
  void visitChildrenForSemantics(RenderObjectVisitor visitor) {}
}

class ProtoFlowParentData extends ContainerBoxParentData<RenderBox> {}

/// A child of a flow, with the style of the box in it.
class _Item {
  _Item(this.child, this.box)
    : style = box?._style ?? const {},
      margin = box == null ? EdgeInsets.zero : edges(box._style, 'margin');
  final RenderBox child;
  final RenderProtoBox? box;
  final Map<String, dynamic> style;
  final EdgeInsets margin;

  bool get absolute => style['position'] == 'absolute';
  bool get inline =>
      box == null || (style['display'] as String? ?? '').startsWith('inline');
  bool auto(String edge) => style['margin$edge'] == 'auto';

  /// The part of [free] room before the item when an auto margin takes it, or null without one.
  double? push(String start, String end, double free) => auto(start)
      ? math.max(0, free) / (auto(end) ? 2 : 1)
      : auto(end)
      ? 0
      : null;

  /// The sizes along a flex container, with the margin: before the free room is shared, the least
  /// that is left, and the used one.
  double base = 0, least = 0, main = 0;
  Offset at = Offset.zero;
  Size get size => margin.inflateSize(child.size);

  /// The room that a container of this width leaves inside the margins.
  BoxConstraints within(double width) =>
      BoxConstraints(maxWidth: math.max(0, width - margin.horizontal));

  /// Flutter does not tell the parent of a tight box when the content of the box grows later. The
  /// slack keeps the box open, and [_heightOf] reads it as one height.
  void layout(BoxConstraints constraints) => child.layout(
    constraints.isTight
        ? constraints.copyWith(maxHeight: constraints.maxHeight + _slack)
        : constraints,
    parentUsesSize: true,
  );
}

const _slack = 0.001;

/// The height that a container gives, or infinity when the content decides.
double _heightOf(BoxConstraints constraints) =>
    constraints.maxHeight - constraints.minHeight < 2 * _slack
    ? constraints.minHeight
    : double.infinity;

class RenderProtoFlow extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, ProtoFlowParentData>,
        RenderBoxContainerDefaultsMixin<RenderBox, ProtoFlowParentData> {
  RenderProtoFlow(this._style, this._text, this._breaks, this._align);

  /// Where the inline items stand on their line.
  TextAlign? _align;
  set align(TextAlign? next) {
    if (next == _align) return;
    _align = next;
    markNeedsLayout();
  }

  /// Whether inline items may go to another line.
  bool _breaks;
  set breaks(bool next) {
    if (next == _breaks) return;
    _breaks = next;
    markNeedsLayout();
  }

  TextStyle _text;
  set text(TextStyle next) {
    if (next == _text) return;
    _text = next;
    markNeedsLayout();
  }

  /// The baseline and the height that each line has at least, from the font of the box.
  (double, double) get _strut {
    final line = TextPainter(
      text: TextSpan(text: ' ', style: _text),
      textDirection: TextDirection.ltr,
    )..layout();
    final own = (
      line.computeDistanceToActualBaseline(TextBaseline.alphabetic),
      line.height,
    );
    line.dispose();
    return own;
  }

  Map<String, dynamic> _style;
  set style(Map<String, dynamic> next) {
    if (identical(next, _style)) return;
    _style = next;
    markNeedsLayout();
  }

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! ProtoFlowParentData) {
      child.parentData = ProtoFlowParentData();
    }
  }

  static RenderBox? _seek(RenderBox child) {
    RenderBox? at = child;
    while (at is RenderProxyBox) {
      at = at.child;
    }
    return at is RenderProtoBox || at is RenderProtoFlow ? at : null;
  }

  /// A hidden box, or a part that shows nothing. On the Web it has no box, so it makes no line.
  static bool _absent(RenderBox child) {
    RenderBox? at = child;
    while (at is RenderProxyBox && at.child != null) {
      at = at.child;
    }
    return at is RenderProtoHidden ||
        at is RenderConstrainedBox &&
            at.child == null &&
            at.additionalConstraints.biggest == Size.zero;
  }

  List<_Item> _items() => [
    for (final child in getChildrenAsList())
      if (_seek(child) case final found when !_absent(child))
        _Item(child, found is RenderProtoBox ? (found.._managed = true) : null),
  ];

  /// The only child when it is a flow of the same box.
  RenderBox? get _inner {
    final only = childCount == 1 ? firstChild : null;
    return only != null && _seek(only) is RenderProtoFlow ? only : null;
  }

  String get _display => _style['display'] as String? ?? 'block';
  bool get _flex => _display.endsWith('flex');
  bool get _grid => _display.endsWith('grid');
  bool get _column =>
      (_style['flexDirection'] as String? ?? 'row').startsWith('column');
  bool get _wraps => (_style['flexWrap'] ?? 'nowrap') != 'nowrap';
  double get _columnGap => px(_style['columnGap']);
  double get _rowGap => px(_style['rowGap']);

  double _width(_Item item, {required bool max}) {
    final child = item.child;
    return item.margin.horizontal +
        (max
            ? child.getMaxIntrinsicWidth(double.infinity)
            : child.getMinIntrinsicWidth(double.infinity));
  }

  double _contentWidth({required bool max}) {
    final inner = _inner;
    if (inner != null) {
      return max
          ? inner.getMaxIntrinsicWidth(double.infinity)
          : inner.getMinIntrinsicWidth(double.infinity);
    }
    final items = _items().where((item) => !item.absolute).toList();
    if (items.isEmpty) return 0;
    if (_grid) return _gridWidth(items, max: max);
    final widths = [for (final item in items) _width(item, max: max)];
    if (_flex && !_column && (max || !_wraps)) {
      return widths.reduce((a, b) => a + b) + _columnGap * (items.length - 1);
    }
    if (_flex || (!max && _breaks)) return widths.reduce(math.max);
    // Inline items share a line. A block has its own.
    var widest = 0.0, line = 0.0;
    for (final (index, item) in items.indexed) {
      line = item.inline ? line + widths[index] : widths[index];
      widest = math.max(widest, line);
      if (!item.inline) line = 0;
    }
    return widest;
  }

  @override
  double computeMinIntrinsicWidth(double height) => _contentWidth(max: false);
  @override
  double computeMaxIntrinsicWidth(double height) => _contentWidth(max: true);
  @override
  double? computeDistanceToActualBaseline(TextBaseline baseline) =>
      defaultComputeDistanceToFirstActualBaseline(baseline);

  @override
  void performLayout() {
    if (_inner case final inner?) {
      inner.layout(constraints, parentUsesSize: true);
      (inner.parentData! as BoxParentData).offset = Offset.zero;
      size = inner.size;
      return;
    }
    for (final child in getChildrenAsList()) {
      if (_absent(child)) {
        child.layout(const BoxConstraints(), parentUsesSize: true);
      }
    }
    final all = _items();
    final items = all.where((item) => !item.absolute).toList();
    // Without a given width the content decides, up to the room that there is.
    final width = constraints.hasTightWidth
        ? constraints.maxWidth
        : constraints.constrainWidth(_contentWidth(max: true));
    final content = _grid
        ? _layoutGrid(items, width)
        : _flex
        ? _layoutFlex(items, width)
        : _layoutBlock(items, width);
    size = constraints.constrain(Size(width, content));
    final outer = edges(_style, 'padding').inflateRect(Offset.zero & size);
    for (final item in all) {
      if (item.absolute) {
        _layoutAbsolute(item, outer, _resting(item, all));
      } else if (item.style['position'] == 'relative') {
        double shift(String start, String end, double room) =>
            resolveLength(item.style[start], room) ??
            -(resolveLength(item.style[end], room) ?? 0);
        item.at += Offset(
          shift('left', 'right', size.width),
          shift('top', 'bottom', size.height),
        );
      }
      (item.child.parentData! as BoxParentData).offset =
          item.at + item.margin.topLeft;
    }
  }

  /// Where the flow would put an absolute item, from its size with the margin.
  Offset Function(Size) _resting(_Item item, List<_Item> all) {
    double share(Object? align, double free) => switch (align) {
      'center' || 'space-around' => free / 2,
      'flex-end' => free,
      _ => 0,
    };
    final across = switch (item.style['alignSelf']) {
      null || 'auto' => _style['alignItems'],
      final own => own,
    };
    if (_grid) {
      return (own) => Offset(
        share(_style['justifyItems'], size.width - own.width),
        share(across, size.height - own.height),
      );
    }
    if (_flex) {
      final along = _style['justifyContent'];
      return (own) => Offset(
        share(_column ? across : along, size.width - own.width),
        share(_column ? along : across, size.height - own.height),
      );
    }
    final last = all
        .take(all.indexOf(item))
        .where((item) => !item.absolute)
        .lastOrNull;
    if (last == null) return (_) => Offset.zero;
    final beside = item.inline && last.inline;
    return (_) => beside
        ? Offset(last.at.dx + last.size.width, last.at.dy)
        : Offset(0, last.at.dy + last.size.height);
  }

  void _layoutAbsolute(_Item item, Rect outer, Offset Function(Size) resting) {
    final style = item.style;
    final left = resolveLength(style['left'], outer.width);
    final right = resolveLength(style['right'], outer.width);
    final top = resolveLength(style['top'], outer.height);
    final bottom = resolveLength(style['bottom'], outer.height);
    final room = Size(
      math.max(
        0,
        outer.width - (left ?? 0) - (right ?? 0) - item.margin.horizontal,
      ),
      math.max(
        0,
        outer.height - (top ?? 0) - (bottom ?? 0) - item.margin.vertical,
      ),
    );
    var size = _sizing(
      style,
      Size(outer.width, outer.height),
      BoxConstraints.loose(room),
    );
    if (left != null &&
        right != null &&
        resolveLength(style['width'], 0) == null) {
      size = size.tighten(width: room.width);
    }
    if (top != null &&
        bottom != null &&
        resolveLength(style['height'], 0) == null) {
      size = size.tighten(height: room.height);
    }
    item.layout(size);
    final own = item.size;
    final rest = resting(own);
    item.at = Offset(
      left != null
          ? outer.left +
                left +
                (right == null
                    ? 0
                    : item.push(
                            'Left',
                            'Right',
                            outer.width - left - right - own.width,
                          ) ??
                          0)
          : right != null
          ? outer.right - right - own.width
          : rest.dx,
      top != null
          ? outer.top +
                top +
                (bottom == null
                    ? 0
                    : item.push(
                            'Top',
                            'Bottom',
                            outer.height - top - bottom - own.height,
                          ) ??
                          0)
          : bottom != null
          ? outer.bottom - bottom - own.height
          : rest.dy,
    );
  }

  double _baseline(_Item item) =>
      item.margin.top +
      (item.child.getDistanceToBaseline(
            TextBaseline.alphabetic,
            onlyReal: true,
          ) ??
          item.child.size.height);

  double _layoutBlock(List<_Item> items, double width) {
    var y = 0.0, last = 0.0, index = 0;
    while (index < items.length) {
      final item = items[index];
      if (item.inline) {
        final line = <_Item>[];
        while (index < items.length && items[index].inline) {
          line.add(items[index++]);
        }
        y = _layoutInline(line, width, y + last);
        last = 0;
        continue;
      }
      index++;
      item.layout(
        _sizing(
          item.style,
          Size(width, _heightOf(constraints)),
          item.within(width),
          stretch: true,
          margin: item.margin.horizontal,
        ),
      );
      // The margins of neighbours share their space, and a negative one takes from it.
      final top = item.margin.top;
      final between =
          math.max(0.0, math.max(last, top)) +
          math.min(0.0, math.min(last, top));
      y += between - top;
      final free = width - item.size.width;
      item.at = Offset(item.push('Left', 'Right', free) ?? 0, y);
      y += item.size.height - item.margin.bottom;
      last = item.margin.bottom;
    }
    return y + last;
  }

  double _layoutInline(List<_Item> items, double width, double top) {
    final alone = items.length == 1 && items.single.box == null;
    for (final item in items) {
      item.layout(
        alone && width.isFinite
            // A text aligns its own lines.
            ? BoxConstraints.tightFor(width: width)
            : _sizing(
                item.style,
                Size(width, double.infinity),
                item.within(width),
              ),
      );
    }
    final align = switch (_align) {
      TextAlign.center => 0.5,
      TextAlign.right || TextAlign.end => 1.0,
      _ => 0.0,
    };
    final (rise, least) = alone ? (0.0, 0.0) : _strut;
    var y = top, start = 0;
    while (start < items.length) {
      var end = start, used = 0.0;
      while (end < items.length &&
          (end == start ||
              !_breaks ||
              used + items[end].size.width <= width + 0.01)) {
        used += items[end++].size.width;
      }
      final line = items.sublist(start, end);
      final base = line.map(_baseline).fold(rise, math.max);
      var x = math.max(0.0, (width - used) * align), low = base - rise + least;
      for (final item in line) {
        final down = base - _baseline(item);
        item.at = Offset(x, y + down);
        x += item.size.width;
        low = math.max(low, down + item.size.height);
      }
      y += low;
      start = end;
    }
    return y;
  }

  double _layoutFlex(List<_Item> items, double width) {
    final column = _column;
    final height = _heightOf(constraints);
    var room = column ? height : width;
    final gap = column ? _rowGap : _columnGap;
    double along(EdgeInsets edges) =>
        column ? edges.vertical : edges.horizontal;
    double across(EdgeInsets edges) =>
        column ? edges.horizontal : edges.vertical;
    double mainOf(Size size) => column ? size.height : size.width;
    double crossOf(Size size) => column ? size.width : size.height;
    final axis = column ? 'Height' : 'Width';
    final before = column ? 'Left' : 'Top', after = column ? 'Right' : 'Bottom';
    String align(_Item item) {
      // An auto margin takes the room that the alignment would share.
      if (item.auto(before) || item.auto(after)) return 'flex-start';
      final own = item.style['alignSelf'];
      return own == null || own == 'auto'
          ? _style['alignItems'] as String? ?? 'stretch'
          : own as String;
    }

    BoxConstraints crossways(_Item item, {double? main, double? cross}) {
      var own = _sizing(
        item.style,
        Size(width, height),
        item.within(width),
        stretch: column && align(item) == 'stretch' && width.isFinite,
        margin: item.margin.horizontal,
      );
      if (main != null) {
        final fixed = math.max(0.0, main - along(item.margin));
        own = column
            ? own.copyWith(minHeight: fixed, maxHeight: fixed)
            : own.copyWith(minWidth: fixed, maxWidth: fixed);
      }
      final size = item.style[column ? 'width' : 'height'];
      if (cross != null && (size == null || size == 'auto')) {
        final fixed = cross - across(item.margin);
        own = own.tighten(
          width: column ? fixed : null,
          height: column ? null : fixed,
        );
      }
      return own;
    }

    // The base size of each item, its margin included.
    for (final item in items) {
      final share = item.style['flexBasis'];
      final stated =
          resolveLength(share is List || share is num ? share : null, room) ??
          (share is List && fraction(share) == 0
              ? px(share)
              : resolveLength(item.style[axis.toLowerCase()], room));
      double base;
      if (stated != null) {
        base = stated;
      } else if (column) {
        item.layout(crossways(item));
        base = item.child.size.height;
      } else {
        base = item.child.getMaxIntrinsicWidth(double.infinity);
        if (base == 0 && item.box == null) {
          // A picture that fills its box states no width of its own.
          item.layout(BoxConstraints(maxWidth: room));
          base = item.child.size.width;
        }
      }
      final edge = along(item.margin);
      item.base = base + edge;
      item.least = _least(item, room, axis, () {
        if (!column) {
          return item.box?._contentWidth ??
              item.child.getMinIntrinsicWidth(double.infinity);
        }
        if (stated == null) return base;
        item.layout(
          crossways(item).copyWith(minHeight: 0, maxHeight: double.infinity),
        );
        return item.child.size.height;
      });
      final most = resolveLength(item.style['max$axis'], room);
      item.main = math.max(
        item.least,
        most == null ? item.base : math.min(item.base, most + edge),
      );
    }

    final lines = <List<_Item>>[];
    var used = 0.0;
    for (final item in items) {
      if (lines.isEmpty || (_wraps && used + gap + item.main > room + 0.01)) {
        lines.add([item]);
        used = item.main;
      } else {
        lines.last.add(item);
        used += gap + item.main;
      }
    }

    final reverse = (_style['flexDirection'] as String? ?? '').endsWith(
      'reverse',
    );
    final lineGap = column ? _columnGap : _rowGap;
    final limit = column ? width : height;
    // Without a height of its own, a column still has the free room of its minimum.
    if (column && !room.isFinite && lines.isNotEmpty) {
      final content =
          lines.single.fold(0.0, (sum, item) => sum + item.main) +
          gap * (lines.single.length - 1);
      if (content < constraints.minHeight) room = constraints.minHeight;
    }
    var longest = 0.0;
    final sizes = <(double, double)>[];
    for (final line in lines) {
      if (room.isFinite) {
        _share(
          line,
          room - gap * (line.length - 1),
          column ? height : width,
          axis,
        );
      }
      var thick = 0.0, base = 0.0;
      for (final item in line) {
        item.layout(crossways(item, main: item.main));
        if (align(item) == 'baseline' && !column) {
          base = math.max(base, _baseline(item));
        }
      }
      for (final item in line) {
        final down = align(item) == 'baseline' && !column
            ? base - _baseline(item)
            : 0.0;
        thick = math.max(thick, down + crossOf(item.size));
      }
      sizes.add((thick, base));
    }
    // The lines share the rest of the height, or of the minimum when there is no height.
    final target = limit.isFinite ? limit : constraints.minHeight;
    final rest =
        target -
        sizes.fold(0.0, (sum, size) => sum + size.$1) -
        lineGap * (sizes.length - 1);
    final extra = sizes.length != 1
        ? math.max(0.0, rest) / math.max(1, sizes.length)
        : limit.isFinite
        ? rest
        : constraints.constrainHeight(sizes.single.$1) - sizes.single.$1;
    var cross = 0.0;
    for (final (index, line) in lines.indexed) {
      final (content, base) = sizes[index];
      final thick = content + extra;
      for (final item in line) {
        if (align(item) == 'stretch' && crossOf(item.size) != thick) {
          item.layout(crossways(item, main: item.main, cross: thick));
        }
      }
      final total =
          line.fold(0.0, (sum, item) => sum + mainOf(item.size)) +
          gap * (line.length - 1);
      longest = math.max(longest, total);
      final free = room.isFinite ? room - total : 0.0;
      final starts = column ? 'Top' : 'Left',
          ends = column ? 'Bottom' : 'Right';
      final autos = line.fold(
        0,
        (sum, item) =>
            sum + (item.auto(starts) ? 1 : 0) + (item.auto(ends) ? 1 : 0),
      );
      final each = autos > 0 ? math.max(0.0, free) / autos : 0.0;
      var (at, between) = autos > 0
          ? (0.0, 0.0)
          : switch (_style['justifyContent']) {
              'center' => (free / 2, 0.0),
              'flex-end' => (free, 0.0),
              'space-between' when line.length > 1 && free > 0 => (
                0.0,
                free / (line.length - 1),
              ),
              'space-around' when free > 0 => (
                free / line.length / 2,
                free / line.length,
              ),
              _ => (0.0, 0.0),
            };
      for (final item in reverse ? line.reversed : line) {
        if (item.auto(starts)) at += each;
        final left = thick - crossOf(item.size);
        final down =
            item.push(before, after, left) ??
            switch (align(item)) {
              'center' => left / 2,
              'flex-end' => left,
              'baseline' when !column => base - _baseline(item),
              _ => 0.0,
            };
        item.at = column ? Offset(cross + down, at) : Offset(at, cross + down);
        at += mainOf(item.size) + gap + between;
        if (item.auto(ends)) at += each;
      }
      cross += thick + lineGap;
    }
    return column ? longest : math.max(0, cross - lineGap);
  }

  /// The least size of an item with its margin. Without a stated minimum that is its content, or
  /// its stated size when that is less.
  double _least(
    _Item item,
    double whole,
    String axis,
    double Function() content,
  ) {
    final edge = axis == 'Width'
        ? item.margin.horizontal
        : item.margin.vertical;
    final own = resolveLength(item.style['min$axis'], whole);
    if (own != null) return own + edge;
    if (item.box?._hides ?? false) return edge;
    final size = resolveLength(item.style[axis.toLowerCase()], whole);
    final most = resolveLength(item.style['max$axis'], whole);
    // A ratio makes the content as large as the other side asks for.
    final ratio = (item.style['aspectRatio'] as num?)?.toDouble();
    final other = resolveLength(
      item.style[axis == 'Width' ? 'height' : 'width'],
      double.infinity,
    );
    return edge +
        math.min(
          ratio == null || other == null || size != null
              ? content()
              : axis == 'Width'
              ? other * ratio
              : other / ratio,
          math.min(size ?? double.infinity, most ?? double.infinity),
        );
  }

  /// Gives the free room of a line to the items that grow, or takes the missing room from those
  /// that shrink, as CSS does it: an item that reaches a limit keeps it, and the others share
  /// again. A limit in percent is a share of the `whole` container, with its gaps.
  void _share(List<_Item> line, double room, double whole, String axis) {
    final grow = line.fold(0.0, (sum, item) => sum + item.main) < room;
    double edge(_Item item) =>
        axis == 'Width' ? item.margin.horizontal : item.margin.vertical;
    double factor(_Item item) =>
        (item.style[grow ? 'flexGrow' : 'flexShrink'] as num? ?? (grow ? 0 : 1))
            .toDouble();
    // Shrinking takes from the content, so padding does not count.
    double weight(_Item item) {
      if (grow) return factor(item);
      final box = item.box?._inner ?? EdgeInsets.zero;
      final inner = axis == 'Width' ? box.horizontal : box.vertical;
      return factor(item) * math.max(0, item.base - edge(item) - inner);
    }

    final open = {
      for (final item in line)
        if (factor(item) > 0 &&
            (grow ? item.base <= item.main : item.base >= item.main))
          item,
    };
    double left() => line.fold(
      room,
      (rest, item) => rest - (open.contains(item) ? item.base : item.main),
    );
    final first = left();
    while (open.isNotEmpty) {
      final factors = open.fold(0.0, (sum, item) => sum + factor(item));
      var free = left();
      // Factors below one together share only that part of the room.
      if (factors < 1 && (first * factors).abs() < free.abs()) {
        free = first * factors;
      }
      final weights = open.fold(0.0, (sum, item) => sum + weight(item));
      final missed = <_Item, double>{};
      for (final item in open) {
        final next =
            item.base + (weights == 0 ? 0 : free * weight(item) / weights);
        final most = resolveLength(item.style['max$axis'], whole);
        item.main = math.max(
          item.least,
          most == null ? next : math.min(next, most + edge(item)),
        );
        missed[item] = item.main - next;
      }
      final total = missed.values.fold(0.0, (sum, miss) => sum + miss);
      if (total.abs() < 0.001) return;
      open.removeWhere((item) => missed[item]! * total > 0);
    }
  }

  /// `[px, fraction]` for a fixed track and `[weight]` for a share of the rest.
  List<List<dynamic>> get _tracks => switch (_style['gridTracks']) {
    final List<dynamic> tracks => tracks.cast(),
    _ => List.filled((_style['gridColumns'] as num? ?? 1).toInt(), const [1]),
  };

  /// The column and the number of columns of each item. An item in column zero starts a row.
  List<(_Item, int, int)> _slots(List<_Item> items, int columns) {
    var column = 0;
    return [
      for (final item in items)
        () {
          final span = math.min(columns, switch (item.style['gridSpan']) {
            final num span => span.toInt(),
            'all' => columns,
            _ => 1,
          });
          if (column + span > columns) column = 0;
          final start = column;
          column += span;
          return (item, start, span);
        }(),
    ];
  }

  /// The width that the content asks for: a share is as wide as the item that needs most for it.
  double _gridWidth(List<_Item> items, {required bool max}) {
    final tracks = _tracks;
    double sum(Iterable<List<dynamic>> tracks, int length) => tracks
        .where((track) => track.length == length)
        .fold(
          0.0,
          (sum, track) =>
              sum +
              (length == 1
                  ? px(track.first)
                  : resolveLength(track, double.infinity) ?? 0),
        );
    var share = 0.0;
    for (final (item, start, span) in _slots(items, tracks.length)) {
      final own = tracks.sublist(start, start + span);
      final weight = sum(own, 1);
      if (weight == 0) continue;
      final rest =
          _width(item, max: max) - sum(own, 2) - _columnGap * (span - 1);
      share = math.max(share, rest / math.max(1, weight));
    }
    return share * sum(tracks, 1) +
        sum(tracks, 2) +
        _columnGap * (tracks.length - 1);
  }

  double _layoutGrid(List<_Item> items, double width) {
    final tracks = _tracks;
    final gap = _columnGap;
    final shares = tracks.where((track) => track.length == 1);
    final fixed = [
      for (final track in tracks)
        track.length == 1 ? 0.0 : resolveLength(track, width) ?? 0,
    ];
    final rest = math.max(
      0.0,
      width - gap * (tracks.length - 1) - fixed.fold(0.0, (a, b) => a + b),
    );
    final weight = shares.fold(0.0, (sum, track) => sum + px(track.first));
    final widths = [
      for (final (index, track) in tracks.indexed)
        track.length == 1
            // Weights below one together leave a part of the room.
            ? rest * px(track.first) / math.max(1, weight)
            : fixed[index],
    ];
    // The tracks share the room that they leave.
    final spare = math.max(
      0.0,
      width - widths.fold(0.0, (a, b) => a + b) - gap * (tracks.length - 1),
    );
    final (start, between) = switch (_style['justifyContent']) {
      'center' => (spare / 2, 0.0),
      'flex-end' => (spare, 0.0),
      'space-between' when tracks.length > 1 => (
        0.0,
        spare / (tracks.length - 1),
      ),
      'space-around' => (spare / tracks.length / 2, spare / tracks.length),
      _ => (0.0, 0.0),
    };
    final step = gap + between;
    double left(int column) =>
        start + widths.take(column).fold(0.0, (a, b) => a + b) + step * column;

    String alignOf(_Item item) {
      final own = item.style['alignSelf'];
      return (own == 'auto' ? null : own) ?? _style['alignItems'] ?? 'stretch';
    }

    /// The baseline that the items of a row share.
    double baseOf(List<(_Item, int, int)> row) => row.fold(
      0.0,
      (base, slot) => alignOf(slot.$1) == 'baseline'
          ? math.max(base, _baseline(slot.$1))
          : base,
    );

    var row = <(_Item, int, int)>[];
    final rows = <(double, List<(_Item, int, int)>)>[];
    void close() {
      final base = baseOf(row);
      final tall = row.fold(0.0, (tall, slot) {
        final (item, _, _) = slot;
        final down = alignOf(item) == 'baseline' ? base - _baseline(item) : 0;
        return math.max(tall, down + item.size.height);
      });
      rows.add((tall, row));
      row = [];
    }

    void place(List<(_Item, int, int)> row, double y, double tall) {
      final base = baseOf(row);
      for (final (item, start, span) in row) {
        final align = alignOf(item);
        final height = item.style['height'];
        final stretched =
            align == 'stretch' &&
            !item.auto('Top') &&
            !item.auto('Bottom') &&
            (height == null || height == 'auto');
        // A share of the row has a size only now.
        final shares = [
          height,
          item.style['minHeight'],
          item.style['maxHeight'],
        ].any((length) => fraction(length) != 0);
        if (stretched || shares) {
          final cell = left(start + span) - step - left(start);
          final own = _cell(item, cell, tall);
          item.layout(
            stretched ? own.tighten(height: tall - item.margin.vertical) : own,
          );
        }
        final free = tall - item.size.height;
        item.at = Offset(
          item.at.dx,
          y +
              (item.push('Top', 'Bottom', free) ??
                  switch (align) {
                    'center' => free / 2,
                    'flex-end' => free,
                    'baseline' => base - _baseline(item),
                    _ => 0.0,
                  }),
        );
      }
    }

    for (final slot in _slots(items, tracks.length)) {
      final (item, column, span) = slot;
      if (column == 0 && row.isNotEmpty) close();
      final cell = left(column + span) - step - left(column);
      item.layout(_cell(item, cell));
      final free = cell - item.size.width;
      item.at = Offset(
        left(column) +
            (item.push('Left', 'Right', free) ??
                switch (_style['justifyItems']) {
                  'center' => free / 2,
                  'flex-end' => free,
                  _ => 0,
                }),
        0,
      );
      row.add(slot);
    }
    if (row.isNotEmpty) close();
    // The rows share the rest of the height, or of the minimum when there is no height.
    final height = _heightOf(constraints);
    final free =
        (height.isFinite ? height : constraints.minHeight) -
        rows.fold(0.0, (sum, row) => sum + row.$1) -
        _rowGap * (rows.length - 1);
    final extra = math.max(0.0, free) / math.max(1, rows.length);
    var y = 0.0;
    for (final (tall, row) in rows) {
      place(row, y, tall + extra);
      y += tall + extra + _rowGap;
    }
    return math.max(0, y - _rowGap);
  }

  BoxConstraints _cell(
    _Item item,
    double width, [
    double height = double.infinity,
  ]) => _sizing(
    item.style,
    Size(width, height),
    item.within(width),
    stretch:
        (_style['justifyItems'] ?? 'stretch') == 'stretch' &&
        !item.auto('Left') &&
        !item.auto('Right'),
    margin: item.margin.horizontal,
  );

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      _ordered().reversed.any((item) {
        final at = (item.child.parentData! as BoxParentData).offset;
        return result.addWithPaintOffset(
          offset: at,
          position: position,
          hitTest: (result, position) =>
              item.child.hitTest(result, position: position),
        );
      });

  /// The items from the back to the front. A z-index counts for a box with a position and for an
  /// item of a flex or grid container. A box with a position is above the others without one.
  List<_Item> _ordered() {
    final items = _items();
    int layer(_Item item) {
      final placed = const {
        'relative',
        'absolute',
      }.contains(item.style['position']);
      final index = placed || _flex || _grid
          ? item.style['zIndex'] as num?
          : null;
      return 2 * (index ?? 0).toInt() + (placed || index == 0 ? 1 : 0);
    }

    return items.every((item) => layer(item) == 0)
        ? items
        : [
            for (final value in {...items.map(layer)}.toList()..sort())
              ...items.where((item) => layer(item) == value),
          ];
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    for (final item in _ordered()) {
      context.paintChild(
        item.child,
        offset + (item.child.parentData! as BoxParentData).offset,
      );
    }
  }
}
