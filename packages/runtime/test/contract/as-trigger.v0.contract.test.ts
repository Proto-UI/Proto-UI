import { describe, it, expect } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { asTrigger } from '@proto.ui/hooks';
import type { Prototype } from '@proto.ui/core';
import type { RuntimeHost } from '../../src';
import { executeWithHost } from '../../src';
import type { PropsBaseType } from '@proto.ui/types';
import { EVENT_ROOT_TARGET_CAP, EVENT_GLOBAL_TARGET_CAP } from '@proto.ui/module-event';
import {
  AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP,
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_MERGE_GROUP_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';

class FakeTarget implements EventTarget {
  readonly logs: string[] = [];
  addEventListener(..._args: any[]): void {
    this.logs.push('add');
  }
  removeEventListener(..._args: any[]): void {
    this.logs.push('remove');
  }
  dispatchEvent(_event: Event): boolean {
    return true;
  }
}

const createHost = <P extends PropsBaseType>(name: string) => {
  const scheduled: Array<() => void> = [];
  const host: RuntimeHost<P> = {
    prototypeName: name,
    getRawProps: () => ({}) as any,
    commit(_children, signal) {
      signal?.done();
    },
    schedule(task) {
      scheduled.push(task);
      task();
    },
  };

  return { host };
};

describe('runtime contract: asTrigger (v0)', () => {
  it('AS-TRIGGER-0050: apply() marks a standalone trigger as a group member', () => {
    const childTarget = new FakeTarget() as any;

    const P = definePrototype({
      name: 'x-as-trigger-0050',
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
      setup(def) {
        asTrigger();
        return (r) => 'ok';
      },
    });

    const { host } = createHost(P.name);
    host.onRuntimeReady = (wiring) => {
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => childTarget],
        [EVENT_GLOBAL_TARGET_CAP, () => childTarget],
      ]);

      wiring.attach('as-trigger', [
        [AS_TRIGGER_INSTANCE_CAP, childTarget],
        [AS_TRIGGER_PARENT_CAP, () => null],
        [AS_TRIGGER_GET_PROTO_CAP, () => null],
      ]);
    };

    executeWithHost(P as any, host as any);

    expect(childTarget[Symbol.for('@proto.ui/as-trigger/confirm-owner')]).toBe(true);
  });

  it('AS-TRIGGER-0100: directly nested triggers merge into one group and retain local host events', () => {
    const parentInstance = {};
    const childInstance = {};
    const parentTarget = new FakeTarget();
    const childTarget = new FakeTarget();
    const groupAnchors = new Map<unknown, unknown>();

    const parentProto: Prototype = {
      name: 'x-parent-trigger',
      setup() {},
    } as any;

    Object.defineProperty(parentProto, '__asHooks', {
      get: () => [{ name: 'as-trigger', order: 0, privileged: true }],
      enumerable: false,
      configurable: false,
    });

    const P = definePrototype({
      name: 'x-as-trigger-0100',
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
      setup(def) {
        asTrigger();
        def.event.on('press.commit', () => {});
        def.event.on('host:click' as any, () => {});
        return (r) => 'ok';
      },
    });

    const { host } = createHost(P.name);
    host.onRuntimeReady = (wiring) => {
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => childTarget],
        [EVENT_GLOBAL_TARGET_CAP, () => childTarget],
      ]);

      wiring.attach('as-trigger', [
        [AS_TRIGGER_INSTANCE_CAP, childInstance],
        [AS_TRIGGER_PARENT_CAP, (inst: any) => (inst === childInstance ? parentInstance : null)],
        [AS_TRIGGER_GET_PROTO_CAP, (inst: any) => (inst === parentInstance ? parentProto : null)],
        [
          AS_TRIGGER_MERGE_GROUP_CAP,
          (inst: unknown, anchor: unknown) => groupAnchors.set(inst, anchor),
        ],
        [
          AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP,
          (inst: unknown) => (inst === parentInstance ? parentTarget : null),
        ],
      ]);
    };

    executeWithHost(P as any, host as any);

    expect(parentTarget.logs).toEqual(['add']);
    expect(childTarget.logs).toEqual(['add']);
    expect(groupAnchors.get(childInstance)).toBe(parentInstance);
    expect(groupAnchors.get(parentInstance)).toBe(parentInstance);
  });

  it('AS-TRIGGER-0150: a multi-level trigger chain forms one group anchored at the outermost member', () => {
    const grandInstance = {};
    const parentInstance = {};
    const childInstance = {};
    const grandTarget = new FakeTarget();
    const parentTarget = new FakeTarget();
    const childTarget = new FakeTarget();
    const groupAnchors = new Map<unknown, unknown>();

    const grandProto: Prototype = { name: 'x-grand-trigger', setup() {} } as any;
    const parentProto: Prototype = { name: 'x-parent-trigger', setup() {} } as any;

    Object.defineProperty(grandProto, '__asHooks', {
      get: () => [{ name: 'as-trigger', order: 0, privileged: true }],
      enumerable: false,
      configurable: false,
    });
    Object.defineProperty(parentProto, '__asHooks', {
      get: () => [{ name: 'as-trigger', order: 0, privileged: true }],
      enumerable: false,
      configurable: false,
    });

    const P = definePrototype({
      name: 'x-as-trigger-0150',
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
      setup(def) {
        asTrigger();
        def.event.on('press.commit', () => {});
        def.event.on('host:click' as any, () => {});
        return (r) => 'ok';
      },
    });

    const { host } = createHost(P.name);
    host.onRuntimeReady = (wiring) => {
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => childTarget],
        [EVENT_GLOBAL_TARGET_CAP, () => childTarget],
      ]);

      wiring.attach('as-trigger', [
        [AS_TRIGGER_INSTANCE_CAP, childInstance],
        [
          AS_TRIGGER_PARENT_CAP,
          (inst: any) =>
            inst === childInstance
              ? parentInstance
              : inst === parentInstance
                ? grandInstance
                : null,
        ],
        [
          AS_TRIGGER_GET_PROTO_CAP,
          (inst: any) =>
            inst === parentInstance ? parentProto : inst === grandInstance ? grandProto : null,
        ],
        [
          AS_TRIGGER_MERGE_GROUP_CAP,
          (inst: unknown, anchor: unknown) => groupAnchors.set(inst, anchor),
        ],
        [
          AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP,
          (inst: unknown) => (inst === grandInstance ? grandTarget : null),
        ],
      ]);
    };

    executeWithHost(P as any, host as any);

    expect(grandTarget.logs).toEqual(['add']);
    expect(parentTarget.logs).toEqual([]);
    expect(childTarget.logs).toEqual(['add']);
    expect(groupAnchors.get(childInstance)).toBe(grandInstance);
    expect(groupAnchors.get(parentInstance)).toBe(grandInstance);
    expect(groupAnchors.get(grandInstance)).toBe(grandInstance);
  });

  it('AS-TRIGGER-0200: when parent is NOT trigger, use self root target', () => {
    const parentTarget = new FakeTarget();
    const childTarget = new FakeTarget();

    const parentProto: Prototype = {
      name: 'x-parent-non-trigger',
      setup() {},
    } as any;

    Object.defineProperty(parentProto, '__asHooks', {
      get: () => [{ name: 'asOther' }],
      enumerable: false,
      configurable: false,
    });

    const P = definePrototype({
      name: 'x-as-trigger-0200',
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
      setup(def) {
        asTrigger();
        def.event.on('host:click' as any, () => {});
        return (r) => 'ok';
      },
    });

    const { host } = createHost(P.name);
    host.onRuntimeReady = (wiring) => {
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => childTarget],
        [EVENT_GLOBAL_TARGET_CAP, () => childTarget],
      ]);

      wiring.attach('as-trigger', [
        [AS_TRIGGER_INSTANCE_CAP, childTarget],
        [AS_TRIGGER_PARENT_CAP, (inst: any) => (inst === childTarget ? parentTarget : null)],
        [AS_TRIGGER_GET_PROTO_CAP, (inst: any) => (inst === parentTarget ? parentProto : null)],
      ]);
    };

    executeWithHost(P as any, host as any);

    expect(childTarget.logs).toEqual(['add']);
    expect(parentTarget.logs).toEqual([]);
  });
});
