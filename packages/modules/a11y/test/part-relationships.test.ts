import { describe, expect, it, vi } from 'vitest';
import { createA11ySemanticObjectRef, createAnatomyFamily } from '@proto.ui/core';
import {
  createA11yPartRelationshipRegistry,
  type A11yPartOwnerSnapshot,
} from '../src/part-relationships';

function family() {
  return createAnatomyFamily('relationship-test', {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      source: { cardinality: { min: 0, max: '*' } },
      target: { cardinality: { min: 0, max: '*' } },
    },
  });
}

function fixture() {
  const registry = createA11yPartRelationshipRegistry();
  const scope = {};
  const anatomy = family();
  const sourceRef = createA11ySemanticObjectRef();
  const targetRef = createA11ySemanticObjectRef();
  const notify = vi.fn();
  const source = registry.createOwner(sourceRef, notify);
  const target = registry.createOwner(targetRef, () => {});
  const targetInput: A11yPartOwnerSnapshot = {
    epoch: 1,
    available: true,
    parts: [{ family: anatomy, scope, role: 'target', key: 'a+b' }],
    relationships: [],
  };
  const sourceInput: A11yPartOwnerSnapshot = {
    epoch: 1,
    available: true,
    parts: [],
    relationships: [
      {
        family: anatomy,
        scope,
        role: 'source',
        key: 'a+b',
        relation: 'controls',
        targetRole: 'target',
      },
    ],
  };
  source.update(sourceInput);
  target.update(targetInput);
  return {
    registry,
    scope,
    anatomy,
    sourceRef,
    targetRef,
    source,
    target,
    sourceInput,
    targetInput,
    notify,
  };
}

