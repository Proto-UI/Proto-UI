/// `def.view.overlay`, `positioning`, `presence`, `boundary` and `focusScope` of a generated part.
///
/// The place follows `measurePosition` of `@proto.ui/module-positioning`, and what closes a layer
/// follows `LayerStack` of `@proto.ui/module-overlay`.
library;

import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'proto_support.dart';

/// Where a surface stands beside its anchor. The anchor is a part, or the box at [x] and [y].
@immutable
final class ProtoPosition {
  const ProtoPosition({
    this.side = 'bottom',
    this.align = 'center',
    this.x = 0,
    this.y = 0,
    this.anchorWidth = 0,
    this.anchorHeight = 0,
    this.sideOffset = 0,
    this.overAnchor = false,
    this.alignOffset = 0,
    this.avoidCollisions = true,
    this.collisionPadding = 0,
  });

  final String side, align;
  final double x, y, anchorWidth, anchorHeight;
  final double sideOffset, alignOffset, collisionPadding;

  /// Whether the surface covers the anchor instead of standing beside it.
  final bool overAnchor, avoidCollisions;

  Rect get anchor =>
      Rect.fromLTWH(x, y, math.max(0, anchorWidth), math.max(0, anchorHeight));

  static const _opposite = {
    'top': 'bottom',
    'bottom': 'top',
    'left': 'right',
    'right': 'left',
  };

  /// The top left corner of a surface of size [own], or null while a number is not finite.
  Offset? place(Rect anchor, Size own, Size room) {
    final padding = math.max(0.0, collisionPadding);
    if (![
      anchor.left,
      anchor.top,
      anchor.right,
      anchor.bottom,
      sideOffset,
      alignOffset,
      padding,
    ].every((number) => number.isFinite)) {
      return null;
    }
    final vertical = side == 'top' || side == 'bottom';
    final offset = overAnchor
        ? -(vertical ? anchor.height : anchor.width)
        : sideOffset;
    double space(String side) =>
        switch (side) {
          'top' => anchor.top,
          'bottom' => room.height - anchor.bottom,
          'left' => anchor.left,
          _ => room.width - anchor.right,
        } -
        padding -
        offset;
    final other = _opposite[side]!;
    final needed = vertical ? own.height : own.width;
    final flips =
        avoidCollisions &&
        (overAnchor || space(side) < needed) &&
        space(other) > space(side);
    final share = switch (align) {
      'start' => 0.0,
      'end' => 1.0,
      _ => 0.5,
    };
    double along(double start, double length, double own, double room) {
      final at = start + (length - own) * share + alignOffset;
      return avoidCollisions
          ? math.max(padding, math.min(at, room - own - padding))
          : at;
    }

    final across = along(anchor.left, anchor.width, own.width, room.width);
    final down = along(anchor.top, anchor.height, own.height, room.height);
    return switch (flips ? other : side) {
      'top' => Offset(across, anchor.top - own.height - offset),
      'bottom' => Offset(across, anchor.bottom + offset),
      'left' => Offset(anchor.left - own.width - offset, down),
      _ => Offset(anchor.right + offset, down),
    };
  }
}

final class _Placement extends SingleChildLayoutDelegate {
  _Placement(this.position, this.anchor);
  final ProtoPosition position;

  /// Without an anchor on the screen the surface stays where its layout puts it.
  final Rect? anchor;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) {
    final padding = position.avoidCollisions && position.collisionPadding > 0
        ? position.collisionPadding
        : 0.0;
    return constraints.loosen().deflate(EdgeInsets.all(padding));
  }

  @override
  Offset getPositionForChild(Size size, Size childSize) {
    final at = anchor;
    return (at == null ? null : position.place(at, childSize, size)) ??
        Offset.zero;
  }

  @override
  bool shouldRelayout(_Placement old) => true;
}

/// Shows [child] above the page while [open]. The overlay lays its children out after the page, in
/// each frame, so the surface never trails its anchor.
final class ProtoOverlay extends StatefulWidget {
  const ProtoOverlay({
    super.key,
    required this.open,
    this.anchors,
    this.position,
    this.space = false,
    this.above = false,
    required this.child,
  });

  final bool open;
  final List<BuildContext> Function()? anchors;
  final ProtoPosition? position;

  /// Whether the surface stands in the middle of the free space of the page: beside the bars and
  /// cut-outs of the screen and above the keyboard. Else a surface without a place covers the page.
  final bool space;

