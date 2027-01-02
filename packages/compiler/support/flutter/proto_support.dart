/// Minimal Flutter runtime for Proto-UI widgets.
library;

import 'dart:async' show Timer, scheduleMicrotask;
import 'dart:math' as math;
import 'dart:ui' as ui show Gradient;
import 'dart:ui' show Brightness, PointerDeviceKind;

import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform, listEquals, setEquals;
import 'package:flutter/gestures.dart'
    show
        PointerCancelEvent,
        PointerDownEvent,
        PointerMoveEvent,
        PointerUpEvent,
        PointerEvent,
        kDoubleTapSlop,
        kDoubleTapTimeout,
        kPrecisePointerPanSlop,
        kPrimaryButton,
        kTouchSlop;
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart' show Ticker;
import 'package:flutter/services.dart'
    show
        AutofillHints,
        HardwareKeyboard,
        KeyDownEvent,
        KeyEvent,
        KeyRepeatEvent,
        KeyUpEvent,
        LogicalKeyboardKey,
        TextInputAction,
        TextInputType,
        kWebLocationMap,
        kWebToLogicalKey,
        kWebToPhysicalKey;
import 'package:flutter/widgets.dart';

import 'proto_async.dart';

export 'proto_async.dart';

/// Observe the native render attachment, independently of the retained State.
/// Coalesce same-frame moves; hiding an attached subtree does not end its epoch.
final class ProtoViewEpoch extends SingleChildRenderObjectWidget {
  const ProtoViewEpoch({
    super.key,
    required this.onMounted,
    this.onCommitted,
    this.onUpdated,
    required this.onUnmounted,
    this.onDetached,
    required super.child,
  });
  final VoidCallback onMounted;
  final VoidCallback? onCommitted;

  /// Runs after each later frame for which the part was built again.
  final VoidCallback? onUpdated;
  final VoidCallback onUnmounted;
  final VoidCallback? onDetached;

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _ProtoViewEpochRenderBox(onMounted, onUnmounted, onDetached, onCommitted);

  @override
  void updateRenderObject(
    BuildContext context,
    covariant RenderObject renderObject,
  ) {
    final epoch = renderObject as _ProtoViewEpochRenderBox;
    epoch.onMounted = onMounted;
    epoch.onCommitted = onCommitted;
    if (onUpdated case final updated?) epoch._update(updated);
    epoch.onUnmounted = onUnmounted;
    epoch.onDetached = onDetached;
  }
}

final class _ProtoViewEpochRenderBox extends RenderProxyBox {
  _ProtoViewEpochRenderBox(
    this.onMounted,
    this.onUnmounted,
    this.onDetached,
    this.onCommitted,
  );
  VoidCallback? onCommitted, _updated;
  bool _committed = false;
  VoidCallback onMounted;
  VoidCallback onUnmounted;
  VoidCallback? onDetached;
  int _revision = 0;

  void _update(VoidCallback updated) {
    final waits = _updated != null;
    _updated = updated;
    if (waits) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final updated = _updated!;
      _updated = null;
      if (attached) updated();
    });
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    final revision = ++_revision;
    onMounted();
    if (onCommitted == null || _committed) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!attached || _committed || revision != _revision) return;
      _committed = true;
      onCommitted?.call();
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  @override
  void detach() {
    super.detach();
    onDetached?.call();
    final revision = ++_revision;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!attached && revision == _revision) {
        _committed = false;
        onUnmounted();
      }
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }
}

/// Run one cleanup step, retaining a failure so later steps still run.
void protoCleanup(void Function() body, List<FlutterErrorDetails> errors) {
  try {
    body();
  } catch (error, stack) {
    errors.add(
      FlutterErrorDetails(exception: error, stack: stack, library: 'proto_ui'),
    );
  }
}

void protoReportErrors(List<FlutterErrorDetails> errors) {
  for (final error in errors) {
    FlutterError.reportError(error);
  }
}

bool sameTokens<T>(List<T>? a, List<T>? b) {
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

/// Whether two values of a form are equal: null, a text, a number, a boolean or a list.
bool protoEqualPlain(Object? a, Object? b) => a is List && b is List
    ? a.isEmpty && b.isEmpty ||
          a is List<double> == b is List<double> &&
              a.length == b.length &&
              !a.indexed.any((item) => item.$2 != b[item.$1])
    : a == b;

/// Whether a value of a form stays what it was. Here NaN is NaN, and zero is not negative zero.
bool samePlain(Object? a, Object? b) {
  if (a is double && b is double) return sameNumber(a, b);
  if (a is List<double> && b is List<double>) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++)
      if (!sameNumber(a[i], b[i])) return false;
    return true;
  }
  return protoEqualPlain(a, b);
}

/// A value of a form as an application gives it: a list is copied, a whole number is a double.
Object? protoPlain(Object? value) => switch (value) {
  null || String() || bool() => value,
  num() => value.toDouble(),
  List<String>() => List<String>.unmodifiable(value),
  List<num>() => List<double>.unmodifiable(
    value.map((item) => item.toDouble()),
  ),
  _ => throw ArgumentError.value(
    value,
    'value',
    'not null, a text, a number, a boolean or a list of texts or numbers',
  ),
};

// `-0.0 == 0.0`, so both must hash alike.
int protoPlainHash(Object? value) => value is List
    ? Object.hashAll(value.map((item) => item == 0 ? 0 : item))
    : (value == 0 ? 0 : value).hashCode;

/// Whether a value of a form says that nothing was given.
bool protoIsEmptyPlain(Object? value) =>
    value == null ||
    value == false ||
    value == '' ||
    (value is List && value.isEmpty);

/// The length of a text, and -1 of any other value of a form.
double protoPlainTextLength(Object? value) =>
    value is String ? value.length.toDouble() : -1;

List<T> protoListCopy<T>(List<T> values) => List<T>.of(values);

List<T> protoListUnique<T>(List<T> values) {
  final out = <T>[];
  for (final value in values) {
    if (!out.contains(value)) out.add(value);
  }
  return out;
}

List<T> protoListWithout<T>(List<T> values, T item) =>
    values.where((value) => value != item).toList();

List<T> protoPartsWhereIn<T>(
  List<T> parts,
  List<String> values,
  String Function(T) read,
) {
  final wanted = values.toSet();
  return parts.where((part) => wanted.contains(read(part))).toList();
}

List<T> protoListAppend<T>(List<T> values, T item) => [...values, item];

List<T> protoListConcat<T>(List<T> left, List<T> right) => [...left, ...right];

List<T> protoListRetain<T>(List<T> values, List<T> allowed) {
  final keep = allowed.toSet();
  return values.where((value) => keep.contains(value)).toList();
}

List<T> protoListWithoutAll<T>(List<T> values, List<T> blocked) {
  final drop = blocked.toSet();
  return values.where((value) => !drop.contains(value)).toList();
}

/// A hierarchy as two lists: `parents[i]` is the parent of `keys[i]`, or '' at the top level.
String _parentAt(List<String> parents, int index) =>
    index < parents.length ? parents[index] : '';

List<String> protoListChildren(
  List<String> keys,
  List<String> parents,
  String parent,
) => [
  for (var i = 0; i < keys.length; i++)
    if (_parentAt(parents, i) == parent) keys[i],
];

/// The parent of `key`, then its parent, up to the top level. A cycle ends at its first repeat.
List<String> protoListAncestors(
  List<String> keys,
  List<String> parents,
  String key,
) {
  final found = <String>[];
  var at = keys.indexOf(key);
  while (at >= 0) {
    final parent = _parentAt(parents, at);
    if (parent.isEmpty || found.contains(parent)) break;
    found.add(parent);
    at = keys.indexOf(parent);
  }
  return found;
}

/// Parents before children, only below `expanded` parents. Empty for an invalid hierarchy.
List<String> protoListPreorder(
  List<String> keys,
  List<String> parents,
  List<String> expanded,
) {
  final below = {for (final key in keys) key: <String>[]};
  if (below.length != keys.length || below.containsKey('')) return [];
  final top = <String>[];
  for (var i = 0; i < keys.length; i++) {
    final parent = _parentAt(parents, i);
    final siblings = parent.isEmpty ? top : below[parent];
    if (siblings == null) return [];
    siblings.add(keys[i]);
  }
  final open = expanded.toSet();
  final shown = <String>[];
  var reached = 0;
  final pending = [for (final key in top.reversed) (key, true)];
  while (pending.isNotEmpty) {
    final (key, visible) = pending.removeLast();
    reached++;
    if (visible) shown.add(key);
    for (final child in below[key]!.reversed) {
      pending.add((child, visible && open.contains(key)));
    }
  }
  return reached == keys.length ? shown : [];
}

List<String> protoPartsValues<T>(List<T> parts, String Function(T) read) =>
    parts.map(read).toList();

/// Plain values by the name that each part gives; the later of two parts stays.
Map<String, Object?> protoPartsRecord<T>(
  List<T> parts,
  String Function(T) name,
  Object? Function(T) value,
) => Map.unmodifiable({for (final part in parts) name(part): value(part)});

double protoPartsIndexOfId<T extends Object>(List<T> parts, String id) =>
    id.isEmpty
    ? -1
    : parts.indexWhere((part) => _partIdentity(part) == id).toDouble();

String protoPartId<T extends Object>(T part) => _partIdentity(part);

bool _isWholeNumber(double value) =>
    !value.isNaN && !value.isInfinite && value == value.truncateToDouble();

/// The ordered-part index `delta` away from [fromIndex], matching the JavaScript helper.
double protoPartsStep<T>(
  List<T> parts,
  double fromIndex,
  double delta,
  bool wrap,
) {
  if (!_isWholeNumber(fromIndex) || !_isWholeNumber(delta)) {
    throw RangeError(
      '[Authoring] OrderedParts.step requires integer fromIndex and delta',
    );
  }
  final length = parts.length;
  if (length <= 0) return -1.0;
  if (fromIndex < 0 || fromIndex >= length) {
    return delta >= 0 ? 0.0 : (length - 1).toDouble();
  }
  final from = fromIndex.toInt();
  final step = delta.toInt();
  if (wrap) return ((((from + step) % length) + length) % length).toDouble();
  final next = from + step;
  return (next < 0 ? 0 : (next >= length ? length - 1 : next)).toDouble();
}

List<T> protoListTake<T>(List<T> values, double count) {
  if (count.isNaN || count <= 0) return <T>[];
  if (count.isInfinite) return List<T>.of(values);
  final limit = count.truncate();
  if (limit <= 0) return <T>[];
  return limit >= values.length ? List<T>.of(values) : values.sublist(0, limit);
}

/// Items by position. An index that is not a whole number inside the list names no item.
T protoListAt<T>(List<T> values, double index, T fallback) =>
    index >= 0 && index < values.length && _isWholeNumber(index)
    ? values[index.toInt()]
    : fallback;

List<T> protoListWith<T>(List<T> values, double index, T value) => [
  for (var i = 0; i < values.length; i++) i == index ? value : values[i],
];

List<T> protoListWithoutAt<T>(List<T> values, double index) => [
  for (var i = 0; i < values.length; i++)
    if (i != index) values[i],
];

/// The sum of the first `end` items, added from the first on.
double protoListSum(List<double> values, double end) {
  var sum = 0.0;
  for (var i = 0; i < values.length && i + 1 <= end; i++) {
    sum += values[i];
  }
  return sum;
}

String protoSliceUtf16(String value, double start, double end) {
  int offset(double n) {
    if (n.isNaN || n <= -value.length) return 0;
    if (n >= value.length) return value.length;
    final index = n.truncate();
    return index < 0 ? value.length + index : index;
  }

  final from = offset(start);
  final to = offset(end);
  if (from >= to) return '';
  return value.substring(from, to).replaceAll(_unpairedSurrogate, '\uFFFD');
}

final _unpairedSurrogate = RegExp(r'[\uD800-\uDFFF]', unicode: true);
final _textSpace = RegExp(r'\s');

/// The characters of [value] that stand in [characters], in the order of [value].
String protoKeepText(String value, String characters) {
  final kept = characters.runes.toSet();
  return String.fromCharCodes(value.runes.where(kept.contains));
}

String protoTrimText(String value) {
  var start = 0;
  var end = value.length;
  while (start < end && _textSpace.hasMatch(value[start])) {
    start++;
  }
  while (end > start && _textSpace.hasMatch(value[end - 1])) {
    end--;
  }
  return value.substring(start, end);
}

String protoFormatNumber(double value) {
  if (value.isNaN) return 'NaN';
  if (value.isInfinite) return value.isNegative ? '-Infinity' : 'Infinity';
  if (value == 0.0) return '0';
  final s = value.toString();
  if (s.endsWith('.0')) return s.substring(0, s.length - 2);
  return s.replaceFirst('.0e', 'e');
}

String protoSubstituteStyleVars(String token, List<(String, String)> vars) {
  var out = StringBuffer();
  var rest = token;
  var changed = false;
  while (true) {
    final start = rest.indexOf('var(');
    if (start < 0) {
      out.write(rest);
      break;
    }
    out.write(rest.substring(0, start));
    final after = rest.substring(start + 4);
    final end = after.indexOf(')');
    if (end >= 0) {
      final expression = after.substring(0, end);
      final name = expression.split(',').first.trim();
      String? value;
      for (final entry in vars) {
        if (entry.$1 == name) {
          value = entry.$2;
          break;
        }
      }
      if (value != null) {
        out.write(value);
        rest = after.substring(end + 1);
        changed = true;
        continue;
      }
    }
    out.write('var(');
    rest = after;
  }
  return changed ? out.toString() : token;
}

List<String> protoStyleTokens(
  List<String> tokens,
  List<(String, String)> vars,
) {
  if (vars.isEmpty) return tokens;
  return [
    for (final token in tokens)
      token.contains('var(') ? protoSubstituteStyleVars(token, vars) : token,
  ];
}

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
  ProtoContextSource<T>? tryDepend(BuildContext c) => c
      .dependOnInheritedWidgetOfExactType<ProtoContextProvider<K, T>>()
      ?.source;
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

final Expando<String> _partIds = Expando<String>('proto.partId');
int _partSerial = 0;
String _partIdentity<T extends Object>(T part) =>
    _partIds[part] ??= 'pui-part-${++_partSerial}';

/// In how many families a part is mounted.
final Expando<int> _memberships = Expando<int>('proto.memberships');
bool _isMounted(Object part) => (_memberships[part] ?? 0) > 0;

/// Where a part is in the tree, in each family that it joined.
final Expando<Element> _places = Expando<Element>('proto.places');

/// Runs [ask] on [part] and gives its answer to [self], after the effects of both. It is [invalid]
/// to ask a part that is not mounted, and [cancelled] says that the part left before it answered.
/// A [self] that is no longer mounted gets no answer.
void protoRequest<P extends Object, T>(
  Object self,
  P part,
  ProtoActionDispatch<T> Function(P part) ask, {
  required void Function(T value) ok,
  required void Function() invalid,
  required void Function() cancelled,
}) {
  void answer(void Function() body) {
    if (!_isMounted(self)) return;
    final errors = <FlutterErrorDetails>[];
    protoCleanup(body, errors);
    protoReportErrors(errors);
  }

  if (!_isMounted(self)) return;
  if (!_isMounted(part)) return scheduleMicrotask(() => answer(invalid));
  ask(part).completion.then((outcome) {
    switch (outcome.status) {
      case ProtoActionStatus.completed when _isMounted(part):
        answer(() => ok(outcome.value as T));
      case ProtoActionStatus.completed || ProtoActionStatus.ownerEnded:
        answer(cancelled);
      // The part that was asked has reported its own failure.
      case ProtoActionStatus.failed ||
          ProtoActionStatus.effectFailed ||
          ProtoActionStatus.defect:
    }
  });
}

