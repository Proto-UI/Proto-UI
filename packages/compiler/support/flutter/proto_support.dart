/// Minimal Flutter runtime for Proto-UI widgets.
library;

import 'dart:ui' show Brightness, PointerDeviceKind;

import 'package:flutter/gestures.dart' show TapUpDetails;
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart' show HardwareKeyboard;
import 'package:flutter/widgets.dart';

export 'proto_async.dart';

/// Observe the native render attachment, independently of the retained State.
/// Coalesce same-frame moves; hiding an attached subtree does not end its epoch.
final class ProtoViewEpoch extends SingleChildRenderObjectWidget {
  const ProtoViewEpoch({
    super.key,
    required this.onMounted,
    required this.onUnmounted,
    this.onDetached,
    required super.child,
  });
  final VoidCallback onMounted;
  final VoidCallback onUnmounted;
  final VoidCallback? onDetached;

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _ProtoViewEpochRenderBox(onMounted, onUnmounted, onDetached);

  @override
  void updateRenderObject(
    BuildContext context,
    covariant RenderObject renderObject,
  ) {
    final epoch = renderObject as _ProtoViewEpochRenderBox;
    epoch.onMounted = onMounted;
    epoch.onUnmounted = onUnmounted;
    epoch.onDetached = onDetached;
  }
}

final class _ProtoViewEpochRenderBox extends RenderProxyBox {
  _ProtoViewEpochRenderBox(this.onMounted, this.onUnmounted, this.onDetached);
  VoidCallback onMounted;
  VoidCallback onUnmounted;
  VoidCallback? onDetached;
  int _revision = 0;

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _revision++;
    onMounted();
  }

  @override
  void detach() {
    super.detach();
    onDetached?.call();
    final revision = ++_revision;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!attached && revision == _revision) onUnmounted();
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }
}

bool sameTokens(List<String>? a, List<String>? b) {
  if (identical(a, b)) return true;
  if (a == null || b == null || a.length != b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] != b[i]) return false;
  return true;
}

bool sameNumber(double a, double b) =>
    (a.isNaN && b.isNaN) ||
    (a == 0.0 && b == 0.0 ? a.isNegative == b.isNegative : a == b);

bool sameOptNumber(double? a, double? b) =>
    a == null ? b == null : (b != null && sameNumber(a, b));

bool sameValue(Object? a, Object? b) => a == b;

bool protoStepInvalid(double value, double base, double step) {
  final nearest = ((value - base) / step).roundToDouble();
  final aligned = base + nearest * step;
  final tolA = 1e-9 * step.abs();
  final maxVb = value.abs() > base.abs() ? value.abs() : base.abs();
  final scale = maxVb > 1.0 ? maxVb : 1.0;
  final tolB = 1e-12 * scale;
  final tol = tolA > tolB ? tolA : tolB;
  return (value - aligned).abs() > tol;
}

typedef ProtoContextSource<T> = ({T snapshot, T Function() read});

final class MissingProviderError extends Error {
  MissingProviderError(this.key, this.origin);
  final ProtoContextKey<Object?, Object?> key;
  final String origin;
  String get code => 'missing-provider';
  String get debugName => key.debugName;
  @override
  String toString() => '$origin: missing Context "${key.debugName}".';
}

final class ProtoContextController<K, T> extends ChangeNotifier {
  ProtoContextController._(this.key, this._v);
  final ProtoContextKey<K, T> key;
  T _v;
  T get value => _v;
  void publish(T next) {
    if (!key.same(_v, next)) {
      _v = next;
      notifyListeners();
    }
  }
}

final class ProtoContextKey<K, T> {
  const ProtoContextKey(this.debugName, this.same);
  final String debugName;
  final bool Function(T a, T b) same;
  ProtoContextController<K, T> createProvider(T v) =>
      ProtoContextController<K, T>._(this, v);
  Widget provide({
    Key? key,
    required ProtoContextController<K, T> provider,
    required Widget child,
  }) => ListenableBuilder(
    key: key,
    listenable: provider,
    child: child,
    builder: (_, c) => provideValue(
      sourceToken: provider,
      value: provider.value,
      read: () => provider.value,
      child: c!,
    ),
  );
  Widget provideValue({
    Key? key,
    Object? sourceToken,
    required T value,
    T Function()? read,
    required Widget child,
  }) => ProtoContextProvider<K, T>(
    this,
    sourceToken,
    value,
    read ?? () => value,
    key: key,
    child: child,
  );
  ProtoContextSource<T> _of(ProtoContextProvider<K, T>? p, String o) =>
      (p ?? (throw MissingProviderError(this, o))).source;
  ProtoContextSource<T> readOnce(BuildContext c, String o) =>
      _of(c.getInheritedWidgetOfExactType<ProtoContextProvider<K, T>>(), o);
  ProtoContextSource<T> depend(BuildContext c, String o) => _of(
    c.dependOnInheritedWidgetOfExactType<ProtoContextProvider<K, T>>(),
    o,
  );
  ProtoContextSource<T>? tryReadOnce(BuildContext c) =>
      c.getInheritedWidgetOfExactType<ProtoContextProvider<K, T>>()?.source;
  ProtoContextSource<T>? tryDepend(BuildContext c) =>
      c.dependOnInheritedWidgetOfExactType<ProtoContextProvider<K, T>>()?.source;
}

