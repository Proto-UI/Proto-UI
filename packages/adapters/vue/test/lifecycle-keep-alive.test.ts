import { asFocusable, asFocusEntry, asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../../../prototypes/base/src/tools';
import {
  isWebPortalMaterialSuspended,
  PUI_VIEW_DETACHED_ATTR,
  PUI_VIEW_PENDING_ATTR,
  PUI_VIEW_REVEALING_ATTR,
} from '@proto.ui/adapter-base';
import { describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { createVueAdapter } from '../src/adapt';
import { flushVue, VueAny } from './utils/vue';

describe('adapter-vue: KeepAlive lifecycle boundary', () => {
  it('maps deactivation/reactivation to view epochs without recreating the Proto instance', async () => {
    const calls = { setup: 0, created: 0, mounted: 0, unmounted: 0, disposed: 0 };
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-keep-alive-view-epochs',
      setup(def) {
        calls.setup += 1;
        def.lifecycle.onCreated(() => (calls.created += 1));
        def.lifecycle.onMounted(() => (calls.mounted += 1));
        def.lifecycle.onUnmounted(() => (calls.unmounted += 1));
        def.lifecycle.onBeforeDispose(() => (calls.disposed += 1));
        return (run) => run.el('div', 'ok');
      },
    });
    const Component = createVueAdapter(VueAny)(proto);
    const active = VueAny.ref(true);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = VueAny.createApp({
      setup() {
        return () =>
          VueAny.h(VueAny.KeepAlive, null, () =>
            active.value ? VueAny.h(Component, { key: 'proto' }) : null
          );
      },
    });

    app.mount(host);
    await flushVue();
    expect(calls).toEqual({ setup: 1, created: 1, mounted: 1, unmounted: 0, disposed: 0 });

    active.value = false;
    await flushVue();
    expect(calls).toEqual({ setup: 1, created: 1, mounted: 1, unmounted: 1, disposed: 0 });

    active.value = true;
    await flushVue();
    await flushVue();
    expect(calls).toEqual({ setup: 1, created: 1, mounted: 2, unmounted: 1, disposed: 0 });

    app.unmount();
    await flushVue();
    expect(calls.disposed).toBe(1);
    host.remove();
  });

  it.each([false, true] as const)(
    'does not attach a closed presence-bound overlay during KeepAlive mount/reactivation and clears pending on open (portal=%s)',
    async (portal) => {
      const calls = { mounted: 0, unmounted: 0 };
      const proto = definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: { kind: 'explicit', targets: { vue3: 'block' } },
        },
        name: `vue-keep-alive-closed-overlay-${portal}`,
        setup(def) {
          const overlay = asOverlay();
          overlay.configure({ defaultOpen: false, portal, entry: 'manual', restore: 'none' });
          const transition = asTransition();
          transition.configure({ enterDuration: 0, leaveDuration: 0 });
          overlay.bindPresence({
            enter: () => transition.controls.enter(),
            leave: () => transition.controls.leave(),
            present: transition.isPresent,
          });
          def.expose('actions', {
            open: () => overlay.openOverlay(),
            close: () => overlay.close(),
            isOpen: () => overlay.isOpen(),
          });
          def.lifecycle.onMounted(() => {
            calls.mounted += 1;
          });
          def.lifecycle.onUnmounted(() => {
            calls.unmounted += 1;
          });
          return (r) => r.el('span', 'keep-alive-overlay');
        },
      });
      const Component = createVueAdapter(VueAny)(proto);
      const active = VueAny.ref(true);
      const overlayRef = VueAny.ref(null);
      const host = document.createElement('div');
      document.body.append(host);
      const app = VueAny.createApp({
        setup() {
          return () =>
            VueAny.h(VueAny.KeepAlive, null, () =>
              active.value
                ? VueAny.h(Component, {
                    key: 'overlay',
                    ref: overlayRef,
                    class: `vue-ka-overlay-${portal}`,
                  })
                : null
            );
        },
      });

      const settle = async () => {
        await flushVue();
        await new Promise((resolve) => setTimeout(resolve, 0));
        await flushVue();
        await flushVue();
      };
      const getRoot = () => document.querySelector<HTMLElement>(`.vue-ka-overlay-${portal}`);

      try {
        app.mount(host);
        await settle();
        const root = getRoot()!;
        expect(root).not.toBeNull();
        expect(calls.mounted).toBe(0);
        expect(root.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(true);
        expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(true);

        overlayRef.value.getExposes().actions.open();
        await settle();
        expect(calls.mounted).toBe(1);
        expect(root.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(false);
        expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
        if (portal) {
          expect(isWebPortalMaterialSuspended(root)).toBe(false);
        }

        // Deactivate while open: must release revealing attr and portal material epoch cleanly.
        root.setAttribute(PUI_VIEW_REVEALING_ATTR, 'presence');
        active.value = false;
        await settle();
        expect(calls.unmounted).toBe(1);
        expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
        expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(true);
        if (portal) {
          expect(isWebPortalMaterialSuspended(root)).toBe(true);
        }

        // Reactivate while still open: reattaches and clears pending.
        active.value = true;
        await settle();
        expect(calls.mounted).toBe(2);
        expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
        if (portal) {
          expect(isWebPortalMaterialSuspended(root)).toBe(false);
        }

        // Close, deactivate, then reactivate while closed: must stay unattached until opened again.
        overlayRef.value.getExposes().actions.close();
        await settle();
        expect(calls.unmounted).toBe(2);

        active.value = false;
        await settle();
        active.value = true;
        await settle();
        expect(calls.mounted).toBe(2);
        expect(root.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(true);

        overlayRef.value.getExposes().actions.open();
        await settle();
        expect(calls.mounted).toBe(3);
        expect(root.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(false);
        expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      } finally {
        app.unmount();
        await settle();
        host.remove();
      }
    }
  );

  it('does not attach or deadlock on rapid open: true -> false before nextTick', async () => {
    const calls = { mounted: 0, unmounted: 0 };
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue3: 'block' } },
      },
      name: 'vue-rapid-open-close-before-next-tick',
      setup(def) {
        const overlay = asOverlay();
        overlay.configure({ defaultOpen: false, portal: false, entry: 'manual', restore: 'none' });
        const transition = asTransition();
        transition.configure({ enterDuration: 0, leaveDuration: 0 });
        overlay.bindPresence({
          enter: () => transition.controls.enter(),
          leave: () => transition.controls.leave(),
          present: transition.isPresent,
        });
        def.expose('actions', {
          open: () => overlay.openOverlay(),
          close: () => overlay.close(),
          isOpen: () => overlay.isOpen(),
        });
        def.lifecycle.onMounted(() => {
          calls.mounted += 1;
        });
        def.lifecycle.onUnmounted(() => {
          calls.unmounted += 1;
        });
        return (r) => r.el('span', 'rapid-overlay');
      },
    });
    const Component = createVueAdapter(VueAny)(proto);
    const overlayRef = VueAny.ref(null);
    const host = document.createElement('div');
    document.body.append(host);
    const app = VueAny.createApp({
      render: () => VueAny.h(Component, { ref: overlayRef }),
    });

    const settle = async () => {
      await flushVue();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await flushVue();
      await flushVue();
    };

    try {
      app.mount(host);
      await settle();
      const root = host.firstElementChild as HTMLElement;
      expect(calls.mounted).toBe(0);

      // Flip open -> true, then close -> false before watch(shouldExist)'s awaited nextTick resolves.
      overlayRef.value.getExposes().actions.open();
      void VueAny.nextTick(() => {
        overlayRef.value.getExposes().actions.close();
      });
      await settle();

      expect(overlayRef.value.getExposes().actions.isOpen()).toBe(false);
      expect(calls.mounted).toBe(0);
      expect(root.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(true);
      expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);

      // Subsequent real open must not be deadlocked.
      overlayRef.value.getExposes().actions.open();
      await settle();
      expect(calls.mounted).toBe(1);
      expect(root.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(false);
      expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);

      // Closing removes PUI_VIEW_REVEALING_ATTR if still present.
      root.setAttribute(PUI_VIEW_REVEALING_ATTR, 'presence');
      overlayRef.value.getExposes().actions.close();
      await settle();
      expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
    } finally {
      app.unmount();
      await settle();
      host.remove();
    }
  });

  it('ignores stale onActivated callback on same-tick activate -> deactivate and activate -> unmount', async () => {
    const calls = { mounted: 0, unmounted: 0, disposed: 0 };
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue-same-tick-activate-deactivate',
      setup(def) {
        def.lifecycle.onMounted(() => {
          calls.mounted += 1;
        });
        def.lifecycle.onUnmounted(() => {
          calls.unmounted += 1;
        });
        def.lifecycle.onBeforeDispose(() => {
          calls.disposed += 1;
        });
        return (r) => r.el('div', 'same-tick-ka');
      },
    });
    const Component = createVueAdapter(VueAny)(proto);
    const active = VueAny.ref(true);
    let deactivateOnActivate = false;
    const Wrapper = VueAny.defineComponent({
      setup() {
        VueAny.onActivated(() => {
          if (deactivateOnActivate) {
            deactivateOnActivate = false;
            active.value = false;
          }
        });
        return () => VueAny.h(Component);
      },
    });
    const host = document.createElement('div');
    document.body.append(host);
    const app = VueAny.createApp({
      render: () =>
        VueAny.h(VueAny.KeepAlive, null, () =>
          active.value ? VueAny.h(Wrapper, { key: 'w' }) : null
        ),
    });

    const settle = async () => {
      await flushVue();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await flushVue();
      await flushVue();
    };

    try {
      app.mount(host);
      await settle();
      expect(calls).toEqual({ mounted: 1, unmounted: 0, disposed: 0 });

      active.value = false;
      await settle();
      expect(calls).toEqual({ mounted: 1, unmounted: 1, disposed: 0 });

      // Reactivate, and immediately deactivate in the same post-flush before onActivated's nextTick runs.
      deactivateOnActivate = true;
      active.value = true;
      await settle();
      expect(active.value).toBe(false);
      expect(calls).toEqual({ mounted: 1, unmounted: 1, disposed: 0 });

      // Reactivate normally: attaches cleanly.
      active.value = true;
      await settle();
      expect(calls).toEqual({ mounted: 2, unmounted: 1, disposed: 0 });

      // Deactivate, then activate -> unmount before onActivated's nextTick resolves.
      active.value = false;
      await settle();
      expect(calls).toEqual({ mounted: 2, unmounted: 2, disposed: 0 });

      active.value = true;
      void VueAny.nextTick(() => {
        app.unmount();
      });
      await settle();
      expect(calls).toEqual({ mounted: 2, unmounted: 2, disposed: 1 });
    } finally {
      host.remove();
    }
  });
});

