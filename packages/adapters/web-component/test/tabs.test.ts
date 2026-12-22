import { describe, expect, it } from 'vitest';
import { tabsContent, tabsList, tabsRoot, tabsTrigger } from '../../../prototypes/shadcn/src/tabs';
import { AdaptToWebComponent } from '../src/adapt';
import { setElementProps } from '../src/props';

async function flushReconciliation() {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

describe('adapter-web-component: tabs content presence', () => {
  it('rematerializes a previously visited content after switching away and back', async () => {
    AdaptToWebComponent(tabsRoot, { registerAs: 'x-wc-tabs-root-remount' });
    AdaptToWebComponent(tabsList, { registerAs: 'x-wc-tabs-list-remount' });
    AdaptToWebComponent(tabsTrigger, { registerAs: 'x-wc-tabs-trigger-remount' });
    AdaptToWebComponent(tabsContent, { registerAs: 'x-wc-tabs-content-remount' });

    const root = document.createElement('x-wc-tabs-root-remount') as any;
    setElementProps(root, { defaultValue: 'a' });

    const list = document.createElement('x-wc-tabs-list-remount');
    const triggerA = document.createElement('x-wc-tabs-trigger-remount');
    setElementProps(triggerA, { value: 'a' });
    triggerA.textContent = 'A';
    const triggerB = document.createElement('x-wc-tabs-trigger-remount');
    setElementProps(triggerB, { value: 'b' });
    triggerB.textContent = 'B';
    list.append(triggerA, triggerB);

    const contentA = document.createElement('x-wc-tabs-content-remount') as any;
    setElementProps(contentA, { value: 'a' });
    contentA.textContent = 'A panel';
    const contentB = document.createElement('x-wc-tabs-content-remount') as any;
    setElementProps(contentB, { value: 'b' });
    contentB.textContent = 'B panel';
    root.append(list, contentA, contentB);
    document.body.appendChild(root);
    await flushReconciliation();

    expect(contentA.getExposes().current.get()).toBe(true);
    expect(contentA.hasAttribute('data-pui-view-detached')).toBe(false);
    expect(contentA.textContent).toBe('A panel');

    triggerB.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushReconciliation();

    expect(contentA.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(contentB.hasAttribute('data-pui-view-detached')).toBe(false);
    expect(contentB.textContent).toBe('B panel');

    triggerA.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushReconciliation();

    expect(contentA.getExposes().current.get()).toBe(true);
    expect(contentA.hasAttribute('data-pui-view-detached')).toBe(false);
    expect(contentA.hasAttribute('hidden')).toBe(false);
    expect(contentA.textContent).toBe('A panel');

    root.remove();
    await flushReconciliation();
  });

  it('projects vertical aria-orientation and single tab stop on vertical TabsList', async () => {
    AdaptToWebComponent(tabsRoot, { registerAs: 'x-wc-tabs-root-vertical' });
    AdaptToWebComponent(tabsList, { registerAs: 'x-wc-tabs-list-vertical' });
    AdaptToWebComponent(tabsTrigger, { registerAs: 'x-wc-tabs-trigger-vertical' });

    const root = document.createElement('x-wc-tabs-root-vertical') as any;
    setElementProps(root, { defaultValue: 'a', orientation: 'vertical' });
    const list = document.createElement('x-wc-tabs-list-vertical');
    const triggerA = document.createElement('x-wc-tabs-trigger-vertical') as HTMLElement;
    setElementProps(triggerA, { value: 'a' });
    const triggerB = document.createElement('x-wc-tabs-trigger-vertical') as HTMLElement;
    setElementProps(triggerB, { value: 'b' });
    list.append(triggerA, triggerB);
    root.append(list);
    document.body.appendChild(root);
    try {
      await flushReconciliation();
      expect(list.getAttribute('role')).toBe('tablist');
      expect(list.getAttribute('aria-orientation')).toBe('vertical');
      expect(triggerA.tabIndex).toBe(0);
      expect(triggerB.tabIndex).toBe(-1);
    } finally {
      root.remove();
      await flushReconciliation();
    }
  });
});
