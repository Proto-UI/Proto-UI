import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
import type { PropsBaseType } from '@proto.ui/types';
import * as autocomplete from '../src/autocomplete';
import * as combobox from '../src/combobox';
import * as command from '../src/command';
import * as contextMenu from '../src/context-menu';
import * as dropdown from '../src/dropdown';
import * as menubar from '../src/menubar';

for (const prototype of [
  autocomplete.autocompleteRoot,
  autocomplete.autocompleteTextarea,
  autocomplete.autocompleteContent,
  autocomplete.autocompleteGroup,
  autocomplete.autocompleteLabel,
  autocomplete.autocompleteSeparator,
  autocomplete.autocompleteItem,
  combobox.comboboxRoot,
  combobox.comboboxChips,
  combobox.comboboxChip,
  combobox.comboboxChipRemove,
  combobox.comboboxInput,
  combobox.comboboxContent,
  combobox.comboboxGroup,
  combobox.comboboxLabel,
  combobox.comboboxSeparator,
  combobox.comboboxItem,
  command.commandRoot,
  command.commandInput,
  command.commandContent,
  command.commandGroup,
  command.commandLabel,
  command.commandSeparator,
  command.commandItem,
  dropdown.dropdownRoot,
  dropdown.dropdownTrigger,
  dropdown.dropdownContent,
  dropdown.dropdownCheckboxItem,
  dropdown.dropdownRadioGroup,
  dropdown.dropdownRadioItem,
  dropdown.dropdownSub,
  dropdown.dropdownSubTrigger,
  dropdown.dropdownSubContent,
  dropdown.dropdownItem,
  menubar.menubarRoot,
  menubar.menubarTrigger,
  menubar.menubarContent,
  menubar.menubarGroup,
  menubar.menubarLabel,
  menubar.menubarSeparator,
  menubar.menubarCheckboxItem,
  menubar.menubarRadioGroup,
  menubar.menubarRadioItem,
  menubar.menubarSub,
  menubar.menubarSubTrigger,
  menubar.menubarSubContent,
  menubar.menubarItem,
  contextMenu.contextMenuRoot,
  contextMenu.contextMenuTrigger,
  contextMenu.contextMenuContent,
  contextMenu.contextMenuGroup,
  contextMenu.contextMenuLabel,
  contextMenu.contextMenuSeparator,
  contextMenu.contextMenuCheckboxItem,
  contextMenu.contextMenuRadioGroup,
  contextMenu.contextMenuRadioItem,
  contextMenu.contextMenuSub,
  contextMenu.contextMenuSubTrigger,
  contextMenu.contextMenuSubContent,
  contextMenu.contextMenuItem,
]) {
  const registration = prototype as unknown as Prototype<PropsBaseType, unknown>;
  if (!customElements.get(prototype.name)) AdaptToWebComponent(registration);
}

function createEl(tag: string, props?: Record<string, unknown>, text?: string) {
  const el = document.createElement(tag) as HTMLElement;
  if (props) setElementProps(el, props);
  if (text !== undefined) el.textContent = text;
  return el;
}