/// Whether a retained overlay presents its logical descendants in the native view.
final class ProtoViewVisibility extends InheritedWidget {
  const ProtoViewVisibility({
    super.key,
    required this.visible,
    required super.child,
  });
  final bool visible;

  static bool of(BuildContext context, {bool listen = false}) =>
      (listen
          ? context.dependOnInheritedWidgetOfExactType<ProtoViewVisibility>()
          : context.getInheritedWidgetOfExactType<ProtoViewVisibility>())
          ?.visible ??
      true;

  @override
  bool updateShouldNotify(ProtoViewVisibility old) => old.visible != visible;
}

/// The mounted parts that hold one role under one family root.
final class ProtoParts<T extends Object> {
  static int _families = 0;
  final int _id = ++_families;
  final Map<T, ({BuildContext at, String? Function()? key})> _members = {};
  List<T>? _afterFrame;
  Map<String, int>? _keys;

  /// [key] is the accessibility key while the part shows in the semantics tree.
  void join(BuildContext at, T part, {String? Function()? key}) {
    if (!_members.containsKey(part)) {
      _memberships[part] = (_memberships[part] ?? 0) + 1;
    }
    _members[part] = (at: at, key: key);
    _places[part] = at as Element;
  }

  void leave(T part) {
    if (_members.remove(part) != null) {
      _memberships[part] = _memberships[part]! - 1;
    }
  }

  /// The stable identity of a joined [part], or empty when it is not mounted here.
  String idOfSelf(T part) {
    if (!_members.containsKey(part)) return '';
    return _partIdentity(part);
  }

  bool get _building => _members.values.any(
    (member) => (member.at as Element).owner?.debugBuilding ?? false,
  );
  static const _wholeTreeRequired =
      'Related parts were read during a build, before the tree is whole. '
      'Read them from an event, or after the frame.';

  /// The current parts in tree order. The tree has to be whole: a keyed reorder that is still
  /// building has moved the widgets, and not yet the elements.
  List<T> get ordered {
    assert(!_building, _wholeTreeRequired);
    if (_members.length < 2) return _members.keys.toList();
    return _orderedPartValues(
      _members.entries.map(
        (entry) => (at: entry.value.at as Element, value: entry.key),
      ),
    );
  }

  /// The union of two distinct roles of the same family, in the current
  /// Element tree order. Project each nominal role only after the order is
  /// known: combining their separate ordered lists would lose interleaving.
  /// Both roles keep their existing membership; this builds no second owner.
  List<R> orderedTogether<U extends Object, R extends Object>(
    ProtoParts<U> other,
    R Function(T) primary,
    R Function(U) additional,
  ) {
    if (identical(this, other)) {
      throw ArgumentError('Expected distinct anatomy roles.');
    }
    assert(!_building && !other._building, _wholeTreeRequired);
    final Iterable<({Element at, R Function() value})> entries = _members.entries
        .map(
          (entry) => (
            at: entry.value.at as Element,
            value: () => primary(entry.key),
          ),
        )
        .followedBy(
          other._members.entries.map(
            (entry) => (
              at: entry.value.at as Element,
              value: () => additional(entry.key),
            ),
          ),
        );
    if (_members.length + other._members.length < 2) {
      return [for (final entry in entries) entry.value()];
    }
    return [
      for (final project in _orderedPartValues<R Function()>(
        entries,
        distinct: true,
      ))
        project(),
    ];
  }

  /// The parts below [ancestor], a part of any role, in tree order.
  List<T> within(Object ancestor) {
    final above = _places[ancestor];
    bool inside(T part) {
      var found = false;
      _places[part]!.visitAncestorElements(
        (element) => !(found = identical(element, above)),
      );
      return found;
    }

    return ordered.where(inside).toList();
  }

  /// [ordered] for the checks after one frame, which share it.
  List<T> get _checked {
    if (_afterFrame case final parts?) return parts;
    scheduleMicrotask(() => _afterFrame = null);
    return _afterFrame = ordered;
  }

  /// The contexts of the mounted parts of this role, in the order in which they came.
  List<BuildContext> contexts() => [
    for (final member in _members.values) member.at,
  ];

  /// [contexts] in tree order, which is the order of [ordered].
  List<BuildContext> orderedContexts() => [
    for (final part in ordered) _members[part]!.at,
  ];

  /// The semantics identifier of the part with [key].
  String? idOf(String key) => key.isEmpty ? null : 'proto-$_id-$key';

  /// The identifier for a part that controls [key]: none unless exactly one part shows with it.
  String? controlled(String key) => _shown[key] == 1 ? idOf(key) : null;

  /// How many parts show with each key, for the checks after one frame.
  Map<String, int> get _shown {
    if (_keys case final keys?) return keys;
    scheduleMicrotask(() => _keys = null);
    final keys = <String, int>{};
    for (final member in _members.values) {
      if (!ProtoViewVisibility.of(member.at)) continue;
      if (member.key?.call() case final key?) {
        keys[key] = (keys[key] ?? 0) + 1;
      }
    }
    return _keys = keys;
  }
}

/// Order entries by the actual Element tree, not the order of role joins.
List<T> _orderedPartValues<T extends Object>(
  Iterable<({Element at, T value})> members, {
  bool distinct = false,
}) {
  final parts = <Element, T>{};
  // The elements above the parts, each with its children on the way to one.
  final below = <Element, Set<Element>>{};
  late Element top;
  for (final member in members) {
    var child = member.at;
    if (distinct && parts.containsKey(child)) {
      throw StateError('Distinct anatomy parts must have distinct Elements.');
    }
    parts[child] = member.value;
    var joined = false;
    child.visitAncestorElements((element) {
      final known = below[element];
      if (known == null) {
        below[element] = {child};
      } else {
        known.add(child);
      }
      child = element;
      return !(joined = known != null);
    });
    if (!joined) top = child;
  }
  final order = <T>[];
  void visit(Element element) {
    if (parts[element] case final part?) order.add(part);
    final next = below[element];
    if (next == null) return;
    if (next.length == 1) return visit(next.single);
    element.visitChildren((child) {
      if (next.contains(child)) visit(child);
    });
  }

  visit(top);
  return order;
}

/// Provides one root's parts to the components below it.
final class ProtoPartScope<F extends Object> extends InheritedWidget {
  const ProtoPartScope({super.key, required this.parts, required super.child});
  final F parts;
  @override
  bool updateShouldNotify(ProtoPartScope<F> old) =>
      !identical(old.parts, parts);
}

/// One component's membership in the family of the nearest root above it.
final class ProtoPart<F extends Object, T extends Object> {
  ProtoPart(this.part, this.role, {this.key});
  final T part;
  final String? Function()? key;
  final ProtoParts<T> Function(F parts) role;
  F? _parts;

  F? get maybeParts => _parts;
  F get parts => _parts ?? (throw StateError('Missing anatomy root for $T.'));

  /// Joins after a mount or a move, from `didChangeDependencies`.
  void attach(BuildContext context) {
    detach();
    _parts = context
        .dependOnInheritedWidgetOfExactType<ProtoPartScope<F>>()
        ?.parts;
    if (_parts case final parts?) role(parts).join(context, part, key: key);
  }

  void detach() {
    if (_parts case final parts?) role(parts).leave(part);
  }
}

/// Calls [changed] after a frame that added, removed or reordered the parts of
/// one role. A keyed reorder tells no part, so each frame compares the order.
void protoWatchParts<T extends Object>(
  State owner,
  ProtoParts<T>? Function() role,
  void Function(List<T> parts) changed,
) {
  List<T>? seen;
  _afterEachFrame(owner, () {
    final previous = seen;
    final parts = seen = role()?._checked ?? [];
    if (previous != null && !listEquals(previous, parts)) changed(parts);
  });
}

/// Calls [changed] after a frame that changed which controlled parts show, as `aria-controls` on
/// the web follows its target.
void protoWatchControls(
  State owner,
  List<String?> Function() targets,
  void Function(Set<String>? ids) changed,
) {
  Set<String>? seen;
  _afterEachFrame(owner, () {
    final found = targets()
        .whereType<String>()
        .where((id) => id.isNotEmpty)
        .toSet();
    final ids = found.isEmpty ? null : found;
    if (!setEquals(seen, ids)) changed(seen = ids);
  });
}

void _afterEachFrame(State owner, void Function() check) {
  void run(Duration _) {
    if (!owner.mounted) return;
    WidgetsBinding.instance.addPostFrameCallback(run);
    protoFinishFrame();
    check();
  }

  WidgetsBinding.instance.addPostFrameCallback(run);
}

/// The resolved background and shape of a style that glass replaces. The app states [scheme];
/// [contentTokens] carry the layout, spacing and type tokens without the fill or its shadow.
@immutable
class TokenSurface {
  const TokenSurface({
    required this.fill,
    required this.radius,
    required this.scheme,
    required this.contentTokens,
  });

  /// The opaque style fill, used for the fallback and for a `style-fill` tint.
  final Color? fill;
  final double radius;
  final Brightness scheme;
  final List<String> contentTokens;
}

/// Draws the style tokens of generated widgets.
class TokenTheme extends InheritedWidget {
  const TokenTheme({
    super.key,
    required this.style,
    this.surface,
    this.ownedDecoration,
    required super.child,
  }) : animated = null;

  /// Also gives [animated] the timing that the tokens declare. Pass it to an
  /// implicitly animated widget, such as [AnimatedContainer].
  const TokenTheme.animated({
    super.key,
    required this.animated,
    this.surface,
    this.ownedDecoration,
    required super.child,
  }) : style = null;

  final Widget Function(List<String> tokens, Widget child)? style;
  final TokenSurface? Function(List<String> tokens)? surface;

  /// Resolves the native placement of an authored absolute decorative leaf.
  /// The child is styled independently of its owner. Return a Positioned
  /// widget under the generated Stack; the runtime makes its entire child inert.
  final Positioned Function(List<String> tokens, Widget child)? ownedDecoration;
  final Widget Function(
    List<String> tokens,
    TokenTransition transition,
    Widget child,
  )?
  animated;

  static TokenTheme? maybeOf(BuildContext c) =>
      c.dependOnInheritedWidgetOfExactType<TokenTheme>();

  /// What the theme says of the background and the shape of a style, if it can.
  static TokenSurface? surfaceOf(BuildContext c, List<String> tokens) =>
      maybeOf(c)?.surface?.call(tokens);

  @override
  bool updateShouldNotify(TokenTheme old) =>
      style != old.style ||
      animated != old.animated ||
      surface != old.surface ||
      ownedDecoration != old.ownedDecoration;
}

/// The tokens of a part whose fill gives way to glass: those for its place and size, which lie around
/// the glass, and those for its [look]. How a change takes its time belongs to both.
class ProtoPlacedTokens {
  ProtoPlacedTokens(List<String> tokens)
    : place = tokens.where((token) => _placing.hasMatch(token)).toList(),
      look = tokens.where((token) => !_places.hasMatch(token)).toList();
  final List<String> place, look;

  static final _places = RegExp(
    r'^-?(absolute|fixed|relative|sticky|static|inset|top|right|bottom|left|start|end|'
    r'[wh]|size|(min|max)-[wh]|m[xytrblse]?|aspect|basis|grow|shrink|flex-(1|auto|none)|self|z|'
    r'translate)(-|$)',
  );
  static final _placing = RegExp(
    '${_places.pattern}|^(transition|duration|delay|ease)(-|\$)',
  );
}

/// Stable empty paint leaf. The absolute layer uses no space in its owning
/// Stack and neither a theme widget nor its paint may claim focus, semantics
/// or a pointer event from the real control.
class ProtoOwnedDecoration extends StatelessWidget {
  const ProtoOwnedDecoration({super.key, required this.tokens});

  final List<String> tokens;

  @override
  Widget build(BuildContext context) {
    final theme = TokenTheme.maybeOf(context);
    final placed = ProtoPlacedTokens(tokens);
    final child = TokenStyle(
      tokens: placed.look,
      child: const SizedBox.shrink(),
    );
    final resolver = theme?.ownedDecoration;
    if (theme != null && resolver == null) {
      throw FlutterError(
        'TokenTheme.ownedDecoration must resolve the native geometry of an absolute decorative leaf.',
      );
    }
    final position = resolver?.call(placed.place, child) ??
        Positioned.fill(child: child);
    return Positioned(
      key: position.key,
      left: position.left,
      top: position.top,
      right: position.right,
      bottom: position.bottom,
      width: position.width,
      height: position.height,
      child: IgnorePointer(
        child: ExcludeSemantics(child: ExcludeFocus(child: position.child)),
      ),
    );
  }
}

class TokenStyle extends StatelessWidget {
  const TokenStyle({
    super.key,
    required this.tokens,
    this.motionRoot = false,
    required this.child,
  });
  final List<String> tokens;
  final bool motionRoot;
  final Widget child;

  @override
  Widget build(BuildContext c) {
    final theme = TokenTheme.maybeOf(c);
    final animated = theme?.animated;
    final fading =
        motionRoot &&
        (c.dependOnInheritedWidgetOfExactType<_MotionScope>()?.fading ?? false);
    // 固定内容边界，主题样式之外的后代透明度由后代自行管理。
    final content = motionRoot
        ? _MotionContent(fading: fading, child: child)
        : child;
    Widget resolve(List<String> active) => animated == null
        ? theme?.style?.call(active, content) ?? content
        : animated(
            active,
            MediaQuery.maybeDisableAnimationsOf(c) ?? false
                ? TokenTransition.none
                : TokenTransition.of(active),
            content,
          );
    final styled = resolve(tokens);
    if (!fading) return styled;
    final replaced = _replaceRootOpacity(styled, content);
    if (!identical(replaced, styled)) return replaced;
    // 对由其他主题组件解析的透明度，只移除根的透明度 token。
    if (!tokens.any((token) => token.startsWith('opacity-'))) return styled;
    return resolve(
      tokens.where((token) => !token.startsWith('opacity-')).toList(),
    );
  }
}

// 保留原来的装饰、键和子树层级，避免淡入淡出时重新挂载内容。
Widget _replaceRootOpacity(Widget widget, Widget content) {
  if (identical(widget, content)) return widget;
  if (widget is Opacity) {
    return Opacity(
      key: widget.key,
      opacity: 1,
      alwaysIncludeSemantics: widget.alwaysIncludeSemantics,
      child: widget.child,
    );
  }
  if (widget is! SingleChildRenderObjectWidget || widget.child == null)
    return widget;
  final child = widget.child!;
  if (widget is DecoratedBox) {
    final inner = _replaceRootOpacity(child, content);
    if (identical(inner, child)) return widget;
    return DecoratedBox(
      key: widget.key,
      decoration: widget.decoration,
      position: widget.position,
      child: inner,
    );
  }
  if (widget is Padding) {
    final inner = _replaceRootOpacity(child, content);
    if (identical(inner, child)) return widget;
    return Padding(key: widget.key, padding: widget.padding, child: inner);
  }
  return widget;
}

// 自定义组件内部硬编码的透明度无法通过样式 token 接管，明确报告冲突。
final class _MotionContent extends StatelessWidget {
  const _MotionContent({required this.fading, required this.child});
  final bool fading;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (fading) {
      context.visitAncestorElements((element) {
        final ancestor = element.widget;
        if (ancestor is Opacity && ancestor.opacity < 1) {
          throw FlutterError(
            'TokenTheme must expose root opacity as the outer Opacity '
            'or remove it when the opacity token is absent during motion.',
          );
        }
        return ancestor is! TokenStyle;
      });
    }
    return child;
  }
}

/// The transition that style tokens declare. As in CSS, a later token replaces
/// an earlier one. The curve can pass its end and come back.
@immutable
class TokenTransition {
  const TokenTransition(this.duration, this.curve);

