import { delay, type DelayTask } from './delay.ts';
import { getActiveRuntimeDelayContext } from './internal/runtime-delay-context.ts';
import {
  snapshotPresentationOwnerFrame,
  type CompletionRequest,
  type PresenceOwnerDeclaration,
  type PresentationOutcome,
  type PresentationOwnerFrame,
  type PresentationOwnerRef,
  type PresentationReceipt,
  type PresentationViewBinding,
} from './presence-presentation.ts';
import type {
  PresenceConfigurePatch,
  PresenceInterrupt,
  PresenceOwnerHandle,
  PresenceSample,
} from './authoring-types.ts';
import type { RunHandle } from './handles.ts';
import type { PropsBaseType } from '@proto.ui/types';

export type PresencePhase = PresenceSample['phase'];
export type PresenceScheduler = (durationMs: number, callback: () => void) => { cancel(): void };

/** The host answers outside any callback, so the answer enters one the way a delay does. */
export function whenSettled(
  settled: (done: () => void) => () => void,
  end: () => void,
  schedule?: PresenceScheduler
) {
  const context = getActiveRuntimeDelayContext();
  const scheduleFn: PresenceScheduler | undefined =
    context !== undefined
      ? (durationMs, callback) => context.scheduleDelay(durationMs, callback)
      : schedule;
  if (!scheduleFn) throw new Error('[Authoring] a presence phase needs a runtime callback');
  let task: DelayTask | undefined;
  const stop = settled(() => {
    task = scheduleFn(0, end);
  });
  return {
    cancel() {
      stop();
      task?.cancel();
    },
  };
}

/**
 * Keeps a view while it leaves. The view is there before it enters, and it goes `duration`
 * milliseconds after `present` turned false, or when the motion has settled. A new target replaces
 * the one under way.
 */
