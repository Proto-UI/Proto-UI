import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { selectContent, selectItem, selectRoot, selectTrigger } from '../src/select';
import { fieldRoot, fieldSelectTrigger } from '../src/field';
for (const p of [
  selectRoot,
  selectTrigger,
  selectContent,
  selectItem,
  fieldRoot,
  fieldSelectTrigger,
])
  AdaptToWebComponent(p as any);
const flush = () => new Promise((r) => setTimeout(r, 0));
afterEach(() => document.body.replaceChildren());
it('rejects selection at the owning Root after an already-open Field becomes readOnly', async () => {
  const field = document.createElement(fieldRoot.name),
    root = document.createElement(selectRoot.name) as any,
    trigger = document.createElement(selectTrigger.name);
  setElementProps(root, { defaultValue: 'alpha', defaultOpen: true });
  root.append(trigger);
  field.append(root);
  document.body.append(field);
  await flush();
  const api = root.getExposes(),
    value = api.value;
  expect(value.get()).toBe('alpha');
  expect(api.open.get()).toBe(true);
  setElementProps(field, { readOnly: true });
  await flush();
  expect(api.requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })).toBe(false);
  expect(value.get()).toBe('alpha');
  expect(api.value).toBe(value);
  setElementProps(field, { readOnly: false });
  await flush();
  expect(api.requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })).toBe(true);
  expect(value.get()).toBe('beta');
});
it('uses Field disabled at the actual request gate and restores local policy on provider change', async () => {
  const field = document.createElement(fieldRoot.name),
    root = document.createElement(selectRoot.name) as any,
    trigger = document.createElement(selectTrigger.name);
  root.append(trigger);
  field.append(root);
  document.body.append(field);
  await flush();
  setElementProps(field, { disabled: true });
  await flush();
  expect(
    root.getExposes().requestOpen({ open: true, reason: 'test', focusReason: 'programmatic' })
  ).toBe(false);
  expect(trigger.getAttribute('aria-disabled')).toBe('true');
  setElementProps(root, { disabled: true });
  setElementProps(field, { disabled: false });
  await flush();
  expect(
    root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
  ).toBe(false);
});
it('suppresses SelectItem select, valueChange, and close under Field or FieldTrigger readOnly', async () => {
  for (const mode of ['field', 'trigger'] as const) {
    const field = document.createElement(fieldRoot.name),
      root = document.createElement(selectRoot.name) as any,
      trigger = document.createElement(fieldSelectTrigger.name),
      content = document.createElement(selectContent.name),
      alpha = document.createElement(selectItem.name) as any,
      beta = document.createElement(selectItem.name) as any;
    setElementProps(alpha, { value: 'alpha', textValue: 'Alpha' });
    setElementProps(beta, { value: 'beta', textValue: 'Beta' });
    alpha.textContent = 'Alpha';
    beta.textContent = 'Beta';
    content.append(alpha, beta);
    setElementProps(root, { defaultValue: 'alpha', defaultOpen: true });
    if (mode === 'field') setElementProps(field, { readOnly: true });
    else setElementProps(trigger, { readOnly: true });
    root.append(trigger, content);
    field.append(root);
    document.body.append(field);
    await flush();

    const itemSelects: unknown[] = [];
    const valueChanges: unknown[] = [];
    const openChanges: unknown[] = [];
    beta.addEventListener('select', (event: Event) =>
      itemSelects.push((event as CustomEvent).detail)
    );
    root.addEventListener('valueChange', (event: Event) =>
      valueChanges.push((event as CustomEvent).detail)
    );
    root.addEventListener('openChange', (event: Event) =>
      openChanges.push((event as CustomEvent).detail)
    );

    beta.click();
    await flush();
    beta.focus();
    await flush();
    beta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();

    expect(itemSelects).toEqual([]);
    expect(valueChanges).toEqual([]);
    expect(openChanges).toEqual([]);
    expect(root.getExposes().value.get()).toBe('alpha');
    expect(root.getExposes().open.get()).toBe(true);
    field.remove();
    await flush();
  }
});
