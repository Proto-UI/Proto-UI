import { afterEach, describe, expect, it } from 'vitest';
import * as Vue from 'vue';
import { definePrototype } from '@proto.ui/core';
import { asOverlay } from '@proto.ui/hooks';
import { asTransition } from '@proto.ui/prototypes-base';
import { createVueAdapter } from '../src';
import { flushVue } from './utils/vue';

afterEach(() => {
  document.body.replaceChildren();
});

describe('adapter-vue: iframe global events, overlay target host, and disposeView lastInitRoot reset', () => {
  it('routes global key.down to iframe defaultView and resolves overlay host target inside same-origin iframe', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const doc = frame.contentDocument!;
    const win = frame.contentWindow!;
    const container = doc.createElement('div');
    doc.body.append(container);

    const keys: string[] = [];
    let overlayHandle: ReturnType<typeof asOverlay> | null = null;
    const Comp = createVueAdapter(Vue as any)(
      definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: { kind: 'explicit', targets: { vue3: 'block' } },
        },
        name: 'vue-iframe-overlay-and-key',
        setup(def) {
          overlayHandle = asOverlay();
          overlayHandle.configure({
            defaultOpen: true,
            portal: false,
            entry: 'manual',
            restore: 'none',
          });
          def.event.onGlobal('key.down', (_run, ev: any) => {
            keys.push(ev?.key ?? 'unknown');
          });
          return (r) => r.el('div', {}, ['vue-iframe-body']);
        },
      })
    );

    // happy-dom does not adopt elements created in the parent document on append.
    // Use Vue's document-aware renderer so hosts are genuine iframe-realm elements.
    const renderer = Vue.createRenderer({
      ...Vue.nodeOps,
      patchProp: Vue.patchProp,
      createElement: (tag: string) => doc.createElement(tag),
      createText: (text: string) => doc.createTextNode(text),
      createComment: (text: string) => doc.createComment(text),
    });
    const app = renderer.createApp(Comp as any);
    try {
      app.mount(container);
      await flushVue();
      await flushVue();

      const rootEl = container.firstElementChild as HTMLElement;
      expect(rootEl.ownerDocument).toBe(doc);
      expect(rootEl.ownerDocument.defaultView).toBe(win);
      expect(win).not.toBe(window);
      // Overlay must open cleanly in the iframe.
      expect(overlayHandle!.open.get()).toBe(true);
      expect(container.textContent).toContain('vue-iframe-body');

      // Global key.down on iframe.contentWindow must reach the component.
      const FrameKeyboardEvent = (win as unknown as typeof globalThis).KeyboardEvent;
      win.dispatchEvent(new FrameKeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await flushVue();
      expect(keys).toEqual(['Escape']);
    } finally {
      app.unmount();
      frame.remove();
    }
  });

  it('clears lastInitRoot in disposeView when retained overlay unmounted synchronously reopens on the same DOM node', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    let overlayHandle: ReturnType<typeof asOverlay> | null = null;
    let armed = false;
    const calls = { created: 0, mounted: 0, unmounted: 0 };

    const Comp = createVueAdapter(Vue as any)(
      definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: { kind: 'explicit', targets: { vue3: 'block' } },
        },
        name: 'vue-same-node-reopen',
        setup(def) {
          overlayHandle = asOverlay();
          overlayHandle.configure({
            defaultOpen: true,
            portal: false,
            entry: 'manual',
            restore: 'none',
          });
          const transition = asTransition();
          transition.configure({ enterDuration: 0, leaveDuration: 0 });
          overlayHandle.bindPresence({
            enter: transition.controls.enter,
            leave: transition.controls.leave,
            present: transition.isPresent,
          });
          def.lifecycle.onCreated(() => {
            calls.created += 1;
          });
          def.lifecycle.onMounted(() => {
            calls.mounted += 1;
          });
          def.lifecycle.onUnmounted(() => {
            calls.unmounted += 1;
            if (!armed) return;
            armed = false;
            // Synchronously reopen during detach on the retained DOM root.
            overlayHandle!.openOverlay('test.reopen');
          });
          return () => 'Retained view';
        },
      })
    );

    const app = Vue.createApp(Comp as any);
    const vm = app.mount(container) as any;
    try {
      await flushVue();
      await flushVue();
      const rootEl = container.firstElementChild as HTMLElement;
      expect(calls.mounted).toBe(1);

      armed = true;
      vm.invokeInCallbackScope(() => overlayHandle!.close('test.close'));
      await new Promise((r) => setTimeout(r, 0));
      await flushVue();
      await new Promise((r) => setTimeout(r, 0));
      await flushVue();

      expect(container.firstElementChild).toBe(rootEl);
      expect(calls.created).toBe(1);
      expect(calls.unmounted).toBe(1);
      expect(calls.mounted).toBe(2);
      expect(rootEl.hasAttribute('data-pui-view-pending')).toBe(false);
    } finally {
      app.unmount();
    }
  });
});
