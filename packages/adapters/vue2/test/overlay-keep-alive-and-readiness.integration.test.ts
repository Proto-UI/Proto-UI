import { describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { asFocusable, asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../../../prototypes/base/src/tools';
import { PUI_VIEW_DETACHED_ATTR, PUI_VIEW_PENDING_ATTR } from '@proto.ui/adapter-base';
import { createVue2Adapter } from '../src/adapt';
import { isNativeFocusTargetReady } from '../src/platform/instance-tree';
import { createMountedVue2Adapter, flushVue2, Vue2Any, Vue2RuntimeAny } from './utils/vue2';

const settle = async () => {
  await flushVue2();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushVue2();
  await flushVue2();
};

describe('adapter-vue2: overlay KeepAlive, retained children, and focus readiness', () => {
  it.each([false, true] as const)(
    'does not attach a closed presence-bound overlay during KeepAlive activated() and opens cleanly (portal=%s)',
    async (portal) => {
      const calls = { mounted: 0, unmounted: 0 };
      const proto = definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: { kind: 'explicit', targets: { vue2: 'block' } },
        },
        name: `vue2-keepalive-closed-overlay-${portal}`,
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
          return (r) => r.el('span', 'overlay-body');
        },
      });

      const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
      const state = Vue2Any.observable({ active: true });
      const host = document.createElement('div');
      document.body.append(host);
      const Root = Vue2Any.extend({
        render(h: any) {
          return h('keep-alive', [
            state.active ? h(Component, { key: 'overlay', ref: 'overlay' }) : null,
          ]);
        },
      });
      const vm = new Root().$mount();
      host.append(vm.$el);

      try {
        await settle();
        const overlayVm = vm.$refs.overlay as any;
        const rootEl = overlayVm.$el as HTMLElement;
        expect(calls.mounted).toBe(0);
        expect(rootEl.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(true);
        expect(rootEl.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(true);

        overlayVm.getExposes().actions.open();
        await settle();
        expect(calls.mounted).toBe(1);
        expect(rootEl.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(false);
        expect(rootEl.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);

        overlayVm.getExposes().actions.close();
        await settle();
        expect(calls.unmounted).toBe(1);
        expect(rootEl.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(true);

        state.active = false;
        await settle();
        state.active = true;
        await settle();
        expect(calls.mounted).toBe(1);
        expect(rootEl.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(true);

        overlayVm.getExposes().actions.open();
        await settle();
        expect(calls.mounted).toBe(2);
        expect(rootEl.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(false);
        expect(rootEl.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      } finally {
        vm.$destroy();
        host.remove();
      }
    }
  );

  it.each([false, true] as const)(
    'does not destroy and recreate retained overlay children on first open (portal=%s)',
    async (portal) => {
      const overlayProto = definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: { kind: 'explicit', targets: { vue2: 'block' } },
        },
        name: `vue2-retained-overlay-children-${portal}`,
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
          });
          return (r) => r.slot();
        },
      });

      const childCounts = { created: 0, mounted: 0, destroyed: 0 };
      const childVms: unknown[] = [];
      const childEls: HTMLElement[] = [];
      const Child = Vue2Any.extend({
        created() {
          childCounts.created += 1;
          childVms.push(this);
        },
        mounted() {
          childCounts.mounted += 1;
          childEls.push(this.$el);
        },
        beforeDestroy() {
          childCounts.destroyed += 1;
        },
        render(h: any) {
          return h('button', { attrs: { type: 'button', 'data-retained-child': '' } }, 'Child');
        },
      });

      const Overlay = createVue2Adapter(Vue2RuntimeAny)(overlayProto);
      const host = document.createElement('div');
      document.body.append(host);
      const App = Vue2Any.extend({
        render(h: any) {
          return h(Overlay, { ref: 'overlay' }, [h(Child, { key: 'retained' })]);
        },
      });
      const vm = new App().$mount();
      host.append(vm.$el);

      try {
        await settle();
        expect(childCounts).toEqual({ created: 1, mounted: 1, destroyed: 0 });
        const initialVm = childVms[0];
        const initialEl = childEls[0];
        expect(initialEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`)).not.toBeNull();

        vm.$refs.overlay.getExposes().actions.open();
        await settle();
        expect(childCounts).toEqual({ created: 1, mounted: 1, destroyed: 0 });
        expect(childVms).toEqual([initialVm]);
        expect(childEls).toEqual([initialEl]);
        expect(initialEl.isConnected).toBe(true);
        expect(initialEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`)).toBeNull();
        expect(initialEl.closest(`[${PUI_VIEW_PENDING_ATTR}]`)).toBeNull();

        vm.$refs.overlay.getExposes().actions.close();
        await settle();
        vm.$refs.overlay.getExposes().actions.open();
        await settle();
        expect(childCounts).toEqual({ created: 1, mounted: 1, destroyed: 0 });
        expect(childVms).toEqual([initialVm]);
        expect(childEls).toEqual([initialEl]);
      } finally {
        vm.$destroy();
        host.remove();
      }
    }
  );

  it('gates native focus readiness on PUI_VIEW_PENDING_ATTR and visibility: hidden', async () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue2: 'block' } },
      },
      name: 'vue2-native-focus-visibility-readiness',
      setup() {
        asFocusable();
        return () => 'Focusable';
      },
    });
    const mounted = createMountedVue2Adapter(proto);
    try {
      await settle();
      const root = mounted.root!;
      expect(isNativeFocusTargetReady(root)).toBe(true);

      root.setAttribute(PUI_VIEW_PENDING_ATTR, '');
      expect(isNativeFocusTargetReady(root)).toBe(false);
      root.removeAttribute(PUI_VIEW_PENDING_ATTR);
      expect(isNativeFocusTargetReady(root)).toBe(true);

      mounted.host.setAttribute(PUI_VIEW_PENDING_ATTR, '');
      expect(isNativeFocusTargetReady(root)).toBe(false);
      mounted.host.removeAttribute(PUI_VIEW_PENDING_ATTR);
      expect(isNativeFocusTargetReady(root)).toBe(true);

      root.style.visibility = 'hidden';
      expect(isNativeFocusTargetReady(root)).toBe(false);
      root.style.visibility = '';
      expect(isNativeFocusTargetReady(root)).toBe(true);
    } finally {
      mounted.unmount();
    }
  });

  it('wakes waiting descendant focus targets via notifyPortalSubtreeReadiness once ancestor removes PUI_VIEW_PENDING_ATTR', async () => {
    const adapt = createVue2Adapter(Vue2RuntimeAny);
    const Outer: any = adapt(
      definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'vue2-pending-ancestor-outer',
        setup() {
          return (r) => r.slot();
        },
      })
    );
    const Inner: any = adapt(
      definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: { kind: 'explicit', targets: { vue2: 'block' } },
        },
        name: 'vue2-pending-descendant-inner',
        setup(def) {
          const focus = asFocusable();
          def.expose.method('focusSelf', () => focus.focusSelf());
          def.expose.state('focused', focus.focused);
          return () => 'Descendant target';
        },
      })
    );

    const heldOuterCommits: Array<() => void> = [];
    const origNextTick = Outer.prototype.$nextTick;
    const tickSpy = vi.spyOn(Outer.prototype, '$nextTick').mockImplementation(function (
      this: any,
      cb: any
    ) {
      if (cb && String(cb).includes('finishPendingCommit')) {
        heldOuterCommits.push(cb);
        return;
      }
      return origNextTick.call(this, cb);
    });

    const host = document.createElement('div');
    document.body.append(host);
    const App = Vue2Any.extend({
      render(h: any) {
        return h(Outer, { ref: 'outer' }, [h(Inner, { ref: 'inner' })]);
      },
    });
    const vm = new App().$mount();
    host.append(vm.$el);

    try {
      await settle();
      const outerEl = vm.$refs.outer.$el as HTMLElement;
      const innerVm = vm.$refs.inner as any;
      const innerEl = innerVm.$el as HTMLElement;

      expect(heldOuterCommits.length).toBeGreaterThan(0);
      expect(outerEl.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(true);
      expect(innerEl.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      expect(isNativeFocusTargetReady(innerEl)).toBe(false);

      innerVm.getExposes().focusSelf();
      expect(document.activeElement).not.toBe(innerEl);

      const commit = heldOuterCommits.shift()!;
      commit();

      expect(outerEl.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      expect(isNativeFocusTargetReady(innerEl)).toBe(true);
      expect(document.activeElement).toBe(innerEl);
      expect(innerVm.getExposes().focused.get()).toBe(true);
    } finally {
      tickSpy.mockRestore();
      vm.$destroy();
      host.remove();
    }
  });
});
