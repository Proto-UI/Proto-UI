import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { definePrototype } from '@proto.ui/core';
import {
  asDropdownCheckboxItem,
  asDropdownRadioGroup,
  asDropdownRadioItem,
  asDropdownSub,
  asDropdownSubContent,
  asDropdownSubTrigger,
  dropdownCheckboxItem,
  dropdownContent,
  dropdownItem,
  dropdownRadioGroup,
  dropdownRadioItem,
  dropdownRoot,
  dropdownSub,
  dropdownSubContent,
  dropdownSubTrigger,
  dropdownTrigger,
} from '../src/dropdown';
import {
  asMenubarCheckboxItem,
  asMenubarGroup,
  asMenubarLabel,
  asMenubarRadioGroup,
  asMenubarRadioItem,
  asMenubarSeparator,
  asMenubarSub,
  asMenubarSubContent,
  asMenubarSubTrigger,
  menubarCheckboxItem,
  menubarContent,
  menubarGroup,
  menubarItem,
  menubarLabel,
  menubarRadioGroup,
  menubarRadioItem,
  menubarRoot,
  menubarSeparator,
  menubarSub,
  menubarSubContent,
  menubarSubTrigger,
  menubarTrigger,
} from '../src/menubar';
import {
  asContextMenuCheckboxItem,
  asContextMenuGroup,
  asContextMenuLabel,
  asContextMenuRadioGroup,
  asContextMenuRadioItem,
  asContextMenuSeparator,
  asContextMenuSub,
  asContextMenuSubContent,
  asContextMenuSubTrigger,
  contextMenuCheckboxItem,
  contextMenuContent,
  contextMenuGroup,
  contextMenuItem,
  contextMenuLabel,
  contextMenuRadioGroup,
  contextMenuRadioItem,
  contextMenuRoot,
  contextMenuSeparator,
  contextMenuSub,
  contextMenuSubContent,
  contextMenuSubTrigger,
  contextMenuTrigger,
} from '../src/context-menu';

type PublicElement = HTMLElement & { getExposes(): Record<string, any> };

const ALL_PROTOS = [
  dropdownRoot,
  dropdownTrigger,
  dropdownContent,
  dropdownItem,
  dropdownCheckboxItem,
  dropdownRadioGroup,
  dropdownRadioItem,
  dropdownSub,
  dropdownSubTrigger,
  dropdownSubContent,
  menubarRoot,
  menubarTrigger,
  menubarContent,
  menubarItem,
  menubarGroup,
  menubarLabel,
  menubarSeparator,
  menubarCheckboxItem,
  menubarRadioGroup,
  menubarRadioItem,
  menubarSub,
  menubarSubTrigger,
  menubarSubContent,
  contextMenuRoot,
  contextMenuTrigger,
  contextMenuContent,
  contextMenuItem,
  contextMenuGroup,
  contextMenuLabel,
  contextMenuSeparator,
  contextMenuCheckboxItem,
  contextMenuRadioGroup,
  contextMenuRadioItem,
  contextMenuSub,
  contextMenuSubTrigger,
  contextMenuSubContent,
];

for (const proto of ALL_PROTOS) {
  if (!customElements.get(proto.name)) {
    AdaptToWebComponent(proto as any);
  }
}

const el = (tag: string, props?: Record<string, unknown>, text?: string): PublicElement => {
  const node = document.createElement(tag) as PublicElement;
  if (props) setElementProps(node, props);
  if (text !== undefined) node.textContent = text;
  return node;
};

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  await flush();
}

function keyDown(target: EventTarget, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

function pointerPress(target: HTMLElement): void {
  target.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      pointerType: 'mouse',
    })
  );
  target.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 0,
      pointerType: 'mouse',
    })
  );
  target.click();
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  vi.useRealTimers();
});

