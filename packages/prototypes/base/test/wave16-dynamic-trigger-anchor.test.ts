import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { contextMenuContent, contextMenuRoot, contextMenuTrigger } from '../src/context-menu';
import { dropdownContent, dropdownRoot, dropdownTrigger } from '../src/dropdown';
import { hoverCardContent, hoverCardRoot, hoverCardTrigger } from '../src/hover-card';
import { popoverContent, popoverRoot, popoverTrigger } from '../src/popover';
import { selectContent, selectItem, selectRoot, selectTrigger } from '../src/select';
import { tooltipContent, tooltipRoot, tooltipTrigger } from '../src/tooltip';

type PublicElement = HTMLElement & { getExposes(): Record<string, any> };

const ensureAdapted = (proto: any) => {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto);
};

for (const proto of [
  dropdownRoot,
  dropdownTrigger,
  dropdownContent,
  contextMenuRoot,
  contextMenuTrigger,
  contextMenuContent,
  hoverCardRoot,
  hoverCardTrigger,
  hoverCardContent,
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
});
