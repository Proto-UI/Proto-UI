/// Surfaces that say where they are, and the scrollbars that their family draws.
library;

import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'proto_support.dart';

/// One axis of a surface. Everything counts from where the text begins.
@immutable
final class ProtoScrollAxis {
  const ProtoScrollAxis({
    this.position = 0,
    this.visibleRatio = 1,
    this.canScrollBefore = false,
    this.canScrollAfter = false,
  });

  factory ProtoScrollAxis._of(ScrollPosition at) {
    final range = _range(at), pixels = at.pixels.clamp(0.0, range).toDouble();
    final extent = at.viewportDimension + range;
    return ProtoScrollAxis(
      position: range > 0 ? pixels / range : 0,
      visibleRatio: extent > 0 ? at.viewportDimension / extent : 1,
      canScrollBefore: pixels > 0,
      canScrollAfter: pixels < range,
    );
  }

  final double position, visibleRatio;
  final bool canScrollBefore, canScrollAfter;

  @override
  bool operator ==(Object other) =>
      other is ProtoScrollAxis &&
      other.position == position &&
      other.visibleRatio == visibleRatio &&
      other.canScrollBefore == canScrollBefore &&
      other.canScrollAfter == canScrollAfter;
  @override
  int get hashCode =>
      Object.hash(position, visibleRatio, canScrollBefore, canScrollAfter);
}

double _range(ScrollPosition at) => math.max(0, at.maxScrollExtent);

/// How long the offset rests before `scrolling` ends. The Web host waits as long.
const _rest = Duration(milliseconds: 120);

/// How long a smooth move takes.
const _glide = Duration(milliseconds: 300);
const _keyStep = 40.0, _keyPage = 0.875, _shortestThumb = 18.0;

/// What the scrollbars below one root know of its surface.
final class ProtoScrollbars extends ChangeNotifier {
  ProtoScrollbars._();
  static final _known = Expando<ProtoScrollbars>();

  /// The scrollbars of the family whose root holds these [parts].
  static ProtoScrollbars? of(Object? parts) =>
      parts == null ? null : _known[parts] ??= ProtoScrollbars._();

  _ProtoScrollState? _surface;

  /// The scrollbars across and down, with how thick each was drawn.
  final _thick = <bool, (Object, double)>{};

  bool get _hidden => !(_surface?.widget.showsBars ?? true);
  double _corner(bool across) => _thick[!across]?.$2 ?? 0;
  ScrollPosition? _at(bool across) {
    final surface = _surface;
    final axis = across ? surface?._across : surface?._down;
    if (axis == null || !axis.hasClients) return null;
    final at = axis.position;
    return at.hasPixels && at.hasContentDimensions ? at : null;
  }

  void _follow() {
    if (hasListeners) notifyListeners();
  }
}

/// What a surface tells its part: the axes it moves along, whether it moves, and both axes.
typedef ProtoScrollFacts =
    void Function(
      String axes,
      bool scrolling,
      ProtoScrollAxis horizontal,
      ProtoScrollAxis vertical,
    );

/// Watches the offsets of a surface. A layout is over before anyone hears of it.
mixin _Watches<T extends StatefulWidget> on State<T> {
  Timer? _moving;
  bool _waits = false;

  void _report();

  @override
  void dispose() {
    _moving?.cancel();
    super.dispose();
  }

  void _moved() {
    _moving?.cancel();
    _moving = Timer(_rest, () {
      _moving = null;
      _tell();
    });
    _tell();
  }

  void _tell() {
    final binding = SchedulerBinding.instance;
    if (binding.schedulerPhase != SchedulerPhase.persistentCallbacks) {
      _report();
    } else if (!_waits) {
      _waits = true;
      binding.addPostFrameCallback((_) {
        _waits = false;
        if (mounted) _report();
      });
    }
  }
}

/// What a part asks of its surface with one axis, and whether the surface follows its end.
final class ProtoScrollMoves {
  ProtoScrollMoves(this._axis, {this.follows = false}) : _following = follows;

  /// The axis that the part chooses now. The surface follows it with the next frame.
  final String Function() _axis;