  /// Whether the surface shows above the others that open in the same frame, as a panel does above
  /// its mask.
  final bool above;
  final Widget child;

  @override
  State<ProtoOverlay> createState() => _ProtoOverlayState();
}

final class _ProtoOverlayState extends State<ProtoOverlay> {
  static final _waiting = <_ProtoOverlayState>[];
  final _portal = OverlayPortalController();

  @override
  void initState() {
    super.initState();
    _sync();
  }

  @override
  void didUpdateWidget(ProtoOverlay oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  void _sync() {
    if (widget.open == _portal.isShowing || _waiting.contains(this)) return;
    _waiting.add(this);
    if (_waiting.length == 1) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _toggle());
    }
  }

  /// What is shown last lies on top.
  static void _toggle() {
    final waiting = [..._waiting];
    _waiting.clear();
    for (final above in [false, true]) {
      for (final overlay in waiting) {
        if (overlay.mounted &&
            overlay.widget.above == above &&
            overlay.widget.open != overlay._portal.isShowing) {
          overlay._portal.toggle();
        }
      }
    }
  }

  Rect? _anchor(BuildContext overlay) {
    final anchors = widget.anchors;
    if (anchors == null) return widget.position!.anchor;
    final page = Overlay.of(overlay).context.findRenderObject()! as RenderBox;
    for (final context in anchors()) {
      if (_boxOf(context) case final box?) {
        final toPage = Matrix4.tryInvert(page.getTransformTo(null));
        if (toPage == null) return null;
        return MatrixUtils.transformRect(
          toPage.multiplied(box.getTransformTo(null)),
          Offset.zero & box.size,
        );
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) => OverlayPortal.overlayChildLayoutBuilder(
    controller: _portal,
    overlayChildBuilder: (context, _) => switch (widget.position) {
      final position? => CustomSingleChildLayout(
        delegate: _Placement(position, _anchor(context)),
        child: widget.child,
      ),
      null when widget.space => Padding(
        padding:
            MediaQuery.paddingOf(context) + MediaQuery.viewInsetsOf(context),
        child: Center(child: widget.child),
      ),
      null => widget.child,
    },
    child: const SizedBox.shrink(),
  );
}

RenderBox? _boxOf(BuildContext context) {
  if (!context.mounted) return null;
  final box = context.findRenderObject();
  return box is RenderBox && box.attached && box.hasSize ? box : null;
}

final class ProtoPresenceSample {
  const ProtoPresenceSample(this.generation, this.revision, this.phase);
  final double generation, revision;
  final String phase;
}

/// A length of a path: a number of pixels and a [share] of the box that it refers to.
@immutable
final class ProtoPathLength {
  const ProtoPathLength(this.pixels, this.share);
  final double pixels, share;
}

/// One channel of a path: where it is before the content enters, where it is then, and its easing.
@immutable
final class ProtoPathChannel<T> {
  const ProtoPathChannel(this.closed, this.entered, this.curve);
  final T closed, entered;
  final Curve curve;
}

/// The way of a root between closed and entered.
///
/// The root's own style is where the way ends, so [opacity] and [top] count from the entered end.
/// [left] and [down], a translation, add to the place of the root. [top] has shares of the page,
/// a translation has shares of the root.
@immutable
final class ProtoPresencePath {
  const ProtoPresencePath({this.opacity, this.top, this.left, this.down});
  final ProtoPathChannel<double>? opacity;
  final ProtoPathChannel<ProtoPathLength>? top, left, down;
}

/// How long a root keeps its content while it leaves. A phase begins after the frame that asked for
/// it. It ends after [milliseconds], at the end of the [path], or, without either, when the springs
/// of the root rest.
final class ProtoPresence extends StatefulWidget {
  const ProtoPresence({
    super.key,
    required this.present,
    this.milliseconds,
    this.path,
    this.interrupt = 'reverse',
    this.motion,
    this.onSample,
    required this.builder,
  });

  final bool present;
  final double? milliseconds;

  /// A [ProtoPresenceMove] around the root shows it.
  final ProtoPresencePath? path;

  /// What a new target does with the phase that runs: `reverse`, `wait` or `immediate`.
  final String interrupt;

  /// Where the springs of the root would rest now. The root enters from where they were while it
  /// was not there.
  final ProtoMotionTargets? motion;
  final void Function(ProtoPresenceSample sample)? onSample;
  final Widget Function(bool there) builder;

  @override
  State<ProtoPresence> createState() => _ProtoPresenceState();
}

final class _ProtoPresenceState extends State<ProtoPresence>
    with SingleTickerProviderStateMixin {
  static int _generations = 0;
  final int _generation = ++_generations;
  int _revision = 0;
  String _phase = 'absent';
  bool? _target;
  bool _moving = false;
  Timer? _end;
  ProtoMotionTargets? _from;
  final _moves = _PathMoves();
  late final Ticker _ticker = createTicker((elapsed) {
    if (_moves.advance(elapsed)) _finish();
  });

  bool get _there => widget.present || _phase != 'absent';

  @override
  void initState() {
    super.initState();
    _commitAfterFrame();
  }

  @override
  void didUpdateWidget(ProtoPresence oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.present != widget.present) _commitAfterFrame();
  }

  @override
  void dispose() {
    _end?.cancel();
    _ticker.dispose();
    _moves.dispose();
    super.dispose();
  }

  void _commitAfterFrame() =>
      WidgetsBinding.instance.addPostFrameCallback((_) => _commit());

  void _commit() {
    if (!mounted || _target == widget.present) return;
    final first = _target == null;
    final passing = _phase == 'mounting' || _phase == 'unmounting';
    // The end of the phase asks again.
    if (passing && widget.interrupt == 'wait') return;
    final present = _target = widget.present;
    _stop();
    final immediate = !first && widget.interrupt == 'immediate';
    if (!_lasts || first && !present || immediate) return _enter(_settled);
    _enter(present ? 'mounting' : 'unmounting');
    final time = widget.milliseconds;
    if (time == null) return _restAfterFrame();
    var lasts = protoTransitionDuration(time);
    if (widget.path case final path?) {
      if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) {
        lasts = Duration.zero;
      }
      _moves.begin(path, lasts, entering: present);
      if (lasts > Duration.zero) {
        _ticker.start();
        // A page that draws no frames still ends it.
        lasts = lasts * 2 + const Duration(seconds: 1);
      }
    }
    _end = Timer(lasts, _finish);
  }

  bool get _lasts {
    final time = widget.milliseconds;
    return time == null || time.isFinite && time >= 0;
  }

  void _stop() {
    _end?.cancel();
    _ticker.stop();
  }

  void _finish() {
    _stop();
    _enter(_settled);
    if (_target != widget.present) _commit();
  }

  /// Where the root is on its path, or null for where its style puts it.
  List<double>? get _pathAt => switch (_phase) {
    'mounting' || 'unmounting' => _moves.at,
    'absent' when _target == false && _lasts => _PathMoves.closed,
    _ => null,
  };

  String get _settled => _target! ? 'present' : 'absent';

  /// Springs that a phase moves start in the frame after it.
  void _restAfterFrame() {
    WidgetsBinding.instance
      ..addPostFrameCallback((_) {
        final waits = widget.interrupt == 'wait';
        if (mounted && !_moving && (waits || _target == widget.present)) {
          _rest();
        }
      })
      ..scheduleFrame();
  }

  void _rest() {
    if (_target != null &&
        _phase == (_target! ? 'mounting' : 'unmounting') &&
        widget.milliseconds == null) {
      _finish();
    }
  }

  void _enter(String phase) {
    if (!mounted) return;
    setState(() {
      _phase = phase;
      if (phase == 'absent') _moving = false;
    });
    _moves.moved();
    widget.onSample?.call(
      ProtoPresenceSample(
        _generation.toDouble(),
        (++_revision).toDouble(),
        phase,
      ),
    );
  }

  /// The springs tell it while they build or in a tick.
  void _moved(bool moving) {
    if (_moving == moving) return;
    _moving = moving;
    if (!moving) _restAfterFrame();
  }

  @override
  Widget build(BuildContext context) {
    if (!_there) _from = widget.motion;
    return ProtoMotionStart(
      from: _from,
      onMoving: _moved,
      child: widget.builder(_there),
    );
  }
}