  factory TokenTransition.of(List<String> tokens) {
    var moves = false;
    var duration = const Duration(milliseconds: 150);
    Curve curve = _curves['in-out']!;
    for (final token in tokens) {
      if (token == 'transition' || _moves.hasMatch(token)) {
        moves = true;
      } else if (token == 'transition-none') {
        moves = false;
      } else if (_duration.firstMatch(token) case final match?) {
        duration = Duration(milliseconds: int.parse(match[1] ?? match[2]!));
      } else if (token.startsWith('ease-')) {
        curve = _curve(token.substring(5)) ?? curve;
      }
    }
    return moves ? TokenTransition(duration, curve) : none;
  }

  /// The style changes at once.
  static const none = TokenTransition(Duration.zero, Curves.linear);

  final Duration duration;
  final Curve curve;

  static final _moves = RegExp(
    r'^transition-(?:all|colors|opacity|shadow|transform|\[(?!none\]).+\])$',
  );
  static final _duration = RegExp(r'^duration-(?:(\d+)|\[(\d+)ms\])$');
  static const _curves = <String, Curve>{
    'linear': Curves.linear,
    'in': Cubic(0.4, 0, 1, 1),
    'out': Cubic(0, 0, 0.2, 1),
    'in-out': Cubic(0.4, 0, 0.2, 1),
  };

  static Curve? _curve(String name) {
    const open = '[cubic-bezier(';
    if (!name.startsWith(open) || !name.endsWith(')]')) return _curves[name];
    final points = name
        .substring(open.length, name.length - 2)
        .split(',')
        .map((part) => double.tryParse(part.trim()))
        .nonNulls
        .toList();
    return points.length == 4
        ? Cubic(points[0], points[1], points[2], points[3])
        : null;
  }
}

/// A network image that reports its request: `idle` without a usable source, then `loading`, then
/// `loaded` or `error`. A decorative image has no alternative text and any other needs one.
final class ProtoImage extends StatefulWidget {
  const ProtoImage({
    super.key,
    required this.src,
    this.alt = '',
    this.decorative = false,
    this.fit = 'contain',
    this.onStatus,
  });

  final String src;
  final String alt;
  final bool decorative;
  final String fit;
  final ValueChanged<String>? onStatus;

  @override
  State<ProtoImage> createState() => _ProtoImageState();
}

final class _ProtoImageState extends State<ProtoImage> {
  String? _source;
  NetworkImage? _image;
  VoidCallback? _retire;

  String get _usable =>
      widget.alt.trim().isEmpty == widget.decorative ? widget.src : '';

  @override
  void initState() {
    super.initState();
    _request();
  }

  @override
  void didUpdateWidget(ProtoImage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.src != oldWidget.src ||
        widget.alt != oldWidget.alt ||
        widget.decorative != oldWidget.decorative)
      _request();
  }

  @override
  void dispose() {
    _retire?.call();
    super.dispose();
  }

  void _request() {
    final source = _usable;
    if (source.isEmpty && widget.src.isNotEmpty)
      debugPrint(
        widget.decorative
            ? 'A decorative image requires empty alt text.'
            : 'An informative image requires nonempty alt text.',
      );
    if (source == _source) return;
    _source = source;
    _retire?.call();
    _retire = null;
    if (source.isEmpty) {
      _image = null;
      return _afterFrame(() => widget.onStatus?.call('idle'));
    }
    final image = _image = NetworkImage(source);
    _afterFrame(() => widget.onStatus?.call('loading'));
    final stream = image.resolve(ImageConfiguration.empty);
    // A cached image answers while the listener is added, so before this frame is over.
    var building = true;
    late final ImageStreamListener listener;
    void settle(String status) {
      void finish() {
        stream.removeListener(listener);
        _retire = null;
        widget.onStatus?.call(status);
      }

      building ? _afterFrame(finish) : finish();
    }

    listener = ImageStreamListener((info, _) {
      info.dispose();
      settle('loaded');
    }, onError: (_, __) => settle('error'));
    stream.addListener(listener);
    building = false;
    _retire = () => stream.removeListener(listener);
  }

  void _afterFrame(VoidCallback run) =>
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) run();
      });

  @override
  Widget build(BuildContext context) {
    final image = _image;
    final picture = image == null
        ? const SizedBox.shrink()
        : Image(
            image: image,
            fit: BoxFit.values.byName(widget.fit),
            excludeFromSemantics: true,
            errorBuilder: (_, __, ___) => const SizedBox.shrink(),
          );
    return widget.decorative
        ? picture
        : Semantics(
            container: true,
            image: true,
            label: widget.alt,
            child: picture,
          );
  }
}

String protoPreference(BuildContext context, String key) {
  final media = MediaQuery.maybeOf(context);
  if (media == null) return 'unknown';
  return switch (key) {
    'preference.reducedMotion' =>
      media.disableAnimations ? 'reduce' : 'no-preference',
    'preference.contrast' => media.highContrast ? 'more' : 'no-preference',
    'preference.colorScheme' =>
      media.platformBrightness == Brightness.dark ? 'dark' : 'light',
    'preference.controlProfile' => switch (defaultTargetPlatform) {
      TargetPlatform.macOS ||
      TargetPlatform.windows ||
      TargetPlatform.linux => 'fine',
      _ => 'coarse',
    },
    'preference.viewport'
        when media.size.width.isFinite && media.size.width >= 0 =>
      media.size.width >= 768 ? 'wide' : 'compact',
    _ => 'unknown',
  };
}

String protoPointerType(PointerDeviceKind kind) => switch (kind) {
  PointerDeviceKind.mouse => 'mouse',
  PointerDeviceKind.touch => 'touch',
  PointerDeviceKind.stylus || PointerDeviceKind.invertedStylus => 'pen',
  _ => 'unknown',
};

final _keyNames = {
  for (final MapEntry(:key, :value) in kWebToLogicalKey.entries) value: key,
  for (final MapEntry(:key, :value) in kWebLocationMap.entries)
    for (final located in value)
      if (located != null) located: key,
};
final _keyCodes = {
  for (final MapEntry(:key, :value) in kWebToPhysicalKey.entries) value: key,
};

/// The W3C `key` value of a native key event.
String protoKey(KeyEvent event) {
  final character = event.character;
  if (character != null && character.isNotEmpty) {
    final unit = character.codeUnitAt(0);
    if (unit > 0x1f && unit != 0x7f) return character;
  }
  final named = _keyNames[event.logicalKey];
  if (named != null) return named;
  // A key release, or a key held with a modifier, carries no character.
  final label = event.logicalKey.keyLabel;
  if (label.isEmpty) return 'Unidentified';
  return HardwareKeyboard.instance.isShiftPressed ? label : label.toLowerCase();
}

/// The W3C `code` value of a native key event.
String protoKeyCode(KeyEvent event) => _keyCodes[event.physicalKey] ?? '';

/// The node of a portable key listener. [ProtoKeys] finds it on the focus path.
/// It never asks its node about traversal, because it builds before the tree
/// that a [_ComputedStop] reads is whole.
class ProtoFocus extends Focus {
  const ProtoFocus({
    super.key,
    super.focusNode,
    super.autofocus,
    super.canRequestFocus,
    super.skipTraversal = false,
    super.onKeyEvent,
    super.descendantsAreTraversable,
    super.includeSemantics,
    required super.child,
  });
}

/// A focus node that decides whether it is a tab stop when traversal asks. The
/// `Focus` widget sets a value of its own, which the setter drops.
abstract class _ComputedStop extends FocusNode {
  _ComputedStop({super.canRequestFocus});

  bool get skipped;
  @override
  bool get skipTraversal => super.skipTraversal || skipped;
  @override
  set skipTraversal(bool _) {}
}

/// A region that is a tab stop only while nothing inside it is.
final class ProtoEntryNode extends _ComputedStop {
  @override
  bool get skipped => !hasPrimaryFocus && traversalDescendants.isNotEmpty;
}

/// One item of a [ProtoRovingGroup]. Outside a group it is an ordinary tab stop.
final class ProtoRovingNode extends _ComputedStop {
  ProtoRovingNode({this.selected, this.active}) {
    addListener(() {
      if (hasFocus && canRequestFocus) _group?._last = this;
    });
  }
  final bool Function()? selected;
  final bool Function()? active;

  ProtoRovingGroup? get _group =>
      ancestors.whereType<ProtoRovingGroup>().firstOrNull;
  @override
  bool get skipped => _group != null && _group!._stop != this;
}

/// Focusable items that share one tab stop. Its members are the item nodes
/// below it in the focus tree, so a moved item needs no registration.
final class ProtoRovingGroup extends _ComputedStop {
  ProtoRovingGroup({
    this.navigation = 'none',
    this.entry = 'first',
    this.orientation,
    this.loop,
  }) : super(canRequestFocus: false) {
    onKeyEvent = (_, event) => _onKey(event);
  }
  final String navigation;
  final String entry;
  final String Function()? orientation;
  final bool Function()? loop;
  ProtoRovingNode? _last;
  ProtoRovingNode? _entered;

  @override
  bool get skipped => true;

  bool _admits(ProtoRovingNode? item) =>
      item != null &&
      (item.context?.mounted ?? false) &&
      item._group == this &&
      item.canRequestFocus;

  List<ProtoRovingNode> get _items {
    final items = ProtoParts<ProtoRovingNode>();
    for (final node in descendants) {
      if (node case ProtoRovingNode(
        :final context?,
      ) when context.mounted && node._group == this) {
        items.join(context, node);
      }
    }
    return items.ordered;
  }

  List<ProtoRovingNode> get _eligible => [
    for (final item in _items)
      if (item.canRequestFocus) item,
  ];

  static ProtoRovingNode? _find(
    List<ProtoRovingNode> items,
    bool Function(ProtoRovingNode) test,
  ) => items.where(test).firstOrNull;
  static bool _isActive(ProtoRovingNode item) => item.active?.call() ?? false;
  static bool _isSelected(ProtoRovingNode item) =>
      item.selected?.call() ?? false;

  ProtoRovingNode? get _stop {
    final focused = FocusManager.instance.primaryFocus;
    if (focused is ProtoRovingNode && _admits(focused)) return focused;
    if (!_admits(_last)) _last = null;
    if (_last != null) return _last;
    // One traversal asks every item, so they share the answer.
    if (_admits(_entered)) return _entered;
    scheduleMicrotask(() => _entered = null);
    return _entered = _entryItem;
  }

  ProtoRovingNode? get _entryItem {
    final items = _eligible;
    final active = _find(items, _isActive);
    final selected = _find(items, _isSelected);
    return switch (entry) {
      'manual' => active ?? selected,
      'selected' => selected ?? active ?? items.firstOrNull,
      'active' => active ?? selected ?? items.firstOrNull,
      _ => active ?? items.firstOrNull,
    };
  }

  bool _focus(ProtoRovingNode? item) {
    if (item == null) return false;
    item.requestFocus();
    // Scrolls as little as shows the item, whichever side it is on.
    for (final edge in [
      ScrollPositionAlignmentPolicy.keepVisibleAtEnd,
      ScrollPositionAlignmentPolicy.keepVisibleAtStart,
    ]) {
      Scrollable.ensureVisible(item.context!, alignmentPolicy: edge);
    }
    return true;
  }

  bool focusFirst() => _focus(_eligible.firstOrNull);
  bool focusLast() => _focus(_eligible.lastOrNull);
  bool focusNext() => _move(1);
  bool focusPrev() => _move(-1);
  bool focusSelected() {
    final items = _eligible;
    return _focus(
      _find(items, _isSelected) ??
          (entry == 'manual' ? null : items.firstOrNull),
    );
  }

  bool _move(int step) {
    final all = _items;
    // The items in the direction of travel, starting after the current one.
    final path = step > 0 ? all : all.reversed.toList();
    var at = path.indexWhere((item) => item.hasPrimaryFocus);
    if (at < 0 && _last != null) at = path.indexOf(_last!);
    if (at < 0) {
      at = path.indexWhere((item) => item.canRequestFocus && _isActive(item));
    }
    return _focus(
      [
        ...path.skip(at + 1),
        if (loop?.call() ?? false) ...path.take(at + 1),
      ].where((item) => item.canRequestFocus).firstOrNull,
    );
  }

  KeyEventResult _onKey(KeyEvent event) {
    if (!navigation.contains('arrow') ||
        event is! KeyDownEvent && event is! KeyRepeatEvent ||
        !_items.any((item) => item.hasFocus)) {
      return KeyEventResult.ignored;
    }
    final axis = orientation?.call() ?? 'both';
    final moved = switch (event.logicalKey) {
      LogicalKeyboardKey.home => focusFirst(),
      LogicalKeyboardKey.end => focusLast(),
      LogicalKeyboardKey.arrowRight when axis != 'vertical' => focusNext(),
      LogicalKeyboardKey.arrowLeft when axis != 'vertical' => focusPrev(),
      LogicalKeyboardKey.arrowDown when axis != 'horizontal' => focusNext(),
      LogicalKeyboardKey.arrowUp when axis != 'horizontal' => focusPrev(),
      _ => null,
    };
    // At an end the key moves nothing, and Flutter's own traversal must not take
    // it out of the group.
    return moved == null ? KeyEventResult.ignored : KeyEventResult.handled;
  }
}

/// Global key listeners. They run before the focus tree, which is the last point where Flutter
/// lets a listener drop a key's default: a shortcut, traversal or text input.
abstract final class ProtoKeys {
  static final _listeners = <bool Function(KeyEvent)>[];
  static bool Function(KeyEvent)? _first;

  /// The open layers of the application. A key they take reaches nobody else.
  static set first(bool Function(KeyEvent)? handler) {
    final listened = _listening;
    _first = handler;
    _listen(listened);
  }

  static bool get _listening => _first != null || _listeners.isNotEmpty;
  static void _listen(bool listened) {
    if (listened == _listening) return;
    if (listened) {
      FocusManager.instance.removeEarlyKeyEventHandler(_route);
    } else {
      FocusManager.instance.addEarlyKeyEventHandler(_route);
    }
  }

  static void add(bool Function(KeyEvent) listener) {
    final listened = _listening;
    _listeners.add(listener);
    _listen(listened);
  }

  static void remove(bool Function(KeyEvent) listener) {
    final listened = _listening;
    _listeners.remove(listener);
    _listen(listened);
  }

  static KeyEventResult _route(KeyEvent event) {
    var prevented = false;
    if (_first case final first?) _guard(() => prevented = first(event));
    if (prevented) return KeyEventResult.handled;
    for (final listener in [..._listeners]) {
      _guard(() {
        if (listener(event)) prevented = true;
      });
    }
    if (!prevented) return KeyEventResult.ignored;
    // The focus tree will not see this event. Portable listeners and presses are not defaults,
    // so they still run.
    final focus = FocusManager.instance.primaryFocus;
    for (final node in [if (focus != null) focus, ...?focus?.ancestors]) {
      if (node.context?.widget is ProtoFocus) {
        _guard(() => node.onKeyEvent?.call(node, event));
      }
    }
    final context = focus?.context;
    if (context != null &&
        event is KeyDownEvent &&
        _presses(event.logicalKey)) {
      final Object? action = Actions.maybeFind<ActivateIntent>(context);
      if (action is _PressAction<ActivateIntent>)
        _guard(() => action.onPress?.call(event));
    }
    return KeyEventResult.handled;
  }

  static bool _presses(LogicalKeyboardKey key) =>
      key == LogicalKeyboardKey.space ||
      key == LogicalKeyboardKey.enter ||
      key == LogicalKeyboardKey.numpadEnter;

  static void _guard(void Function() run) {
    try {
      run();
    } catch (error, stack) {
      FlutterError.reportError(
        FlutterErrorDetails(
          exception: error,
          stack: stack,
          library: 'proto_ui',
        ),
      );
    }
  }
}

final class _PressAction<T extends Intent> extends Action<T> {
  _PressAction(this.onPress, [this.event]);
  final void Function(KeyEvent? key)? onPress;
  final KeyEvent? Function()? event;

  @override
  bool isEnabled(T intent) => onPress != null;

  @override
  void invoke(T intent) => onPress?.call(event?.call());
}

