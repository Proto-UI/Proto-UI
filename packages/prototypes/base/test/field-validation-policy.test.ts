import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  fieldRoot,
  fieldControl,
  fieldLabel,
  fieldDescription,
  fieldError,
  fieldValidity,
  asFieldControl,
} from '../src/field';
for (const proto of [
  fieldRoot,
  fieldControl,
  fieldLabel,
  fieldDescription,
  fieldError,
  fieldValidity,
])
  AdaptToWebComponent(proto);
const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};
async function until(predicate: () => boolean) {
  for (let i = 0; i < 25; i++) {
    await flush();
    if (predicate()) return;
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
  }
  throw Error('Field did not settle.');
}
function part(role: string, props: Record<string, unknown> = {}) {
  const el = document.createElement(`base-field-${role}`) as any;
  setElementProps(el, props);
  return el;
}
function fixture(props: Record<string, unknown> = {}, controlProps: Record<string, unknown> = {}) {
  const root = part('root', props),
    control = part('control', controlProps),
    label = part('label'),
    description = part('description'),
    error = part('error'),
    validity = part('validity');
  label.textContent = 'Account name';
  description.textContent = 'Shown on your profile';
  root.append(label, control, description, error, validity);
  const requests: any[] = [],
    results: any[] = [];
  root.addEventListener('validationRequest', (e: CustomEvent) => requests.push(e.detail));
  root.addEventListener('validityChange', (e: CustomEvent) => results.push(e.detail));
  return { root, control, label, description, error, validity, requests, results };
}
function editor(f: ReturnType<typeof fixture>) {
  return (f.control.shadowRoot?.querySelector('input') ??
    f.control.querySelector('input')) as HTMLInputElement;
}
async function mount(f: ReturnType<typeof fixture>) {
  document.body.append(f.root);
  await until(() => !!editor(f));
  return f;
}
function pointerClick(el: HTMLElement) {
  el.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1, button: 0 })
  );
  el.dispatchEvent(
    new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 1, button: 0 })
  );
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, composed: true, button: 0, detail: 1 })
  );
}
async function input(f: ReturnType<typeof fixture>, value: string) {
  const e = editor(f);
  e.value = value;
  e.dispatchEvent(
    new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value })
  );
  await flush();
}
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
describe('Field validation policy transitions', () => {
  it('invalidates pending validation when Control readonly changes in either direction', async () => {
    const f = await mount(fixture({ externalValidation: true }, { defaultValue: 'same' }));
    const root = f.root.getExposes();
    const editableRequest = root.validate();
    setElementProps(f.control, { defaultValue: 'same', readOnly: true });
    await flush();
    expect(root.resolveValidation(editableRequest, { invalid: true })).toBe(false);
    const readonlyRequest = root.validate();
    expect(readonlyRequest).not.toBeNull();
    expect(root.pending.get()).toBe(true);
    setElementProps(f.control, { defaultValue: 'same', readOnly: false });
    await flush();
    expect(editor(f).readOnly).toBe(false);
    expect(root.resolveValidation(readonlyRequest, { invalid: true })).toBe(false);
    expect(root.pending.get()).toBe(false);
  });
});

describe('Field change-only controlled editor ownership', () => {
  it.each(['reject', 'accept', 'replace'] as const)(
    'keeps physical editor and Field canonical value aligned when the owner chooses to %s',
    async (response) => {
      const f = await mount(fixture({ externalValidation: true }, { value: 'owner' }));
      const seen: string[] = [];
      f.control.addEventListener('change', (e: CustomEvent<{ value: string }>) => {
        seen.push(e.detail.value);
        if (response !== 'reject')
          setElementProps(f.control, {
            value: response === 'accept' ? e.detail.value : 'replacement',
          });
      });
      const target = editor(f);
      target.focus();
      target.value = 'candidate';
      target.setSelectionRange(3, 3);
      target.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      await flush();
      const expected =
        response === 'reject' ? 'owner' : response === 'accept' ? 'candidate' : 'replacement';
      expect(seen).toEqual(['candidate']);
      expect(target.value).toBe(expected);
      expect(f.control.getExposes().value.get()).toBe(expected);
      f.root.getExposes().validate();
      await flush();
      expect(f.requests.at(-1).value).toBe(expected);
      if (response === 'accept') {
        expect(target.selectionStart).toBe(3);
        expect(target.selectionEnd).toBe(3);
      }
    }
  );
});
