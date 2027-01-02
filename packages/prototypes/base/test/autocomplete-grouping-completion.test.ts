import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { definePrototype, type Prototype } from '@proto.ui/core';
import * as autocomplete from '../src/autocomplete';
import {
  applyCompletionText,
  asAutocompleteGroup,
  asAutocompleteLabel,
  asAutocompleteSeparator,
  asAutocompleteTextarea,
  resolveCompletionTarget,
} from '../src/autocomplete';
import { fold, normalizeSelectedValues } from '../src/search-primitives/completion';

type PublicElement = HTMLElement & { getExposes(): Record<string, any> };
const roots = new Set<HTMLElement>();
const lifetimes = new Map<string, { created: number; disposed: number }>();

function adapt(prototype: Prototype<any>) {
  AdaptToWebComponent(prototype, {
    diagnostics: {
      onLifecycleEvent(event) {
        const count = lifetimes.get(prototype.name) ?? { created: 0, disposed: 0 };
        if (event.type === 'instance.created') count.created++;
        if (event.type === 'instance.dispose.done') count.disposed++;
        lifetimes.set(prototype.name, count);
      },
    },
  });
}

for (const value of new Set(Object.values(autocomplete))) {
  if (value && typeof value === 'object' && 'name' in value && 'setup' in value) {
    adapt(value as Prototype<any>);
  }
}

const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

const part = (name: string, props: Record<string, unknown> = {}) => {
  const el = document.createElement(`base-autocomplete-${name}`) as PublicElement;
  setElementProps(el, props);
  return el;
};

