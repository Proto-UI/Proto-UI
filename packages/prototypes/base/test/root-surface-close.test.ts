import { describe, expect, it } from 'vitest';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import dialogRoot from '../src/dialog/root.proto';
import { asDialogClose } from '../src/dialog/close.proto';
import { setupDialogCloseCommand } from '../src/dialog';
import { asButton } from '../src/button/button.proto';

let seq = 0;
const layout = {
  kind: 'explicit',
  targets: {
    react: 'block',
    vue3: 'block',
    vue2: 'block',
    'web-components': 'block',
    gpui: 'box',
    flutter: 'box',
  },
} as const;
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
describe('explicit Dialog Close composition', () => {
  it.each([false, true])(
    'one carrier owns role, tab stop and dismissal (composed=%s)',
    async (composed) => {
      const close = definePrototype({
        name: 'explicit-close-button',
        rootSurface: { resolution: { kind: 'host' }, layout },
        setup(def) {
          if (composed) setupDialogCloseCommand(def, asButton().disabled);
          else asDialogClose();
          def.rule({ when: () => true, style: tw('border-2') });
          return (r) => r.slot();
        },
      });
      const Root = AdaptToWebComponent(dialogRoot, { registerAs: `close-root-${++seq}` });
      const Close = AdaptToWebComponent(close, { registerAs: `close-button-${++seq}` });
      const root = new Root(),
        button = new Close();
      setElementProps(root, { defaultOpen: true });
      let changes = 0;
      root.addEventListener('openChange', () => changes++);
      const Shell = AdaptToWebComponent(
        definePrototype({
          name: 'close-shell',
          rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
          setup: () => (r) => r.slot(),
        }),
        { registerAs: `close-shell-${++seq}` }
      );
      const shell = new Shell();
      button.textContent = 'Close';
      if (composed) {
        shell.append(button);
        root.append(shell);
      } else root.append(button);
      document.body.append(root);
      try {
        await flush();
        expect(button.getAttribute('role')).toBe('button');
        expect(button.tabIndex).toBe(0);
        expect(root.querySelectorAll('[role="button"]')).toHaveLength(1);
        expect(shell.getAttribute('role')).toBeNull();
        expect(shell.tabIndex).toBe(-1);
        button.focus();
        expect(document.activeElement).toBe(button);
        setElementProps(button, { disabled: true });
        await flush();
        button.click();
        await flush();
        expect((root.getExposes() as any).open.get()).toBe(true);
        expect(changes).toBe(0);
        setElementProps(button, { disabled: false });
        setElementProps(root, { disabled: true });
        await flush();
        button.click();
        await flush();
        expect((root.getExposes() as any).open.get()).toBe(true);
        expect(changes).toBe(0);
        setElementProps(root, { disabled: false });
        await flush();
        button.click();
        await flush();
        expect((root.getExposes() as any).open.get()).toBe(false);
        expect(changes).toBe(1);
      } finally {
        root.remove();
        await flush();
      }
    }
  );
});
