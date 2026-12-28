// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CapsVault, SYS_CAP } from '@proto.ui/module-base';
import { BOUNDARY_HOST_BRIDGE_CAP } from '../src/caps';
import { BoundaryModuleImpl } from '../src/impl';
import { createWebBoundaryHostBridge } from '../src/web/host-bridge';

const PROTO_PARENT_INSTANCE_MARK = Symbol.for('@proto.ui/adapter-base/__proto_parent_instance');

afterEach(() => {
  document.body.replaceChildren();
});

describe('Boundary linked-parent traversal and Shadow DOM pointerdown', () => {
  it('walks physical parentNode even when PROTO_PARENT_INSTANCE_MARK is set and guards cycles', () => {
    const bridge = createWebBoundaryHostBridge();
    const protoRoot = document.createElement('div');
    const regionWrapper = document.createElement('div');
    const protoChild = document.createElement('button');
    regionWrapper.append(protoChild);
    protoRoot.append(regionWrapper);
    document.body.append(protoRoot);

    // Linked Proto parent points directly to protoRoot, skipping regionWrapper.
    (protoChild as unknown as Record<symbol, unknown>)[PROTO_PARENT_INSTANCE_MARK] = protoRoot;

    const classification = bridge.classify({
      regions: [{ target: regionWrapper, role: 'content' }],
      sample: { type: 'pointerdown', target: protoChild },
    });
    expect(classification).toBe('inside');

    // Cycle in linked parents must still terminate cleanly and return outside for unrelated regions.
    const unrelated = document.createElement('div');
    document.body.append(unrelated);
    (protoRoot as unknown as Record<symbol, unknown>)[PROTO_PARENT_INSTANCE_MARK] = protoChild;
    expect(
      bridge.classify({
        regions: [{ target: unrelated, role: 'content' }],
        sample: { type: 'pointerdown', target: protoChild },
      })
    ).toBe('outside');
  });

  it('walks a shared ancestor graph once across disjoint and unresolved regions', () => {
    const bridge = createWebBoundaryHostBridge();
    const host = document.createElement('div');
    const target = document.createElement('button');
    host.attachShadow({ mode: 'open' }).append(target);
    const linked = document.createElement('div');
    const readLink = vi.fn(() => linked);
    Object.defineProperty(host, PROTO_PARENT_INSTANCE_MARK, { get: readLink });
    Object.defineProperty(linked, PROTO_PARENT_INSTANCE_MARK, { value: host });
    const regions = Array.from({ length: 64 }, () => ({ target: document.createElement('div') }));
    const sample = { type: 'focusin', target };

    expect(bridge.classify({ regions, sample })).toBe('outside');
    expect(readLink).toHaveBeenCalledTimes(1);
    const unresolved = [...regions, { target: null }];
    expect(bridge.classify({ regions: unresolved, sample })).toBe('unknown');
    expect(bridge.classify({ regions: [...unresolved, { target: linked }], sample })).toBe(
      'inside'
    );
    expect(readLink).toHaveBeenCalledTimes(3);
  });

  it('uses composedPath()[0] for host:pointerdown inside an open ShadowRoot', () => {
    const caps = new CapsVault();
    const listeners = new Map<string, ((event: unknown) => void)[]>();
    const scope = {};
    caps.attachBase([[SYS_CAP, { ensureSetup() {} } as any]]);
    caps.attach([[BOUNDARY_HOST_BRIDGE_CAP, createWebBoundaryHostBridge()]]);
    const eventPort = {
      getGlobalInputScope: () => scope,
      onGlobal(type: string, cb: (event: unknown) => void) {
        listeners.set(type, [...(listeners.get(type) ?? []), cb]);
        return {};
      },
    };

    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const trigger = document.createElement('button');
    shadow.append(trigger);
    document.body.append(host);

    const boundary = new BoundaryModuleImpl(caps, 'boundary-shadow-pointer', eventPort as any);
    const outside = vi.fn();
    boundary.registerRegion(trigger, { role: 'trigger' });
    boundary.observe('pointer.press');
    boundary.subscribeOutside(outside);
    boundary.onMountPhase('mounted', 1);

    try {
      // Simulate retargeted global pointerdown: event.target is the shadow host,
      // while composedPath()[0] is the inner trigger inside the open ShadowRoot.
      const nativeEvent = {
        target: host,
        composedPath: () => [trigger, shadow, host, document.body, document, window],
      };
      for (const cb of listeners.get('host:pointerdown') ?? []) cb(nativeEvent);
      expect(outside).not.toHaveBeenCalled();

      // Clicking outside the shadow host still fires outside.
      const outsideEl = document.createElement('button');
      document.body.append(outsideEl);
      const outsideEvent = {
        target: outsideEl,
        composedPath: () => [outsideEl, document.body, document, window],
      };
      for (const cb of listeners.get('host:pointerdown') ?? []) cb(outsideEvent);
      expect(outside).toHaveBeenCalledTimes(1);
    } finally {
      boundary.onProtoPhase('unmounted');
    }
  });
});
