import { describe, expect, it } from 'vitest';
import { createContextKey } from '@proto.ui/core';
import { CapsVault, SYS_CAP } from '@proto.ui/module-base';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '../src/caps';
import { ContextModuleImpl } from '../src/impl';

describe('ContextModuleImpl disposal after caps reset or token replacement (C-CONTEXT-0012)', () => {
  it('cleans up subscriptions and providers even when CONTEXT_INSTANCE_TOKEN_CAP is cleared before dispose()', () => {
    const key = createContextKey<{ v: number }>('dispose-after-reset');
    const providerToken = { id: 'provider' };
    const consumerToken = { id: 'consumer' };
    const parentOf = (t: unknown) => (t === consumerToken ? providerToken : null);

    let execPhase: 'setup' | 'callback' = 'setup';
    const makeCaps = (token: object) => {
      const vault = new CapsVault();
      vault.attachBase([
        [
          SYS_CAP,
          {
            execPhase: () => execPhase,
            getCallbackCtx: () => ({}),
            ensureSetup() {},
            ensureRuntime() {},
            isDisposed: () => false,
          } as any,
        ],
        [CONTEXT_PARENT_CAP, parentOf],
      ]);
      vault.attach([[CONTEXT_INSTANCE_TOKEN_CAP, token]]);
      return vault;
    };

    const pVault = makeCaps(providerToken);
    const cVault = makeCaps(consumerToken);
    const pImpl = new ContextModuleImpl(pVault, 'provider');
    const cImpl = new ContextModuleImpl(cVault, 'consumer');

    const seen: number[] = [];
    pImpl.provide(key, { v: 1 });
    cImpl.subscribe(key, (_run, next) => seen.push(next.v));

    pImpl.onProtoPhase('mounted');
    cImpl.onProtoPhase('mounted');
    execPhase = 'callback';

    expect(
      pImpl.portDumpSubscriptions().filter((entry) => entry.instance === consumerToken)
    ).toHaveLength(1);

    // Detach attached caps (clears CONTEXT_INSTANCE_TOKEN_CAP) before disposal.
    cVault.resetAttached();
    cImpl.dispose();

    // Disposed consumer must not receive updates or remain registered in CONTEXT_CENTER.
    pImpl.update(key, { v: 2 });
    expect(seen).toEqual([]);
    expect(
      pImpl.portDumpSubscriptions().filter((entry) => entry.instance === consumerToken)
    ).toHaveLength(0);

    // Same for provider: clearing attached caps before dispose must still remove provider entry.
    execPhase = 'setup';
    const c2Vault = makeCaps({ id: 'consumer-2' });
    const c2Token = c2Vault.get(CONTEXT_INSTANCE_TOKEN_CAP);
    const p2Parent = (t: unknown) => (t === c2Token ? providerToken : null);
    c2Vault.attach([[CONTEXT_PARENT_CAP, p2Parent]]);
    const c2Impl = new ContextModuleImpl(c2Vault, 'consumer-2');
    c2Impl.trySubscribe(key);
    c2Impl.onProtoPhase('mounted');
    execPhase = 'callback';
    expect(c2Impl.tryRead(key)).toEqual({ v: 2 });

    expect(
      pImpl.portDumpProviders().filter((entry) => entry.instance === providerToken)
    ).toHaveLength(1);

    pVault.resetAttached();
    pImpl.dispose();

    expect(pImpl.portDumpProviders().filter((entry) => entry.instance === providerToken)).toEqual(
      []
    );
    expect(c2Impl.tryRead(key)).toBeNull();

    c2Impl.dispose();
  });

  it('cleans up previously registered tokens if CONTEXT_INSTANCE_TOKEN_CAP is replaced before dispose()', () => {
    const key = createContextKey<{ v: number }>('dispose-after-token-swap');
    const providerToken = { id: 'provider-swap' };
    const oldConsumerToken = { id: 'consumer-old' };
    const newConsumerToken = { id: 'consumer-new' };
    const parentOf = (t: unknown) =>
      t === oldConsumerToken || t === newConsumerToken ? providerToken : null;

    let execPhase: 'setup' | 'callback' = 'setup';
    const pVault = new CapsVault();
    pVault.attachBase([
      [
        SYS_CAP,
        {
          execPhase: () => execPhase,
          getCallbackCtx: () => ({}),
          ensureSetup() {},
          ensureRuntime() {},
          isDisposed: () => false,
        } as any,
      ],
      [CONTEXT_INSTANCE_TOKEN_CAP, providerToken],
      [CONTEXT_PARENT_CAP, parentOf],
    ]);
    const cVault = new CapsVault();
    cVault.attachBase([
      [
        SYS_CAP,
        {
          execPhase: () => execPhase,
          getCallbackCtx: () => ({}),
          ensureSetup() {},
          ensureRuntime() {},
          isDisposed: () => false,
        } as any,
      ],
      [CONTEXT_PARENT_CAP, parentOf],
    ]);
    cVault.attach([[CONTEXT_INSTANCE_TOKEN_CAP, oldConsumerToken]]);

    const pImpl = new ContextModuleImpl(pVault, 'provider-swap');
    const cImpl = new ContextModuleImpl(cVault, 'consumer-swap');

    const seen: number[] = [];
    pImpl.provide(key, { v: 1 });
    cImpl.subscribe(key, (_run, next) => seen.push(next.v));

    pImpl.onProtoPhase('mounted');
    cImpl.onProtoPhase('mounted');
    execPhase = 'callback';

    expect(
      pImpl.portDumpSubscriptions().filter((entry) => entry.instance === oldConsumerToken)
    ).toHaveLength(1);

    // Replace instance token before dispose().
    cVault.attach([[CONTEXT_INSTANCE_TOKEN_CAP, newConsumerToken]]);
    cImpl.dispose();

    pImpl.update(key, { v: 2 });
    expect(seen).toEqual([]);
    expect(
      pImpl.portDumpSubscriptions().filter((entry) => entry.instance === oldConsumerToken)
    ).toHaveLength(0);

    pImpl.dispose();
  });
});
