import { afterEach, describe, expect, it } from 'vitest';
import { createContextKey } from '@proto.ui/core';
import { CONTEXT_CENTER } from '../src/center';
import { ContextModuleImpl } from '../src/impl';
import { createSysCaps, makeCaps } from './utils/fake-caps';

const owned: ContextModuleImpl[] = [];
afterEach(() => {
  for (const impl of owned.splice(0)) impl.dispose();
});

describe('Context subscribe/trySubscribe unsubscribe and deferred callback lifetime', () => {
  it('removes callbacks from CONTEXT_CENTER when subscribe/trySubscribe disposers are called', () => {
    const keyReq = createContextKey<{ n: number }>('unsub-req');
    const keyOpt = createContextKey<{ n: number }>('unsub-opt');
    const parents = new Map<unknown, unknown>();
    const getParent = (token: unknown) => (parents.has(token) ? parents.get(token) : null);

    const make = () => {
      const token = {};
      const sys = createSysCaps();
      const impl = new ContextModuleImpl(
        makeCaps({ sys, instanceToken: token, getParent }),
        'test'
      );
      owned.push(impl);
      return { token, impl, sys };
    };

    const provider = make();
    const consumer = make();
    parents.set(consumer.token, provider.token);

    provider.impl.provide(keyReq, { n: 1 });
    provider.impl.provide(keyOpt, { n: 1 });

    const seen: number[] = [];
    const offReq = consumer.impl.subscribe(keyReq, (_, next) => seen.push(next.n));
    const offOpt = consumer.impl.trySubscribe(keyOpt, (_, next) => seen.push(next?.n ?? -1));

    const dumpForConsumer = () =>
      CONTEXT_CENTER.dumpSubscriptions().filter((row) => row.instance === consumer.token);

    expect(dumpForConsumer().map((r) => r.callbackCount)).toEqual([1, 1]);

    offReq();
    offOpt();
    expect(dumpForConsumer().map((r) => r.callbackCount)).toEqual([0, 0]);

    provider.sys.__setExecPhase('callback');
    consumer.sys.__setExecPhase('callback');
    provider.impl.update(keyReq, { n: 2 });
    provider.impl.update(keyOpt, { n: 2 });
    expect(seen).toEqual([]);
    // Subscription record itself remains intact so read/tryRead remain authorized.
    expect(consumer.impl.read(keyReq)).toEqual({ n: 2 });
    expect(consumer.impl.tryRead(keyOpt)).toEqual({ n: 2 });
  });

  it('re-checks active and isCurrent inside deferred callbackDispatcher for subscribe and trySubscribe', () => {
    const keyReq = createContextKey<{ n: number }>('deferred-req');
    const keyOpt = createContextKey<{ n: number }>('deferred-opt');
    const parents = new Map<unknown, unknown>();
    const getParent = (token: unknown) => (parents.has(token) ? parents.get(token) : null);
    const queued: Array<(ctx: unknown) => void> = [];

    const make = (defer = false) => {
      const token = {};
      const sys = createSysCaps();
      const impl = new ContextModuleImpl(
        makeCaps({ sys, instanceToken: token, getParent }),
        'deferred'
      );
      if (defer) impl.setCallbackDispatcher((fn) => queued.push(fn));
      owned.push(impl);
      return { token, impl, sys };
    };

    const provider = make();
    const otherProvider = make();
    const consumerA = make(true);
    const consumerB = make(true);
    parents.set(consumerA.token, provider.token);
    parents.set(consumerB.token, provider.token);

    provider.impl.provide(keyReq, { n: 1 });
    provider.impl.provide(keyOpt, { n: 1 });
    otherProvider.impl.provide(keyReq, { n: 99 });
    otherProvider.impl.provide(keyOpt, { n: 99 });

    const seenA: number[] = [];
    const seenB: number[] = [];
    const offA = consumerA.impl.subscribe(keyReq, (_, next) => seenA.push(next.n));
    consumerB.impl.trySubscribe(keyOpt, (_, next) => seenB.push(next?.n ?? -1));

    for (const item of [provider, otherProvider, consumerA, consumerB]) {
      item.sys.__setExecPhase('callback');
    }

    provider.impl.update(keyReq, { n: 2 });
    provider.impl.update(keyOpt, { n: 2 });
    expect(queued).toHaveLength(2);

    // Unsubscribe consumerA and reparent consumerB to otherProvider before queued callbacks run.
    offA();
    parents.set(consumerB.token, otherProvider.token);

    for (const run of queued.splice(0)) run({});
    expect(seenA).toEqual([]);
    expect(seenB).toEqual([]);
  });
});