/// Presses a focused surface with the keys the app maps to activation.
final class ProtoPress extends StatelessWidget {
  const ProtoPress({super.key, required this.onPress, required this.child});
  final VoidCallback? onPress;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final press = onPress;
    return _pressActions(press == null ? null : (_) => press(), null, child);
  }
}

Widget _pressActions(
  void Function(KeyEvent? key)? onPress,
  KeyEvent? Function()? event,
  Widget child,
) => Actions(
  actions: {
    ActivateIntent: _PressAction<ActivateIntent>(onPress, event),
    ButtonActivateIntent: _PressAction<ButtonActivateIntent>(onPress, event),
  },
  child: child,
);

/// A [ProtoPress] that says which key pressed, or null when it was no key.
final class ProtoKeyPress extends StatefulWidget {
  const ProtoKeyPress({super.key, required this.onPress, required this.child});
  final void Function(KeyEvent? key)? onPress;
  final Widget child;

  @override
  State<ProtoKeyPress> createState() => _ProtoKeyPressState();
}

class _ProtoKeyPressState extends State<ProtoKeyPress> {
  KeyEvent? _event;

  /// The key passes here before a shortcut above turns it into an intent, and the
  /// intent runs before the dispatch of the key ends.
  KeyEventResult _onKey(FocusNode node, KeyEvent event) {
    if (event is! KeyUpEvent) {
      _event = event;
      scheduleMicrotask(() => _event = null);
    }
    return KeyEventResult.ignored;
  }

  @override
  Widget build(BuildContext context) => _pressActions(
    widget.onPress,
    () => _event,
    Focus(
      canRequestFocus: false,
      skipTraversal: true,
      includeSemantics: false,
      onKeyEvent: _onKey,
      child: widget.child,
    ),
  );
}

Duration protoTransitionDuration(double milliseconds) {
  final microseconds = milliseconds * 1000;
  if (!microseconds.isFinite ||
      microseconds < 0 ||
      microseconds >= 9223372036854775808.0) {
    return Duration.zero;
  }
  return Duration(microseconds: microseconds.ceil());
}

final class ProtoRootMotion extends StatefulWidget {
  const ProtoRootMotion({
    super.key,
    required this.response,
    required this.damping,
    this.scale = 1,
    this.grow,
    this.growAcross,
    this.pull,
    this.light = 0,
    this.opacity = 1,
    this.present = true,
    required this.child,
  });

  final double response, damping, scale, light, opacity;
  final double? grow, growAcross, pull;
  final bool present;
  final Widget child;

  @override
  State<ProtoRootMotion> createState() => _ProtoRootMotionState();
}

/// Where the springs of a root rest.
@immutable
final class ProtoMotionTargets {
  const ProtoMotionTargets({
    this.scale = 1,
    this.grow,
    this.growAcross,
    this.opacity = 1,
  });
  final double scale, opacity;
  final double? grow, growAcross;
}

/// Lets the presence around a root say where it enters [from], and hear whether it moves.
final class ProtoMotionStart extends InheritedWidget {
  const ProtoMotionStart({
    super.key,
    this.from,
    required this.onMoving,
    required super.child,
  });
  final ProtoMotionTargets? from;
  final void Function(bool moving) onMoving;
  @override
  bool updateShouldNotify(ProtoMotionStart old) => false;
}

/// The presence of the part whose root this is. One around another moving root is not its own.
ProtoMotionStart? _presenceAround(BuildContext context) {
  final start = context
      .getElementForInheritedWidgetOfExactType<ProtoMotionStart>();
  final motion = context
      .getElementForInheritedWidgetOfExactType<_MotionScope>();
  if (start == null || motion != null && motion.depth > start.depth) {
    return null;
  }
  return start.widget as ProtoMotionStart;
}

typedef _Spring = ({double response, double damping});
const _held = (response: 0.42, damping: 0.7);
const _shortBack = (response: 0.42, damping: 0.36);
const _longBack = (response: 0.38, damping: 0.6);

double _share(double value) => value > 0 ? math.min(1.0, value) : 0;

// 与 core/spring.ts 的 advanceSpring 使用同一个闭式解。改目标时保留上帧速度。
final class _SpringValue {
  _SpringValue(this.value, [this.distance = 1e-4, this.speed = 2e-3]);
  final double distance, speed;
  double value, velocity = 0;
  late double target = value;

  bool get settled =>
      (value - target).abs() <= distance && velocity.abs() <= speed;

  void snap() {
    value = target;
    velocity = 0;
  }

  void advance(_Spring spring, double dt) {
    if (settled) return snap();
    final omega = 2 * math.pi / spring.response;
    final damping = spring.damping;
    final decay = damping * omega;
    final x = value - target;
    final push = velocity + decay * x;
    final double c, s, dc;
    if ((damping - 1).abs() < 1e-6) {
      c = math.exp(-decay * dt);
      s = c * dt;
      dc = -decay * c;
    } else if (damping < 1) {
      final w = omega * math.sqrt(1 - damping * damping);
      final e = math.exp(-decay * dt);
      c = e * math.cos(w * dt);
      s = e * math.sin(w * dt) / w;
      dc = -decay * c - w * w * s;
    } else {
      final w = omega * math.sqrt(damping * damping - 1);
      final slow = math.exp((w - decay) * dt);
      final fast = math.exp((-w - decay) * dt);
      c = (slow + fast) / 2;
      s = (slow - fast) / (2 * w);
      dc = -decay * c + w * w * s;
    }
    value = target + x * c + push * s;
    velocity = x * dc + push * (c - decay * s);
    if (!value.isFinite || !velocity.isFinite || settled) snap();
  }
}

// 所有运动只改变绘制矩阵。布局、命中和语义树始终使用原来的坐标。
typedef _MotionFrame = ({
  double scale,
  double? grow,
  double? across,
  Offset pull,
});

final class _PaintMotion extends SingleChildRenderObjectWidget {
  const _PaintMotion({required this.frame, required super.child});
  final _MotionFrame frame;

  @override
  _MotionBox createRenderObject(BuildContext context) => _MotionBox(frame);

  @override
  void updateRenderObject(BuildContext context, _MotionBox renderObject) =>
      renderObject.update(frame);
}

final class _MotionBox extends RenderTransform {
  _MotionBox(this.frame)
    : super(
        transform: Matrix4.identity(),
        alignment: Alignment.center,
        transformHitTests: false,
      );
  _MotionFrame frame;

  void update(_MotionFrame next) {
    if (frame == next) return;
    frame = next;
    if (hasSize) _resolve();
  }

  @override
  void performLayout() {
    super.performLayout();
    _resolve();
  }

  // RenderTransform.paint 仍会应用矩阵，语义节点和 localToGlobal 则保留布局坐标。
  @override
  void applyPaintTransform(RenderBox child, Matrix4 transform) {}

  void _resolve() {
    var x = frame.scale, y = frame.scale;
    if (frame.grow != null && !size.isEmpty) {
      final along = 1 + frame.grow! / size.longestSide;
      final across = frame.across == null
          ? along
          : 1 + frame.across! / size.shortestSide;
      // 仅限制绘制值，保留弹簧的负向过冲与速度，下一帧可自然回弹。
      if (along.isFinite && across.isFinite) {
        final wide = size.width >= size.height;
        x = math.max(0.0, wide ? along : across);
        y = math.max(0.0, wide ? across : along);
      }
    }
    double stretch(double value, double side) =>
        side > 0 ? 1 + value.abs() / side : 1;
    final pull = frame.pull;
    final ratio =
        stretch(pull.dx, size.width * x) / stretch(pull.dy, size.height * y);
    transform = Matrix4.diagonal3Values(x * ratio, y / ratio, 1)
      ..setTranslationRaw(pull.dx, pull.dy, 0);
  }
}

class _ProtoRootMotionState extends State<ProtoRootMotion>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  late final Ticker _ticker = createTicker(_tick);
  Duration _last = Duration.zero;
  final _size = _SpringValue(1), _across = _SpringValue(0);
  final _fade = _SpringValue(1, 1 / 256, 0.1);
  final _x = _SpringValue(0, 0.01, 0.1), _y = _SpringValue(0, 0.01, 0.1);
  late final _values = [_size, _across, _fade, _x, _y];
  bool _first = true, _visible = true, _reduce = true, _contrast = false;
  bool _active = true;
  late bool _retained = widget.present;
  int? _pointer;
  Offset _start = Offset.zero, _at = Offset.zero;
  Size _box = Size.zero;
  _Spring get _spring => (response: widget.response, damping: widget.damping);
  bool get _pulling => _pointer != null && (widget.pull ?? 0) > 0;
  bool get _gone => _fade.target == 0 && _fade.value <= _fade.distance;
  ProtoMotionStart? _around;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reduce = MediaQuery.maybeDisableAnimationsOf(context) ?? true;
    _contrast = MediaQuery.maybeHighContrastOf(context) ?? false;
    _visible = TickerMode.valuesOf(context).enabled;
    _around = _presenceAround(context);
    if (!_visible) _pointer = null;
    _sync();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    setState(() {
      _active = state == AppLifecycleState.resumed;
      if (!_active) _pointer = null;
      _sync();
    });
  }

  @override
  void didUpdateWidget(ProtoRootMotion oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _ticker.dispose();
    super.dispose();
  }

  // core/touch.ts 中的 touchGive 和 touchPull。只观察最初按下的指针。
  Offset _lead() {
    final w = _box.width, h = _box.height;
    final share = math.min(1.0, 82 / math.max(1.0, _box.longestSide));
    final give = (w - h).abs() < 1
        ? 0.94 * share
        : h > w
        ? math.pow(share, 1.49).toDouble()
        : share;
    final delta = _at - _start;
    final from = _start - _box.center(Offset.zero);
    final factor = widget.grow == null
        ? _size.target
        : 1 + _size.target / _box.longestSide;
    double pull(double d, double side, double origin) {
      final inside = math.min(
        d.abs(),
        math.max(0.0, side * factor / 2 - d.sign * origin),
      );
      return _share(widget.pull!) *
          d.sign *
          side *
          give *
          (0.000094 * inside + 0.00041 * (d.abs() - inside));
    }

    return Offset(pull(delta.dx, w, from.dx), pull(delta.dy, h, from.dy));
  }

  void _aim(ProtoMotionTargets at) {
    final ProtoMotionTargets(:scale, :grow, :growAcross, :opacity) = at;
    _size.target = grow == null
        ? (scale.isFinite && scale >= 0 ? scale : 1)
        : (grow.isFinite ? grow : 0);
    final across = growAcross ?? 0;
    _across.target = across.isFinite ? across : 0;
    _fade.target = _share(opacity);
  }

  void _sync() {
    if (_first) {
      if (_around?.from case final from?) {
        _aim(from);
        for (final value in _values) {
          value.snap();
        }
        _first = false;
      }
    }
    _aim(
      ProtoMotionTargets(
        scale: widget.scale,
        grow: widget.grow,
        growAcross: widget.growAcross,
        opacity: widget.opacity,
      ),
    );
    if (widget.present) _retained = true;
    final animate =
        _retained &&
        !_first &&
        _visible &&
        _active &&
        widget.damping.isFinite &&
        widget.damping > 0 &&
        widget.response.isFinite &&
        widget.response > 0;
    _first = false;
    final move = animate && !_reduce;
    final lead = move && _pulling && !_box.isEmpty ? _lead() : Offset.zero;
    _x.target = lead.dx;
    _y.target = lead.dy;
    if (!move) {
      _size.snap();
      _across.snap();
      _x.snap();
      _y.snap();
    }
    if (!animate) _fade.snap();
    _schedule();
  }

  void _schedule() {
    if (_gone || _values.every((v) => v.settled)) {
      for (final v in _values) {
        v.snap();
      }
      _ticker.stop();
      if (!widget.present) {
        _retained = false;
        _pointer = null;
      }
    } else if (!_ticker.isActive) {
      _last = Duration.zero;
      _ticker.start();
    }
    _around?.onMoving(_ticker.isActive);
  }

  void _tick(Duration elapsed) {
    final dt =
        (elapsed - _last).inMicroseconds / Duration.microsecondsPerSecond;
    _last = elapsed;
    setState(() {
      // 键盘和辅助技术也能触发增长。每次回弹按已布局的根尺寸选择弹簧。
      final back =
          widget.pull != null && (context.size?.longestSide ?? 0) >= 120
          ? _longBack
          : _shortBack;
      final size = widget.grow == 0 && back == _longBack ? back : _spring;
      _size.advance(size, dt);
      _across.advance(size, dt);
      _fade.advance(_spring, dt);
      final pull = _pulling ? _held : back;
      _x.advance(pull, dt);
      _y.advance(pull, dt);
      _schedule();
    });
  }

  void _release(PointerEvent event) {
    if (event.pointer != _pointer) return;
    setState(() {
      _pointer = null;
      _sync();
    });
  }

  @override
  Widget build(BuildContext context) {
    if (!_retained) return const SizedBox.shrink();
    final opacity = _share(_fade.value);
    final lit = _pointer != null && widget.light > 0 && !_contrast;
    final frame = (
      scale: widget.grow == null ? math.max(0.0, _size.value) : 1.0,
      grow: widget.grow == null ? null : _size.value,
      across: widget.growAcross == null ? null : _across.value,
      pull: Offset(_x.value, _y.value),
    );
    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (event) {
        if (_pointer != null ||
            event.buttons != kPrimaryButton ||
            !_active ||
            !_visible)
          return;
        setState(() {
          _pointer = event.pointer;
          _at = _start = event.localPosition;
          _box = context.size ?? Size.zero;
          _sync();
        });
      },
      onPointerMove: (event) {
        if (event.pointer != _pointer) return;
        setState(() {
          _at = event.localPosition;
          _sync();
        });
      },
      onPointerUp: _release,
      onPointerCancel: _release,
      child: Opacity(
        opacity: opacity,
        alwaysIncludeSemantics: true,
        child: _PaintMotion(
          frame: frame,
          child: _MotionScope(
            fading: opacity < 1,
            light: lit ? (at: _at, level: _share(widget.light)) : null,
            child: widget.child,
          ),
        ),
      ),
    );
  }
}

typedef _Light = ({Offset at, double level});

final class _MotionScope extends InheritedWidget {
  const _MotionScope({
    required this.fading,
    required this.light,
    required super.child,
  });
  final bool fading;
  final _Light? light;

  @override
  bool updateShouldNotify(_MotionScope oldWidget) =>
      oldWidget.light != light || oldWidget.fading != fading;
}

final class ProtoSurfaceLight extends StatelessWidget {
  const ProtoSurfaceLight({
    super.key,
    this.surface,
    this.tokens,
    this.tinted = false,
    required this.child,
  });
  final TokenSurface? surface;
  final List<String>? tokens;
  final bool tinted;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final light = context
        .dependOnInheritedWidgetOfExactType<_MotionScope>()
        ?.light;
    final style = tokens;
    final resolved =
        surface ??
        (style == null
            ? null
            : TokenTheme.maybeOf(context)?.surface?.call(style));
    final dark =
        (resolved?.scheme ?? MediaQuery.maybePlatformBrightnessOf(context)) ==
        Brightness.dark;
    final painter = light == null
        ? null
        : _TouchLight(light, resolved, tinted, dark);
    final label = Opacity(
      opacity: dark ? 1 : 1 - 0.25 * (light?.level ?? 0),
      child: child,
    );
    if (style == null) return CustomPaint(painter: painter, child: label);
    // 普通表面交给主题完整绘制，保留填充、边框、阴影和布局。只有玻璃替换填充。
    return TokenStyle(
      tokens: style,
      motionRoot: true,
      child: _OpaqueLight(painter: painter, child: label),
    );
  }
}

