import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { navigationMenuContent as baseNavigationMenuContent } from '@proto.ui/prototypes-base/navigation-menu';
import { fieldRoot } from '../src/field';
import {
  sliderRoot,
  sliderTrack,
  sliderThumb,
  sliderFieldThumb,
  sliderValuesRoot,
  sliderValuesTrack,
  sliderValuesThumb,
  sliderValuesIndicator,
} from '../src/slider';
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
import { switchRoot, switchThumb } from '../src/switch';
import {
  navigationMenuRoot,
  navigationMenuTrigger,
  navigationMenuLink,
  navigationMenuItem,
} from '../src/navigation-menu';
import { autocompleteRoot, autocompleteTrigger } from '../src/autocomplete';
import { commandRoot, commandContent, commandItem } from '../src/command';
import { treeRoot, treeItem, treeToggle } from '../src/tree';
import { datePickerRoot, datePickerContent, datePickerDay } from '../src/date-picker';

for (const proto of [
  baseNavigationMenuContent,
  fieldRoot,
  sliderRoot,
  sliderTrack,
  sliderThumb,
  sliderFieldThumb,
  sliderValuesRoot,
  sliderValuesTrack,
  sliderValuesThumb,
  sliderValuesIndicator,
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
  switchRoot,
  switchThumb,
  navigationMenuRoot,
  navigationMenuTrigger,
  navigationMenuLink,
  navigationMenuItem,
  autocompleteRoot,
  autocompleteTrigger,
  commandRoot,
  commandContent,
  commandItem,
  treeRoot,
  treeItem,
  treeToggle,
  datePickerRoot,
  datePickerContent,
  datePickerDay,
]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto);
}