/// How far one channel is on its way: 0 is closed, 1 is entered.
final class _PathMove {
  _PathMove(this.from, this.to, this.start, this.factor, this.curve);
  final double from, to;

  /// Where this way began before it was turned back, so that a second turn is as short.
  final double start;
  final double factor;
  final Curve curve;
  double done = 0;

  double get at => from + (to - from) * curve.transform(done);
}

/// The channels of a path, in the order opacity, top, left and down.
final class _PathMoves extends ChangeNotifier {
  static const closed = [0.0, 0.0, 0.0, 0.0];
  final _moves = List<_PathMove?>.filled(4, null);
  Duration _lasts = Duration.zero;

  List<double> get at => [for (final move in _moves) move?.at ?? 1];

  /// A change of mind goes back from where a channel is, in the time that it needed to get there.
  void begin(ProtoPresencePath path, Duration lasts, {required bool entering}) {
    _lasts = lasts;
    final to = entering ? 1.0 : 0.0;
    final channels = [path.opacity, path.top, path.left, path.down];
    for (final (index, channel) in channels.indexed) {
      final last = _moves[index];
      if (channel == null) continue;
      var from = 1 - to, start = from, factor = 1.0;
      if (last != null && last.done < 1) {
        start = from = last.at;
        if (last.start == to) {
          final spent = last.curve.transform(last.done) * last.factor;
          factor = math.min(1, (spent + 1 - last.factor).abs());
          start = last.to;
        }
      }
      _moves[index] = _PathMove(from, to, start, factor, channel.curve)
        ..done = lasts > Duration.zero ? 0 : 1;
    }
    notifyListeners();
  }

