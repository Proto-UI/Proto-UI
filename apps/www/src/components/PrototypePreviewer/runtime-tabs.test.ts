import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeTabs } from './runtime-tabs';
import type { ProjectionFamilyId } from './projection-families';
import { styleContains as adapterStyleContains } from '../../../../../packages/prototypes/test-utils/style';
const styleContains = (el: HTMLElement, token: string) =>
  el.hasAttribute('data-pui-style')
    ? adapterStyleContains(el, token)
    : el.classList.contains(token);

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((dispose) => dispose());
  document.body.replaceChildren();
});
function mount(family: ProjectionFamilyId) {
  const shell = document.createElement('section');
  const mount = document.createElement('div');
  const panel = document.createElement('div');
  panel.textContent = 'One real runtime host';
  shell.append(mount, panel);
  document.body.append(shell);
  const onValueChange = vi.fn();
  const tabs = createRuntimeTabs({
    mount,
    panel,
    family,
    runtimes: ['wc', 'react', 'vue', 'vue2'],
    value: 'wc',
    onValueChange,
  });
  cleanups.push(tabs.dispose);
  return { shell, panel, tabs, onValueChange };
}
for (const family of ['shadcn', 'brutalist', 'duostrap', 'liquid-glass'] as const) {
  describe(`${family} Runtime Tabs`, () => {
    it('uses four real tabs and reciprocal panels, while controlled rejection preserves the active runtime', async () => {
      const p = mount(family);
      await vi.waitFor(() => expect(p.shell.querySelectorAll('[role=tab]')).toHaveLength(4));
      const triggers = [...p.shell.querySelectorAll<HTMLElement>('[role=tab]')];
      if (family !== 'shadcn') {
        for (const node of [
          p.tabs.root,
          ...p.shell.querySelectorAll('[role=tablist],[role=tab],[role=tabpanel]'),
        ]) {
          expect(node.hasAttribute('data-pui-root')).toBe(false);
          expect(node).not.toHaveProperty('getExposes');
        }
      }
      expect(p.shell.querySelector('[role=tablist]')?.getAttribute('aria-label')).toBe('Runtime');
      expect(triggers.map((t) => t.textContent)).toEqual([
        'Web Components',
        'React',
        'Vue',
        'Vue 2',
      ]);
      for (const trigger of triggers) {
        const content = document.getElementById(trigger.getAttribute('aria-controls')!);
        expect(content?.getAttribute('role')).toBe('tabpanel');
        expect(content?.getAttribute('aria-labelledby')).toBe(trigger.id);
      }
      triggers[1]!.click();
      await vi.waitFor(() => expect(p.onValueChange.mock.calls).toEqual([['react']]));
      expect(triggers[0]!.getAttribute('aria-selected')).toBe('true');
      expect(p.panel.closest('[role=tabpanel]')?.getAttribute('aria-labelledby')).toBe(
        triggers[0]!.id
      );
      // The owner accepts only after its prior runtime has completed teardown.
      p.tabs.select('react');
      await vi.waitFor(() => expect(triggers[1]!.getAttribute('aria-selected')).toBe('true'));
      expect(p.panel.closest('[role=tabpanel]')?.getAttribute('aria-labelledby')).toBe(
        triggers[1]!.id
      );
      expect(p.shell.textContent?.match(/One real runtime host/g)).toHaveLength(1);
      expect(p.shell.querySelectorAll('[role=tabpanel]:not([hidden])')).toHaveLength(1);
      const tablist = p.shell.querySelector<HTMLElement>('[role=tablist]')!;
      expect(tablist.hasAttribute('data-runtime-tablist')).toBe(true);
      expect(tablist.style.maxWidth).toBe('100%');
      expect(tablist.style.overflowX).toBe('auto');
      expect(tablist.style.overflowY).toBe('hidden');
      expect(styleContains(tablist, 'bg-transparent')).toBe(true);
      if (family === 'shadcn') {
        expect(tablist.style.gap).toBe('0.5rem');
        expect(tablist.style.height).toBe('auto');
        expect(tablist.style.paddingBottom).toBe('0.5rem');
        expect(styleContains(triggers[1]!, 'bg-transparent')).toBe(true);
        expect(styleContains(triggers[1]!, 'text-foreground')).toBe(true);
        const decoration = triggers[1]!.querySelector<HTMLElement>('[data-pui-owned-decoration]');
        expect(decoration).not.toBeNull();
        expect(styleContains(decoration!, 'opacity-100')).toBe(true);
        expect(styleContains(decoration!, 'bg-foreground')).toBe(true);
      } else if (family === 'brutalist') {
        expect(styleContains(tablist, 'border-b-2')).toBe(true);
        expect(styleContains(tablist, 'border-black')).toBe(true);
        expect(styleContains(triggers[1]!, 'border-b-2')).toBe(true);
        expect(styleContains(triggers[1]!, 'border-foreground')).toBe(true);
      } else if (family === 'duostrap') {
        expect(styleContains(tablist, 'border-b')).toBe(true);
        expect(styleContains(triggers[1]!, 'border-b-2')).toBe(true);
        expect(styleContains(triggers[1]!, 'border-primary')).toBe(true);
      } else {
        expect(styleContains(triggers[1]!, 'border-b-2')).toBe(true);
        expect(styleContains(triggers[1]!, 'border-primary')).toBe(true);
      }
      p.tabs.dispose();
      triggers[2]!.click();
      expect(p.onValueChange).toHaveBeenCalledTimes(1);
      expect(p.shell.querySelector('[role=tablist]')).toBeNull();
      expect(p.panel.isConnected).toBe(true);
    });
    if (family !== 'shadcn') {
      it('keeps one roving tab stop after manual navigation and selection renders', async () => {
        const p = mount(family);
        const triggers = [...p.shell.querySelectorAll<HTMLElement>('[role=tab]')];
        triggers[0]!.focus();
        triggers[0]!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
        );
        await vi.waitFor(() => expect(document.activeElement).toBe(triggers[1]));
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        expect(triggers.map((t) => t.tabIndex)).toEqual([-1, 0, -1, -1]);
        p.tabs.select('react');
        await vi.waitFor(() => expect(triggers[1]!.getAttribute('aria-selected')).toBe('true'));
        expect(triggers.map((t) => t.tabIndex)).toEqual([-1, 0, -1, -1]);
      });
      it('leaves exactly one panel host in the flex column for every runtime', async () => {
        const p = mount(family);
        const hosts = Array.from(p.tabs.root.children).slice(1) as HTMLElement[];
        expect(hosts).toHaveLength(4);
        for (const [index, runtime] of (['wc', 'react', 'vue', 'vue2'] as const).entries()) {
          p.tabs.select(runtime);
          await vi.waitFor(() =>
            expect(hosts.map((h) => h.hasAttribute('hidden'))).toEqual(
              hosts.map((_, i) => i !== index)
            )
          );
          expect(hosts[index]!.contains(p.panel)).toBe(true);
          const selected = p.tabs.root.querySelectorAll('[role=tab]')[index]!;
          expect(
            document.getElementById(selected.getAttribute('aria-controls')!)?.contains(p.panel)
          ).toBe(true);
        }
      });
    }
    it('has manual arrow/Home/End keyboard selection, skips locked activations and isolates nested value changes', async () => {
      const p = mount(family);
      await vi.waitFor(() => expect(p.shell.querySelectorAll('[role=tab]')).toHaveLength(4));
      const triggers = [...p.shell.querySelectorAll<HTMLElement>('[role=tab]')];
      triggers[0]!.focus();
      const key = (target: HTMLElement, key: string) =>
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
        );
      key(triggers[0]!, 'ArrowRight');
      await vi.waitFor(() => expect(document.activeElement).toBe(triggers[1]));
      expect(p.onValueChange).not.toHaveBeenCalled();
      key(triggers[1]!, 'End');
      await vi.waitFor(() => expect(document.activeElement).toBe(triggers[3]));
      key(triggers[3]!, 'Home');
      await vi.waitFor(() => expect(document.activeElement).toBe(triggers[0]));
      key(triggers[0]!, 'ArrowRight');
      key(triggers[1]!, 'Enter');
      await vi.waitFor(() => expect(p.onValueChange.mock.calls).toEqual([['react']]));
      p.tabs.setDisabled(true);
      triggers[2]!.click();
      p.panel.dispatchEvent(
        new CustomEvent('valueChange', { detail: { value: 'vue2' }, bubbles: true })
      );
      expect(p.onValueChange).toHaveBeenCalledTimes(1);
      p.tabs.setDisabled(false);
      triggers[2]!.click();
      await vi.waitFor(() => expect(p.onValueChange).toHaveBeenLastCalledWith('vue'));
    });
  });
}