final class ProtoContextProvider<K, T> extends InheritedWidget {
  const ProtoContextProvider(
    this.spec,
    this.token,
    this.snapshot,
    this.read, {
    super.key,
    required super.child,
  });
  final ProtoContextKey<K, T> spec;
  final Object? token;
  final T snapshot;
  final T Function() read;
  ProtoContextSource<T> get source => (snapshot: snapshot, read: read);
  @override
  bool updateShouldNotify(ProtoContextProvider<K, T> old) =>
      !identical(old.token, token) || !spec.same(old.snapshot, snapshot);
}

class TokenTheme extends InheritedWidget {
  const TokenTheme({super.key, required this.style, required super.child});
  final Widget Function(List<String> tokens, Widget child) style;
  static TokenTheme? maybeOf(BuildContext c) =>
      c.dependOnInheritedWidgetOfExactType<TokenTheme>();
  @override
  bool updateShouldNotify(TokenTheme old) => style != old.style;
}

class TokenStyle extends StatelessWidget {
  const TokenStyle({super.key, required this.tokens, required this.child});
  final List<String> tokens;
  final Widget child;
  @override
  Widget build(BuildContext c) =>
      TokenTheme.maybeOf(c)?.style(tokens, child) ?? child;
}

BoxFit protoBoxFit(String fit) => switch (fit) {
  'cover' => BoxFit.cover,
  'fill' => BoxFit.fill,
  'none' => BoxFit.none,
  'scale-down' => BoxFit.scaleDown,
  _ => BoxFit.contain,
};

String protoPreference(BuildContext context, String key) {
  final media = MediaQuery.maybeOf(context);
  if (media == null) return 'unknown';
  return switch (key) {
    'preference.reducedMotion' =>
      media.disableAnimations ? 'reduce' : 'no-preference',
    'preference.contrast' => media.highContrast ? 'more' : 'no-preference',
    'preference.colorScheme' =>
      media.platformBrightness == Brightness.dark ? 'dark' : 'light',
    _ => 'unknown',
  };
}

String protoPointerType(PointerDeviceKind kind) => switch (kind) {
  PointerDeviceKind.mouse => 'mouse',
  PointerDeviceKind.touch => 'touch',
  PointerDeviceKind.stylus || PointerDeviceKind.invertedStylus => 'pen',
  _ => 'unknown',
};

Duration protoTransitionDuration(double milliseconds) {
  final microseconds = milliseconds * 1000;
  if (!microseconds.isFinite ||
      microseconds < 0 ||
      microseconds >= 9223372036854775808.0) {
    return Duration.zero;
  }
  return Duration(microseconds: microseconds.ceil());
}

/// Retains the native subtree until an exit completes. Invalid durations settle
/// in the accepting widget update, including an already-running transition.
class ProtoPresenceTransition extends StatefulWidget {
  const ProtoPresenceTransition({
    super.key,
    required this.present,
    required this.milliseconds,
    required this.child,
  });

  final bool present;
  final double milliseconds;
  final Widget child;

  @override
  State<ProtoPresenceTransition> createState() =>
      _ProtoPresenceTransitionState();
}

class _ProtoPresenceTransitionState extends State<ProtoPresenceTransition>
    with SingleTickerProviderStateMixin {
  late final AnimationController _animation = AnimationController(
    vsync: this,
    value: widget.present ? 1 : 0,
    duration: protoTransitionDuration(widget.milliseconds),
  );

  @override
  void didUpdateWidget(ProtoPresenceTransition oldWidget) {
    super.didUpdateWidget(oldWidget);
    final duration = protoTransitionDuration(widget.milliseconds);
    final durationChanged = duration != _animation.duration;
    _animation.duration = duration;
    if (duration == Duration.zero) {
      _animation.value = widget.present ? 1 : 0;
    } else if (oldWidget.present != widget.present ||
        (durationChanged && _animation.isAnimating)) {
      if (widget.present) {
        _animation.forward();
      } else {
        _animation.reverse();
      }
    }
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _animation,
    child: widget.child,
    builder: (_, child) => !widget.present && _animation.value == 0
        ? const SizedBox.shrink()
        : Opacity(opacity: _animation.value, child: child),
  );

  @override
  void dispose() {
    _animation.dispose();
    super.dispose();
  }
}

void syncOverlayPortal(State owner, OverlayPortalController ctrl, bool open) {
  WidgetsBinding.instance.addPostFrameCallback((_) {
    if (owner.mounted && open != ctrl.isShowing) ctrl.toggle();
  });
}

/// Associations that a consumer supplies to one instance, apart from its inputs.
final class InstanceAssociations {
  const InstanceAssociations({this.controlLabel});
  final ControlLabelRef? controlLabel;
}

