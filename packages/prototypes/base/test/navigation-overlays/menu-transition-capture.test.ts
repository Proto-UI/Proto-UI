import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { asDropdownContent, dropdownRoot } from '../../src/dropdown';
import { asContextMenuContent, contextMenuRoot } from '../../src/context-menu';
import type { TransitionHandles } from '../../src/transition/types';

it.each([
  ['dropdown', dropdownRoot, asDropdownContent],
  ['context-menu', contextMenuRoot, asContextMenuContent],
] as const)(
  'retains the %s transition capture and retires an abandoned preparation',
  async (slug, root, hook) => {
    let transition: TransitionHandles | undefined;
    const panel = definePrototype({
      name: `test-${slug}-transition-capture`,
      setup(def) {
        const content = hook();
        if (!('getAsHookHandle' in content) || typeof content.getAsHookHandle !== 'function')
          throw new Error('Expected the child hook accessor');
        const child = content.getAsHookHandle('asTransition');
        if (child !== content.asTransition)
          throw new Error('Expected the nested transition handle');
        transition = content.asTransition;
        transition.configure({ coldEntryPreparation: true, appear: true, enterDuration: 10000 });
        def.expose.method('capture', transition.controls.capturePreparation);
        def.expose.method('release', () => transition?.controls.capturePreparation()?.());
        return (r) => [r.r.slot()];
      },
    });
    AdaptToWebComponent(root);
    AdaptToWebComponent(panel);
    const owner = document.createElement(root.name);
    const node = document.createElement(panel.name) as HTMLElement & {
      getExposes(): {
        capture(): (() => void) | null;
        release(): void;
        getPresentationOwner(): unknown;
      };
    };
    setElementProps(owner, { open: true });
    owner.append(node);
    document.body.append(owner);
    try {
      const phase = () => transition?.transitionState.get();
      await expect.poll(phase).toBe('preparing');
      expect(transition?.isPresent.get()).toBe(true);
      const exposes = node.getExposes();
      expect(exposes.getPresentationOwner()).toBe(transition?.presentationOwner);
      expect(() => transition?.configure({ appear: false })).toThrow();
      const stale = exposes.capture();
      expect(stale).toBeTypeOf('function');
      setElementProps(owner, { open: false });
      await expect.poll(phase).toBe('closed');
      expect(exposes.capture()).toBeNull();
      setElementProps(owner, { open: true });
      await expect.poll(phase).toBe('preparing');
      stale?.();
      expect(phase()).toBe('preparing');
      exposes.release();
      await expect.poll(phase).toBe('entering');
      expect(exposes.capture()).toBeNull();
    } finally {
      owner.remove();
    }
  }
);