const flush = async () => {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
};
const tokens = (el: HTMLElement) =>
  (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Brutalist layout, cascade, font, and interaction tokens', () => {
  it('gates horizontal left/top/flex-wrap tokens on orientation/direction for sliders', async () => {
    const field = document.createElement(fieldRoot.name);
    const root = document.createElement(sliderRoot.name);
    const track = document.createElement(sliderTrack.name);
    const thumb = document.createElement(sliderThumb.name);
    const fieldThumb = document.createElement(sliderFieldThumb.name);
    track.append(thumb, fieldThumb);
    root.append(track);
    field.append(root);
    setElementProps(root, { orientation: 'vertical', direction: 'ltr', defaultValue: 50 });
    document.body.append(field);
    await flush();

    expect(tokens(root)).not.toContain('flex-wrap');
    expect(tokens(root)).not.toContain('w-full');
    expect(tokens(root)).toContain('flex-nowrap');
    expect(tokens(root)).toContain('flex-col');
    expect(tokens(root)).toContain('w-auto');
    expect(root.getAttribute('data-orientation')).toBe('vertical');

    expect(tokens(thumb)).not.toContain('top-1/2');
    expect(tokens(thumb)).not.toContain('left-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(thumb)).toContain('left-1/2');
    expect(tokens(thumb)).toContain('top-auto');
    expect(tokens(thumb)).toContain('bottom-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(thumb)).toContain('translate-y-1/2');
    expect(thumb.getAttribute('data-orientation')).toBe('vertical');

    const fieldTokens = tokens(fieldThumb);
    expect(fieldTokens).not.toContain('top-1/2');
    expect(fieldTokens).not.toContain('left-[calc(var(--pui-display-percentage)*1%)]');
    expect(fieldTokens).toContain('left-1/2');
    expect(fieldTokens).toContain('top-auto');
    expect(fieldTokens).toContain('bottom-[calc(var(--pui-display-percentage)*1%)]');
    expect(fieldTokens).toContain('translate-y-1/2');
    expect(fieldTokens).not.toContain('-translate-y-1/2');
    expect(fieldThumb.getAttribute('data-orientation')).toBe('vertical');

    setElementProps(root, { orientation: 'horizontal', direction: 'ltr', defaultValue: 50 });
    await flush();
    expect(tokens(root)).toContain('flex-wrap');
    expect(tokens(root)).toContain('w-full');
    expect(tokens(root)).not.toContain('flex-nowrap');
    expect(tokens(thumb)).toContain('top-1/2');
    expect(tokens(thumb)).toContain('left-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(thumb)).not.toContain('left-1/2');
    expect(tokens(fieldThumb)).toContain('top-1/2');
    expect(tokens(fieldThumb)).toContain('left-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(fieldThumb)).not.toContain('bottom-[calc(var(--pui-display-percentage)*1%)]');

    setElementProps(root, { orientation: 'horizontal', direction: 'rtl', defaultValue: 50 });
    await flush();
    expect(tokens(thumb)).toContain('left-auto');
    expect(tokens(thumb)).toContain('right-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(thumb)).not.toContain('left-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(fieldThumb)).toContain('right-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(fieldThumb)).not.toContain('-translate-x-1/2');

    const vRoot = document.createElement(sliderValuesRoot.name);
    const vTrack = document.createElement(sliderValuesTrack.name);
    const vIndicator = document.createElement(sliderValuesIndicator.name);
    const vThumb = document.createElement(sliderValuesThumb.name);
    setElementProps(vThumb, { index: 0 });
    vTrack.append(vIndicator, vThumb);
    vRoot.append(vTrack);
    setElementProps(vRoot, { orientation: 'vertical', direction: 'ltr', defaultValue: [25, 75] });
    document.body.append(vRoot);
    await flush();

    expect(tokens(vRoot)).toContain('flex-nowrap');
    expect(tokens(vRoot)).not.toContain('flex-wrap');

    expect(tokens(vThumb)).not.toContain('top-1/2');
    expect(tokens(vThumb)).not.toContain('left-[calc(var(--pui-percentage)*1%)]');
    expect(tokens(vThumb)).toContain('left-1/2');
    expect(tokens(vThumb)).toContain('bottom-[calc(var(--pui-percentage)*1%)]');
    expect(tokens(vThumb)).not.toContain('-translate-y-1/2');

    expect(tokens(vIndicator)).not.toContain('top-0');
    expect(tokens(vIndicator)).not.toContain('left-[calc(var(--pui-start-percentage)*1%)]');
    expect(tokens(vIndicator)).toContain('left-0');
    expect(tokens(vIndicator)).toContain('h-[calc(var(--pui-extent)*1%)]');
    expect(tokens(vIndicator)).not.toContain('w-[calc(var(--pui-extent)*1%)]');

    setElementProps(vRoot, { orientation: 'horizontal', direction: 'ltr' });
    await flush();
    expect(tokens(vTrack)).toContain('h-4');
    expect(tokens(vTrack)).not.toContain('h-48');
    expect(tokens(vThumb)).toContain('top-1/2');
    expect(tokens(vThumb)).toContain('left-[calc(var(--pui-percentage)*1%)]');
    expect(tokens(vIndicator)).toContain('left-[calc(var(--pui-start-percentage)*1%)]');
    expect(tokens(vIndicator)).toContain('w-[calc(var(--pui-extent)*1%)]');
    expect(tokens(vIndicator)).not.toContain('h-[calc(var(--pui-extent)*1%)]');

    setElementProps(vRoot, { orientation: 'horizontal', direction: 'rtl', disabled: true });
    await flush();
    expect(tokens(vTrack)).toContain('opacity-50');
    expect(tokens(vThumb)).toContain('right-[calc(var(--pui-percentage)*1%)]');
    expect(tokens(vThumb)).not.toContain('-translate-x-1/2');
    expect(tokens(vThumb)).toContain('cursor-not-allowed');
    expect(tokens(vThumb)).not.toContain('cursor-pointer');
    expect(tokens(vIndicator)).toContain('right-[calc(var(--pui-start-percentage)*1%)]');
    expect(tokens(vIndicator)).not.toContain('left-[calc(var(--pui-start-percentage)*1%)]');
  });

  it('uses pr-2 + pl-2/pl-8 instead of px-2 so inset=true is never defeated on brutalist menus', async () => {
    const ddRoot = document.createElement(dropdownRoot.name);
    const ddContent = document.createElement(dropdownContent.name);
    const ddGroup = document.createElement(dropdownGroup.name);
    const ddItem = document.createElement(dropdownItem.name);
    const ddLabel = document.createElement(dropdownLabel.name);
    const ddCheckbox = document.createElement(dropdownCheckboxItem.name);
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

    for (const el of [ddItem, ddLabel, ddCheckbox, cmItem, cmLabel, mbItem]) {
      expect(tokens(el)).toContain('pr-2');
      expect(tokens(el)).toContain('pl-8');
      expect(tokens(el)).not.toContain('px-2');
      expect(tokens(el)).not.toContain('pl-2');
    }

    setElementProps(ddItem, { value: 'a', inset: false });
    await flush();
    expect(tokens(ddItem)).toContain('pr-2');
    expect(tokens(ddItem)).toContain('pl-2');
    expect(tokens(ddItem)).not.toContain('pl-8');
    expect(tokens(ddItem)).not.toContain('px-2');
  });

  it('drops size-4 when brutalist-switch-root is size=sm', async () => {
    const root = document.createElement(switchRoot.name);
    const thumb = document.createElement(switchThumb.name);
    root.append(thumb);
    setElementProps(root, { size: 'default' });
    document.body.append(root);
    await flush();

    expect(tokens(thumb)).toContain('size-4');
    expect(tokens(thumb)).not.toContain('size-3');

    setElementProps(root, { size: 'sm' });
    await flush();
    expect(tokens(thumb)).toContain('size-3');
    expect(tokens(thumb)).not.toContain('size-4');
  });

  it('clears local hover/pressed states when brutalist nav-menu or autocomplete-trigger become disabled', async () => {
    const navRoot = document.createElement(navigationMenuRoot.name);
    const navTrigger = document.createElement(navigationMenuTrigger.name);
    const navContent = document.createElement(baseNavigationMenuContent.name);
    const navLink = document.createElement(navigationMenuLink.name);
    const navItem = document.createElement(navigationMenuItem.name);
    setElementProps(navRoot, { value: 'guides' });
    setElementProps(navTrigger, { value: 'docs' });
    setElementProps(navContent, { value: 'guides' });
    setElementProps(navLink, { href: '#docs' });
    setElementProps(navItem, { value: 'intro' });
    navContent.append(navLink, navItem);
    navRoot.append(navTrigger, navContent);
    document.body.append(navRoot);
    await flush();

    navTrigger.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(tokens(navTrigger)).toContain('bg-secondary-background');
    setElementProps(navTrigger, { value: 'docs', disabled: true });
    await flush();
    setElementProps(navTrigger, { value: 'docs', disabled: false });
    await flush();
    expect(tokens(navTrigger)).not.toContain('bg-secondary-background');

    const anchor = navLink.querySelector('a')!;
    expect(anchor).not.toBeNull();
    for (const [part, paintTarget] of [
      [navLink, anchor],
      [navItem, navItem],
    ] as const) {
      part.dispatchEvent(new PointerEvent('pointerenter'));
      await flush();
      expect(tokens(paintTarget)).toContain('bg-main');
      setElementProps(part, {
        ...(part === navLink ? { href: '#docs' } : { value: 'intro' }),
        disabled: true,
      });
      await flush();
      setElementProps(part, {
        ...(part === navLink ? { href: '#docs' } : { value: 'intro' }),
        disabled: false,
      });
      await flush();
      expect(tokens(paintTarget)).not.toContain('bg-main');
    }

    const acRoot = document.createElement(autocompleteRoot.name);
    const acTrigger = document.createElement(autocompleteTrigger.name);
    acRoot.append(acTrigger);
    document.body.append(acRoot);
    await flush();

    acTrigger.dispatchEvent(new PointerEvent('pointerenter'));
    acTrigger.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
    await flush();
    expect(tokens(acTrigger)).toContain('bg-main');
    expect(tokens(acTrigger)).toContain('translate-x-1');

    setElementProps(acTrigger, { disabled: true });
    await flush();
    setElementProps(acTrigger, { disabled: false });
    await flush();
    expect(tokens(acTrigger)).not.toContain('bg-main');
    expect(tokens(acTrigger)).not.toContain('translate-x-1');
  });

  it('never pairs unconditional font-sans alongside font-heading on brutalist command, tree, or date-picker parts', async () => {
    const cmdRoot = document.createElement(commandRoot.name);
    const cmdContent = document.createElement(commandContent.name);
    const cmdItemA = document.createElement(commandItem.name);
    const cmdItemB = document.createElement(commandItem.name);
    setElementProps(cmdRoot, { defaultActiveValue: 'a' });
    setElementProps(cmdItemA, { value: 'a', textValue: 'Alpha' });
    setElementProps(cmdItemB, { value: 'b', textValue: 'Beta' });
    cmdContent.append(cmdItemA, cmdItemB);
    cmdRoot.append(cmdContent);

    const tRoot = document.createElement(treeRoot.name);
    const tItemSel = document.createElement(treeItem.name);
    const tItemUnsel = document.createElement(treeItem.name);
    const tToggle = document.createElement(treeToggle.name);
    setElementProps(tRoot, { defaultValue: 'sel' });
    setElementProps(tItemSel, { nodeKey: 'sel' });
    setElementProps(tItemUnsel, { nodeKey: 'unsel' });
    tItemSel.append(tToggle);
    tRoot.append(tItemSel, tItemUnsel);

    const dpRoot = document.createElement(datePickerRoot.name);
    const dpContent = document.createElement(datePickerContent.name);
    const daySelected = document.createElement(datePickerDay.name);
    const dayToday = document.createElement(datePickerDay.name);
    const dayNormal = document.createElement(datePickerDay.name);
    setElementProps(dpRoot, {
      defaultValue: '2026-05-10',
      today: '2026-05-12',
    });
    setElementProps(daySelected, { date: '2026-05-10' });
    setElementProps(dayToday, { date: '2026-05-12' });
    setElementProps(dayNormal, { date: '2026-05-15' });
    dpContent.append(daySelected, dayToday, dayNormal);
    dpRoot.append(dpContent);

    document.body.append(cmdRoot, tRoot, dpRoot);
    await flush();

    // Command item removes font-sans when selected and keeps font-sans when unselected.
    expect(tokens(cmdItemA)).not.toContain('font-sans');
    expect(tokens(cmdItemA)).toContain('data-[selected]:font-heading');
    expect(cmdItemA.hasAttribute('data-selected')).toBe(true);
    expect(tokens(cmdItemB)).toContain('font-sans');
    expect(cmdItemB.hasAttribute('data-selected')).toBe(false);

    // The chosen Tree item is as heavy as the others: only its fill and frame change.
    expect(tItemSel.hasAttribute('data-selected')).toBe(true);
    expect(tItemUnsel.hasAttribute('data-selected')).toBe(false);
    for (const row of [tItemSel, tItemUnsel]) {
      expect(tokens(row)).toContain('font-sans');
      expect(tokens(row)).not.toContain('font-heading');
    }

    // Date-picker day drops font-sans when selected (non-middle) or today (unselected).
    expect(tokens(daySelected)).not.toContain('font-sans');
    expect(tokens(daySelected)).toContain('data-[selected]:not-[data-range-middle]:font-heading');
    expect(daySelected.hasAttribute('data-selected')).toBe(true);
    expect(tokens(dayToday)).not.toContain('font-sans');
    expect(tokens(dayToday)).toContain('data-[today]:not-[data-selected]:font-heading');
    expect(dayToday.hasAttribute('data-today')).toBe(true);
    expect(tokens(dayNormal)).toContain('font-sans');
    expect(tokens(dayNormal)).not.toContain('font-heading');
  });
});
