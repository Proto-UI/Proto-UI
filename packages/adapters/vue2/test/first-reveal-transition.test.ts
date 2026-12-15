import { describe, expect, it } from 'vitest';
import { definePrototype, tw } from '@proto.ui/core';
import { asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../../../prototypes/base/src/transition/as-transition.proto';
import { PUI_VIEW_PENDING_ATTR, PUI_VIEW_REVEALING_ATTR } from '@proto.ui/adapter-base';
import { createVue2Adapter } from '../src/adapt';
import { Vue2Any, Vue2RuntimeAny, flushVue2 } from './utils/vue2';

const settle = async () => {
  await flushVue2();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushVue2();
  await flushVue2();
};

/**
 * The first published frame must land at the final token value. Vue2 commits
 * its authored style in the same flush that removes the pending attribute, so
 * without a reveal guard a transition-bearing recipe would sample between the
 * unpublished host style and the final one.
 */
describe('adapter-vue2: first-reveal transition guard', () => {
  it('suppresses transitions while the first committed frame is unpublished', async () => {
    const style = document.createElement('style');
    style.textContent = '[data-pui-root] { transition: background-color 150ms linear; }';
    document.head.append(style);
    const proto = definePrototype({
      name: 'vue2-first-reveal-transition',
      setup(def) {
        def.feedback.style.use(tw('transition-all bg-primary'));
        return (r) => r.el('span', 'ready');
      },
    });
    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.append(host);
    const vm = new Vue2Any({ render: (h: any) => h(Component) }).$mount();
    host.append(vm.$el);
    // Capture the flush that publishes the view, because the reveal guard must
    // already be present in that same synchronous write.
    const publishing: Array<{ revealing: boolean; transition: string }> = [];
    const observed: Element[] = [];
    const removeAttribute = Element.prototype.removeAttribute;
    Element.prototype.removeAttribute = function (this: Element, name: string) {
      if (name !== PUI_VIEW_PENDING_ATTR) return removeAttribute.call(this, name);
      observed.push(this);
      const revealing = this.hasAttribute(PUI_VIEW_REVEALING_ATTR);
      const transition = getComputedStyle(this).transition;
      const result = removeAttribute.call(this, name);
      publishing.push({ revealing, transition });
      return result;
    } as typeof removeAttribute;
    try {
      await settle();
      const root = host.querySelector<HTMLElement>('[data-pui-root]')!;
      expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      const samples = observed
        .map((element, index) => ({ element, sample: publishing[index] }))
        .filter((entry) => entry.element === root)
        .map((entry) => entry.sample);
      expect(samples.length).toBeGreaterThan(0);
      expect(samples.every((sample) => sample.revealing && sample.transition === 'none')).toBe(
        true
      );
      // The guard covers only the layout barrier, then the authored transition
      // becomes live again without another commit.
      for (let frame = 0; frame < 4; frame++) await flushVue2();
      expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
      expect(getComputedStyle(root).transition).toBe('background-color 150ms linear');
      // A later ordinary update must not reinstall the guard.
      (vm.$children?.[0] as any)?.update();
      await settle();
      expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
    } finally {
      Element.prototype.removeAttribute = removeAttribute;
      vm.$destroy();
      host.remove();
      style.remove();
    }
  });

  it('retires a stale guard so a reopened element reveals from its own epoch', async () => {
    const proto = definePrototype({
      name: 'vue2-reveal-retire-reopen',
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
        });
        return (r) => r.slot();
      },
    });
    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.append(host);
    const vm = new Vue2Any({ render: (h: any) => h(Component) }).$mount();
    host.append(vm.$el);
    // The reveal guard lasts exactly one layout barrier, so a single flush
    // after the open commit is the frame it is observable in.
    const openOnce = async () => {
      (vm.$children?.[0] as any).getExposes().actions.open();
      await flushVue2();
    };
    try {
      await flushVue2();
      await openOnce();
      const first = host.querySelector<HTMLElement>('[data-pui-root]')!;
      expect(first.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      expect(first.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(true);
      await flushVue2();
      expect(first.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
      // Closing retires the view; its guard must not survive on the element.
      (vm.$children?.[0] as any).getExposes().actions.close();
      await settle();
      const closed = host.querySelector<HTMLElement>('[data-pui-root]')!;
      expect(closed.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
      // A fresh epoch on the same element may reveal again, but never inherits
      // the retired epoch's guard.
      await openOnce();
      const reopened = host.querySelector<HTMLElement>('[data-pui-root]')!;
      expect(reopened.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      expect(reopened.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(true);
      for (let frame = 0; frame < 4; frame++) await flushVue2();
      expect(reopened.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
      // Terminal disposal also clears the guard.
      vm.$destroy();
      await settle();
      expect(reopened.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
    } finally {
      vm.$destroy();
      host.remove();
    }
  });

  it('does not carry a stale guard across a KeepAlive deactivate/reactivate cycle', async () => {
    const proto = definePrototype({
      name: 'vue2-reveal-keepalive',
      setup(def) {
        const overlay = asOverlay();
        overlay.configure({ defaultOpen: true, portal: false, entry: 'manual', restore: 'none' });
        const transition = asTransition();
        transition.configure({ enterDuration: 0, leaveDuration: 0 });
        overlay.bindPresence({
          enter: () => transition.controls.enter(),
          leave: () => transition.controls.leave(),
          present: transition.isPresent,
        });
        return (r) => r.slot();
      },
    });
    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const state = Vue2Any.observable({ active: true });
    const host = document.createElement('div');
    document.body.append(host);
    const Root = Vue2Any.extend({
      render(h: any) {
        return h('keep-alive', [state.active ? h(Component, { key: 'kept' }) : null]);
      },
    });
    const vm = new Root().$mount();
    host.append(vm.$el);
    const root = () => host.querySelector<HTMLElement>('[data-pui-root]');
    try {
      await flushVue2();
      const first = root()!;
      expect(first.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(true);
      // A guard left behind by a cancelled reveal callback must not survive the
      // deactivation even when the cached root element is reused.
      state.active = false;
      await settle();
      const after = root();
      if (after) expect(after.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
      state.active = true;
      await settle();
      // Reactivation re-publishes through its own pending/reveal cycle rather
      // than inheriting the earlier epoch's already-expired guard.
      const reactivated = root()!;
      expect(reactivated.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      expect(Array.from(reactivated.attributes).map((attribute) => attribute.name)).not.toContain(
        PUI_VIEW_REVEALING_ATTR
      );
      // And it can still reveal a fresh guard for a brand-new epoch.
      (vm.$children?.[0] as any)?.update();
      await settle();
      expect(root()!.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
    } finally {
      vm.$destroy();
      host.remove();
    }
  });

  it('marks a presence-bound first reveal so descendants inherit the barrier', async () => {
    const style = document.createElement('style');
    style.textContent =
      '[data-pui-root], [data-pui-view-revealing="presence"] [data-pui-root] { transition: background-color 150ms linear; }' +
      ':where([data-pui-view-revealing="presence"]) :where([data-pui-root]) { transition: none !important; }';
    document.head.append(style);
    const proto = definePrototype({
      name: 'vue2-reveal-presence-bound',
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
        def.expose('actions', { open: () => overlay.openOverlay() });
        return (r) => r.el('button', 'Presence child');
      },
    });
    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.append(host);
    const vm = new Vue2Any({ render: (h: any) => h(Component) }).$mount();
    host.append(vm.$el);
    try {
      await flushVue2();
      const root = host.querySelector<HTMLElement>('[data-pui-root]')!;
      await flushVue2();
      (vm.$children?.[0] as any).getExposes().actions.open();
      await flushVue2();
      // A presence-bound view must publish as "presence", not an empty value:
      // only that value carries the descendant transition suppression rule in
      // view-visibility.ts, so an unbound-looking first frame would let an
      // authored recipe sample between the unpublished and final style.
      expect(root.getAttribute(PUI_VIEW_REVEALING_ATTR)).toBe('presence');
      expect(getComputedStyle(root).transition).toBe('none');
      for (let frame = 0; frame < 4; frame++) await flushVue2();
      expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
      expect(getComputedStyle(root).transition).toBe('background-color 150ms linear');
    } finally {
      vm.$destroy();
      host.remove();
      style.remove();
    }
  });

  it('marks an unbound first reveal with an empty value', async () => {
    const proto = definePrototype({
      name: 'vue2-reveal-unbound',
      setup(def) {
        const overlay = asOverlay();
        overlay.configure({ defaultOpen: true, portal: false, entry: 'manual', restore: 'none' });
        return (r) => r.slot();
      },
    });
    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.append(host);
    const vm = new Vue2Any({ render: (h: any) => h(Component) }).$mount();
    host.append(vm.$el);
    try {
      await flushVue2();
      const root = host.querySelector<HTMLElement>('[data-pui-root]')!;
      // No Presence binding: the barrier still applies to the host element, but
      // retains the empty value so authored keyframes stay available.
      expect(root.getAttribute(PUI_VIEW_REVEALING_ATTR)).toBe('');
    } finally {
      vm.$destroy();
      host.remove();
    }
  });

  it('clears the reveal guard when an ordinary update commits before the layout barrier completes', async () => {
    const style = document.createElement('style');
    style.textContent = '[data-pui-root] { transition: background-color 150ms linear; }';
    document.head.append(style);
    const proto = definePrototype({
      name: 'vue2-reveal-early-recommit',
      setup(def) {
        def.feedback.style.use(tw('transition-all bg-primary'));
        return (r) => r.el('span', 'ready');
      },
    });
    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.append(host);
    const vm = new Vue2Any({ render: (h: any) => h(Component) }).$mount();
    host.append(vm.$el);
    try {
      await flushVue2();
      const root = host.querySelector<HTMLElement>('[data-pui-root]')!;
      expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);
      expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(true);

      // Recommit on the same view epoch before the reveal barrier releases.
      (vm.$children?.[0] as any)?.update();
      await settle();
      for (let frame = 0; frame < 4; frame++) await flushVue2();

      expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
      expect(getComputedStyle(root).transition).toBe('background-color 150ms linear');
    } finally {
      vm.$destroy();
      host.remove();
      style.remove();
    }
  });

  it('applies the first-reveal guard when onMounted triggers a synchronous recommit', async () => {
    const style = document.createElement('style');
    style.textContent = '[data-pui-root] { transition: background-color 150ms linear; }';
    document.head.append(style);
    let recommitted = false;
    const proto = definePrototype({
      name: 'vue2-reveal-on-mounted-recommit',
      setup(def) {
        def.feedback.style.use(tw('transition-all bg-primary'));
        def.lifecycle.onMounted((run) => {
          if (!recommitted) {
            recommitted = true;
            run.update();
          }
        });
        return (r) => r.el('span', recommitted ? 'updated' : 'initial');
      },
    });
    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.append(host);
    const vm = new Vue2Any({ render: (h: any) => h(Component) }).$mount();
    host.append(vm.$el);

    const publishing: Array<{ revealing: boolean; transition: string }> = [];
    const observed: Element[] = [];
    const removeAttribute = Element.prototype.removeAttribute;
    Element.prototype.removeAttribute = function (this: Element, name: string) {
      if (name !== PUI_VIEW_PENDING_ATTR) return removeAttribute.call(this, name);
      observed.push(this);
      const revealing = this.hasAttribute(PUI_VIEW_REVEALING_ATTR);
      const transition = getComputedStyle(this).transition;
      const result = removeAttribute.call(this, name);
      publishing.push({ revealing, transition });
      return result;
    } as typeof removeAttribute;

    try {
      await settle();
      const root = host.querySelector<HTMLElement>('[data-pui-root]')!;
      expect(recommitted).toBe(true);
      expect(root.textContent).toBe('updated');
      expect(root.hasAttribute(PUI_VIEW_PENDING_ATTR)).toBe(false);

      const samples = observed
        .map((element, index) => ({ element, sample: publishing[index] }))
        .filter((entry) => entry.element === root)
        .map((entry) => entry.sample);
      expect(samples.length).toBeGreaterThan(0);
      expect(samples.every((sample) => sample.revealing && sample.transition === 'none')).toBe(
        true
      );

      for (let frame = 0; frame < 4; frame++) await flushVue2();
      expect(root.hasAttribute(PUI_VIEW_REVEALING_ATTR)).toBe(false);
      expect(getComputedStyle(root).transition).toBe('background-color 150ms linear');
    } finally {
      Element.prototype.removeAttribute = removeAttribute;
      vm.$destroy();
      host.remove();
      style.remove();
    }
  });
});
