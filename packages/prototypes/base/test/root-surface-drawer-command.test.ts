import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  setupDrawerTriggerCommand,
  setupDrawerCloseCommand,
  drawerRoot,
  drawerContent,
} from '../src/drawer';
import { asDrawerTrigger } from '../src/drawer/trigger.proto';
import { asButton } from '../src/button/button.proto';
let seq = 0;
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
it.each([false, true])(
  'Drawer command has one control owner and explicit relationships (composed=%s)',
  async (composed) => {
    const proto = definePrototype({
      name: 'drawer-command-control',
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
      },
      setup(def) {
        if (composed) setupDrawerTriggerCommand(def, asButton());
        else asDrawerTrigger();
        return (r) => r.slot();
      },
    });
    const Root = AdaptToWebComponent(drawerRoot, { registerAs: `drawer-command-root-${++seq}` }),
      Content = AdaptToWebComponent(drawerContent, {
        registerAs: `drawer-command-content-${++seq}`,
      }),
      Trigger = AdaptToWebComponent(proto, { registerAs: `drawer-command-trigger-${++seq}` });
    const root = new Root(),
      content = new Content(),
      button = new Trigger(),
      shell = document.createElement('section');
    button.textContent = 'Open Drawer';
    shell.append(button);
    root.append(shell, content);
    let clicks = 0;
    button.addEventListener('click', (event) => {
      if (event instanceof CustomEvent) clicks++;
    });
    let requests = 0;
    root.addEventListener('openChange', () => requests++);
    document.body.append(root);
    try {
      await flush();
      expect(shell.hasAttribute('role')).toBe(false);
      expect(shell.tabIndex).toBe(-1);
      expect(button.getAttribute('role')).toBe('button');
      expect(button.tabIndex).toBe(0);
      expect(root.querySelectorAll('[role=button]')).toHaveLength(1);
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(button.getAttribute('aria-controls')).toMatch(/^pui-drawer-.*-content$/);
      setElementProps(button, { disabled: true });
      await flush();
      expect((button.getExposes() as any).disabled.get()).toBe(true);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.tabIndex).toBe(-1);
      (button.getExposes() as any).focusSelf();
      expect(document.activeElement).not.toBe(button);
      button.click();
      await flush();
      expect(clicks).toBe(0);
      expect(requests).toBe(0);
      setElementProps(button, { disabled: false });
      setElementProps(root, { disabled: true });
      await flush();
      expect((button.getExposes() as any).disabled.get()).toBe(true);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.tabIndex).toBe(-1);
      (button.getExposes() as any).focusSelf();
      expect(document.activeElement).not.toBe(button);
      button.click();
      await flush();
      expect(clicks).toBe(0);
      expect(requests).toBe(0);
      setElementProps(button, { disabled: true });
      setElementProps(root, { disabled: false });
      await flush();
      expect((button.getExposes() as any).disabled.get()).toBe(true);
      expect(button.tabIndex).toBe(-1);
      button.click();
      await flush();
      expect(clicks).toBe(0);
      expect(requests).toBe(0);
      setElementProps(button, { disabled: false });
      await flush();
      button.click();
      await flush();
      expect(requests).toBe(1);
      expect(clicks).toBe(composed ? 1 : 0);
      expect(button.tabIndex).toBe(0);
      expect((button.getExposes() as any).disabled.get()).toBe(false);
      expect((root.getExposes() as any).open.get()).toBe(true);
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(button.getAttribute('aria-controls')).toBe(content.id);
    } finally {
      content.remove();
      root.remove();
      await flush();
    }
  }
);

it('composed Drawer Close retains Button click once and close-only requests after reopening', async () => {
  const proto = definePrototype({
    name: 'drawer-close-button',
    rootSurface: {
      resolution: { kind: 'host' },
      layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
    },
    setup(def) {
      setupDrawerCloseCommand(def, asButton());
      return (r) => r.slot();
    },
  });
  const Root = AdaptToWebComponent(drawerRoot, { registerAs: `drawer-close-root-${++seq}` }),
    Close = AdaptToWebComponent(proto, { registerAs: `drawer-close-${++seq}` });
  const root = new Root(),
    button = new Close();
  root.append(button);
  setElementProps(root, { defaultOpen: true });
  let clicks = 0,
    requests = 0;
  button.addEventListener('click', (event) => {
    if (event instanceof CustomEvent) clicks++;
  });
  root.addEventListener('openChange', () => requests++);
  document.body.append(root);
  try {
    await flush();
    for (let turn = 0; turn < 2; turn++) {
      setElementProps(button, { disabled: true });
      await flush();
      button.click();
      await flush();
      expect(clicks).toBe(turn);
      expect(requests).toBe(turn * 2);
      expect((root.getExposes() as any).open.get()).toBe(true);
      setElementProps(button, { disabled: false });
      setElementProps(root, { disabled: true });
      await flush();
      expect((button.getExposes() as any).disabled.get()).toBe(true);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.tabIndex).toBe(-1);
      button.click();
      await flush();
      expect(clicks).toBe(turn);
      expect(requests).toBe(turn * 2);
      setElementProps(root, { disabled: false });
      await flush();
      expect((button.getExposes() as any).disabled.get()).toBe(false);
      expect(button.tabIndex).toBe(0);
      button.click();
      await flush();
      expect(clicks).toBe(turn + 1);
      expect(requests).toBe(turn * 2 + 1);
      expect((root.getExposes() as any).open.get()).toBe(false);
      if (turn === 0) {
        (root.getExposes() as any).openDrawer();
        await flush();
        expect(requests).toBe(2);
      }
    }
  } finally {
    root.remove();
    await flush();
  }
});
