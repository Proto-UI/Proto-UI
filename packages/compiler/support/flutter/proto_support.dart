/// Minimal Flutter runtime for Proto-UI widgets.
library;

import 'dart:ui' show Brightness, PointerDeviceKind;

import 'package:flutter/rendering.dart';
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
