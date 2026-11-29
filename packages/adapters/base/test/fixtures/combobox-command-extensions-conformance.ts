import { expect } from 'vitest';

export type SearchExtensionNode = {
  part:
    | 'comboboxRoot'
    | 'comboboxInput'
    | 'comboboxContent'
    | 'comboboxGroup'
    | 'comboboxLabel'
    | 'comboboxSeparator'
    | 'comboboxItem'
    | 'comboboxEmpty'
    | 'comboboxChips'
    | 'comboboxChip'
    | 'comboboxChipRemove'
    | 'commandRoot'
    | 'commandInput'
    | 'commandContent'
    | 'commandGroup'
    | 'commandLabel'
    | 'commandSeparator'
    | 'commandItem'
    | 'commandEmpty';
  name: string;
  props?: Record<string, unknown>;
  children?: Array<SearchExtensionNode | string>;
};

export type SearchExtensionConformanceDriver = {
  render(tree: SearchExtensionNode): Promise<void>;
  event(action: () => void): Promise<void>;
  expose(name: string): Record<string, any>;
};

const queryPart = (name: string): HTMLElement => {
  const el = document.querySelector(`.test-sc-${name}`) as HTMLElement | null;
  if (!el) throw new Error(`Missing test element: .test-sc-${name}`);
  return el;
};