  /// Whether the surface stays at its end while its content grows, until it is led away.
  final bool follows;
  bool _following, _paused = false;
  _ProtoScrollLineState? _surface;
  (String, double, bool)? _asked;

  bool get following => _following;
  bool get atEnd => _surface?._atEnd ?? true;

  /// Goes to [position], from 0 to 1. The last request waits until the surface has its place.
  void moveTo(double position, bool smooth) {
    final to = position.isFinite ? position.clamp(0.0, 1.0) : 0.0;
    _asked = (_axis(), to, smooth);
    _surface?._move();
  }

  /// Goes to the end and follows it again.
  void toEnd() {
    _asked = null;
    _paused = false;
    _following = follows;
    _surface?._toEnd();
  }

  /// Stays here until a person scrolls to the end or [toEnd] is called.
  void pauseFollowing() {
    _paused = follows;
    _following = false;
    _surface?._tell();
  }

  /// The surface moved, or its layout changed, and is [atEnd] now or not.
  void _hear(bool atEnd, {required bool byPerson, required bool moved}) {
    if (!follows) return;
    if (atEnd && (byPerson || !_paused)) {
      _following = true;
      _paused = false;
    } else if (!atEnd && moved) {
      _following = false;
    }
  }

  void _leave() {
    _surface = null;
    _asked = null;
    _paused = false;
    _following = follows;
  }

  /// What was meant for another axis than [axis] is dropped.
  void _follow(String axis) {
    if (_asked?.$1 != axis) _asked = null;
  }
}

/// A surface that moves along one axis.
class ProtoScrollLine extends StatefulWidget {
  const ProtoScrollLine({
    super.key,
    required this.axis,
    this.moves,
    this.preservesAnchor = false,
    this.hideSystemBars = false,
    this.onFacts,
    required this.child,
  });

  /// `horizontal` or `vertical`.
  final String axis;
  final ProtoScrollMoves? moves;

  /// Whether content that comes above leaves what shows where it is.
  final bool preservesAnchor;
  final bool hideSystemBars;
  final ProtoScrollFacts? onFacts;
  final Widget child;

  @override
  State<ProtoScrollLine> createState() => _ProtoScrollLineState();
}

