import { describe, expect, it, vi } from 'vitest';
import {
  createAnatomyFamily,
  definePrototype,
  HOST_ELEMENT_CAP,
  type CollectionHandles,
  type CollectionItemHandles,
  type OverlayHandle,
} from '@proto.ui/core';
import { createRuntimeSession } from '@proto.ui/runtime';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_ORDER_OBSERVER_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import { OVERLAY_GLOBAL_MOUNT_CAP, OVERLAY_TARGET_HOST_CAP } from '@proto.ui/module-overlay';
import { asCollection, asCollectionItem, asOverlay } from '../src';
import { definePrivilegedAsHook } from '../src/privileged';

describe('@proto.ui/hooks composition and lifecycle behavior', () => {
  it('definePrivilegedAsHook handles mode: configurable reuse and retries after failed initial setup', async () => {
    let configurableSetups = 0;
    let configurableReuses = 0;
    const useConfigurable = definePrivilegedAsHook({
      name: 'testConfigurableHook',
      mode: 'configurable',
      setup() {
        configurableSetups += 1;
        return { tag: 'first' };
      },
      reuse({ registration }) {
        configurableReuses += 1;
        return registration.state.result as { tag: string };
      },
    });

    let failOnce = true;
    let onceSetups = 0;
    const useRecoverableOnce = definePrivilegedAsHook({
      name: 'testRecoverableOnceHook',
      mode: 'once',
      setup() {
        onceSetups += 1;
        if (failOnce) {
          failOnce = false;
          throw new Error('transient setup failure');
        }
        return { ok: true };
      },
    });

    let firstHandle: unknown;
    let secondHandle: unknown;
    let recovered: unknown;
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'test-privileged-hook-proto',
      setup() {
        firstHandle = useConfigurable();
        secondHandle = useConfigurable();

        expect(() => useRecoverableOnce()).toThrow('transient setup failure');
        recovered = useRecoverableOnce();
      },
    });

    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => ({}),
      schedule: (fn) => fn(),
      commit: (_c, s) => s?.done(),
    });
    await session.mount();
    expect(configurableSetups).toBe(1);
    expect(configurableReuses).toBe(1);
    expect(secondHandle).toBe(firstHandle);
    expect(onceSetups).toBe(2);
    expect(recovered).toEqual({ ok: true });
    await session.dispose();
  });

  it('asCollection and asCollectionItem support setup reconfiguration cleanly and reset item position when leaving domain or unmounting', async () => {
    const family = createAnatomyFamily('test-collection-reset', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        item: { cardinality: { min: 0, max: '*' } },
      },
    });
    const rootToken = {};
    const itemToken = {};
    let attachedParent: object | null = rootToken;
    let provider!: CollectionHandles;
    let item!: CollectionItemHandles;

    const rootProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'test-coll-root',
      setup() {
        provider = asCollection();
        provider.configure({ family, rootRole: 'root' });
        // Second configure during setup must succeed without duplicate claim/expose failure.
        provider.configure({ family, rootRole: 'root', itemRole: 'item' });
      },
    });
    const itemProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'test-coll-item',
      setup() {
        item = asCollectionItem();
        item.configure({ family, getMeta: () => ({ id: 'initial' }) });
        item.configure({ family, getMeta: () => ({ id: 'updated' }) });
      },
    });

    const make = (proto: any, token: object) =>
      createRuntimeSession(proto, {
        prototypeName: proto.name,
        getRawProps: () => ({}),
        schedule: (fn) => fn(),
        commit: (_c, s) => s?.done(),
        onRuntimeReady(w) {
          w.attach('anatomy', [
            [ANATOMY_INSTANCE_TOKEN_CAP, token],
            [ANATOMY_PARENT_CAP, (t: unknown) => (t === itemToken ? attachedParent : null)],
            [ANATOMY_GET_PROTO_CAP, (t: unknown) => (t === rootToken ? rootProto : itemProto)],
            [ANATOMY_ROOT_TARGET_CAP, () => ({})],
            [ANATOMY_ORDER_OBSERVER_CAP, () => () => {}],
          ]);
        },
      });

    const rootSession = make(rootProto, rootToken);
    const itemSession = make(itemProto, itemToken);
    try {
      await rootSession.mount();
      await itemSession.mount();
      expect(provider.getItems()[0]).toMatchObject({ id: 'updated', index: 0, total: 1 });
      expect(item.collectionIndex.get()).toBe(0);
      expect(item.collectionTotal.get()).toBe(1);
      expect(item.collectionFirst.get()).toBe(true);
      expect(item.collectionLast.get()).toBe(true);

      // Unmounting must reset position fields rather than retaining stale lastKnownPosition.
      await itemSession.unmount();
      expect(item.collectionIndex.get()).toBe(-1);
      expect(item.collectionTotal.get()).toBe(0);
      expect(item.collectionFirst.get()).toBe(false);
      expect(item.collectionLast.get()).toBe(false);

      // Remounting detached outside the collection domain reports -1 / 0 (never stale 0 / 1).
      attachedParent = null;
      await itemSession.mount();
      expect(item.collectionIndex.get()).toBe(-1);
      expect(item.collectionTotal.get()).toBe(0);
      expect(item.getSnapshot()).toMatchObject({
        id: 'updated',
        index: -1,
        total: 0,
        first: false,
        last: false,
      });
    } finally {
      await itemSession.dispose();
      await rootSession.dispose();
    }
  });

  it('asOverlay preserves explicit registerContent(customTarget) across onMounted instead of overwriting with host element', async () => {
    const hostEl = document.createElement('div');
    const customTarget = document.createElement('section');
    const mountSpy = vi.fn();
    const unmountSpy = vi.fn();
    let overlay!: OverlayHandle<any>;

    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'test-overlay-explicit-content',
      setup() {
        overlay = asOverlay();
        overlay.configure({ defaultOpen: true, portal: true });
        overlay.registerContent(customTarget);
      },
    });

    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => ({}),
      schedule: (fn) => fn(),
      commit: (_c, s) => s?.done(),
      onRuntimeReady(w) {
        w.attach('overlay', [
          [HOST_ELEMENT_CAP, hostEl],
          [
            OVERLAY_TARGET_HOST_CAP,
            {
              root: () => hostEl,
              resolve: (candidate: unknown) =>
                candidate === hostEl || candidate === customTarget ? candidate : null,
            },
          ],
          [
            OVERLAY_GLOBAL_MOUNT_CAP,
            {
              mount: mountSpy,
              unmount: unmountSpy,
            },
          ],
        ]);
      },
    });

    await session.mount();
    expect(mountSpy).toHaveBeenCalled();
    expect(mountSpy.mock.calls.at(-1)?.[0]).toBe(customTarget);
    expect(mountSpy).not.toHaveBeenCalledWith(hostEl);

    // Clearing explicit content with null restores automatic host element registration on remount.
    await session.unmount();
    session.invokeInCallbackScope(() => overlay.registerContent(null));
    mountSpy.mockClear();
    await session.mount();
    expect(mountSpy).toHaveBeenCalledWith(hostEl);

    await session.dispose();
  });
});
