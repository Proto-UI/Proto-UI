import { describe, expect, it, vi } from 'vitest';
import { createAnatomyFamily } from '@proto.ui/core';
import { AnatomyModuleImpl } from '../src/impl';
import { makeCaps } from './utils/fake-caps';

const expose = { has: () => false, get: () => undefined } as any;
describe('Anatomy catalog boundaries', () => {
  it('T-ANATOMY-0004-CASE-CANCEL: author unsubscribe is setup-only and rejection preserves the subscription', () => {
    const family = createAnatomyFamily('cancel', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const root = {},
      child = {};
    const make = (instance: object) =>
      makeCaps({
        instance,
        getParent: (i) => (i === child ? root : null),
        getPrototype: () => ({ name: 'part' }),
      });
    const caps = make(root),
      childCaps = make(child);
    const impl = new AnatomyModuleImpl(caps, 'root', expose),
      item = new AnatomyModuleImpl(childCaps, 'item', expose);
    try {
      impl.claim(family, { role: 'root' });
      const removed = vi.fn(),
        kept = vi.fn();
      const offRemoved = impl.subscribeParts(family, 'item', removed);
      offRemoved();
      const off = impl.subscribeParts(family, 'item', kept);
      caps.__sys.__setExecPhase('callback');
      expect(off).toThrow(/setup/i);
      expect(offRemoved).toThrow(/setup/i);
      item.claim(family, { role: 'item' });
      item.onProtoPhase('mounted');
      expect(removed).not.toHaveBeenCalled();
      expect(kept).toHaveBeenCalledTimes(1);
      caps.__sys.__setExecPhase('render');
      expect(off).toThrow(/setup/i);
    } finally {
      item.dispose();
      impl.dispose();
    }
  });

  it('delivers the same ordered role projection used to detect a membership change', () => {
    const family = createAnatomyFamily('role-snapshot', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const root = {},
      first = {},
      second = {};
    const getParent = vi.fn((instance: unknown) => (instance === root ? null : root));
    const modules = [root, first, second].map((instance, id) => {
      const caps = makeCaps({
        instance,
        getParent,
        getPrototype: () => ({ name: 'part' }),
      });
      return new AnatomyModuleImpl(caps, 'part', { has: () => true, get: () => id } as any);
    });
    const [rootImpl, firstImpl, secondImpl] = modules;
    try {
      rootImpl.claim(family, { role: 'root' });
      firstImpl.claim(family, { role: 'item' });
      const readsAtDispatch: unknown[] = [];
      const seen = vi.fn((_ctx, parts) =>
        parts.map((part: { getExpose(key: string): unknown }) => part.getExpose('id'))
      );
      rootImpl.port.setOrderCallbackDispatcher((fn) => {
        getParent.mockClear();
        fn('runtime');
        readsAtDispatch.push(...getParent.mock.calls.map(([instance]) => instance));
      });
      rootImpl.subscribeParts(family, 'item', seen);
      expect(seen).not.toHaveBeenCalled();

      secondImpl.claim(family, { role: 'item' });
      secondImpl.port.syncStructure();
      expect(seen).toHaveBeenCalledTimes(1);
      expect(seen.mock.results[0]?.value).toEqual([1, 2]);
      // The parts are those the change was found on, without another walk through the hosts.
      expect(readsAtDispatch).toEqual([]);

      secondImpl.dispose();
      expect(seen.mock.results[1]?.value).toEqual([1]);
    } finally {
      modules.reverse().forEach((impl) => impl.dispose());
    }
  });

  it('enumerates only family claims in instance registration order', () => {
    const family = createAnatomyFamily('claim-enumeration', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const unrelated = createAnatomyFamily('claim-enumeration', family.decl);
    const modules: AnatomyModuleImpl[] = [];
    const root = {};
    const make = (name: string, instance = {}) => {
      const caps = makeCaps({
        instance,
        getParent: (token) => (token === root ? null : root),
        getPrototype: () => ({ name }),
      });
      const owner = new AnatomyModuleImpl(caps, name, {
        has: () => true,
        get: () => name,
        getAll: () => ({}),
        keys: () => [],
      });
      modules.push(owner);
      return owner;
    };
    const rootOwner = make('root', root);
    const readNames = () => rootOwner.port.parts(family)?.map((part) => part.getExpose('name'));
    const readsInRegistrationOrder = () => {
      const sort = vi.spyOn(Array.prototype, 'sort');
      try {
        const names = readNames();
        expect(sort).not.toHaveBeenCalled();
        return names;
      } finally {
        sort.mockRestore();
      }
    };
    try {
      rootOwner.claim(family, { role: 'root' });
      const sharedToken = {};
      const shared = make('shared', sharedToken);
      shared.claim(unrelated, { role: 'item' });
      make('family-only').claim(family, { role: 'item' });
      for (let i = 0; i < 24; i++) make('unrelated').claim(unrelated, { role: 'item' });
      expect(readsInRegistrationOrder()).toEqual(['root', 'family-only']);

      shared.claim(family, { role: 'item' });
      const get = vi.spyOn(Map.prototype, 'get');
      let unrelatedReads = 0;
      try {
        expect(readsInRegistrationOrder()).toEqual(['root', 'shared', 'family-only']);
        unrelatedReads = get.mock.calls.filter(([key], index) => {
          const bucket = get.mock.contexts[index];
          return (
            key === family && bucket instanceof Map && bucket.has(unrelated) && !bucket.has(family)
          );
        }).length;
      } finally {
        get.mockRestore();
      }

      shared.dispose();
      expect(readsInRegistrationOrder()).toEqual(['root', 'family-only']);
      make('renewed', sharedToken).claim(family, { role: 'item' });
      expect(readsInRegistrationOrder()).toEqual(['root', 'family-only', 'renewed']);
      expect(unrelatedReads).toBe(0);
    } finally {
      modules.reverse().forEach((owner) => owner.dispose());
    }
  });

  it('T-ANATOMY-0004-CASE-HOST: isolates nearest domains and uses stable fallback without host targets', () => {
    const family = createAnatomyFamily('identity', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const sameName = createAnatomyFamily('identity', family.decl);
    const outer = {},
      inner = {},
      item = {},
      sibling = {};
    const parents = new Map([
      [outer, null],
      [inner, outer],
      [item, inner],
      [sibling, outer],
    ]);
    const modules = [outer, inner, item, sibling].map((instance, index) => {
      const caps = makeCaps({
        instance,
        getParent: (i) => parents.get(i as object) ?? null,
        getPrototype: () => ({ name: 'part' }),
      });
      const impl = new AnatomyModuleImpl(caps, 'part', expose);
      impl.claim(family, { role: index < 2 ? 'root' : 'item' });
      caps.__sys.__setExecPhase('callback');
      return impl;
    });
    try {
      expect(modules[0].partsOf(family, 'item')).toHaveLength(1);
      expect(modules[1].partsOf(family, 'item')).toHaveLength(1);
      expect(modules[2].indexOfSelf(family, 'item')).toBe(0);
      expect(modules[0].orderedParts(family)?.map((p) => p.role)).toEqual(['root', 'item']);
      expect(() => modules[0].parts(sameName)).toThrow();
      expect(Object.keys(modules[0].parts(family)![0]).sort()).toEqual([
        'getExpose',
        'hasExpose',
        'hasHook',
        'role',
      ]);
    } finally {
      modules.reverse().forEach((m) => m.dispose());
    }
  });
});

it('T-ANATOMY-0004-CASE-ORDER: real DOM observation reports role order changes once and releases the observer', async () => {
  const { createDomOrderObserver } = await import('../src/web/order-observer');
  const family = createAnatomyFamily('dom-order', {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      item: { cardinality: { min: 0, max: '*' } },
    },
  });
  const root = document.createElement('div'),
    a = document.createElement('div'),
    b = document.createElement('div');
  root.append(a, b);
  document.body.append(root);
  let observerStarts = 0,
    observerStops = 0;
  const modules = [root, a, b].map((instance, index) => {
    const caps = makeCaps({
      instance,
      getParent: (i) => (i === root ? null : root),
      getPrototype: () => ({ name: 'part' }),
      getRootTarget: (i) => i,
      orderObserver: (target, notify) => {
        observerStarts++;
        const off = createDomOrderObserver(target as HTMLElement, notify);
        return () => {
          observerStops++;
          off();
        };
      },
    });
    const impl = new AnatomyModuleImpl(caps, 'part', { has: () => true, get: () => index } as any);
    impl.claim(family, { role: index === 0 ? 'root' : 'item' });
    return { impl, caps };
  });
  const rootImpl = modules[0].impl;
  const peer = vi.fn();
  modules[1].impl.subscribeParts(family, 'item', peer);
  const seen: number[][] = [];
  rootImpl.subscribeParts(family, 'item', (_ctx, parts) =>
    seen.push(parts.map((p) => p.getExpose('id') as number))
  );
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
  try {
    for (const m of modules) {
      m.caps.__sys.__setExecPhase('callback');
      m.impl.onMountPhase('mounted', 1);
    }
    expect(observerStarts).toBe(1);
    expect(seen).toEqual([]);
    expect(rootImpl.orderVersion(family)).toBe(0);
    root.insertBefore(b, a);
    await flush();
    expect(seen).toEqual([[2, 1]]);
    expect(peer).toHaveBeenCalledTimes(1);
    a.append(document.createTextNode('business content'));
    await flush();
    expect(seen).toHaveLength(1);
    expect(rootImpl.orderVersion(family)).toBe(1);
    rootImpl.onMountPhase('detached', 1);
    root.insertBefore(a, b);
    await flush();
    expect(seen).toHaveLength(1);
    rootImpl.dispose();
    root.insertBefore(b, a);
    await flush();
    expect(seen).toHaveLength(1);
  } finally {
    modules.reverse().forEach((m) => m.impl.dispose());
    expect(observerStops).toBe(observerStarts);
    root.remove();
  }
});

it('observes subsequent host order changes after a subscriber moves to another domain', async () => {
  const { createDomOrderObserver } = await import('../src/web/order-observer');
  const family = createAnatomyFamily('moving-order-observer', {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      item: { cardinality: { min: 0, max: '*' } },
    },
  });
  const rootA = document.createElement('div');
  const rootB = document.createElement('div');
  const moving = document.createElement('div');
  const peer = document.createElement('div');
  document.body.append(rootA, rootB);
  rootA.append(moving);
  rootB.append(peer);
  const started: unknown[] = [];
  const stopped: unknown[] = [];
  const modules = [rootA, rootB, moving, peer].map((instance, index) => {
    const caps = makeCaps({
      instance,
      getParent: (target) => (target as HTMLElement).parentElement,
      getPrototype: () => ({ name: 'moving-order-part' }),
      getRootTarget: (target) => target,
      orderObserver: (target, notify) => {
        started.push(target);
        const off = createDomOrderObserver(target as HTMLElement, notify);
        return () => {
          stopped.push(target);
          off();
        };
      },
    });
    const impl = new AnatomyModuleImpl(caps, 'part', {
      get: () => index,
      getAll: () => ({}),
      has: () => true,
      keys: () => [],
    });
    impl.claim(family, { role: index < 2 ? 'root' : 'item' });
    return { impl, caps };
  });
  const stable = modules[0]!.impl;
  const mover = modules[2]!.impl;
  const seen: unknown[][] = [];
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
  try {
    stable.subscribeParts(family, 'item', vi.fn());
    mover.subscribeParts(family, 'item', (_ctx, parts) =>
      seen.push(parts.map((part) => part.getExpose('id')))
    );
    for (const { impl, caps } of modules) {
      caps.__sys.__setExecPhase('callback');
      impl.onMountPhase('mounted', 1);
    }
    expect(started).toEqual([rootA]);

    rootB.append(moving);
    mover.port.syncStructure();
    await flush();
    expect(seen).toEqual([[3, 2]]);

    rootB.prepend(moving);
    await flush();
    expect(seen).toEqual([
      [3, 2],
      [2, 3],
    ]);
    expect(started).toEqual([rootA, rootB]);
    expect(stopped).toEqual([]);

    rootA.append(moving);
    mover.port.syncStructure();
    await flush();
    expect(seen).toEqual([[3, 2], [2, 3], [2]]);
    expect(started).toEqual([rootA, rootB]);
    expect(stopped).toEqual([rootB]);
  } finally {
    for (const { impl } of modules.reverse()) impl.dispose();
    rootA.remove();
    rootB.remove();
  }
});
