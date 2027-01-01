import { describe, expect, it, vi } from 'vitest';
import { PUI_VIEW_DETACHED_ATTR } from '@proto.ui/adapter-base';
import {
  dialogContent,
  dialogMask,
  dialogRoot,
  type DialogRootProps,
} from '../../../prototypes/base/src/dialog';
import { createVueAdapter } from '../src/adapt';
import { flushVue, VueAny } from './utils/vue';

type Part = typeof dialogContent | typeof dialogMask;

/** One part of a dialog in its real root. */
async function mountPart(
  part: Part,
  {
    root: rootProps = { defaultOpen: true },
    props = {},
    options = {},
  }: {
    root?: DialogRootProps;
    props?: Record<string, unknown>;
    options?: Record<string, unknown>;
  } = {}
) {
  const adapt = createVueAdapter(VueAny);
  const Root = adapt(dialogRoot);
  const PartView = adapt(part, options);
  const root = VueAny.ref();
  const view = VueAny.ref();
  const host = document.createElement('div');
  document.body.append(host);
  const app = VueAny.createApp({
    render: () =>
      VueAny.h(Root, { ref: root, ...rootProps }, () =>
        VueAny.h(PartView, { ref: view, class: 'dialog-part', ...props }, () => 'Dialog part')
      ),
  });
  app.mount(host);
  const settle = async () => {
    for (let turn = 0; turn < 4; turn++) await flushVue();
  };
  await settle();
  return {
    host,
    root: root.value.getExposes(),
    exposes: view.value.getExposes(),
    element: () => document.querySelector<HTMLElement>('.dialog-part'),
    settle,
    unmount() {
      app.unmount();
      host.remove();
    },
  };
}

describe('adapter-vue: dialog integration', () => {
  it('keeps the content while it leaves, and brings its view back when it opens again', async () => {
    const dialog = await mountPart(dialogContent, { props: { leaveDuration: 20 } });
    try {
      expect(dialog.exposes.transitionState.get()).toBe('entered');
      expect(dialog.element()!.getAttribute('data-transition-state')).toBe('entered');

      dialog.root.close();
      await dialog.settle();
      expect(dialog.exposes.transitionState.get()).toBe('leaving');
      expect(document.body.textContent).toContain('Dialog part');

      await vi.waitFor(() => expect(dialog.exposes.transitionState.get()).toBe('closed'));
      expect(dialog.element()!.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(true);

      dialog.root.openDialog();
      await dialog.settle();
      expect(dialog.element()!.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(false);
      expect(dialog.element()!.getAttribute('data-transition-state')).toBe('entering');
      expect(dialog.exposes.transitionState.get()).toBe('entering');
    } finally {
      dialog.unmount();
    }
  });

  it('keeps a closed dialog mask detached', async () => {
    const dialog = await mountPart(dialogMask, { root: {} });
    try {
      expect(dialog.element()!.hasAttribute(PUI_VIEW_DETACHED_ATTR)).toBe(true);
      expect(dialog.exposes.transitionState.get()).toBe('closed');
    } finally {
      dialog.unmount();
    }
  });

  it('supports adapter overlayLayer base z-index configuration', async () => {
    const dialog = await mountPart(dialogContent, {
      options: { overlayLayer: { baseZIndex: 7100 } },
    });
    try {
      // A Teleport can start the session again, so only the layer is exact, not its sequence.
      expect(parseInt(dialog.element()!.style.zIndex, 10)).toBeGreaterThanOrEqual(8110);
    } finally {
      dialog.unmount();
    }
  });

  it('closes the dialog when a press lands outside its content', async () => {
    const dialog = await mountPart(dialogContent);
    try {
      expect(dialog.exposes.open.get()).toBe(true);

      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      await dialog.settle();
      expect(dialog.root.open.get()).toBe(false);
      expect(dialog.exposes.open.get()).toBe(false);
    } finally {
      dialog.unmount();
    }
  });

  it('lets presses through a mask with passthrough', async () => {
    const dialog = await mountPart(dialogMask, { props: { passthrough: true } });
    try {
      expect(dialog.element()!.style.pointerEvents).toBe('none');
    } finally {
      dialog.unmount();
    }
  });
});
