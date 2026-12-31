import * as React from 'react';
import { act } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { createReactAdapter } from '../src';
import {
  dialogContent,
  dialogMask,
  dialogRoot,
  type DialogRootProps,
} from '../../../prototypes/base/src/dialog';
import { expectStableReactPortalMount } from './portal-destination.assertions';
import { createMountedReactAdapter, createMountedReactAdapterInto } from './utils/fake-react';

type Part = typeof dialogContent | typeof dialogMask;

/** One part of a dialog in its real root. */
function mountPart(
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
  const root = createMountedReactAdapter(dialogRoot, { ...rootProps });
  const host = document.createElement('span');
  root.root!.append(host);
  const mounted = createMountedReactAdapterInto(part, host, props, options);
  return {
    mounted,
    root: root.ref.current!.getExposes(),
    exposes: mounted.ref.current!.getExposes(),
    async settle() {
      await Promise.resolve();
      await Promise.resolve();
      mounted.update();
    },
    unmount() {
      mounted.unmount();
      root.unmount();
    },
  };
}

describe('adapter-react: dialog integration', () => {
  it('keeps the content while it leaves, and hides it after that', async () => {
    const dialog = mountPart(dialogContent, { props: { leaveDuration: 20 } });
    try {
      expect(dialog.exposes.transitionState.get()).toBe('entered');
      expect(dialog.mounted.root!.getAttribute('data-transition-state')).toBe('entered');

      dialog.root.close();
      await dialog.settle();
      expect(dialog.exposes.transitionState.get()).toBe('leaving');
      expect(dialog.exposes.isPresent.get()).toBe(true);

      await vi.waitFor(() => expect(dialog.exposes.transitionState.get()).toBe('closed'));
      expect(dialog.exposes.isPresent.get()).toBe(false);
    } finally {
      dialog.unmount();
    }
  });

  it('enters the mask with its dialog', async () => {
    const dialog = mountPart(dialogMask, { root: {} });
    try {
      expect(dialog.mounted.root).not.toBeNull();
      expect(dialog.exposes.transitionState.get()).toBe('closed');

      dialog.root.openDialog();
      await dialog.settle();
      expect(['entering', 'entered']).toContain(dialog.exposes.transitionState.get());
    } finally {
      dialog.unmount();
    }
  });

  it('supports adapter overlayLayer base z-index configuration', () => {
    const dialog = mountPart(dialogContent, { options: { overlayLayer: { baseZIndex: 6100 } } });
    try {
      const zIndex = parseInt(dialog.mounted.root!.style.zIndex || '0', 10);
      expect(zIndex).toBeGreaterThanOrEqual(7110);
    } finally {
      dialog.unmount();
    }
  });

  it('projects portal overlays through the React renderer', async () => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const adapt = createReactAdapter({ ...React, createPortal });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          React.createElement(
            adapt(dialogRoot),
            { defaultOpen: true },
            React.createElement(adapt(dialogContent), { className: 'dialog-part' })
          )
        )
      );
      await act(async () => {
        for (let turn = 0; turn < 4; turn++) await Promise.resolve();
      });
      expectStableReactPortalMount(
        document.querySelector<HTMLElement>('.dialog-part')!,
        document.body
      );
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('closes the dialog when a press lands outside its content', async () => {
    const dialog = mountPart(dialogContent);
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
    const dialog = mountPart(dialogMask, { props: { passthrough: true } });
    try {
      await dialog.settle();
      expect(document.body.querySelector('[style*="pointer-events: none"]')).not.toBeNull();
    } finally {
      dialog.unmount();
    }
  });
});
