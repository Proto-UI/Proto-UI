import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  dropdownRoot,
  dropdownContent,
  dropdownGroup,
  dropdownItem,
  dropdownLabel,
  dropdownCheckboxItem,
} from '../src/dropdown';
import {
  contextMenuRoot,
  contextMenuContent,
  contextMenuGroup,
  contextMenuItem,
  contextMenuLabel,
} from '../src/context-menu';
import { menubarRoot, menubarContent, menubarItem } from '../src/menubar';
import { inputOtpRoot, inputOtpSlot } from '../src/input-otp';
import { navigationMenuRoot, navigationMenuTrigger } from '../src/navigation-menu';

for (const proto of [
  dropdownRoot,
  dropdownContent,
  dropdownGroup,
  dropdownItem,
  dropdownLabel,
  dropdownCheckboxItem,
  contextMenuRoot,
  contextMenuContent,
  contextMenuGroup,
  contextMenuItem,
  contextMenuLabel,
  menubarRoot,
  menubarContent,
  menubarItem,
  inputOtpRoot,
  inputOtpSlot,
  navigationMenuRoot,
  navigationMenuTrigger,
]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

afterEach(async () => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  await flush();
});

describe('duostrap reducedMotion meta and pointer state resets', () => {
  it('activates transition-none on duostrap-input-otp-slot under prefers-reduced-motion: reduce', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));

    const root = document.createElement(inputOtpRoot.name);
    const slot = document.createElement(inputOtpSlot.name);
    setElementProps(slot, { index: 0 });
    root.append(slot);
    document.body.append(root);
    await flush();

    expect((slot.getAttribute('data-pui-style') ?? '').split(/\s+/)).toContain('transition-none');
  });

  it('clears hovered state on duostrap-navigation-menu-trigger when disabled becomes true', async () => {
    const root = document.createElement(navigationMenuRoot.name);
    const trigger = document.createElement(navigationMenuTrigger.name);
    setElementProps(trigger, { value: 'docs', disabled: false });
    trigger.textContent = 'Docs';
    root.append(trigger);
    document.body.append(root);
    await flush();

    trigger.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(trigger.getAttribute('data-pui-style') ?? '').toContain('bg-[#eee]');

    setElementProps(trigger, { value: 'docs', disabled: true });
    await flush();
    setElementProps(trigger, { value: 'docs', disabled: false });
    await flush();
    expect(trigger.getAttribute('data-pui-style') ?? '').not.toContain('bg-[#eee]');
  });

  it('uses pr-[20px] + pl-[20px]/pl-7/pl-9/pl-[32px] instead of px-[20px] so inset=true is never defeated on duostrap menus', async () => {
    const tokensOf = (el: HTMLElement) =>
      (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

    const ddRoot = document.createElement(dropdownRoot.name);
    const ddContent = document.createElement(dropdownContent.name);
    const ddGroup = document.createElement(dropdownGroup.name);
    const ddItem = document.createElement(dropdownItem.name);
    const ddLabel = document.createElement(dropdownLabel.name);
    const ddCheckbox = document.createElement(dropdownCheckboxItem.name);
    setElementProps(ddRoot, { defaultOpen: true });
    setElementProps(ddItem, { value: 'a', inset: true });
    setElementProps(ddLabel, { inset: true });
    setElementProps(ddCheckbox, { value: 'b', inset: true });
    ddGroup.append(ddLabel, ddItem, ddCheckbox);
    ddContent.append(ddGroup);
    ddRoot.append(ddContent);

    const cmRoot = document.createElement(contextMenuRoot.name);
    const cmContent = document.createElement(contextMenuContent.name);
    const cmGroup = document.createElement(contextMenuGroup.name);
    const cmItem = document.createElement(contextMenuItem.name);
    const cmLabel = document.createElement(contextMenuLabel.name);
    setElementProps(cmRoot, { defaultOpen: true });
    setElementProps(cmItem, { value: 'c', inset: true });
    setElementProps(cmLabel, { inset: true });
    cmGroup.append(cmLabel, cmItem);
    cmContent.append(cmGroup);
    cmRoot.append(cmContent);

    const mbRoot = document.createElement(menubarRoot.name);
    const mbContent = document.createElement(menubarContent.name);
    const mbItem = document.createElement(menubarItem.name);
    setElementProps(mbItem, { value: 'd', inset: true });
    mbContent.append(mbItem);
    mbRoot.append(mbContent);

    document.body.append(ddRoot, cmRoot, mbRoot);
    await flush();

    for (const [el, insetToken] of [
      [ddItem, 'pl-9'],
      [ddLabel, 'pl-9'],
      [ddCheckbox, 'pl-9'],
      [cmLabel, 'pl-9'],
      [cmItem, 'pl-7'],
      [mbItem, 'pl-[32px]'],
    ] as const) {
      const t = tokensOf(el);
      expect(t).toContain('pr-[20px]');
      expect(t).toContain(insetToken);
      expect(t).not.toContain('px-[20px]');
      expect(t).not.toContain('pl-[20px]');
    }

    setElementProps(ddItem, { value: 'a', inset: false });
    setElementProps(cmItem, { value: 'c', inset: false });
    setElementProps(mbItem, { value: 'd', inset: false });
    await flush();

    for (const [el, insetToken] of [
      [ddItem, 'pl-9'],
      [cmItem, 'pl-7'],
      [mbItem, 'pl-[32px]'],
    ] as const) {
      const t = tokensOf(el);
      expect(t).toContain('pr-[20px]');
      expect(t).toContain('pl-[20px]');
      expect(t).not.toContain(insetToken);
      expect(t).not.toContain('px-[20px]');
    }
  });
});