export function createPresence(
  immediate: boolean,
  show: (shown: boolean) => void,
  report: (phase: PresencePhase, durationMs: number) => void,
  /** Calls `end` when the phase is over. Without it, a phase lasts its duration. */
  until?: (end: () => void) => Pick<DelayTask, 'cancel'>,
  schedule?: PresenceScheduler
) {
  let phase: PresencePhase | undefined;
  let present = false;
  let duration = 0;
  let enterDuration = 0;
  let leaveDuration = 0;
  let interrupt: PresenceInterrupt = 'reverse';
  let pendingWait: { next: boolean; milliseconds: number } | undefined;
  let isMounted = false;
  let coldEntryPreparation = false;
  let preparation: { ready: boolean } | undefined;
  let unmountQuiet = false;
  let timer: Pick<DelayTask, 'cancel'> | undefined;
  let applying = false;
  let deferredSet: { next: boolean; milliseconds: number } | undefined;
  const cancel = () => {
    timer?.cancel();
    timer = undefined;
  };
  const enterPhase = (next: PresencePhase) => {
    if (phase === next) return;
    phase = next;
    report(next, Math.max(0, duration));
  };
  const settle = () => {
    cancel();
    enterPhase(present ? 'present' : 'absent');
    if (!present && !unmountQuiet) show(false);
    if (pendingWait) {
      deferredSet = pendingWait;
      pendingWait = undefined;
    }
  };
  const move = () => {
    cancel();
    if (immediate || !Number.isFinite(duration) || duration < 0) return settle();
    const moving = present ? 'mounting' : 'unmounting';
    enterPhase(moving);
    // 同步回执可能已经完成或反转当前阶段。
    if (phase !== moving) return;
    if (until) timer = until(() => guard(settle));
    else timer = (schedule ?? delay)(duration, () => guard(settle));
  };
  const startEntry = () => {
    if (coldEntryPreparation && !immediate && (phase === undefined || phase === 'absent')) {
      preparation = { ready: false };
      enterPhase('preparing');
      return;
    }
    if (isMounted && (!preparation || preparation.ready)) {
      preparation = undefined;
      move();
    }
  };
  const applySet = (next: boolean, milliseconds: number) => {
    duration = milliseconds;
    if (!next && preparation) {
      preparation = undefined;
      present = false;
      settle();
      return;
    }
    if (phase !== undefined && next === present) {
      pendingWait = undefined;
      // A replacement (or a shortened exit) can settle an exit that is under way.
      if (!next && milliseconds <= 0 && phase !== 'absent') {
        cancel();
        settle();
      }
      return;
    }
    if (phase !== undefined && next !== present) {
      if (interrupt === 'wait' && (phase === 'mounting' || phase === 'unmounting')) {
        pendingWait = { next, milliseconds };
        return;
      }
      if (interrupt === 'immediate') {
        cancel();
        pendingWait = undefined;
        present = next;
        if (next && !unmountQuiet) show(true);
        enterPhase(next ? 'present' : 'absent');
        if (!next && !unmountQuiet) show(false);
        return;
      }
    }
    const first = phase === undefined;
    present = next;
    if (next && !unmountQuiet) show(true);
    // Nothing can be seen to leave before its first view, and it enters when it has one.
    if (immediate || (first && !next)) settle();
    else if (next) startEntry();
    else if (isMounted) move();
    else if (!next) settle();
  };
  const drainDeferredSet = () => {
    while (deferredSet !== undefined) {
      const pending = deferredSet;
      deferredSet = undefined;
      applying = true;
      try {
        applySet(pending.next, pending.milliseconds);
      } finally {
        applying = false;
      }
    }
  };
  const guard = (work: () => void) => {
    if (applying) {
      work();
      return;
    }
    applying = true;
    try {
      work();
    } finally {
      applying = false;
    }
    drainDeferredSet();
  };
  return {
    set(next: boolean, milliseconds: number) {
      if (applying) {
        // A phase callback can change the target synchronously. Finish settling the
        // current phase before applying the replacement so its events stay ordered.
        deferredSet = { next, milliseconds };
        return;
      }
      guard(() => applySet(next, milliseconds));
    },
    setTarget(next: boolean) {
      guard(() => applySet(next, next ? enterDuration : leaveDuration));
    },
    capturePreparation() {
      const attempt = preparation;
      if (!attempt) return null;
      return () =>
        guard(() => {
          if (preparation !== attempt || attempt.ready) return;
          attempt.ready = true;
          startEntry();
        });
    },
    complete() {
      if (preparation) return;
      guard(() => {
        pendingWait = undefined;
        settle();
      });
    },
    configure(patch: {
      coldEntryPreparation?: boolean;
      enterDuration?: number;
      leaveDuration?: number;
      interrupt?: PresenceInterrupt;
    }) {
      if (patch.coldEntryPreparation !== undefined)
        coldEntryPreparation = patch.coldEntryPreparation;
      if (typeof patch.enterDuration === 'number') enterDuration = patch.enterDuration;
      if (typeof patch.leaveDuration === 'number') leaveDuration = patch.leaveDuration;
      if (patch.interrupt !== undefined) interrupt = patch.interrupt;
    },
    mounted(next: boolean) {
      guard(() => {
        isMounted = next;
        if (!next) {
          // A teardown hook may re-sync a target; keep that update quiet because the
          // host must not change view presence after unmount or terminal disposal begins.
          preparation = undefined;
          unmountQuiet = true;
          queueMicrotask(() => {
            unmountQuiet = false;
          });
          cancel();
          pendingWait = undefined;
          // Unmount invalidates the active phase instead of completing it.
          if (phase !== undefined && phase !== 'absent') enterPhase('absent');
        } else {
          unmountQuiet = false;
          if (!present) show(false);
          else if (phase !== 'present') {
            show(true);
            startEntry();
          }
        }
      });
    },
    dispose() {
      preparation = undefined;
      cancel();
      pendingWait = undefined;
    },
  };
}

/** A path that no host finishes still ends. */
const PATH_TIMEOUT_MS = 1000;

const PATH_PHASES = {
  absent: 'closed',
  preparing: 'preparing',
  mounting: 'entering',
  present: 'entered',
  unmounting: 'leaving',
} as const satisfies Record<PresencePhase, PresentationOwnerFrame['phase']>;

