import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  contextMenuRoot,
  contextMenuTrigger,
  contextMenuContent,
  contextMenuItem,
} from '../src/context-menu';
import { dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem } from '../src/dropdown';

const families = [
  ['context', contextMenuRoot, contextMenuTrigger, contextMenuContent, contextMenuItem],
  ['dropdown', dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem],
] as const;

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});
for (const [kind, Root, Trigger, Content, Item] of families) {
  it(`${kind} repaints the same open panel when its requested side changes, then retains it for the 100ms leave`, async () => {
    vi.useFakeTimers();
    for (const p of [Root, Trigger, Content, Item]) AdaptToWebComponent(p);
    const root = document.createElement(Root.name),
      trigger = document.createElement(Trigger.name);
    const panel = document.createElement(Content.name),
      item = document.createElement(Item.name);
    trigger.textContent = 'Menu';
    item.textContent = 'Profile';
    setElementProps(item, { value: 'profile', textValue: 'Profile' });
    setElementProps(panel, { styleProfile: 'rhea', side: 'right' });
    panel.append(item);
    root.append(trigger, panel);
    document.body.append(root);
    await vi.advanceTimersByTimeAsync(0);
    if (kind === 'context')
      trigger.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: 12,
          clientY: 18,
        })
      );
    else trigger.click();
    await vi.advanceTimersByTimeAsync(115);
    expect(panel.parentElement).toBe(document.body);
    expect(panel.getAttribute('role')).toBe('menu');
    const slide = () =>
      (panel.getAttribute('data-pui-style') ?? '')
        .split(/\s+/)
        .filter((token) => token.includes('slide-in-from-'));
    for (const [side, from] of [
      ['right', 'left'],
      ['bottom', 'top'],
      ['top', 'bottom'],
      ['left', 'right'],
    ] as const) {
      setElementProps(panel, { styleProfile: 'rhea', side });
      await vi.advanceTimersByTimeAsync(0);
      expect(slide()).toHaveLength(1);
      expect(slide()[0]).toMatch(new RegExp('slide-in-from-' + from + '-2$'));
      expect(panel.querySelector(Item.name)).toBe(item);
    }
    // The migrated public Item, not a Base stand-in, stays the real row and
    // changes skin without losing the portal's selection/focus owner.
    setElementProps(item, {
      value: 'profile',
      textValue: 'Profile',
      styleProfile: 'rhea',
      inset: true,
      variant: 'destructive',
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(item.getAttribute('role')).toBe('menuitem');
    expect(item.getAttribute('data-pui-style')?.split(/\s+/)).toEqual(
      expect.arrayContaining(['rounded-[var(--pui-radius-xl)]', 'pl-7', 'text-destructive'])
    );
    item.click();
    await vi.advanceTimersByTimeAsync(99);
    expect(panel.hasAttribute('data-pui-view-detached')).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(panel.hasAttribute('data-pui-view-detached')).toBe(true);
  });
}
