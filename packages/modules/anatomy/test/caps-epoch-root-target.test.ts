import { afterEach, describe, expect, it } from 'vitest';
import { createAnatomyFamily } from '@proto.ui/core';
import { CapsVault, SYS_CAP } from '@proto.ui/module-base';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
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
});
