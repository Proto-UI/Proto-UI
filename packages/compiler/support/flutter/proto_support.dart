/// Minimal Flutter runtime for Proto-UI widgets.
library;

import 'dart:async';
import 'dart:ui' show PointerDeviceKind;
import 'package:flutter/widgets.dart';

final class ProtoActionFailure implements Exception {
  const ProtoActionFailure(this.reason);
  final String reason;
  @override String toString() => 'ProtoActionFailure: $reason';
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

Future<double?> protoDelay(double ms) async {
  if (ms.isNaN || ms.isInfinite || ms < 0) return null;
  final t0 = DateTime.now().microsecondsSinceEpoch;
  await Future<void>.delayed(Duration(microseconds: (ms * 1000).round()));
  return (DateTime.now().microsecondsSinceEpoch - t0) / 1000.0;
}

typedef ProtoContextSource<T> = ({T snapshot, T Function() read});

final class MissingProviderError extends Error {
  MissingProviderError(this.key, this.origin);
  final ProtoContextKey<Object?, Object?> key;
  final String origin;
  String get code => 'missing-provider';
  String get debugName => key.debugName;
  @override String toString() => '$origin: missing Context "${key.debugName}".';
}

final class ProtoContextController<K, T> extends ChangeNotifier {
  ProtoContextController._(this.key, this._v);
  final ProtoContextKey<K, T> key;
  T _v;
  T get value => _v;
  void publish(T next) { if (!key.same(_v, next)) { _v = next; notifyListeners(); } }
}

final class ProtoContextKey<K, T> {
  const ProtoContextKey(this.debugName, this.same);
  final String debugName;
  final bool Function(T a, T b) same;
  ProtoContextController<K, T> createProvider(T v) => ProtoContextController<K, T>._(this, v);
  Widget provide({Key? key, required ProtoContextController<K, T> provider, required Widget child}) => ListenableBuilder(
    key: key, listenable: provider, child: child,
    builder: (_, c) => provideValue(sourceToken: provider, value: provider.value, read: () => provider.value, child: c!),
  );
  Widget provideValue({Key? key, Object? sourceToken, required T value, T Function()? read, required Widget child}) =>
      ProtoContextProvider<K, T>(this, sourceToken, value, read ?? () => value, key: key, child: child);
  ProtoContextSource<T> _of(ProtoContextProvider<K, T>? p, String o) => (p ?? (throw MissingProviderError(this, o))).source;
  ProtoContextSource<T> readOnce(BuildContext c, String o) => _of(c.getInheritedWidgetOfExactType<ProtoContextProvider<K, T>>(), o);
  ProtoContextSource<T> depend(BuildContext c, String o) => _of(c.dependOnInheritedWidgetOfExactType<ProtoContextProvider<K, T>>(), o);
}

final class ProtoContextProvider<K, T> extends InheritedWidget {
  const ProtoContextProvider(this.spec, this.token, this.snapshot, this.read, {super.key, required super.child});
  final ProtoContextKey<K, T> spec;
  final Object? token;
  final T snapshot;
  final T Function() read;
  ProtoContextSource<T> get source => (snapshot: snapshot, read: read);
  @override bool updateShouldNotify(ProtoContextProvider<K, T> old) => !identical(old.token, token) || !spec.same(old.snapshot, snapshot);
}

enum TaskPolicy { latest, parallel, serial }
typedef ProtoTaskFn = Future<void> Function(int gen);

final class OwnedTaskGroup {
  OwnedTaskGroup(this.owner, this.policy);
  final State owner;
  final TaskPolicy policy;
  final List<(int, ProtoTaskFn)> _q = [];
  int _g = 0;
  bool _busy = false, _dead = false;
  bool isLive(int g) => !_dead && g == _g && owner.mounted;
  void start(ProtoTaskFn fn) {
    if (_dead || !owner.mounted) return;
    if (policy == TaskPolicy.latest) cancel();
    if (policy != TaskPolicy.serial) { unawaited(_run(_g, fn)); return; }
    _q.add((_g, fn));
    if (!_busy) _drain();
  }
  void _drain() {
    while (!_busy && _q.isNotEmpty) {
      final (g, fn) = _q.removeAt(0);
      if (!isLive(g)) continue;
      _busy = true;
      unawaited(_run(g, fn).whenComplete(() { if (g == _g) { _busy = false; _drain(); } }));
    }
  }
  Future<void> _run(int g, ProtoTaskFn fn) async {
    try { if (isLive(g)) await fn(g); } catch (e, s) {
      if (isLive(g)) FlutterError.reportError(FlutterErrorDetails(exception: e, stack: s, library: 'proto_ui'));
    }
  }
  void cancel() { _g++; _busy = false; _q.clear(); }
  void dispose() { _dead = true; cancel(); }
}

class TokenTheme extends InheritedWidget {
  const TokenTheme({super.key, required this.style, required super.child});
  final Widget Function(List<String> tokens, Widget child) style;
  static TokenTheme? maybeOf(BuildContext c) => c.dependOnInheritedWidgetOfExactType<TokenTheme>();
  @override bool updateShouldNotify(TokenTheme old) => style != old.style;
}

class TokenStyle extends StatelessWidget {
  const TokenStyle({super.key, required this.tokens, required this.child});
  final List<String> tokens;
  final Widget child;
  @override Widget build(BuildContext c) => TokenTheme.maybeOf(c)?.style(tokens, child) ?? child;
}

BoxFit protoBoxFit(String fit) => switch (fit) {
  'cover' => BoxFit.cover,
  'fill' => BoxFit.fill,
  'none' => BoxFit.none,
  'scale-down' => BoxFit.scaleDown,
  _ => BoxFit.contain,
};

String protoPreference(BuildContext context, String key) => switch (key) {
  'preference.reducedMotion' =>
    MediaQuery.disableAnimationsOf(context) ? 'reduce' : 'no-preference',
  'preference.contrast' =>
    MediaQuery.highContrastOf(context) ? 'more' : 'no-preference',
  _ => 'no-preference',
};

String protoPointerType(PointerDeviceKind kind) => switch (kind) {
  PointerDeviceKind.mouse => 'mouse',
  PointerDeviceKind.touch => 'touch',
  PointerDeviceKind.stylus || PointerDeviceKind.invertedStylus => 'pen',
  _ => 'unknown',
};

void syncOverlayPortal(State owner, OverlayPortalController ctrl, bool open) {
  WidgetsBinding.instance.addPostFrameCallback((_) {
    if (owner.mounted && open != ctrl.isShowing) ctrl.toggle();
  });
}