export async function checkComboboxAndCommandExtensions(
  driver: SearchExtensionConformanceDriver
): Promise<void> {
  // 1. Combobox multi-value + chips + scoped grouping
  await driver.render({
    part: 'comboboxRoot',
    name: 'cb-root',
    props: { multiple: true, defaultValues: ['apple'], defaultOpen: true },
    children: [
      {
        part: 'comboboxChips',
        name: 'cb-chips',
        props: { a11yLabel: 'Selected items' },
        children: [
          {
            part: 'comboboxChip',
            name: 'cb-chip-apple',
            props: { value: 'apple' },
            children: [
              'Apple',
              {
                part: 'comboboxChipRemove',
                name: 'cb-remove-apple',
                props: { a11yLabel: 'Remove Apple' },
                children: ['x'],
              },
            ],
          },
        ],
      },
      { part: 'comboboxInput', name: 'cb-input', props: { a11yLabel: 'Pick fruit' } },
      {
        part: 'comboboxContent',
        name: 'cb-content',
        children: [
          {
            part: 'comboboxGroup',
            name: 'cb-fruits',
            children: [
              { part: 'comboboxLabel', name: 'cb-fruits-label', children: ['Fruits'] },
              {
                part: 'comboboxItem',
                name: 'cb-apple',
                props: { value: 'apple', textValue: 'Apple' },
                children: ['Apple'],
              },
              {
                part: 'comboboxItem',
                name: 'cb-banana',
                props: { value: 'banana', textValue: 'Banana' },
                children: ['Banana'],
              },
            ],
          },
          { part: 'comboboxSeparator', name: 'cb-sep' },
          {
            part: 'comboboxGroup',
            name: 'cb-veggies',
            children: [
              { part: 'comboboxLabel', name: 'cb-veggies-label', children: ['Vegetables'] },
              {
                part: 'comboboxItem',
                name: 'cb-carrot',
                props: { value: 'carrot', textValue: 'Carrot' },
                children: ['Carrot'],
              },
            ],
          },
          { part: 'comboboxEmpty', name: 'cb-empty', children: ['None'] },
        ],
      },
    ],
  });

  const cbContent = queryPart('cb-content');
  const cbFruits = queryPart('cb-fruits');
  const cbFruitsLabel = queryPart('cb-fruits-label');
  const cbVeggies = queryPart('cb-veggies');
  const cbVeggiesLabel = queryPart('cb-veggies-label');
  const cbSep = queryPart('cb-sep');

  expect(cbContent.getAttribute('aria-multiselectable')).toBe('true');
  expect(cbFruits.getAttribute('role')).toBe('group');
  expect(cbFruits.getAttribute('aria-labelledby')).toBe(cbFruitsLabel.id);
  expect(cbVeggies.getAttribute('aria-labelledby')).toBe(cbVeggiesLabel.id);
  expect(cbSep.getAttribute('aria-hidden')).toBe('true');
  expect(driver.expose('cb-root').getValues()).toEqual(['apple']);
  expect(driver.expose('cb-chips').count.get()).toBe(1);
  expect(driver.expose('cb-chip-apple').selected.get()).toBe(true);

  // Filter hides Fruits group while keeping Vegetables visible
  await driver.event(() => driver.expose('cb-root').setInputValue('car'));
  expect(driver.expose('cb-fruits').visible.get()).toBe(false);
  expect(driver.expose('cb-veggies').visible.get()).toBe(true);

  // Selecting carrot adds it, clears query, and keeps popup open
  await driver.event(() => driver.expose('cb-root').select('carrot', 'pointer'));
  expect(driver.expose('cb-root').getValues()).toEqual(['apple', 'carrot']);
  expect(driver.expose('cb-root').open.get()).toBe(true);
  expect(driver.expose('cb-root').selectedCount.get()).toBe(2);

  // Clicking chip remove removes 'apple'
  await driver.event(() => queryPart('cb-remove-apple').click());
  expect(driver.expose('cb-root').getValues()).toEqual(['carrot']);

  // 2. Command grouping + controlled activeValue
  const makeCommandTree = (activeValue: string): SearchExtensionNode => ({
    part: 'commandRoot',
    name: 'cmd-root',
    props: { activeValue },
    children: [
      { part: 'commandInput', name: 'cmd-input', props: { a11yLabel: 'Run command' } },
      {
        part: 'commandContent',
        name: 'cmd-content',
        children: [
          {
            part: 'commandGroup',
            name: 'cmd-files',
            children: [
              { part: 'commandLabel', name: 'cmd-files-label', children: ['Files'] },
              {
                part: 'commandItem',
                name: 'cmd-open',
                props: { value: 'open', textValue: 'Open' },
                children: ['Open'],
              },
            ],
          },
          { part: 'commandSeparator', name: 'cmd-sep' },
          {
            part: 'commandGroup',
            name: 'cmd-nav',
            children: [
              { part: 'commandLabel', name: 'cmd-nav-label', children: ['Nav'] },
              {
                part: 'commandItem',
                name: 'cmd-settings',
                props: { value: 'settings', textValue: 'Settings' },
                children: ['Settings'],
              },
            ],
          },
          { part: 'commandEmpty', name: 'cmd-empty', children: ['Empty'] },
        ],
      },
    ],
  });

  await driver.render(makeCommandTree('settings'));
  const cmdFiles = queryPart('cmd-files');
  const cmdFilesLabel = queryPart('cmd-files-label');
  const cmdNav = queryPart('cmd-nav');
  const cmdNavLabel = queryPart('cmd-nav-label');
  expect(cmdFiles.getAttribute('role')).toBe('group');
  expect(cmdFiles.getAttribute('aria-labelledby')).toBe(cmdFilesLabel.id);
  expect(cmdNav.getAttribute('aria-labelledby')).toBe(cmdNavLabel.id);
  expect(queryPart('cmd-sep').getAttribute('aria-hidden')).toBe('true');
  expect(driver.expose('cmd-root').activeValue.get()).toBe('settings');
  expect(driver.expose('cmd-settings').active.get()).toBe(true);

  // Controlled activeValue rejects direct setActiveValue until owner passes new activeValue prop
  await driver.event(() => driver.expose('cmd-root').setActiveValue('open', 'programmatic'));
  expect(driver.expose('cmd-root').activeValue.get()).toBe('settings');

  // Owner updates activeValue prop -> active shifts to 'open'
  await driver.render(makeCommandTree('open'));
  expect(driver.expose('cmd-root').activeValue.get()).toBe('open');
  expect(driver.expose('cmd-open').active.get()).toBe(true);

  // Filter hides Files group and clears controlled activeValue fail-closed
  await driver.event(() => driver.expose('cmd-root').setInputValue('sett'));
  expect(driver.expose('cmd-files').visible.get()).toBe(false);
  expect(driver.expose('cmd-nav').visible.get()).toBe(true);
  expect(driver.expose('cmd-root').activeValue.get()).toBe('');
}