class _ProtoScrollLineState extends State<ProtoScrollLine>
    with _Watches<ProtoScrollLine> {
  late final _offset = _LineController(this)..addListener(_wentOn);
  (String, bool, ProtoScrollAxis, bool, bool)? _told;

  /// Where the axis that is off now was left.
  double _left = 0;

  /// Whether the frame that lays the surface out along its new axis still comes.
  bool _turns = false;

  /// What began the content at the last layout, and how far from its beginning it was.
  (RenderBox, double)? _head;

  @override
  void initState() {
    super.initState();
    widget.moves
      ?.._surface = this
      .._follow(widget.axis);
  }

  @override
  void didUpdateWidget(ProtoScrollLine old) {
    super.didUpdateWidget(old);
    widget.moves?._follow(widget.axis);
    if (old.axis == widget.axis || !_offset.hasClients) return;
    _head = null;
    final at = _offset.position, left = _left;
    _left = at.hasPixels ? at.pixels : 0;
    at.correctPixels(left);
    if (_turns) return;
    _turns = true;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _turns = false;
      if (!mounted || !_offset.hasClients) return;
      // The move along the old axis ends here. One along the new axis begins after it.
      final at = _offset.position;
      at.jumpTo(at.pixels.clamp(0.0, _range(at)));
      _moving?.cancel();
      _moving = null;
      _move();
      _report();
    });
  }

  @override
  void dispose() {
    final moves = widget.moves;
    if (identical(moves?._surface, this)) moves!._leave();
    _offset.dispose();
    super.dispose();
  }

  ScrollPosition? get _placed {
    if (!_offset.hasClients) return null;
    final at = _offset.position;
    final placed =
        at.hasPixels && at.hasContentDimensions && at.viewportDimension > 0;
    return placed ? at : null;
  }

  /// Within one pixel of the end, as on the Web.
  bool get _atEnd {
    final at = _placed;
    return at == null || _range(at) - at.pixels <= 1;
  }

  void _wentOn() {
    final at = _offset.position as _LinePosition;
    widget.moves?._hear(_atEnd, byPerson: at.byPerson, moved: true);
    _moved();
  }

  void _move() {
    final at = _placed, asked = widget.moves?._asked;
    if (at == null || asked == null || _turns || asked.$1 != widget.axis)
      return;
    widget.moves!._asked = null;
    final to = _range(at) * asked.$2;
    if (asked.$3 && !(MediaQuery.maybeDisableAnimationsOf(context) ?? false)) {
      unawaited(at.animateTo(to, duration: _glide, curve: Curves.easeOut));
    } else {
      at.jumpTo(to);
      // A surface that is there already does not move, and may still follow its end or not.
      widget.moves!._hear(_atEnd, byPerson: false, moved: true);
      _tell();
    }
  }

  void _toEnd() {
    final at = _placed;
    if (at != null) at.jumpTo(_range(at));
    _tell();
  }

  /// Where the surface lies in a layout that leaves [range] to scroll, before it is painted.
  double _place(_LinePosition at, double range) {
    final moves = widget.moves, last = _head;
    final head = _head = widget.preservesAnchor ? _findHead(at) : null;
    if (moves != null && moves.following) {
      final there = at.viewportDimension > 0 && moves._asked == null;
      return there ? math.max(at.pixels, range) : at.pixels;
    }
    if (last == null || head == null || at.glides || last.$1 == head.$1) {
      return at.pixels;
    }
    // What began the content is further in now, so something came before it.
    final now = _distance(last.$1, at);
    return now == null ? at.pixels : at.pixels + math.max(0, now - last.$2);
  }

  /// The first of the rows that the content consists of.
  (RenderBox, double)? _findHead(_LinePosition at) {
    final content = at.content;
    RenderObject? row = content;
    while (row != null) {
      RenderObject? first;
      var count = 0;
      row.visitChildren((child) {
        first ??= child;
        count++;
      });
      if (count != 1) {
        row = first ?? row;
        break;
      }
      row = first;
    }
    if (row is! RenderBox || identical(row, content)) return null;
    final distance = _distance(row, at);
    return distance == null ? null : (row, distance);
  }

  /// How far [row] is from where the text begins, or null when it is no longer in the content.
  double? _distance(RenderBox row, _LinePosition at) {
    final content = at.content;
    RenderObject? up = row;
    while (up != null && !identical(up, content)) up = up.parent;
    if (up == null || content == null) return null;
    final place = MatrixUtils.transformPoint(
      row.getTransformTo(content),
      Offset.zero,
    );
    return switch (at.axisDirection) {
      AxisDirection.down || AxisDirection.up => place.dy,
      AxisDirection.right => place.dx,
      // From right to left the far side of the row serves as well: only its moves count.
      AxisDirection.left => content.size.width - place.dx,
    };
  }

  @override
  void _report() {
    if (!_offset.hasClients) return;
    final at = _offset.position, moves = widget.moves;
    if (!at.hasPixels || !at.hasContentDimensions) return;
    if (!(at as _LinePosition).glides) {
      moves?._hear(_atEnd, byPerson: false, moved: false);
    }
    final onFacts = widget.onFacts;
    final now = (
      widget.axis,
      _moving != null,
      ProtoScrollAxis._of(at),
      _atEnd,
      moves?.following ?? false,
    );
    if (onFacts == null || now == _told) return;
    _told = now;
    const still = ProtoScrollAxis();
    final across = widget.axis == 'horizontal';
    onFacts(now.$1, now.$2, across ? now.$3 : still, across ? still : now.$3);
  }

  @override
  Widget build(BuildContext context) {
    final view = NotificationListener<ScrollMetricsNotification>(
      onNotification: (changed) {
        if (changed.depth == 0) {
          _move();
          _tell();
        }
        return false;
      },
      child: SingleChildScrollView(
        controller: _offset,
        scrollDirection: widget.axis == 'horizontal'
            ? Axis.horizontal
            : Axis.vertical,
        child: widget.child,
      ),
    );
    if (!widget.hideSystemBars) return view;
    return ScrollConfiguration(
      behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
      child: view,
    );
  }
}

