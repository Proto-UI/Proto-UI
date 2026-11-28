import { expect } from 'vitest';

export type AutocompleteStructuralNode = {
  part:
    | 'autocompleteRoot'
    | 'autocompleteInput'
    | 'autocompleteTextarea'
    | 'autocompleteContent'
    | 'autocompleteGroup'
    | 'autocompleteLabel'
    | 'autocompleteSeparator'
    | 'autocompleteItem'
    | 'autocompleteEmpty';
  name: string;
  props?: Record<string, unknown>;
  children?: Array<AutocompleteStructuralNode | string>;
};

export type AutocompleteConformanceDriver = {
  render(tree: AutocompleteStructuralNode): Promise<void>;
  event(action: () => void): Promise<void>;
  expose(name: string): Record<string, any>;
};

const queryPart = (name: string): HTMLElement => {
  const el = document.querySelector(`.test-ac-${name}`) as HTMLElement | null;
  if (!el) throw new Error(`Missing test autocomplete element: .test-ac-${name}`);
  return el;
};

export async function checkAutocompleteGroupingAndCompletion(
  driver: AutocompleteConformanceDriver
): Promise<void> {
  // 1. Grouped naming, filter-driven group hiding, nested Root barrier, and decorative Separator
  await driver.render({
    part: 'autocompleteRoot',
    name: 'root',
    props: { defaultOpen: true },
    children: [
      { part: 'autocompleteInput', name: 'input', props: { a11yLabel: 'Search foods' } },
      {
        part: 'autocompleteContent',
        name: 'content',
        children: [
          {
            part: 'autocompleteGroup',
            name: 'fruits',
            children: [
              { part: 'autocompleteLabel', name: 'fruits-label', children: ['Fruits'] },
              {
                part: 'autocompleteItem',
                name: 'apple',
                props: { value: 'apple', textValue: 'Apple' },
                children: ['Apple'],
              },
            ],
          },
          { part: 'autocompleteSeparator', name: 'sep' },
          {
            part: 'autocompleteGroup',
            name: 'veggies',
            children: [
              { part: 'autocompleteLabel', name: 'veggies-label', children: ['Vegetables'] },
              {
                part: 'autocompleteItem',
                name: 'carrot',
                props: { value: 'carrot', textValue: 'Carrot' },
                children: ['Carrot'],
              },
              {
                part: 'autocompleteRoot',
                name: 'nested-root',
                props: { defaultOpen: true },
                children: [
                  {
                    part: 'autocompleteInput',
                    name: 'nested-input',
                    props: { a11yLabel: 'Nested' },
                  },
                  {
                    part: 'autocompleteContent',
                    name: 'nested-content',
                    children: [
                      {
                        part: 'autocompleteLabel',
                        name: 'nested-orphan',
                        children: ['Nested Orphan'],
                      },
                      {
                        part: 'autocompleteItem',
                        name: 'nested-item',
                        props: { value: 'nested', textValue: 'Nested Only' },
                        children: ['Nested Only'],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          { part: 'autocompleteEmpty', name: 'empty', children: ['Empty'] },
        ],
      },
    ],
  });

  const fruits = queryPart('fruits');
  const fruitsLabel = queryPart('fruits-label');
  const veggies = queryPart('veggies');
  const veggiesLabel = queryPart('veggies-label');
  const sep = queryPart('sep');

  expect(fruits.getAttribute('role')).toBe('group');
  expect(veggies.getAttribute('role')).toBe('group');
  expect(fruitsLabel.id).not.toBe('');
  expect(veggiesLabel.id).not.toBe('');
  expect(fruitsLabel.id).not.toBe(veggiesLabel.id);
  expect(fruits.getAttribute('aria-labelledby')).toBe(fruitsLabel.id);
  expect(veggies.getAttribute('aria-labelledby')).toBe(veggiesLabel.id);
  expect(sep.getAttribute('aria-hidden')).toBe('true');
  expect(sep.getAttribute('role')).toBeNull();
  expect(driver.expose('fruits').visible.get()).toBe(true);
  expect(driver.expose('veggies').visible.get()).toBe(true);

  // Filter to 'car': hides Fruits group, keeps Vegetables visible
  await driver.event(() => driver.expose('root').setInputValue('car'));
  expect(driver.expose('fruits').visible.get()).toBe(false);
  expect(fruits.getAttribute('aria-hidden')).toBe('true');
  expect(driver.expose('veggies').visible.get()).toBe(true);

  // Filter to 'Nested Only': nested Root's item does NOT keep outer Vegetables visible
  await driver.event(() => driver.expose('root').setInputValue('Nested Only'));
  expect(driver.expose('root').visibleCount.get()).toBe(0);
  expect(driver.expose('veggies').visible.get()).toBe(false);
  expect(driver.expose('empty').visible.get()).toBe(true);

  // Duplicate labels fail closed
  await driver.render({
    part: 'autocompleteRoot',
    name: 'root',
    props: { defaultOpen: true },
    children: [
      { part: 'autocompleteInput', name: 'input', props: { a11yLabel: 'Dup' } },
      {
        part: 'autocompleteContent',
        name: 'content',
        children: [
          {
            part: 'autocompleteGroup',
            name: 'dup-group',
            children: [
              { part: 'autocompleteLabel', name: 'dup-a', children: ['A'] },
              { part: 'autocompleteLabel', name: 'dup-b', children: ['B'] },
              {
                part: 'autocompleteItem',
                name: 'item-1',
                props: { value: 'one', textValue: 'One' },
                children: ['One'],
              },
            ],
          },
        ],
      },
    ],
  });
  expect(queryPart('dup-group').getAttribute('aria-labelledby')).toBeNull();

  // 2. Completion targets: completionMode='both', completionTarget='token', completionPrefix='@', completionText, and multiline Textarea
  await driver.render({
    part: 'autocompleteRoot',
    name: 'root',
    props: {
      completionMode: 'both',
      completionTarget: 'token',
      completionDelimiter: ' ',
      completionPrefix: '@',
    },
    children: [
      {
        part: 'autocompleteTextarea',
        name: 'textarea',
        props: { a11yLabel: 'Mention note', rows: 3 },
      },
      {
        part: 'autocompleteContent',
        name: 'content',
        children: [
          {
            part: 'autocompleteItem',
            name: 'alice',
            props: {
              value: 'alice',
              textValue: 'Alice Chen (@alice)',
              completionText: '@alice',
            },
            children: ['Alice Chen (@alice)'],
          },
          {
            part: 'autocompleteItem',
            name: 'alex',
            props: {
              value: 'alex',
              textValue: 'Alex Lin (@alex)',
              completionText: '@alex',
            },
            children: ['Alex Lin (@alex)'],
          },
        ],
      },
    ],
  });

  const textareaHost = queryPart('textarea');
  const editor = (
    textareaHost instanceof HTMLTextAreaElement
      ? textareaHost
      : textareaHost.querySelector('textarea')
  ) as HTMLTextAreaElement;
  expect(editor).toBeInstanceOf(HTMLTextAreaElement);
  expect(editor.getAttribute('aria-autocomplete')).toBe('both');
  expect(Number(editor.rows)).toBe(3);

  await driver.event(() => {
    editor.focus();
    editor.value = 'Line 1\nHi @al';
    editor.setSelectionRange(13, 13);
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
  });
  expect(driver.expose('root').open.get()).toBe(true);
  expect(driver.expose('root').completionQuery.get()).toBe('al');
  expect(driver.expose('root').visibleCount.get()).toBe(2);

  // ArrowDown previews inline completion in textarea without mutating filter query
  await driver.event(() => {
    editor.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true })
    );
  });
  expect(editor.value).toBe('Line 1\nHi @alice');
  expect(driver.expose('root').activeCompletion.get()).toBe('@alice');
  expect(driver.expose('root').visibleCount.get()).toBe(2);

  // Escape closes and restores original multiline query
  await driver.event(() => {
    editor.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })
    );
  });
  expect(driver.expose('root').open.get()).toBe(false);
  expect(editor.value).toBe('Line 1\nHi @al');

  // Re-open, navigate, and Enter commits ONLY '@al' span with completionText '@alice'
  await driver.event(() => {
    driver.expose('root').openPopup();
  });
  await driver.event(() => {
    editor.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true })
    );
  });
  await driver.event(() => {
    editor.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })
    );
  });
  expect(driver.expose('root').value.get()).toBe('Line 1\nHi @alice');
  expect(driver.expose('root').inputValue.get()).toBe('Line 1\nHi @alice');
  expect(editor.value).toBe('Line 1\nHi @alice');
}
