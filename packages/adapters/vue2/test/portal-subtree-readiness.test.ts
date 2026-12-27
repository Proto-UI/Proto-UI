import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { asFocusable, asOverlay } from '@proto.ui/hooks';
import { PUI_VIEW_PENDING_ATTR, registerWebPortalDestination } from '@proto.ui/adapter-base';
import { createVue2Adapter } from '../src/adapt';
import { isNativeFocusTargetReady } from '../src/platform/instance-tree';
import { flushVue2, Vue2Any, Vue2RuntimeAny } from './utils/vue2';

const settle = async () => {
  await flushVue2();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushVue2();
  await flushVue2();
};

/**
 * The Vue2 Select reproduction was a portalled option whose ancestor overlay
 * still reported `visibility: hidden` when native focus was requested. The
 * request is correctly queued as pending, and `finishPendingCommit` already
 * replays it; what was missing is the replay on an ordinary update. An update
 * is the only host commit a Visibility transition endpoint produces, so it must
 * also reach portal descendants. No readiness API is patched here.
 */
describe('adapter-vue2: ordinary update replays portal subtree readiness', () => {
  it('wakes a waiting descendant focus target on an ordinary owner update', async () => {
    const adapt = createVue2Adapter(Vue2RuntimeAny);
    const Owner: any = adapt(
      definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: { kind: 'explicit', targets: { vue2: 'block' } },
        },
        name: 'vue2-ordinary-update-owner',
        setup(def) {
          const overlay = asOverlay();
          overlay.configure({ defaultOpen: true, portal: true, entry: 'manual', restore: 'none' });
          let ownerRun: any;
          def.lifecycle.onCreated((run) => {
            ownerRun = run;
          });
          def.expose.method('update', () => ownerRun.update());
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
        name: 'vue2-ordinary-update-inner',
        setup(def) {
          const focus = asFocusable();
          def.expose.method('focusSelf', () => focus.focusSelf());
          def.expose.state('focused', focus.focused);
          return () => 'Descendant target';
        },
      })
    );

    const host = document.createElement('div');
    const destination = document.createElement('div');
    const scene = document.createElement('section');
    scene.append(host, destination);
    document.body.append(scene);
    const unregister = registerWebPortalDestination(scene, destination);
    const App = Vue2Any.extend({
      render(h: any) {
        return h(Owner, { ref: 'outer' }, [h(Inner, { ref: 'inner' })]);
      },
    });
    const vm = new App().$mount();
    host.append(vm.$el);

    try {
      await settle();
      const outerEl = vm.$refs.outer.$el as HTMLElement;
      const innerVm = vm.$refs.inner as any;
      const innerEl = innerVm.$el as HTMLElement;
      // The portalled view is reparented out of the author's own subtree, so an
      // ordinary owner commit reaches the descendant through the portal root.
      expect(destination.contains(outerEl)).toBe(true);
      expect(host.contains(outerEl)).toBe(false);
      expect(outerEl.contains(innerEl)).toBe(true);

      // Hold the owner's view unpublished so the descendant is a waiting target.
      outerEl.setAttribute(PUI_VIEW_PENDING_ATTR, '');
      expect(isNativeFocusTargetReady(innerEl)).toBe(false);

      innerVm.getExposes().focusSelf();
      expect(document.activeElement).not.toBe(innerEl);

      // An ordinary update publishes the owner's frame; it must also replay the
      // descendant's own readiness so the pending request is consumed.
      vm.$refs.outer.getExposes().update();
      await settle();
      expect(outerEl.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      expect(isNativeFocusTargetReady(innerEl)).toBe(true);
      expect(document.activeElement).toBe(innerEl);
      expect(innerVm.getExposes().focused.get()).toBe(true);
    } finally {
      unregister();
      vm.$destroy();
      host.remove();
      scene.remove();
    }
  });
});