class _LineController extends ScrollController {
  _LineController(this._surface);
  final _ProtoScrollLineState _surface;

  @override
  ScrollPosition createScrollPosition(
    ScrollPhysics physics,
    ScrollContext context,
    ScrollPosition? oldPosition,
  ) => _LinePosition(
    _surface,
    physics: physics,
    context: context,
    oldPosition: oldPosition,
  );
}

/// The offset of a surface that knows who moves it and has its place before it is painted.
class _LinePosition extends ScrollPositionWithSingleContext {
  _LinePosition(
    this._surface, {
    required super.physics,
    required super.context,
    super.oldPosition,
  });
  final _ProtoScrollLineState _surface;

  /// Whether the last move came from a person.
  bool byPerson = false;
  bool _keyed = false;

  bool get glides => activity is DrivenScrollActivity;

  /// What the viewport shows a part of.
  RenderBox? get content {
    RenderBox? found;
    final viewport = context.storageContext.findRenderObject();
    void look(RenderObject at) {
      if (at is RenderAbstractViewport) {
        at.visitChildren((child) => found = child as RenderBox);
      } else {
        at.visitChildren(look);
      }
    }

    if (viewport != null) look(viewport);
    return found;
  }

  @override
  bool applyContentDimensions(double minScrollExtent, double maxScrollExtent) {
    final to = _surface._place(this, math.max(0, maxScrollExtent));
    if (to != pixels) correctPixels(to);
    return super.applyContentDimensions(minScrollExtent, maxScrollExtent);
  }

  @override
  void applyUserOffset(double delta) {
    byPerson = true;
    super.applyUserOffset(delta);
  }

  @override
  void pointerScroll(double delta) {
    byPerson = true;
    super.pointerScroll(delta);
  }

  // The keys of the platform come here.
  @override
  Future<void> moveTo(
    double to, {
    Duration? duration,
    Curve? curve,
    bool? clamp,
  }) {
    _keyed = true;
    try {
      return super.moveTo(to, duration: duration, curve: curve, clamp: clamp);
    } finally {
      _keyed = false;
    }
  }

  @override
  Future<void> animateTo(
    double to, {
    required Duration duration,
    required Curve curve,
  }) {
    byPerson = _keyed;
    return super.animateTo(to, duration: duration, curve: curve);
  }

  @override
  void jumpTo(double value) {
    byPerson = _keyed;
    super.jumpTo(value);
  }
}

/// A surface whose content may be wider and taller than itself. A drag goes any way.
class ProtoScroll extends StatefulWidget {
  const ProtoScroll({
    super.key,
    this.bars,
    this.showsBars = true,
    this.onFacts,
    required this.child,
  });

  final ProtoScrollbars? bars;

  /// Whether the family's scrollbars show. Without them the platform may draw its own.
  final bool showsBars;
  final ProtoScrollFacts? onFacts;
  final Widget child;

  @override
  State<ProtoScroll> createState() => _ProtoScrollState();
}

class _ProtoScrollState extends State<ProtoScroll> with _Watches<ProtoScroll> {
  late final _across = ScrollController()..addListener(_moved);
  late final _down = ScrollController()..addListener(_moved);
  (bool, ProtoScrollAxis, ProtoScrollAxis)? _told;

  @override
  void initState() {
    super.initState();
    ProtoKeys.add(_key);
    _join(null);
  }

  @override
  void didUpdateWidget(ProtoScroll old) {
    super.didUpdateWidget(old);
    _join(old.bars);
    if (old.showsBars != widget.showsBars) _tell();
  }

  @override
  void dispose() {
    ProtoKeys.remove(_key);
    _leave(widget.bars);
    _across.dispose();
    _down.dispose();
    super.dispose();
  }

  void _join(ProtoScrollbars? old) {
    if (!identical(old, widget.bars)) _leave(old);
    widget.bars?._surface = this;
  }

  void _leave(ProtoScrollbars? bars) {
    if (identical(bars?._surface, this)) bars?._surface = null;
  }