describe('Base Dropdown Menu extensions (CheckboxItem, RadioGroup/RadioItem, Submenu)', () => {
  it('supports uncontrolled and controlled CheckboxItem with indeterminate and default open retention', async () => {
    vi.useFakeTimers();
    const root = el('base-dropdown-root');
    const trigger = el('base-dropdown-trigger', undefined, 'View');
    const content = el('base-dropdown-content');
    const cbUncontrolled = el(
      'base-dropdown-checkbox-item',
      { value: 'status', defaultChecked: false },
      'Status Bar'
    );
    const cbMixed = el(
      'base-dropdown-checkbox-item',
      { value: 'wrap', indeterminate: true, closeOnCommit: true },
      'Word Wrap'
    );
    const cbControlled = el(
      'base-dropdown-checkbox-item',
      { value: 'grid', checked: false },
      'Grid'
    );
    content.append(cbUncontrolled, cbMixed, cbControlled);
    root.append(trigger, content);
    document.body.append(root);
    await settle();

    const changes: any[] = [];
    cbUncontrolled.addEventListener('checkedChange', (e: any) => changes.push(e.detail));
    const controlledChanges: any[] = [];
    cbControlled.addEventListener('checkedChange', (e: any) => controlledChanges.push(e.detail));

    trigger.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    expect(cbUncontrolled.getAttribute('role')).toBe('menuitemcheckbox');
    expect(cbUncontrolled.getAttribute('aria-checked')).toBe('false');
    expect(cbMixed.getAttribute('aria-checked')).toBe('mixed');

    cbUncontrolled.click();
    await settle();
    expect(cbUncontrolled.getExposes().checked.get()).toBe(true);
    expect(cbUncontrolled.getAttribute('aria-checked')).toBe('true');
    expect(root.getExposes().open.get()).toBe(true);
    expect(changes).toEqual([{ checked: true, value: 'status', reason: 'pointer' }]);

    // Controlled item emits change without mutating checked until prop updates
    cbControlled.click();
    await settle();
    expect(cbControlled.getExposes().checked.get()).toBe(false);
    expect(controlledChanges).toEqual([{ checked: true, value: 'grid', reason: 'pointer' }]);
    setElementProps(cbControlled, { checked: true });
    await settle();
    expect(cbControlled.getExposes().checked.get()).toBe(true);
    expect(cbControlled.getAttribute('aria-checked')).toBe('true');

    // closeOnCommit=true closes the parent dropdown after toggling
    cbMixed.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(false);
  });

  it('supports isolated uncontrolled and controlled RadioGroup/RadioItem', async () => {
    vi.useFakeTimers();
    const root = el('base-dropdown-root');
    const trigger = el('base-dropdown-trigger', undefined, 'Theme');
    const content = el('base-dropdown-content');
    const groupA = el('base-dropdown-radio-group', { defaultValue: 'light', a11yLabel: 'Theme' });
    const light = el('base-dropdown-radio-item', { value: 'light' }, 'Light');
    const dark = el('base-dropdown-radio-item', { value: 'dark' }, 'Dark');
    groupA.append(light, dark);

    const groupB = el('base-dropdown-radio-group', { value: 'md', a11yLabel: 'Density' });
    const sm = el('base-dropdown-radio-item', { value: 'sm' }, 'Compact');
    const md = el('base-dropdown-radio-item', { value: 'md' }, 'Default');
    groupB.append(sm, md);

    content.append(groupA, groupB);
    root.append(trigger, content);
    document.body.append(root);
    await settle();

    const changesA: any[] = [];
    const changesB: any[] = [];
    groupA.addEventListener('valueChange', (e: any) => changesA.push(e.detail));
    groupB.addEventListener('valueChange', (e: any) => changesB.push(e.detail));

    trigger.click();
    await settle();
    expect(groupA.getAttribute('role')).toBe('group');
    expect(light.getAttribute('role')).toBe('menuitemradio');
    expect(light.getAttribute('aria-checked')).toBe('true');
    expect(dark.getAttribute('aria-checked')).toBe('false');
    expect(md.getAttribute('aria-checked')).toBe('true');

    dark.click();
    await settle();
    expect(groupA.getExposes().value.get()).toBe('dark');
    expect(dark.getAttribute('aria-checked')).toBe('true');
    expect(light.getAttribute('aria-checked')).toBe('false');
    expect(md.getAttribute('aria-checked')).toBe('true');
    expect(root.getExposes().open.get()).toBe(true);
    expect(changesA).toEqual([{ value: 'dark', reason: 'pointer' }]);

    // Controlled group emits without mutating until owner updates value
    sm.click();
    await settle();
    expect(groupB.getExposes().value.get()).toBe('md');
    expect(sm.getAttribute('aria-checked')).toBe('false');
    expect(changesB).toEqual([{ value: 'sm', reason: 'pointer' }]);
    setElementProps(groupB, { value: 'sm' });
    await settle();
    expect(sm.getAttribute('aria-checked')).toBe('true');
    expect(md.getAttribute('aria-checked')).toBe('false');
  });

  it('supports nested Submenus, keyboard ArrowRight/ArrowLeft/Escape, sibling exclusion, portaled inside clicks, and parent-close cascade', async () => {
    vi.useFakeTimers();
    const root = el('base-dropdown-root');
    const trigger = el('base-dropdown-trigger', undefined, 'Share');
    const content = el('base-dropdown-content');

    const subA = el('base-dropdown-sub');
    const subATrigger = el('base-dropdown-sub-trigger', { value: 'export' }, 'Export');
    const subAContent = el('base-dropdown-sub-content');
    const subACheckbox = el(
      'base-dropdown-checkbox-item',
      { value: 'embed-fonts', defaultChecked: false },
      'Embed Fonts'
    );
    const nestedSub = el('base-dropdown-sub');
    const nestedTrigger = el('base-dropdown-sub-trigger', { value: 'more' }, 'More Formats');
    const nestedContent = el('base-dropdown-sub-content');
    const nestedItem = el('base-dropdown-item', { value: 'svg' }, 'SVG');
    nestedContent.append(nestedItem);
    nestedSub.append(nestedTrigger, nestedContent);
    subAContent.append(subACheckbox, nestedSub);
    subA.append(subATrigger, subAContent);

    const subB = el('base-dropdown-sub');
    const subBTrigger = el('base-dropdown-sub-trigger', { value: 'print' }, 'Print');
    const subBContent = el('base-dropdown-sub-content');
    const subBItem = el('base-dropdown-item', { value: 'pdf' }, 'PDF');
    subBContent.append(subBItem);
    subB.append(subBTrigger, subBContent);

    content.append(subA, subB);
    root.append(trigger, content);
    document.body.append(root);
    await settle();

    trigger.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    expect(subATrigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(subATrigger.getAttribute('aria-expanded')).toBe('false');
    expect(subATrigger.getAttribute('aria-controls')).toBeTruthy();

    // ArrowRight opens SubA and focuses first item inside SubAContent
    subATrigger.getExposes().focusSelf({ reason: 'keyboard' });
    await settle();
    keyDown(subATrigger, 'ArrowRight');
    await settle();
    expect(subA.getExposes().open.get()).toBe(true);
    expect(subATrigger.getAttribute('aria-expanded')).toBe('true');
    expect(subAContent.id).toBeTruthy();
    expect(subATrigger.getAttribute('aria-controls')).toBe(subAContent.id);
    expect(subAContent.getAttribute('role')).toBe('menu');
    expect(document.activeElement).toBe(subACheckbox);

    // Pointer press inside portaled SubContent must NOT trigger parent outside.press dismissal
    pointerPress(subACheckbox);
    await settle();
    expect(subACheckbox.getExposes().checked.get()).toBe(true);
    expect(subA.getExposes().open.get()).toBe(true);
    expect(root.getExposes().open.get()).toBe(true);

    // Open 2-level nested Submenu via ArrowRight on nestedTrigger
    nestedTrigger.getExposes().focusSelf({ reason: 'keyboard' });
    await settle();
    keyDown(nestedTrigger, 'ArrowRight');
    await settle();
    expect(nestedSub.getExposes().open.get()).toBe(true);
    expect(document.activeElement).toBe(nestedItem);

    // ArrowLeft closes ONLY level-2 nestedSub and restores focus to nestedTrigger
    keyDown(nestedItem, 'ArrowLeft');
    await settle();
    expect(nestedSub.getExposes().open.get()).toBe(false);
    expect(subA.getExposes().open.get()).toBe(true);
    expect(document.activeElement).toBe(nestedTrigger);

    // Escape closes ONLY subA and restores focus to subATrigger (parent stays open)
    keyDown(nestedTrigger, 'Escape');
    await settle();
    expect(subA.getExposes().open.get()).toBe(false);
    expect(root.getExposes().open.get()).toBe(true);
    expect(document.activeElement).toBe(subATrigger);

    // Sibling mutual exclusion: opening subA then hovering subB closes subA
    subATrigger.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    await settle();
    expect(subA.getExposes().open.get()).toBe(true);
    subBTrigger.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    await settle();
    expect(subB.getExposes().open.get()).toBe(true);
    expect(subA.getExposes().open.get()).toBe(false);

    // Parent close cascades closed to open Submenu
    root.getExposes().close('test');
    await settle();
    expect(root.getExposes().open.get()).toBe(false);
    expect(subB.getExposes().open.get()).toBe(false);
  });

  it('respects controlled Sub ownership', async () => {
    vi.useFakeTimers();
    const root = el('base-dropdown-root', { defaultOpen: true });
    const trigger = el('base-dropdown-trigger', undefined, 'Menu');
    const content = el('base-dropdown-content');
    const sub = el('base-dropdown-sub', { open: false });
    const subTrigger = el('base-dropdown-sub-trigger', { value: 'more' }, 'More');
    const subContent = el('base-dropdown-sub-content');
    subContent.append(el('base-dropdown-item', { value: 'x' }, 'X'));
    sub.append(subTrigger, subContent);
    content.append(sub);
    root.append(trigger, content);
    document.body.append(root);
    await settle();

    const events: any[] = [];
    sub.addEventListener('openChange', (e: any) => events.push(e.detail));
    subTrigger.click();
    await settle();
    expect(sub.getExposes().open.get()).toBe(false);
    expect(events).toEqual([{ open: true, reason: 'trigger', focusReason: 'pointer' }]);

    setElementProps(sub, { open: true });
    await settle();
    expect(sub.getExposes().open.get()).toBe(true);
    expect(subContent.getExposes().open.get()).toBe(true);
  });

  it('closes the root and its open Submenu on one genuine outside press', async () => {
    vi.useFakeTimers();
    const root = el('base-dropdown-root');
    const trigger = el('base-dropdown-trigger', undefined, 'Share');
    const content = el('base-dropdown-content');
    const sub = el('base-dropdown-sub');
    const subTrigger = el('base-dropdown-sub-trigger', { value: 'export' }, 'Export');
    const subContent = el('base-dropdown-sub-content');
    subContent.append(el('base-dropdown-item', { value: 'svg' }, 'SVG'));
    sub.append(subTrigger, subContent);
    content.append(sub);
    root.append(trigger, content);
    document.body.append(root);
    await settle();

    trigger.click();
    await settle();
    subTrigger.getExposes().focusSelf({ reason: 'keyboard' });
    await settle();
    keyDown(subTrigger, 'ArrowRight');
    await settle();
    expect(sub.getExposes().open.get()).toBe(true);
    expect(root.getExposes().open.get()).toBe(true);

    // T-BASE-DROPDOWN-EXTENSIONS-0001-CASE-SUBMENU: an open Submenu must not
    // own outside-press arbitration. The root dismisses and cascades closed.
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await settle();
    expect(root.getExposes().open.get()).toBe(false);
    expect(sub.getExposes().open.get()).toBe(false);
  });
});

describe('Base Menubar extensions (Grouping, CheckboxItem, RadioGroup/RadioItem, Submenu)', () => {
  it('supports Group/Label/Separator (with duplicate-label fail-closed), Checkbox/Radio, and ArrowRight/ArrowLeft arbitration vs panel switching', async () => {
    vi.useFakeTimers();
    const root = el('base-menubar-root', { a11yLabel: 'App' });
    const fileTrigger = el('base-menubar-trigger', { value: 'file' }, 'File');
    const editTrigger = el('base-menubar-trigger', { value: 'edit' }, 'Edit');

    const fileContent = el('base-menubar-content', { value: 'file' });
    const group = el('base-menubar-group');
    const label = el('base-menubar-label', undefined, 'Document');
    const cb = el(
      'base-menubar-checkbox-item',
      { value: 'autosave', defaultChecked: true },
      'Auto Save'
    );
    group.append(label, cb);
    const sep = el('base-menubar-separator');

    const dupGroup = el('base-menubar-group');
    dupGroup.append(
      el('base-menubar-label', undefined, 'First'),
      el('base-menubar-label', undefined, 'Second')
    );

    const radioGroup = el('base-menubar-radio-group', {
      defaultValue: 'utf8',
      a11yLabel: 'Encoding',
    });
    const utf8 = el('base-menubar-radio-item', { value: 'utf8' }, 'UTF-8');
    const ascii = el('base-menubar-radio-item', { value: 'ascii' }, 'ASCII');
    radioGroup.append(utf8, ascii);

    const sub = el('base-menubar-sub');
    const subTrigger = el('base-menubar-sub-trigger', { value: 'recent' }, 'Open Recent');
    const subContent = el('base-menubar-sub-content');
    const recentOne = el('base-menubar-item', { value: 'doc-1' }, 'Doc 1');
    subContent.append(recentOne);
    sub.append(subTrigger, subContent);

    fileContent.append(group, sep, dupGroup, radioGroup, sub);

    const editContent = el('base-menubar-content', { value: 'edit' });
    editContent.append(el('base-menubar-item', { value: 'undo' }, 'Undo'));

    root.append(fileTrigger, editTrigger, fileContent, editContent);
    document.body.append(root);
    await settle();

    fileTrigger.click();
    await settle();
    expect(root.getExposes().value.get()).toBe('file');
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-labelledby')).toBe(label.id);
    expect(sep.getAttribute('role')).toBe('separator');
    expect(sep.getAttribute('aria-orientation')).toBe('horizontal');
    expect(dupGroup.getAttribute('aria-labelledby')).toBeNull();

    // Checkbox & Radio keep Menubar panel open by default
    cb.click();
    await settle();
    expect(cb.getAttribute('aria-checked')).toBe('false');
    expect(root.getExposes().value.get()).toBe('file');

    ascii.click();
    await settle();
    expect(radioGroup.getExposes().value.get()).toBe('ascii');
    expect(ascii.getAttribute('aria-checked')).toBe('true');
    expect(utf8.getAttribute('aria-checked')).toBe('false');
    expect(root.getExposes().value.get()).toBe('file');

    // ArrowRight on SubTrigger opens submenu instead of switching to Edit panel!
    subTrigger.getExposes().focusSelf({ reason: 'keyboard' });
    await settle();
    keyDown(subTrigger, 'ArrowRight');
    await settle();
    expect(root.getExposes().value.get()).toBe('file');
    expect(sub.getExposes().open.get()).toBe(true);
    expect(document.activeElement).toBe(recentOne);

    // ArrowLeft inside SubContent closes ONLY submenu and returns focus to SubTrigger (does NOT switch panel!)
    keyDown(recentOne, 'ArrowLeft');
    await settle();
    expect(root.getExposes().value.get()).toBe('file');
    expect(sub.getExposes().open.get()).toBe(false);
    expect(document.activeElement).toBe(subTrigger);

    // ArrowRight on a non-SubTrigger item switches to the adjacent Edit panel!
    cb.getExposes().focusSelf({ reason: 'keyboard' });
    await settle();
    keyDown(cb, 'ArrowRight');
    await settle();
    expect(root.getExposes().value.get()).toBe('edit');
  });
});

describe('Base Context Menu extensions (Grouping, CheckboxItem, RadioGroup/RadioItem, Submenu)', () => {
  it('supports Group/Label/Separator, CheckboxItem, RadioGroup/RadioItem, and Submenu with parent-close cascade', async () => {
    vi.useFakeTimers();
    const root = el('base-context-menu-root');
    const trigger = el('base-context-menu-trigger', undefined, 'Canvas');
    const content = el('base-context-menu-content');

    const group = el('base-context-menu-group');
    const label = el('base-context-menu-label', undefined, 'Layers');
    const cb = el(
      'base-context-menu-checkbox-item',
      { value: 'rulers', defaultChecked: false },
      'Show Rulers'
    );
    group.append(label, cb);
    const sep = el('base-context-menu-separator');

    const radioGroup = el('base-context-menu-radio-group', {
      defaultValue: 'px',
      a11yLabel: 'Units',
    });
    const px = el('base-context-menu-radio-item', { value: 'px' }, 'Pixels');
    const rem = el('base-context-menu-radio-item', { value: 'rem' }, 'REM');
    radioGroup.append(px, rem);

    const sub = el('base-context-menu-sub');
    const subTrigger = el('base-context-menu-sub-trigger', { value: 'arrange' }, 'Arrange');
    const subContent = el('base-context-menu-sub-content');
    const front = el('base-context-menu-item', { value: 'front' }, 'Bring to Front');
    subContent.append(front);
    sub.append(subTrigger, subContent);

    content.append(group, sep, radioGroup, sub);
    root.append(trigger, content);
    document.body.append(root);
    await settle();

    root.getExposes().openContextMenu('test');
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-labelledby')).toBe(label.id);
    expect(sep.getAttribute('role')).toBe('separator');

    cb.click();
    await settle();
    expect(cb.getAttribute('aria-checked')).toBe('true');
    expect(root.getExposes().open.get()).toBe(true);

    rem.click();
    await settle();
    expect(radioGroup.getExposes().value.get()).toBe('rem');
    expect(rem.getAttribute('aria-checked')).toBe('true');
    expect(root.getExposes().open.get()).toBe(true);

    subTrigger.getExposes().focusSelf({ reason: 'keyboard' });
    await settle();
    keyDown(subTrigger, 'ArrowRight');
    await settle();
    expect(sub.getExposes().open.get()).toBe(true);
    expect(document.activeElement).toBe(front);

    // Selecting a regular item inside SubContent closes both SubContent and ContextMenu
    front.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(false);
    expect(sub.getExposes().open.get()).toBe(false);
  });

  it('supports equivalent as* hooks across Dropdown, Menubar, and Context Menu', async () => {
    vi.useFakeTimers();
    const customDropdownCb = definePrototype({
      name: 'test-hook-dropdown-cb',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        asDropdownCheckboxItem();
      },
    });
    const customMenubarGroup = definePrototype({
      name: 'test-hook-menubar-group',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        asMenubarGroup();
      },
    });
    const customContextSub = definePrototype({
      name: 'test-hook-context-sub',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        asContextMenuSub();
      },
    });
    const customContextSubTrigger = definePrototype({
      name: 'test-hook-context-sub-trigger',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        asContextMenuSubTrigger();
      },
    });
    const customContextSubContent = definePrototype({
      name: 'test-hook-context-sub-content',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        asContextMenuSubContent();
      },
    });

    for (const p of [
      customDropdownCb,
      customMenubarGroup,
      customContextSub,
      customContextSubTrigger,
      customContextSubContent,
    ]) {
      if (!customElements.get(p.name)) AdaptToWebComponent(p as any);
    }

    const dRoot = el('base-dropdown-root', { defaultOpen: true });
    const dContent = el('base-dropdown-content');
    const dCb = el('test-hook-dropdown-cb', { value: 'a' }, 'Hooked');
    dContent.append(dCb);
    dRoot.append(el('base-dropdown-trigger', undefined, 'Open'), dContent);

    const mRoot = el('base-menubar-root', { defaultValue: 'm' });
    const mContent = el('base-menubar-content', { value: 'm' });
    const mGroup = el('test-hook-menubar-group', { a11yLabel: 'Hooked Group' });
    mContent.append(mGroup);
    mRoot.append(el('base-menubar-trigger', { value: 'm' }, 'M'), mContent);

    const cRoot = el('base-context-menu-root', { defaultOpen: true });
    const cContent = el('base-context-menu-content');
    const cSub = el('test-hook-context-sub');
    const cSubTrigger = el('test-hook-context-sub-trigger', { value: 's' }, 'Sub');
    const cSubContent = el('test-hook-context-sub-content');
    cSubContent.append(el('base-context-menu-item', { value: 'leaf' }, 'Leaf'));
    cSub.append(cSubTrigger, cSubContent);
    cContent.append(cSub);
    cRoot.append(el('base-context-menu-trigger', undefined, 'Area'), cContent);

    document.body.append(dRoot, mRoot, cRoot);
    await settle();

    expect(dCb.getAttribute('role')).toBe('menuitemcheckbox');
    dCb.click();
    await settle();
    expect(dCb.getExposes().checked.get()).toBe(true);

    expect(mGroup.getAttribute('role')).toBe('group');
    expect(mGroup.getAttribute('aria-label')).toBe('Hooked Group');

    cSubTrigger.click();
    await settle();
    expect(cSub.getExposes().open.get()).toBe(true);

    // Keep unused hook imports referenced to verify export bindings
    void [
      asDropdownRadioGroup,
      asDropdownRadioItem,
      asDropdownSub,
      asDropdownSubTrigger,
      asDropdownSubContent,
      asMenubarLabel,
      asMenubarSeparator,
      asMenubarCheckboxItem,
      asMenubarRadioGroup,
      asMenubarRadioItem,
      asMenubarSub,
      asMenubarSubTrigger,
      asMenubarSubContent,
      asContextMenuGroup,
      asContextMenuLabel,
      asContextMenuSeparator,
      asContextMenuCheckboxItem,
      asContextMenuRadioGroup,
      asContextMenuRadioItem,
    ];
  });

  it.each([0, 100])(
    'focuses the first item on immediate keyboard reopen after outside-press close (leaveDuration=%ims, #2224)',
    async (leaveDuration) => {
      vi.useFakeTimers();
      const root = el('base-dropdown-root');
      const trigger = el('base-dropdown-trigger', undefined, 'Share');
      const content = el('base-dropdown-content', { leaveDuration });

      const firstSub = el('base-dropdown-sub');
      const firstSubTrigger = el('base-dropdown-sub-trigger', { value: 'export' }, 'Export');
      const firstSubContent = el('base-dropdown-sub-content', { leaveDuration });
      firstSubContent.append(el('base-dropdown-item', { value: 'pdf' }, 'PDF'));
      firstSub.append(firstSubTrigger, firstSubContent);

      const secondSub = el('base-dropdown-sub');
      const secondSubTrigger = el('base-dropdown-sub-trigger', { value: 'print' }, 'Print');
      const secondSubContent = el('base-dropdown-sub-content', { leaveDuration });
      secondSubContent.append(el('base-dropdown-item', { value: 'printer' }, 'Printer'));
      secondSub.append(secondSubTrigger, secondSubContent);

      const thirdSub = el('base-dropdown-sub');
      const thirdSubTrigger = el('base-dropdown-sub-trigger', { value: 'third' }, 'Third');
      const thirdSubContent = el('base-dropdown-sub-content', { leaveDuration });
      thirdSubContent.append(el('base-dropdown-item', { value: 'leaf' }, 'Leaf'));
      thirdSub.append(thirdSubTrigger, thirdSubContent);

      content.append(firstSub, secondSub, thirdSub);
      root.append(trigger, content);
      const outside = document.createElement('div');
      document.body.append(root, outside);
      await settle();

      // Open dropdown, hover third SubTrigger so its Submenu opens, then press outside.
      trigger.click();
      await settle();
      expect(root.getExposes().open.get()).toBe(true);

      thirdSubTrigger.dispatchEvent(
        new PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse' })
      );
      await settle();
      expect(thirdSub.getExposes().open.get()).toBe(true);

      outside.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          pointerType: 'mouse',
        })
      );
      expect(root.getExposes().open.get()).toBe(false);
      expect(thirdSub.getExposes().open.get()).toBe(false);

      // Reopen immediately while content is still in its leaving phase (before leaveDuration elapses).
      if (leaveDuration > 0) await vi.advanceTimersByTimeAsync(20);
      trigger.focus();
      keyDown(trigger, 'ArrowDown');
      expect(root.getExposes().open.get()).toBe(true);
      expect(document.activeElement).toBe(firstSubTrigger);

      // A follow-up ArrowDown advances normally to index 1.
      keyDown(firstSubTrigger, 'ArrowDown');
      expect(document.activeElement).toBe(secondSubTrigger);

      // Pressing ArrowUp from the trigger while already open lands on the last item (not N - 2).
      trigger.focus();
      keyDown(trigger, 'ArrowUp');
      expect(document.activeElement).toBe(thirdSubTrigger);

      // Pressing ArrowDown from the trigger while already open lands on the first item (not index 1).
      trigger.focus();
      keyDown(trigger, 'ArrowDown');
      expect(document.activeElement).toBe(firstSubTrigger);
    }
  );

  it('focuses the first item when pressing ArrowDown on an already-open Menubar trigger', async () => {
    vi.useFakeTimers();
    const root = el('base-menubar-root');
    const fileTrigger = el('base-menubar-trigger', { value: 'file' }, 'File');
    const fileContent = el('base-menubar-content', { value: 'file' });
    const recent = el('base-menubar-item', { value: 'recent' }, 'Open Recent');
    const share = el('base-menubar-item', { value: 'share' }, 'Share');
    fileContent.append(recent, share);

    const editTrigger = el('base-menubar-trigger', { value: 'edit' }, 'Edit');
    const editContent = el('base-menubar-content', { value: 'edit' });
    editContent.append(el('base-menubar-item', { value: 'undo' }, 'Undo'));

    root.append(fileTrigger, fileContent, editTrigger, editContent);
    document.body.append(root);
    await settle();

    // Open Edit, then ArrowLeft to File (File is open with fileTrigger focused).
    editTrigger.click();
    await settle();
    editTrigger.focus();
    keyDown(editTrigger, 'ArrowLeft');
    await settle();
    expect(document.activeElement).toBe(fileTrigger);
    expect(fileTrigger.getAttribute('aria-expanded')).toBe('true');

    // ArrowDown enters the first item (Open Recent), not index 1 (Share).
    keyDown(fileTrigger, 'ArrowDown');
    expect(document.activeElement).toBe(recent);
  });
});