  /// Whether every channel is where it goes.
  bool advance(Duration elapsed) {
    var ends = true;
    for (final move in _moves.nonNulls) {
      final time = _lasts.inMicroseconds * move.factor;
      move.done = time > 0 ? math.min(1, elapsed.inMicroseconds / time) : 1;
      ends = ends && move.done == 1;
    }
    notifyListeners();
    return ends;
  }

  void moved() => notifyListeners();
}

/// Shows the root where the path of the [ProtoPresence] around it leads it. It moves no layout.
final class ProtoPresenceMove extends SingleChildRenderObjectWidget {
  const ProtoPresenceMove({super.key, required super.child});

  @override
  RenderObject createRenderObject(BuildContext context) => _PresenceMoveBox(
    context.findAncestorStateOfType<_ProtoPresenceState>()!,
    Overlay.maybeOf(context)?.context,
  );
}

final class _PresenceMoveBox extends RenderProxyBox {
  _PresenceMoveBox(this._presence, this._page);
  final _ProtoPresenceState _presence;
  final BuildContext? _page;

  @override
  bool get alwaysNeedsCompositing => child != null;

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _presence._moves.addListener(_moved);
  }

  @override
  void detach() {
    _presence._moves.removeListener(_moved);
    super.detach();
  }

  void _moved() {
    markNeedsPaint();
    markNeedsSemanticsUpdate();
  }

  Offset get _offset {
    final path = _presence.widget.path;
    final at = _presence._pathAt;
    if (path == null || at == null) return Offset.zero;
    double way(
      ProtoPathChannel<ProtoPathLength>? channel,
      double at,
      double box, {
      bool fromEntered = false,
    }) {
      if (channel == null) return 0;
      final ProtoPathChannel(:closed, :entered) = channel;
      final end = fromEntered ? at - 1 : at;
      final share = closed.share * (1 - at) + entered.share * end;
      return closed.pixels * (1 - at) + entered.pixels * end + share * box;
    }

    final page = _page == null ? size : (_boxOf(_page) ?? this).size;
    return Offset(
      way(path.left, at[2], size.width),
      way(path.top, at[1], page.height, fromEntered: true) +
          way(path.down, at[3], size.height),
    );
  }

  double get _opacity {
    final channel = _presence.widget.path?.opacity;
    final at = _presence._pathAt;
    if (channel == null || at == null) return 1;
    final ProtoPathChannel(:closed, :entered) = channel;
    return ((closed + (entered - closed) * at[0]) / entered).clamp(0.0, 1.0);
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    final alpha = (_opacity * 255).round();
    if (alpha == 0) return;
    layer = context.pushOpacity(
      offset + _offset,
      alpha,
      super.paint,
      oldLayer: layer as OpacityLayer?,
    );
  }

  @override
  void applyPaintTransform(RenderBox child, Matrix4 transform) {
    final Offset(:dx, :dy) = _offset;
    transform.translateByDouble(dx, dy, 0, 1);
  }

  @override
  bool hitTest(BoxHitTestResult result, {required Offset position}) =>
      hitTestChildren(result, position: position);

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      result.addWithPaintOffset(
        offset: _offset,
        position: position,
        hitTest: (result, position) =>
            super.hitTestChildren(result, position: position),
      );
}

