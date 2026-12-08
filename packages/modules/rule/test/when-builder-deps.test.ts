import { describe, expect, it } from 'vitest';
import { createContextKey } from '@proto.ui/core';
import { createWhenBuilder } from '../src/when-builder';

describe('createWhenBuilder dependency deduplication', () => {
  it('preserves distinct ContextKey objects and distinct Symbol state IDs without string collision', () => {
    const keyA = createContextKey<{ open: boolean }>('ctx-a');
    const keyB = createContextKey<{ open: boolean }>('ctx-b');
    const symA = Symbol('same');
    const symB = Symbol('same');
    const stateA = { __stateId: symA, get: () => true } as any;
    const stateB = { __stateId: symB, get: () => false } as any;

    const { w, getDeps } = createWhenBuilder<Record<string, unknown>>();
    w.all(
      w.ctx(keyA).eq({ open: true } as any),
      w.ctx(keyB).eq({ open: false } as any),
      w.ctx(keyA).eq({ open: false } as any),
      w.state(stateA).eq(true),
      w.state(stateB).eq(false),
      w.state(stateA).eq(false)
    );

    const deps = getDeps();
    const ctxDeps = deps.filter((d) => d.kind === 'context');
    const stateDeps = deps.filter((d) => d.kind === 'state');

    expect(ctxDeps.map((d) => d.key)).toEqual([keyA, keyB]);
    expect(stateDeps.map((d) => d.id)).toEqual([symA, symB]);
  });
});
