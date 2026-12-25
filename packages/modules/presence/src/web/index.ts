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

export class StructuralPresence {
  #phase: PresencePhase = 'absent';
  keepsContent(intent: boolean) {
    return intent || this.#phase !== 'absent';
  }
  attach(
    geometry: PresenceGeometryHost,
    signal: AbortSignal,
    mode: string,
    read: () => { present: boolean; duration?: number },
    refresh: () => void,
    report?: (sample: PresenceSample) => void,
    /** Ends a phase when the motion of the part is at rest, instead of after a duration. */
    settled?: (done: () => void) => () => void
  ) {
    let lastIntent: boolean | undefined;
    let attempt = 0;
    let pending: AbortController | undefined;
    let completion:
      | {
          readonly generation: number;
          readonly token: number;
          readonly present: boolean;
        }
      | undefined;
    const cancelPending = () => {
      pending?.abort();
      pending = undefined;
    };
    const publish = (phase: PresencePhase) => {
      const frame = geometry.current();
      if (!frame || signal.aborted) return;
      this.#phase = phase;
      refresh();
      report?.({ generation: frame.generation, revision: frame.revision, phase });
    };
    geometry.listen(signal, (frame) => {
      const { present, duration = 0 } = read();
      if (present === lastIntent) {
        const completed = completion;
        completion = undefined;
        if (
          completed &&
          completed.token === attempt &&
          completed.generation === frame.generation &&
          completed.present === present
        )
          publish(present ? 'present' : 'absent');
        return;
      }
      const initial = lastIntent === undefined;
      lastIntent = present;
      completion = undefined;
      const token = ++attempt;
      cancelPending();
      if (
        (initial && !present) ||
        mode === 'immediate' ||
        !Number.isFinite(duration) ||
        duration < 0
      ) {
        publish(present ? 'present' : 'absent');
        return;
      }
      publish(present ? 'mounting' : 'unmounting');
      if (signal.aborted || token !== attempt) return;
      const wait = new AbortController();
      pending = wait;
      const over = settled
        ? new Promise<void>((resolve) =>
            wait.signal.addEventListener('abort', settled(resolve), { once: true })
          )
        : ownedDelay(duration, wait.signal);
      void Promise.resolve<unknown>(over).then(
        () => {
          if (pending === wait) pending = undefined;
          if (token === attempt && !signal.aborted && read().present === present) {
            const current = geometry.current();
            if (!current) completion = { generation: frame.generation, token, present };
            else if (current.generation === frame.generation)
              publish(present ? 'present' : 'absent');
          }
        },
        () => {}
      );
    });
    signal.addEventListener(
      'abort',
      () => {
        completion = undefined;
        ++attempt;
        this.#phase = 'absent';
        cancelPending();
      },
      { once: true }
    );
  }
}
