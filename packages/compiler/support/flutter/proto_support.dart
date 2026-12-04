/// What a Flutter component printed by the Proto UI compiler probe needs and
/// Flutter lacks: reentrant action ordering, token and commit equality, nominal
/// Context providers over InheritedWidget, owned async task scheduling, and a
/// theme for style tokens.
library;

import 'dart:async';
import 'dart:collection';

import 'package:flutter/widgets.dart';

/// What a dispatched action reports.
sealed class ActionDispatch {
  const ActionDispatch();

  /// The status name every host uses.
  String get status;
}

sealed class ActionResult extends ActionDispatch {
  const ActionResult();
}

final class ActionCommitted extends ActionResult {
  const ActionCommitted();

  @override
  String get status => 'committed';
}

final class ActionFailed extends ActionResult {
  const ActionFailed(this.reason);

  final String reason;

  @override
  String get status => 'failed';
}

final class ActionDisposed extends ActionResult {
  const ActionDisposed();

  @override
  String get status => 'disposed';
}

final class ActionEffectFailed extends ActionResult {
  const ActionEffectFailed(this.errors);

  final List<Object> errors;

  @override
  String get status => 'effect-failed';
}

/// The action waits for the one that is running.
final class ActionQueued extends ActionDispatch {
  const ActionQueued(this.completion);

  final Future<ActionResult> completion;

  @override
  String get status => 'queued';
}

class _Pending {
  _Pending(this.execute);

  final ActionResult Function() execute;
  final Completer<ActionResult> completer = Completer<ActionResult>();
}

bool _running = false;
final Queue<_Pending> _pending = Queue<_Pending>();

/// Run an action now, or queue it behind the action that is running. A listener
/// that dispatches again therefore reads what the first action published.
ActionDispatch dispatchAction(State owner, ActionResult Function() action) {
  if (!owner.mounted) return const ActionDisposed();
  ActionResult execute() => owner.mounted ? action() : const ActionDisposed();
  if (_running) {
    final job = _Pending(execute);
    _pending.add(job);
    return ActionQueued(job.completer.future);
  }
  _running = true;
  try {
    return execute();
  } finally {
    try {
      while (_pending.isNotEmpty) {
        final job = _pending.removeFirst();
        try {
          job.completer.complete(job.execute());
        } catch (error, stack) {
          job.completer.completeError(error, stack);
        }
      }
    } finally {
      _running = false;
    }
  }
}

/// Deliver the one effect of a segment whose writes are already published. A
/// listener's failure is the action's result and cannot undo the publication.
ActionResult sendSignal<T>(ValueChanged<T>? listener, T value) {
  try {
    listener?.call(value);
  } catch (error) {
    return ActionEffectFailed([error]);
  }
  return const ActionCommitted();
}

ActionResult sendEvent(VoidCallback? listener) {
  try {
    listener?.call();
  } catch (error) {
    return ActionEffectFailed([error]);
  }
  return const ActionCommitted();
}

/// Deliver ordered post-commit effects after state publication. If an earlier
/// listener disposes the owner, remaining effects stop and report disposal.
ActionResult sendSignals(State owner, List<void Function()> effects) {
  List<Object>? errors;
  for (final effect in effects) {
    if (!owner.mounted) {
      (errors ??= []).add(StateError('This component has been disposed.'));
      break;
    }
    try {
      effect();
    } catch (error) {
      (errors ??= []).add(error);
    }
  }
  return errors == null ? const ActionCommitted() : ActionEffectFailed(errors);
}

/// Element-by-element equality for style token lists and optional token lists.
bool sameTokens(List<String>? left, List<String>? right) {
  if (identical(left, right)) return true;
  if (left == null || right == null || left.length != right.length) {
    return false;
  }
  for (var index = 0; index < left.length; index++) {
    if (left[index] != right[index]) return false;
  }
  return true;
}

/// Reactive commit-sameness for numbers (`Object.is` semantics: `NaN` matches
/// `NaN`, while `+0.0` and `-0.0` remain distinct).
bool sameNumber(double left, double right) {
  if (left.isNaN && right.isNaN) return true;
  if (left == 0.0 && right == 0.0) return left.isNegative == right.isNegative;
  return left == right;
}

/// A press or `created` hook has no return channel, so a failure goes to the
/// host's error path.
void observeNativeAction(ActionDispatch outcome) {
  switch (outcome) {
    case ActionCommitted():
      return;
    case ActionDisposed():
      throw StateError('This component has been disposed.');
    case ActionFailed(:final reason):
      throw StateError('The action failed: $reason');
    case ActionEffectFailed(:final errors):
      throw StateError('Post-commit delivery failed: $errors');
    case ActionQueued(:final completion):
      unawaited(completion.then(observeNativeAction));
  }
}