describe('same-domain A11y part relationships', () => {
  it('carries the exact structural tuple and both view epochs', () => {
    const f = fixture();
    expect(f.source.getRelationships()).toEqual([
      {
        family: f.anatomy,
        scope: f.scope,
        source: f.sourceRef,
        sourceRole: 'source',
        targetRole: 'target',
        relation: 'controls',
        key: 'a+b',
        sourceEpoch: 1,
        targetEpoch: 1,
        target: f.targetRef,
      },
    ]);
    expect(f.source.getDiagnostics()).toEqual([]);
  });

  it.each(['family', 'scope', 'role', 'key'] as const)('does not match a different %s', (field) => {
    const f = fixture();
    const values = { family: family(), scope: {}, role: 'source', key: 'a b' };
    f.target.update({
      ...f.targetInput,
      parts: [{ ...f.targetInput.parts[0]!, [field]: values[field] }],
    });
    expect(f.source.getRelationships()[0]?.target).toBeNull();
    expect(f.source.getDiagnostics()).toEqual([{ relation: 'controls', code: 'missing-target' }]);
  });

  it('does not rescan all logical owners for each relationship in one publication', () => {
    const f = fixture();
    const sources = Array.from({ length: 8 }, () => {
      const source = f.registry.createOwner(createA11ySemanticObjectRef(), () => {});
      source.update(f.sourceInput);
      return source;
    });

    const values = vi.spyOn(Map.prototype, 'values');
    try {
      f.target.update({ ...f.targetInput, epoch: 2 });
      const ownerScans = values.mock.contexts.filter(
        (owners) => owners instanceof Map && owners.has(f.sourceRef) && owners.has(f.targetRef)
      );
      expect(ownerScans.length).toBeLessThanOrEqual(2);
    } finally {
      values.mockRestore();
    }
    for (const source of [f.source, ...sources]) {
      expect(source.getRelationships()[0]).toMatchObject({
        target: f.targetRef,
        targetEpoch: 2,
      });
    }
  });

  it('fails closed for duplicate logical members, even while one is detached', () => {
    const f = fixture();
    const duplicate = f.registry.createOwner(createA11ySemanticObjectRef(), () => {});
    duplicate.update({ ...f.targetInput, available: false });
    expect(f.source.getRelationships()[0]?.target).toBeNull();
    expect(f.source.getDiagnostics()).toEqual([{ relation: 'controls', code: 'ambiguous-target' }]);
    duplicate.dispose();
    expect(f.source.getRelationships()[0]?.target).toBe(f.targetRef);
  });

  it('withdraws each detached endpoint, resumes new epochs and ignores late old-epoch input', () => {
    const f = fixture();
    f.target.update({ ...f.targetInput, available: false });
    expect(f.source.getRelationships()[0]).toMatchObject({ target: null, targetEpoch: 1 });
    f.target.update({ ...f.targetInput, epoch: 2 });
    expect(f.source.getRelationships()[0]).toMatchObject({ target: f.targetRef, targetEpoch: 2 });
    f.target.update({ ...f.targetInput, available: false });
    expect(f.source.getRelationships()[0]?.target).toBe(f.targetRef);
    f.source.update({ ...f.sourceInput, available: false });
    expect(f.source.getRelationships()[0]?.target).toBeNull();
    f.source.update({ ...f.sourceInput, epoch: 3 });
    expect(f.source.getRelationships()[0]).toMatchObject({ target: f.targetRef, sourceEpoch: 3 });
  });

  it('atomically moves a logical membership and suppresses equality notifications', () => {
    const f = fixture();
    const observations: unknown[] = [];
    f.notify.mockImplementation(() => observations.push(f.source.getRelationships()[0]?.target));
    f.notify.mockClear();
    f.target.update({ ...f.targetInput });
    expect(f.notify).not.toHaveBeenCalled();
    f.target.update({ ...f.targetInput, parts: [{ ...f.targetInput.parts[0]!, key: 'a b' }] });
    expect(observations).toEqual([null]);
    f.source.update({
      ...f.sourceInput,
      relationships: [{ ...f.sourceInput.relationships[0]!, key: 'a b' }],
    });
    expect(observations).toEqual([null, f.targetRef]);
  });

  it('reconciles reentrant changes without recursively publishing an unchanged tuple', () => {
    const f = fixture();
    f.notify.mockClear();
    f.notify.mockImplementation(() => {
      f.source.update(f.sourceInput);
      if (!f.source.getRelationships()[0]?.target) f.target.update(f.targetInput);
    });
    f.target.update({ ...f.targetInput, parts: [] });
    expect(f.notify).toHaveBeenCalledTimes(2);
    expect(f.source.getRelationships()[0]?.target).toBe(f.targetRef);
  });

  it('removes terminal memberships and never revives disposed sources or targets', () => {
    const f = fixture();
    f.target.dispose();
    expect(f.source.getRelationships()[0]?.target).toBeNull();
    f.target.update(f.targetInput);
    expect(f.source.getRelationships()[0]?.target).toBeNull();
    f.source.dispose();
    f.notify.mockClear();
    const replacement = f.registry.createOwner(createA11ySemanticObjectRef(), () => {});
    replacement.update(f.targetInput);
    expect(f.source.getRelationships()).toEqual([]);
    expect(f.notify).not.toHaveBeenCalled();
  });

  it('does not lose a pending peer notification when another callback reenters the registry', () => {
    const f = fixture();
    const notifyPeer = vi.fn();
    const peer = f.registry.createOwner(createA11ySemanticObjectRef(), notifyPeer);
    peer.update(f.sourceInput);
    notifyPeer.mockClear();
    const unrelated = f.registry.createOwner(createA11ySemanticObjectRef(), () => {});
    f.notify.mockImplementation(() =>
      unrelated.update({ epoch: 2, available: false, parts: [], relationships: [] })
    );
    f.target.update({ ...f.targetInput, available: false });
    expect(notifyPeer).toHaveBeenCalledTimes(1);
    expect(peer.getRelationships()[0]?.target).toBeNull();
  });

  it('delivers peer withdrawal and retries a failed projector without a new tuple change', () => {
    const f = fixture();
    const notifyPeer = vi.fn();
    const peer = f.registry.createOwner(createA11ySemanticObjectRef(), notifyPeer);
    peer.update(f.sourceInput);
    f.notify.mockClear();
    notifyPeer.mockClear();
    const failure = new Error('projector failed once');
    f.notify.mockImplementationOnce(() => {
      throw failure;
    });

    const detached = { ...f.targetInput, available: false };
    expect(() => f.target.update(detached)).toThrow(failure);
    expect(f.source.getRelationships()[0]?.target).toBeNull();
    expect(peer.getRelationships()[0]?.target).toBeNull();
    expect(notifyPeer).toHaveBeenCalledTimes(1);

    // A failed owner must stay pending even when a later input is otherwise identical.
    expect(() => f.target.update(detached)).not.toThrow();
    expect(f.notify).toHaveBeenCalledTimes(2);
    expect(notifyPeer).toHaveBeenCalledTimes(1);
  });

  it('reports every projector failure while leaving each failed owner retryable', () => {
    const f = fixture();
    const first = new Error('first projector');
    const second = new Error('second projector');
    const notifyPeer = vi.fn();
    const peer = f.registry.createOwner(createA11ySemanticObjectRef(), notifyPeer);
    peer.update(f.sourceInput);
    notifyPeer.mockClear();
    notifyPeer.mockImplementationOnce(() => {
      throw second;
    });
    f.notify.mockClear();
    f.notify.mockImplementationOnce(() => {
      throw first;
    });

    const detached = { ...f.targetInput, available: false };
    try {
      f.target.update(detached);
      throw new Error('expected projection failures');
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      expect((error as AggregateError).errors).toEqual([first, second]);
    }
    expect(() => f.target.update(detached)).not.toThrow();
    expect(f.notify).toHaveBeenCalledTimes(2);
    expect(notifyPeer).toHaveBeenCalledTimes(2);
  });

  it('keeps diagnostics bounded and accepts exact keys without CSS or object-key interpretation', () => {
    const f = fixture();
    for (const key of ['__proto__', '[id="x"]', ' a ', 'a b']) {
      f.target.update({ ...f.targetInput, parts: [{ ...f.targetInput.parts[0]!, key }] });
      f.source.update({
        ...f.sourceInput,
        relationships: [{ ...f.sourceInput.relationships[0]!, key }],
      });
      expect(f.source.getRelationships()[0]?.target).toBe(f.targetRef);
    }
    for (let epoch = 2; epoch < 12; epoch++) {
      f.source.update({
        ...f.sourceInput,
        epoch,
        relationships: [{ ...f.sourceInput.relationships[0]!, key: '' }],
      });
      expect(f.source.getDiagnostics()).toEqual([{ relation: 'controls', code: 'missing-key' }]);
    }
    f.source.update({
      ...f.sourceInput,
      epoch: 12,
      relationships: [{ ...f.sourceInput.relationships[0]!, scope: null }],
    });
    expect(f.source.getDiagnostics()).toEqual([{ relation: 'controls', code: 'missing-source' }]);
  });
});