/// A visible layer: what closes it, and where the focus goes when it opens.
///
/// Only the layer that opened last is asked. A press or a focus on the parts in [regions], or in a
/// layer inside it, is not outside.
final class ProtoLayer extends StatefulWidget {
  const ProtoLayer({
    super.key,
    this.open = true,
    this.passive = false,
    this.escape = false,
    this.outsidePress = false,
    this.outsideFocus = false,
    this.regions,
    this.onDismiss,
    required this.child,
  });

  /// A layer that leaves is still visible, and nothing closes it again.
  final bool open;

  /// Whether a press and a focus pass it by. It still takes Escape when it asks for it.
  final bool passive;
  final bool escape, outsidePress, outsideFocus;
  final List<BuildContext> Function()? regions;
  final void Function(String reason)? onDismiss;
  final Widget child;

  @override
  State<ProtoLayer> createState() => _ProtoLayerState();
}

final class _ProtoLayerState extends State<ProtoLayer> {
  late final _ProtoLayerState? _parent = context
      .findAncestorStateOfType<_ProtoLayerState>();
  int _opened = 0;

  @override
  void initState() {
    super.initState();
    _Layers.add(this);
    if (widget.open) _opened = ++_Layers.opened;
  }

  @override
  void didUpdateWidget(ProtoLayer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.open && !oldWidget.open) _opened = ++_Layers.opened;
  }

  @override
  void dispose() {
    _Layers.remove(this);
    super.dispose();
  }

  bool within(_ProtoLayerState outer) =>
      identical(this, outer) || (_parent?.within(outer) ?? false);

  Iterable<BuildContext> get _areas => [context, ...?widget.regions?.call()];

  bool _pressed(Offset at) => _areas.any((area) {
    final box = _boxOf(area);
    return box != null &&
        (Offset.zero & box.size).contains(box.globalToLocal(at));
  });

  bool _focused(Element focus) => _areas.any((area) {
    if (identical(area, focus)) return true;
    var inside = false;
    focus.visitAncestorElements((element) => !(inside = element == area));
    return inside;
  });

  @override
  Widget build(BuildContext context) => widget.child;
}

abstract final class _Layers {
  static final _shown = <_ProtoLayerState>[];
  static int opened = 0;
  static FocusNode? _focus;

  /// The last press, until the frame after its end has shown what it did.
  static ({_ProtoLayerState? owner, bool dismissed})? _press;

  static void add(_ProtoLayerState layer) {
    if (_shown.isEmpty) {
      ProtoKeys.first = _key;
      _focus = FocusManager.instance.primaryFocus;
      FocusManager.instance.addListener(_focusMoved);
      GestureBinding.instance.pointerRouter.addGlobalRoute(_pointer);
    }
    _shown.add(layer);
  }

  static void remove(_ProtoLayerState layer) {
    _shown.remove(layer);
    if (_shown.isNotEmpty) return;
    ProtoKeys.first = null;
    _press = null;
    _focus = null;
    FocusManager.instance.removeListener(_focusMoved);
    GestureBinding.instance.pointerRouter.removeGlobalRoute(_pointer);
  }

  /// The open layer that opened last.
  static _ProtoLayerState? _top({bool escape = false}) {
    _ProtoLayerState? top;
    for (final layer in _shown) {
      final asked = layer.widget;
      if (!asked.open || asked.passive && !(escape && asked.escape)) continue;
      if (top == null || layer._opened > top._opened) top = layer;
    }
    return top;
  }

  static bool _inside(
    _ProtoLayerState top,
    bool Function(_ProtoLayerState) holds,
  ) => _shown.any((layer) => layer.within(top) && holds(layer));

  static bool _key(KeyEvent event) {
    if (event is! KeyDownEvent) return false;
    _press = null;
    final top = _top(escape: true);
    if (event.logicalKey != LogicalKeyboardKey.escape ||
        top == null ||
        !top.widget.escape) {
      return false;
    }
    top.widget.onDismiss?.call('escape');
    return true;
  }