/// Thrown when a component consumes a nominal Context key with no ancestor
/// provider for that exact key.
final class MissingProviderError extends Error {
  MissingProviderError(this.key, this.origin);

  final ProtoContextKey<Object?, Object?> key;
  final String origin;

  String get code => 'missing-provider';
  String get debugName => key.debugName;

  @override
  String toString() =>
      '$origin: required Context "${key.debugName}" has no matching provider.';
}

/// A resolved Context binding carrying both the current frame snapshot and a
/// live reader for imperative projections, actions, and resumed task segments.
final class ProtoContextSource<T> {
  const ProtoContextSource({required this.snapshot, required this.read});

  final T snapshot;
  final T Function() read;
}

/// Mutable external Context source for host code mounting Proto UI subtrees.
final class ProtoContextController<K, T> extends ChangeNotifier {
  ProtoContextController._(this.key, T initial) : _value = initial;

  final ProtoContextKey<K, T> key;
  T _value;

  T get value => _value;

  void publish(T next) {
    if (key.same(_value, next)) return;
    _value = next;
    notifyListeners();
  }
}

/// Nominal Context key parameterized by a unique marker type [K] so two keys
/// with the same [debugName] and value type [T] occupy distinct slots in
/// Flutter's InheritedElement table.
final class ProtoContextKey<K, T> {
  const ProtoContextKey(this.debugName, this.same);

  final String debugName;
  final bool Function(T left, T right) same;

  ProtoContextController<K, T> createProvider(T initial) =>
      ProtoContextController<K, T>._(this, initial);

  Widget provide({
    Key? key,
    required ProtoContextController<K, T> provider,
    required Widget child,
  }) {
    return ListenableBuilder(
      key: key,
      listenable: provider,
      child: child,
      builder: (context, subtree) => ProtoContextProvider<K, T>(
        contextKey: this,
        sourceToken: provider,
        snapshot: provider.value,
        read: () => provider.value,
        child: subtree!,
      ),
    );
  }

  Widget provideValue({
    Key? key,
    Object? sourceToken,
    required T value,
    T Function()? read,
    required Widget child,
  }) {
    return ProtoContextProvider<K, T>(
      key: key,
      contextKey: this,
      sourceToken: sourceToken,
      snapshot: value,
      read: read ?? () => value,
      child: child,
    );
  }

  ProtoContextSource<T> readOnce(BuildContext context, String origin) {
    final provider = context
        .getInheritedWidgetOfExactType<ProtoContextProvider<K, T>>();
    if (provider == null) throw MissingProviderError(this, origin);
    return provider.source;
  }

  ProtoContextSource<T> depend(BuildContext context, String origin) {
    final provider = context
        .dependOnInheritedWidgetOfExactType<ProtoContextProvider<K, T>>();
    if (provider == null) throw MissingProviderError(this, origin);
    return provider.source;
  }
}

/// InheritedWidget backing one nominal [ProtoContextKey].
final class ProtoContextProvider<K, T> extends InheritedWidget {
  ProtoContextProvider({
    super.key,
    required this.contextKey,
    required this.sourceToken,
    required this.snapshot,
    required T Function() read,
    required super.child,
  }) : source = ProtoContextSource<T>(snapshot: snapshot, read: read);

  final ProtoContextKey<K, T> contextKey;
  final Object? sourceToken;
  final T snapshot;
  final ProtoContextSource<T> source;

  @override
  bool updateShouldNotify(ProtoContextProvider<K, T> oldWidget) =>
      !identical(oldWidget.sourceToken, sourceToken) ||
      !contextKey.same(oldWidget.snapshot, snapshot);
}

enum TaskPolicy { latest, parallel, serial }

sealed class TaskOutcome<T> {
  const TaskOutcome();

  String get status;
}

final class TaskCompleted<T> extends TaskOutcome<T> {
  const TaskCompleted(this.value);

  final T value;

  @override
  String get status => 'completed';
}

final class TaskCancelled<T> extends TaskOutcome<T> {
  const TaskCancelled();

  @override
  String get status => 'cancelled';
}

final class TaskSuperseded<T> extends TaskOutcome<T> {
  const TaskSuperseded();

  @override
  String get status => 'superseded';
}

final class TaskOwnerEnded<T> extends TaskOutcome<T> {
  const TaskOwnerEnded();

  @override
  String get status => 'owner-ended';
}

final class TaskFailed<T> extends TaskOutcome<T> {
  const TaskFailed(this.reason);

  final String reason;

  @override
  String get status => 'failed';
}

final class TaskEffectFailed<T> extends TaskOutcome<T> {
  const TaskEffectFailed(this.errors);

  final List<Object> errors;

  @override
  String get status => 'effect-failed';
}

