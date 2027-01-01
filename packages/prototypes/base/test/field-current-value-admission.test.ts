import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { fieldRoot, fieldControl } from '../src/field';
for (const prototype of [fieldRoot, fieldControl]) AdaptToWebComponent(prototype);
const flush = async () => {
  for (let i = 0; i < 24; i++) await Promise.resolve();
};
async function fixture(controlProps = { defaultValue: 'initial' }, rootProps = {}) {
  const root = document.createElement('base-field-root') as any,
    control = document.createElement('base-field-control') as any;
  setElementProps(root, { externalValidation: true, validationMode: 'manual', ...rootProps });
  setElementProps(control, controlProps);
  root.append(control);
  document.body.append(root);
  for (let i = 0; i < 25 && !control.querySelector('input'); i++) {
    await flush();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  const editor = control.querySelector('input') as HTMLInputElement;
  expect(editor).toBeTruthy();
  return { root, control, editor, api: root.getExposes(), controlApi: control.getExposes() };
}
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
describe('Field PR review canonical change and result admission', () => {
  it('accepts an uncontrolled change-only canonical value and retires validation of the old value', async () => {
    const f = await fixture();
    const request = f.api.validate();
    const changes: unknown[] = [];
    f.control.addEventListener('change', (event: CustomEvent) => changes.push(event.detail));
    f.editor.value = 'committed';
    f.editor.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await flush();
    expect(changes).toEqual([{ value: 'committed' }]);
    expect(f.controlApi.value.get()).toBe('committed');
    expect(f.api.dirty.get()).toBe(true);
    expect(f.api.filled.get()).toBe(true);
    expect(f.api.resolveValidation(request, { invalid: true })).toBe(false);
    const next = f.api.validate();
    expect(next).not.toBe(request);
  });
  it('reports empty change-only values and applies explicit onChange validation', async () => {
    const f = await fixture(
      { defaultValue: 'initial' },
      { required: true, validationMode: 'onChange', externalValidation: false }
    );
    f.editor.value = '';
    f.editor.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await flush();
    expect(f.controlApi.value.get()).toBe('');
    expect(f.api.filled.get()).toBe(false);
    expect(f.api.invalid.get()).toBe(true);
  });
  it('reports a controlled owner acceptance after the change callback and preserves rejection', async () => {
    const f = await fixture({ value: 'owner' } as any);
    const request = f.api.validate();
    f.editor.value = 'rejected';
    f.editor.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await flush();
    expect(f.controlApi.value.get()).toBe('owner');
    expect(f.api.resolveValidation(request, { invalid: false })).toBe(true);
    const next = f.api.validate();
    f.control.addEventListener('change', (event: CustomEvent) =>
      setElementProps(f.control, { value: event.detail.value })
    );
    f.editor.value = 'accepted';
    f.editor.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await flush();
    expect(f.controlApi.value.get()).toBe('accepted');
    expect(f.api.dirty.get()).toBe(true);
    expect(f.api.resolveValidation(next, { invalid: true })).toBe(false);
  });
});