// 光斑位于主题装饰和内容之间。主题可能已给内容加了内边距，
// 因此在绘制时将整个根的矩形换算到内容坐标，触点仍相对根定位。
final class _OpaqueLight extends SingleChildRenderObjectWidget {
  const _OpaqueLight({required this.painter, required super.child});
  final _TouchLight? painter;

  @override
  _OpaqueLightBox createRenderObject(BuildContext context) =>
      _OpaqueLightBox(painter);

  @override
  void updateRenderObject(BuildContext context, _OpaqueLightBox renderObject) =>
      renderObject.update(painter);
}

final class _OpaqueLightBox extends RenderProxyBox {
  _OpaqueLightBox(this._painter);
  _TouchLight? _painter;

  void update(_TouchLight? next) {
    final old = _painter;
    _painter = next;
    if (old != next &&
        (old == null || next == null || next.shouldRepaint(old))) {
      markNeedsPaint();
    }
  }

  Rect _boundsOf(RenderBox box) =>
      -localToGlobal(Offset.zero, ancestor: box) & box.size;

  // 没有表面解析器时，使用主题当前帧的实际装饰路径。装饰本身不会裁剪子节点。
  Rect _surfaceRect([Canvas? canvas, Offset offset = Offset.zero]) {
    for (RenderObject? node = parent; node != null; node = node.parent) {
      if (node is _MotionBox)
        return node.hasSize ? _boundsOf(node) : super.paintBounds;
      if (canvas != null &&
          _painter?.surface == null &&
          node is RenderDecoratedBox &&
          node.position == DecorationPosition.background) {
        final decoration = node.decoration;
        if (decoration is BoxDecoration || decoration is ShapeDecoration) {
          canvas.clipPath(
            decoration.getClipPath(
              _boundsOf(node).shift(offset),
              node.configuration.textDirection ?? TextDirection.ltr,
            ),
          );
        }
      }
    }
    return super.paintBounds;
  }

  @override
  Rect get paintBounds => _painter == null
      ? super.paintBounds
      : super.paintBounds.expandToInclude(_surfaceRect());

  @override
  void paint(PaintingContext context, Offset offset) {
    final painter = _painter;
    if (painter != null) {
      final canvas = context.canvas;
      canvas.save();
      final rect = _surfaceRect(canvas, offset).shift(offset);
      canvas.translate(rect.left, rect.top);
      painter.paint(canvas, rect.size);
      canvas.restore();
    }
    super.paint(context, offset);
  }
}

final class _TouchLight extends CustomPainter {
  static final _stops = List<double>.generate(13, (i) => i / 12);
  _TouchLight(this.contact, this.surface, this.tinted, this.dark);
  final _Light contact;
  final TokenSurface? surface;
  final bool dark, tinted;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final box = Offset.zero & size;
    final light = contact.level;
    final at = contact.at;
    final center = Offset(
      at.dx.clamp(0, size.width),
      at.dy.clamp(0, size.height),
    );
    final radius = math.min(160.0, 1.5 * size.shortestSide) / 2;
    final strength = light * (1 - 0.7 * _share((size.longestSide - 82) / 72));
    final dim =
        (surface?.scheme ?? (dark ? Brightness.dark : Brightness.light)) ==
        Brightness.dark;
    final fill =
        surface?.fill ??
        (dim ? const Color(0xff575757) : const Color(0xffcacaca));
    double level(double v) => tinted ? math.min(1.0, v * 1.125) : v;
    final base = [level(fill.r), level(fill.g), level(fill.b)];
    final shape = RRect.fromRectAndRadius(
      box,
      Radius.circular(surface?.radius ?? 0),
    );
    if (tinted && size.shortestSide > 2) {
      canvas.drawRRect(
        shape.deflate(1),
        Paint()
          ..color = Color.from(
            alpha: light,
            red: base[0],
            green: base[1],
            blue: base[2],
          ),
      );
    }
    final even = tinted ? 0.0 : light * (dim ? 0.085 : 0.265);
    final colors = List<Color>.generate(_stops.length, (i) {
      final bell = strength * math.exp(-i * i / (32 * 1.1 * 1.1));
      double share(double v) => even + bell * (0.37 - 0.15 * v * v);
      final alpha = share(base.reduce(math.min));
      double channel(double v) =>
          alpha > 0 ? v + (share(v) / alpha) * (1 - v) : 1;
      return Color.from(
        alpha: alpha,
        red: channel(base[0]),
        green: channel(base[1]),
        blue: channel(base[2]),
      );
    });
    canvas.drawRRect(
      shape,
      Paint()..shader = ui.Gradient.radial(center, radius * 3, colors, _stops),
    );
  }

  @override
  bool shouldRepaint(_TouchLight old) =>
      old.contact != contact ||
      old.tinted != tinted ||
      old.dark != dark ||
      old.surface != surface;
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

/// The visible plain text of a generated label's slot child. The label names
/// its target before the slot's render objects exist, so it reads the widget
/// tree directly; an unrecognized composite widget contributes no name.
String protoWidgetText(Widget? widget) {
  if (widget == null) return '';
  if (widget is Text) {
    final data = widget.data;
    if (data != null) return data;
    return widget.textSpan?.toPlainText() ?? '';
  }
  if (widget is RichText) return widget.text.toPlainText();
  if (widget is ProxyWidget) return protoWidgetText(widget.child);
  if (widget is SingleChildRenderObjectWidget)
    return protoWidgetText(widget.child);
  if (widget is MultiChildRenderObjectWidget) {
    final text = StringBuffer();
    for (final child in widget.children) text.write(protoWidgetText(child));
    return text.toString();
  }
  return '';
}

TextInputType protoKeyboardType(String mode, bool multiline) {
  switch (mode) {
    case 'none':
      return TextInputType.none;
    case 'tel':
      return TextInputType.phone;
    case 'url':
      return TextInputType.url;
    case 'email':
      return TextInputType.emailAddress;
    case 'numeric':
      return TextInputType.number;
    case 'decimal':
      return TextInputType.numberWithOptions(decimal: true);
    default:
      return multiline ? TextInputType.multiline : TextInputType.text;
  }
}

TextInputAction protoTextInputAction(String hint, bool multiline) {
  switch (hint) {
    case 'done':
      return TextInputAction.done;
    case 'go':
      return TextInputAction.go;
    case 'next':
      return TextInputAction.next;
    case 'previous':
      return TextInputAction.previous;
    case 'search':
      return TextInputAction.search;
    case 'send':
      return TextInputAction.send;
    default:
      return multiline ? TextInputAction.newline : TextInputAction.done;
  }
}

List<String>? protoAutofillHints(String value) {
  final hints = <String>[];
  for (final token in value.trim().split(RegExp(r'\s+'))) {
    switch (token) {
      case 'name':
        hints.add(AutofillHints.name);
      case 'given-name':
        hints.add(AutofillHints.givenName);
      case 'family-name':
        hints.add(AutofillHints.familyName);
      case 'email':
        hints.add(AutofillHints.email);
      case 'password':
        hints.add(AutofillHints.password);
      case 'new-password':
        hints.add(AutofillHints.newPassword);
      case 'username':
        hints.add(AutofillHints.username);
      case 'tel':
        hints.add(AutofillHints.telephoneNumber);
      case 'url':
        hints.add(AutofillHints.url);
      case 'one-time-code':
        hints.add(AutofillHints.oneTimeCode);
      case 'postal-code':
        hints.add(AutofillHints.postalCode);
      case 'street-address':
        hints.add(AutofillHints.streetAddressLine1);
      case 'organization':
        hints.add(AutofillHints.organizationName);
      case 'cc-number':
        hints.add(AutofillHints.creditCardNumber);
      case 'cc-csc':
        hints.add(AutofillHints.creditCardSecurityCode);
      case 'cc-exp':
        hints.add(AutofillHints.creditCardExpirationDate);
      case 'bday':
        hints.add(AutofillHints.birthday);
      default:
        break;
    }
  }
  return hints.isEmpty ? null : hints;
}

int? protoMaxLength(double value) =>
    !value.isFinite || value < 0 ? null : value.truncate();

int protoLineCount(double value) => value < 1 ? 1 : value.toInt();

/// A text selection in the portable facts shape.
final class ProtoTextSelection {
  const ProtoTextSelection(this.start, this.end, this.direction);
  final double start;
  final double end;
  final String direction;
}

typedef ProtoTextEditSink =
    void Function(
      String type,
      String value,
      bool composing,
      String? data,
      String? inputType,
      ProtoTextSelection? selection,
    );

/// A [TextEditingController] that reports portable editing facts and separates
/// controlled writes from user edits.
final class ProtoTextController extends TextEditingController {
  ProtoTextController({
    String? text,
    String? defaultValue,
    bool controlled = false,
  }) : _defaultValue = defaultValue ?? '',
       _controlled = controlled,
       _ownerText = text ?? '',
       super(text: text ?? defaultValue ?? '');

  final bool _controlled;
  String _defaultValue;
  String _ownerText;
  String? _pendingText;
  ProtoTextEditSink? onEvent;
  bool _listening = false;
  bool _silent = false;
  bool _dirty = false;
  bool _emitting = false;
  bool _selectedWhileEmitting = false;
  bool _selectionQueued = false;
  bool _disposed = false;
  TextEditingValue? _previous;

  set defaultValue(String? value) {
    _defaultValue = value ?? '';
  }

  void listen(ProtoTextEditSink sink) {
    onEvent = sink;
    if (_listening) return;
    _listening = true;
    _previous = value;
    addListener(_changed);
  }

  void applyText(String text) {
    _ownerText = text;
    if (_composing(value)) {
      _pendingText = value.text == text ? null : text;
      return;
    }
    _pendingText = null;
    _takeOwnerText(text);
  }

  bool resetValue([String? value]) {
    final controlled = _controlled;
    final next = controlled ? _ownerText : (value ?? _defaultValue);
    _pendingText = null;
    _applyOwnerText(next);
    _dirty = false;
    _emit('reset', next, false, null, null, _selectionOf(this.value));
    _reportSelection();
    return !controlled;
  }

  /// Selects from [anchor] to [focus], UTF-16 offsets. False leaves the selection as it is.
  bool setSelection(double anchor, double focus) {
    if (_disposed || _composing(value)) return false;
    final length = text.length;
    int? place(double offset) {
      if (!offset.isFinite || offset < 0 || offset != offset.truncateToDouble())
        return null;
      final at = offset >= length ? length : offset.toInt();
      final inPair =
          at > 0 &&
          at < length &&
          (text.codeUnitAt(at - 1) & 0xFC00) == 0xD800 &&
          (text.codeUnitAt(at) & 0xFC00) == 0xDC00;
      return inPair ? at - 1 : at;
    }

    final from = place(anchor);
    final to = place(focus);
    if (from == null || to == null) return false;
    final before = selection;
    selection = TextSelection(baseOffset: from, extentOffset: to);
    // An observer that selects hears of it once the edit it was told about is reported.
    if (_emitting && !_sameSelection(before, selection)) {
      _selectedWhileEmitting = true;
      _previous = value;
    }
    return true;
  }

  /// The owner's text moves the caret too, and nobody else says where it stands now. The
  /// owner writes during a build, so the report waits for its end.
  void _takeOwnerText(String text) {
    if (value.text == text) return _applyOwnerText(text);
    _applyOwnerText(text);
    if (!_listening || _selectionQueued) return;
    _selectionQueued = true;
    scheduleMicrotask(() {
      _selectionQueued = false;
      if (_disposed) return;
      _selectedWhileEmitting = true;
      _reportSelection();
    });
  }

  void _applyOwnerText(String text) {
    final current = value;
    if (current.text == text && !current.composing.isValid) return;
    final length = text.length;
    final selection = current.selection;
    final base = selection.isValid
        ? selection.baseOffset.clamp(0, length).toInt()
        : length;
    final extent = selection.isValid
        ? selection.extentOffset.clamp(0, length).toInt()
        : length;
    _silent = true;
    try {
      value = TextEditingValue(
        text: text,
        selection: TextSelection(baseOffset: base, extentOffset: extent),
        composing: TextRange.empty,
      );
    } finally {
      _silent = false;
      _previous = value;
    }
  }

  void blur() {
    if (!_dirty) return;
    _dirty = false;
    final current = value;
    _emit(
      'change',
      current.text,
      _composing(current),
      null,
      null,
      _selectionOf(current),
    );
    _reportSelection();
  }

  @override
  void dispose() {
    _disposed = true;
    if (_listening) {
      removeListener(_changed);
      _listening = false;
    }
    super.dispose();
  }

  bool _composing(TextEditingValue value) =>
      value.composing.isValid && !value.composing.isCollapsed;

  bool _sameSelection(TextSelection a, TextSelection b) =>
      a.start == b.start &&
      a.end == b.end &&
      a.baseOffset == b.baseOffset &&
      a.extentOffset == b.extentOffset;

  ProtoTextSelection? _selectionOf(TextEditingValue value) {
    final selection = value.selection;
    if (!selection.isValid) return null;
    final direction = selection.baseOffset == selection.extentOffset
        ? 'none'
        : selection.baseOffset < selection.extentOffset
        ? 'forward'
        : 'backward';
    return ProtoTextSelection(
      selection.start.toDouble(),
      selection.end.toDouble(),
      direction,
    );
  }

  String _inserted(String before, String after) {
    var start = 0;
    while (start < before.length &&
        start < after.length &&
        before.codeUnitAt(start) == after.codeUnitAt(start)) {
      start++;
    }
    var end = 0;
    while (end < before.length - start &&
        end < after.length - start &&
        before.codeUnitAt(before.length - 1 - end) ==
            after.codeUnitAt(after.length - 1 - end)) {
      end++;
    }
    return after.substring(start, after.length - end);
  }

  String _inputType(String before, String after) {
    var start = 0;
    while (start < before.length &&
        start < after.length &&
        before.codeUnitAt(start) == after.codeUnitAt(start)) {
      start++;
    }
    var end = 0;
    while (end < before.length - start &&
        end < after.length - start &&
        before.codeUnitAt(before.length - 1 - end) ==
            after.codeUnitAt(after.length - 1 - end)) {
      end++;
    }
    final removed = before.substring(start, before.length - end);
    final inserted = after.substring(start, after.length - end);
    if (inserted.isEmpty && removed.isEmpty) return 'insertText';
    if (inserted.isEmpty) return 'deleteContentBackward';
    if (removed.isEmpty) return 'insertText';
    return 'insertReplacementText';
  }

  void _emit(
    String type,
    String value,
    bool composing,
    String? data,
    String? inputType,
    ProtoTextSelection? selection,
  ) {
    final sink = onEvent;
    if (sink == null) return;
    _emitting = true;
    try {
      sink(type, value, composing, data, inputType, selection);
    } finally {
      _emitting = false;
    }
  }

  void _reportSelection() {
    while (_selectedWhileEmitting && !_emitting && !_disposed) {
      _selectedWhileEmitting = false;
      _emit(
        'selectionChange',
        text,
        _composing(value),
        null,
        null,
        _selectionOf(value),
      );
    }
  }

  void _changed() {
    if (_silent || _emitting) return;
    final current = value;
    final previous = _previous ?? current;
    if (previous == current) return;
    _previous = current;
    final wasComposing = _composing(previous);
    final isComposing = _composing(current);
    final textChanged = previous.text != current.text;
    final selection = _selectionOf(current);
    final insertedText = textChanged
        ? _inserted(previous.text, current.text)
        : null;
    final inserted = insertedText == null || insertedText.isEmpty
        ? null
        : insertedText;
    final inputType = textChanged
        ? _inputType(previous.text, current.text)
        : null;
    if (isComposing && !wasComposing) {
      _emit(
        'compositionStart',
        current.text,
        true,
        inserted,
        'insertCompositionText',
        selection,
      );
    } else if (isComposing && wasComposing && textChanged) {
      _emit(
        'compositionUpdate',
        current.text,
        true,
        inserted,
        'insertCompositionText',
        selection,
      );
    } else if (!isComposing && wasComposing) {
      _emit(
        'compositionEnd',
        current.text,
        false,
        inserted,
        'insertCompositionText',
        selection,
      );
    }
    if (textChanged) {
      _dirty = true;
      _emit(
        'input',
        current.text,
        isComposing,
        inserted,
        isComposing ? 'insertCompositionText' : inputType,
        selection,
      );
    } else if (!_sameSelection(previous.selection, current.selection)) {
      _emit(
        'selectionChange',
        current.text,
        isComposing,
        null,
        null,
        selection,
      );
    }
    _reportSelection();
    if (wasComposing && !isComposing && _pendingText != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final latest = _pendingText;
        _pendingText = null;
        if (!_disposed &&
            latest != null &&
            value.text != latest &&
            !_composing(value)) {
          _takeOwnerText(latest);
        }
      });
    }
  }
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

