/// `def.view.overlay`, `positioning`, `presence`, `boundary` and `focusScope` of a generated part.
///
/// The place follows `measurePosition` of `@proto.ui/module-positioning`, and what closes a layer
/// follows `LayerStack` of `@proto.ui/module-overlay`.
library;

import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/physics.dart';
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
    this.panel,
    this.above = false,
    this.retainContent = false,
    required this.child,
  });

  final bool open;
  final List<BuildContext> Function()? anchors;
  final ProtoPosition? position;

  /// Whether the surface stands in the middle of the free space of the page: beside the bars and
  /// cut-outs of the screen and above the keyboard. Else a surface without a place covers the page.
  final bool space;

  /// The layout of a surface on one edge of the free space.
  final ProtoEdgePanel? panel;

  /// Whether the surface shows above the others that open in the same frame, as a panel does above
  /// its mask.
  final bool above;

  /// Keep logical child identities while the layer is closed, without presenting them.
  final bool retainContent;
  final Widget child;

  @override
  State<ProtoOverlay> createState() => _ProtoOverlayState();
}

final class _ProtoOverlayState extends State<ProtoOverlay> {
  static final _waiting = <_ProtoOverlayState>[];
  final _portal = OverlayPortalController();
  bool _ancestorVisible = true;
  bool _shown = false;

