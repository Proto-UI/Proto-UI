import type { PresencePathCases } from './presence-path';

export {
  PresencePath,
  type PresencePathCases,
  type PresencePathDeclaration,
} from './presence-path';

export type PresencePhase = 'absent' | 'mounting' | 'present' | 'unmounting';
export interface PresenceSample {
  readonly generation: number;
  readonly revision: number;
  readonly phase: PresencePhase;
}
export interface PresenceLayoutFrame {
  readonly generation: number;
  readonly revision: number;
}
export interface PresenceGeometryHost {
  current(): PresenceLayoutFrame | undefined;
  listen(signal: AbortSignal, listener: (frame: PresenceLayoutFrame) => void): void;
}

export type OwnedDelayOutcome =
  | { readonly kind: 'ok'; readonly value: number }
  | { readonly kind: 'err'; readonly error: 'invalid-duration' };

export function ownedDelay(
  milliseconds: number,
  signal: AbortSignal
): OwnedDelayOutcome | Promise<OwnedDelayOutcome> {
  if (!Number.isFinite(milliseconds) || milliseconds < 0)
    return { kind: 'err', error: 'invalid-duration' } as const;
  return new Promise<OwnedDelayOutcome>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const start = performance.now();
    let timer: ReturnType<typeof setTimeout>;
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const wake = () => {
      const now = performance.now();
      const remaining = milliseconds - (now - start);
      if (remaining > 0) timer = setTimeout(wake, Math.min(Math.ceil(remaining), 0x7fffffff));
      else {
        signal.removeEventListener('abort', cancel);
        resolve({ kind: 'ok', value: now });
      }
    };
    signal.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(wake, Math.min(Math.ceil(milliseconds), 0x7fffffff));
  });
}

export type PresenceInterrupt = 'reverse' | 'wait' | 'immediate';

