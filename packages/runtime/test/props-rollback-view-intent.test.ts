import { describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import {
  enterActiveRuntimeDelayContext,
  exitActiveRuntimeDelayContext,
  getActiveRuntimeDelayContext,
  type ActiveRuntimeDelayContext,
} from '@proto.ui/core/internal';
import { RAW_PROPS_SOURCE_CAP } from '@proto.ui/module-props';
import { createRuntimeSession } from '../src';
import { createViewIntent, type ViewIntentSnapshot } from '../src/kernel/view-intent';
import { CallbackScope } from '../src/instance/execute/callback-scope';

describe('Runtime props rollback and view intent lifecycle', () => {
  it('does not spuriously sync props or invoke props watchers during failed setup rollback', () => {
    const setupError = new Error('setup exploded');

    for (const registerBeforeDispose of [false, true]) {
      const getRaw = vi.fn(() => ({ count: 1 }));
      const unsubscribeRaw = vi.fn();
      const subscribeRaw = vi.fn(() => unsubscribeRaw);
      const propsWatch = vi.fn();
      const onBeforeDispose = vi.fn();

      const proto = definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: `wave6-failed-setup-${registerBeforeDispose}`,
        setup(def) {
          def.props.define({ count: { type: 'number' } });
          def.props.setDefaults({ count: 0 });
          def.props.watch(['count'], propsWatch);
          if (registerBeforeDispose) {
            def.lifecycle.onBeforeDispose(() => {
              onBeforeDispose();
            });
          }
          throw setupError;
        },
      });

      expect(() =>
        createRuntimeSession(proto, {
          prototypeName: proto.name,
          getRawProps: () => ({}),
          commit: (_children, signal) => signal?.done(),
          schedule: (task) => task(),
          onRuntimeReady(wiring) {
            wiring.attach('props', [
              [
                RAW_PROPS_SOURCE_CAP,
                {
                  get: getRaw,
                  subscribe: subscribeRaw,
                },
              ],
            ]);
          },
        })
      ).toThrow(setupError);

      expect(getRaw).not.toHaveBeenCalled();
      expect(propsWatch).not.toHaveBeenCalled();
      expect(unsubscribeRaw).toHaveBeenCalledOnce();
      expect(onBeforeDispose).toHaveBeenCalledTimes(registerBeforeDispose ? 1 : 0);
    }
  });

  it('guards viewIntent notifications against reentrant lockTerminal, setPresent, and unsubscribe', () => {
    // 1. Reentrant lockTerminal() must stop remaining listeners from receiving post-terminal snapshots.
    const vi1 = createViewIntent({ prototypeName: 'vi-lock', getPhase: () => 'callback' });
    const seen1B: ViewIntentSnapshot[] = [];
    vi1.subscribe(() => {
      vi1.lockTerminal();
    });
    vi1.subscribe((snap) => seen1B.push(snap));
    vi1.setPresent(false);
    expect(seen1B).toEqual([]);

    // 2. Reentrant setPresent() must not deliver duplicate v2 or stale v1 after v2 to later listeners.
    const vi2 = createViewIntent({ prototypeName: 'vi-reenter', getPhase: () => 'callback' });
    const seen2A: ViewIntentSnapshot[] = [];
    const seen2B: ViewIntentSnapshot[] = [];
    vi2.subscribe((snap) => {
      seen2A.push(snap);
      if (snap.version === 1) vi2.setPresent(true);
    });
    vi2.subscribe((snap) => seen2B.push(snap));
    vi2.setPresent(false);

    expect(seen2A).toEqual([
      { present: false, version: 1 },
      { present: true, version: 2 },
    ]);
    expect(seen2B).toEqual([{ present: true, version: 2 }]);
    expect(vi2.getSnapshot()).toEqual({ present: true, version: 2 });

    // 3. Unsubscribing a later listener during notification skips it.
    const vi3 = createViewIntent({ prototypeName: 'vi-unsub', getPhase: () => 'callback' });
    const seen3B: ViewIntentSnapshot[] = [];
    let unsubB!: () => void;
    vi3.subscribe(() => {
      unsubB();
    });
    unsubB = vi3.subscribe((snap) => seen3B.push(snap));
    vi3.setPresent(false);
    expect(seen3B).toEqual([]);
  });

  it('does not pop an outer ActiveRuntimeDelayContext if setDelayContext is called mid-callback', () => {
    const outerDelay: ActiveRuntimeDelayContext = {
      prototypeName: 'outer',
      scheduleDelay: () => ({ cancel() {} }),
    };
    const innerDelay: ActiveRuntimeDelayContext = {
      prototypeName: 'inner',
      scheduleDelay: () => ({ cancel() {} }),
    };

    let phase: 'unknown' | 'setup' | 'render' | 'callback' = 'unknown';
    const fakeHub = {
      getPort: () => undefined,
      __getCallbackCtx: () => undefined,
      __setCallbackCtx: () => {},
      __flushAfterCallbackTasks: () => {},
    } as any;
    const innerScope = new CallbackScope<any>(
      () => phase,
      (next) => {
        phase = next;
      },
      fakeHub
    );

    enterActiveRuntimeDelayContext(outerDelay);
    try {
      expect(getActiveRuntimeDelayContext()).toBe(outerDelay);

      innerScope.runNoSync({} as any, () => {
        innerScope.setDelayContext(innerDelay);
      });

      // Because innerScope entered with no delayContext, exiting must not pop outerDelay.
      expect(getActiveRuntimeDelayContext()).toBe(outerDelay);

      // Subsequent entries now enter AND exit innerDelay cleanly, restoring outerDelay.
      let insideSecond: ActiveRuntimeDelayContext | undefined;
      innerScope.runNoSync({} as any, () => {
        insideSecond = getActiveRuntimeDelayContext();
      });
      expect(insideSecond).toBe(innerDelay);
      expect(getActiveRuntimeDelayContext()).toBe(outerDelay);
    } finally {
      exitActiveRuntimeDelayContext();
    }

    expect(getActiveRuntimeDelayContext()).toBeUndefined();
  });
});