  bool get _visible => widget.open && _ancestorVisible;
  bool get _kept => widget.retainContent || _visible;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _ancestorVisible = ProtoViewVisibility.of(context, listen: true);
    _sync();
  }

  @override
  void didUpdateWidget(ProtoOverlay oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  void _sync() {
    if (!_visible) _shown = false;
    if ((_kept == _portal.isShowing && (!_visible || _shown)) ||
        _waiting.contains(this)) return;
    _waiting.add(this);
    if (_waiting.length == 1) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _toggle());
    }
  }

  /// Opening again raises a retained portal, just as a newly created one.
  static void _toggle() {
    final waiting = [..._waiting];
    _waiting.clear();
    for (final above in [false, true]) {
      for (final overlay in waiting) {
        if (!overlay.mounted || overlay.widget.above != above) continue;
        if (overlay._kept) {
          if (!overlay._portal.isShowing ||
              (overlay._visible && !overlay._shown)) {
            overlay._portal.show();
          }
        } else if (overlay._portal.isShowing) {
          overlay._portal.hide();
        }
        overlay._shown = overlay._visible;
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
    overlayChildBuilder: (context, _) {
      final surface = switch (widget.position) {
        final position? => CustomSingleChildLayout(
          delegate: _Placement(position, _anchor(context)),
          child: widget.child,
        ),
        null when widget.panel != null => _EdgePanel(
          panel: widget.panel!,
          child: widget.child,
        ),
        null when widget.space => Padding(
          padding:
              MediaQuery.paddingOf(context) + MediaQuery.viewInsetsOf(context),
          child: Center(child: widget.child),
        ),
        null => widget.child,
      };
      if (!widget.retainContent && _ancestorVisible) return surface;
      // Offstage alone keeps a FocusNode usable. Also withdraw the accessible,
      // focus and layer surfaces, but leave logical parts attached.
      return ProtoViewVisibility(
        visible: _visible,
        child: Offstage(
          offstage: !_visible,
          child: ExcludeSemantics(
            excluding: !_visible,
            child: ExcludeFocus(
              excluding: !_visible,
              child: TickerMode(enabled: _visible, child: surface),
            ),
          ),
        ),
      );
    },
    child: const SizedBox.shrink(),
  );
}

/// A limit of the size of a panel: a number of pixels (`logical`) or of root text sizes
/// (`root-text`), a share of the free space (`available`), or what that leaves beside a number of
/// root text sizes (`available-minus-root-text`).
@immutable
final class ProtoLimit {
  const ProtoLimit(this.unit, this.value);
  final String unit;
  final double value;

  /// In pixels, or null for a number that no layout can take.
  double? _measure(double room, double rootText) {
    if (!(value >= 0 && value.isFinite)) return null;
    return switch (unit) {
      'logical' => value,
      'root-text' => value * rootText,
      'available' when value <= 1 => value * room,
      'available-minus-root-text' => math.max(0, room - value * rootText),
      _ => null,
    };
  }
}

/// A panel that lies on one [edge] of the free space of the page.
@immutable
final class ProtoEdgePanel {
  const ProtoEdgePanel({
    required this.edge,
    required this.extent,
    this.fraction = 1,
    this.minimum = const ProtoLimit('logical', 0),
    this.maximum = const ProtoLimit('available', 1),
    this.displacement = 0,
    this.inset = 0,
    this.insetUntil = 1,
    this.settles = false,
    this.response = 0,
    this.damping = 0,
  });

  /// `top`, `right`, `bottom` or `left`.
  final String edge;

  /// `intrinsic` takes the size of the content, `fraction` a part of [maximum].
  final String extent;
  final double fraction;
  final ProtoLimit minimum, maximum;

  /// How much of the panel is beyond its edge, from 0 to 1.
  final double displacement;

  /// Room to the edge and to both sides. A [fraction] above [insetUntil] closes it evenly.
  final double inset, insetUntil;

  /// Whether [fraction] and [displacement] reach a new value on a spring.
  final bool settles;
  final double response, damping;

  bool get _sideways => edge == 'left' || edge == 'right';
  bool get _trailing => edge == 'bottom' || edge == 'right';
  bool get _intrinsic => extent == 'intrinsic';

  bool get _valid {
    bool share(double value) => value >= 0 && value <= 1;
    return share(fraction) &&
        share(displacement) &&
        share(insetUntil) &&
        inset >= 0 &&
        inset.isFinite &&
        (!settles ||
            response > 0 &&
                response.isFinite &&
                damping > 0 &&
                damping.isFinite);
  }

  double _gap(double fraction) {
    if (_intrinsic) return inset;
    if (fraction >= 1) return 0;
    return inset * math.min(1, (1 - fraction) / (1 - insetUntil));
  }
}

/// The shares of a panel that a frame draws.
typedef _Shares = ({double fraction, double displacement});

/// Leads the shares of a panel. A direct value is there at once. A value that settles is reached on
/// its spring, from what is drawn now and with the speed that the direct values had last.
final class _EdgePanel extends StatefulWidget {
  const _EdgePanel({required this.panel, required this.child});
  final ProtoEdgePanel panel;
  final Widget child;

  @override
  State<_EdgePanel> createState() => _EdgePanelState();
}

final class _EdgePanelState extends State<_EdgePanel>
    with SingleTickerProviderStateMixin
    implements ProtoSurface {
  /// Half a device pixel of a dense screen in a box of about 1000 px, and 4 px per second.
  static const _atRest = Tolerance(distance: 0.00015, velocity: 0.004);
  static const _memory = Duration(milliseconds: 80);

  final _drawn = GlobalKey();
  final _trace = <({Duration at, _Shares shares})>[];
  late final Ticker _ticker = createTicker(_tick);
  late final _shares = ValueNotifier(_asked(widget.panel));
  SpringSimulation? _fraction, _displacement;
  Duration _spent = Duration.zero;

  static _Shares _asked(ProtoEdgePanel panel) =>
      (fraction: panel.fraction, displacement: panel.displacement);

  @override
  RenderBox? get surface {
    final box = _drawn.currentContext?.findRenderObject();
    return box is RenderBox && box.attached && box.hasSize ? box : null;
  }

  @override
  double get progress {
    if (!_ticker.isActive) return -1;
    final (:fraction, :displacement) = _shares.value;
    final whole = widget.panel._intrinsic ? 1.0 : math.min(1.0, fraction);
    return whole * math.max(0, 1 - displacement);
  }

  @override
  double get gap => widget.panel._gap(_shares.value.fraction);

  /// How much of the panel the layout has moved out.
  Offset get outward {
    final ProtoEdgePanel(:_trailing, :_sideways) = widget.panel;
    final out = _trailing
        ? _shares.value.displacement
        : -_shares.value.displacement;
    return _sideways ? Offset(out, 0) : Offset(0, out);
  }

  @override
  void initState() {
    super.initState();
    _remember();
  }

  @override
  void dispose() {
    _ticker.dispose();
    _shares.dispose();
    super.dispose();
  }

  void _remember() {
    if (_trace.length == 24) _trace.removeAt(0);
    _trace.add((at: _now, shares: _asked(widget.panel)));
  }

  Duration get _now => SchedulerBinding.instance.currentSystemFrameTimeStamp;

  void _rest() {
    _ticker.stop();
    _fraction = _displacement = null;
    _shares.value = _asked(widget.panel);
  }

  @override
  void didUpdateWidget(_EdgePanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    final panel = widget.panel;
    final changed = _asked(panel) != _asked(oldWidget.panel);
    if (!panel.settles) {
      _rest();
      if (changed || _trace.isEmpty) _remember();
      return;
    }
    if (!panel._valid ||
        (MediaQuery.maybeDisableAnimationsOf(context) ?? false)) {
      _trace.clear();
      return _rest();
    }
    final bent =
        panel.response != oldWidget.panel.response ||
        panel.damping != oldWidget.panel.damping;
    if (!changed && _trace.isEmpty && !(bent && _ticker.isActive)) return;
    var speed = (
      fraction: _fraction?.dx(_seconds) ?? 0,
      displacement: _displacement?.dx(_seconds) ?? 0,
    );
    final from = _trace
        .where((sample) => _now - sample.at <= _memory)
        .firstOrNull;
    if (from != null && _trace.last.at > from.at) {
      final last = _trace.last;
      final seconds = (last.at - from.at).inMicroseconds / 1e6;
      speed = (
        fraction: (last.shares.fraction - from.shares.fraction) / seconds,
        displacement:
            (last.shares.displacement - from.shares.displacement) / seconds,
      );
    }
    _trace.clear();
    final spring = SpringDescription.withDampingRatio(
      mass: 1,
      stiffness: math.pow(2 * math.pi / panel.response, 2).toDouble(),
      ratio: panel.damping,
    );
    final shown = _shares.value;
    SpringSimulation lead(double from, double to, double speed) =>
        SpringSimulation(spring, from, to, speed, tolerance: _atRest);
    _fraction = lead(shown.fraction, panel.fraction, speed.fraction);
    _displacement = lead(
      shown.displacement,
      panel.displacement,
      speed.displacement,
    );
    _ticker.stop();
    _spent = Duration.zero;
    _ticker.start();
  }

  double get _seconds => _spent.inMicroseconds / 1e6;

  void _tick(Duration elapsed) {
    _spent = elapsed;
    final (fraction, displacement) = (_fraction!, _displacement!);
    var beyond = displacement.x(_seconds);
    // Behind its edge there is nothing to see of a swing, and it must not come back from there.
    final out = widget.panel.displacement >= 1 && beyond >= 1;
    if (out) beyond = 1;
    if (fraction.isDone(_seconds) && (out || displacement.isDone(_seconds))) {
      return _rest();
    }
    // A thrown panel may pass its size, but never leaves its edge.
    _shares.value = (
      fraction: math.max(0, fraction.x(_seconds)),
      displacement: math.max(0, beyond),
    );
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: MediaQuery.paddingOf(context) + MediaQuery.viewInsetsOf(context),
    child: CustomSingleChildLayout(
      delegate: _EdgePlacement(
        widget.panel,
        _shares,
        MediaQuery.textScalerOf(context).scale(16),
      ),
      child: KeyedSubtree(key: _drawn, child: widget.child),
    ),
  );
}

final class _EdgePlacement extends SingleChildLayoutDelegate {
  _EdgePlacement(this.panel, this.shares, this.rootText)
    : super(relayout: shares);
  final ProtoEdgePanel panel;
  final ValueNotifier<_Shares> shares;
  final double rootText;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) {
    final sideways = panel._sideways;
    final page = constraints.biggest;
    final room = sideways ? page.width : page.height;
    final least = panel.minimum._measure(room, rootText);
    final most = panel.maximum._measure(room, rootText);
    final gap = panel._gap(shares.value.fraction);
    final across = (sideways ? page.height : page.width) - 2 * gap;
    // A panel that cannot be laid out takes no room.
    if (!panel._valid || least == null || most == null || across <= 0) {
      return BoxConstraints.tight(Size.zero);
    }
    final whole = math.min(room, most);
    final (from, to) = panel._intrinsic
        ? (math.min(least, whole), whole)
        : (shares.value.fraction * whole, shares.value.fraction * whole);
    final (min, max) = (math.max(0.0, from - gap), math.max(0.0, to - gap));
    return sideways
        ? BoxConstraints(
            minWidth: min,
            maxWidth: max,
            minHeight: across,
            maxHeight: across,
          )
        : BoxConstraints(
            minWidth: across,
            maxWidth: across,
            minHeight: min,
            maxHeight: max,
          );
  }

  @override
  Offset getPositionForChild(Size size, Size childSize) {
    final sideways = panel._sideways;
    final (own, room) = sideways
        ? (childSize.width, size.width)
        : (childSize.height, size.height);
    final (:fraction, :displacement) = shares.value;
    final gap = panel._gap(fraction);
    final shown = 1 - displacement;
    final along = panel._trailing
        ? room - shown * own - shown * gap
        : shown * gap - displacement * own;
    return sideways ? Offset(along, gap) : Offset(gap, along);
  }

  @override
  bool shouldRelayout(_EdgePlacement old) =>
      panel != old.panel || shares != old.shares || rootText != old.rootText;
}

