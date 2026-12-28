import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype, type RenderFn } from '@proto.ui/core';
import { createSearchFamily } from '../src/search-primitives/family';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  asComboboxChip,
  asComboboxChipRemove,
  asComboboxChips,
  asComboboxGroup,
  asComboboxLabel,
  asComboboxSeparator,
  COMBOBOX_GROUP_FAMILY,
  comboboxChip,
  comboboxChipRemove,
  comboboxChips,
  comboboxContent,
  comboboxEmpty,
  comboboxGroup,
  comboboxInput,
  comboboxItem,
  comboboxLabel,
  comboboxRoot,
  comboboxSeparator,
  comboboxTrigger,
  type ComboboxValuesChangeDetail,
} from '../src/combobox';

type PublicElement = HTMLElement & { getExposes(): Record<string, any> };

const adapt = (proto: any) => {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto);
};

for (const proto of [
  comboboxRoot,
  comboboxInput,
  comboboxContent,
  comboboxItem,
  comboboxEmpty,
  comboboxTrigger,
  comboboxGroup,
  comboboxLabel,
  comboboxSeparator,
  comboboxChips,
  comboboxChip,
  comboboxChipRemove,
]) {
  adapt(proto);
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const part = (name: string, props?: Record<string, unknown>) => {
  const el = document.createElement(`base-combobox-${name}`) as PublicElement;
  if (props) setElementProps(el, props);
  return el;
};

const makeItem = (
  value: string,
  options: { textValue?: string; keywords?: string; disabled?: boolean } = {}
) => {
  const el = part('item', { value, ...options });
  el.textContent = options.textValue ?? value;
  return el;
};

const makeGroup = (labelText?: string) => {
  const g = part('group');
  const l = labelText === undefined ? null : part('label');
  if (l && labelText !== undefined) {
    l.textContent = labelText;
    g.append(l);
  }
  return { g, l };
};

const typeInput = async (editor: HTMLInputElement, nextValue: string) => {
  editor.value = nextValue;
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
  await flush();
};

const pressKey = async (target: HTMLElement, key: string) => {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  await flush();
  return event;
};

const roots = new Set<HTMLElement>();
afterEach(async () => {
  for (const root of roots) root.remove();
  roots.clear();
  await flush();
});

it('keeps independently created Combobox families isolated and their leaf hooks usable', async () => {
  const family = createSearchFamily('custom-picker', 'combobox');
  const other = createSearchFamily('custom-picker', 'combobox');
  expect(other.family).not.toBe(family.family);
  expect(other.context).not.toBe(family.context);
  expect(other.triggerHook).not.toBe(family.triggerHook);
  const emptyProjection = definePrototype({
    name: 'custom-picker-empty',
    setup() {
      const handle = family.emptyHook();
      expect(handle.getState?.('visible')).toBeDefined();
      expect(typeof handle.render).toBe('function');
      return handle.render;
    },
  });
  const chipsProjection = definePrototype({
    name: 'custom-picker-chips',
    setup() {
      const handle = family.chipsHook();
      expect(handle.getState?.('count')).toBeDefined();
      expect(typeof handle.render).toBe('function');
      return handle.render;
    },
  });
  const trigger = definePrototype({
    name: 'custom-picker-opener',
    setup: () => family.triggerHook().render,
  });
  for (const proto of [
    family.root,
    family.input,
    family.content,
    emptyProjection,
    family.group,
    family.item,
    family.label,
    family.separator,
    chipsProjection,
    family.chip,
    family.chipRemove,
    trigger,
  ])
    adapt(proto);
  const root = document.createElement(family.root.name) as PublicElement;
  setElementProps(root, { multiple: true, defaultValues: ['apple'] });
  const input = document.createElement(family.input.name);
  const opener = document.createElement(trigger.name);
  const content = document.createElement(family.content.name);
  const empty = document.createElement(emptyProjection.name) as PublicElement;
  content.append(empty);
  root.append(input, opener, content);
  roots.add(root);
  document.body.append(root);
  await flush();
  opener.click();
  await flush();
  expect(root.getExposes().open.get()).toBe(true);
  expect(empty.getExposes().visible.get()).toBe(true);
  expect(opener.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(input.querySelector('input'));

  const group = document.createElement(family.group.name) as PublicElement;
  const item = document.createElement(family.item.name);
  setElementProps(item, { value: 'apple', textValue: 'Apple' });
  content.append(group);
  await flush();
  expect(group.getExposes().visible.get()).toBe(false);
  const label = document.createElement(family.label.name);
  label.textContent = 'Fruit';
  const separator = document.createElement(family.separator.name);
  group.append(label, item);
  content.append(separator);
  await flush();
  expect(group.getExposes().visible.get()).toBe(true);
  expect(label.id).not.toBe('');
  expect(group.getAttribute('aria-labelledby')).toBe(label.id);
  expect(separator.getAttribute('aria-hidden')).toBe('true');
  expect(empty.getExposes().visible.get()).toBe(false);
  content.append(item);
  await flush();
  expect(group.getExposes().visible.get()).toBe(false);
  expect(empty.getExposes().visible.get()).toBe(false);
  const chips = document.createElement(chipsProjection.name) as PublicElement;
  const chip = document.createElement(family.chip.name) as PublicElement;
  const remove = document.createElement(family.chipRemove.name);
  setElementProps(chip, { value: 'apple' });
  setElementProps(remove, { a11yLabel: 'Remove apple' });
  chip.append(remove);
  chips.append(chip);
  root.prepend(chips);
  await flush();
  expect(chips.getExposes().count.get()).toBe(1);
  expect(remove.getAttribute('aria-label')).toBe('Remove apple');
  remove.click();
  await flush();
  expect(chips.getExposes().count.get()).toBe(0);
  expect(chip.getExposes().selected.get()).toBe(false);
  expect(document.activeElement).toBe(input.querySelector('input'));
});

describe('Base Combobox accessible grouping (P-BASE-COMBOBOX-GROUPING)', () => {
  it('binds scoped group labels, hides empty groups on filter, isolates nested roots, and handles reparenting', async () => {
    expect(COMBOBOX_GROUP_FAMILY.debugName).toBe('base-combobox-group-scope');

    const root = part('root', { defaultOpen: true });
    const input = part('input', { a11yLabel: 'Pick framework' });
    const content = part('content');
    const frontend = makeGroup('Frontend');
    const react = makeItem('react', { textValue: 'React' });
    const vue = makeItem('vue', { textValue: 'Vue' });
    frontend.g.append(react, vue);

    const sep = part('separator');
    const backend = makeGroup('Backend');
    const rust = makeItem('rust', { textValue: 'Rust' });
    backend.g.append(rust);

    // Nested combobox root inside backend group must NOT leak its label or item outward
    const nestedRoot = part('root', { defaultOpen: true });
    const nestedInput = part('input', { a11yLabel: 'Nested' });
    const nestedContent = part('content');
    const nestedLabel = part('label');
    nestedLabel.textContent = 'Nested Orphan';
    const nestedItem = makeItem('nested', { textValue: 'Nested Only' });
    nestedContent.append(nestedLabel, nestedItem);
    nestedRoot.append(nestedInput, nestedContent);
    backend.g.append(nestedRoot);

    const empty = part('empty');
    empty.textContent = 'No match';
    content.append(frontend.g, sep, backend.g, empty);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(frontend.g.getAttribute('role')).toBe('group');
    expect(backend.g.getAttribute('role')).toBe('group');
    expect(frontend.g.getAttribute('aria-labelledby')).toBe(frontend.l!.id);
    expect(backend.g.getAttribute('aria-labelledby')).toBe(backend.l!.id);
    expect(frontend.g.getAttribute('aria-hidden')).toBe('false');
    expect(sep.getAttribute('aria-hidden')).toBe('true');
    expect(sep.getAttribute('role')).toBeNull();
    expect(sep.childNodes).toHaveLength(0);

    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();

    // Filter to 'rus': Frontend hides, Backend stays visible
    await typeInput(editor, 'rus');
    expect(frontend.g.getExposes().visible.get()).toBe(false);
    expect(frontend.g.getAttribute('aria-hidden')).toBe('true');
    expect(backend.g.getExposes().visible.get()).toBe(true);
    expect(backend.g.getAttribute('aria-hidden')).toBe('false');

    // Filter to 'Nested Only': nested Root's item does not keep outer Backend visible
    await typeInput(editor, 'Nested Only');
    expect(root.getExposes().visibleCount.get()).toBe(0);
    expect(backend.g.getExposes().visible.get()).toBe(false);
    expect(empty.getExposes().visible.get()).toBe(true);

    // Clear filter and reparent rust into frontend; backend hides cleanly
    await typeInput(editor, '');
    frontend.g.append(rust);
    await flush();
    expect(frontend.g.getExposes().visible.get()).toBe(true);
    expect(backend.g.getExposes().visible.get()).toBe(false);

    // Duplicate label fails closed
    const dupLabel = part('label');
    dupLabel.textContent = 'Duplicate';
    frontend.g.append(dupLabel);
    await flush();
    expect(frontend.g.getAttribute('aria-labelledby')).toBeNull();
    dupLabel.remove();
    await flush();
    expect(frontend.g.getAttribute('aria-labelledby')).toBe(frontend.l!.id);
  });

  it('exports equivalent asComboboxGroup, asComboboxLabel, asComboboxSeparator, and chip asHooks', async () => {
    for (const [name, hook] of [
      ['group', asComboboxGroup],
      ['label', asComboboxLabel],
      ['separator', asComboboxSeparator],
      ['chips', asComboboxChips],
      ['chip', asComboboxChip],
      ['chip-remove', asComboboxChipRemove],
    ] as const) {
      adapt(
        definePrototype({
          name: `test-cb-hook-${name}`,
          setup() {
            if (name === 'group') {
              const handle = hook();
              expect(handle.render).toBeTypeOf('function');
              expect(handle.getState?.('visible')).toBeDefined();
              return handle.render;
            }
            const handle = hook() as { render?: RenderFn } | void;
            return handle?.render;
          },
        })
      );
    }

    const root = part('root', { multiple: true, defaultValues: ['a'], defaultOpen: true });
    const input = part('input', { a11yLabel: 'Hook combobox' });
    const chips = document.createElement('test-cb-hook-chips') as PublicElement;
    const chip = document.createElement('test-cb-hook-chip') as PublicElement;
    setElementProps(chip, { value: 'a' });
    const remove = document.createElement('test-cb-hook-chip-remove') as PublicElement;
    setElementProps(remove, { a11yLabel: 'Remove A' });
    chip.append('Alpha', remove);
    chips.append(chip);
    const content = part('content');
    const g = document.createElement('test-cb-hook-group') as PublicElement;
    const l = document.createElement('test-cb-hook-label') as PublicElement;
    l.textContent = 'Hook Group';
    const sep = document.createElement('test-cb-hook-separator') as PublicElement;
    g.append(l, makeItem('a', { textValue: 'Alpha' }));
    content.append(g, sep);
    root.append(chips, input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(g.getAttribute('role')).toBe('group');
    expect(g.getAttribute('aria-labelledby')).toBe(l.id);
    expect(sep.getAttribute('aria-hidden')).toBe('true');
    expect(chips.getAttribute('role')).toBe('list');
    expect(chips.getExposes().count.get()).toBe(1);
    expect(chip.getAttribute('role')).toBe('listitem');
    expect(chip.getExposes().selected.get()).toBe(true);
    expect(remove.getAttribute('role')).toBe('button');
    expect(remove.getAttribute('aria-label')).toBe('Remove A');
  });
});

describe('Base Combobox multi-value and chips (P-BASE-COMBOBOX-MULTI-VALUE)', () => {
  it('keeps the owner snapshot and input focus through rejected and accepted chip removals', async () => {
    const root = part('root', { multiple: true, values: ['apple'], a11yLabel: 'Fruit' });
    const input = part('input');
    const chips = part('chips');
    const chip = part('chip', { value: 'apple' });
    const remove = part('chip-remove', { a11yLabel: 'Remove Apple' });
    const events: ComboboxValuesChangeDetail[] = [];
    root.addEventListener('valuesChange', (event) => {
      events.push((event as CustomEvent<ComboboxValuesChangeDetail>).detail);
    });
    chip.append('Apple', remove);
    chips.append(chip);
    root.append(chips, input, part('content'));
    roots.add(root);
    document.body.append(root);
    await flush();
    const count = chips.getExposes().count;
    const selected = chip.getExposes().selected;
    expect(chips.getAttribute('aria-label')).toBe('Fruit');
    expect(chip.getExposes().remove()).toBe(true);
    await flush();
    expect(events).toEqual([{ action: 'remove', value: 'apple', values: [], reason: 'chip' }]);
    expect(count.get()).toBe(1);
    expect(selected.get()).toBe(true);
    expect(document.activeElement).toBe(input.querySelector('input'));

    setElementProps(root, { multiple: true, values: ['apple'], readOnly: true });
    await flush();
    expect(remove.getExposes().disabled.get()).toBe(true);
    expect(chip.getExposes().remove()).toBe(false);
    remove.click();
    await flush();
    expect(events).toHaveLength(1);

    setElementProps(root, { multiple: true, values: [], readOnly: false });
    await flush();
    expect(chips.getExposes().count).toBe(count);
    expect(chip.getExposes().selected).toBe(selected);
    expect(count.get()).toBe(0);
    expect(selected.get()).toBe(false);
    expect(remove.getExposes().disabled.get()).toBe(false);
    expect(chip.getExposes().remove()).toBe(false);
    expect(events).toHaveLength(1);
  });

  it('supports multiple toggle without closing, aria-multiselectable, Backspace removal, and Chip/ChipRemove focus return', async () => {
    const events: ComboboxValuesChangeDetail[] = [];
    const root = part('root', {
      multiple: true,
      defaultValues: ['apple'],
      defaultOpen: true,
    });
    root.addEventListener('valuesChange', (e: Event) => {
      events.push((e as CustomEvent<ComboboxValuesChangeDetail>).detail);
    });

    const chips = part('chips', { a11yLabel: 'Selected fruits' });
    const appleChip = part('chip', { value: 'apple' });
    const appleRemove = part('chip-remove', { a11yLabel: 'Remove Apple' });
    appleChip.append('Apple', appleRemove);
    const bananaChip = part('chip', { value: 'banana' });
    const bananaRemove = part('chip-remove', { a11yLabel: 'Remove Banana' });
    bananaChip.append('Banana', bananaRemove);
    chips.append(appleChip, bananaChip);

    const input = part('input', { a11yLabel: 'Select fruits' });
    const content = part('content');
    const apple = makeItem('apple', { textValue: 'Apple' });
    const banana = makeItem('banana', { textValue: 'Banana' });
    const cherry = makeItem('cherry', { textValue: 'Cherry' });
    content.append(apple, banana, cherry);
    root.append(chips, input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    expect(content.getAttribute('aria-multiselectable')).toBe('true');
    expect(root.getExposes().getValues()).toEqual(['apple']);
    expect(root.getExposes().selectedCount.get()).toBe(1);
    expect(root.getExposes().inputValue.get()).toBe('');
    expect(apple.getExposes().selected.get()).toBe(true);
    expect(banana.getExposes().selected.get()).toBe(false);
    expect(appleChip.getExposes().selected.get()).toBe(true);
    expect(bananaChip.getExposes().selected.get()).toBe(false);

    // Filter to 'ban' and select Banana via keyboard: adds Banana, clears query, stays OPEN
    editor.focus();
    await flush();
    await typeInput(editor, 'ban');
    await pressKey(editor, 'ArrowDown');
    await pressKey(editor, 'Enter');

    expect(root.getExposes().getValues()).toEqual(['apple', 'banana']);
    expect(root.getExposes().selectedCount.get()).toBe(2);
    expect(root.getExposes().open.get()).toBe(true);
    expect(root.getExposes().inputValue.get()).toBe('');
    expect(document.activeElement).toBe(editor);
    expect(apple.getExposes().selected.get()).toBe(true);
    expect(banana.getExposes().selected.get()).toBe(true);
    expect(events.at(-1)).toEqual({
      values: ['apple', 'banana'],
      value: 'banana',
      action: 'add',
      reason: 'keyboard',
    });

    // Clicking ChipRemove removes Apple and returns focus to editor
    appleRemove.click();
    await flush();
    expect(root.getExposes().getValues()).toEqual(['banana']);
    expect(document.activeElement).toBe(editor);
    expect(events.at(-1)).toEqual({
      values: ['banana'],
      value: 'apple',
      action: 'remove',
      reason: 'chip-remove',
    });

    // Selecting Banana again toggles it off
    expect(root.getExposes().toggleValue('banana', 'programmatic')).toBe(true);
    await flush();
    expect(root.getExposes().getValues()).toEqual([]);

    // Re-add Apple & Cherry, then Backspace on empty input removes Cherry
    expect(root.getExposes().toggleValue('apple')).toBe(true);
    expect(root.getExposes().toggleValue('cherry')).toBe(true);
    await flush();
    expect(root.getExposes().getValues()).toEqual(['apple', 'cherry']);
    editor.focus();
    await flush();
    const bs = await pressKey(editor, 'Backspace');
    expect(bs.defaultPrevented).toBe(true);
    expect(root.getExposes().getValues()).toEqual(['apple']);
    expect(events.at(-1)).toEqual({
      values: ['apple'],
      value: 'cherry',
      action: 'remove',
      reason: 'backspace',
    });

    // Backspace when query is non-empty does NOT remove chip
    await typeInput(editor, 'x');
    const nonEmptyBs = await pressKey(editor, 'Backspace');
    expect(nonEmptyBs.defaultPrevented).toBe(false);
    expect(root.getExposes().getValues()).toEqual(['apple']);

    // clearValues empties all selections
    expect(root.getExposes().clearValues('reset')).toBe(true);
    await flush();
    expect(root.getExposes().getValues()).toEqual([]);
    expect(events.at(-1)).toEqual({
      values: [],
      value: '',
      action: 'clear',
      reason: 'reset',
    });
  });

  it('enforces controlled values ownership and preserves single-value defaults when multiple is false', async () => {
    const requested: ComboboxValuesChangeDetail[] = [];
    const root = part('root', {
      multiple: true,
      values: ['apple'],
      defaultOpen: true,
    });
    root.addEventListener('valuesChange', (e: Event) => {
      requested.push((e as CustomEvent<ComboboxValuesChangeDetail>).detail);
    });
    const input = part('input', { a11yLabel: 'Controlled multi' });
    const content = part('content');
    const apple = makeItem('apple', { textValue: 'Apple' });
    const banana = makeItem('banana', { textValue: 'Banana' });
    content.append(apple, banana);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    // Selecting banana emits valuesChange but retains controlled values ['apple'] until owner updates
    root.getExposes().select('banana', 'pointer');
    await flush();
    expect(requested.at(-1)).toEqual({
      values: ['apple', 'banana'],
      value: 'banana',
      action: 'add',
      reason: 'pointer',
    });
    expect(root.getExposes().getValues()).toEqual(['apple']);
    expect(banana.getExposes().selected.get()).toBe(false);

    // Owner updates controlled values -> UI reflects both
    setElementProps(root, { multiple: true, values: ['apple', 'banana'], defaultOpen: true });
    await flush();
    expect(root.getExposes().getValues()).toEqual(['apple', 'banana']);
    expect(banana.getExposes().selected.get()).toBe(true);

    // A replacement with the same length must discard the old membership.
    setElementProps(root, { multiple: true, values: ['apple', 'pear'], defaultOpen: true });
    await flush();
    expect(apple.getExposes().selected.get()).toBe(true);
    expect(banana.getExposes().selected.get()).toBe(false);

    // Single-value Combobox omits aria-multiselectable and closes on select
    const single = part('root', { defaultOpen: true });
    const sInput = part('input', { a11yLabel: 'Single' });
    const sContent = part('content');
    sContent.append(makeItem('a', { textValue: 'Alpha' }));
    single.append(sInput, sContent);
    roots.add(single);
    document.body.append(single);
    await flush();

    expect(sContent.getAttribute('aria-multiselectable')).toBeNull();
    single.getExposes().select('a', 'pointer');
    await flush();
    expect(single.getExposes().value.get()).toBe('a');
    expect(single.getExposes().open.get()).toBe(false);
  });

  it('preserves value state on rejected select, removeValue, and clearValues when multiple values prop is controlled', async () => {
    const valuesEvents: ComboboxValuesChangeDetail[] = [];
    const root = part('root', {
      multiple: true,
      values: [],
      defaultOpen: true,
    });
    root.addEventListener('valuesChange', (e: Event) => {
      valuesEvents.push((e as CustomEvent<ComboboxValuesChangeDetail>).detail);
    });
    const input = part('input', { a11yLabel: 'Controlled multi value state' });
    const content = part('content');
    const apple = makeItem('apple', { textValue: 'Apple' });
    const banana = makeItem('banana', { textValue: 'Banana' });
    content.append(apple, banana);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(root.getExposes().getValues()).toEqual([]);
    expect(root.getExposes().value.get()).toBe('');

    // Rejected add on empty controlled values must not mutate value state.
    root.getExposes().select('banana', 'pointer');
    await flush();
    expect(valuesEvents.at(-1)).toEqual({
      values: ['banana'],
      value: 'banana',
      action: 'add',
      reason: 'pointer',
    });
    expect(root.getExposes().getValues()).toEqual([]);
    expect(root.getExposes().value.get()).toBe('');

    // Owner accepts ['apple', 'banana'] -> value syncs to 'apple'.
    setElementProps(root, { multiple: true, values: ['apple', 'banana'], defaultOpen: true });
    await flush();
    expect(root.getExposes().getValues()).toEqual(['apple', 'banana']);
    expect(root.getExposes().value.get()).toBe('apple');

    // Rejected select toggle-off of 'apple' must keep value === 'apple'.
    root.getExposes().select('apple', 'pointer');
    await flush();
    expect(valuesEvents.at(-1)).toEqual({
      values: ['banana'],
      value: 'apple',
      action: 'remove',
      reason: 'pointer',
    });
    expect(root.getExposes().getValues()).toEqual(['apple', 'banana']);
    expect(root.getExposes().value.get()).toBe('apple');

    // Rejected removeValue('apple') must keep value === 'apple'.
    root.getExposes().removeValue('apple', 'chip-remove');
    await flush();
    expect(valuesEvents.at(-1)).toEqual({
      values: ['banana'],
      value: 'apple',
      action: 'remove',
      reason: 'chip-remove',
    });
    expect(root.getExposes().getValues()).toEqual(['apple', 'banana']);
    expect(root.getExposes().value.get()).toBe('apple');

    // Rejected clearValues() must keep value === 'apple'.
    root.getExposes().clearValues('reset');
    await flush();
    expect(valuesEvents.at(-1)).toEqual({
      values: [],
      value: '',
      action: 'clear',
      reason: 'reset',
    });
    expect(root.getExposes().getValues()).toEqual(['apple', 'banana']);
    expect(root.getExposes().value.get()).toBe('apple');

    // Owner later accepts empty values -> value updates cleanly to ''.
    setElementProps(root, { multiple: true, values: [], defaultOpen: true });
    await flush();
    expect(root.getExposes().getValues()).toEqual([]);
    expect(root.getExposes().value.get()).toBe('');
  });

  it('preserves active descendant when controlled open rejects Escape and clears it on owner close', async () => {
    const openRequests: Array<{ open: boolean; reason: string }> = [];
    const root = part('root', { open: true });
    root.addEventListener('openChange', (e: Event) => {
      openRequests.push((e as CustomEvent).detail);
    });
    const input = part('input', { a11yLabel: 'Controlled open combobox' });
    const content = part('content');
    const apple = makeItem('apple', { textValue: 'Apple' });
    const banana = makeItem('banana', { textValue: 'Banana' });
    content.append(apple, banana);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();
    await pressKey(editor, 'ArrowDown');
    expect(editor.getAttribute('aria-activedescendant')).toBe(apple.id);
    expect(apple.getExposes().active.get()).toBe(true);

    // Owner rejects Escape close (keeps open: true) -> active descendant stays intact
    await pressKey(editor, 'Escape');
    expect(openRequests).toEqual([{ open: false, reason: 'escape' }]);
    expect(root.getExposes().open.get()).toBe(true);
    expect(editor.getAttribute('aria-activedescendant')).toBe(apple.id);
    expect(apple.getExposes().active.get()).toBe(true);

    // Owner accepts close (sets open: false) -> active descendant clears cleanly
    setElementProps(root, { open: false });
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
    expect(editor.getAttribute('aria-activedescendant')).toBeNull();
    expect(apple.getExposes().active.get()).toBe(false);
  });
});