  @override
  void _report() {
    if (!_across.hasClients || !_down.hasClients) return;
    final facts = (
      _moving != null,
      ProtoScrollAxis._of(_across.position),
      ProtoScrollAxis._of(_down.position),
    );
    widget.bars?._follow();
    if (facts == _told) return;
    _told = facts;
    widget.onFacts?.call('both', facts.$1, facts.$2, facts.$3);
  }

  /// The keys of a surface that has the focus itself.
  bool _key(KeyEvent event) {
    if (event is KeyUpEvent) return false;
    final node = FocusManager.instance.primaryFocus;
    if (node == null || Focus.maybeOf(context, createDependency: false) != node)
      return false;
    final keys = HardwareKeyboard.instance;
    if (keys.isControlPressed || keys.isMetaPressed || keys.isAltPressed) {
      return false;
    }
    final down = _down.position, across = _across.position;
    final mirrored = across.axisDirection == AxisDirection.left ? -1 : 1;
    final page = down.viewportDimension * _keyPage;
    final (at, to) = switch (event.logicalKey) {
      LogicalKeyboardKey.arrowUp => (down, down.pixels - _keyStep),
      LogicalKeyboardKey.arrowDown => (down, down.pixels + _keyStep),
      LogicalKeyboardKey.pageUp => (down, down.pixels - page),
      LogicalKeyboardKey.pageDown => (down, down.pixels + page),
      LogicalKeyboardKey.arrowLeft => (
        across,
        across.pixels - _keyStep * mirrored,
      ),
      LogicalKeyboardKey.arrowRight => (
        across,
        across.pixels + _keyStep * mirrored,
      ),
      LogicalKeyboardKey.home => (_range(down) > 0 ? down : across, 0.0),
      LogicalKeyboardKey.end => (
        _range(down) > 0 ? down : across,
        double.maxFinite,
      ),
      _ => (null, 0.0),
    };
    if (at == null || _range(at) <= 0) return false;
    at.jumpTo(to.clamp(0.0, _range(at)));
    return true;
  }

  @override
  Widget build(BuildContext context) => ScrollConfiguration(
    behavior: ScrollConfiguration.of(
      context,
    ).copyWith(scrollbars: !widget.showsBars),
    child: TwoDimensionalScrollable(
      diagonalDragBehavior: DiagonalDragBehavior.free,
      verticalDetails: ScrollableDetails.vertical(controller: _down),
      horizontalDetails: ScrollableDetails.horizontal(
        reverse: Directionality.maybeOf(context) == TextDirection.rtl,
        controller: _across,
      ),
      viewportBuilder: (context, down, across) => _Surface(
        down: down,
        across: across,
        mirrored: Directionality.maybeOf(context) == TextDirection.rtl,
        onLaidOut: _tell,
        child: widget.child,
      ),
    ),
  );
}

class _Surface extends SingleChildRenderObjectWidget {
  const _Surface({
    required this.down,
    required this.across,
    required this.mirrored,
    required this.onLaidOut,
    required super.child,
  });
  final ViewportOffset down, across;
  final bool mirrored;
  final VoidCallback onLaidOut;

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderSurface(down, across, mirrored, onLaidOut);
  @override
  void updateRenderObject(BuildContext context, _RenderSurface surface) =>
      surface.update(down, across, mirrored);
}

class _RenderSurface extends RenderProxyBox implements RenderAbstractViewport {
  _RenderSurface(this._down, this._across, this._mirrored, this._onLaidOut);
  ViewportOffset _down, _across;
  bool _mirrored;
  final VoidCallback _onLaidOut;
  final _clip = LayerHandle<ClipRectLayer>();

  void update(ViewportOffset down, ViewportOffset across, bool mirrored) {
    if (down == _down && across == _across && mirrored == _mirrored) return;
    if (attached) _listen(false);
    _down = down;
    _across = across;
    _mirrored = mirrored;
    if (attached) _listen(true);
    markNeedsLayout();
  }

  void _listen(bool listens) {
    for (final offset in [_down, _across]) {
      (listens ? offset.addListener : offset.removeListener)(_scrolled);
    }
  }