/// Reported to [FlutterError.reportError] when a started task fails in an
/// authored segment.
final class TaskActionFailure implements Exception {
  const TaskActionFailure(this.reason);

  final String reason;

  @override
  String toString() => 'The task segment failed: $reason';
}

final class TaskInvocation<T> {
  const TaskInvocation(this.id, this.completion);

  final Object id;
  final Future<TaskOutcome<T>> completion;
}

sealed class TaskStep<T> {
  const TaskStep();
}

final class TaskStepComplete<T> extends TaskStep<T> {
  const TaskStepComplete(this.value);

  final T value;
}

final class TaskStepFailed<T> extends TaskStep<T> {
  const TaskStepFailed(this.reason);

  final String reason;
}

final class TaskStepEffectFailed<T> extends TaskStep<T> {
  const TaskStepEffectFailed(this.errors);

  final List<Object> errors;
}

sealed class TaskStepPending<T> extends TaskStep<T> {
  const TaskStepPending();

  void attach(
    void Function(TaskStep<T> Function() next) onValue,
    void Function(Object error, StackTrace stack) onError,
    void Function(void Function() detach) registerDetach,
  );
}

final class TaskStepWait<T, V> extends TaskStepPending<T> {
  const TaskStepWait(this.command, this.resume);

  final Future<V> Function() command;
  final TaskStep<T> Function(V value) resume;

  @override
  void attach(
    void Function(TaskStep<T> Function() next) onValue,
    void Function(Object error, StackTrace stack) onError,
    void Function(void Function() detach) registerDetach,
  ) {
    var active = true;
    registerDetach(() {
      active = false;
    });
    try {
      command().then(
        (value) {
          if (!active) return;
          active = false;
          onValue(() => resume(value));
        },
        onError: (Object error, StackTrace stack) {
          if (!active) return;
          active = false;
          onError(error, stack);
        },
      );
    } catch (error, stack) {
      if (!active) return;
      active = false;
      onError(error, stack);
    }
  }
}

class _ActiveTask<T> {
  _ActiveTask(this.id, this.first);

  final Object id;
  TaskStep<T> Function()? first;
  void Function()? detach;
  bool settled = false;
  final Completer<TaskOutcome<T>> completer = Completer<TaskOutcome<T>>();
}

/// Per-declaration owned async task scheduler enforcing `latest`, `parallel`,
/// and `serial` policies as well as owner disposal retirement.
final class OwnedTaskGroup<T> {
  OwnedTaskGroup(this.owner, this.policy);

  final State owner;
  final TaskPolicy policy;
  final LinkedHashMap<Object, _ActiveTask<T>> _invocations =
      LinkedHashMap<Object, _ActiveTask<T>>();
  Object? _serial;
  bool _advancing = false;
  bool _disposed = false;

  TaskInvocation<T> start(TaskStep<T> Function() first) {
    if (_disposed || !owner.mounted) {
      return TaskInvocation<T>(
        Object(),
        Future<TaskOutcome<T>>.value(TaskOwnerEnded<T>()),
      );
    }
    final id = Object();
    final invocation = _ActiveTask<T>(id, first);
    final previous = policy == TaskPolicy.latest && _invocations.isNotEmpty
        ? _invocations.values.first
        : null;
    _invocations[id] = invocation;
    if (previous != null) {
      _finish(previous, TaskSuperseded<T>());
    }
    if (policy == TaskPolicy.serial) {
      _advance();
    } else {
      _begin(invocation);
    }
    return TaskInvocation<T>(id, invocation.completer.future);
  }

  void cancel([Object? id]) {
    if (id == null) {
      _stopAll(TaskCancelled<T>());
    } else {
      final invocation = _invocations[id];
      if (invocation != null) {
        _finish(invocation, TaskCancelled<T>());
      }
    }
  }

  void dispose() {
    _disposed = true;
    _stopAll(TaskOwnerEnded<T>());
  }

  void _begin(_ActiveTask<T> invocation) {
    final first = invocation.first;
    if (first == null) return;
    invocation.first = null;
    _run(invocation, first);
  }

  void _advance() {
    if (policy != TaskPolicy.serial || _advancing || _serial != null) return;
    _advancing = true;
    try {
      while (_serial == null && _invocations.isNotEmpty) {
        final next = _invocations.values.first;
        _serial = next.id;
        _begin(next);
      }
    } finally {
      _advancing = false;
    }
  }

