import { expect } from 'vitest';

export interface MenuExtensionNode {
  part: string;
  name: string;
  props?: Record<string, unknown>;
  children?: Array<MenuExtensionNode | string>;
}

export interface MenuExtensionDriver {
  render(tree: MenuExtensionNode): Promise<void>;
  event(action: () => void): Promise<void>;
  expose(name: string): Record<string, any>;
}

const byName = (name: string) => document.querySelector(`.test-me-${name}`) as HTMLElement | null;

const keyDown = (target: EventTarget, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

export async function checkMenuExtensions(driver: MenuExtensionDriver): Promise<void> {
  // 1. Dropdown Menu: CheckboxItem, RadioGroup/RadioItem, Submenu
  await driver.render({
    part: 'dropdownRoot',
    name: 'd-root',
    children: [
      { part: 'dropdownTrigger', name: 'd-trigger', children: ['Actions'] },
      {
        part: 'dropdownContent',
        name: 'd-content',
        children: [
          {
            part: 'dropdownCheckboxItem',
            name: 'd-cb',
            props: { value: 'grid', defaultChecked: false },
            children: ['Show Grid'],
          },
          {
            part: 'dropdownRadioGroup',
            name: 'd-rg',
            props: { defaultValue: 'a', a11yLabel: 'Mode' },
            children: [
              { part: 'dropdownRadioItem', name: 'd-r-a', props: { value: 'a' }, children: ['A'] },
              { part: 'dropdownRadioItem', name: 'd-r-b', props: { value: 'b' }, children: ['B'] },
            ],
          },
          {
            part: 'dropdownSub',
            name: 'd-sub',
            children: [
              {
                part: 'dropdownSubTrigger',
                name: 'd-sub-trigger',
                props: { value: 'export' },
                children: ['Export'],
              },
              {
                part: 'dropdownSubContent',
                name: 'd-sub-content',
                children: [
                  {
                    part: 'dropdownItem',
                    name: 'd-sub-item',
                    props: { value: 'png' },
                    children: ['PNG'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  await driver.event(() => byName('d-trigger')!.click());
  expect(driver.expose('d-root').open.get()).toBe(true);
  expect(byName('d-cb')!.getAttribute('role')).toBe('menuitemcheckbox');
  expect(byName('d-cb')!.getAttribute('aria-checked')).toBe('false');

  await driver.event(() => byName('d-cb')!.click());
  expect(driver.expose('d-cb').checked.get()).toBe(true);
  expect(byName('d-cb')!.getAttribute('aria-checked')).toBe('true');
  expect(driver.expose('d-root').open.get()).toBe(true);

  await driver.event(() => byName('d-r-b')!.click());
  expect(driver.expose('d-rg').value.get()).toBe('b');
  expect(byName('d-r-b')!.getAttribute('aria-checked')).toBe('true');
  expect(byName('d-r-a')!.getAttribute('aria-checked')).toBe('false');

  await driver.event(() => driver.expose('d-sub-trigger').focusSelf({ reason: 'keyboard' }));
  await driver.event(() => keyDown(byName('d-sub-trigger')!, 'ArrowRight'));
  expect(driver.expose('d-sub').open.get()).toBe(true);
  expect(byName('d-sub-trigger')!.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(byName('d-sub-item'));

  await driver.event(() => keyDown(byName('d-sub-item')!, 'ArrowLeft'));
  expect(driver.expose('d-sub').open.get()).toBe(false);
  expect(driver.expose('d-root').open.get()).toBe(true);
  expect(document.activeElement).toBe(byName('d-sub-trigger'));

  await driver.event(() => byName('d-sub-trigger')!.click());
  expect(driver.expose('d-sub').open.get()).toBe(true);
  await driver.event(() => driver.expose('d-root').close('test'));
  expect(driver.expose('d-root').open.get()).toBe(false);
  expect(driver.expose('d-sub').open.get()).toBe(false);

  // 2. Menubar: Group/Label/Separator, CheckboxItem, RadioGroup/RadioItem, Submenu + Arrow arbitration
  await driver.render({
    part: 'menubarRoot',
    name: 'm-root',
    props: { a11yLabel: 'App' },
    children: [
      { part: 'menubarTrigger', name: 'm-t-file', props: { value: 'file' }, children: ['File'] },
      { part: 'menubarTrigger', name: 'm-t-edit', props: { value: 'edit' }, children: ['Edit'] },
      {
        part: 'menubarContent',
        name: 'm-c-file',
        props: { value: 'file' },
        children: [
          {
            part: 'menubarGroup',
            name: 'm-group',
            children: [
              { part: 'menubarLabel', name: 'm-label', children: ['File Options'] },
              {
                part: 'menubarCheckboxItem',
                name: 'm-cb',
                props: { value: 'sync', defaultChecked: false },
                children: ['Sync'],
              },
            ],
          },
          { part: 'menubarSeparator', name: 'm-sep' },
          {
            part: 'menubarRadioGroup',
            name: 'm-rg',
            props: { defaultValue: 'lf' },
            children: [
              { part: 'menubarRadioItem', name: 'm-lf', props: { value: 'lf' }, children: ['LF'] },
              {
                part: 'menubarRadioItem',
                name: 'm-crlf',
                props: { value: 'crlf' },
                children: ['CRLF'],
              },
            ],
          },
          {
            part: 'menubarSub',
            name: 'm-sub',
            children: [
              {
                part: 'menubarSubTrigger',
                name: 'm-sub-trigger',
                props: { value: 'recent' },
                children: ['Recent'],
              },
              {
                part: 'menubarSubContent',
                name: 'm-sub-content',
                children: [
                  {
                    part: 'menubarItem',
                    name: 'm-sub-item',
                    props: { value: 'doc' },
                    children: ['Doc'],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        part: 'menubarContent',
        name: 'm-c-edit',
        props: { value: 'edit' },
        children: [
          { part: 'menubarItem', name: 'm-undo', props: { value: 'undo' }, children: ['Undo'] },
        ],
      },
    ],
  });

  await driver.event(() => byName('m-t-file')!.click());
  expect(driver.expose('m-root').value.get()).toBe('file');
  expect(byName('m-group')!.getAttribute('aria-labelledby')).toBe(byName('m-label')!.id);
  expect(byName('m-sep')!.getAttribute('role')).toBe('separator');

  await driver.event(() => byName('m-cb')!.click());
  expect(driver.expose('m-cb').checked.get()).toBe(true);
  expect(driver.expose('m-root').value.get()).toBe('file');

  await driver.event(() => byName('m-crlf')!.click());
  expect(driver.expose('m-rg').value.get()).toBe('crlf');
  expect(byName('m-crlf')!.getAttribute('aria-checked')).toBe('true');

  await driver.event(() => driver.expose('m-sub-trigger').focusSelf({ reason: 'keyboard' }));
  await driver.event(() => keyDown(byName('m-sub-trigger')!, 'ArrowRight'));
  expect(driver.expose('m-root').value.get()).toBe('file');
  expect(driver.expose('m-sub').open.get()).toBe(true);
  expect(document.activeElement).toBe(byName('m-sub-item'));

  await driver.event(() => keyDown(byName('m-sub-item')!, 'ArrowLeft'));
  expect(driver.expose('m-root').value.get()).toBe('file');
  expect(driver.expose('m-sub').open.get()).toBe(false);
  expect(document.activeElement).toBe(byName('m-sub-trigger'));

  // 3. Context Menu: Group/Label/Separator, CheckboxItem, RadioGroup/RadioItem, Submenu
  await driver.render({
    part: 'contextMenuRoot',
    name: 'c-root',
    children: [
      { part: 'contextMenuTrigger', name: 'c-trigger', children: ['Canvas'] },
      {
        part: 'contextMenuContent',
        name: 'c-content',
        children: [
          {
            part: 'contextMenuGroup',
            name: 'c-group',
            children: [
              { part: 'contextMenuLabel', name: 'c-label', children: ['View'] },
              {
                part: 'contextMenuCheckboxItem',
                name: 'c-cb',
                props: { value: 'guides', defaultChecked: false },
                children: ['Guides'],
              },
            ],
          },
          { part: 'contextMenuSeparator', name: 'c-sep' },
          {
            part: 'contextMenuRadioGroup',
            name: 'c-rg',
            props: { defaultValue: '1x' },
            children: [
              {
                part: 'contextMenuRadioItem',
                name: 'c-1x',
                props: { value: '1x' },
                children: ['1x'],
              },
              {
                part: 'contextMenuRadioItem',
                name: 'c-2x',
                props: { value: '2x' },
                children: ['2x'],
              },
            ],
          },
          {
            part: 'contextMenuSub',
            name: 'c-sub',
            children: [
              {
                part: 'contextMenuSubTrigger',
                name: 'c-sub-trigger',
                props: { value: 'align' },
                children: ['Align'],
              },
              {
                part: 'contextMenuSubContent',
                name: 'c-sub-content',
                children: [
                  {
                    part: 'contextMenuItem',
                    name: 'c-sub-item',
                    props: { value: 'left' },
                    children: ['Left'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  await driver.event(() => driver.expose('c-root').openContextMenu('test'));
  expect(driver.expose('c-root').open.get()).toBe(true);
  expect(byName('c-group')!.getAttribute('aria-labelledby')).toBe(byName('c-label')!.id);
  expect(byName('c-sep')!.getAttribute('role')).toBe('separator');

  await driver.event(() => byName('c-cb')!.click());
  expect(driver.expose('c-cb').checked.get()).toBe(true);
  expect(driver.expose('c-root').open.get()).toBe(true);

  await driver.event(() => byName('c-2x')!.click());
  expect(driver.expose('c-rg').value.get()).toBe('2x');
  expect(byName('c-2x')!.getAttribute('aria-checked')).toBe('true');

  await driver.event(() => driver.expose('c-sub-trigger').focusSelf({ reason: 'keyboard' }));
  await driver.event(() => keyDown(byName('c-sub-trigger')!, 'ArrowRight'));
  expect(driver.expose('c-sub').open.get()).toBe(true);
  expect(document.activeElement).toBe(byName('c-sub-item'));

  await driver.event(() => byName('c-sub-item')!.click());
  expect(driver.expose('c-root').open.get()).toBe(false);
  expect(driver.expose('c-sub').open.get()).toBe(false);
}