/** Leads the view along its path: tells the host each phase, and hears when it got there. */
export function followPath(owner: PresenceOwnerHandle, schedule?: PresenceScheduler) {
  let revision = 0;
  let phaseAttempt = 0;
  let timeoutMs = PATH_TIMEOUT_MS;
  let arrived = false;
  let end: (() => void) | undefined;
  owner.onCompletionRequest(({ receipt }) => {
    if (!owner.isCurrent(receipt)) return;
    // The host can answer at once, before anyone waits.
    arrived = true;
    end?.();
  });
  return {
    enter(phase: PresencePhase, durationMs: number) {
      const moving = phase === 'mounting' || phase === 'unmounting';
      arrived = false;
      timeoutMs = Math.max(PATH_TIMEOUT_MS, durationMs * 2);
      owner.publish({
        revision: ++revision,
        phase: PATH_PHASES[phase],
        attempt: moving ? { ownerEpoch: 1, phaseAttempt: ++phaseAttempt } : null,
        completion: 'presentation',
        durationMs: moving ? durationMs : 0,
        timeoutMs,
      });
    },
    until(done: () => void) {
      if (arrived) {
        done();
        return { cancel() {} };
      }
      const late = (schedule ?? delay)(timeoutMs, done);
      end = done;
      return {
        cancel() {
          if (end === done) end = undefined;
          late.cancel();
        },
      };
    },
  };
}

/** A core-owned owner when no feedback module supplies presentation completion. */
export function createFallbackPresenceOwner(): PresenceOwnerHandle {
  const ref = Object.freeze({}) as PresentationOwnerRef;
  const viewBinding = Object.freeze({}) as PresentationViewBinding;
  let frame: PresentationOwnerFrame | undefined;
  let pending: PresentationReceipt | undefined;
  let callback: ((request: CompletionRequest) => void) | undefined;
  return Object.freeze({
    ref,
    onCompletionRequest(next: (request: CompletionRequest) => void) {
      if (typeof next !== 'function' || callback)
        throw new Error('[Authoring] presence owner accepts one completion receiver');
      callback = next;
    },
    publish(next: Omit<PresentationOwnerFrame, 'owner'>) {
      const snapshot = snapshotPresentationOwnerFrame({ ...next, owner: ref });
      if (frame && snapshot.revision <= frame.revision)
        throw new Error('[Authoring] presence owner frame revision must increase');
      frame = snapshot;
      pending = undefined;
    },
    settle(outcome: PresentationOutcome) {
      const current = frame;
      if (!current?.attempt) return;
      const receipt: PresentationReceipt = Object.freeze({
        owner: ref,
        attempt: current.attempt,
        viewBinding,
        ownerRevision: current.revision,
        targetRevision: current.revision,
        channels: Object.freeze([]),
        outcome,
      });
      pending = receipt;
      callback?.(Object.freeze({ receipt }));
    },
    isCurrent(receipt: PresentationReceipt) {
      const current = frame;
      return Boolean(
        current?.attempt &&
        pending === receipt &&
        receipt.owner === ref &&
        current.revision === receipt.ownerRevision &&
        current.attempt.ownerEpoch === receipt.attempt.ownerEpoch &&
        current.attempt.phaseAttempt === receipt.attempt.phaseAttempt
      );
    },
  });
}

/** Delegates owner publication to the feedback module when it declares one. */
export function createFeedbackPresenceOwner(
  declaration: PresenceOwnerDeclaration<any>,
  getRun: () => RunHandle<PropsBaseType> | undefined
): PresenceOwnerHandle {
  return Object.freeze({
    ref: declaration.ref,
    onCompletionRequest(callback: (request: CompletionRequest) => void) {
      declaration.onCompletionRequest((_run, request) => callback(request));
    },
    publish(frame: Omit<PresentationOwnerFrame, 'owner'>) {
      const run = getRun();
      if (!run) throw new Error('[Authoring] presence owner requires a live runtime');
      run.feedback.presence.publish(declaration.writer, { ...frame, owner: declaration.ref });
    },
    settle(outcome: PresentationOutcome) {
      const run = getRun();
      if (run) run.feedback.presence.settle(declaration.writer, outcome);
    },
    isCurrent(receipt: PresentationReceipt) {
      const run = getRun();
      return Boolean(run && run.feedback.presence.isCurrent(declaration.writer, receipt));
    },
  });
}

export type { PresenceConfigurePatch };