export class StructuralPresence {
  #phase: PresencePhase = 'absent';
  #interrupt: PresenceInterrupt = 'reverse';
  #interruptExplicit = false;
  #enterDuration: number | undefined;
  #leaveDuration: number | undefined;
  #lifecyclePresent = true;
  #control: ((action: 'enter' | 'leave' | 'complete') => void) | undefined;
  #refresh: (() => void) | undefined;
  #attachGeneration = 0;
  #manual: boolean | undefined;
  #lastInput: boolean | undefined;
  #observeInput(input: boolean) {
    if (this.#lastInput !== undefined && input !== this.#lastInput && this.#manual !== undefined)
      this.#manual = undefined;
    this.#lastInput = input;
  }
  /** `open` retains composite overlay content only while lifecycle presence is enabled. */
  keepsContent(intent: boolean, open = false) {
    this.#observeInput(intent);
    return this.#lifecyclePresent && (open || (this.#manual ?? intent) || this.#phase !== 'absent');
  }
  configure(patch: {
    duration?: number;
    enterDuration?: number;
    leaveDuration?: number;
    interrupt?: PresenceInterrupt;
  }) {
    if (typeof patch.duration === 'number') {
      this.#enterDuration = patch.duration;
      this.#leaveDuration = patch.duration;
    }
    if (typeof patch.enterDuration === 'number') this.#enterDuration = patch.enterDuration;
    if (typeof patch.leaveDuration === 'number') this.#leaveDuration = patch.leaveDuration;
    if (patch.interrupt !== undefined) {
      this.#interrupt = patch.interrupt;
      this.#interruptExplicit = true;
    }
  }
  interrupt(mode: PresenceInterrupt) {
    this.#interrupt = mode;
    this.#interruptExplicit = true;
  }
  setPresent(shown: boolean) {
    if (this.#lifecyclePresent === shown) return;
    this.#lifecyclePresent = shown;
    this.#refresh?.();
  }
  enter() {
    this.#control?.('enter');
  }
  leave() {
    this.#control?.('leave');
  }
  complete() {
    this.#control?.('complete');
  }
  attach(
    geometry: PresenceGeometryHost,
    signal: AbortSignal,
    mode: string,
    read: () => {
      present: boolean;
      duration?: number;
      enterDuration?: number;
      leaveDuration?: number;
      interrupt?: PresenceInterrupt;
    } & PresencePathCases,
    refresh: () => void,
    report?: (sample: PresenceSample) => void,
    /** Ends a phase when the motion of the part is at rest, instead of after a duration. */
    settled?: (done: () => void) => () => void,
    /** Leads the view through each phase, and ends it unless `settled` does. */
    path?: {
      enter(phase: PresencePhase, duration: number, cases: PresencePathCases): void;
      settled(done: () => void): () => void;
    }
  ) {
    let lastIntent: boolean | undefined;
    let waiting: boolean | undefined;
    let attempt = 0;
    let attemptGeneration: number | undefined;
    let pending: AbortController | undefined;
    let completion:
      | {
          readonly generation: number;
          readonly token: number;
          readonly present: boolean;
        }
      | undefined;
    const ends = settled ?? (path && ((done: () => void) => path.settled(done)));
    const attachGeneration = ++this.#attachGeneration;
    const currentGeneration = () => this.#attachGeneration === attachGeneration;
    this.#manual = undefined;
    this.#lastInput = read().present;
    this.#refresh = refresh;
    const cancelPending = () => {
      pending?.abort();
      pending = undefined;
    };
    const interruptMode = () =>
      this.#interruptExplicit ? this.#interrupt : (read().interrupt ?? this.#interrupt);
    const durationFor = (present: boolean) => {
      if (present && this.#enterDuration !== undefined) return this.#enterDuration;
      if (!present && this.#leaveDuration !== undefined) return this.#leaveDuration;
      const value = read();
      if (typeof value.duration === 'number') return value.duration;
      if (present && typeof value.enterDuration === 'number') return value.enterDuration;
      if (!present && typeof value.leaveDuration === 'number') return value.leaveDuration;
      return 0;
    };
    const publish = (phase: PresencePhase, duration = 0) => {
      const frame = geometry.current();
      if (!frame || signal.aborted || !currentGeneration()) return;
      this.#phase = phase;
      path?.enter(phase, duration, read());
      refresh();
      report?.({ generation: frame.generation, revision: frame.revision, phase });
    };
    function start(present: boolean, frame: { generation: number; revision: number }) {
      const initial = lastIntent === undefined;
      lastIntent = present;
      attemptGeneration = frame.generation;
      completion = undefined;
      const token = ++attempt;
      cancelPending();
      if (!currentGeneration()) return;
      const duration = durationFor(present);
      if (
        (initial && !present) ||
        mode === 'immediate' ||
        !Number.isFinite(duration) ||
        duration < 0
      ) {
        publish(present ? 'present' : 'absent');
        return;
      }
      publish(present ? 'mounting' : 'unmounting', duration);
      if (signal.aborted || token !== attempt) return;
      const wait = new AbortController();
      pending = wait;
      const over = ends
        ? new Promise<void>((resolve) =>
            wait.signal.addEventListener('abort', ends(resolve), { once: true })
          )
        : ownedDelay(duration, wait.signal);
      void Promise.resolve<unknown>(over).then(
        () => {
          if (pending === wait) pending = undefined;
          if (token !== attempt || signal.aborted || !currentGeneration()) return;
          const current = geometry.current();
          if (!current) completion = { generation: frame.generation, token, present };
          else if (current.generation === frame.generation) finishAttempt(present, current);
        },
        () => {}
      );
    }
    function finishAttempt(
      attemptPresent: boolean,
      currentFrame?: { generation: number; revision: number }
    ) {
      if (!currentGeneration() || signal.aborted) return;
      publish(attemptPresent ? 'present' : 'absent');
      const next = waiting;
      waiting = undefined;
      if (next !== undefined && next !== attemptPresent && !signal.aborted) {
        const after = geometry.current() ?? currentFrame;
        if (after) start(next, after);
      }
    }
    const transition = (present: boolean, frame: { generation: number; revision: number }) => {
      if (!currentGeneration() || signal.aborted) return;
      const completed = completion;
      if (completed && completed.token === attempt && completed.generation === frame.generation) {
        completion = undefined;
        finishAttempt(completed.present, frame);
        if (present === lastIntent) {
          waiting = undefined;
          return;
        }
      } else if (present === lastIntent) {
        waiting = undefined;
        return;
      }
      const interrupt = interruptMode();
      if (lastIntent !== undefined) {
        if (interrupt === 'wait' && (this.#phase === 'mounting' || this.#phase === 'unmounting')) {
          waiting = present;
          return;
        }
        if (interrupt === 'immediate') {
          cancelPending();
          waiting = undefined;
          completion = undefined;
          ++attempt;
          lastIntent = present;
          publish(present ? 'present' : 'absent');
          return;
        }
      }
      start(present, frame);
    };
    this.#control = (action) => {
      if (!currentGeneration() || signal.aborted) return;
      if (action === 'complete') {
        if (
          lastIntent === undefined ||
          (this.#phase !== 'mounting' && this.#phase !== 'unmounting' && !pending && !completion)
        )
          return;
        // Complete the active attempt at its own target, then drain any target queued under wait.
        const present = lastIntent;
        const frame = geometry.current();
        cancelPending();
        completion = undefined;
        ++attempt;
        if (frame && frame.generation === attemptGeneration) finishAttempt(present, frame);
        else if (attemptGeneration !== undefined)
          completion = { generation: attemptGeneration, token: attempt, present };
        return;
      }
      const next = action === 'enter';
      this.#manual = next;
      const frame = geometry.current();
      if (frame && !signal.aborted) transition(next, frame);
    };
    geometry.listen(signal, (frame) => {
      if (!currentGeneration() || signal.aborted) return;
      const input = read().present;
      this.#observeInput(input);
      const present = this.#manual ?? input;
      transition(present, frame);
    });
    signal.addEventListener(
      'abort',
      () => {
        if (!currentGeneration()) return;
        completion = undefined;
        waiting = undefined;
        attemptGeneration = undefined;
        ++attempt;
        this.#phase = 'absent';
        cancelPending();
        this.#control = undefined;
        this.#refresh = undefined;
        this.#manual = undefined;
        this.#lastInput = undefined;
        this.#attachGeneration++;
      },
      { once: true }
    );
  }
}