function tokens(el: HTMLElement) {
  return (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(async () => {
  document.body.innerHTML = '';
  await flush();
  vi.restoreAllMocks();
});

describe('Brutalist search & menu extension projections', () => {
  it('mounts autocomplete textarea and grouping with Brutalist tokens', async () => {
    const root = createEl('brutalist-autocomplete-root', { defaultOpen: true });
    const textarea = createEl('brutalist-autocomplete-textarea', { placeholder: 'Write mention' });
    const content = createEl('brutalist-autocomplete-content');
    const group = createEl('brutalist-autocomplete-group');
    const label = createEl('brutalist-autocomplete-label', undefined, 'People');
    const sep = createEl('brutalist-autocomplete-separator');
    const item = createEl('brutalist-autocomplete-item', { value: 'ada' }, 'Ada');
    group.append(label, item);
    content.append(group, sep);
    root.append(textarea, content);
    document.body.append(root);
    await flush();

    const nativeTextarea = textarea.querySelector('textarea');
    expect(nativeTextarea).not.toBeNull();
    expect(tokens(nativeTextarea!)).toContain('border-2');
    expect(tokens(nativeTextarea!)).toContain('resize-y');
    expect(tokens(label)).toContain('uppercase');
    expect(tokens(sep)).toContain('h-0.5');
    expect(group.getAttribute('role')).toBe('group');
  });

  it('mounts combobox multi-value chips and grouping with Brutalist tokens and removal semantics', async () => {
    const removed: string[] = [];
    const root = createEl('brutalist-combobox-root', {
      multiple: true,
      defaultValues: ['ts', 'rust'],
      defaultOpen: true,
    });
    root.addEventListener('valuesChange', (event) => {
      if (event instanceof CustomEvent) removed.push((event.detail.values as string[]).join(','));
    });
    const chips = createEl('brutalist-combobox-chips');
    const chip = createEl('brutalist-combobox-chip', { value: 'ts' }, 'TypeScript');
    const chipRemove = createEl('brutalist-combobox-chip-remove', undefined, 'x');
    chip.append(chipRemove);
    chips.append(chip);
    const input = createEl('brutalist-combobox-input');
    const content = createEl('brutalist-combobox-content');
    const group = createEl('brutalist-combobox-group');
    const label = createEl('brutalist-combobox-label', undefined, 'Languages');
    const sep = createEl('brutalist-combobox-separator');
    const item = createEl('brutalist-combobox-item', { value: 'ts' }, 'TypeScript');
    group.append(label, item);
    content.append(group, sep);
    root.append(chips, input, content);
    document.body.append(root);
    await flush();

    expect(tokens(chips)).toContain('border-2');
    expect(tokens(chip)).toContain('bg-main');
    expect(tokens(chipRemove)).toContain('border');
    chipRemove.click();
    await flush();
    expect(removed).toContain('rust');
  });

  it('mounts command grouping parts with Brutalist tokens', async () => {
    const root = createEl('brutalist-command-root');
    const input = createEl('brutalist-command-input');
    const content = createEl('brutalist-command-content');
    const group = createEl('brutalist-command-group');
    const label = createEl('brutalist-command-label', undefined, 'Actions');
    const sep = createEl('brutalist-command-separator');
    const item = createEl('brutalist-command-item', { value: 'open' }, 'Open');
    group.append(label, item);
    content.append(group, sep);
    root.append(input, content);
    document.body.append(root);
    await flush();

    expect(group.getAttribute('role')).toBe('group');
    expect(tokens(label)).toContain('font-bold');
    expect(tokens(sep)).toContain('h-0.5');
  });

  it('mounts dropdown, menubar, and context-menu checkbox/radio/submenu parts with Base ARIA and Brutalist tokens', async () => {
    const dropdownRoot = createEl('brutalist-dropdown-root', { defaultOpen: true });
    const dropdownTrigger = createEl('brutalist-dropdown-trigger', undefined, 'Menu');
    const dropdownContent = createEl('brutalist-dropdown-content');
    const cb = createEl('brutalist-dropdown-checkbox-item', { defaultChecked: true }, 'Grid');
    const rg = createEl('brutalist-dropdown-radio-group', { defaultValue: 'sm' });
    const ri = createEl('brutalist-dropdown-radio-item', { value: 'sm' }, 'Small');
    const sub = createEl('brutalist-dropdown-sub', { defaultOpen: true });
    const subTrigger = createEl('brutalist-dropdown-sub-trigger', undefined, 'More');
    const subContent = createEl('brutalist-dropdown-sub-content');
    const subItem = createEl('brutalist-dropdown-item', undefined, 'Deep');
    rg.append(ri);
    subContent.append(subItem);
    sub.append(subTrigger, subContent);
    dropdownContent.append(cb, rg, sub);
    dropdownRoot.append(dropdownTrigger, dropdownContent);

    const menubarRoot = createEl('brutalist-menubar-root', { defaultValue: 'file' });
    const menubarTrigger = createEl('brutalist-menubar-trigger', { value: 'file' }, 'File');
    const menubarContent = createEl('brutalist-menubar-content', { value: 'file' });
    const menubarGroup = createEl('brutalist-menubar-group');
    const menubarLabel = createEl('brutalist-menubar-label', undefined, 'Export');
    const menubarSep = createEl('brutalist-menubar-separator');
    const menubarCb = createEl(
      'brutalist-menubar-checkbox-item',
      { defaultChecked: false },
      'Wrap'
    );
    const menubarSub = createEl('brutalist-menubar-sub');
    const menubarSubTrigger = createEl('brutalist-menubar-sub-trigger', undefined, 'Share');
    const menubarSubContent = createEl('brutalist-menubar-sub-content');
    menubarSub.append(menubarSubTrigger, menubarSubContent);
    menubarGroup.append(menubarLabel, menubarCb, menubarSub);
    menubarContent.append(menubarGroup, menubarSep);
    menubarRoot.append(menubarTrigger, menubarContent);

    const ctxRoot = createEl('brutalist-context-menu-root', { defaultOpen: true });
    const ctxTrigger = createEl('brutalist-context-menu-trigger', undefined, 'Canvas');
    const ctxContent = createEl('brutalist-context-menu-content');
    const ctxGroup = createEl('brutalist-context-menu-group');
    const ctxLabel = createEl('brutalist-context-menu-label', undefined, 'View');
    const ctxRg = createEl('brutalist-context-menu-radio-group', { defaultValue: 'a' });
    const ctxRi = createEl('brutalist-context-menu-radio-item', { value: 'a' }, 'Alpha');
    ctxRg.append(ctxRi);
    ctxGroup.append(ctxLabel, ctxRg);
    ctxContent.append(ctxGroup);
    ctxRoot.append(ctxTrigger, ctxContent);

    document.body.append(dropdownRoot, menubarRoot, ctxRoot);
    await flush();

    expect(cb.getAttribute('role')).toBe('menuitemcheckbox');
    expect(cb.getAttribute('aria-checked')).toBe('true');
    expect(tokens(cb)).toContain('rounded-base');
    expect(ri.getAttribute('role')).toBe('menuitemradio');
    expect(ri.getAttribute('aria-checked')).toBe('true');
    expect(tokens(ri)).toContain('data-[checked]:font-bold');
    expect(ri.hasAttribute('data-checked')).toBe(true);
    setElementProps(rg, { value: 'lg' });
    await flush();
    expect(ri.getAttribute('aria-checked')).toBe('false');
    expect(ri.hasAttribute('data-checked')).toBe(false);
    setElementProps(rg, { value: 'sm' });
    await flush();
    expect(ri.hasAttribute('data-checked')).toBe(true);
    expect(subTrigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(tokens(subContent)).toContain('border-2');

    expect(menubarCb.getAttribute('role')).toBe('menuitemcheckbox');
    expect(tokens(menubarLabel)).toContain('font-heading');
    expect(tokens(menubarSep)).toContain('h-0.5');

    expect(ctxRi.getAttribute('role')).toBe('menuitemradio');
    expect(ctxRi.getAttribute('aria-checked')).toBe('true');
    expect(tokens(ctxLabel)).toContain('font-heading');
  });

  it('omits animate-in on context-menu content under reducedMotion reduce and includes it under no-preference', async () => {
    const mockReducedMotion = (mode: 'reduce' | 'no-preference') =>
      vi.spyOn(window, 'matchMedia').mockImplementation(
        (query) =>
          ({
            matches: query === `(prefers-reduced-motion: ${mode})`,
            media: query,
            addEventListener() {},
            removeEventListener() {},
            addListener() {},
            removeListener() {},
            onchange: null,
            dispatchEvent: () => true,
          }) as MediaQueryList
      );

    let spy = mockReducedMotion('reduce');
    const reducedRoot = createEl('brutalist-context-menu-root', { defaultOpen: true });
    const reducedTrigger = createEl('brutalist-context-menu-trigger', undefined, 'Canvas');
    const reducedContent = createEl('brutalist-context-menu-content', { side: 'bottom' });
    reducedRoot.append(reducedTrigger, reducedContent);
    document.body.append(reducedRoot);
    await flush();

    expect(tokens(reducedContent)).not.toContain('animate-in');
    expect(tokens(reducedContent)).not.toContain('slide-in-from-top-2');

    reducedRoot.remove();
    await flush();
    spy.mockRestore();

    spy = mockReducedMotion('no-preference');
    const animatedRoot = createEl('brutalist-context-menu-root', { defaultOpen: true });
    const animatedTrigger = createEl('brutalist-context-menu-trigger', undefined, 'Canvas');
    const animatedContent = createEl('brutalist-context-menu-content', { side: 'bottom' });
    animatedRoot.append(animatedTrigger, animatedContent);
    document.body.append(animatedRoot);
    await flush();

    expect(tokens(animatedContent)).toContain('animate-in');
    expect(tokens(animatedContent)).toContain('slide-in-from-top-2');
    spy.mockRestore();
  });
});
