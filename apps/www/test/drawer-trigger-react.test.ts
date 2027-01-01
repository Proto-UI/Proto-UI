// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderDemo } from '../src/components/PrototypePreviewer/demo-renderer';
import { loadPrototypes } from '../src/components/PrototypePreviewer/prototype-modules';
import type { DemoSpec } from '../src/components/PrototypePreviewer/demo-types';

// The website ships React 18.3.1. Only the network/CDN loader is replaced; the
// real adapter, prototypes, and installed React DOM client run unchanged.
vi.mock('../src/components/PrototypePreviewer/runtimes/react-runtime', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(process.cwd() + '/apps/www/package.json');
  const React = require('react');
  const ReactDOM = { ...require('react-dom'), ...require('react-dom/client') };
  return {
    loadReact: async () => ({ React, ReactDOM }),
  };
});

const active: { destroy: () => Promise<void> | void }[] = [];
afterEach(async () => {
  for (const view of active.splice(0).reverse()) await view.destroy();
  document.body.replaceChildren();
});

function drawerDemo(prefix: string, onOpenChange: (detail: { open: boolean }) => void): DemoSpec {
  return {
    type: 'demo',
    root: {
      kind: 'proto',
      prototypeId: `${prefix}-drawer-root`,
      ref: 'root',
      props: { a11yLabel: 'Drawer' },
      children: [
        {
          kind: 'proto',
          prototypeId: `${prefix}-drawer-trigger`,
          ref: 'trigger',
          children: ['Open Drawer'],
        },
        { kind: 'proto', prototypeId: `${prefix}-drawer-mask`, ref: 'mask' },
        {
          kind: 'proto',
          prototypeId: `${prefix}-drawer-content`,
          ref: 'panel',
          props: {
            enterDuration: 0,
            leaveDuration: 0,
            side: 'bottom',
            snapPoints: [0.5, 1],
            defaultSnapPoint: 1,
          },
          children: [
            {
              kind: 'proto',
              prototypeId: `${prefix}-drawer-title`,
              children: ['Drawer settings'],
            },
            {
              kind: 'proto',
              prototypeId: `${prefix}-drawer-close`,
              children: ['Close'],
            },
          ],
        },
      ],
    },
    setup({ api }) {
      api.setProps('root', { onOpenChange });
    },
  };
}

describe.each([
  ['base', ['root', 'trigger', 'mask', 'content', 'title', 'close']],
  ['liquid-glass', ['root', 'trigger', 'mask', 'content', 'title', 'close']],
] as const)('React 18 website runtime: %s drawer', (prefix, parts) => {
  it('opens from the trigger on Enter', async () => {
    await loadPrototypes(parts.map((part) => `${prefix}-drawer-${part}`));
    const host = document.createElement('div');
    document.body.append(host);
    const onOpenChange = vi.fn();
    const view = await renderDemo({
      runtime: 'react',
      host,
      demo: drawerDemo(prefix, onOpenChange),
      automaticMaterialScene: false,
    });
    active.push(view);

    const trigger = host.querySelector<HTMLElement>('[aria-haspopup="dialog"]');
    expect(trigger).not.toBeNull();
    trigger!.focus();
    expect(document.activeElement).toBe(trigger);
    trigger!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(
        expect.objectContaining({ open: true, reason: 'trigger.press' })
      );
    });
    expect(trigger!.getAttribute('aria-expanded')).toBe('true');
  });
});
