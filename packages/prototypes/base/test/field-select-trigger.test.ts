import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { definePrototype } from '@proto.ui/core';
import { definePrototype as define04 } from '@proto.ui/core/authoring';
import fieldSelectTrigger, {
  asFieldSelectTrigger,
} from '@proto.ui/prototypes-base/field/select-trigger/proto';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field/root/proto';
import { selectRoot, selectTrigger, SELECT_CONTEXT } from '../src/select';
import type { SelectValueRequest } from '../src/select';
import {
  fieldRoot,
  fieldSelectTrigger as publicFieldSelectTrigger,
  fieldLabel,
  fieldDescription,
  fieldError,
} from '../src/field';
import type { FieldValidationRequest } from '../src/field';
it('resolves the atomic 0.4 entry to the actual Field Select Trigger', () => {
  expect(fieldSelectTrigger).toBe(publicFieldSelectTrigger);
  expect(typeof asFieldSelectTrigger).toBe('function');
});
// A real Context subscriber that reenters the Root while an outer request is
// still inside its own Context sync, before that request is delivered outward.
type SelectRootElement = HTMLElement & {
  getExposes(): {
    requestValue(request: { value: string; textValue: string; reason: string }): boolean;
  };
};
type ReentryPlan = {
  /** Canonical value the owner accepts during the outer Context sync. */
  accept?: string;
  /** The nested request the subscriber issues during the outer Context sync. */
  nested: { value: string; textValue: string };
};
let reentryTarget: SelectRootElement | null = null;
let reentryPlan: ReentryPlan | null = null;
let reentryFired = false;
const selectContextReentryProbe = definePrototype({
  name: 'field-select-context-reentry-probe',
  setup(def) {
    def.context.subscribe(SELECT_CONTEXT, (_run, next) => {
      const plan = reentryPlan;
      const target = reentryTarget;
      if (!plan || !target || reentryFired) return;
      if (next.requestReason !== 'item.select' || next.activeValue !== 'beta') return;
      reentryFired = true;
      if (plan.accept) setElementProps(target, { value: plan.accept });
      const { value, textValue } = plan.nested;
      target.getExposes().requestValue({ value, textValue, reason: 'keyboard' });
    });
  },
});
const fieldSkin = define04({
  name: 'test-authored-field-select-skin',
  setup(def) {
    const { fieldInvalid } = asFieldSelectTrigger();
    const invalid = def.derive<boolean>('skinInvalid', (read) => read.get(fieldInvalid));
    def.expose.state('skinInvalid', invalid);
    const field = def.context.consume(FIELD_CONTEXT);
    const fromRoot = def.derive<boolean>('receivedInvalid', (read) => read.get(field).invalid);
    def.expose.state('receivedInvalid', fromRoot);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

for (const p of [
  selectRoot,
  selectTrigger,
  fieldRoot,
  fieldSelectTrigger,
  fieldLabel,
  fieldDescription,
  fieldError,
  fieldSkin,
  selectContextReentryProbe,
])
  AdaptToWebComponent(p as any);
const flush = () => new Promise((r) => setTimeout(r, 0));
afterEach(() => document.body.replaceChildren());
function mount(options: { probe?: boolean; skin?: boolean } = {}) {
  const field = document.createElement(fieldRoot.name),
    root = document.createElement(selectRoot.name) as any,
    trigger = document.createElement(
      options.skin ? fieldSkin.name : fieldSelectTrigger.name
    ) as any,
    label = document.createElement(fieldLabel.name),
    description = document.createElement(fieldDescription.name),
    error = document.createElement(fieldError.name);
  label.textContent = 'Choice';
  description.textContent = 'Choose carefully';
  setElementProps(root, { defaultValue: 'alpha' });
  root.append(trigger);
  if (options.probe) root.append(document.createElement(selectContextReentryProbe.name));
  field.append(label, description, root, error);
  document.body.append(field);
  return { field, root, trigger, label, description, error };
}
it('lets an authoring skin read the same live validation as the public exposure', async () => {
  const { field, trigger } = mount({ skin: true });
  const view = trigger as HTMLElement & {
    getExposes(): Record<'skinInvalid' | 'receivedInvalid' | 'invalid', { get(): boolean }>;
  };
  for (const invalid of [false, true, false]) {
    setElementProps(field, { invalid });
    await flush();
    expect(view.getExposes().skinInvalid.get()).toBe(invalid);
    expect(view.getExposes().receivedInvalid.get()).toBe(invalid);
    expect(view.getExposes().invalid.get()).toBe(invalid);
  }
});
it('uses one canonical Field binding for invalid and relationship updates without changing selection', async () => {
  const m = mount();
  await flush();
  const value = m.root.getExposes().value;
  setElementProps(m.field, { invalid: true, errors: ['Invalid choice'] });
  await flush();
  expect(m.trigger.getAttribute('aria-invalid')).toBe('true');
  expect(m.trigger.getAttribute('aria-labelledby')).toBe(m.label.id);
  expect(m.trigger.getAttribute('aria-describedby')).toBe(m.description.id);
  expect(m.trigger.getAttribute('aria-errormessage')).toBe(m.error.id);
  expect(value.get()).toBe('alpha');
  setElementProps(m.field, { invalid: false });
  await flush();
  expect(m.trigger.getAttribute('aria-invalid')).toBe('false');
  expect(m.trigger.hasAttribute('aria-errormessage')).toBe(false);
  expect(m.root.getExposes().value).toBe(value);
});
it('gates root selection on local Field trigger readOnly without disabling keyboard focus', async () => {
  const m = mount();
  await flush();
  setElementProps(m.trigger, { readOnly: true });
  await flush();
  expect(
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
  ).toBe(false);
  expect(m.trigger.getAttribute('aria-readonly')).toBe('true');
  m.trigger.getExposes().focusSelf();
  expect(document.activeElement).toBe(m.trigger);
  setElementProps(m.trigger, { readOnly: false });
  await flush();
  expect(
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
  ).toBe(true);
  expect(m.root.getExposes().value.get()).toBe('beta');
});
it('restores disabled and required from parent without latching inherited policy as local policy', async () => {
  const m = mount();
  await flush();
  setElementProps(m.field, { disabled: true, required: true });
  await flush();
  expect(m.trigger.getAttribute('aria-disabled')).toBe('true');
  expect(m.trigger.getAttribute('aria-required')).toBe('true');
  m.label.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(document.activeElement).not.toBe(m.trigger);
  setElementProps(m.field, { disabled: false, required: false });
  await flush();
  expect(m.trigger.getAttribute('aria-disabled')).toBe('false');
  expect(m.trigger.getAttribute('aria-required')).toBe('false');
  expect(
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
  ).toBe(true);
});
it('标签只聚焦 Select，按激活开关与 Field 禁用状态实时更新', async () => {
  const { field, root, label, trigger } = mount();
  const states = label as HTMLElement & {
    getExposes(): { required: { get(): boolean }; disabled: { get(): boolean } };
  };
  const activate = async () => {
    for (const type of ['pointerdown', 'pointerup'])
      label.dispatchEvent(
        new PointerEvent(type, { bubbles: true, composed: true, pointerId: 1, button: 0 })
      );
    label.dispatchEvent(
      new MouseEvent('click', { bubbles: true, composed: true, button: 0, detail: 1 })
    );
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
    expect(root.getExposes().value.get()).toBe('alpha');
    expect(trigger.getAttribute('aria-labelledby')).toBe(label.id);
  };
  await flush();
  await activate();
  expect(document.activeElement).toBe(trigger);
  trigger.blur();
  setElementProps(label, { activation: false });
  await flush();
  await activate();
  expect(document.activeElement).not.toBe(trigger);
  setElementProps(field, { required: true, disabled: true });
  setElementProps(label, { activation: true });
  await flush();
  expect(states.getExposes().disabled.get()).toBe(true);
  expect(states.getExposes().required.get()).toBe(true);
  await activate();
  expect(document.activeElement).not.toBe(trigger);
  setElementProps(field, { required: false, disabled: false });
  await flush();
  expect(states.getExposes().disabled.get()).toBe(false);
  expect(states.getExposes().required.get()).toBe(false);
  await activate();
  expect(document.activeElement).toBe(trigger);
});
it('retains Field labelledBy authority alongside an optional author fallback name', async () => {
  // T-BASE-SELECT-TRIGGER-0001-CASE-AUTHOR-NAME
  const m = mount();
  setElementProps(m.trigger, { accessibleLabel: 'Fallback label' });
  await flush();
  expect(m.trigger.getAttribute('aria-label')).toBe('Fallback label');
  expect(m.trigger.getAttribute('aria-labelledby')).toBe(m.label.id);
  expect(document.getElementById(m.label.id)?.textContent).toBe('Choice');
  setElementProps(m.trigger, { accessibleLabel: '' });
  await flush();
  expect(m.trigger.hasAttribute('aria-label')).toBe(false);
  expect(m.trigger.getAttribute('aria-labelledby')).toBe(m.label.id);
});
it('keeps a plain trigger outside optional Field composition without inventing an author name', async () => {
  const field = document.createElement(fieldRoot.name),
    root = document.createElement(selectRoot.name),
    trigger = document.createElement(selectTrigger.name);
  trigger.textContent = 'Native name';
  root.append(trigger);
  field.append(root);
  setElementProps(field, { invalid: true });
  document.body.append(field);
  await flush();
  expect(trigger.getAttribute('role')).toBe('combobox');
  expect(trigger.hasAttribute('aria-invalid')).toBe(false);
  expect(trigger.hasAttribute('aria-labelledby')).toBe(false);
});
it('retains canonical controlled value when a value request is refused and survives provider replacement', async () => {
  const m = mount();
  setElementProps(m.root, { value: 'alpha' });
  await flush();
  expect(
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
  ).toBe(true);
  expect(m.root.getExposes().value.get()).toBe('alpha');
  setElementProps(m.field, { invalid: true });
  await flush();
  const next = document.createElement(fieldRoot.name);
  m.root.remove();
  m.field.remove();
  next.append(m.root);
  document.body.append(next);
  await flush();
  expect(m.trigger.getAttribute('aria-invalid')).toBe('false');
  expect(m.root.getExposes().value.get()).toBe('alpha');
});
it('retires reports after a synchronous owner valueChange removes the Select view', async () => {
  const m = mount();
  setElementProps(m.field, { validationMode: 'onChange', externalValidation: true });
  await flush();
  let validationsAfterOutward = 0;
  let outward = false;
  m.field.addEventListener('validationRequest', () => {
    if (outward) validationsAfterOutward++;
  });
  let requests = 0;
  m.root.addEventListener('valueChange', () => {
    requests++;
    outward = true;
    m.root.remove();
  });
  expect(() =>
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
  ).not.toThrow();
  await flush();
  expect(requests).toBe(1);
  expect(m.root.isConnected).toBe(false);
  expect((m.field as any).getExposes().getValidity().filled).toBe(false);
  expect(validationsAfterOutward).toBe(0);
});
it('works without a Field provider and does not emit dangling Field relationships', async () => {
  const root = document.createElement(selectRoot.name) as any,
    trigger = document.createElement(fieldSelectTrigger.name) as any;
  root.append(trigger);
  document.body.append(root);
  await flush();
  expect(trigger.getAttribute('aria-invalid')).toBe('false');
  for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-errormessage'])
    expect(trigger.hasAttribute(attr)).toBe(false);
  expect(
    root.getExposes().requestValue({ value: 'alpha', textValue: 'Alpha', reason: 'keyboard' })
  ).toBe(true);
});
it('removing local disabled restores the root request gate without a policy feedback latch', async () => {
  const m = mount();
  await flush();
  setElementProps(m.trigger, { disabled: true });
  await flush();
  expect(
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
  ).toBe(false);
  setElementProps(m.trigger, { disabled: false });
  await flush();
  expect(m.trigger.getAttribute('aria-disabled')).toBe('false');
  expect(
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
  ).toBe(true);
});
it('外部校验完成后不重放上次失焦，下一次失焦仍能校验', async () => {
  const { field, trigger } = mount();
  setElementProps(field, { externalValidation: true });
  await flush();
  const requests: FieldValidationRequest[] = [];
  field.addEventListener('validationRequest', (event) => {
    requests.push((event as CustomEvent<FieldValidationRequest>).detail);
  });
  const api = (field as any).getExposes();
  for (const invalid of [true, false]) {
    trigger.focus();
    await flush();
    trigger.blur();
    await flush();
    expect(requests).toHaveLength(1);
    expect(requests[0].reason).toBe('blur');
    expect(api.resolveValidation(requests.shift()!.requestId, { invalid })).toBe(true);
    await flush();
    expect(requests).toHaveLength(0);
    expect(api.pending.get()).toBe(false);
    expect(api.invalid.get()).toBe(invalid);
  }
});

it('选值订阅者同步关闭时保留选值事件和对应的 Field 校验', async () => {
  const { root, field } = mount();
  setElementProps(field, { externalValidation: true, validationMode: 'onChange' });
  await flush();
  const api = root.getExposes();
  api.openDropdown();
  const values: string[] = [];
  const opens: boolean[] = [];
  const validations: string[] = [];
  root.addEventListener('valueChange', (e: CustomEvent) => values.push(e.detail.value));
  root.addEventListener('openChange', (e: CustomEvent) => opens.push(e.detail.open));
  field.addEventListener('validationRequest', (e) =>
    validations.push((e as CustomEvent).detail.value)
  );
  const off = api.value.subscribe((event: { type: string }) => {
    if (event.type === 'next') api.close();
  });
  expect(api.requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })).toBe(true);
  off();
  await flush();
  expect(api.open.get()).toBe(false);
  expect(api.value.get()).toBe('beta');
  expect(values).toEqual(['beta']);
  expect(opens).toEqual([false]);
  expect(validations).toEqual(['beta']);
});

it('keeps every accepted user change synchronous and validates through current Field leases without debounce', async () => {
  const m = mount();
  setElementProps(m.field, { externalValidation: true, validationMode: 'onChange' });
  await flush();
  const changes: string[] = [],
    validations: any[] = [];
  m.root.addEventListener('valueChange', (e: any) => changes.push(e.detail.value));
  m.field.addEventListener('validationRequest', (e: any) => validations.push(e.detail));
  const api = m.root.getExposes();
  api.requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
  api.requestValue({ value: 'gamma', textValue: 'Gamma', reason: 'keyboard' });
  expect(changes).toEqual(['beta', 'gamma']);
  expect(api.value.get()).toBe('gamma');
  await flush();
  expect(validations).toHaveLength(2);
  expect(validations.map((x) => x.value)).toEqual(['gamma', 'gamma']);
  expect(
    (m.field as any).getExposes().resolveValidation(validations[0].requestId, { invalid: false })
  ).toBe(false);
  expect(
    (m.field as any).getExposes().resolveValidation(validations[1].requestId, { invalid: false })
  ).toBe(true);
});
it('rejecting a controlled request does not validate a proposed value and synchronous acceptance validates the actual value', async () => {
  const m = mount();
  setElementProps(m.field, { externalValidation: true, validationMode: 'onChange' });
  setElementProps(m.root, { value: 'alpha' });
  await flush();
  const validations: any[] = [];
  m.field.addEventListener('validationRequest', (e: any) => validations.push(e.detail));
  m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
  await flush();
  expect(validations).toEqual([]);
  m.root.addEventListener('valueChange', () => setElementProps(m.root, { value: 'accepted' }));
  m.root.getExposes().requestValue({ value: 'gamma', textValue: 'Gamma', reason: 'keyboard' });
  await flush();
  expect(m.root.getExposes().value.get()).toBe('accepted');
  expect(validations.map((x) => x.value)).toEqual(['accepted']);
});
it('validates the canonical value when a controlled owner accepts after outward delivery', async () => {
  const m = mount();
  setElementProps(m.field, { externalValidation: true, validationMode: 'onChange' });
  setElementProps(m.root, { value: 'alpha' });
  await flush();
  const events: string[] = [];
  const validations: any[] = [];
  m.field.addEventListener('validationRequest', (event: any) => {
    events.push('validation');
    validations.push(event.detail);
  });
  m.root.addEventListener('valueChange', () => {
    events.push('outward');
    queueMicrotask(() => {
      events.push('owner-accept');
      setElementProps(m.root, { value: 'accepted' });
    });
  });
  m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
  expect(events).toEqual(['outward']);
  expect(m.root.getExposes().value.get()).toBe('alpha');
  await flush();
  await flush();
  expect(m.root.getExposes().value.get()).toBe('accepted');
  expect(validations.map((entry) => entry.value)).toEqual(['accepted']);
  expect(events).toEqual(['outward', 'owner-accept', 'validation']);
});
it('retains both canonical acceptances when controlled outward delivery reenters', async () => {
  const m = mount();
  setElementProps(m.field, { externalValidation: true, validationMode: 'onChange' });
  setElementProps(m.root, { value: 'alpha' });
  await flush();
  const changes: string[] = [];
  const validations: any[] = [];
  const api = m.root.getExposes();
  m.root.addEventListener('valueChange', (event: any) => {
    changes.push(event.detail.value);
    setElementProps(m.root, { value: event.detail.value });
    if (event.detail.value === 'beta')
      api.requestValue({ value: 'gamma', textValue: 'Gamma', reason: 'keyboard' });
  });
  m.field.addEventListener('validationRequest', (event: any) => validations.push(event.detail));
  api.requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
  expect(changes).toEqual(['beta', 'gamma']);
  expect(api.value.get()).toBe('gamma');
  await flush();
  expect(validations.map((entry) => entry.value)).toEqual(['gamma', 'gamma']);
});
it('retains a notification for each overlapping controlled canonical acceptance', async () => {
  const m = mount();
  setElementProps(m.field, { externalValidation: true, validationMode: 'onChange' });
  setElementProps(m.root, { value: 'alpha' });
  await flush();
  const changes: string[] = [];
  const validations: any[] = [];
  m.root.addEventListener('valueChange', (event: any) => {
    changes.push(event.detail.value);
    queueMicrotask(() => setElementProps(m.root, { value: event.detail.value }));
  });
  m.field.addEventListener('validationRequest', (event: any) => validations.push(event.detail));
  const api = m.root.getExposes();
  api.requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
  api.requestValue({ value: 'gamma', textValue: 'Gamma', reason: 'keyboard' });
  expect(changes).toEqual(['beta', 'gamma']);
  expect(api.value.get()).toBe('alpha');
  await flush();
  await flush();
  expect(api.value.get()).toBe('gamma');
  expect(validations.map((entry) => entry.value)).toEqual(['gamma', 'gamma']);
  expect(
    (m.field as any).getExposes().resolveValidation(validations[0].requestId, { invalid: false })
  ).toBe(false);
  expect(
    (m.field as any).getExposes().resolveValidation(validations[1].requestId, { invalid: false })
  ).toBe(true);
});
it('retains a nested controlled acceptance when a Context subscriber reenters before outward delivery', async () => {
  const m = mount({ probe: true });
  setElementProps(m.field, { externalValidation: true, validationMode: 'onChange' });
  setElementProps(m.root, { value: 'alpha' });
  await flush();
  const changes: string[] = [];
  const validations: FieldValidationRequest[] = [];
  m.root.addEventListener('valueChange', (event: Event) => {
    const detail = (event as CustomEvent<SelectValueRequest>).detail;
    changes.push(detail.value);
    setElementProps(m.root, { value: detail.value });
  });
  m.field.addEventListener('validationRequest', (event: Event) => {
    validations.push((event as CustomEvent<FieldValidationRequest>).detail);
  });
  reentryTarget = m.root;
  reentryPlan = { nested: { value: 'gamma', textValue: 'Gamma' } };
  reentryFired = false;
  try {
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
    await flush();
  } finally {
    reentryTarget = null;
    reentryPlan = null;
  }
  expect(changes).toEqual(['gamma']);
  expect(m.root.getExposes().value.get()).toBe('gamma');
  expect(validations.map((entry) => entry.value)).toEqual(['gamma']);
});
it('retains an accepted controlled notification when the owner releases control before outward returns', async () => {
  const m = mount();
  setElementProps(m.field, { externalValidation: true, validationMode: 'onChange' });
  setElementProps(m.root, { value: 'alpha' });
  await flush();
  const changes: string[] = [];
  const validations: FieldValidationRequest[] = [];
  m.root.addEventListener('valueChange', (event: Event) => {
    const detail = (event as CustomEvent<SelectValueRequest>).detail;
    changes.push(detail.value);
    setElementProps(m.root, { value: detail.value });
    setElementProps(m.root, {});
  });
  m.field.addEventListener('validationRequest', (event: Event) => {
    validations.push((event as CustomEvent<FieldValidationRequest>).detail);
  });
  m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
  await flush();
  expect(changes).toEqual(['beta']);
  expect(m.root.getExposes().value.get()).toBe('beta');
  expect(validations.map((entry) => entry.value)).toEqual(['beta']);
});
it('retains a nested controlled acceptance when the superseded request already spent its owner budget', async () => {
  const m = mount({ probe: true });
  setElementProps(m.field, { externalValidation: true, validationMode: 'onChange' });
  setElementProps(m.root, { value: 'alpha' });
  await flush();
  const changes: string[] = [];
  const validations: FieldValidationRequest[] = [];
  m.root.addEventListener('valueChange', (event: Event) => {
    const detail = (event as CustomEvent<SelectValueRequest>).detail;
    changes.push(detail.value);
    // The owner accepts the nested proposal after the outer request returned.
    queueMicrotask(() => setElementProps(m.root, { value: detail.value }));
  });
  m.field.addEventListener('validationRequest', (event: Event) => {
    validations.push((event as CustomEvent<FieldValidationRequest>).detail);
  });
  reentryTarget = m.root;
  reentryPlan = { accept: 'beta', nested: { value: 'gamma', textValue: 'Gamma' } };
  reentryFired = false;
  try {
    m.root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' });
    await flush();
    await flush();
  } finally {
    reentryTarget = null;
    reentryPlan = null;
  }
  expect(changes).toEqual(['gamma']);
  expect(m.root.getExposes().value.get()).toBe('gamma');
  expect(validations.map((entry) => entry.value)).toEqual(['gamma', 'gamma']);
});
