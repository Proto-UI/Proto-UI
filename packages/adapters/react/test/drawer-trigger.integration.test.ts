import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReactAdapter } from '../src';
import type { ReactAdapterHandle } from '../src/adapt';
import * as baseDrawer from '../../../prototypes/base/src/drawer';
import * as glassDrawer from '../../../prototypes/liquid-glass/src/drawer';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const roots: Array<{ unmount(): Promise<void> }> = [];

afterEach(async () => {
  for (const entry of roots.splice(0).reverse()) await entry.unmount();
  document.body.replaceChildren();
});

async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

async function mountDrawer(
  drawer: typeof baseDrawer | typeof glassDrawer,
  props: Record<string, unknown> = {}
) {
  const host = document.createElement('div');
  document.body.append(host);
  const reactRoot = createRoot(host);
  roots.push({
    async unmount() {
      await act(async () => reactRoot.unmount());
    },
  });
  const adapt = createReactAdapter(React);
  const schedule = (task: () => void) => task();
  const Root = adapt(drawer.drawerRoot as any, { rootTag: 'div', schedule });
  const Trigger = adapt(drawer.drawerTrigger as any, { rootTag: 'div', schedule });
  const Mask = adapt(drawer.drawerMask as any, { rootTag: 'div', schedule });
  const Content = adapt(drawer.drawerContent as any, { rootTag: 'div', schedule });
  const Title = adapt(drawer.drawerTitle as any, { rootTag: 'div', schedule });
  const Description = adapt(drawer.drawerDescription as any, { rootTag: 'div', schedule });
  const Close = adapt(drawer.drawerClose as any, { rootTag: 'div', schedule });
  const onOpenChange = vi.fn();
  const rootRef = React.createRef<ReactAdapterHandle>();

  await act(async () => {
    reactRoot.render(
      React.createElement(
        Root,
        { ref: rootRef, a11yLabel: 'Drawer', defaultOpen: false, onOpenChange },
        React.createElement(Trigger, null, 'Open Drawer'),
        React.createElement(Mask, { enterDuration: 0, leaveDuration: 0 }),
        React.createElement(
          Content,
          {
            enterDuration: 0,
            leaveDuration: 0,
            side: 'bottom',
            snapPoints: [0.5, 1],
            defaultSnapPoint: 1,
          },
          React.createElement(Title, null, 'Drawer settings'),
          React.createElement(Description, null, 'Drawer description'),
          React.createElement(Close, null, 'Close')
        )
      )
    );
    await flush();
  });

  const trigger = host.querySelector<HTMLElement>('[aria-haspopup="dialog"]');
  expect(trigger).not.toBeNull();
  return { host, trigger: trigger!, onOpenChange, rootRef };
}

describe.each([
  ['base', baseDrawer],
  ['liquid-glass', glassDrawer],
] as const)('adapter-react: %s drawer trigger', (_name, drawer) => {
  it('opens from the trigger on Enter', async () => {
    const { trigger, onOpenChange, rootRef } = await mountDrawer(drawer);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await flush();
    });
    expect(onOpenChange).toHaveBeenCalledWith(
      expect.objectContaining({ open: true, reason: 'trigger.press' })
    );
    expect((rootRef.current?.getExposes() as any).open.get()).toBe(true);
  });
});
