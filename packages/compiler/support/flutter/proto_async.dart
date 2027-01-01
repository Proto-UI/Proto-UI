/// Native scheduling primitives. Generated Dart owns every write and effect boundary.
library;

import 'dart:async';
import 'dart:collection';

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

final class ProtoActionFailure implements Exception {
  const ProtoActionFailure(this.reason);
  final String reason;
  @override
  String toString() => 'ProtoActionFailure: $reason';
}

final class ProtoOwnerEnded implements Exception {
  const ProtoOwnerEnded();
  @override
  String toString() => 'ProtoOwnerEnded';
}

final class ProtoPostCommitFailure<T> implements Exception {
  ProtoPostCommitFailure(Iterable<Object> errors, this.value)
    : errors = List.unmodifiable(errors);
  final List<Object> errors;
  final T? value;
  @override
  String toString() => 'ProtoPostCommitFailure: $errors';
}

enum ProtoActionStatus { completed, failed, effectFailed, ownerEnded, defect }

final class ProtoActionOutcome<T> {
  const ProtoActionOutcome(this.status, {this.value, this.error, this.stack});
  final ProtoActionStatus status;
  final T? value;
  final Object? error;
  final StackTrace? stack;
}

/// A queued invocation has no immediate value; its typed outcome remains observable.
final class ProtoActionDispatch<T> {
  ProtoActionDispatch.completed(T value)
    : queued = false,
      outcome = ProtoActionOutcome(ProtoActionStatus.completed, value: value),
      completion = Future.value(
        ProtoActionOutcome(ProtoActionStatus.completed, value: value),
      );
  ProtoActionDispatch.ended()
    : queued = false,
      outcome = const ProtoActionOutcome(ProtoActionStatus.ownerEnded),
      completion = Future.value(
        const ProtoActionOutcome(ProtoActionStatus.ownerEnded),
      );
  ProtoActionDispatch.queued(this.completion) : queued = true, outcome = null;
  final bool queued;
  final ProtoActionOutcome<T>? outcome;
  final Future<ProtoActionOutcome<T>> completion;
}

ProtoActionOutcome<T> _actionFailure<T>(Object error, StackTrace stack) =>
    ProtoActionOutcome(
      error is ProtoActionFailure
          ? ProtoActionStatus.failed
          : error is ProtoPostCommitFailure
          ? ProtoActionStatus.effectFailed
          : ProtoActionStatus.defect,
      error: error,
      stack: stack,
      value: error is ProtoPostCommitFailure<T> ? error.value : null,
    );

void _report(Object error, StackTrace stack) => FlutterError.reportError(
  FlutterErrorDetails(exception: error, stack: stack, library: 'proto_ui'),
);

typedef _Entry = ({void Function() run, void Function() end});

/// Whether widgets build, or mount for the first time before any frame.
bool get _building =>
    SchedulerBinding.instance.schedulerPhase ==
        SchedulerPhase.persistentCallbacks ||
    !WidgetsBinding.instance.isRootWidgetAttached;

final Queue<void Function()> _frameWork = Queue();

/// Runs [work] at the end of the frame, in the order it was asked for.
void protoAfterFrame(void Function() work) {
  _frameWork.add(work);
  WidgetsBinding.instance.addPostFrameCallback((_) => protoFinishFrame());
}

/// Runs what [protoAfterFrame] still holds. A check that compares parts calls this first, so it sees
/// them after their own updates.
void protoFinishFrame() {
  while (_frameWork.isNotEmpty) {
    try {
      _frameWork.removeFirst()();
    } catch (error, stack) {
      _report(error, stack);
    }
  }
}

/// How many components clean up after their last view. The tree is locked meanwhile.
int _cleanups = 0;

/// Serialize host reentry while the current segment finishes its ordered effects.
final class ProtoActionDispatcher {
  ProtoActionDispatcher(this.isAlive);
  final bool Function() isAlive;
  final Queue<_Entry> _queue = Queue();
  bool _running = false;
  bool _inPlace = false;
  int _waiting = 0;
  bool _disposed = false;
  List<Object>? _effectErrors;

  bool get alive => !_disposed && isAlive();

