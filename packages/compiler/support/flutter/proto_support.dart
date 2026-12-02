/// What a Flutter component printed by the Proto UI compiler probe needs and
/// Flutter lacks: the order of reentrant actions, token equality, and a theme
/// for style tokens.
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

/// A press has no return channel, so a failure goes to the host's error path.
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