/// Associates one label with one target in the same view. Only render objects
/// that are attached take part, so a move or a disposal needs no release call.
final class ControlLabelRef {
  final Set<_RenderControlLabel> _labels = {};
  final Set<_RenderControlTarget> _targets = {};

  /// Each side has to be the only one: a second label or target is ambiguous,
  /// so neither gets an effect.
  (_RenderControlLabel, _RenderControlTarget)? get _pair {
    if (_labels.length != 1 || _targets.length != 1) return null;
    final label = _labels.single;
    final target = _targets.single;
    return label.owner == target.owner ? (label, target) : null;
  }

  /// Runs the target's own activation for a tap on the label. An assistive
  /// technology's tap has no pointer, and its key chord is not a modifier.
  void activate(TapUpDetails details) {
    final keys = HardwareKeyboard.instance;
    if (details.kind != PointerDeviceKind.unknown &&
        (keys.isAltPressed ||
            keys.isControlPressed ||
            keys.isMetaPressed ||
            keys.isShiftPressed)) {
      return;
    }
    _pair?.$2.onActivate?.call();
  }

  void _changed() {
    for (final target in _targets) target.markNeedsSemanticsUpdate();
  }
}

final class ProtoControlLabel extends SingleChildRenderObjectWidget {
  const ProtoControlLabel({
    super.key,
    required this.controlLabel,
    required this.naming,
    this.authoredName = '',
    required this.text,
    required super.child,
  });
  final ControlLabelRef? controlLabel;
  final bool naming;
  final String authoredName;
  final String text;

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderControlLabel(controlLabel, _name);

  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) {
    (renderObject as _RenderControlLabel)
      ..reference = controlLabel
      ..name = _name;
  }

  String get _name => !naming ? '' : (authoredName.isEmpty ? text : authoredName);
}

final class _RenderControlLabel extends RenderProxyBox {
  _RenderControlLabel(this._reference, this._name);
  ControlLabelRef? _reference;
  String _name;

  set reference(ControlLabelRef? next) {
    if (identical(_reference, next)) return;
    if (attached) _leave();
    _reference = next;
    if (attached) _join();
  }

  set name(String next) {
    if (_name == next) return;
    _name = next;
    if (attached) _reference?._changed();
  }

  void _join() => _reference?.._labels.add(this).._changed();
  void _leave() => _reference?.._labels.remove(this).._changed();

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _join();
  }

  @override
  void detach() {
    _leave();
    super.detach();
  }
}

/// Presents the control's content. Flutter has no labelled-by relation, so the
/// label's current text becomes the control's own semantic label.
final class ProtoControlTarget extends SingleChildRenderObjectWidget {
  const ProtoControlTarget({
    super.key,
    required this.controlLabel,
    this.authoredName = '',
    this.replacesContent = false,
    this.onActivate,
    required super.child,
  });
  final ControlLabelRef? controlLabel;
  final String authoredName;
  final bool replacesContent;
  final VoidCallback? onActivate;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderControlTarget(
    controlLabel,
    authoredName.isNotEmpty,
    replacesContent,
    onActivate,
    Directionality.maybeOf(context) ?? TextDirection.ltr,
  );

  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) {
    (renderObject as _RenderControlTarget)
      ..reference = controlLabel
      ..hasAuthoredName = authoredName.isNotEmpty
      ..replacesContent = replacesContent
      ..onActivate = onActivate
      ..direction = Directionality.maybeOf(context) ?? TextDirection.ltr;
  }
}

final class _RenderControlTarget extends RenderProxyBox {
  _RenderControlTarget(
    this._reference,
    this._hasAuthoredName,
    this.replacesContent,
    this.onActivate,
    this._direction,
  );
  ControlLabelRef? _reference;
  bool _hasAuthoredName;
  bool replacesContent;
  VoidCallback? onActivate;
  TextDirection _direction;

  set reference(ControlLabelRef? next) {
    if (identical(_reference, next)) return;
    if (attached) _leave();
    _reference = next;
    if (attached) _join();
    markNeedsSemanticsUpdate();
  }

  set hasAuthoredName(bool next) {
    if (_hasAuthoredName == next) return;
    _hasAuthoredName = next;
    markNeedsSemanticsUpdate();
  }

  set direction(TextDirection next) {
    if (_direction == next) return;
    _direction = next;
    markNeedsSemanticsUpdate();
  }

  void _join() => _reference?.._targets.add(this).._changed();
  void _leave() => _reference?.._targets.remove(this).._changed();

  /// An authored name keeps precedence. Naming never depends on availability.
  String get _name => _hasAuthoredName ? '' : (_reference?._pair?.$1._name ?? '');

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _join();
  }

  @override
  void detach() {
    _leave();
    super.detach();
  }

  @override
  void describeSemanticsConfiguration(SemanticsConfiguration config) {
    super.describeSemanticsConfiguration(config);
    final name = _name;
    if (name.isEmpty) return;
    config
      ..label = name
      ..textDirection = _direction;
  }

  @override
  void visitChildrenForSemantics(RenderObjectVisitor visitor) {
    if (!replacesContent || _name.isEmpty) {
      super.visitChildrenForSemantics(visitor);
    }
  }
}