  void _run(_ActiveTask<T> invocation, TaskStep<T> Function() segment) {
    void observe(ActionResult result) {
      if (result is ActionDisposed) {
        dispose();
        _finish(invocation, TaskOwnerEnded<T>());
      } else if (result is ActionFailed) {
        _finish(invocation, TaskFailed<T>(result.reason));
      } else if (result is ActionEffectFailed) {
        _finish(invocation, TaskEffectFailed<T>(result.errors));
      }
    }

    try {
      final outcome = dispatchAction(owner, () {
        if (_disposed || !_invocations.containsKey(invocation.id)) {
          return const ActionCommitted();
        }
        late final TaskStep<T> step;
        try {
          step = segment();
        } catch (_) {
          _withdraw(invocation);
          _advance();
          rethrow;
        }
        if (!_invocations.containsKey(invocation.id)) {
          return const ActionCommitted();
        }
        switch (step) {
          case TaskStepComplete<T>(:final value):
            _finish(invocation, TaskCompleted<T>(value));
            return const ActionCommitted();
          case TaskStepFailed<T>(:final reason):
            _finish(invocation, TaskFailed<T>(reason));
            return const ActionCommitted();
          case TaskStepEffectFailed<T>(:final errors):
            _finish(invocation, TaskEffectFailed<T>(errors));
            return const ActionCommitted();
          case final TaskStepPending<T> wait:
            wait.attach(
              (next) {
                invocation.detach = null;
                _run(invocation, next);
              },
              (error, stack) {
                invocation.detach = null;
                _failDefect(invocation, error, stack);
              },
              (detach) {
                invocation.detach = detach;
              },
            );
            return const ActionCommitted();
        }
      });
      if (outcome is ActionQueued) {
        unawaited(
          outcome.completion.then(
            observe,
            onError: (Object e, StackTrace s) {
              _failDefect(invocation, e, s);
            },
          ),
        );
      } else if (outcome is ActionResult) {
        observe(outcome);
      }
    } catch (error, stack) {
      _failDefect(invocation, error, stack);
    }
  }

  void _withdraw(_ActiveTask<T> invocation) {
    _invocations.remove(invocation.id);
    if (identical(_serial, invocation.id)) {
      _serial = null;
    }
    invocation.first = null;
    final detach = invocation.detach;
    invocation.detach = null;
    detach?.call();
  }

  void _finish(_ActiveTask<T> invocation, TaskOutcome<T> outcome) {
    if (invocation.settled) return;
    invocation.settled = true;
    _withdraw(invocation);
    invocation.completer.complete(outcome);
    _advance();
  }

  void _failDefect(_ActiveTask<T> invocation, Object error, StackTrace stack) {
    if (invocation.settled) return;
    invocation.settled = true;
    _withdraw(invocation);
    invocation.completer.completeError(error, stack);
    _advance();
  }

  void _stopAll(TaskOutcome<T> outcome) {
    final current = _invocations.values.toList(growable: false);
    for (final invocation in current) {
      if (invocation.settled) continue;
      invocation.settled = true;
      _withdraw(invocation);
      invocation.completer.complete(outcome);
    }
  }
}

/// Observe an owned task started from an action or task segment, reporting
/// asynchronous segment failures and defects to [FlutterError.reportError].
void observeNativeTask<T>(TaskInvocation<T> task) {
  unawaited(
    task.completion.then(
      (outcome) {
        switch (outcome) {
          case TaskFailed<T>(:final reason):
            FlutterError.reportError(
              FlutterErrorDetails(
                exception: TaskActionFailure(reason),
                library: 'proto_ui',
              ),
            );
          case TaskEffectFailed<T>(:final errors):
            FlutterError.reportError(
              FlutterErrorDetails(
                exception: StateError(
                  'Post-commit task delivery failed: $errors',
                ),
                library: 'proto_ui',
              ),
            );
          case TaskCompleted<T>():
          case TaskCancelled<T>():
          case TaskSuperseded<T>():
          case TaskOwnerEnded<T>():
            return;
        }
      },
      onError: (Object error, StackTrace stackTrace) {
        FlutterError.reportError(
          FlutterErrorDetails(
            exception: error,
            stack: stackTrace,
            library: 'proto_ui',
          ),
        );
      },
    ),
  );
}

/// The application's meaning for style tokens. Flutter has no class names, so
/// the host says how a list of tokens dresses a widget.
class TokenTheme extends InheritedWidget {
  const TokenTheme({super.key, required this.style, required super.child});

  final Widget Function(List<String> tokens, Widget child) style;

  static TokenTheme? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<TokenTheme>();

  @override
  bool updateShouldNotify(TokenTheme oldWidget) => style != oldWidget.style;
}

/// Dresses its child by the ambient [TokenTheme], or leaves it as it is.
class TokenStyle extends StatelessWidget {
  const TokenStyle({super.key, required this.tokens, required this.child});

  final List<String> tokens;
  final Widget child;

  @override
  Widget build(BuildContext context) =>
      TokenTheme.maybeOf(context)?.style(tokens, child) ?? child;
}
