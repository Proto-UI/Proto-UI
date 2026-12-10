import { afterEach, describe, expect, it } from 'vitest';
import { createAnatomyFamily } from '@proto.ui/core';
import { CapsVault, SYS_CAP } from '@proto.ui/module-base';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_ORDER_OBSERVER_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
  type AnatomyOrderObserver,
  type AnatomyRootTarget,
} from '../src/caps';
import { AnatomyModuleImpl } from '../src/impl';

const live: AnatomyModuleImpl[] = [];
afterEach(() => {
  for (const impl of live.splice(0).reverse()) impl.dispose();
});

describe('AnatomyModuleImpl onCapsEpoch root target refresh', () => {
  it('refreshes claim.getRootTarget when ANATOMY_ROOT_TARGET_CAP attaches, changes, or detaches', () => {
    const family = createAnatomyFamily('caps-epoch-root-target', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const parents = new Map<unknown, unknown>();
    const rootToken = { name: 'root' };
    const itemToken = { name: 'item' };
    parents.set(rootToken, null);
    parents.set(itemToken, rootToken);

    const createVault = (token: { name: string }) => {
      const vault = new CapsVault();
      vault.attachBase([
        [SYS_CAP, { ensureSetup() {}, ensureRuntime() {} } as any],
        [ANATOMY_INSTANCE_TOKEN_CAP, token],
        [ANATOMY_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
        [ANATOMY_GET_PROTO_CAP, () => ({ name: token.name, setup() {} }) as any],
      ]);
      return vault;
    };

    const rootCaps = createVault(rootToken);
    const itemCaps = createVault(itemToken);

    const makeExpose = (name: string) =>
      ({
        has: (key: string) => key === 'name',
        get: () => name,
        getAll: () => ({ name }),
        keys: () => ['name'],
      }) as any;

    const rootImpl = new AnatomyModuleImpl(rootCaps, 'root', makeExpose('root'));
    const itemImpl = new AnatomyModuleImpl(itemCaps, 'item', makeExpose('item'));
    live.push(rootImpl, itemImpl);

    // Claimed before ANATOMY_ROOT_TARGET_CAP is attached.
    rootImpl.claim(family, { role: 'root' });
    itemImpl.claim(family, { role: 'item' });

    const itemPart = rootImpl.port.parts(family)!.find((part) => part.role === 'item')!;
    expect(rootImpl.port.resolvePartTarget(itemPart)).toBeNull();

    // Attach target cap after setup -> onCapsEpoch must refresh claim.getRootTarget.
    const el1 = { id: 'el1' };
    itemCaps.attach([[ANATOMY_ROOT_TARGET_CAP, () => el1]]);
    expect(rootImpl.port.resolvePartTarget(itemPart)).toBe(el1);

    // Replace target cap -> onCapsEpoch must resolve the new target.
    const el2 = { id: 'el2' };
    itemCaps.attach([[ANATOMY_ROOT_TARGET_CAP, () => el2]]);
    expect(rootImpl.port.resolvePartTarget(itemPart)).toBe(el2);

    // Reset attached caps -> claim.getRootTarget must clear back to null instead of staying pinned.
    itemCaps.resetAttached();
    expect(rootImpl.port.resolvePartTarget(itemPart)).toBeNull();
  });

  it('rebinds sharedOrderObservers when root target attaches, swaps, or clears across caps epochs', () => {
    const family = createAnatomyFamily('caps-epoch-shared-order-observer', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const parents = new Map<unknown, unknown>();
    const rootToken = { name: 'root' };
    const aToken = { name: 'a' };
    const bToken = { name: 'b' };
    parents.set(rootToken, null);
    parents.set(aToken, rootToken);
    parents.set(bToken, rootToken);

    let itemOrder = ['a', 'b'];
    const makeNode = (id: string): AnatomyRootTarget => ({
      compareDocumentPosition(other: AnatomyRootTarget) {
        const ai = itemOrder.indexOf(id);
        const bi = itemOrder.indexOf((other as { id?: string }).id ?? '');
        if (ai < 0 || bi < 0 || ai === bi) return 0;
        return ai < bi ? 4 : 2;
      },
      // @ts-expect-error test tag
      id,
    });
    const el1 = makeNode('root-1');
    const el2 = makeNode('root-2');
    const aEl = makeNode('a');
    const bEl = makeNode('b');

    const active = new Map<
      AnatomyRootTarget,
      { notify: () => void; starts: number; stops: number }
    >();
    const observer: AnatomyOrderObserver = (target, notify) => {
      const rec = active.get(target) ?? { notify, starts: 0, stops: 0 };
      rec.notify = notify;
      rec.starts += 1;
      active.set(target, rec);
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        rec.stops += 1;
      };
    };

    const createVault = (token: { name: string }) => {
      const vault = new CapsVault();
      vault.attachBase([
        [SYS_CAP, { ensureSetup() {}, ensureRuntime() {}, isDisposed: () => false } as any],
        [ANATOMY_INSTANCE_TOKEN_CAP, token],
        [ANATOMY_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
        [ANATOMY_GET_PROTO_CAP, () => ({ name: token.name, setup() {} }) as any],
        [ANATOMY_ORDER_OBSERVER_CAP, observer],
      ]);
      return vault;
    };

    const rootCaps = createVault(rootToken);
    const aCaps = createVault(aToken);
    const bCaps = createVault(bToken);
    aCaps.attach([[ANATOMY_ROOT_TARGET_CAP, () => aEl]]);
    bCaps.attach([[ANATOMY_ROOT_TARGET_CAP, () => bEl]]);

    const makeExpose = (name: string) =>
      ({
        has: (key: string) => key === 'name',
        get: () => name,
        getAll: () => ({ name }),
        keys: () => ['name'],
      }) as any;

    const rootImpl = new AnatomyModuleImpl(rootCaps, 'root', makeExpose('root'));
    const aImpl = new AnatomyModuleImpl(aCaps, 'a', makeExpose('a'));
    const bImpl = new AnatomyModuleImpl(bCaps, 'b', makeExpose('b'));
    live.push(rootImpl, aImpl, bImpl);

    rootImpl.claim(family, { role: 'root' });
    aImpl.claim(family, { role: 'item' });
    bImpl.claim(family, { role: 'item' });

    const seenByDescendant: string[][] = [];
    const seenByRoot: string[][] = [];
    aImpl.subscribeParts(family, 'item', (_ctx, parts) => {
      seenByDescendant.push(parts.map((p) => String(p.getExpose('name'))));
    });
    const unsubRoot = rootImpl.subscribeParts(family, 'item', (_ctx, parts) => {
      seenByRoot.push(parts.map((p) => String(p.getExpose('name'))));
    });

    // Descendant and root mount while root has no target yet -> no observer installed yet.
    rootImpl.onMountPhase('mounted', 1);
    aImpl.onMountPhase('mounted', 1);
    bImpl.onMountPhase('mounted', 1);
    expect(active.size).toBe(0);

    // Late root target attach must install observer on el1 for already-mounted subscribers.
    rootCaps.attach([[ANATOMY_ROOT_TARGET_CAP, () => el1]]);
    expect(active.get(el1)?.starts).toBe(1);
    expect(active.get(el1)?.stops).toBe(0);

    // Swap root target el1 -> el2 while BOTH root and descendant are subscribed:
    // el1 must stop and el2 must start exactly once.
    rootCaps.attach([[ANATOMY_ROOT_TARGET_CAP, () => el2]]);
    expect(active.get(el1)?.stops).toBe(1);
    expect(active.get(el2)?.starts).toBe(1);
    expect(active.get(el2)?.stops).toBe(0);

    // Reorder inside el2 delivers live order updates to both subscribers.
    itemOrder = ['b', 'a'];
    active.get(el2)!.notify();
    expect(seenByDescendant).toEqual([['b', 'a']]);
    expect(seenByRoot).toEqual([['b', 'a']]);

    // Unsubscribe root so only descendant listens; same-target caps epoch must not churn observer.
    unsubRoot();
    rootCaps.attach([[ANATOMY_ROOT_TARGET_CAP, () => el2]]);
    expect(active.get(el2)?.starts).toBe(1);
    expect(active.get(el2)?.stops).toBe(0);

    // Swap el2 -> el1 when ONLY descendant subscribes: el2 stops and el1 re-attaches cleanly.
    rootCaps.attach([[ANATOMY_ROOT_TARGET_CAP, () => el1]]);
    expect(active.get(el2)?.stops).toBe(1);
    expect(active.get(el1)?.starts).toBe(2);
    expect(active.get(el1)?.stops).toBe(1);

    itemOrder = ['a', 'b'];
    active.get(el1)!.notify();
    expect(seenByDescendant).toEqual([
      ['b', 'a'],
      ['a', 'b'],
    ]);

    // Clearing root target must tear down the observer instead of leaking it on el1.
    rootCaps.resetAttached();
    expect(active.get(el1)?.stops).toBe(2);
  });

  it('clears claim target, tears down sharedOrderObserver, and retires CENTER claims when attached ANATOMY_INSTANCE_TOKEN_CAP is reset', () => {
    const family = createAnatomyFamily('attached-token-reset-and-dispose', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const parents = new Map<unknown, unknown>();
    const rootToken = { name: 'root' };
    const aToken = { name: 'a' };
    const bToken = { name: 'b' };
    parents.set(rootToken, null);
    parents.set(aToken, rootToken);
    parents.set(bToken, rootToken);

    const makeNode = (id: string): AnatomyRootTarget => ({
      compareDocumentPosition: () => 0,
      // @ts-expect-error test tag
      id,
    });
    const rootEl = makeNode('root-el');
    const aEl = makeNode('a-el');
    const bEl = makeNode('b-el');

    const active = new Map<AnatomyRootTarget, { starts: number; stops: number }>();
    const observer: AnatomyOrderObserver = (target) => {
      const rec = active.get(target) ?? { starts: 0, stops: 0 };
      rec.starts += 1;
      active.set(target, rec);
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        rec.stops += 1;
      };
    };

    const createAttachedVault = (token: { name: string }, el: AnatomyRootTarget) => {
      const vault = new CapsVault();
      vault.attachBase([
        [SYS_CAP, { ensureSetup() {}, ensureRuntime() {}, isDisposed: () => false } as any],
        [ANATOMY_ORDER_OBSERVER_CAP, observer],
      ]);
      // Real adapters attach instance token, parent, proto, and root target in the attached layer.
      vault.attach([
        [ANATOMY_INSTANCE_TOKEN_CAP, token],
        [ANATOMY_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
        [ANATOMY_GET_PROTO_CAP, () => ({ name: token.name, setup() {} }) as any],
        [ANATOMY_ROOT_TARGET_CAP, () => el],
      ]);
      return vault;
    };

    const rootCaps = createAttachedVault(rootToken, rootEl);
    const aCaps = createAttachedVault(aToken, aEl);
    const bCaps = createAttachedVault(bToken, bEl);

    const makeExpose = (name: string) =>
      ({
        has: (key: string) => key === 'name',
        get: () => name,
        getAll: () => ({ name }),
        keys: () => ['name'],
      }) as any;

    const rootImpl = new AnatomyModuleImpl(rootCaps, 'root', makeExpose('root'));
    const aImpl = new AnatomyModuleImpl(aCaps, 'a', makeExpose('a'));
    const bImpl = new AnatomyModuleImpl(bCaps, 'b', makeExpose('b'));
    live.push(rootImpl, aImpl, bImpl);

    rootImpl.claim(family, { role: 'root' });
    aImpl.claim(family, { role: 'item' });
    bImpl.claim(family, { role: 'item' });

    const seenByRoot: string[][] = [];
    rootImpl.subscribeParts(family, 'item', (_ctx, parts) => {
      seenByRoot.push(parts.map((p) => String(p.getExpose('name'))));
    });
    aImpl.subscribeParts(family, 'item', () => {});

    rootImpl.onMountPhase('mounted', 1);
    aImpl.onMountPhase('mounted', 1);
    bImpl.onMountPhase('mounted', 1);

    const partA = rootImpl.port.parts(family)!.find((part) => part.getExpose('name') === 'a')!;
    expect(rootImpl.port.resolvePartTarget(partA)).toBe(aEl);
    expect(active.get(rootEl)).toEqual({ starts: 1, stops: 0 });

    // Resetting attached caps on `a` must clear its target without throwing.
    aCaps.resetAttached();
    expect(rootImpl.port.resolvePartTarget(partA)).toBeNull();

    // Disposing `a` after attached caps reset must still retire `a`'s CENTER claim and notify root.
    aImpl.dispose();
    expect(rootImpl.port.parts(family)!.map((part) => String(part.getExpose('name')))).toEqual([
      'root',
      'b',
    ]);
    expect(seenByRoot).toEqual([['b']]);

    // Resetting attached caps on `root` must tear down its sharedOrderObserver without throwing.
    rootCaps.resetAttached();
    expect(active.get(rootEl)).toEqual({ starts: 1, stops: 1 });

    // Disposing `root` after attached caps reset must retire `root`'s claim too.
    rootImpl.dispose();
    expect(bImpl.port.resolveDomainScope(family)).toBeNull();
  });

  it('retires the originally claimed token on dispose() even after ANATOMY_INSTANCE_TOKEN_CAP is swapped', () => {
    const family = createAnatomyFamily('swapped-token-dispose', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const parents = new Map<unknown, unknown>();
    const rootToken = { name: 'root' };
    const itemTokenA = { name: 'item-a' };
    const itemTokenB = { name: 'item-b' };
    parents.set(rootToken, null);
    parents.set(itemTokenA, rootToken);
    parents.set(itemTokenB, rootToken);

    const createVault = (token: { name: string }) => {
      const vault = new CapsVault();
      vault.attachBase([
        [SYS_CAP, { ensureSetup() {}, ensureRuntime() {}, isDisposed: () => false } as any],
        [ANATOMY_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
        [ANATOMY_GET_PROTO_CAP, () => ({ name: token.name, setup() {} }) as any],
      ]);
      vault.attach([[ANATOMY_INSTANCE_TOKEN_CAP, token]]);
      return vault;
    };

    const rootCaps = createVault(rootToken);
    const itemCaps = createVault(itemTokenA);
    const makeExpose = (name: string) =>
      ({
        has: (key: string) => key === 'name',
        get: () => name,
        getAll: () => ({ name }),
        keys: () => ['name'],
      }) as any;

    const rootImpl = new AnatomyModuleImpl(rootCaps, 'root', makeExpose('root'));
    const itemImpl = new AnatomyModuleImpl(itemCaps, 'item', makeExpose('item'));
    live.push(rootImpl, itemImpl);

    rootImpl.claim(family, { role: 'root' });
    itemImpl.claim(family, { role: 'item' });
    expect(rootImpl.port.parts(family)!.map((p) => p.role)).toEqual(['root', 'item']);

    // Swap token cap before disposal -> dispose() must retire itemTokenA, not leak it.
    itemCaps.attach([[ANATOMY_INSTANCE_TOKEN_CAP, itemTokenB]]);
    itemImpl.dispose();

    expect(rootImpl.port.parts(family)!.map((p) => p.role)).toEqual(['root']);
  });
});
