import { describe, expect, it, vi } from 'vitest';
import { createContextKey } from '@proto.ui/core';
import { ContextCenter } from '../src/center';

describe('ContextCenter subscribe unsubscribe idempotency', () => {
  it('does not let calling an earlier unsubscribe twice remove a duplicate or re-subscribed callback', () => {
    const parent = {};
    const child = {};
    const getParent = (inst: unknown) => (inst === child ? parent : null);
    const key = createContextKey<{ count: number }>('count');
    const center = new ContextCenter();
    center.provide(parent, key, { count: 1 });

    // 1. Duplicate callback subscriptions: double-calling off1 must keep off2 active
    const cb = vi.fn();
    const off1 = center.subscribe(child, key, 'optional', cb);
    const off2 = center.subscribe(child, key, 'optional', cb);

    off1();
    off1();
    center.updateFromProvider(parent, key, { count: 2 }, null, getParent);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0]!.slice(1, 3)).toEqual([{ count: 2 }, { count: 1 }]);

    off2();
    center.updateFromProvider(parent, key, { count: 3 }, null, getParent);
    expect(cb).toHaveBeenCalledTimes(1);

    // 2. Unsubscribe then re-subscribe same callback: calling old off3 again must not remove off4
    const cb2 = vi.fn();
    const off3 = center.subscribe(child, key, 'optional', cb2);
    off3();
    const off4 = center.subscribe(child, key, 'optional', cb2);
    off3();

    center.updateFromProvider(parent, key, { count: 4 }, null, getParent);
    expect(cb2).toHaveBeenCalledTimes(1);
    expect(cb2.mock.calls[0]!.slice(1, 3)).toEqual([{ count: 4 }, { count: 3 }]);
    off4();
  });
});