const makeItem = (
  value: string,
  options: {
    textValue?: string;
    completionText?: string;
    keywords?: string;
    disabled?: boolean;
  } = {}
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

const typeInput = async (
  editor: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
  caret?: number
) => {
  editor.value = nextValue;
  const pos = caret ?? nextValue.length;
  editor.setSelectionRange(pos, pos);
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
  await flush();
};

const pressKey = async (editor: HTMLElement, key: string) => {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  editor.dispatchEvent(event);
  await flush();
  return event;
};

afterEach(async () => {
  for (const root of roots) root.remove();
  roots.clear();
  document.body.replaceChildren();
  await expect
    .poll(() => [...lifetimes.values()].every((count) => count.created === count.disposed))
    .toBe(true);
});

describe('Base Autocomplete grouping (P-BASE-AUTOCOMPLETE-GROUPING)', () => {
  it('binds distinct group-local labels, preserves mixed item order, hides empty groups on filter, and keeps Separator decorative', async () => {
    const root = part('root', { defaultOpen: true });
    const input = part('input', { a11yLabel: 'Pick food' });
    const content = part('content');
    const empty = part('empty');
    empty.textContent = 'No match';
    const before = makeItem('before', { textValue: 'Featured' });
    const fruits = makeGroup('Fruits');
    const apple = makeItem('apple', { textValue: 'Apple' });
    const apricot = makeItem('apricot', { textValue: 'Apricot', disabled: true });
    fruits.g.append(apple, apricot);
    const separator = part('separator');
    separator.append(document.createElement('button'));
    const veggies = makeGroup('Vegetables');
    const carrot = makeItem('carrot', { textValue: 'Carrot' });
    veggies.g.append(carrot);
    const after = makeItem('after', { textValue: 'Other' });
    content.append(before, fruits.g, separator, veggies.g, after, empty);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    // Group-local accessible naming via C-A11Y-PART-RELATIONSHIP-0001
    expect(fruits.g.getAttribute('role')).toBe('group');
    expect(veggies.g.getAttribute('role')).toBe('group');
    expect(fruits.l!.id).not.toBe('');
    expect(veggies.l!.id).not.toBe('');
    expect(fruits.l!.id).not.toBe(veggies.l!.id);
    expect(fruits.g.getAttribute('aria-labelledby')).toBe(fruits.l!.id);
    expect(veggies.g.getAttribute('aria-labelledby')).toBe(veggies.l!.id);
    expect(fruits.g.getExposes().visible.get()).toBe(true);
    expect(veggies.g.getExposes().visible.get()).toBe(true);
    expect(fruits.g.getAttribute('aria-hidden')).toBe('false');

    // Decorative contentless Separator
    expect(separator.getAttribute('aria-hidden')).toBe('true');
    expect(separator.getAttribute('role')).toBeNull();
    expect(separator.querySelector('button')).toBeNull();
    expect(separator.childNodes).toHaveLength(0);

    // Passive parts never gain focus/collection/selection ownership
    for (const passive of [fruits.g, fruits.l!, separator]) {
      expect(passive.getAttribute('tabindex')).toBeNull();
      for (const forbidden of ['select', 'openPopup', 'focusSelf', '__navigate']) {
        expect(passive.getExposes()[forbidden]).toBeUndefined();
      }
    }

    // Keyboard navigation preserves authored mixed order and skips disabled & structural parts
    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();
    await pressKey(editor, 'ArrowDown');
    expect(editor.getAttribute('aria-activedescendant')).toBe(before.id);
    await pressKey(editor, 'ArrowDown');
    expect(editor.getAttribute('aria-activedescendant')).toBe(apple.id);
    await pressKey(editor, 'ArrowDown');
    expect(editor.getAttribute('aria-activedescendant')).toBe(carrot.id);
    await pressKey(editor, 'ArrowDown');
    expect(editor.getAttribute('aria-activedescendant')).toBe(after.id);

    // Filter hides non-matching groups (visually + A11y tree) and keeps matching groups visible
    await typeInput(editor, 'car');
    expect(root.getExposes().visibleCount.get()).toBe(1);
    expect(fruits.g.getExposes().visible.get()).toBe(false);
    expect(fruits.g.getAttribute('aria-hidden')).toBe('true');
    expect(veggies.g.getExposes().visible.get()).toBe(true);
    expect(veggies.g.getAttribute('aria-hidden')).toBe('false');
    expect(empty.getExposes().visible.get()).toBe(false);

    // Unmatched query hides all groups and reveals Empty
    await typeInput(editor, 'zzzz');
    expect(root.getExposes().visibleCount.get()).toBe(0);
    expect(fruits.g.getExposes().visible.get()).toBe(false);
    expect(veggies.g.getExposes().visible.get()).toBe(false);
    expect(empty.getExposes().visible.get()).toBe(true);

    // Clearing query restores groups and retains exact aria-labelledby
    await typeInput(editor, '');
    expect(fruits.g.getExposes().visible.get()).toBe(true);
    expect(veggies.g.getExposes().visible.get()).toBe(true);
    expect(fruits.g.getAttribute('aria-labelledby')).toBe(fruits.l!.id);
    expect(veggies.g.getAttribute('aria-labelledby')).toBe(veggies.l!.id);
  });

  it('supports nested groups and isolates nested Autocomplete roots for both naming and visibility', async () => {
    const root = part('root', { defaultOpen: true });
    const input = part('input', { a11yLabel: 'Outer search' });
    const content = part('content');
    const outer = makeGroup('Outer');
    const inner = makeGroup('Inner');
    const leaf = makeItem('leaf', { textValue: 'Nested Match' });
    inner.g.append(leaf);

    const nestedRoot = part('root', { defaultOpen: true });
    const nestedInput = part('input', { a11yLabel: 'Nested search' });
    const nestedContent = part('content');
    const orphanLabel = part('label');
    orphanLabel.textContent = 'Nested Orphan Label';
    const nestedItem = makeItem('nested-only', { textValue: 'Nested Only' });
    nestedContent.append(orphanLabel, nestedItem);
    nestedRoot.append(nestedInput, nestedContent);

    outer.g.append(inner.g, nestedRoot);
    content.append(outer.g);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    // Outer group stays visible because its nested inner group has a visible item
    expect(outer.g.getExposes().visible.get()).toBe(true);
    expect(inner.g.getExposes().visible.get()).toBe(true);
    expect(outer.g.getAttribute('aria-labelledby')).toBe(outer.l!.id);
    expect(inner.g.getAttribute('aria-labelledby')).toBe(inner.l!.id);
    expect(nestedRoot.getAttribute('role')).toBeNull();
    expect(nestedRoot.getAttribute('aria-labelledby')).toBeNull();

    // Removing outer label fails closed without adopting nestedRoot's orphan label
    outer.l!.remove();
    await flush();
    expect(outer.g.getAttribute('aria-labelledby')).toBeNull();
    expect(inner.g.getAttribute('aria-labelledby')).toBe(inner.l!.id);

    // Filtering out leaf hides BOTH inner and outer groups even though nestedRoot still has a visible item
    const editor = input.querySelector('input')!;
    await typeInput(editor, 'Nested Only');
    expect(root.getExposes().visibleCount.get()).toBe(0);
    expect(inner.g.getExposes().visible.get()).toBe(false);
    expect(outer.g.getExposes().visible.get()).toBe(false);
  });

  it('fails closed on missing or duplicate labels and rebinds cleanly on removal, replacement, and reparenting', async () => {
    const root = part('root', { defaultOpen: true });
    const input = part('input', { a11yLabel: 'Dynamic groups' });
    const content = part('content');
    const a = makeGroup();
    const b = makeGroup();
    const itemA = makeItem('a', { textValue: 'Alpha' });
    a.g.append(itemA);
    content.append(a.g, b.g);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(a.g.getAttribute('aria-labelledby')).toBeNull();
    expect(a.g.getExposes().visible.get()).toBe(true);
    expect(b.g.getExposes().visible.get()).toBe(false);

    const one = part('label');
    one.textContent = 'One';
    const two = part('label');
    two.textContent = 'Two';
    a.g.append(one);
    await flush();
    expect(a.g.getAttribute('aria-labelledby')).toBe(one.id);

    a.g.append(two);
    await flush();
    expect(a.g.getAttribute('aria-labelledby')).toBeNull();

    two.remove();
    await flush();
    expect(a.g.getAttribute('aria-labelledby')).toBe(one.id);

    // Reparenting label and item moves both naming and visibility cleanly
    b.g.append(one, itemA);
    await flush();
    expect(a.g.getAttribute('aria-labelledby')).toBeNull();
    expect(b.g.getAttribute('aria-labelledby')).toBe(one.id);
    expect(a.g.getExposes().visible.get()).toBe(false);
    expect(b.g.getExposes().visible.get()).toBe(true);
  });

  it('exports equivalent asAutocompleteGroup, asAutocompleteLabel, and asAutocompleteSeparator hooks', async () => {
    for (const [name, hook] of [
      ['group', asAutocompleteGroup],
      ['label', asAutocompleteLabel],
      ['separator', asAutocompleteSeparator],
    ] as const) {
      adapt(
        definePrototype({
          name: `test-ac-hook-${name}`,
          setup() {
            const { render } = hook();
            expect(render).toBeTypeOf('function');
            return render;
          },
        }) as Prototype<any>
      );
    }
    const root = part('root', { defaultOpen: true });
    const input = part('input', { a11yLabel: 'Hook grouping' });
    const content = part('content');
    const g = document.createElement('test-ac-hook-group') as PublicElement;
    const l = document.createElement('test-ac-hook-label') as PublicElement;
    const s = document.createElement('test-ac-hook-separator') as PublicElement;
    l.textContent = 'Hook Group';
    s.append(document.createElement('span'));
    g.append(l, makeItem('h1', { textValue: 'Hook Item' }));
    content.append(g, s);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(g.getAttribute('role')).toBe('group');
    expect(l.textContent).toBe('Hook Group');
    expect(g.getAttribute('aria-labelledby')).toBe(l.id);
    expect(g.getExposes().visible.get()).toBe(true);
    expect(s.getAttribute('aria-hidden')).toBe('true');
    expect(s.childNodes).toHaveLength(0);
  });
});

describe('Base Autocomplete completion targets (P-BASE-AUTOCOMPLETE-COMPLETION-TARGETS)', () => {
  it('resolves input and token/prefix completion target spans deterministically', () => {
    expect(resolveCompletionTarget('hello world', 5, 'input')).toEqual({
      active: true,
      start: 0,
      end: 11,
      query: 'hello world',
    });
    expect(resolveCompletionTarget('hello @al team', 9, 'token', ' ', '@')).toEqual({
      active: true,
      start: 6,
      end: 9,
      query: 'al',
    });
    expect(resolveCompletionTarget('hello @al team', 6, 'token', ' ', '@')).toEqual({
      active: false,
      start: 6,
      end: 6,
      query: '',
    });
    expect(resolveCompletionTarget('react, vu, solid', 9, 'token', ',', '')).toEqual({
      active: true,
      start: 7,
      end: 9,
      query: 'vu',
    });
    expect(
      applyCompletionText(
        'hello @al team',
        { active: true, start: 6, end: 9, query: 'al' },
        '@alice'
      )
    ).toBe('hello @alice team');
  });

  it('preserves UTF-16 caret units, prefix boundaries, whitespace, and unpaired surrogate data', () => {
    expect(resolveCompletionTarget('a😀b', 2, 'token', '😀')).toEqual({
      active: true,
      start: 2,
      end: 2,
      query: '',
    });
    expect(resolveCompletionTarget('a😀b', NaN, 'token', '😀')).toEqual({
      active: true,
      start: 3,
      end: 4,
      query: 'b',
    });
    expect(resolveCompletionTarget('😀abc', 1, 'token', ' ', '😀')).toEqual({
      active: false,
      start: 1,
      end: 1,
      query: '',
    });
    expect(resolveCompletionTarget('😀abc', 2, 'token', ' ', '😀')).toEqual({
      active: true,
      start: 0,
      end: 5,
      query: 'abc',
    });
    expect(resolveCompletionTarget('a\u2003b', 2, 'token')).toEqual({
      active: true,
      start: 2,
      end: 3,
      query: 'b',
    });
    expect(applyCompletionText('A😀B', { active: true, start: 2, end: 2, query: '' }, 'X')).toBe(
      'A\uD83DX\uDE00B'
    );
    expect(fold('École Å Ａ')).toBe('ecole a a');
    expect(normalizeSelectedValues(['', '😀', '😀', 42, null, '\uD83D', '\uD83D'])).toEqual([
      '😀',
      '\uD83D',
    ]);
  });

  it('projects aria-autocomplete for completionMode, previews keyboard navigation in both/inline modes, restores query on Escape, and never hijacks on pointer hover or controlled inputValue', async () => {
    const root = part('root', { completionMode: 'both' });
    const input = part('input', { a11yLabel: 'Framework' });
    const content = part('content');
    const alpha = makeItem('alpha', { textValue: 'Alpha Framework', completionText: 'Alpha' });
    const alpine = makeItem('alpine', { textValue: 'Alpine JS', completionText: 'Alpine' });
    const beta = makeItem('beta', { textValue: 'Beta', completionText: 'Beta' });
    content.append(alpha, alpine, beta);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    expect(editor.getAttribute('aria-autocomplete')).toBe('both');
    editor.focus();
    await flush();

    const inputEvents: string[] = [];
    root.addEventListener('inputValueChange', (e) => {
      inputEvents.push((e as CustomEvent).detail.value);
    });

    await typeInput(editor, 'alp');
    expect(root.getExposes().visibleCount.get()).toBe(2);
    expect(root.getExposes().completionQuery.get()).toBe('alp');
    expect(inputEvents).toEqual(['alp']);

    // ArrowDown previews 'Alpha' in editor WITHOUT mutating filter query or emitting inputValueChange
    await pressKey(editor, 'ArrowDown');
    expect(editor.value).toBe('Alpha');
    expect(root.getExposes().inputValue.get()).toBe('alp');
    expect(root.getExposes().activeCompletion.get()).toBe('Alpha');
    expect(root.getExposes().completionPreview.get()).toBe('Alpha');
    expect(root.getExposes().visibleCount.get()).toBe(2);
    expect(inputEvents).toEqual(['alp']);

    // Second ArrowDown cycles within the preserved filtered list to 'Alpine'
    await pressKey(editor, 'ArrowDown');
    expect(editor.value).toBe('Alpine');
    expect(root.getExposes().activeCompletion.get()).toBe('Alpine');
    expect(root.getExposes().visibleCount.get()).toBe(2);

    // Pointer hover highlights without hijacking the editor display back to the hovered item
    alpha.dispatchEvent(
      new PointerEvent('pointermove', {
        pointerType: 'mouse',
        buttons: 0,
        bubbles: true,
        composed: true,
      })
    );
    await flush();
    expect(alpha.getExposes().active.get()).toBe(true);
    expect(editor.value).toBe('alp');
    expect(root.getExposes().activeCompletion.get()).toBe('Alpha');

    // Keyboard preview again then Escape closes and restores 'alp'
    await pressKey(editor, 'ArrowDown');
    expect(editor.value).toBe('Alpine');
    await pressKey(editor, 'Escape');
    expect(root.getExposes().open.get()).toBe(false);
    expect(editor.value).toBe('alp');
    expect(root.getExposes().value.get()).toBe('');
    expect(root.getExposes().activeCompletion.get()).toBe('');
    expect(root.getExposes().completionPreview.get()).toBe('');

    // Controlled inputValue is never silently overwritten during inline preview
    setElementProps(root, { completionMode: 'inline', inputValue: 'alp', open: true });
    await flush();
    expect(editor.getAttribute('aria-autocomplete')).toBe('inline');
    await pressKey(editor, 'ArrowDown');
    expect(editor.value).toBe('alp');
    expect(root.getExposes().activeCompletion.get()).toBe('Alpha');
    expect(root.getExposes().completionPreview.get()).toBe('Alpha');

    setElementProps(root, { completionMode: 'none' });
    await flush();
    expect(editor.getAttribute('aria-autocomplete')).toBe('none');
  });

  it('keeps typed Item metadata and editor labels when empty overrides are changed live', async () => {
    const root = part('root', { a11yLabel: 'Root label' });
    const input = part('input');
    const content = part('content');
    const item = makeItem('value', { textValue: '', completionText: '' });
    content.append(item);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    expect(editor.getAttribute('aria-label')).toBe('Root label');
    const snapshot = () => item.getExposes().getCollectionItem();
    const original = snapshot();
    expect(original).toMatchObject({
      value: 'value',
      text: 'value',
      completion: 'value',
      index: 0,
      total: 1,
    });
    setElementProps(input, { a11yLabel: 'Editor label' });
    setElementProps(item, { value: 'value', textValue: 'Display', completionText: '' });
    await flush();
    expect(editor.getAttribute('aria-label')).toBe('Editor label');
    expect(snapshot()).toMatchObject({ id: original.id, text: 'Display', completion: 'Display' });
    setElementProps(item, { value: 'value', textValue: '', completionText: '@value' });
    setElementProps(input, { a11yLabel: '' });
    await flush();
    expect(input.querySelector('input')).toBe(editor);
    expect(editor.getAttribute('aria-label')).toBe('Root label');
    expect(snapshot()).toMatchObject({
      id: original.id,
      text: 'value',
      completion: '@value',
      index: 0,
      total: 1,
    });
  });

  it('commits Item completionText separately from textValue and reports completionText on valueChange', async () => {
    const root = part('root');
    const input = part('input', { a11yLabel: 'Assignee' });
    const content = part('content');
    const alice = makeItem('alice', {
      textValue: 'Alice Chen (@alice)',
      completionText: '@alice',
      keywords: 'maintainer',
    });
    content.append(alice);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const changes: any[] = [];
    root.addEventListener('valueChange', (e) => changes.push((e as CustomEvent).detail));

    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();
    await typeInput(editor, 'maintainer');
    expect(root.getExposes().visibleCount.get()).toBe(1);
    await pressKey(editor, 'ArrowDown');
    await pressKey(editor, 'Enter');

    expect(root.getExposes().value.get()).toBe('@alice');
    expect(root.getExposes().inputValue.get()).toBe('@alice');
    expect(editor.value).toBe('@alice');
    expect(changes).toEqual([
      {
        value: '@alice',
        textValue: 'Alice Chen (@alice)',
        completionText: '@alice',
        reason: 'keyboard',
      },
    ]);
  });

  it('completes token and prefixed @mention spans at the caret, tracks selectionchange, and stays safe during IME', async () => {
    const root = part('root', {
      completionMode: 'both',
      completionTarget: 'token',
      completionDelimiter: ' ',
      completionPrefix: '@',
    });
    const input = part('input', { a11yLabel: 'Message' });
    const content = part('content');
    const alice = makeItem('alice', { textValue: 'Alice Chen', completionText: '@alice' });
    const bob = makeItem('bob', { textValue: 'Bob Wu', completionText: '@bob' });
    content.append(alice, bob);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();

    // Plain text without '@' prefix does not open or match suggestions
    await typeInput(editor, 'Hello world');
    expect(root.getExposes().open.get()).toBe(false);
    expect(root.getExposes().visibleCount.get()).toBe(0);
    expect(root.getExposes().completionQuery.get()).toBe('');

    // Editing an '@al' token in the middle of a sentence opens and filters only on 'al'
    await typeInput(editor, 'Hello @al team', 9);
    expect(root.getExposes().open.get()).toBe(true);
    expect(root.getExposes().completionQuery.get()).toBe('al');
    expect(root.getExposes().visibleCount.get()).toBe(1);

    // Inline preview replaces ONLY the '@al' span while preserving surrounding text
    await pressKey(editor, 'ArrowDown');
    expect(editor.value).toBe('Hello @alice team');
    expect(root.getExposes().completionPreview.get()).toBe('Hello @alice team');

    // Escape restores the original sentence
    await pressKey(editor, 'Escape');
    expect(editor.value).toBe('Hello @al team');

    // Moving caret away from '@al' via selectionchange keeps target inactive
    await typeInput(editor, 'Hello @al team', 9);
    expect(root.getExposes().open.get()).toBe(true);
    editor.setSelectionRange(2, 2);
    editor.dispatchEvent(new Event('selectionchange', { bubbles: true }));
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
    expect(root.getExposes().completionQuery.get()).toBe('');

    // IME composing never commits or mutates completion target
    await typeInput(editor, 'Hello @al team', 9);
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: 'a' }));
    await flush();
    await pressKey(editor, 'ArrowDown');
    await pressKey(editor, 'Enter');
    expect(root.getExposes().value.get()).toBe('');
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'al' }));
    await flush();

    // Committing after IME ends replaces ONLY '@al'
    await pressKey(editor, 'ArrowDown');
    await pressKey(editor, 'Enter');
    expect(root.getExposes().value.get()).toBe('Hello @alice team');
    expect(root.getExposes().inputValue.get()).toBe('Hello @alice team');
    expect(editor.value).toBe('Hello @alice team');
  });

  it('supports comma-delimited token targets without prefix', async () => {
    const root = part('root', {
      completionTarget: 'token',
      completionDelimiter: ',',
    });
    const input = part('input', { a11yLabel: 'Tags' });
    const content = part('content');
    content.append(
      makeItem('react', { textValue: 'React' }),
      makeItem('vue', { textValue: 'Vue' })
    );
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();
    await typeInput(editor, 'React, vu', 9);
    expect(root.getExposes().completionQuery.get()).toBe('vu');
    expect(root.getExposes().visibleCount.get()).toBe(1);
    await pressKey(editor, 'ArrowDown');
    await pressKey(editor, 'Enter');
    expect(root.getExposes().inputValue.get()).toBe('React, Vue');
  });

  it('supports multiline autocompleteTextarea and asAutocompleteTextarea with native closed-state keys and open-state token completion', async () => {
    adapt(
      definePrototype({
        name: 'test-ac-hook-textarea',
        modules: asAutocompleteTextarea.modules,
        setup() {
          asAutocompleteTextarea();
          return () => null;
        },
      }) as Prototype<any>
    );

    for (const tagName of ['base-autocomplete-textarea', 'test-ac-hook-textarea']) {
      const root = part('root', {
        completionTarget: 'token',
        completionDelimiter: ' ',
        completionPrefix: '@',
      });
      const textareaPart = document.createElement(tagName) as PublicElement;
      setElementProps(textareaPart, { a11yLabel: 'Multiline note', rows: 4, wrap: 'hard' });
      const content = part('content');
      const alice = makeItem('alice', { textValue: 'Alice', completionText: '@alice' });
      content.append(alice);
      root.append(textareaPart, content);
      roots.add(root);
      document.body.append(root);
      await flush();

      const editor = textareaPart.querySelector('textarea')!;
      expect(editor).toBeInstanceOf(HTMLTextAreaElement);
      expect(Number(editor.rows)).toBe(4);
      expect(editor.wrap).toBe('hard');
      expect(editor.getAttribute('role')).toBe('combobox');
      editor.focus();
      await flush();

      // Closed multiline textarea preserves native Enter and ArrowDown without preventing default
      const closedArrow = await pressKey(editor, 'ArrowDown');
      expect(closedArrow.defaultPrevented).toBe(false);
      expect(root.getExposes().open.get()).toBe(false);
      const closedEnter = await pressKey(editor, 'Enter');
      expect(closedEnter.defaultPrevented).toBe(false);

      // Typing '@al' on line 2 opens suggestions and replaces only line 2's '@al' token
      await typeInput(editor, 'First line\n@al', 14);
      expect(root.getExposes().open.get()).toBe(true);
      expect(root.getExposes().completionQuery.get()).toBe('al');

      // Enter with no active item in open multiline textarea does NOT hijack newline
      const openUnselectedEnter = await pressKey(editor, 'Enter');
      expect(openUnselectedEnter.defaultPrevented).toBe(false);

      // ArrowDown + Enter commits active item and replaces ONLY '@al'
      const openArrow = await pressKey(editor, 'ArrowDown');
      expect(openArrow.defaultPrevented).toBe(true);
      const openCommitEnter = await pressKey(editor, 'Enter');
      expect(openCommitEnter.defaultPrevented).toBe(true);
      expect(root.getExposes().inputValue.get()).toBe('First line\n@alice');
      expect(editor.value).toBe('First line\n@alice');
    }
  });

  it('preserves active descendant and inline preview when controlled open rejects Escape', async () => {
    const openRequests: Array<{ open: boolean; reason: string }> = [];
    const root = part('root', { completionMode: 'both', open: true });
    root.addEventListener('openChange', (e) => {
      openRequests.push((e as CustomEvent).detail);
    });
    const input = part('input', { a11yLabel: 'Controlled open autocomplete' });
    const content = part('content');
    const alpha = makeItem('alpha', { textValue: 'Alpha Framework', completionText: 'Alpha' });
    const alpine = makeItem('alpine', { textValue: 'Alpine JS', completionText: 'Alpine' });
    content.append(alpha, alpine);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();
    await typeInput(editor, 'alp');
    await pressKey(editor, 'ArrowDown');

    expect(editor.getAttribute('aria-activedescendant')).toBe(alpha.id);
    expect(alpha.getExposes().active.get()).toBe(true);
    expect(editor.value).toBe('Alpha');
    expect(root.getExposes().activeCompletion.get()).toBe('Alpha');
    expect(root.getExposes().completionPreview.get()).toBe('Alpha');

    // Controlled owner rejects Escape -> active descendant and inline preview remain intact
    await pressKey(editor, 'Escape');
    expect(openRequests).toEqual([{ open: false, reason: 'escape' }]);
    expect(root.getExposes().open.get()).toBe(true);
    expect(editor.getAttribute('aria-activedescendant')).toBe(alpha.id);
    expect(alpha.getExposes().active.get()).toBe(true);
    expect(editor.value).toBe('Alpha');
    expect(root.getExposes().activeCompletion.get()).toBe('Alpha');
    expect(root.getExposes().completionPreview.get()).toBe('Alpha');

    // Owner later closes -> active and inline preview clear and editor restores typed query
    setElementProps(root, { completionMode: 'both', open: false });
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
    expect(editor.getAttribute('aria-activedescendant')).toBeNull();
    expect(alpha.getExposes().active.get()).toBe(false);
    expect(editor.value).toBe('alp');
    expect(root.getExposes().activeCompletion.get()).toBe('');
    expect(root.getExposes().completionPreview.get()).toBe('');
  });

  it('preserves active token, completionQuery, and filtered list when controlled inputValue rejects token selection', async () => {
    const valueRequests: Array<Record<string, unknown>> = [];
    const root = part('root', {
      completionMode: 'list',
      completionTarget: 'token',
      completionDelimiter: ' ',
      completionPrefix: '@',
      inputValue: '@al @bo',
      open: true,
    });
    root.addEventListener('valueChange', (e) => {
      valueRequests.push((e as CustomEvent).detail);
    });
    const input = part('input', { a11yLabel: 'Controlled mentions' });
    const content = part('content');
    const alice = makeItem('alice', {
      textValue: 'Alice Long',
      completionText: '@alice-long',
    });
    const bob = makeItem('bob', {
      textValue: 'Bob',
      completionText: '@bo',
    });
    content.append(alice, bob);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    editor.focus();
    editor.setSelectionRange(3, 3);
    editor.dispatchEvent(new Event('selectionchange', { bubbles: true }));
    await flush();

    expect(root.getExposes().completionQuery.get()).toBe('al');
    expect(root.getExposes().visibleCount.get()).toBe(1);
    expect(alice.getExposes().visible.get()).toBe(true);
    expect(bob.getExposes().visible.get()).toBe(false);
    expect(bob.getExposes().selected.get()).toBe(false);

    // Select alice while controlled owner rejects both inputValue and open updates
    await pressKey(editor, 'ArrowDown');
    expect(root.getExposes().completionPreview.get()).toBe('@alice-long @bo');
    await pressKey(editor, 'Enter');

    expect(valueRequests).toEqual([
      {
        value: '@alice-long @bo',
        textValue: 'Alice Long',
        completionText: '@alice-long',
        reason: 'keyboard',
      },
    ]);
    expect(root.getExposes().inputValue.get()).toBe('@al @bo');
    expect(root.getExposes().completionQuery.get()).toBe('al');
    expect(root.getExposes().visibleCount.get()).toBe(1);
    expect(alice.getExposes().visible.get()).toBe(true);
    expect(bob.getExposes().visible.get()).toBe(false);
    expect(bob.getExposes().selected.get()).toBe(false);
    expect(root.getExposes().completionPreview.get()).toBe('@alice-long @bo');
  });
});