  void _scrolled() {
    markNeedsPaint();
    markNeedsSemanticsUpdate();
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _listen(true);
  }

  @override
  void detach() {
    _listen(false);
    super.detach();
  }

  @override
  void dispose() {
    _clip.layer = null;
    super.dispose();
  }

  @override
  bool get isRepaintBoundary => true;

  /// As wide as the surface, or as the widest thing that cannot break.
  BoxConstraints _room(BoxConstraints constraints) {
    var width = constraints.maxWidth;
    try {
      width = math.max(width, child!.getMinIntrinsicWidth(double.infinity));
    } on FlutterError {
      // A child that builds itself for its width, such as a LayoutBuilder, takes the surface's.
    }
    return BoxConstraints(minWidth: constraints.minWidth, maxWidth: width);
  }

  @override
  Size computeDryLayout(BoxConstraints constraints) => child == null
      ? constraints.smallest
      : constraints.constrain(child!.getDryLayout(_room(constraints)));

  @override
  double? computeDryBaseline(BoxConstraints constraints, TextBaseline from) =>
      null;
  @override
  double? computeDistanceToActualBaseline(TextBaseline from) => null;

  Size get _range => Size(
    math.max(0, (child?.size.width ?? 0) - size.width),
    math.max(0, (child?.size.height ?? 0) - size.height),
  );

  @override
  void performLayout() {
    child?.layout(_room(constraints), parentUsesSize: true);
    size = constraints.constrain(child?.size ?? Size.zero);
    void measure(ViewportOffset offset, double view, double range) {
      if (offset.hasPixels) {
        offset.correctBy(offset.pixels.clamp(0.0, range) - offset.pixels);
      }
      offset.applyViewportDimension(view);
      offset.applyContentDimensions(0, range);
    }

    measure(_down, size.height, _range.height);
    measure(_across, size.width, _range.width);
    _onLaidOut();
  }

  Offset _placed(double across, double down) =>
      Offset(_mirrored ? across - _range.width : -across, -down);
  Offset get _place => _placed(_across.pixels, _down.pixels);

  bool get _clips {
    final all = _place & child!.size, own = Offset.zero & size;
    return all.expandToInclude(own) != own;
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    if (child == null) return;
    void content(PaintingContext context, Offset offset) =>
        context.paintChild(child!, offset + _place);
    if (_clips) {
      _clip.layer = context.pushClipRect(
        needsCompositing,
        offset,
        Offset.zero & size,
        content,
        oldLayer: _clip.layer,
      );
    } else {
      _clip.layer = null;
      content(context, offset);
    }
  }

  @override
  void applyPaintTransform(RenderBox child, Matrix4 transform) =>
      transform.translateByDouble(_place.dx, _place.dy, 0, 1);

  @override
  Rect? describeApproximatePaintClip(RenderObject? child) =>
      child != null && _clips ? Offset.zero & size : null;

  @override
  Rect describeSemanticsClip(RenderObject? child) => _place & this.child!.size;

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      child != null &&
      result.addWithPaintOffset(
        offset: _place,
        position: position,
        hitTest: (result, at) => child!.hitTest(result, position: at),
      );

  @override
  RevealedOffset getOffsetToReveal(
    RenderObject target,
    double alignment, {
    Rect? rect,
    Axis? axis,
  }) {
    final across = axis == Axis.horizontal;
    rect ??= target.paintBounds;
    if (target is! RenderBox) {
      return RevealedOffset(
        offset: (across ? _across : _down).pixels,
        rect: rect,
      );
    }
    final at = MatrixUtils.transformRect(target.getTransformTo(child), rect);
    final double to;
    if (across) {
      final begin = _mirrored ? child!.size.width - at.right : at.left;
      to = begin - (size.width - at.width) * alignment;
    } else {
      to = at.top - (size.height - at.height) * alignment;
    }
    final place = across
        ? _placed(to, _down.pixels)
        : _placed(_across.pixels, to);
    return RevealedOffset(offset: to, rect: at.shift(place));
  }

