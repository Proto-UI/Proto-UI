import { describe, expect, it, vi } from 'vitest';
import type { Prototype } from '@proto.ui/core';
import { createRuntimeSession } from '@proto.ui/runtime';
import {
  RULE_META_GET_CAP,
  RULE_META_PREFERENCE_SOURCE_CAP,
  type PreferenceInvalidationSource,
} from '@proto.ui/module-rule-meta';

describe('BF-2: rule-meta direct preference subscription without legacy rule IR', () => {
  it('acquires preference lease on mount, reads live value, notifies on change, and releases on unmount', async () => {
    let value = 'no-preference';
    const trigger: { invalidate: (() => void) | null } = { invalidate: null };
    let subscribeCalls = 0;
    let releaseCalls = 0;
    const getter = (key: string) => (key === 'preference.reducedMotion' ? value : undefined);
    const source: PreferenceInvalidationSource = {
      getter,
      subscribe(keys, cb) {
        subscribeCalls += 1;
        expect(keys).toEqual(['preference.reducedMotion']);
        trigger.invalidate = cb;
        return () => {
          releaseCalls += 1;
          trigger.invalidate = null;
        };
      },
    };

    const observed: unknown[] = [];
    let readCurrent: (() => unknown) | undefined;
    const proto: Prototype = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'bf2-direct-pref-sub',
      setup(def) {
        def.meta?.subscribe(['preference.reducedMotion'], () => {
          observed.push(readCurrent?.());
        });
        def.lifecycle.onCreated((run) => {
          readCurrent = () => run.meta?.get('preference.reducedMotion');
          observed.push(readCurrent());
        });
        return (r) => null;
      },
    };

    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => ({}),
      commit: (_children, signal) => {
        signal?.done();
      },
      schedule: (task) => task(),
      onRuntimeReady: (wiring) => {
        wiring.attach('rule-meta', [
          [RULE_META_GET_CAP, getter],
          [RULE_META_PREFERENCE_SOURCE_CAP, source],
        ]);
      },
    });

    await session.mount();
    expect(subscribeCalls).toBe(1);
    expect(readCurrent?.()).toBe('no-preference');
    // Initial before-mount read was 'unknown'; mount reconciliation notifies subscriber with 'no-preference'.
    expect(observed).toEqual(['unknown', 'no-preference']);

    value = 'reduce';
    trigger.invalidate?.();
    expect(readCurrent?.()).toBe('reduce');
    expect(observed).toEqual(['unknown', 'no-preference', 'reduce']);

    await session.unmount();
    expect(releaseCalls).toBe(1);
    expect(readCurrent?.()).toBe('unknown');

    await session.dispose();
  });
});