it('watches observed and borrowed State handles via statePort outside setup without throwing phase errors', async () => {
  const { CapsVault, SYS_CAP } = await import('@proto.ui/module-base');
  const { StateModuleImpl } = await import('@proto.ui/module-state');
  const { createA11yModule } = await import('../src/create');
  const { A11Y_PROJECT_CAP } = await import('../src/caps');

  let phase: 'setup' | 'callback' = 'setup';
  const sys = {
    execPhase: () => phase,
    ensureSetup: (op: string) => {
      if (phase !== 'setup') throw new Error(`setup-only: ${op}`);
    },
    ensureCallback: () => {},
    ensureNotDisposed: () => {},
    isDisposed: () => false,
  };
  const stateMod = new StateModuleImpl(sys as any);
  const ownedKey = stateMod.facade.string('key', 'a');
  const observedKey = stateMod.port.createObservedHandle(ownedKey);
  const ownedHidden = stateMod.facade.bool('hidden', false);
  const borrowedHidden = stateMod.port.createBorrowedHandle(ownedHidden);

  const family = createAnatomyFamily('obs-family', {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      item: { cardinality: { min: 0, max: '*' } },
    },
  });
  const caps = new CapsVault();
  caps.attachBase([[SYS_CAP, sys as any]]);
  const snapshots: Array<{ tree?: { hidden?: boolean } }> = [];
  caps.attach([[A11Y_PROJECT_CAP, (s: any) => snapshots.push(s)]]);
  const mod = createA11yModule({
    init: { prototypeName: 'obs-a11y', declarations: [] },
    caps,
    deps: {
      requirePort: () => stateMod.port as any,
      requireFacade: () => {
        throw new Error('unused');
      },
      tryPort: () => undefined,
      tryFacade: () => undefined,
    },
  });

  mod.facade.part(family, { key: observedKey as any });
  mod.facade.tree({ hidden: borrowedHidden as any });

  // Switch out of setup before mounting; observed/borrowed .watch() would throw if called directly.
  phase = 'callback';
  expect(() => {
    mod.hooks.onInstancePhase?.('alive');
    mod.hooks.onMountPhase?.('mounted', 1);
    mod.hooks.onProtoPhase?.('mounted');
  }).not.toThrow();

  borrowedHidden.set(true);
  expect(snapshots.at(-1)?.tree?.hidden).toBe(true);
  mod.hooks.dispose?.();
  stateMod.dispose();
});

