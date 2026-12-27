import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  asCommandGroup,
  asCommandLabel,
  asCommandSeparator,
  COMMAND_GROUP_FAMILY,
  commandContent,
  commandEmpty,
  commandGroup,
  commandInput,
  commandItem,
  commandLabel,
  commandRoot,
  commandSeparator,
} from '../src/command';

type PublicElement = HTMLElement & { getExposes(): Record<string, any> };

const adapt = (proto: any) => {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto);
};

for (const proto of [
  commandRoot,
  commandInput,
  commandContent,
  commandItem,
  commandEmpty,
  commandGroup,
  commandLabel,
  commandSeparator,
]) {
  adapt(proto);
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const part = (name: string, props?: Record<string, unknown>) => {
  const el = document.createElement(`base-command-${name}`) as PublicElement;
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

describe('Base Command accessible grouping (P-BASE-COMMAND-GROUPING)', () => {
  it('binds scoped labels, hides empty groups on filter, isolates nested roots, and preserves authored mixed item order', async () => {
    expect(COMMAND_GROUP_FAMILY.debugName).toBe('base-command-group-scope');

    const root = part('root');
    const input = part('input', { a11yLabel: 'Command search' });
    const content = part('content');
    const quick = makeItem('quick', { textValue: 'Quick Action' });
    const files = makeGroup('Files');
    const openFile = makeItem('open', { textValue: 'Open File' });
    const saveFile = makeItem('save', { textValue: 'Save File', disabled: true });
    files.g.append(openFile, saveFile);
    const sep = part('separator');
    const nav = makeGroup('Navigation');
    const settings = makeItem('settings', { textValue: 'Open Settings' });
    nav.g.append(settings);

    const nestedRoot = part('root');
    const nestedInput = part('input', { a11yLabel: 'Nested command' });
    const nestedContent = part('content');
    const nestedLabel = part('label');
    nestedLabel.textContent = 'Nested Orphan';
    const nestedItem = makeItem('nested-cmd', { textValue: 'Nested Command' });
    nestedContent.append(nestedLabel, nestedItem);
    nestedRoot.append(nestedInput, nestedContent);
    nav.g.append(nestedRoot);

    const empty = part('empty');
    empty.textContent = 'No commands';
    content.append(quick, files.g, sep, nav.g, empty);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(files.g.getAttribute('role')).toBe('group');
    expect(nav.g.getAttribute('role')).toBe('group');
    expect(files.g.getAttribute('aria-labelledby')).toBe(files.l!.id);
    expect(nav.g.getAttribute('aria-labelledby')).toBe(nav.l!.id);
    expect(sep.getAttribute('aria-hidden')).toBe('true');
    expect(sep.childNodes).toHaveLength(0);

    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();
    expect(root.getExposes().activeValue.get()).toBe('quick');
    await pressKey(editor, 'ArrowDown');
    expect(root.getExposes().activeValue.get()).toBe('open');
    // Skips disabled 'save' and decorative separator
    await pressKey(editor, 'ArrowDown');
    expect(root.getExposes().activeValue.get()).toBe('settings');

    // Filter to 'settings': hides Files group, keeps Navigation visible
    await typeInput(editor, 'settings');
    expect(files.g.getExposes().visible.get()).toBe(false);
    expect(files.g.getAttribute('aria-hidden')).toBe('true');
    expect(nav.g.getExposes().visible.get()).toBe(true);
    expect(root.getExposes().activeValue.get()).toBe('settings');

    // Filter to 'Nested Command': nested Root does not keep outer Navigation visible
    await typeInput(editor, 'Nested Command');
    expect(root.getExposes().visibleCount.get()).toBe(0);
    expect(nav.g.getExposes().visible.get()).toBe(false);
    expect(empty.getExposes().visible.get()).toBe(true);
    expect(root.getExposes().activeValue.get()).toBe('');

    // Clear filter and reparent openFile into nav
    await typeInput(editor, '');
    nav.g.append(openFile);
    await flush();
    expect(files.g.getExposes().visible.get()).toBe(true); // saveFile is still in files
    saveFile.remove();
    await flush();
    expect(files.g.getExposes().visible.get()).toBe(false);
  });

  it('exports equivalent asCommandGroup, asCommandLabel, and asCommandSeparator hooks', async () => {
    for (const [name, hook, prototype] of [
      ['group', asCommandGroup, commandGroup],
      ['label', asCommandLabel, commandLabel],
      ['separator', asCommandSeparator, commandSeparator],
    ] as const) {
      adapt(
        definePrototype({
          name: `test-cmd-hook-${name}`,
          rootSurface: prototype.rootSurface!,
          setup() {
            const { render } = hook();
            expect(render).toBeTypeOf('function');
            return render;
          },
        })
      );
    }

    const root = part('root');
    const input = part('input', { a11yLabel: 'Hook command' });
    const content = part('content');
    const g = document.createElement('test-cmd-hook-group') as PublicElement;
    const l = document.createElement('test-cmd-hook-label') as PublicElement;
    l.textContent = 'Hook Commands';
    const sep = document.createElement('test-cmd-hook-separator') as PublicElement;
    sep.append(document.createElement('button'));
    g.append(l, makeItem('run', { textValue: 'Run' }));
    content.append(g, sep);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    expect(g.getAttribute('role')).toBe('group');
    expect(l.textContent).toBe('Hook Commands');
    expect(g.getAttribute('aria-labelledby')).toBe(l.id);
    expect(sep.childNodes).toHaveLength(0);
    expect(sep.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Base Command controlled and uncontrolled activeValue (P-BASE-COMMAND-CONTROLLED-ACTIVE)', () => {
  it('supports defaultActiveValue, setActiveValue, and activeValueChange in uncontrolled mode', async () => {
    const changes: Array<{ value: string; reason: string }> = [];
    const root = part('root', { defaultActiveValue: 'two' });
    root.addEventListener('activeValueChange', (e: Event) => {
      changes.push((e as CustomEvent<{ value: string; reason: string }>).detail);
    });
    const input = part('input', { a11yLabel: 'Uncontrolled command' });
    const content = part('content');
    const one = makeItem('one', { textValue: 'One' });
    const two = makeItem('two', { textValue: 'Two' });
    const three = makeItem('three', { textValue: 'Three' });
    content.append(one, two, three);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    expect(root.getExposes().activeValue.get()).toBe('two');
    expect(two.getExposes().active.get()).toBe(true);
    expect(editor.getAttribute('aria-activedescendant')).toBe(two.id);

    // Programmatic setActiveValue updates active and emits activeValueChange
    expect(root.getExposes().setActiveValue('three', 'shortcut')).toBe(true);
    await flush();
    expect(root.getExposes().activeValue.get()).toBe('three');
    expect(three.getExposes().active.get()).toBe(true);
    expect(changes.at(-1)).toEqual({ value: 'three', reason: 'shortcut' });

    // Unknown or disabled item returns false without mutating active
    expect(root.getExposes().setActiveValue('missing')).toBe(false);
    expect(root.getExposes().activeValue.get()).toBe('three');

    // Keyboard navigation updates active and emits activeValueChange
    editor.focus();
    await flush();
    await pressKey(editor, 'Home');
    expect(root.getExposes().activeValue.get()).toBe('one');
    expect(changes.at(-1)).toEqual({ value: 'one', reason: 'keyboard' });
  });

  it('enforces controlled activeValue ownership, rejects unaccepted moves, and fails closed when filtered or disabled', async () => {
    const requested: Array<{ value: string; reason: string }> = [];
    const executed: Array<{ value: string; reason: string }> = [];
    let acceptChanges = false;
    const root = part('root', { activeValue: 'two' });
    root.addEventListener('activeValueChange', (e: Event) => {
      const detail = (e as CustomEvent<{ value: string; reason: string }>).detail;
      requested.push(detail);
      if (acceptChanges) {
        setElementProps(root, { activeValue: detail.value });
      }
    });
    root.addEventListener('execute', (e: Event) => {
      executed.push((e as CustomEvent<{ value: string; reason: string }>).detail);
    });
    const input = part('input', { a11yLabel: 'Controlled command' });
    const content = part('content');
    const one = makeItem('one', { textValue: 'One' });
    const two = makeItem('two', { textValue: 'Two' });
    const three = makeItem('three', { textValue: 'Three' });
    const disabledItem = makeItem('locked', { textValue: 'Locked', disabled: true });
    content.append(one, two, three, disabledItem);
    root.append(input, content);
    roots.add(root);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input')!;
    editor.focus();
    await flush();

    expect(root.getExposes().activeValue.get()).toBe('two');
    expect(two.getExposes().active.get()).toBe(true);
    expect(editor.getAttribute('aria-activedescendant')).toBe(two.id);

    // Owner rejects ArrowDown -> emits activeValueChange('three') but keeps 'two' active
    await pressKey(editor, 'ArrowDown');
    expect(requested.at(-1)).toEqual({ value: 'three', reason: 'keyboard' });
    expect(root.getExposes().activeValue.get()).toBe('two');
    expect(two.getExposes().active.get()).toBe(true);
    expect(three.getExposes().active.get()).toBe(false);

    // Owner rejects pointer move -> emits activeValueChange('one') but keeps 'two' active
    one.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        composed: true,
        pointerType: 'mouse',
        buttons: 0,
      })
    );
    await flush();
    expect(requested.at(-1)).toEqual({ value: 'one', reason: 'pointer' });
    expect(root.getExposes().activeValue.get()).toBe('two');

    // Owner accepts changes -> ArrowDown moves to 'three' and Enter executes 'three'
    acceptChanges = true;
    await pressKey(editor, 'ArrowDown');
    expect(root.getExposes().activeValue.get()).toBe('three');
    expect(three.getExposes().active.get()).toBe(true);
    expect(editor.getAttribute('aria-activedescendant')).toBe(three.id);

    await pressKey(editor, 'Enter');
    expect(executed.at(-1)).toEqual({ value: 'three', textValue: 'Three', reason: 'keyboard' });

    // Controlled activeValue pointing to a disabled item or empty string clears active fail-closed
    setElementProps(root, { activeValue: 'locked' });
    await flush();
    expect(root.getExposes().activeValue.get()).toBe('');
    expect(editor.getAttribute('aria-activedescendant')).toBeNull();

    // Filtering out the controlled activeValue clears aria-activedescendant fail-closed
    setElementProps(root, { activeValue: 'two' });
    await flush();
    expect(root.getExposes().activeValue.get()).toBe('two');
    await typeInput(editor, 'three');
    expect(root.getExposes().activeValue.get()).toBe('');
    expect(editor.getAttribute('aria-activedescendant')).toBeNull();
    // Clearing filter restores owner's controlled activeValue 'two'
    await typeInput(editor, '');
    expect(root.getExposes().activeValue.get()).toBe('two');
    expect(editor.getAttribute('aria-activedescendant')).toBe(two.id);
  });
});