final _labelPairs = Expando<Map<(String, String), ControlLabelRef>>();

/// The association that one root of a family makes between its label and its
/// target.
ControlLabelRef? protoLabelPair(Object? parts, String label, String target) =>
    parts == null
    ? null
    : (_labelPairs[parts] ??= {})[(label, target)] ??= ControlLabelRef();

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

  String get _name =>
      !naming ? '' : (authoredName.isEmpty ? text : authoredName);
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

  void _join() => _reference
    ?.._labels.add(this)
    .._changed();
  void _leave() => _reference
    ?.._labels.remove(this)
    .._changed();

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

  void _join() => _reference
    ?.._targets.add(this)
    .._changed();
  void _leave() => _reference
    ?.._targets.remove(this)
    .._changed();

  /// An authored name keeps precedence. Naming never depends on availability.
  String get _name =>
      _hasAuthoredName ? '' : (_reference?._pair?.$1._name ?? '');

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

/// The color `currentColor` names here: that of the nearest text or icon theme
/// that sets one, as a CSS `color` declaration would, else black.
Color protoCurrentColor(BuildContext context) {
  final text = context
      .dependOnInheritedWidgetOfExactType<DefaultTextStyle>()
      ?.style
      .color;
  final themed = context
      .dependOnInheritedWidgetOfExactType<IconTheme>()
      ?.data
      .color;
  if (themed == null ||
      (text != null &&
          _depth<DefaultTextStyle>(context) > _depth<IconTheme>(context))) {
    return text ?? const Color(0xFF000000);
  }
  final theme = IconTheme.of(context);
  final color = theme.color!;
  return color.withValues(alpha: color.a * (theme.opacity ?? 1));
}

int _depth<T extends InheritedWidget>(BuildContext context) =>
    context.getElementForInheritedWidgetOfExactType<T>()!.depth;

/// Scale and center [box] in [size], clipped to it: the default
/// `preserveAspectRatio` and `overflow` of an SVG root.
void protoSvgViewBox(Canvas canvas, Size size, Rect box) {
  canvas.clipRect(Offset.zero & size);
  final x = size.width / box.width;
  final y = size.height / box.height;
  final scale = x < y ? x : y;
  canvas.translate(
    (size.width - box.width * scale) / 2 - box.left * scale,
    (size.height - box.height * scale) / 2 - box.top * scale,
  );
  canvas.scale(scale);
}

/// The paint of an SVG fill, or null when there is no color to fill with.
Paint? protoSvgFill(Color? color, {double opacity = 1}) => color == null
    ? null
    : (Paint()..color = color.withValues(alpha: color.a * opacity));

/// The paint of an SVG stroke, or null when it has no color or no width.
Paint? protoSvgStroke(
  Color? color,
  double width, {
  StrokeCap cap = StrokeCap.butt,
  StrokeJoin join = StrokeJoin.miter,
  double opacity = 1,
}) => color == null || width == 0
    ? null
    : (Paint()
        ..style = PaintingStyle.stroke
        ..color = color.withValues(alpha: color.a * opacity)
        ..strokeWidth = width
        ..strokeCap = cap
        ..strokeJoin = join);

/// A `stroke-width` attribute: an invalid width keeps the inherited one.
double protoSvgWidth(double value, [double inherited = 1]) =>
    value >= 0 && value.isFinite ? value : inherited;

final _hexColor = RegExp(r'^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$');
final _rgbColor = RegExp(r'^rgba?\(([^()]*)\)$');
final _separators = RegExp(r'[\s,/]+');

/// A `fill` or `stroke` attribute: null for `none`, and [inherited] for an
/// invalid value. Hexadecimal, `rgb()` and named colors are understood.
Color? protoSvgColor(BuildContext context, String text, [Color? inherited]) {
  final value = text.trim().toLowerCase();
  if (value == 'none') return null;
  if (value == 'currentcolor') return protoCurrentColor(context);
  if (value == 'transparent') return const Color(0x00000000);
  if (_hexColor.hasMatch(value)) {
    var digits = value.substring(1);
    if (digits.length < 6) digits = digits.split('').map((d) => d + d).join();
    final alpha = digits.length == 8 ? digits.substring(6) : 'ff';
    return Color(int.parse('$alpha${digits.substring(0, 6)}', radix: 16));
  }
  final parts = _rgbColor.firstMatch(value)?[1]!.trim().split(_separators);
  if (parts != null && (parts.length == 3 || parts.length == 4)) {
    final channels = <double>[];
    for (final (index, part) in parts.indexed) {
      final percent = part.endsWith('%');
      final number = double.tryParse(
        percent ? part.substring(0, part.length - 1) : part,
      );
      if (number == null || !number.isFinite) return inherited;
      final scale = percent
          ? 0.01
          : index == 3
          ? 1.0
          : 1 / 255;
      channels.add((number * scale).clamp(0.0, 1.0));
    }
    return Color.from(
      alpha: channels.length == 4 ? channels[3] : 1,
      red: channels[0],
      green: channels[1],
      blue: channels[2],
    );
  }
  final named = _namedColors[value];
  if (named != null) return Color(named);
  // CSS ignores an invalid color; a function may be valid CSS that is not
  // understood here, so say so while developing.
  assert(
    !value.contains('('),
    'Flutter does not support the SVG color "$text".',
  );
  return inherited;
}

/// How an axis contact starts. `directional` waits until the contact moves along the axis.
enum ProtoAxisActivation { immediate, directional }

/// Whether a moving thumb resizing the travel range cancels an active contact.
enum ProtoAxisContactBasis { preserveStart, cancelOnExtentChange }

/// Press suppression shared between one component's axis widget and its press handlers.
final class ProtoAxisController {
  bool _pressSuppressed = false;

  /// Whether the current contact moved as an axis gesture, so a tap must not commit.
  bool get pressSuppressed => _pressSuppressed;
}

/// The size of a view after the frame that drew [revision], as the answer to [requested].
final class ProtoGeometrySample {
  const ProtoGeometrySample({
    required this.generation,
    required this.revision,
    required this.requested,
    required this.status,
    required this.measurable,
    required this.width,
    required this.height,
  });
  final double generation, revision, requested, width, height;
  final String status;
  final bool measurable;
}

/// Measures its child after each frame that draws a new [request], and again when the size changes.
///
/// A request waits for a frame of its own revision or, unless [exact], of a later one.
final class ProtoGeometry extends SingleChildRenderObjectWidget {
  const ProtoGeometry({
    super.key,
    required this.revision,
    double? request,
    this.exact = false,
    this.onSample,
    required super.child,
  }) : request = request ?? revision;

  final double revision, request;
  final bool exact;
  final void Function(ProtoGeometrySample sample)? onSample;

  @override
  RenderObject createRenderObject(BuildContext context) => _GeometryBox()
    .._publish(this, ProtoViewVisibility.of(context, listen: true));

  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) =>
      (renderObject as _GeometryBox)
          ._publish(this, ProtoViewVisibility.of(context, listen: true));
}

final class _GeometryBox extends RenderProxyBox {
  late ProtoGeometry _view;
  double _generation = 0, _committed = -1;
  double? _queued;
  final _pending = <double>[];
  bool _waits = false, _visible = true;

  /// What the last answered request got.
  ({double revision, double requested, Size size, bool visible})? _last;

  Size get _visibleSize => _visible ? size : Size.zero;

  void _publish(ProtoGeometry view, bool visible) {
    _visible = visible;
    for (final value in [view.revision, view.request]) {
      if (!(value >= 0 && value <= 9007199254740991 && value % 1 == 0)) {
        throw RangeError('Invalid view revision');
      }
    }
    _view = view;
    if (view.revision < _committed) return;
    if (view.request != _queued) _pending.add(_queued = view.request);
    _measureLater();
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _generation++;
    _measureLater();
  }

  @override
  void detach() {
    super.detach();
    _committed = -1;
    _last = null;
    _pending
      ..clear()
      ..add(_queued = _view.request);
  }

  @override
  void performLayout() {
    super.performLayout();
    if (_last case final last?
        when last.size != _visibleSize || last.visible != _visible) {
      _measureLater();
    }
  }

  void _measureLater() {
    if (_waits) return;
    _waits = true;
    WidgetsBinding.instance
      ..addPostFrameCallback((_) {
        _waits = false;
        if (attached && hasSize) _measure();
      })
      ..ensureVisualUpdate();
  }

  void _measure() {
    final view = _view, generation = _generation, size = _visibleSize;
    final visible = _visible;
    if (view.revision < _committed) return;
    final revision = _committed = view.revision;
    final ready = [
      for (final request in _pending)
        if (request <= revision) request,
    ];
    _pending.removeWhere((request) => request <= revision);
    if (_last case final last?
        when ready.isEmpty &&
            last.revision == revision &&
            (last.size != size || last.visible != visible)) {
      ready.add(last.requested);
    }
    for (final requested in ready) {
      // An answer may have taken the view away.
      if (generation != _generation) return;
      final late = view.exact && requested != revision;
      if (!late) {
        _last = (revision: revision, requested: requested, size: size, visible: visible);
      }
      view.onSample?.call(
        ProtoGeometrySample(
          generation: generation,
          revision: revision,
          requested: requested,
          status: late ? 'superseded' : 'acknowledged',
          measurable: !late && visible,
          width: late ? 0 : size.width,
          height: late ? 0 : size.height,
        ),
      );
    }
  }
}

/// Tells a double press, after the second press has done its own work. It takes part in no gesture
/// arena, so a single press does not wait for a second one.
final class ProtoDoublePress extends StatefulWidget {
  const ProtoDoublePress({
    super.key,
    required this.onDoublePress,
    required this.child,
  });

  final VoidCallback? onDoublePress;
  final Widget child;

  @override
  State<ProtoDoublePress> createState() => _ProtoDoublePressState();
}

final class _ProtoDoublePressState extends State<ProtoDoublePress> {
  PointerEvent? _down, _first;
  Timer? _wait;

  void _pressed(PointerUpEvent event) {
    final down = _down, first = _first;
    _forget();
    if (down?.pointer != event.pointer ||
        (event.position - down!.position).distance > kTouchSlop) {
      return;
    }
    if (first == null ||
        (event.position - first.position).distance > kDoubleTapSlop) {
      _first = event;
      _wait = Timer(kDoubleTapTimeout, _forget);
      return;
    }
    // The press itself is told when all have seen the pointer go up.
    scheduleMicrotask(() {
      if (mounted) widget.onDoublePress?.call();
    });
  }

  void _forget() {
    _wait?.cancel();
    _down = _first = null;
  }

  @override
  void dispose() {
    _forget();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: (event) =>
        _down = event.buttons == kPrimaryButton ? event : null,
    onPointerUp: _pressed,
    onPointerCancel: (_) => _forget(),
    child: widget.child,
  );
}

/// One captured sample in root coordinates, mirroring the portable `AxisSample` record.
final class ProtoAxisSample {
  const ProtoAxisSample({
    required this.generation,
    required this.revision,
    required this.phase,
    required this.reason,
    required this.ratioX,
    required this.ratioY,
    required this.deltaX,
    required this.deltaY,
    required this.totalX,
    required this.totalY,
    this.velocityX = 0,
    this.velocityY = 0,
    this.layoutProgress = -1,
    this.originIndex = -1,
    required this.x,
    required this.y,
    required this.distanceX,
    required this.distanceY,
    required this.pointerType,
    required this.pressCount,
    required this.altKey,
    required this.ctrlKey,
    required this.metaKey,
    required this.shiftKey,
  });

  final double generation;
  final double revision;
  final String phase;
  final String reason;
  final double ratioX;
  final double ratioY;
  final double deltaX;
  final double deltaY;
  final double totalX;
  final double totalY;

  /// Only at `end`, in `totalX` and `totalY` per second.
  final double velocityX;
  final double velocityY;

  /// The drawn share of an edge panel that a press has caught on its way, or -1.
  final double layoutProgress;

  /// The place of the part that the contact began on among the origin parts, or -1.
  final double originIndex;

  /// The contact in the region, in logical pixels, whatever the mode and its reversal.
  final double x;
  final double y;
  final double distanceX;
  final double distanceY;
  final String pointerType;
  final double pressCount;
  final bool altKey;
  final bool ctrlKey;
  final bool metaKey;
  final bool shiftKey;
}

/// Which pointer pressed and which press in a row it was.
typedef _ProtoAxisPress = ({String type, double count});

String _axisPointerType(PointerDeviceKind kind) => switch (kind) {
  PointerDeviceKind.mouse || PointerDeviceKind.trackpad => 'mouse',
  PointerDeviceKind.touch => 'touch',
  PointerDeviceKind.stylus || PointerDeviceKind.invertedStylus => 'pen',
  _ => 'unknown',
};

/// Where a contact was at which time of the input, on one axis.
final class _ProtoSpeedTrace {
  final List<({Duration at, double total})> _way = [];

  void move(Duration at, double total) {
    _way.add((at: at, total: total));
    if (_way.length > 32) _way.removeAt(0);
  }

  /// The mean speed of the last 80 ms before the last movement, per second. 0 after a rest.
  double end(Duration now, double total) {
    const window = Duration(milliseconds: 80);
    // The end usually repeats the place of the last move, a little later.
    final at = _way.isNotEmpty && _way.last.total == total ? _way.last.at : now;
    if (now - at > window) return 0;
    for (final first in _way) {
      final span = at - first.at;
      if (span > window) continue;
      if (span < const Duration(milliseconds: 8)) return 0;
      return (total - first.total) / (span.inMicroseconds / 1e6);
    }
    return 0;
  }
}

/// What a part draws away from its place among the widgets, as the panel of an overlay.
abstract interface class ProtoSurface {
  RenderBox? get surface;

  /// The share of its whole size that shows while it settles, or -1 at rest.
  double get progress;

  /// The room between it and its edge, which a hand moves it along as well.
  double get gap;
}

/// Captured pointer axis gesture over its root bounds and optional travel handle.
final class ProtoAxis extends StatefulWidget {
  const ProtoAxis({
    super.key,
    required this.controller,
    required this.mode,
    this.modeValue,
    this.reverse,
    this.disabled,
    this.readOnly,
    this.direction,
    this.epoch,
    this.activation = ProtoAxisActivation.immediate,
    this.contactBasis = ProtoAxisContactBasis.preserveStart,
    this.contactBasisValue,
    this.region,
    this.travel,
    this.origin,
    this.deltaBasis,
    required this.onSample,
    required this.child,
  });

  final ProtoAxisController controller;

  /// The fixed mode: `horizontal`, `vertical`, or `both`.
  final String mode;

  /// The live mode when the axis follows an input: `horizontal` or `vertical`.
  final String Function()? modeValue;
  final bool Function()? reverse;
  final bool Function()? disabled;
  final bool Function()? readOnly;
  final String Function()? direction;
  final double Function()? epoch;
  final ProtoAxisActivation activation;
  final ProtoAxisContactBasis contactBasis;

  /// The live basis when it follows an input: `preserve-start` or `cancel-on-extent-change`.
  final String Function()? contactBasisValue;

