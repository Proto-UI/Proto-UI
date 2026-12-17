import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { comboboxContent, comboboxInput, comboboxRoot } from '../src/combobox';
import { contextMenuContent, contextMenuRoot, contextMenuTrigger } from '../src/context-menu';
import {
  dropdownContent,
  dropdownRoot,
  dropdownSub,
  dropdownSubContent,
  dropdownSubTrigger,
  dropdownTrigger,
} from '../src/dropdown';
import { hoverCardContent, hoverCardRoot, hoverCardTrigger } from '../src/hover-card';
import { menubarContent, menubarRoot, menubarTrigger } from '../src/menubar';
import { popoverContent, popoverRoot, popoverTrigger } from '../src/popover';
import { selectContent, selectItem, selectRoot, selectTrigger } from '../src/select';
import { tooltipContent, tooltipRoot, tooltipTrigger } from '../src/tooltip';

type PublicElement = HTMLElement & { getExposes(): Record<string, any> };

const ensureAdapted = (proto: any) => {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto);
};

for (const proto of [
  comboboxRoot,
  comboboxInput,
  comboboxContent,
  dropdownRoot,
  dropdownTrigger,
  dropdownContent,
  dropdownSub,
  dropdownSubTrigger,
  dropdownSubContent,
  contextMenuRoot,
  contextMenuTrigger,
  contextMenuContent,
  hoverCardRoot,
  hoverCardTrigger,
  hoverCardContent,
  menubarRoot,
  menubarTrigger,
  menubarContent,
  tooltipRoot,
  tooltipTrigger,
  tooltipContent,
  popoverRoot,
  popoverTrigger,
  popoverContent,
  selectRoot,
  selectTrigger,
  selectContent,
  selectItem,
]) {
  ensureAdapted(proto);
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

function mockRect(
  el: HTMLElement,
  rect: { left: number; top: number; width: number; height: number }
) {
  const full = {
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({}),
  };
  el.getBoundingClientRect = () => full as DOMRect;
}

const origClientWidth = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth');
const origClientHeight = Object.getOwnPropertyDescriptor(document.documentElement, 'clientHeight');

const roots = new Set<HTMLElement>();
afterEach(async () => {
  for (const root of roots) root.remove();
  roots.clear();
  document.body.replaceChildren();
  if (origClientWidth)
    Object.defineProperty(document.documentElement, 'clientWidth', origClientWidth);
  else Reflect.deleteProperty(document.documentElement, 'clientWidth');
  if (origClientHeight)
    Object.defineProperty(document.documentElement, 'clientHeight', origClientHeight);
  else Reflect.deleteProperty(document.documentElement, 'clientHeight');
  await flush();
});

const CASES = [
  {
    label: 'Dropdown',
    rootTag: dropdownRoot.name,
    triggerTag: dropdownTrigger.name,
    contentTag: dropdownContent.name,
    rootProps: { defaultOpen: true },
    contentProps: { side: 'bottom', align: 'start', sideOffset: 4, avoidCollisions: false },
    hasBoundaryOutsidePress: true,
    addExtraContent: null as ((content: PublicElement) => void) | null,
  },
  {
    label: 'ContextMenu',
    rootTag: contextMenuRoot.name,
    triggerTag: contextMenuTrigger.name,
    contentTag: contextMenuContent.name,
    rootProps: { defaultOpen: true },
    contentProps: { side: 'bottom', align: 'start', sideOffset: 4, avoidCollisions: false },
    hasBoundaryOutsidePress: true,
    addExtraContent: null,
  },
  {
    label: 'HoverCard',
    rootTag: hoverCardRoot.name,
    triggerTag: hoverCardTrigger.name,
    contentTag: hoverCardContent.name,
    rootProps: { defaultOpen: true },
    contentProps: { side: 'bottom', align: 'start', sideOffset: 4, avoidCollisions: false },
    hasBoundaryOutsidePress: false,
    addExtraContent: null,
  },
  {
    label: 'Tooltip',
    rootTag: tooltipRoot.name,
    triggerTag: tooltipTrigger.name,
    contentTag: tooltipContent.name,
    rootProps: { defaultOpen: true },
    contentProps: { side: 'bottom', align: 'start', sideOffset: 4, avoidCollisions: false },
    hasBoundaryOutsidePress: false,
    addExtraContent: null,
  },
  {
    label: 'Popover',
    rootTag: popoverRoot.name,
    triggerTag: popoverTrigger.name,
    contentTag: popoverContent.name,
    rootProps: { defaultOpen: true },
    contentProps: { side: 'bottom', align: 'start', sideOffset: 4 },
    hasBoundaryOutsidePress: true,
    addExtraContent: null,
  },
  {
    label: 'Select',
    rootTag: selectRoot.name,
    triggerTag: selectTrigger.name,
    contentTag: selectContent.name,
    rootProps: { defaultOpen: true },
    contentProps: {
      position: 'popper',
      side: 'bottom',
      align: 'start',
      sideOffset: 4,
      avoidCollisions: false,
    },
    hasBoundaryOutsidePress: true,
    addExtraContent: (content: PublicElement) => {
      const item = document.createElement(selectItem.name) as PublicElement;
      setElementProps(item, { value: 'a', textValue: 'Alpha' });
      item.textContent = 'Alpha';
      content.append(item);
    },
  },
] as const;

describe('wave16: anchored overlay contents track dynamic trigger anchor registration', () => {
  it.each(CASES)(
    '$label Content positions and protects Boundary when Trigger mounts after Content or swaps',
    async ({
      rootTag,
      triggerTag,
      contentTag,
      rootProps,
      contentProps,
      hasBoundaryOutsidePress,
      addExtraContent,
    }) => {
      Object.defineProperty(document.documentElement, 'clientWidth', {
        configurable: true,
        value: 1024,
      });
      Object.defineProperty(document.documentElement, 'clientHeight', {
        configurable: true,
        value: 768,
      });
      const root = document.createElement(rootTag) as PublicElement;
      const content = document.createElement(contentTag) as PublicElement;
      setElementProps(root, rootProps);
      setElementProps(content, contentProps);
      addExtraContent?.(content);
      mockRect(content, { left: 0, top: 0, width: 100, height: 60 });

      // 1. Mount Content BEFORE any Trigger exists.
      root.append(content);
      roots.add(root);
      document.body.append(root);
      await flush();

      expect(root.getExposes().open.get()).toBe(true);
      expect(content.style.left).toBe('');
      expect(content.style.top).toBe('');

      // 2. Append Trigger1 AFTER Content is already mounted -> Content must anchor to Trigger1.
      const trigger1 = document.createElement(triggerTag) as PublicElement;
      mockRect(trigger1, { left: 40, top: 40, width: 80, height: 30 });
      root.append(trigger1);
      await flush();

      expect(parseFloat(content.style.left)).toBeCloseTo(40, 0);
      expect(parseFloat(content.style.top)).toBeCloseTo(74, 0);

      // 3. Swap Trigger1 -> Trigger2 while Content stays mounted and open.
      const trigger2 = document.createElement(triggerTag) as PublicElement;
      mockRect(trigger2, { left: 300, top: 200, width: 80, height: 30 });
      trigger1.remove();
      root.append(trigger2);
      await flush();

      expect(parseFloat(content.style.left)).toBeCloseTo(300, 0);
      expect(parseFloat(content.style.top)).toBeCloseTo(234, 0);

      // 4. For Boundary-enabled overlays, pressing the swapped Trigger2 must be classified
      // inside Boundary rather than triggering outside.press dismissal.
      if (hasBoundaryOutsidePress) {
        const outsideRequests: Array<{ open: boolean; reason: string | null }> = [];
        root.addEventListener('openChange', (event) => {
          const detail = (event as CustomEvent).detail;
          if (detail?.reason === 'outside.press') outsideRequests.push(detail);
        });
        trigger2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        await flush();
        expect(outsideRequests).toEqual([]);
        expect(root.getExposes().open.get()).toBe(true);
      }
    }
  );

  it('Menubar Content tracks late-mounted, swapped, and removed matching triggers', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 1024,
    });
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      value: 768,
    });
    const root = document.createElement(menubarRoot.name) as PublicElement;
    const otherTrigger = document.createElement(menubarTrigger.name) as PublicElement;
    const content = document.createElement(menubarContent.name) as PublicElement;
    setElementProps(root, { defaultValue: 'file' });
    setElementProps(otherTrigger, { value: 'edit' });
    setElementProps(content, { value: 'file', sideOffset: 4 });
    mockRect(otherTrigger, { left: 10, top: 10, width: 50, height: 20 });
    mockRect(content, { left: 0, top: 0, width: 100, height: 60 });

    // 1. Mount Content with only a non-matching trigger present.
    root.append(otherTrigger, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(content.getExposes().open.get()).toBe(true);
    expect(content.style.left).toBe('');
    expect(content.style.top).toBe('');

    // 2. Append matching Trigger1 AFTER Content mounts.
    const trigger1 = document.createElement(menubarTrigger.name) as PublicElement;
    setElementProps(trigger1, { value: 'file' });
    mockRect(trigger1, { left: 40, top: 40, width: 80, height: 30 });
    root.append(trigger1);
    await flush();

    expect(parseFloat(content.style.left)).toBeCloseTo(40, 0);
    expect(parseFloat(content.style.top)).toBeCloseTo(74, 0);

    // 3. Swap Trigger1 -> Trigger2 while Content stays mounted and open.
    const trigger2 = document.createElement(menubarTrigger.name) as PublicElement;
    setElementProps(trigger2, { value: 'file' });
    mockRect(trigger2, { left: 300, top: 200, width: 80, height: 30 });
    trigger1.remove();
    root.append(trigger2);
    await flush();

    expect(parseFloat(content.style.left)).toBeCloseTo(300, 0);
    expect(parseFloat(content.style.top)).toBeCloseTo(234, 0);

    trigger2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    await flush();
    expect(root.getExposes().value.get()).toBe('file');

    // 4. Remove Trigger2 and verify stale anchor registration is cleared (no resize tracking
    // and moving Trigger2 into another root is no longer inside root's Boundary).
    const root2 = document.createElement(menubarRoot.name) as PublicElement;
    roots.add(root2);
    document.body.append(root2);
    trigger2.remove();
    await flush();

    mockRect(trigger2, { left: 500, top: 300, width: 80, height: 30 });
    root2.append(trigger2);
    await flush();
    window.dispatchEvent(new Event('resize'));
    await flush();

    expect(parseFloat(content.style.left || '0')).not.toBeCloseTo(500, 0);
    trigger2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    await flush();
    expect(root.getExposes().value.get()).toBe('');
  });

  it('MenuSubContent tracks late-mounted, swapped, and removed sub-triggers', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 1024,
    });
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      value: 768,
    });
    const root = document.createElement(dropdownRoot.name) as PublicElement;
    const trigger = document.createElement(dropdownTrigger.name) as PublicElement;
    const content = document.createElement(dropdownContent.name) as PublicElement;
    const sub = document.createElement(dropdownSub.name) as PublicElement;
    const subContent = document.createElement(dropdownSubContent.name) as PublicElement;
    setElementProps(root, { defaultOpen: true });
    setElementProps(content, {
      side: 'bottom',
      align: 'start',
      sideOffset: 4,
      avoidCollisions: false,
    });
    setElementProps(sub, { defaultOpen: true });
    setElementProps(subContent, {
      side: 'right',
      align: 'start',
      sideOffset: 4,
      avoidCollisions: false,
    });
    mockRect(trigger, { left: 20, top: 20, width: 80, height: 30 });
    mockRect(content, { left: 20, top: 54, width: 120, height: 200 });
    mockRect(subContent, { left: 0, top: 0, width: 100, height: 60 });

    // 1. Mount SubContent BEFORE any SubTrigger exists.
    sub.append(subContent);
    content.append(sub);
    root.append(trigger, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(subContent.getExposes().open.get()).toBe(true);
    expect(subContent.style.left).toBe('');
    expect(subContent.style.top).toBe('');

    // 2. Append SubTrigger1 AFTER SubContent mounts.
    const subTrigger1 = document.createElement(dropdownSubTrigger.name) as PublicElement;
    mockRect(subTrigger1, { left: 100, top: 80, width: 120, height: 30 });
    sub.append(subTrigger1);
    await flush();

    expect(parseFloat(subContent.style.left)).toBeCloseTo(224, 0);
    expect(parseFloat(subContent.style.top)).toBeCloseTo(80, 0);

    // 3. Swap SubTrigger1 -> SubTrigger2 while SubContent stays mounted and open.
    const subTrigger2 = document.createElement(dropdownSubTrigger.name) as PublicElement;
    mockRect(subTrigger2, { left: 100, top: 180, width: 120, height: 30 });
    subTrigger1.remove();
    sub.append(subTrigger2);
    await flush();

    expect(parseFloat(subContent.style.left)).toBeCloseTo(224, 0);
    expect(parseFloat(subContent.style.top)).toBeCloseTo(180, 0);

    // 4. Remove SubTrigger2 and verify stale anchor is no longer tracked on resize.
    subTrigger2.remove();
    await flush();

    mockRect(subTrigger2, { left: 400, top: 400, width: 120, height: 30 });
    window.dispatchEvent(new Event('resize'));
    await flush();

    expect(parseFloat(subContent.style.left || '0')).not.toBeCloseTo(524, 0);
  });

  it('Combobox Content clears anchor registration when its input is removed', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 1024,
    });
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      value: 768,
    });
    const root = document.createElement(comboboxRoot.name) as PublicElement;
    const input = document.createElement(comboboxInput.name) as PublicElement;
    const content = document.createElement(comboboxContent.name) as PublicElement;
    setElementProps(root, { defaultOpen: true });
    setElementProps(content, { side: 'bottom', align: 'start', sideOffset: 4 });
    mockRect(input, { left: 40, top: 40, width: 160, height: 32 });
    mockRect(content, { left: 0, top: 0, width: 160, height: 80 });

    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(root.getExposes().open.get()).toBe(true);
    expect(parseFloat(content.style.left)).toBeCloseTo(40, 0);
    expect(parseFloat(content.style.top)).toBeCloseTo(76, 0);

    // Remove input and reparent it into another combobox root; the original overlay
    // must neither track its moved rect on resize nor keep it inside its Boundary.
    const root2 = document.createElement(comboboxRoot.name) as PublicElement;
    roots.add(root2);
    document.body.append(root2);
    input.remove();
    await flush();

    mockRect(input, { left: 500, top: 300, width: 160, height: 32 });
    root2.append(input);
    await flush();
    window.dispatchEvent(new Event('resize'));
    await flush();

    expect(parseFloat(content.style.left || '0')).not.toBeCloseTo(500, 0);
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
  });
});