// Actual Vue KeepAlive changes only the physical view epoch of this owner.
it.each(['entry', 'native', 'programmatic'] as const)(
  'preserves the exhausted %s allowance through KeepAlive',
  async (kind) => {
    let setups = 0;
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue3: 'block' } },
      },
      name: `vue-keep-budget-${kind}`,
      setup(def) {
        setups++;
        const target = asFocusable(),
          entry = asFocusEntry();
        entry.configure({ strategy: 'descendant-first', fallback: 'none' });
        def.expose.method('request', () => {
          if (kind === 'entry') entry.focus();
          else if (kind === 'native') target.focusSelf();
          else target.focus();
        });
        return (r) => r.el('button', 'Target');
      },
    });
    const Component = createVueAdapter(VueAny)(proto),
      active = VueAny.ref(true),
      ref = VueAny.ref(null),
      host = document.createElement('div');
    document.body.append(host);
    const app = VueAny.createApp({
      render: () =>
        VueAny.h(VueAny.KeepAlive, null, () =>
          active.value ? VueAny.h(Component, { key: 'owner', ref }) : null
        ),
    });
    app.mount(host);
    await flushVue();
    await flushVue();
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    let attempts = 0;
    const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => {
      attempts++;
    });
    const settle = async () => {
      await flushVue();
      await flushVue();
    };
    const drain = async () => {
      for (let i = 0; frames.length && i < 12; i++) {
        const callbacks = frames.splice(0);
        callbacks.forEach((cb) => cb(performance.now()));
        await settle();
      }
      expect(frames).toHaveLength(0);
    };
    try {
      ref.value.getExposes().request();
      await settle();
      await drain();
      expect(attempts).toBe(4);
      for (let cycle = 0; cycle < 3; cycle++) {
        active.value = false;
        await settle();
        active.value = true;
        await settle();
        const before = attempts;
        await drain();
        expect(attempts).toBe(before);
        expect(setups).toBe(1);
      }
      attempts = 0;
      ref.value.getExposes().request();
      await settle();
      await drain();
      expect(attempts).toBe(4);
    } finally {
      focus.mockRestore();
      raf.mockRestore();
      app.unmount();
      host.remove();
      await settle();
    }
  }
);