it('publishes one ordered lease per key and withdraws every group member together', () => {
  const f = fixture();
  const secondRef = createA11ySemanticObjectRef();
  const second = f.registry.createOwner(secondRef, () => {});
  const secondInput = {
    ...f.targetInput,
    epoch: 2,
    parts: [{ ...f.targetInput.parts[0]!, key: 'second' }],
  };
  second.update(secondInput);
  const group = (keys: readonly string[]): A11yPartOwnerSnapshot => ({
    ...f.sourceInput,
    relationships: [
      {
        family: f.anatomy,
        scope: f.scope,
        role: 'source',
        relation: 'labelledBy',
        targetRole: 'target',
        keys,
      },
    ],
  });
  const keys = ['second', 'a+b'];
  f.source.update(group(keys));
  const view = () =>
    f.source.getRelationships().map((r) => ({
      key: r.key,
      target: r.target,
      epoch: r.targetEpoch,
    }));
  const valid = [
    { key: 'second', target: secondRef, epoch: 2 },
    { key: 'a+b', target: f.targetRef, epoch: 1 },
  ];
  expect(view()).toEqual(valid);
  f.notify.mockClear();
  f.source.update(group([...keys]));
  expect(f.notify).not.toHaveBeenCalled();
  keys.reverse(); // the declaration owns a snapshot, not the caller's array.
  expect(view()).toEqual(valid);
  f.source.update(group(keys));
  expect(view()).toEqual([...valid].reverse());
  const duplicate = f.registry.createOwner(createA11ySemanticObjectRef(), () => {});
  duplicate.update({ ...secondInput, available: false });
  expect(view().map((entry) => entry.target)).toEqual([null, null]);
  duplicate.dispose();
  expect(view()).toEqual([...valid].reverse());
  f.source.update(group(['second', 'second']));
  expect(view().map((entry) => entry.target)).toEqual([null, null]);
  expect(f.source.getDiagnostics()).toContainEqual({
    relation: 'labelledBy',
    code: 'duplicate-key',
  });
  f.source.update(group(['second', 'missing']));
  expect(view().map((entry) => entry.target)).toEqual([null, null]);
  f.source.update(group([]));
  expect(view().map((entry) => entry.target)).toEqual([null]);
  f.source.update(group(['second', 'a+b']));
  expect(view()).toEqual(valid);

  const seen: unknown[][] = [];
  f.notify.mockImplementation(() => {
    const refs = view().map((entry) => entry.target);
    seen.push(refs);
    if (refs.every((ref) => ref === null)) second.update({ ...secondInput, epoch: 3 });
  });
  second.update({ ...secondInput, available: false });
  expect(seen).toEqual([
    [null, null],
    [secondRef, f.targetRef],
  ]);
  expect(view()[0]).toEqual({ key: 'second', target: secondRef, epoch: 3 });
  second.update({ ...secondInput, available: false });
  expect(view()[0]?.target).toBe(secondRef);
  f.notify.mockImplementation(() => {});
  second.dispose();
  expect(view().map((entry) => entry.target)).toEqual([null, null]);
  f.source.dispose();
  f.target.dispose();
});

it('appends the actual source view once, only after all ordered labels resolve', () => {
  const f = fixture();
  const group = {
    family: f.anatomy,
    scope: f.scope,
    role: 'target',
    relation: 'labelledBy',
    targetRole: 'target',
    keys: ['a+b'],
    includeSelf: true as const,
  };
  const current = { ...f.sourceInput, relationships: [group] };
  f.source.update(current);
  expect(f.source.getRelationships().map((x) => x.target)).toEqual([f.targetRef, f.sourceRef]);
  expect(f.source.getRelationships()[1]).toMatchObject({
    self: true,
    group: true,
    key: null,
    sourceEpoch: 1,
    targetEpoch: 1,
    source: f.sourceRef,
    target: f.sourceRef,
    sourceRole: 'target',
    targetRole: 'target',
  });
  const values = () => f.source.getRelationships().map((x) => x.target);
  f.source.update({ ...current, relationships: [{ ...group, keys: [] }] });
  expect(values()).toEqual([null]);
  f.source.update({ ...current, relationships: [{ ...group, keys: ['a+b', 'missing'] }] });
  expect(values()).toEqual([null, null]);
  f.source.update({ ...current, relationships: [{ ...group, keys: ['a+b', 'a+b'] }] });
  expect(values()).toEqual([null, null]);
  f.source.update(current);
  expect(values()).toEqual([f.targetRef, f.sourceRef]);
  f.target.update({ ...f.targetInput, available: false });
  expect(values()).toEqual([null]);
  f.target.update({ ...f.targetInput, epoch: 2 });
  expect(values()).toEqual([f.targetRef, f.sourceRef]);
  f.source.update({ ...current, available: false });
  expect(values()).toEqual([null]);
  f.source.update({ ...current, epoch: 2 });
  expect(f.source.getRelationships()[1]).toMatchObject({
    sourceEpoch: 2,
    targetEpoch: 2,
    target: f.sourceRef,
  });
  const registered = {
    ...current,
    epoch: 2,
    parts: [{ family: f.anatomy, scope: f.scope, role: 'target', key: 'self' }],
  };
  f.source.update({ ...registered, relationships: [{ ...group, keys: ['a+b', 'self'] }] });
  expect(values()).toEqual([null, null]);
  expect(f.source.getDiagnostics()).toContainEqual({
    relation: 'labelledBy',
    code: 'duplicate-key',
  });
  f.source.update(registered);
  expect(values()).toEqual([f.targetRef, f.sourceRef]);
  f.source.dispose();
  expect(values()).toEqual([]);
});