  @override
  void showOnScreen({
    RenderObject? descendant,
    Rect? rect,
    Duration duration = Duration.zero,
    Curve curve = Curves.ease,
  }) {
    var shown = rect;
    if (descendant != null) {
      for (final axis in Axis.values) {
        final offset = axis == Axis.horizontal ? _across : _down;
        if (!offset.allowImplicitScrolling) continue;
        final reveal = RevealedOffset.clampOffset(
          leadingEdgeOffset: getOffsetToReveal(
            descendant,
            0,
            rect: rect,
            axis: axis,
          ),
          trailingEdgeOffset: getOffsetToReveal(
            descendant,
            1,
            rect: rect,
            axis: axis,
          ),
          currentOffset: offset.pixels,
        );
        if (reveal != null) {
          offset.moveTo(reveal.offset, duration: duration, curve: curve);
        }
      }
      final at = MatrixUtils.transformRect(
        descendant.getTransformTo(this),
        rect ?? descendant.paintBounds,
      );
      shown = at.intersect(Offset.zero & size);
      if (shown.width < 0 || shown.height < 0) shown = Offset.zero & size;
    }
    super.showOnScreen(rect: shown, duration: duration, curve: curve);
  }
}

class _Track extends InheritedWidget {
  const _Track({required this.across, required super.child});
  final bool across;
  @override
  bool updateShouldNotify(_Track old) => old.across != across;
}

/// A scrollbar of the family. It leaves the corner to the other one through the inset in its style,
/// `var(--proto-ui-scroll-track-end-inset,0px)`.
class ProtoScrollbar extends StatefulWidget {
  const ProtoScrollbar({
    super.key,
    required this.bars,
    required this.across,
    required this.child,
  });
  final ProtoScrollbars? bars;
  final bool across;
  final Widget child;

  @override
  State<ProtoScrollbar> createState() => _ProtoScrollbarState();
}

class _ProtoScrollbarState extends State<ProtoScrollbar> {
  (bool, double)? _shown;

  @override
  void initState() {
    super.initState();
    widget.bars?.addListener(_check);
  }

  @override
  void didUpdateWidget(ProtoScrollbar old) {
    super.didUpdateWidget(old);
    if (identical(old.bars, widget.bars)) return;
    old.bars?.removeListener(_check);
    _forget(old.bars);
    widget.bars?.addListener(_check);
  }

  @override
  void dispose() {
    widget.bars?.removeListener(_check);
    _forget(widget.bars);
    super.dispose();
  }

  void _forget(ProtoScrollbars? bars) =>
      bars?._thick.removeWhere((_, bar) => identical(bar.$1, this));

  (bool, double) get _now =>
      (widget.bars?._hidden ?? false, widget.bars?._corner(widget.across) ?? 0);

  void _check() {
    if (mounted && _now != _shown) setState(() {});
  }

  void _measure() {
    final bars = widget.bars, box = context.findRenderObject();
    if (bars == null || box is! RenderBox || !box.hasSize) return;
    final thick = _now.$1
        ? 0.0
        : widget.across
        ? box.size.height
        : box.size.width;
    final (Object, double) bar = (this, thick);
    if (bars._thick[widget.across] == bar) return;
    _forget(bars);
    bars._thick[widget.across] = bar;
    bars._follow();
  }

  @override
  Widget build(BuildContext context) {
    final (hidden, corner) = _shown = _now;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _measure();
    });
    if (hidden) return const SizedBox.shrink();
    var child = widget.child;
    if (child is TokenStyle) {
      child = TokenStyle(
        key: child.key,
        motionRoot: child.motionRoot,
        tokens: [
          for (final token in child.tokens)
            token.replaceAll(
              'var(--proto-ui-scroll-track-end-inset,0px)',
              '${corner == corner.roundToDouble() ? corner.round() : corner}px',
            ),
        ],
        child: child.child,
      );
    }
    return _Track(across: widget.across, child: child);
  }
}

