import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { fieldRoot } from '@proto.ui/prototypes-base/field';
import { numberFieldRoot, numberFieldInput, numberFieldControl } from '../src/number-field';

for (const prototype of [fieldRoot, numberFieldRoot, numberFieldInput, numberFieldControl])
  AdaptToWebComponent(prototype);

type Host = HTMLElement & { getExposes(): any };
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const tokens = (node: HTMLElement) => (node.getAttribute('data-pui-style') ?? '').split(/\s+/);

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Brutalist Number Field authored visual state', () => {
  it('updates focus and availability on the same native editor without owning its value', async () => {
    const root = document.createElement(numberFieldRoot.name) as Host;
    const input = document.createElement(numberFieldInput.name) as Host;
    setElementProps(root, { value: 12 });
    root.append(input);
    document.body.append(root);
    await flush();
    const editor = input.querySelector<HTMLInputElement>('input')!;
    expect(editor).not.toBeNull();
    expect(input.querySelectorAll('input')).toHaveLength(1);
    expect(editor.value).toBe('12');

    input.getExposes().focusSelf({ reason: 'keyboard' });
    await flush();
    expect(tokens(editor)).toContain('ring-2');
    expect(tokens(editor)).toContain('forced-colors-focus-outline');
    editor.blur();
    await flush();
    expect(tokens(editor)).not.toContain('ring-2');

    for (const disabled of [false, true, false]) {
      setElementProps(root, { value: 12, readOnly: true, disabled });
      await flush();
      expect(input.querySelector('input')).toBe(editor);
      expect(editor.disabled).toBe(disabled);
      expect(editor.readOnly).toBe(true);
      expect(tokens(editor).includes('opacity-50')).toBe(disabled);
      expect(tokens(editor).includes('bg-muted')).toBe(!disabled);
      expect(editor.value).toBe('12');
    }
    setElementProps(root, { value: 24, disabled: false, readOnly: false });
    await flush();
    expect(editor.value).toBe('24');
    expect(tokens(editor)).not.toContain('bg-muted');
    expect(tokens(editor)).not.toContain('cursor-not-allowed');
  });

  it('paints and clears Field invalid state while Base remains the single validation owner', async () => {
    const field = document.createElement(fieldRoot.name) as Host;
    const root = document.createElement(numberFieldRoot.name) as Host;
    const control = document.createElement(numberFieldControl.name) as Host;
    setElementProps(field, { required: true, validationMode: 'onChange' });
    setElementProps(root, { defaultValue: null, allowEmpty: true });
    root.append(control);
    field.append(root);
    document.body.append(field);
    await flush();
    const editor = control.querySelector<HTMLInputElement>('input')!;
    expect(control.querySelectorAll('input')).toHaveLength(1);
    expect(editor.required).toBe(true);
    field.getExposes().validate();
    await flush();
    expect(field.getExposes().invalid.get()).toBe(true);
    expect(control.getExposes().invalid.get()).toBe(true);
    expect(tokens(editor)).toContain('border-destructive');
    expect(tokens(editor)).toContain('ring-destructive/40');

    root.getExposes().requestValue(7);
    await flush();
    expect(control.querySelector('input')).toBe(editor);
    expect(editor.value).toBe('7');
    expect(field.getExposes().invalid.get()).toBe(false);
    expect(tokens(editor)).not.toContain('border-destructive');
    expect(tokens(editor)).not.toContain('ring-destructive/40');
  });
});
