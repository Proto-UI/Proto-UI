import { afterEach, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  asFieldCheckbox,
  asFieldLabel,
  asFieldTextControl,
  fieldRoot,
  type FieldControlProps,
  type FieldControlExposes,
} from '../src/field';
import * as shadcn from '../../shadcn/src/field';
import * as neo from '../../brutalist/src/field';
import * as bootstrap from '../../duostrap/src/field';
import * as liquid from '../../liquid-glass/src/field';
let captured: ReturnType<typeof asFieldTextControl>;
const control = definePrototype<FieldControlProps, FieldControlExposes>({
  name: 'test-field-nested-consumer',
  modules: asFieldTextControl.modules,
  setup() {
    captured = asFieldTextControl();
    return captured.render;
  },
});
AdaptToWebComponent(fieldRoot);
AdaptToWebComponent(control);
for (const group of [shadcn, neo, bootstrap, liquid]) {
  AdaptToWebComponent(group.fieldRoot);
  AdaptToWebComponent(group.fieldControl);
}
const flush = async () => {
  for (let n = 0; n < 30; n++) await Promise.resolve();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
it('asFieldCheckbox 向外层样式消费者提供随 Field 更新的策略状态', async () => {
  let handle!: ReturnType<typeof asFieldCheckbox>;
  const checkbox = definePrototype({
    name: 'test-field-checkbox-consumer',
    modules: asFieldCheckbox.modules,
    setup() {
      handle = asFieldCheckbox();
      return handle.render;
    },
  });
  AdaptToWebComponent(checkbox);
  const root = document.createElement(fieldRoot.name);
  root.append(document.createElement(checkbox.name));
  document.body.append(root);
  await flush();
  const state = handle.stateHandles!;
  expect(state.disabled.get()).toBe(false);
  expect(state.readOnly.get()).toBe(false);
  expect(state.required.get()).toBe(false);
  setElementProps(root, { required: true, readOnly: true, disabled: true });
  await flush();
  expect(state.disabled.get()).toBe(true);
  expect(state.readOnly.get()).toBe(true);
  expect(state.required.get()).toBe(true);
});

it('公开的 asFieldLabel 组合保留调用方插槽和 Field 状态', async () => {
  let handle!: ReturnType<typeof asFieldLabel>;
  const label = definePrototype({
    name: 'test-field-label-consumer',
    modules: asFieldLabel.modules,
    setup() {
      handle = asFieldLabel();
      return handle.render;
    },
  });
  AdaptToWebComponent(label);
  const root = document.createElement(fieldRoot.name);
  const editor = document.createElement(control.name);
  const host = document.createElement(label.name);
  const content = document.createElement('span');
  content.textContent = 'Name';
  host.append(content);
  root.append(host, editor);
  document.body.append(root);
  await flush();
  expect(handle.render).toBeTypeOf('function');
  expect(host.querySelector('span')).toBe(content);
  expect(handle.stateHandles!.required.get()).toBe(false);
  setElementProps(root, { required: true, disabled: true });
  await flush();
  expect(handle.stateHandles!.required.get()).toBe(true);
  expect(handle.stateHandles!.disabled.get()).toBe(true);
  expect(host.querySelector('span')).toBe(content);
});
it('public child handle carries the one Field validity owner without flattening or extra state', async () => {
  const root = document.createElement(fieldRoot.name) as any;
  const editor = document.createElement(control.name) as any;
  setElementProps(root, { required: true, externalValidation: true, validationMode: 'manual' });
  setElementProps(editor, { defaultValue: 'Ada' });
  root.append(editor);
  document.body.append(root);
  await flush();
  for (const key of ['invalid', 'pending', 'required'])
    expect(captured.stateHandles).not.toHaveProperty(key);
  const binding = captured.getAsHookHandle?.('as-field-control');
  expect(binding).toBeDefined();
  expect(binding!.state.fieldRequired.get()).toBe(true);
  expect(binding!.state.invalid.get()).toBe(false);
  const requestId = root.getExposes().validate();
  await flush();
  expect(binding!.state.pending.get()).toBe(true);
  expect(editor.getExposes().pending.get()).toBe(true);
  root.getExposes().resolveValidation(requestId, { invalid: true, errors: ['Unavailable'] });
  await flush();
  expect(binding!.state.pending.get()).toBe(false);
  expect(binding!.state.invalid.get()).toBe(true);
  expect(editor.getExposes().invalid.get()).toBe(true);
  expect(captured.stateHandles!.value.get()).toBe('Ada');
  setElementProps(root, { invalid: false, required: false });
  await flush();
  expect(binding!.state.invalid.get()).toBe(false);
  expect(binding!.state.fieldRequired.get()).toBe(false);
  expect(captured.getAsHookHandle?.('as-field-control')).toBe(binding);
});
for (const family of ['shadcn', 'brutalist', 'duostrap', 'liquid-glass']) {
  it(`${family} invalid paint consumes the public nested Field binding on the actual editor`, async () => {
    const root = document.createElement(`${family}-field-root`) as any;
    const control = document.createElement(`${family}-field-control`) as any;
    setElementProps(control, { value: 'Owned' });
    setElementProps(root, { invalid: true, errors: ['Error'] });
    root.append(control);
    document.body.append(root);
    await flush();
    const editor = (control.shadowRoot?.querySelector('input') ??
      control.querySelector('input')) as HTMLInputElement;
    expect(editor.value).toBe('Owned');
    expect(editor.getAttribute('aria-invalid')).toBe('true');
    expect(editor.hasAttribute('data-invalid')).toBe(true);
    const tokens = (editor.getAttribute('data-pui-style') ?? '').split(/\s+/);
    if (family === 'shadcn') {
      // Invalid paint is profile-driven (nova): destructive border/ring apply
      // live while invalid instead of a data-[invalid] variant.
      expect(tokens).toContain('border-destructive');
      expect(tokens).toContain('ring-destructive/20');
      expect(tokens).toContain('ring-3');
    } else if (family === 'liquid-glass') {
      expect(tokens).toContain('border-destructive');
      expect(tokens).not.toContain('border-transparent');
    } else {
      expect(tokens).toContain(
        family === 'duostrap'
          ? 'data-[invalid]:border-[#953b39]'
          : 'data-[invalid]:border-destructive'
      );
    }
    if (family === 'duostrap') {
      // The governed light-editor recipe uses the historical error ink, not
      // the theme's low-contrast generic destructive token (2026-11-09 repair).
      expect(tokens).toContain('data-[invalid]:text-[#953b39]');
      expect(tokens).not.toContain('data-[invalid]:border-destructive');
    }
    setElementProps(root, { invalid: false });
    await flush();
    expect(editor.hasAttribute('data-invalid')).toBe(false);
    if (family === 'shadcn' || family === 'liquid-glass') {
      const cleared = (editor.getAttribute('data-pui-style') ?? '').split(/\s+/);
      expect(cleared).toContain(family === 'shadcn' ? 'border-input' : 'border-transparent');
      expect(cleared).not.toContain('border-destructive');
    }
    expect(editor.value).toBe('Owned');
  });
}