  static void _pointer(PointerEvent event) {
    if (event is PointerUpEvent || event is PointerCancelEvent) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _press = null);
      return;
    }
    if (event is! PointerDownEvent) return;
    final top = _top();
    final dismiss =
        top != null &&
        top.widget.outsidePress &&
        !_inside(top, (layer) => layer._pressed(event.position));
    _press = (owner: top, dismissed: dismiss);
    if (dismiss) top.widget.onDismiss?.call('outside.press');
  }

  static void _focusMoved() {
    final focus = FocusManager.instance.primaryFocus;
    if (identical(focus, _focus)) return;
    _focus = focus;
    // A scope holds the focus when no control has it.
    if (focus == null || focus is FocusScopeNode) return;
    final top = _top();
    if (top == null || !top.widget.outsideFocus) return;
    // A press that closed a layer, or that began under another one, has had its answer.
    if (_press case final press?
        when press.dismissed || !identical(press.owner, top)) {
      return;
    }
    final at = focus.context;
    if (at is! Element || _inside(top, (layer) => layer._focused(at))) return;
    top.widget.onDismiss?.call('focus.outside');
  }
}

/// The focus scope of a layer.
final class ProtoLayerFocus extends StatefulWidget {
  const ProtoLayerFocus({
    super.key,
    this.open = true,
    this.entry = 'first',
    this.trap = false,
    this.loop = false,
    this.restores = false,
    required this.child,
  });

  final bool open;

  /// `first` takes the first stop, or the layer when it has none, `container` the layer, and
  /// `manual` nothing.
  final String entry;

  /// Whether a focus that lands outside comes back, unless a later layer holds it.
  final bool trap;

  /// Whether Tab goes on from the last stop to the first. Without it a trap ends there, and any
  /// other scope lets Tab leave.
  final bool loop;

  /// Whether what had the focus before gets it back.
  final bool restores;
  final Widget child;

  @override
  State<ProtoLayerFocus> createState() => _ProtoLayerFocusState();
}

final class _ProtoLayerFocusState extends State<ProtoLayerFocus> {
  static final _open = <_ProtoLayerFocusState>[];
  final _scope = FocusScopeNode(debugLabel: 'ProtoLayerFocus');
  FocusNode? _previous;
  int _opened = 0;

  @override
  void initState() {
    super.initState();
    if (widget.open) _enter();
  }

  @override
  void didUpdateWidget(ProtoLayerFocus oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.open == oldWidget.open) return;
    widget.open ? _enter() : _leave();
  }

  @override
  void dispose() {
    _leave();
    _scope.dispose();
    super.dispose();
  }

  void _enter() {
    _previous = FocusManager.instance.primaryFocus;
    _opened = ++_Layers.opened;
    if (_open.isEmpty) FocusManager.instance.addListener(_moved);
    _open.add(this);
    if (widget.entry == 'manual') return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.open) _take(first: widget.entry == 'first');
    });
  }

  void _take({required bool first}) {
    if (first) {
      final policy =
          FocusTraversalGroup.maybeOf(context) ?? ReadingOrderTraversalPolicy();
      final stop = policy.findFirstFocus(_scope, ignoreCurrentFocus: true);
      if (stop != null && stop != _scope) return stop.requestFocus();
    }
    _scope.requestFocus();
  }

  void _leave() {
    final at = _open.indexOf(this);
    if (at < 0) return;
    final top = at == _open.length - 1;
    _open.removeAt(at);
    if (_open.isEmpty) FocusManager.instance.removeListener(_moved);
    final previous = _previous;
    _previous = null;
    if (!top || !widget.restores || previous == null) return;
    // What this frame removes gives its focus up first.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (previous.context?.mounted ?? false) {
        previous.requestFocus();
      } else if (_open.lastOrNull case final outer? when outer.widget.trap) {
        outer._take(first: true);
      }
    });
  }

  static void _moved() {
    final focus = FocusManager.instance.primaryFocus;
    final top = _open.lastOrNull;
    // A scope around the page holds the focus while the layer has not taken it yet.
    if (top == null || !top.widget.trap || focus is FocusScopeNode?) return;
    if (top._scope.hasFocus) return;
    final at = focus.context;
    if (at is Element &&
        _Layers._shown.any(
          (layer) => layer._opened > top._opened && layer._focused(at),
        )) {
      return;
    }
    top._take(first: true);
  }

  @override
  Widget build(BuildContext context) {
    _scope.traversalEdgeBehavior = widget.loop
        ? TraversalEdgeBehavior.closedLoop
        : widget.trap
        ? TraversalEdgeBehavior.stop
        : TraversalEdgeBehavior.parentScope;
    return FocusScope(node: _scope, child: widget.child);
  }
}