/// The thumb of a scrollbar: where the surface is, how much of it shows, and a handle to move it.
class ProtoScrollThumb extends StatelessWidget {
  const ProtoScrollThumb({super.key, required this.bars, required this.child});
  final ProtoScrollbars? bars;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final bars = this.bars;
    final across =
        context.dependOnInheritedWidgetOfExactType<_Track>()?.across ?? false;
    if (bars == null) return child;
    void take(DragDownDetails at) => _thumb(context)?.take(at.globalPosition);
    void lead(DragUpdateDetails at) => _thumb(context)?.lead(at.globalPosition);
    return _ThumbPlace(
      bars: bars,
      across: across,
      mirrored: Directionality.maybeOf(context) == TextDirection.rtl,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        excludeFromSemantics: true,
        dragStartBehavior: DragStartBehavior.down,
        onHorizontalDragDown: across ? take : null,
        onHorizontalDragUpdate: across ? lead : null,
        onVerticalDragDown: across ? null : take,
        onVerticalDragUpdate: across ? null : lead,
        child: child,
      ),
    );
  }

  static _RenderThumb? _thumb(BuildContext context) =>
      context.mounted ? context.findRenderObject() as _RenderThumb? : null;
}

class _ThumbPlace extends SingleChildRenderObjectWidget {
  const _ThumbPlace({
    required this.bars,
    required this.across,
    required this.mirrored,
    required super.child,
  });
  final ProtoScrollbars bars;
  final bool across, mirrored;

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderThumb(bars, across, mirrored);
  @override
  void updateRenderObject(BuildContext context, _RenderThumb thumb) =>
      thumb.update(bars, across, mirrored);
}

class _RenderThumb extends RenderShiftedBox {
  _RenderThumb(this._bars, this._across, this._mirrored) : super(null);
  ProtoScrollbars _bars;
  bool _across, _mirrored;
  bool _there = false;
  double _start = 0, _travel = 0, _grab = 0;

  void update(ProtoScrollbars bars, bool across, bool mirrored) {
    if (attached) _bars.removeListener(markNeedsLayout);
    _bars = bars;
    _across = across;
    _mirrored = mirrored;
    if (attached) _bars.addListener(markNeedsLayout);
    markNeedsLayout();
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _bars.addListener(markNeedsLayout);
  }

  @override
  void detach() {
    _bars.removeListener(markNeedsLayout);
    super.detach();
  }

  double _along(Offset at) => _across
      ? _mirrored
            ? size.width - at.dx
            : at.dx
      : at.dy;

  void take(Offset at) => _grab = _along(globalToLocal(at)) - _start;

  void lead(Offset at) {
    final surface = _bars._at(_across);
    if (surface == null || !_there || _travel <= 0) return;
    final part = (_along(globalToLocal(at)) - _grab) / _travel;
    surface.jumpTo(_range(surface) * part.clamp(0.0, 1.0));
  }

  @override
  void performLayout() {
    final at = _bars._at(_across);
    final room = _across ? constraints.maxWidth : constraints.maxHeight;
    final range = at == null ? 0.0 : _range(at);
    _there = range > 0 && at!.viewportDimension > 0 && room.isFinite;
    if (!_there) {
      child!.layout(constraints, parentUsesSize: true);
      size = child!.size;
      return;
    }
    final view = at!.viewportDimension;
    final long = math.min(
      room,
      math.max(_shortestThumb, room * view / (view + range)),
    );
    _travel = room - long;
    _start = _travel * (at.pixels / range).clamp(0.0, 1.0);
    child!.layout(
      _across
          ? constraints.copyWith(minWidth: long, maxWidth: long)
          : constraints.copyWith(minHeight: long, maxHeight: long),
      parentUsesSize: true,
    );
    size = constraints.constrain(
      _across ? Size(room, child!.size.height) : Size(child!.size.width, room),
    );
    (child!.parentData! as BoxParentData).offset = _across
        ? Offset(_mirrored ? _travel - _start : _start, 0)
        : Offset(0, _start);
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    if (_there) super.paint(context, offset);
  }

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      _there && super.hitTestChildren(result, position: position);

  @override
  void visitChildrenForSemantics(RenderObjectVisitor visitor) {
    if (_there) super.visitChildrenForSemantics(visitor);
  }
}
