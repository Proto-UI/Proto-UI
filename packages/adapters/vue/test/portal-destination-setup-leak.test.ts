import { describe, expect, it } from 'vitest';
import * as Vue from 'vue';
import { renderToString } from 'vue/server-renderer';
import { registerWebPortalDestination } from '@proto.ui/adapter-base';
import { definePrototype } from '@proto.ui/core';
import { createVueAdapter } from '../src/adapt';
import { flushVue } from './utils/vue';

function createRefTrackingVueRuntime() {
  let rootRefReads = 0;
  let nextRefIndex = 0;
  const runtime = {
    ...Vue,
    ref<T>(initial: T) {
      const isRootRef = nextRefIndex++ === 0;
      if (!isRootRef) return Vue.ref(initial);
      let current = initial;
      return Vue.customRef<T>((track, trigger) => ({
        get() {
          rootRefReads += 1;
          track();
          return current;
        },
        set(next: T) {
          current = next;
          trigger();
        },
      }));
    },
  };
  return {
    runtime,
    resetCounter() {
      nextRefIndex = 0;
    },
    get rootRefReads() {
      return rootRefReads;
    },
  };
}

function triggerPortalDestinationEvent() {
  const scene = document.createElement('section');
  const destination = document.createElement('div');
  scene.append(destination);
  document.body.append(scene);
  const unregister = registerWebPortalDestination(scene, destination);
  unregister();
  scene.remove();
}

describe('adapter-vue: portal-destination listener lifecycle', () => {
  it('does not leak a global portal-destination listener when prototype setup() throws', () => {
    const tracker = createRefTrackingVueRuntime();
    const throwingProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue3: 'block' } },
      },
      name: 'vue-setup-throw-portal-leak',
      setup() {
        throw new Error('intentional prototype setup failure');
      },
    });
    const Component = createVueAdapter(tracker.runtime as any)(throwingProto);
    const host = document.createElement('div');
    document.body.append(host);
    const app = Vue.createApp(Component);
    const errors: unknown[] = [];
    app.config.errorHandler = (err) => {
      errors.push(err);
    };

    try {
      tracker.resetCounter();
      app.mount(host);
      expect(errors).toHaveLength(1);

      const before = tracker.rootRefReads;
      triggerPortalDestinationEvent();
      expect(tracker.rootRefReads - before).toBe(0);
    } finally {
      app.unmount();
      host.remove();
    }
  });

  it('does not leak a global portal-destination listener during SSR renderToString', async () => {
    const tracker = createRefTrackingVueRuntime();
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-ssr-portal-leak',
      setup() {
        return (r) => r.el('span', 'ssr-ok');
      },
    });
    const Component = createVueAdapter(tracker.runtime as any)(proto);
    tracker.resetCounter();
    const html = await renderToString(Vue.createSSRApp(Component));
    expect(html).toContain('data-pui-root');

    const before = tracker.rootRefReads;
    triggerPortalDestinationEvent();
    expect(tracker.rootRefReads - before).toBe(0);
  });

  it('subscribes on mount and cleans up the global portal-destination listener on unmount', async () => {
    const tracker = createRefTrackingVueRuntime();
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-mount-unmount-portal-listener',
      setup() {
        return (r) => r.el('span', 'mounted-ok');
      },
    });
    const Component = createVueAdapter(tracker.runtime as any)(proto);
    const host = document.createElement('div');
    document.body.append(host);
    const app = Vue.createApp(Component);

    try {
      tracker.resetCounter();
      app.mount(host);
      await flushVue();

      const whileMountedBefore = tracker.rootRefReads;
      triggerPortalDestinationEvent();
      expect(tracker.rootRefReads - whileMountedBefore).toBeGreaterThan(0);

      app.unmount();
      await flushVue();

      const afterUnmountBefore = tracker.rootRefReads;
      triggerPortalDestinationEvent();
      expect(tracker.rootRefReads - afterUnmountBefore).toBe(0);
    } finally {
      host.remove();
    }
  });
});
