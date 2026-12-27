import { afterEach, describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { asOverlay } from '@proto.ui/hooks';
import { createVue2Adapter } from '../src/adapt';
import { flushVue2, Vue2Any, Vue2RuntimeAny } from './utils/vue2';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('adapter-vue2: iframe mount, global events, and overlay target host', () => {
  it('mounts, resolves overlay host targets, and receives global key.down inside a same-origin iframe', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const doc = frame.contentDocument!;
    const win = frame.contentWindow!;
    const container = doc.createElement('div');
    doc.body.append(container);

    const keys: string[] = [];
    let mountedCount = 0;
    let overlayHandle: ReturnType<typeof asOverlay> | null = null;
    const Comp = createVue2Adapter(Vue2RuntimeAny)(
      definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: { kind: 'explicit', targets: { vue2: 'block' } },
        },
        name: 'vue2-iframe-overlay-and-key',
        setup(def) {
          overlayHandle = asOverlay();
          overlayHandle.configure({
            defaultOpen: true,
            portal: false,
            entry: 'manual',
            restore: 'none',
          });
          def.lifecycle.onMounted(() => {
            mountedCount += 1;
          });
          def.event.onGlobal('key.down', (_run, ev: any) => {
            keys.push(ev?.key ?? 'unknown');
          });
          return (r) => r.el('div', {}, ['vue2-iframe-body']);
        },
      })
    );

    // Direct Vue 2 element creation into the iframe realm so vm.$el is a genuine
    // cross-realm iframe HTMLElement (instanceof window.HTMLElement === false).
    const origCreateElement = document.createElement.bind(document);
    const origCreateTextNode = document.createTextNode.bind(document);
    const origCreateComment = document.createComment.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: any) =>
      doc.createElement(tag, options)) as typeof document.createElement);
    vi.spyOn(document, 'createTextNode').mockImplementation((text: string) =>
      doc.createTextNode(text)
    );
    vi.spyOn(document, 'createComment').mockImplementation((text: string) =>
      doc.createComment(text)
    );

    const App = Vue2Any.extend({
      render(h: any) {
        return h(Comp);
      },
    });
    const mountTarget = doc.createElement('div');
    container.appendChild(mountTarget);
    const vm = new App().$mount(mountTarget);

    try {
      await flushVue2();
      await flushVue2();

      expect(vm.$el.ownerDocument).toBe(doc);
      expect(vm.$el.ownerDocument.defaultView).toBe(win);
      expect(win).not.toBe(window);
      expect(mountedCount).toBe(1);
      expect(overlayHandle!.open.get()).toBe(true);
      expect(container.textContent).toContain('vue2-iframe-body');

      const FrameKeyboardEvent = (win as unknown as typeof globalThis).KeyboardEvent;
      win.dispatchEvent(new FrameKeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await flushVue2();
      expect(keys).toEqual(['Escape']);
    } finally {
      vm.$destroy();
      vi.restoreAllMocks();
      // Sanity check originals weren't lost
      expect(typeof origCreateElement).toBe('function');
      expect(typeof origCreateTextNode).toBe('function');
      expect(typeof origCreateComment).toBe('function');
      frame.remove();
    }
  });
});