  ProtoActionDispatch<T> run<T>(
    T Function() body, {
    bool reportQueuedErrors = true,
  }) {
    if (!alive) return ProtoActionDispatch<T>.ended();
    if (!_inPlace && (_waiting > 0 || _cleanups > 0) && _building) {
      return _afterFrame(body, reportQueuedErrors);
    }
    if (_running) {
      final (dispatch, entry) = _entry(body, reportQueuedErrors);
      _queue.add(entry);
      return dispatch;
    }
    _running = true;
    try {
      return ProtoActionDispatch<T>.completed(_execute(body));
    } finally {
      _drain();
    }
  }

  ProtoActionDispatch<T> runSynchronous<T>(T Function() body) {
    if (!alive) return ProtoActionDispatch<T>.ended();
    final outer = _running;
    _running = true;
    try {
      return ProtoActionDispatch<T>.completed(_execute(body));
    } finally {
      if (!outer) _drain();
    }
  }

  /// [run] for a body that reads or calls other parts. While Flutter builds, they still move and
  /// none may repaint, so the body waits for the end of the frame. Entries that come after it in
  /// the same build wait behind it.
  ProtoActionDispatch<T> runWithParts<T>(T Function() body) =>
      alive && !_inPlace && _building ? _afterFrame(body, true) : run(body);

  /// Runs [last] now although a frame is in progress: its owner is gone after it. What it asks of
  /// other components waits for the end of the frame, because none may repaint before.
  void inPlace(void Function() last) {
    _inPlace = true;
    _cleanups++;
    try {
      last();
    } finally {
      _cleanups--;
      _inPlace = false;
    }
  }

  ProtoActionDispatch<T> _afterFrame<T>(T Function() body, bool report) {
    final (dispatch, entry) = _entry(body, report);
    _waiting++;
    protoAfterFrame(() {
      _waiting--;
      _queue.add(entry);
      if (_running) return;
      _running = true;
      _drain();
    });
    return dispatch;
  }

  (ProtoActionDispatch<T>, _Entry) _entry<T>(T Function() body, bool report) {
    final completion = Completer<ProtoActionOutcome<T>>();
    return (
      ProtoActionDispatch<T>.queued(completion.future),
      (
        run: () {
          try {
            completion.complete(
              ProtoActionOutcome(
                ProtoActionStatus.completed,
                value: _execute(body),
              ),
            );
          } catch (error, stack) {
            completion.complete(_actionFailure<T>(error, stack));
            if (report) _report(error, stack);
          }
        },
        end: () => completion.complete(
          const ProtoActionOutcome(ProtoActionStatus.ownerEnded),
        ),
      ),
    );
  }

  void _drain() {
    try {
      while (_queue.isNotEmpty) {
        final next = _queue.removeFirst();
        if (alive) {
          next.run();
        } else {
          next.end();
        }
      }
    } finally {
      _running = false;
    }
  }

  T _execute<T>(T Function() body) {
    final outer = _effectErrors;
    _effectErrors = [];
    try {
      final result = body();
      checkpoint<T>(result);
      return result;
    } finally {
      _effectErrors = outer;
    }
  }

  /// Effects are concrete generated calls. A failed delivery cannot hide later effects.
  void effect(void Function() delivery) {
    if (_effectErrors == null)
      throw StateError('Effect outside an active segment.');
    if (!alive) {
      _effectErrors!.add(const ProtoOwnerEnded());
      return;
    }
    try {
      delivery();
    } catch (error) {
      _effectErrors!.add(error);
    }
  }

  void checkpoint<T>([T? value]) {
    if (_effectErrors?.isNotEmpty ?? false) {
      throw ProtoPostCommitFailure<T>(_effectErrors!, value);
    }
  }

  void dispose() {
    _disposed = true;
    while (_queue.isNotEmpty) {
      _queue.removeFirst().end();
    }
  }
}

enum TaskPolicy { latest, parallel, serial }

enum ProtoTaskStatus {
  completed,
  cancelled,
  superseded,
  ownerEnded,
  failed,
  effectFailed,
  defect,
}

final class ProtoTaskOutcome<T> {
  const ProtoTaskOutcome(this.status, {this.value, this.error, this.stack});
  final ProtoTaskStatus status;
  final T? value;
  final Object? error;
  final StackTrace? stack;
}