  /// The parts of the role that the axis measures instead of its own root. It takes the one around.
  final List<BuildContext> Function()? region;

  /// The travel handle, or the parts that the travel goes along, when the axis measures them.
  final List<BuildContext> Function()? travel;

  /// The parts that a contact can begin on, in their order.
  final List<BuildContext> Function()? origin;

  /// The parts whose sizes together are the whole way of a movement.
  final List<BuildContext> Function()? deltaBasis;
  final void Function(ProtoAxisSample sample) onSample;
  final Widget child;

  @override
  State<ProtoAxis> createState() => _ProtoAxisState();
}

enum _AxisDirection { pending, accept, yield, invalid }

final class _ProtoAxisPolicy {
  const _ProtoAxisPolicy(this.mode, this.flipX, this.flipY, this.epoch);

  final String mode;
  final bool flipX;
  final bool flipY;
  final double? epoch;

  bool sameAs(_ProtoAxisPolicy other) =>
      mode == other.mode &&
      flipX == other.flipX &&
      flipY == other.flipY &&
      _sameAxisEpoch(epoch, other.epoch);
}

final class _ProtoAxisConfig {
  const _ProtoAxisConfig({required this.disabled, required this.policy});

  final bool disabled;
  final _ProtoAxisPolicy policy;
}

final class _ProtoAxisMeasure {
  const _ProtoAxisMeasure({
    required this.left,
    required this.top,
    required this.width,
    required this.height,
    required this.regionLeft,
    required this.regionTop,
    required this.basisSpan,
    required this.progress,
    required this.gap,
    required this.travel,
    required this.origins,
    required this.share,
  });

  final double left;
  final double top;
  final double width;
  final double height;
  final double regionLeft;
  final double regionTop;
  final double basisSpan;
  final double progress;
  final double gap;
  final List<BuildContext> travel;
  final List<BuildContext> origins;

  /// What the parts of the delta basis measure, where the axis has one.
  final _ProtoAxisShare? share;

  /// The pixels of the whole way of a movement along an axis of [size].
  double way(double size) => share?.extent ?? size + gap;

  bool sameParts(_ProtoAxisMeasure other) =>
      listEquals(travel, other.travel) &&
      listEquals(origins, other.origins) &&
      listEquals(share?.parts, other.share?.parts);

  bool sameBasis(_ProtoAxisMeasure other) =>
      _sameAxisExtent(basisSpan, other.basisSpan) &&
      _sameAxisExtent(share?.basis ?? 0, other.share?.basis ?? 0);
}

/// The sizes of some parts together, on the screen and in the layout.
typedef _ProtoAxisShare = ({
  List<BuildContext> parts,
  double extent,
  double basis,
});

final class _ProtoAxisPending {
  _ProtoAxisPending({
    required this.pointer,
    required this.press,
    required this.downX,
    required this.downY,
    required this.policy,
    required this.measure,
    required this.horizontal,
    required this.origin,
  });

  final int pointer;
  final double origin;
  final _ProtoAxisPress press;
  final double downX;
  final double downY;
  final _ProtoAxisPolicy policy;
  final _ProtoAxisMeasure measure;
  final bool horizontal;
  _AxisDirection verdict = _AxisDirection.pending;
  bool invalidated = false;
}

final class _ProtoAxisContact {
  _ProtoAxisContact({
    required this.pointer,
    required this.press,
    required this.policy,
    required this.measure,
    required this.firstX,
    required this.firstY,
    required this.x,
    required this.y,
    required this.last,
  });

  final int pointer;
  final _ProtoAxisPress press;
  final _ProtoAxisPolicy policy;
  final _ProtoAxisMeasure measure;
  final double firstX;
  final double firstY;
  double x;
  double y;
  ProtoAxisSample last;
  final _ProtoSpeedTrace traceX = _ProtoSpeedTrace();
  final _ProtoSpeedTrace traceY = _ProtoSpeedTrace();
}

bool _sameAxisEpoch(double? a, double? b) {
  if (a == null || b == null) return a == b;
  if (a.isNaN && b.isNaN) return true;
  if (a == 0 && b == 0) return a.isNegative == b.isNegative;
  return a == b;
}

double _axisMax(double a, double b) => a > b ? a : b;

bool _sameAxisExtent(double a, double b) =>
    (a - b).abs() <=
    2.220446049250313e-16 * _axisMax(1.0, _axisMax(a.abs(), b.abs())) * 16.0;

double _axisSigned(double value) => value == 0 ? 0.0 : value;

/// A render box's axis-aligned global rectangle, or null when unattached, unsized, or rotated.
({double left, double top, double width, double height})? _protoAxisBox(
  RenderBox box,
) {
  if (!box.attached || !box.hasSize) return null;
  final origin = box.localToGlobal(Offset.zero);
  final alongX = box.localToGlobal(Offset(box.size.width, 0)) - origin;
  final alongY = box.localToGlobal(Offset(0, box.size.height)) - origin;
  final originX = origin.dx;
  final originY = origin.dy;
  final width = alongX.dx;
  final height = alongY.dy;
  if (!originX.isFinite ||
      !originY.isFinite ||
      !alongX.dx.isFinite ||
      !alongX.dy.isFinite ||
      !alongY.dx.isFinite ||
      !alongY.dy.isFinite ||
      !width.isFinite ||
      !height.isFinite) {
    return null;
  }
  if (alongX.dx <= 0 || alongY.dy <= 0) return null;
  if (alongX.dy.abs() > 1e-6 || alongY.dx.abs() > 1e-6) return null;
  return (left: originX, top: originY, width: width, height: height);
}

_AxisDirection _recognizeAxisDirection(bool horizontal, double dx, double dy) {
  final main = (horizontal ? dx : dy).abs();
  final cross = (horizontal ? dy : dx).abs();
  if (!main.isFinite || !cross.isFinite) return _AxisDirection.invalid;
  if (cross >= 4 && cross >= main) return _AxisDirection.yield;
  if (main >= 4 && main > cross) return _AxisDirection.accept;
  return _AxisDirection.pending;
}

class _ProtoAxisState extends State<ProtoAxis> with WidgetsBindingObserver {
  final GlobalKey _rootKey = GlobalKey();
  _ProtoAxisPending? _pending;
  _ProtoAxisContact? _contact;
  bool _checkScheduled = false;
  bool _disposed = false;

  static const double _generation = 1;
  static const double _revision = 0;

  bool get _cancelsOnBasisChange => switch (widget.contactBasisValue?.call()) {
    final basis? => basis == 'cancel-on-extent-change',
    null => widget.contactBasis == ProtoAxisContactBasis.cancelOnExtentChange,
  };

  /// What the axis measures, and how far it is on its way.
  ({RenderObject? object, double progress, double gap}) _region(
    BuildContext root,
  ) {
    final region = widget.region;
    if (region == null)
      return (object: root.findRenderObject(), progress: -1, gap: 0);
    final parts = region();
    BuildContext? part;
    ProtoSurface? drawn;
    root.visitAncestorElements((element) {
      if (element case StatefulElement(state: final ProtoSurface surface)) {
        drawn = surface;
      }
      if (parts.contains(element)) part = element;
      return part == null;
    });
    if (part == null) return (object: null, progress: -1, gap: 0);
    return switch (drawn) {
      final drawn? => (
        object: drawn.surface,
        progress: drawn.progress,
        gap: drawn.gap,
      ),
      null => (object: part!.findRenderObject(), progress: -1, gap: 0),
    };
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    _disposed = true;
    WidgetsBinding.instance.removeObserver(this);
    _pending = null;
    _contact = null;
    widget.controller._pressSuppressed = false;
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed || _disposed) return;
    _pending = null;
    final held = _contact;
    if (held == null) return;
    _contact = null;
    _emit(_cancelSample(held.last, 'blur'));
  }

  String _mode() {
    final value = widget.modeValue?.call() ?? widget.mode;
    return value == 'vertical'
        ? 'vertical'
        : value == 'both'
        ? 'both'
        : 'horizontal';
  }

  _ProtoAxisConfig _config(String mode) {
    final reverse = widget.reverse?.call() ?? false;
    final disabled =
        (widget.disabled?.call() ?? false) ||
        (widget.readOnly?.call() ?? false);
    final rtl = (widget.direction?.call() ?? '') == 'rtl';
    final flipX = reverse != (mode != 'vertical' && rtl);
    return _ProtoAxisConfig(
      disabled: disabled,
      policy: _ProtoAxisPolicy(mode, flipX, reverse, widget.epoch?.call()),
    );
  }

  /// The sizes of the delta basis together, or null where it cannot be measured.
  _ProtoAxisShare? _share(List<BuildContext> parts, bool horizontal) {
    var extent = 0.0;
    var basis = 0.0;
    for (final part in parts) {
      final object = part.mounted ? part.findRenderObject() : null;
      if (object is! RenderBox || !object.attached || !object.hasSize) {
        return null;
      }
      final size = horizontal ? object.size.width : object.size.height;
      // A collapsed part has no size and still counts.
      if (size == 0) continue;
      final box = _protoAxisBox(object);
      if (box == null) return null;
      extent += horizontal ? box.width : box.height;
      basis += size;
    }
    if (!extent.isFinite || extent <= 0) return null;
    return (parts: parts, extent: extent, basis: basis);
  }

  /// The origin part under a press. Of several it is the one in front, or inside of the other.
  double _originAt(Offset place, List<BuildContext> parts) {
    for (var index = parts.length - 1; index >= 0; index--) {
      final part = parts[index];
      final object = part.mounted ? part.findRenderObject() : null;
      if (object is RenderBox &&
          object.attached &&
          object.hasSize &&
          object.size.contains(object.globalToLocal(place))) {
        return index.toDouble();
      }
    }
    return -1;
  }

  _ProtoAxisMeasure? _measure(String mode) {
    final rootContext = _rootKey.currentContext;
    if (rootContext == null) return null;
    final (object: rootObject, :progress, :gap) = _region(rootContext);
    if (rootObject is! RenderBox) return null;
    final rootBox = _protoAxisBox(rootObject);
    if (rootBox == null) return null;
    final horizontal = mode != 'vertical';
    final vertical = mode != 'horizontal';
    if (horizontal && !(rootBox.width > 0)) return null;
    if (vertical && !(rootBox.height > 0)) return null;
    final origins = widget.origin?.call() ?? const <BuildContext>[];
    _ProtoAxisShare? share;
    if (widget.deltaBasis case final deltaBasis?) {
      if (mode == 'both') return null;
      share = _share(deltaBasis(), horizontal);
      if (share == null) return null;
    }
    final travel = widget.travel;
    if (travel != null) {
      if (mode == 'both') return null;
      final parts = travel();
      if (parts.isEmpty) return null;
      // The middles of the outermost parts, on the screen and in the layout of the root.
      var first = double.infinity;
      var last = double.negativeInfinity;
      var handle = 0.0;
      var basisFirst = double.infinity;
      var basisLast = double.negativeInfinity;
      var handleExtent = 0.0;
      for (final part in parts) {
        if (!part.mounted) return null;
        final object = part.findRenderObject();
        if (object is! RenderBox) return null;
        final box = _protoAxisBox(object);
        if (box == null) return null;
        handle = horizontal ? box.width : box.height;
        if (!handle.isFinite || handle <= 0) return null;
        final middle = (horizontal ? box.left : box.top) + handle / 2;
        first = math.min(first, middle);
        last = math.max(last, middle);
        handleExtent = horizontal ? object.size.width : object.size.height;
        final inRoot = object.localToGlobal(
          object.size.center(Offset.zero),
          ancestor: rootObject,
        );
        final at = horizontal ? inRoot.dx : inRoot.dy;
        basisFirst = math.min(basisFirst, at);
        basisLast = math.max(basisLast, at);
      }
      final alone = parts.length == 1;
      final rootExtent = horizontal ? rootBox.width : rootBox.height;
      final span = alone ? rootExtent - handle : last - first;
      if (!span.isFinite || span <= 0) return null;
      final basisRoot = horizontal
          ? rootObject.size.width
          : rootObject.size.height;
      final basisSpan = alone
          ? basisRoot - handleExtent
          : basisLast - basisFirst;
      if (!basisSpan.isFinite || basisSpan <= 0) return null;
      final start = alone
          ? (horizontal ? rootBox.left : rootBox.top) + handle / 2
          : first;
      return _ProtoAxisMeasure(
        left: horizontal ? start : rootBox.left,
        top: vertical ? start : rootBox.top,
        width: horizontal ? span : rootBox.width,
        height: vertical ? span : rootBox.height,
        regionLeft: rootBox.left,
        regionTop: rootBox.top,
        basisSpan: basisSpan,
        progress: progress,
        gap: 0,
        travel: parts,
        origins: origins,
        share: share,
      );
    }
    final basisSpan = horizontal
        ? rootObject.size.width
        : rootObject.size.height;
    if (!basisSpan.isFinite || basisSpan <= 0) return null;
    return _ProtoAxisMeasure(
      left: rootBox.left,
      top: rootBox.top,
      width: rootBox.width,
      height: rootBox.height,
      regionLeft: rootBox.left,
      regionTop: rootBox.top,
      basisSpan: basisSpan,
      progress: progress,
      gap: mode == 'both' ? 0 : gap,
      travel: const [],
      origins: origins,
      share: share,
    );
  }

  /// The last press: when, where and which in a row.
  ({Duration at, Offset place, _ProtoAxisPress press})? _pressed;

  _ProtoAxisPress _press(PointerDownEvent event) {
    final type = _axisPointerType(event.kind);
    final last = _pressed;
    final follows =
        last != null &&
        last.press.type == type &&
        event.timeStamp - last.at <= kDoubleTapTimeout &&
        (event.position - last.place).distance <=
            (type == 'mouse' ? kPrecisePointerPanSlop : kTouchSlop);
    final press = (type: type, count: follows ? last.press.count + 1 : 1.0);
    _pressed = (at: event.timeStamp, place: event.position, press: press);
    return press;
  }

  ProtoAxisSample _sample({
    required _ProtoAxisPress press,
    required _ProtoAxisPolicy policy,
    required _ProtoAxisMeasure measure,
    required String phase,
    required String reason,
    required double firstX,
    required double firstY,
    required double previousX,
    required double previousY,
    required double x,
    required double y,
    required double origin,
    Duration? endsAt,
    _ProtoAxisContact? held,
  }) {
    final horizontal = policy.mode != 'vertical';
    final vertical = policy.mode != 'horizontal';
    double ratio(double value, bool flip) {
      final clamped = value < 0
          ? 0.0
          : value > 1
          ? 1.0
          : value;
      return flip ? 1 - clamped : clamped;
    }

    final keys = HardwareKeyboard.instance;
    final signX = policy.flipX ? -1.0 : 1.0;
    final signY = policy.flipY ? -1.0 : 1.0;
    final totalX = horizontal
        ? _axisSigned(signX * (x - firstX) / measure.way(measure.width))
        : 0.0;
    final totalY = vertical
        ? _axisSigned(signY * (y - firstY) / measure.way(measure.height))
        : 0.0;
    return ProtoAxisSample(
      generation: _generation,
      revision: _revision,
      phase: phase,
      reason: reason,
      ratioX: horizontal
          ? ratio((x - measure.left) / measure.width, policy.flipX)
          : 0.0,
      ratioY: vertical
          ? ratio((y - measure.top) / measure.height, policy.flipY)
          : 0.0,
      deltaX: horizontal
          ? _axisSigned(signX * (x - previousX) / measure.way(measure.width))
          : 0.0,
      deltaY: vertical
          ? _axisSigned(signY * (y - previousY) / measure.way(measure.height))
          : 0.0,
      totalX: totalX,
      totalY: totalY,
      velocityX: endsAt == null ? 0 : held!.traceX.end(endsAt, totalX),
      velocityY: endsAt == null ? 0 : held!.traceY.end(endsAt, totalY),
      layoutProgress: phase == 'start' ? measure.progress : -1,
      originIndex: origin,
      x: x - measure.regionLeft,
      y: y - measure.regionTop,
      distanceX: x - firstX,
      distanceY: y - firstY,
      pointerType: press.type,
      pressCount: press.count,
      altKey: keys.isAltPressed,
      ctrlKey: keys.isControlPressed,
      metaKey: keys.isMetaPressed,
      shiftKey: keys.isShiftPressed,
    );
  }

  ProtoAxisSample _cancelSample(ProtoAxisSample last, String reason) =>
      ProtoAxisSample(
        generation: last.generation,
        revision: last.revision,
        phase: 'cancel',
        reason: reason,
        ratioX: last.ratioX,
        ratioY: last.ratioY,
        deltaX: 0,
        deltaY: 0,
        totalX: last.totalX,
        totalY: last.totalY,
        originIndex: last.originIndex,
        x: last.x,
        y: last.y,
        distanceX: last.distanceX,
        distanceY: last.distanceY,
        pointerType: last.pointerType,
        pressCount: last.pressCount,
        altKey: last.altKey,
        ctrlKey: last.ctrlKey,
        metaKey: last.metaKey,
        shiftKey: last.shiftKey,
      );

  void _emit(ProtoAxisSample sample) {
    if (_disposed) return;
    widget.onSample(sample);
  }

  _ProtoAxisContact _openContact(
    int pointer,
    _ProtoAxisPress press,
    _ProtoAxisPolicy policy,
    _ProtoAxisMeasure measure,
    double origin,
    double x,
    double y,
  ) {
    final start = _sample(
      press: press,
      policy: policy,
      measure: measure,
      phase: 'start',
      reason: '',
      firstX: x,
      firstY: y,
      previousX: x,
      previousY: y,
      x: x,
      y: y,
      origin: origin,
    );
    return _ProtoAxisContact(
      pointer: pointer,
      press: press,
      policy: policy,
      measure: measure,
      firstX: x,
      firstY: y,
      x: x,
      y: y,
      last: start,
    );
  }

  bool _openPending(_ProtoAxisPending pending) {
    if (pending.invalidated) return false;
    final mode = _mode();
    final config = _config(mode);
    if (config.disabled || !pending.policy.sameAs(config.policy)) return false;
    final now = _measure(pending.policy.mode);
    if (now == null) return false;
    if (!now.sameParts(pending.measure)) return false;
    if (_cancelsOnBasisChange && !now.sameBasis(pending.measure)) return false;
    final contact = _openContact(
      pending.pointer,
      pending.press,
      pending.policy,
      pending.measure,
      pending.origin,
      pending.downX,
      pending.downY,
    );
    _contact = contact;
    _emit(contact.last);
    _scheduleCheck();
    return true;
  }

  String? _invalidation(_ProtoAxisContact held) {
    final config = _config(_mode());
    if (config.disabled) return 'disabled';
    if (!held.policy.sameAs(config.policy)) return 'configuration-changed';
    final now = _measure(held.policy.mode);
    if (now == null) return 'invalid-geometry';
    if (!now.sameParts(held.measure)) return 'target-replaced';
    if (_cancelsOnBasisChange && !now.sameBasis(held.measure)) {
      return 'basis-changed';
    }
    return null;
  }

  void _cancel(String reason) {
    final held = _contact;
    if (held == null) return;
    _contact = null;
    _emit(_cancelSample(held.last, reason));
  }

  void _follow(
    _ProtoAxisContact held,
    Offset position,
    Duration at, {
    required bool finish,
  }) {
    final reason = _invalidation(held);
    if (reason != null) {
      _cancel(reason);
      return;
    }
    final x = position.dx;
    final y = position.dy;
    final sample = _sample(
      press: held.press,
      policy: held.policy,
      measure: held.measure,
      phase: finish ? 'end' : 'move',
      reason: '',
      firstX: held.firstX,
      firstY: held.firstY,
      previousX: held.x,
      previousY: held.y,
      x: x,
      y: y,
      origin: held.last.originIndex,
      endsAt: finish ? at : null,
      held: held,
    );
    held.x = x;
    held.y = y;
    held.last = sample;
    if (finish) {
      _contact = null;
    } else {
      held.traceX.move(at, sample.totalX);
      held.traceY.move(at, sample.totalY);
    }
    _emit(sample);
  }

  void _decidePending(_ProtoAxisPending pending, Offset position) {
    if (pending.verdict != _AxisDirection.pending) return;
    pending.verdict = _recognizeAxisDirection(
      pending.horizontal,
      position.dx - pending.downX,
      position.dy - pending.downY,
    );
  }

  void _acceptPending(
    _ProtoAxisPending pending,
    Offset position,
    Duration at, {
    required bool finish,
  }) {
    final verdict = pending.verdict;
    if (verdict == _AxisDirection.accept || verdict == _AxisDirection.yield) {
      widget.controller._pressSuppressed = true;
    }
    if (verdict == _AxisDirection.accept) {
      final opened = _openPending(pending);
      _pending = null;
      if (opened) {
        final held = _contact;
        if (held != null) {
          _follow(held, position, at, finish: finish);
        }
      }
      return;
    }
    _pending = null;
  }

  void _handlePointerDown(PointerDownEvent event) {
    if (_disposed || !mounted) return;
    if (_pending != null || _contact != null) return;
    if (event.kind == PointerDeviceKind.mouse &&
        (event.buttons & kPrimaryButton) == 0) {
      return;
    }
    widget.controller._pressSuppressed = false;
    final mode = _mode();
    final config = _config(mode);
    if (config.disabled) return;
    final measure = _measure(mode);
    if (measure == null) return;
    final x = event.position.dx;
    final y = event.position.dy;
    if (!x.isFinite || !y.isFinite) return;
    final origin = _originAt(event.position, measure.origins);
    if (widget.activation == ProtoAxisActivation.directional) {
      _pending = _ProtoAxisPending(
        pointer: event.pointer,
        press: _press(event),
        downX: x,
        downY: y,
        policy: config.policy,
        measure: measure,
        horizontal: mode != 'vertical',
        origin: origin,
      );
      _scheduleCheck();
      return;
    }
    final contact = _openContact(
      event.pointer,
      _press(event),
      config.policy,
      measure,
      origin,
      x,
      y,
    );
    _contact = contact;
    _emit(contact.last);
    _scheduleCheck();
  }

  void _handlePointerMove(PointerMoveEvent event) {
    final pending = _pending;
    if (pending != null && pending.pointer == event.pointer) {
      _decidePending(pending, event.position);
      if (pending.verdict != _AxisDirection.pending) {
        _acceptPending(pending, event.position, event.timeStamp, finish: false);
      }
      return;
    }
    final held = _contact;
    if (held != null && held.pointer == event.pointer) {
      _follow(held, event.position, event.timeStamp, finish: false);
    }
  }

  void _handlePointerUp(PointerUpEvent event) {
    final pending = _pending;
    if (pending != null && pending.pointer == event.pointer) {
      _decidePending(pending, event.position);
      _acceptPending(pending, event.position, event.timeStamp, finish: true);
      return;
    }
    final held = _contact;
    if (held != null && held.pointer == event.pointer) {
      _follow(held, event.position, event.timeStamp, finish: true);
    }
  }

  void _handlePointerCancel(PointerCancelEvent event) {
    final pending = _pending;
    if (pending != null && pending.pointer == event.pointer) {
      _pending = null;
      widget.controller._pressSuppressed = false;
      return;
    }
    final held = _contact;
    if (held != null && held.pointer == event.pointer) {
      _contact = null;
      widget.controller._pressSuppressed = false;
      _emit(_cancelSample(held.last, 'pointercancel'));
    }
  }

  void _checkActive() {
    final pending = _pending;
    if (pending != null && !pending.invalidated) {
      final mode = _mode();
      final config = _config(mode);
      if (config.disabled || !pending.policy.sameAs(config.policy)) {
        pending.invalidated = true;
      } else {
        final now = _measure(pending.policy.mode);
        if (now == null ||
            !now.sameParts(pending.measure) ||
            (_cancelsOnBasisChange && !now.sameBasis(pending.measure))) {
          pending.invalidated = true;
        }
      }
    }
    final held = _contact;
    if (held == null) return;
    final reason = _invalidation(held);
    if (reason != null) _cancel(reason);
  }

  void _scheduleCheck() {
    if (_checkScheduled || _disposed || !mounted) return;
    _checkScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _checkScheduled = false;
      if (_disposed || !mounted) return;
      _checkActive();
      if (_contact != null || (_pending != null && !_pending!.invalidated)) {
        _scheduleCheck();
      }
    });
  }

  @override
  Widget build(BuildContext context) => Listener(
    key: _rootKey,
    behavior: HitTestBehavior.opaque,
    onPointerDown: _handlePointerDown,
    onPointerMove: _handlePointerMove,
    onPointerUp: _handlePointerUp,
    onPointerCancel: _handlePointerCancel,
    child: widget.child,
  );
}

