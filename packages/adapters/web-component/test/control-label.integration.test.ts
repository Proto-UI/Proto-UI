import { afterEach, describe, expect, it, vi } from 'vitest';
import { createControlLabelRef } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps, setElementAssociations } from '../src';
import { checkboxRoot as checkbox } from '../../../prototypes/base/src/checkbox';
import { switchRoot } from '../../../prototypes/base/src/switch';
import labelRoot from '../../../prototypes/base/src/label';
import inputRoot from '../../../prototypes/base/src/input';
import textareaRoot from '../../../prototypes/base/src/textarea';
import { radioGroupRoot, radioGroupItem } from '../../../prototypes/base/src/radio-group';
AdaptToWebComponent(checkbox);
AdaptToWebComponent(switchRoot);
AdaptToWebComponent(labelRoot);
AdaptToWebComponent(inputRoot);
AdaptToWebComponent(inputRoot, { registerAs: 'test-label-shadow-input', shadow: true });
AdaptToWebComponent(textareaRoot);
AdaptToWebComponent(radioGroupRoot);
AdaptToWebComponent(radioGroupItem);
async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
function labelSurface(el: HTMLElement): HTMLElement {
  return el.querySelector<HTMLElement>('span[part="surface"]')!;
}
function pointerClick(el: HTMLElement) {
  if (el.localName === 'base-label-root') el = labelSurface(el);
  el.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 10,
      clientY: 10,
    })
  );
  el.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 10,
      clientY: 10,
    })
  );
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, composed: true, button: 0, detail: 1 })
  );
}
async function pair(
  target = 'base-checkbox-root',
  props: Record<string, unknown> = {},
  labelProps: Record<string, unknown> = {}
) {
  const ref = createControlLabelRef();
  const control = document.createElement(target) as HTMLElement & { getExposes(): any };
  const label = document.createElement('base-label-root');
  label.textContent = 'Community updates';
  setElementAssociations(control, { controlLabel: ref });
  setElementAssociations(label, { controlLabel: ref });
  setElementProps(control, props);
  setElementProps(label, labelProps);
  document.body.append(control, label);
  await flush();
  return { ref, control, label, exposes: control.getExposes() };
}
describe('Web Component independent Control Label association', () => {
  it('keeps one document focus history as Control Label binds and releases on a mounted view', async () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const activeFocusListeners = () => {
      const active = new Set(
        add.mock.calls
          .filter(([type, , capture]) => type === 'focusin' && capture === true)
          .map(([, callback]) => callback)
      );
      for (const [type, callback, capture] of remove.mock.calls) {
        if (type === 'focusin' && capture === true) active.delete(callback);
      }
      return active.size;
    };
    const control = document.createElement('base-input-root');
    try {
      document.body.append(control);
      await flush();
      const editor = control.querySelector('input');
      expect(editor).not.toBeNull();
      expect(activeFocusListeners()).toBe(1);

      setElementAssociations(control, { controlLabel: createControlLabelRef() });
      await flush();
      expect(activeFocusListeners()).toBe(1);

      setElementAssociations(control, {});
      await flush();
      expect(control.querySelector('input')).toBe(editor);
      expect(activeFocusListeners()).toBe(1);

      control.remove();
      await flush();
      expect(activeFocusListeners()).toBe(0);
    } finally {
      control.remove();
      await flush();
      add.mockRestore();
      remove.mockRestore();
    }
  });

  it.each(['base-input-root', 'base-textarea-root'])(
    'labels and focuses %s without changing its editor value',
    async (target) => {
      const f = await pair(target, { defaultValue: 'Keep useful text', readOnly: true });
      const signals: unknown[] = [];
      f.control.addEventListener('valueChange', (e) => signals.push(e));
      expect(f.control.querySelector('input,textarea')?.getAttribute('aria-labelledby')).toBe(
        labelSurface(f.label).id
      );
      pointerClick(f.label);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(document.activeElement).toBe(f.control.querySelector('input,textarea'));
      expect(f.exposes.value.get()).toBe('Keep useful text');
      expect(signals).toEqual([]);
    }
  );
  it('does not associate an outer Label with an editor inside a separate ShadowRoot', async () => {
    const f = await pair('test-label-shadow-input');
    const editor = f.control.shadowRoot!.querySelector('input')!;
    expect(editor.hasAttribute('aria-labelledby')).toBe(false);
    pointerClick(f.label);
    expect(f.control.shadowRoot!.activeElement).not.toBe(editor);
  });
  it('admits the same physical editor scope and withdraws again when its Label leaves', async () => {
    const f = await pair('test-label-shadow-input');
    const shadow = f.control.shadowRoot!;
    const editor = shadow.querySelector('input')!;
    shadow.append(f.label);
    await flush();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(editor.getAttribute('aria-labelledby')).toBe(labelSurface(f.label).id);
    pointerClick(f.label);
    expect(shadow.activeElement).toBe(editor);
    editor.blur();
    document.body.append(f.label);
    await flush();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(editor.hasAttribute('aria-labelledby')).toBe(false);
    const focus = vi.spyOn(editor, 'focus');
    try {
      pointerClick(f.label);
      expect(focus).not.toHaveBeenCalled();
    } finally {
      focus.mockRestore();
    }
  });
  it('respects an explicit Text Control name while allowing activation-only association', async () => {
    const f = await pair(
      'base-input-root',
      { ariaLabel: 'Explicit accessible name' },
      { naming: false }
    );
    pointerClick(f.label);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const input = f.control.querySelector('input')!;
    expect(input.getAttribute('aria-label')).toBe('Explicit accessible name');
    expect(input.hasAttribute('aria-labelledby')).toBe(false);
    expect(document.activeElement).toBe(input);
  });
  it('requests Radio selection once through the group owner', async () => {
    const group = document.createElement('base-radio-group-root') as HTMLElement & {
      getExposes(): any;
      update(): void;
    };
    setElementProps(group, { defaultValue: 'a' });
    const first = document.createElement('base-radio-group-item');
    const second = document.createElement('base-radio-group-item');
    setElementProps(first, { value: 'a' });
    setElementProps(second, { value: 'b' });
    const label = document.createElement('base-label-root');
    label.textContent = 'Option B';
    const ref = createControlLabelRef();
    setElementAssociations(second, { controlLabel: ref });
    setElementAssociations(label, { controlLabel: ref });
    group.append(first, second, label);
    document.body.append(group);
    await flush();
    const changes: unknown[] = [];
    group.addEventListener('valueChange', (e) => changes.push((e as CustomEvent).detail));
    pointerClick(label);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(group.getExposes().value.get()).toBe('b');
    expect(changes).toEqual([{ value: 'b' }]);
    expect(second.getAttribute('aria-labelledby')).toBe(labelSurface(label).id);
    expect(document.activeElement).toBe(second);
    pointerClick(label);
    expect(changes).toEqual([{ value: 'b' }]);
    setElementProps(group, { value: 'a' });
    group.update();
    setElementProps(label, { activation: false });
    (label as HTMLElement & { update(): void }).update();
    await flush();
    first.focus();
    pointerClick(label);
    expect(group.getExposes().value.get()).toBe('a');
    expect(document.activeElement).toBe(first);
    expect(changes).toHaveLength(1);
    expect(second.getAttribute('aria-labelledby')).toBe(labelSurface(label).id);
    setElementProps(label, {});
    (label as HTMLElement & { update(): void }).update();
    await flush();
    pointerClick(label);
    // A controlled owner can refuse the proposal, while ordinary focus moves.
    expect(group.getExposes().value.get()).toBe('a');
    expect(document.activeElement).toBe(second);
    expect(changes).toEqual([{ value: 'b' }, { value: 'b' }]);
    setElementProps(group, { value: 'b' });
    group.update();
    await flush();
    expect(group.getExposes().value.get()).toBe('b');
  });
  it.each(['base-checkbox-root', 'base-switch-root'])(
    'names and activates %s through the real independent Label',
    async (target) => {
      const f = await pair(target);
      const changes: unknown[] = [];
      f.control.addEventListener('checkedChange', (event) =>
        changes.push((event as CustomEvent).detail)
      );
      expect(labelSurface(f.label).id).not.toBe('');
      expect(f.control.getAttribute('aria-labelledby')).toBe(labelSurface(f.label).id);
      expect(labelSurface(f.label).hasAttribute('tabindex')).toBe(false);
      expect(labelSurface(f.label).hasAttribute('role')).toBe(false);
      pointerClick(f.label);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(f.exposes.checked.get()).toBe(true);
      expect(changes).toHaveLength(1);
      pointerClick(f.control);
      expect(f.exposes.checked.get()).toBe(false);
      expect(changes).toHaveLength(2);
    }
  );
  it('preserves disabled naming but suppresses label activation', async () => {
    const f = await pair('base-checkbox-root', { disabled: true });
    pointerClick(f.label);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(f.exposes.checked.get()).toBe(false);
    expect(f.control.getAttribute('aria-labelledby')).toBe(labelSurface(f.label).id);
  });
  it('proposes a controlled change without taking value ownership', async () => {
    const f = await pair('base-checkbox-root', { checked: false });
    const changes: unknown[] = [];
    f.control.addEventListener('checkedChange', (e) => changes.push((e as CustomEvent).detail));
    pointerClick(f.label);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(f.exposes.checked.get()).toBe(false);
    expect(changes).toEqual([{ checked: true, indeterminate: false }]);
  });
  it.each(['base-checkbox-root', 'base-switch-root'])(
    'stops %s activation if focus synchronously detaches its Label',
    async (target) => {
      const f = await pair(target);
      const changes: unknown[] = [];
      f.control.addEventListener('checkedChange', (event) => changes.push(event));
      f.control.addEventListener('focus', () => f.label.remove());
      pointerClick(f.label);
      expect(f.exposes.checked.get()).toBe(false);
      expect(changes).toEqual([]);
    }
  );
  it.each(['base-checkbox-root', 'base-switch-root'])(
    'stops %s outward effects when an exposed-state subscriber detaches its Label',
    async (target) => {
      const f = await pair(target);
      const changes: unknown[] = [];
      f.control.addEventListener('checkedChange', (event) => changes.push(event));
      const off = f.exposes.checked.subscribe(() => f.label.remove());
      try {
        pointerClick(f.label);
        expect(f.exposes.checked.get()).toBe(true);
        expect(changes).toEqual([]);
      } finally {
        off();
      }
    }
  );
  it.each(['base-input-root', 'base-textarea-root'])(
    'keeps disabled %s named without focusing its editor',
    async (target) => {
      const f = await pair(target, { disabled: true, defaultValue: 'Preserved' });
      const editor = f.control.querySelector('input,textarea')!;
      pointerClick(f.label);
      expect(document.activeElement).not.toBe(editor);
      expect(editor.getAttribute('aria-labelledby')).toBe(labelSurface(f.label).id);
      expect(f.exposes.value.get()).toBe('Preserved');
    }
  );
  it('keeps a controlled Switch proposal under its owner', async () => {
    const f = await pair('base-switch-root', { checked: false });
    const changes: unknown[] = [];
    f.control.addEventListener('checkedChange', (event) =>
      changes.push((event as CustomEvent).detail)
    );
    pointerClick(f.label);
    expect(f.exposes.checked.get()).toBe(false);
    expect(changes).toEqual([{ checked: true }]);
  });
  it('clears mixed state through the same Checkbox operation', async () => {
    const f = await pair('base-checkbox-root', { defaultIndeterminate: true });
    pointerClick(f.label);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(f.exposes.checked.get()).toBe(true);
    expect(f.exposes.indeterminate.get()).toBe(false);
  });
  it.each(['base-checkbox-root', 'base-switch-root'])(
    'keeps a naming-only %s label passive',
    async (target) => {
      const f = await pair(target, {}, { activation: false });
      pointerClick(f.label);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(f.exposes.checked.get()).toBe(false);
      expect(labelSurface(f.label).getAttribute('data-pui-style') ?? '').not.toContain(
        'select-none'
      );
      expect(f.control.getAttribute('aria-labelledby')).toBe(labelSurface(f.label).id);
    }
  );
  it.each(['base-input-root', 'base-textarea-root'])(
    'keeps naming-only %s from requesting editor focus',
    async (target) => {
      const f = await pair(target, { defaultValue: 'Preserved' }, { activation: false });
      const editor = f.control.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        'input,textarea'
      )!;
      const focus = vi.spyOn(editor, 'focus');
      try {
        pointerClick(f.label);
        expect(focus).not.toHaveBeenCalled();
        expect(editor.getAttribute('aria-labelledby')).toBe(labelSurface(f.label).id);
        expect(f.exposes.value.get()).toBe('Preserved');
      } finally {
        focus.mockRestore();
      }
    }
  );
  it.each(['item', 'group'])(
    'keeps a default Label inert for a disabled Radio %s',
    async (scope) => {
      const group = document.createElement('base-radio-group-root') as HTMLElement & {
        getExposes(): any;
      };
      setElementProps(group, { defaultValue: 'a', disabled: scope === 'group' });
      const first = document.createElement('base-radio-group-item');
      const second = document.createElement('base-radio-group-item');
      setElementProps(first, { value: 'a' });
      setElementProps(second, { value: 'b', disabled: scope === 'item' });
      const label = document.createElement('base-label-root');
      label.textContent = 'Unavailable option';
      const ref = createControlLabelRef();
      setElementAssociations(second, { controlLabel: ref });
      setElementAssociations(label, { controlLabel: ref });
      group.append(first, second, label);
      const sentinel = document.createElement('button');
      document.body.append(sentinel, group);
      await flush();
      sentinel.focus();
      const changes: unknown[] = [];
      group.addEventListener('valueChange', (event) => changes.push(event));
      pointerClick(label);
      expect(group.getExposes().value.get()).toBe('a');
      expect(document.activeElement).toBe(sentinel);
      expect(changes).toEqual([]);
      expect(second.getAttribute('aria-labelledby')).toBe(labelSurface(label).id);
    }
  );
  it('withdraws naming on Label detach and restores the current association on remount', async () => {
    const f = await pair();
    f.label.remove();
    await flush();
    expect(f.control.hasAttribute('aria-labelledby')).toBe(false);
    document.body.append(f.label);
    await flush();
    expect(f.control.getAttribute('aria-labelledby')).toBe(labelSurface(f.label).id);
    pointerClick(f.label);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(f.exposes.checked.get()).toBe(true);
  });
});