/// An extern may return this Future to expose native cancellation without changing its value type.
final class ProtoCancellableFuture<T> implements Future<T> {
  ProtoCancellableFuture(this._future, this._cancel);
  final Future<T> _future;
  void Function()? _cancel;
  void cancel() {
    final cancel = _cancel;
    _cancel = null;
    cancel?.call();
  }

  ProtoCancellableFuture<S> map<S>(S Function(T) transform) =>
      ProtoCancellableFuture(_future.then(transform), cancel);

  @override
  Stream<T> asStream() => _future.asStream();
  @override
  Future<T> catchError(Function onError, {bool Function(Object)? test}) =>
      _future.catchError(onError, test: test);
  @override
  Future<R> then<R>(FutureOr<R> Function(T) onValue, {Function? onError}) =>
      _future.then(onValue, onError: onError);
  @override
  Future<T> timeout(Duration timeLimit, {FutureOr<T> Function()? onTimeout}) =>
      _future.timeout(timeLimit, onTimeout: onTimeout);
  @override
  Future<T> whenComplete(FutureOr<void> Function() action) =>
      _future.whenComplete(action);
}

typedef ProtoTaskSegment<T> = void Function(ProtoTaskInvocation<T> task);

final class ProtoTaskInvocation<T> {
  ProtoTaskInvocation._(this._group, this._first);
  final OwnedTaskGroup<T> _group;
  ProtoTaskSegment<T>? _first;
  final Completer<ProtoTaskOutcome<T>> _completion = Completer();
  void Function()? _cancelWait;
  bool _settled = false;
  Future<ProtoTaskOutcome<T>> get completion => _completion.future;
  bool get isLive => !_settled && _group._alive;

  void complete([T? value]) => _group._finish(
    this,
    ProtoTaskOutcome(ProtoTaskStatus.completed, value: value),
  );

  void wait<S>(FutureOr<S> Function() command, void Function(S) resume) {
    if (!isLive) return;
    _group.dispatcher.checkpoint<void>();
    try {
      final result = command();
      // Future.value also makes an already-ready result resume in a later segment.
      Future<S>.value(result).then(
        (value) {
          _cancelWait = null;
          if (isLive) _group._run(this, (_) => resume(value));
        },
        onError: (Object error, StackTrace stack) {
          _cancelWait = null;
          if (isLive) _group._fail(this, error, stack);
        },
      );
      if (result is ProtoCancellableFuture<S>) {
        if (isLive) {
          _cancelWait = result.cancel;
        } else {
          // Attach late-result handlers before cancellation, which is arbitrary host code.
          try {
            result.cancel();
          } catch (error, stack) {
            _report(error, stack);
          }
        }
      }
    } catch (error, stack) {
      _group._fail(this, error, stack);
    }
  }
}

/// Owns invocation eligibility, not transaction state or compiler IR.
final class OwnedTaskGroup<T> {
  OwnedTaskGroup(this.dispatcher, this.policy, {bool ownerActive = true})
    : _ownerActive = ownerActive;
  final ProtoActionDispatcher dispatcher;
  final TaskPolicy policy;
  final LinkedHashSet<ProtoTaskInvocation<T>> _invocations = LinkedHashSet();
  ProtoTaskInvocation<T>? _serial;
  bool _disposed = false;
  bool _ownerActive;
  bool _advancing = false;
  bool get _alive => !_disposed && _ownerActive && dispatcher.alive;

  ProtoTaskInvocation<T> start(ProtoTaskSegment<T> first) {
    final invocation = ProtoTaskInvocation<T>._(this, first);
    if (!_alive) {
      _finish(invocation, const ProtoTaskOutcome(ProtoTaskStatus.ownerEnded));
      return invocation;
    }
    if (policy == TaskPolicy.latest) _stop(ProtoTaskStatus.superseded);
    _invocations.add(invocation);
    if (policy == TaskPolicy.serial) {
      _advance();
    } else {
      _begin(invocation);
    }
    return invocation;
  }

  void _begin(ProtoTaskInvocation<T> invocation) {
    final first = invocation._first;
    invocation._first = null;
    if (first != null) _run(invocation, first);
  }