const _namedColors = <String, int>{
  'aliceblue': 0xFFF0F8FF,
  'antiquewhite': 0xFFFAEBD7,
  'aqua': 0xFF00FFFF,
  'aquamarine': 0xFF7FFFD4,
  'azure': 0xFFF0FFFF,
  'beige': 0xFFF5F5DC,
  'bisque': 0xFFFFE4C4,
  'black': 0xFF000000,
  'blanchedalmond': 0xFFFFEBCD,
  'blue': 0xFF0000FF,
  'blueviolet': 0xFF8A2BE2,
  'brown': 0xFFA52A2A,
  'burlywood': 0xFFDEB887,
  'cadetblue': 0xFF5F9EA0,
  'chartreuse': 0xFF7FFF00,
  'chocolate': 0xFFD2691E,
  'coral': 0xFFFF7F50,
  'cornflowerblue': 0xFF6495ED,
  'cornsilk': 0xFFFFF8DC,
  'crimson': 0xFFDC143C,
  'cyan': 0xFF00FFFF,
  'darkblue': 0xFF00008B,
  'darkcyan': 0xFF008B8B,
  'darkgoldenrod': 0xFFB8860B,
  'darkgray': 0xFFA9A9A9,
  'darkgreen': 0xFF006400,
  'darkgrey': 0xFFA9A9A9,
  'darkkhaki': 0xFFBDB76B,
  'darkmagenta': 0xFF8B008B,
  'darkolivegreen': 0xFF556B2F,
  'darkorange': 0xFFFF8C00,
  'darkorchid': 0xFF9932CC,
  'darkred': 0xFF8B0000,
  'darksalmon': 0xFFE9967A,
  'darkseagreen': 0xFF8FBC8F,
  'darkslateblue': 0xFF483D8B,
  'darkslategray': 0xFF2F4F4F,
  'darkslategrey': 0xFF2F4F4F,
  'darkturquoise': 0xFF00CED1,
  'darkviolet': 0xFF9400D3,
  'deeppink': 0xFFFF1493,
  'deepskyblue': 0xFF00BFFF,
  'dimgray': 0xFF696969,
  'dimgrey': 0xFF696969,
  'dodgerblue': 0xFF1E90FF,
  'firebrick': 0xFFB22222,
  'floralwhite': 0xFFFFFAF0,
  'forestgreen': 0xFF228B22,
  'fuchsia': 0xFFFF00FF,
  'gainsboro': 0xFFDCDCDC,
  'ghostwhite': 0xFFF8F8FF,
  'gold': 0xFFFFD700,
  'goldenrod': 0xFFDAA520,
  'gray': 0xFF808080,
  'green': 0xFF008000,
  'greenyellow': 0xFFADFF2F,
  'grey': 0xFF808080,
  'honeydew': 0xFFF0FFF0,
  'hotpink': 0xFFFF69B4,
  'indianred': 0xFFCD5C5C,
  'indigo': 0xFF4B0082,
  'ivory': 0xFFFFFFF0,
  'khaki': 0xFFF0E68C,
  'lavender': 0xFFE6E6FA,
  'lavenderblush': 0xFFFFF0F5,
  'lawngreen': 0xFF7CFC00,
  'lemonchiffon': 0xFFFFFACD,
  'lightblue': 0xFFADD8E6,
  'lightcoral': 0xFFF08080,
  'lightcyan': 0xFFE0FFFF,
  'lightgoldenrodyellow': 0xFFFAFAD2,
  'lightgray': 0xFFD3D3D3,
  'lightgreen': 0xFF90EE90,
  'lightgrey': 0xFFD3D3D3,
  'lightpink': 0xFFFFB6C1,
  'lightsalmon': 0xFFFFA07A,
  'lightseagreen': 0xFF20B2AA,
  'lightskyblue': 0xFF87CEFA,
  'lightslategray': 0xFF778899,
  'lightslategrey': 0xFF778899,
  'lightsteelblue': 0xFFB0C4DE,
  'lightyellow': 0xFFFFFFE0,
  'lime': 0xFF00FF00,
  'limegreen': 0xFF32CD32,
  'linen': 0xFFFAF0E6,
  'magenta': 0xFFFF00FF,
  'maroon': 0xFF800000,
  'mediumaquamarine': 0xFF66CDAA,
  'mediumblue': 0xFF0000CD,
  'mediumorchid': 0xFFBA55D3,
  'mediumpurple': 0xFF9370DB,
  'mediumseagreen': 0xFF3CB371,
  'mediumslateblue': 0xFF7B68EE,
  'mediumspringgreen': 0xFF00FA9A,
  'mediumturquoise': 0xFF48D1CC,
  'mediumvioletred': 0xFFC71585,
  'midnightblue': 0xFF191970,
  'mintcream': 0xFFF5FFFA,
  'mistyrose': 0xFFFFE4E1,
  'moccasin': 0xFFFFE4B5,
  'navajowhite': 0xFFFFDEAD,
  'navy': 0xFF000080,
  'oldlace': 0xFFFDF5E6,
  'olive': 0xFF808000,
  'olivedrab': 0xFF6B8E23,
  'orange': 0xFFFFA500,
  'orangered': 0xFFFF4500,
  'orchid': 0xFFDA70D6,
  'palegoldenrod': 0xFFEEE8AA,
  'palegreen': 0xFF98FB98,
  'paleturquoise': 0xFFAFEEEE,
  'palevioletred': 0xFFDB7093,
  'papayawhip': 0xFFFFEFD5,
  'peachpuff': 0xFFFFDAB9,
  'peru': 0xFFCD853F,
  'pink': 0xFFFFC0CB,
  'plum': 0xFFDDA0DD,
  'powderblue': 0xFFB0E0E6,
  'purple': 0xFF800080,
  'rebeccapurple': 0xFF663399,
  'red': 0xFFFF0000,
  'rosybrown': 0xFFBC8F8F,
  'royalblue': 0xFF4169E1,
  'saddlebrown': 0xFF8B4513,
  'salmon': 0xFFFA8072,
  'sandybrown': 0xFFF4A460,
  'seagreen': 0xFF2E8B57,
  'seashell': 0xFFFFF5EE,
  'sienna': 0xFFA0522D,
  'silver': 0xFFC0C0C0,
  'skyblue': 0xFF87CEEB,
  'slateblue': 0xFF6A5ACD,
  'slategray': 0xFF708090,
  'slategrey': 0xFF708090,
  'snow': 0xFFFFFAFA,
  'springgreen': 0xFF00FF7F,
  'steelblue': 0xFF4682B4,
  'tan': 0xFFD2B48C,
  'teal': 0xFF008080,
  'thistle': 0xFFD8BFD8,
  'tomato': 0xFFFF6347,
  'turquoise': 0xFF40E0D0,
  'violet': 0xFFEE82EE,
  'wheat': 0xFFF5DEB3,
  'white': 0xFFFFFFFF,
  'whitesmoke': 0xFFF5F5F5,
  'yellow': 0xFFFFFF00,
  'yellowgreen': 0xFF9ACD32,
};