RenderBox? _boxOf(BuildContext context) {
  if (!context.mounted || !ProtoViewVisibility.of(context)) return null;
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

/// A translation of a path, which adds to the place of the root.
@immutable
final class ProtoPathShift {
  const ProtoPathShift(this.left, this.down);
  final ProtoPathLength left, down;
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
/// [top] has shares of the page, [translate] has shares of the root. An end of [translate] is null
/// where no case of the path holds. A phase of such a path ends at once.
@immutable
final class ProtoPresencePath {
  const ProtoPresencePath({this.opacity, this.top, this.translate});
  final ProtoPathChannel<double>? opacity;
  final ProtoPathChannel<ProtoPathLength>? top;
  final ProtoPathChannel<ProtoPathShift?>? translate;

  bool get _known =>
      translate == null ||
      translate!.closed != null && translate!.entered != null;
}

/// How long a root keeps its content while it leaves. A phase begins after the frame that asked for
/// it. It ends after [milliseconds], at the end of the [path], or, without either, when the springs
/// of the root rest.
final class ProtoPresence extends StatefulWidget {
  const ProtoPresence({
    super.key,
    required this.present,
    this.early = false,
    this.controls,
    this.milliseconds,
    this.path,
    this.interrupt = 'reverse',
    this.motion,
    this.onSample,
    required this.builder,
  });

  final bool present;

  /// Whether the root stands before it is [present], so that it can be measured. An action that
  /// lets the root leave ends this too.
  final bool early;
  final ProtoPresenceControls? controls;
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

/// What the actions of a part ask of its phases. While the part is not mounted, nothing is asked.
final class ProtoPresenceControls {
  _ProtoPresenceState? _presence;

  void enter() => _presence?._ask(true);
  void leave() => _presence?._ask(false);

  /// Ends the phase that runs.
  void complete() => _presence?._complete();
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

  /// The path of the phase that runs. It keeps the case that it began with.
  ProtoPresencePath? _path;
  late final Ticker _ticker = createTicker((elapsed) {
    if (_moves.advance(elapsed)) _finish();
  });

  /// The target that an action chose. It holds until [ProtoPresence.present] changes.
  bool? _asked;

  bool get _present => _asked ?? widget.present;
  bool get _there =>
      _present || _phase != 'absent' || widget.early && _asked == null;

  @override
  void initState() {
    super.initState();
    widget.controls?._presence = this;
    _commitAfterFrame();
  }

  @override
  void didUpdateWidget(ProtoPresence oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.present == widget.present) return;
    _asked = null;
    _commitAfterFrame();
  }

  void _ask(bool target) {
    setState(() => _asked = target);
    _afterFrame(() => _commit(target));
  }

  void _complete() => _afterFrame(() {
    if (_phase == 'mounting' || _phase == 'unmounting') _finish();
  });

  void _afterFrame(VoidCallback act) => WidgetsBinding.instance
    ..addPostFrameCallback((_) {
      if (mounted) act();
    })
    ..ensureVisualUpdate();

  @override
  void dispose() {
    if (widget.controls?._presence == this) widget.controls?._presence = null;
    _end?.cancel();
    _ticker.dispose();
    _moves.dispose();
    super.dispose();
  }

  void _commitAfterFrame() =>
      WidgetsBinding.instance.addPostFrameCallback((_) => _commit());

  void _commit([bool? to]) {
    final present = to ?? _present;
    if (!mounted || _target == present) return;
    final first = _target == null;
    final passing = _phase == 'mounting' || _phase == 'unmounting';
    // The end of the phase asks again.
    if (passing && widget.interrupt == 'wait') return;
    _target = present;
    _stop();
    final immediate = !first && widget.interrupt == 'immediate';
    if (!_lasts || first && !present || immediate) return _enter(_settled);
    _enter(present ? 'mounting' : 'unmounting');
    final time = widget.milliseconds;
    if (time == null) return _restAfterFrame();
    var lasts = protoTransitionDuration(time);
    if (widget.path case final path?) {
      _path = path;
      if (!path._known ||
          (MediaQuery.maybeDisableAnimationsOf(context) ?? false)) {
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
    if (_target != _present) _commit();
  }

  /// Where the root is on its path, or null for where its style puts it.
  List<double>? get _pathAt => switch (_phase) {
    'mounting' || 'unmounting' => _moves.at,
    'absent' when _lasts => _PathMoves.closed,
    _ => null,
  };

  /// Null for a path that leads nowhere.
  ProtoPresencePath? get _drawnPath {
    final path = _phase == 'absent' ? widget.path : _path;
    return path != null && path._known ? path : null;
  }

  String get _settled => _target! ? 'present' : 'absent';

  /// Springs that a phase moves start in the frame after it.
  void _restAfterFrame() {
    WidgetsBinding.instance
      ..addPostFrameCallback((_) {
        final waits = widget.interrupt == 'wait';
        if (mounted && !_moving && (waits || _target == _present)) {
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

/// The channels of a path, in the order opacity, top and translation.
final class _PathMoves extends ChangeNotifier {
  static const closed = [0.0, 0.0, 0.0];
  final _moves = List<_PathMove?>.filled(3, null);
  Duration _lasts = Duration.zero;

  List<double> get at => [for (final move in _moves) move?.at ?? 1];

  /// A change of mind goes back from where a channel is, in the time that it needed to get there.
  void begin(ProtoPresencePath path, Duration lasts, {required bool entering}) {
    _lasts = lasts;
    final to = entering ? 1.0 : 0.0;
    final channels = [path.opacity, path.top, path.translate];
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
    context.findAncestorStateOfType<_EdgePanelState>(),
    Overlay.maybeOf(context)?.context,
  );
}

final class _PresenceMoveBox extends RenderProxyBox {
  _PresenceMoveBox(this._presence, this._edge, this._page);
  final _ProtoPresenceState _presence;
  final _EdgePanelState? _edge;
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
    final path = _presence._drawnPath;
    final at = _presence._pathAt;
    if (path == null || at == null) return Offset.zero;
    double way(
      ProtoPathLength? closed,
      ProtoPathLength? entered,
      double at,
      double box, {
      bool fromEntered = false,
    }) {
      if (closed == null || entered == null) return 0;
      final end = fromEntered ? at - 1 : at;
      final share = closed.share * (1 - at) + entered.share * end;
      return closed.pixels * (1 - at) + entered.pixels * end + share * box;
    }

    // What the layout has moved out already is no part of the way in the same direction.
    double past(double way, double gone) =>
        way * gone > 0 ? way * math.max(0, 1 - gone.abs()) : way;
    final gone = _edge?.outward ?? Offset.zero;
    final (from, to) = (path.translate?.closed, path.translate?.entered);
    final page = _page == null ? size : (_boxOf(_page) ?? this).size;
    return Offset(
      past(way(from?.left, to?.left, at[2], size.width), gone.dx),
      way(
            path.top?.closed,
            path.top?.entered,
            at[1],
            page.height,
            fromEntered: true,
          ) +
          past(way(from?.down, to?.down, at[2], size.height), gone.dy),
    );
  }

  double get _opacity {
    final channel = _presence._drawnPath?.opacity;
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
  bool _registered = false, _wasOpen = false;

  void _sync() {
    final active = ProtoViewVisibility.of(context, listen: true);
    if (active != _registered) {
      _registered = active;
      active ? _Layers.add(this) : _Layers.remove(this);
    }
    final open = active && widget.open;
    if (open && !_wasOpen) _opened = ++_Layers.opened;
    _wasOpen = open;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(ProtoLayer oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  @override
  void dispose() {
    if (_registered) _Layers.remove(this);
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

  bool _focused(Element focus) => _holds(_areas, focus);

  @override
  Widget build(BuildContext context) => widget.child;
}

bool _holds(Iterable<BuildContext> areas, Element focus) => areas.any((area) {
  if (identical(area, focus)) return true;
  var inside = false;
  focus.visitAncestorElements((element) => !(inside = element == area));
  return inside;
});

/// Tells when the focus goes to a control that is neither below it nor in the parts in [regions].
/// It is no layer: a press or a key closes nothing.
final class ProtoFocusOutside extends StatefulWidget {
  const ProtoFocusOutside({
    super.key,
    this.regions,
    required this.onFocusOutside,
    required this.child,
  });

  final List<BuildContext> Function()? regions;
  final VoidCallback onFocusOutside;
  final Widget child;

  @override
  State<ProtoFocusOutside> createState() => _ProtoFocusOutsideState();
}

final class _ProtoFocusOutsideState extends State<ProtoFocusOutside> {
  FocusNode? _focus = FocusManager.instance.primaryFocus;

  bool _listening = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final active = ProtoViewVisibility.of(context, listen: true);
    if (active == _listening) return;
    _listening = active;
    _focus = FocusManager.instance.primaryFocus;
    if (active) {
      FocusManager.instance.addListener(_moved);
    } else {
      FocusManager.instance.removeListener(_moved);
    }
  }

  @override
  void dispose() {
    if (_listening) FocusManager.instance.removeListener(_moved);
    super.dispose();
  }

  void _moved() {
    final focus = FocusManager.instance.primaryFocus;
    if (identical(focus, _focus)) return;
    _focus = focus;
    // A scope holds the focus when no control has it.
    if (focus == null || focus is FocusScopeNode) return;
    final at = focus.context;
    if (at is Element && !_holds([context, ...?widget.regions?.call()], at)) {
      widget.onFocusOutside();
    }
  }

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

  void _sync() {
    final visible = ProtoViewVisibility.of(context, listen: true);
    final active = widget.open && visible;
    if (active == _open.contains(this)) return;
    active ? _enter() : _leave();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(ProtoLayerFocus oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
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
    final opened = _opened;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _open.contains(this) && _opened == opened) {
        _take(first: widget.entry == 'first');
      }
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
    // What this frame withdraws gives its focus up first. Reopening supersedes it.
    final opened = _opened;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_open.contains(this) || _opened != opened) return;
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

/// Hears the ways to ask for a context menu: a right press, a long press of a finger or a pen, and
/// the menu key or Shift+F10 while the focus is inside. One inside another is asked first. The outer
/// one hears a press or a key that the inner one does not take, but no long press, as on the Web.
class ProtoContextMenuInput extends StatefulWidget {
  const ProtoContextMenuInput({
    super.key,
    this.disabled = false,
    required this.onIntent,
    required this.child,
  });

  final bool disabled;

  /// Where the menu is asked for, in the coordinates of the page. The keys ask at the lower left
  /// corner of the part. The answer says whether the menu takes the request.
  final bool Function(String origin, double x, double y) onIntent;
  final Widget child;

  @override
  State<ProtoContextMenuInput> createState() => _ProtoContextMenuInputState();
}

class _ProtoContextMenuInputState extends State<ProtoContextMenuInput> {
  /// The press that a menu has taken.
  static int? _taken;

  bool _ask(String origin, [Offset? at]) {
    if (!mounted || widget.disabled) return false;
    final box = context.findRenderObject()! as RenderBox;
    final point = at ?? box.localToGlobal(box.size.bottomLeft(Offset.zero));
    return widget.onIntent(origin, point.dx, point.dy);
  }

  void _pressed(PointerDownEvent event) {
    if (event.buttons != kSecondaryButton || _taken == event.pointer) return;
    if (_ask('pointer', event.position)) _taken = event.pointer;
  }

  KeyEventResult _key(FocusNode _, KeyEvent event) {
    final asks =
        event.logicalKey == LogicalKeyboardKey.contextMenu ||
        event.logicalKey == LogicalKeyboardKey.f10 &&
            HardwareKeyboard.instance.isShiftPressed;
    return event is KeyDownEvent && asks && _ask('keyboard')
        ? KeyEventResult.handled
        : KeyEventResult.ignored;
  }

  @override
  Widget build(BuildContext context) => Semantics(
    onLongPress: widget.disabled ? null : () => _ask('keyboard'),
    child: Focus(
      canRequestFocus: false,
      skipTraversal: true,
      includeSemantics: false,
      onKeyEvent: _key,
      child: Listener(
        onPointerDown: _pressed,
        child: RawGestureDetector(
          excludeFromSemantics: true,
          gestures: {
            if (!widget.disabled)
              LongPressGestureRecognizer:
                  GestureRecognizerFactoryWithHandlers<
                    LongPressGestureRecognizer
                  >(
                    () => LongPressGestureRecognizer(
                      // The Web host waits as long.
                      duration: const Duration(milliseconds: 600),
                      supportedDevices: const {
                        PointerDeviceKind.touch,
                        PointerDeviceKind.stylus,
                      },
                    ),
                    (recognizer) =>
                        recognizer.onLongPressStart = (press) =>
                            _ask('long-press', press.globalPosition),
                  ),
          },
          child: widget.child,
        ),
      ),
    ),
  );
}

/// Requests to line up a part of the surface with a part of its anchor. A surface stands only
/// beside its anchor here, so each request is answered once the action that made it is over.
final class ProtoTargetAlignment {
  int _latest = 0;

  /// A later request, or a withdrawal, takes the place of one without an answer so far.
  void ask(void Function() unavailable) {
    final own = ++_latest;
    scheduleMicrotask(() {
      if (own == _latest) unavailable();
    });
  }

  void withdraw() => _latest++;
}