  void _advance() {
    if (policy != TaskPolicy.serial || _advancing || _serial != null) return;
    _advancing = true;
    try {
      while (_serial == null && _invocations.isNotEmpty) {
        _serial = _invocations.first;
        _begin(_serial!);
      }
    } finally {
      _advancing = false;
    }
  }

  void _run(ProtoTaskInvocation<T> invocation, ProtoTaskSegment<T> segment) {
    if (!invocation.isLive) return;
    try {
      final dispatch = dispatcher.run<void>(() {
        if (invocation.isLive) segment(invocation);
      }, reportQueuedErrors: false);
      if (dispatch.queued) {
        dispatch.completion.then((outcome) {
          if (outcome.error != null) {
            _fail(invocation, outcome.error!, outcome.stack!);
          } else if (outcome.status == ProtoActionStatus.ownerEnded) {
            _finish(
              invocation,
              const ProtoTaskOutcome(ProtoTaskStatus.ownerEnded),
            );
          }
        });
      } else if (dispatch.outcome?.status == ProtoActionStatus.ownerEnded) {
        _finish(invocation, const ProtoTaskOutcome(ProtoTaskStatus.ownerEnded));
      }
    } catch (error, stack) {
      _fail(invocation, error, stack);
    }
  }

  void _fail(
    ProtoTaskInvocation<T> invocation,
    Object error,
    StackTrace stack,
  ) {
    if (invocation._settled) return;
    _finish(
      invocation,
      ProtoTaskOutcome(
        error is ProtoActionFailure
            ? ProtoTaskStatus.failed
            : error is ProtoPostCommitFailure
            ? ProtoTaskStatus.effectFailed
            : ProtoTaskStatus.defect,
        error: error,
        stack: stack,
      ),
    );
    _report(error, stack);
  }

  void _finish(ProtoTaskInvocation<T> invocation, ProtoTaskOutcome<T> outcome) {
    if (invocation._settled) return;
    invocation._settled = true;
    invocation._first = null;
    _invocations.remove(invocation);
    final cancelWait = invocation._cancelWait;
    invocation._cancelWait = null;
    try {
      cancelWait?.call();
    } catch (error, stack) {
      _report(error, stack);
    }
    invocation._completion.complete(outcome);
    if (identical(_serial, invocation)) _serial = null;
    _advance();
  }

  void _stop(ProtoTaskStatus reason) {
    // Remove all eligible work before finishing one invocation can start a serial successor.
    final active = _invocations.toList();
    _invocations.clear();
    for (final invocation in active) {
      _finish(invocation, ProtoTaskOutcome(reason));
    }
  }

  void cancel() => _stop(ProtoTaskStatus.cancelled);

  /// A retained instance may acquire a fresh view without reviving old invocations.
  void beginView() {
    if (!_disposed) _ownerActive = true;
  }

  void endView() {
    _ownerActive = false;
    _stop(ProtoTaskStatus.ownerEnded);
  }

  void dispose() {
    _disposed = true;
    _stop(ProtoTaskStatus.ownerEnded);
  }
}

final Stopwatch _clock = Stopwatch()..start();
double protoNow() => _clock.elapsedMicroseconds / 1000.0;

ProtoCancellableFuture<double?> protoDelay(double milliseconds) {
  if (!milliseconds.isFinite || milliseconds < 0) {
    return ProtoCancellableFuture(Future.value(null), () {});
  }
  final completion = Completer<double?>();
  var remaining = milliseconds;
  Timer? timer;
  var cancelled = false;
  void schedule() {
    // Bound the SDK integer conversion without truncating a finite language duration.
    const maximumSlice = 24.0 * 60 * 60 * 1000;
    final slice = remaining > maximumSlice ? maximumSlice : remaining;
    timer = Timer(Duration(microseconds: (slice * 1000).ceil()), () {
      if (cancelled) return;
      remaining -= slice;
      if (remaining > 0) {
        schedule();
      } else {
        completion.complete(protoNow());
      }
    });
  }

  schedule();
  return ProtoCancellableFuture(completion.future, () {
    cancelled = true;
    timer?.cancel();
  });
}
