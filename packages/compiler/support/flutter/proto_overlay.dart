/// `def.view.overlay`, `positioning`, `presence`, `boundary` and `focusScope` of a generated part.
///
/// The place follows `measurePosition` of `@proto.ui/module-positioning`, and what closes a layer
/// follows `LayerStack` of `@proto.ui/module-overlay`.
library;

import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/gestures.dart';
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

/// How long a root keeps its content while it leaves. A phase begins after the frame that asked for
/// it, and ends after [milliseconds] or, without them, when the springs of the root rest.
final class ProtoPresence extends StatefulWidget {
  const ProtoPresence({
    super.key,
    required this.present,
    this.milliseconds,
    this.motion,
    this.onSample,
    required this.builder,
  });

  final bool present;
  final double? milliseconds;

  /// Where the springs of the root would rest now. The root enters from where they were while it
  /// was not there.
  final ProtoMotionTargets? motion;
  final void Function(ProtoPresenceSample sample)? onSample;
  final Widget Function(bool there) builder;

  @override
  State<ProtoPresence> createState() => _ProtoPresenceState();
}

final class _ProtoPresenceState extends State<ProtoPresence> {
  static int _generations = 0;
  final int _generation = ++_generations;
  int _revision = 0;
  String _phase = 'absent';
  bool? _target;
  bool _moving = false;
  Timer? _end;
  ProtoMotionTargets? _from;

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
    super.dispose();
  }

  void _commitAfterFrame() =>
      WidgetsBinding.instance.addPostFrameCallback((_) => _commit());

  void _commit() {
    if (!mounted || _target == widget.present) return;
    final first = _target == null;
    final present = _target = widget.present;
    _end?.cancel();
    final time = widget.milliseconds;
    final lasts = time == null || time.isFinite && time >= 0;
    if (!lasts || first && !present) return _enter(_settled);
    _enter(present ? 'mounting' : 'unmounting');
    if (time == null) {
      _restAfterFrame();
    } else {
      _end = Timer(protoTransitionDuration(time), () => _enter(_settled));
    }
  }

  String get _settled => _target! ? 'present' : 'absent';

  /// Springs that a phase moves start in the frame after it.
  void _restAfterFrame() {
    WidgetsBinding.instance
      ..addPostFrameCallback((_) {
        if (mounted && !_moving && _target == widget.present) _rest();
      })
      ..scheduleFrame();
  }

  void _rest() {
    if (_target != null &&
        _phase == (_target! ? 'mounting' : 'unmounting') &&
        widget.milliseconds == null) {
      _enter(_settled);
    }
  }

  void _enter(String phase) {
    if (!mounted) return;
    setState(() {
      _phase = phase;
      if (phase == 'absent') _moving = false;
    });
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

/// A visible layer: what closes it, and where the focus goes when it opens.
///
/// Only the layer that opened last is asked. A press or a focus on the parts in [regions], or in a
/// layer inside it, is not outside.
final class ProtoLayer extends StatefulWidget {
  const ProtoLayer({
    super.key,
    this.open = true,
    this.escape = false,
    this.outsidePress = false,
    this.outsideFocus = false,
    this.regions,
    this.onDismiss,
    required this.child,
  });

  /// A layer that leaves is still visible, and nothing closes it again.
  final bool open;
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

  /// The open layer that opened last, below no other open one.
  static _ProtoLayerState? get _top {
    _ProtoLayerState? last(_ProtoLayerState? parent) {
      _ProtoLayerState? found;
      for (final layer in _shown) {
        if (!layer.widget.open || parent != null && layer._parent != parent) {
          continue;
        }
        if (found == null || layer._opened > found._opened) found = layer;
      }
      return found;
    }

    var top = last(null);
    while (top != null) {
      final inner = last(top);
      if (inner == null) break;
      top = inner;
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
    final top = _top;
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
    final top = _top;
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
    final top = _top;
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
