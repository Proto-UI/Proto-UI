import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  selectContent,
  selectGroup,
  selectItem,
  selectItemText,
  selectLabel,
  selectRoot,
  selectSeparator,
  selectSurface,
  selectTrigger,
  selectValue,
  selectViewport,
} from '../src/select';
import { webRetainedSelectContent } from '../src/select/content.proto';
import { fieldError, fieldLabel, fieldRoot } from '../src/field';
import fieldSelectTrigger from '../src/field/select-trigger.proto';

type Host = HTMLElement & { getExposes(): Record<string, any> };

for (const proto of [
  selectRoot,
  selectTrigger,
  selectValue,
  selectContent,
  webRetainedSelectContent,
  selectSurface,
  selectViewport,
  selectItemText,
  selectItem,
  selectGroup,
  selectLabel,
  selectSeparator,
  fieldRoot,
  fieldLabel,
  fieldError,
  fieldSelectTrigger,
])
  AdaptToWebComponent(proto as any);

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function settle() {
  await vi.advanceTimersByTimeAsync(0);
  await flush();
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  vi.useRealTimers();
});

function createSelect(
  parent: HTMLElement = document.body,
  fieldBound = false,
  contentPrototype = selectContent
) {
  const root = document.createElement(selectRoot.name) as Host;
  const trigger = document.createElement(
    fieldBound ? fieldSelectTrigger.name : selectTrigger.name
  ) as Host;
  const value = document.createElement(selectValue.name) as Host;
  const content = document.createElement(contentPrototype.name) as Host;
  const surface = document.createElement(selectSurface.name) as Host;
  const viewport = document.createElement(selectViewport.name) as Host;
  const alphaText = document.createElement(selectItemText.name) as Host;
  const alpha = document.createElement(selectItem.name) as Host;
  const group = document.createElement(selectGroup.name) as Host;
  const groupLabel = document.createElement(selectLabel.name) as Host;
  const beta = document.createElement(selectItem.name) as Host;
  const betaText = document.createElement(selectItemText.name) as Host;
  const separator = document.createElement(selectSeparator.name) as Host;
  const plain = document.createElement(selectItem.name) as Host;
  const plainText = document.createElement(selectItemText.name) as Host;
  setElementProps(root, { defaultOpen: true, defaultValue: 'alpha' });
  setElementProps(value, { placeholder: 'Choose one' });
  setElementProps(alpha, { value: 'alpha', textValue: 'Alpha' });
  setElementProps(beta, { value: 'beta', textValue: 'Beta' });
  setElementProps(plain, { value: 'plain', textValue: 'Plain' });
  alphaText.textContent = 'Alpha';
  groupLabel.textContent = 'Frameworks';
  betaText.textContent = 'Beta';
  plainText.textContent = 'Plain';
  separator.append(document.createElement('button'));
  alpha.append(alphaText);
  beta.append(betaText);
  plain.append(plainText);
  group.append(groupLabel, beta);
  viewport.append(alpha, group, separator, plain);
  surface.append(viewport);
  content.append(surface);
  trigger.append(value);
  root.append(trigger, content);
  parent.append(root);
  return {
    root,
    trigger,
    value,
    content,
    surface,
    viewport,
    alphaText,
    alpha,
    group,
    groupLabel,
    beta,
    betaText,
    separator,
    plain,
  };
}

describe('prototypes/duostrap: select complete projection', () => {
  it('mounts the canonical and retained Content on the same page with distinct ownership', async () => {
    vi.useFakeTimers();
    expect(selectContent.name).toBe('duostrap-select-content');
    expect(webRetainedSelectContent.name).toBe('duostrap-select-content-web-retained');
    expect(customElements.get(selectContent.name)).toBeDefined();
    expect(customElements.get(webRetainedSelectContent.name)).toBeDefined();
    expect(customElements.get(selectContent.name)).not.toBe(
      customElements.get(webRetainedSelectContent.name)
    );
    const canonical = createSelect();
    const retained = createSelect(document.body, false, webRetainedSelectContent);
    await settle();
    expect(canonical.content.localName).toBe(selectContent.name);
    expect(retained.content.localName).toBe(webRetainedSelectContent.name);
    expect(canonical.trigger.textContent).toBe('Alpha');
    expect(retained.trigger.textContent).toBe('Alpha');
    expect(canonical.content.getAttribute('role')).toBe('listbox');
    expect(retained.content.getAttribute('role')).toBe('listbox');
    expect(canonical.content.id).not.toBe(retained.content.id);
    retained.beta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(retained.root.getExposes().value.get()).toBe('beta');
    expect(retained.trigger.textContent).toBe('Beta');
    expect(canonical.root.getExposes().value.get()).toBe('alpha');
    expect(canonical.trigger.textContent).toBe('Alpha');
  });

  it('retains selection and caller text through scoped groups and a contentless separator', async () => {
    vi.useFakeTimers();
    const {
      root,
      trigger,
      content,
      surface,
      viewport,
      alphaText,
      alpha,
      group,
      groupLabel,
      beta,
      betaText,
      separator,
      plain,
    } = createSelect();
    await settle();

    expect(content.getAttribute('role')).toBe('listbox');
    expect(content.id).not.toBe('');
    expect(trigger.getAttribute('aria-controls')).toBe(content.id);
    expect(content.contains(surface)).toBe(true);
    expect(surface.contains(viewport)).toBe(true);
    expect(alpha.getAttribute('role')).toBe('option');
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-labelledby')).toBe(groupLabel.id);
    expect(
      root
        .getExposes()
        .getCollectionItems()
        .map((entry: { value: string }) => entry.value)
    ).toEqual(['alpha', 'beta', 'plain']);

    expect(separator.getAttribute('aria-hidden')).toBe('true');
    expect(separator.getAttribute('role')).toBeNull();
    expect(separator.querySelector('button')).toBeNull();
    expect(trigger.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
    expect(trigger.textContent).toBe('Alpha');
    expect(alpha.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
    expect(alpha.textContent).toBe('Alpha');
    expect(beta.querySelector('svg')).toBeNull();

    // Wrappers and decorative parts never steal Item selection ownership.
    expect(root.getExposes().value.get()).toBe('alpha');
    beta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(root.getExposes().value.get()).toBe('beta');
    expect(root.getExposes().textValue.get()).toBe('Beta');
    expect(alpha.querySelector(selectItemText.name)).toBe(alphaText);
    expect(beta.querySelector(selectItemText.name)).toBe(betaText);
    expect(betaText.textContent).toBe('Beta');
    expect(alpha.querySelector('svg')).toBeNull();
    expect(beta.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
    expect(beta.textContent).toBe('Beta');
    expect(plain.getAttribute('role')).toBe('option');
  });

  it('does not move the selected indicator or lose the slotted label when an item is disabled', async () => {
    vi.useFakeTimers();
    const { root, trigger, alpha, beta, betaText } = createSelect();
    await settle();
    setElementProps(beta, { value: 'beta', textValue: 'Beta', disabled: true });
    await settle();
    expect(beta.getAttribute('aria-disabled')).toBe('true');
    beta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(root.getExposes().value.get()).toBe('alpha');
    expect(alpha.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
    expect(beta.querySelector('svg')).toBeNull();
    expect(beta.querySelector(selectItemText.name)).toBe(betaText);
    expect(trigger.textContent).toBe('Alpha');
    setElementProps(beta, { value: 'beta', textValue: 'Beta', disabled: false });
    await settle();
    beta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(root.getExposes().value.get()).toBe('beta');
    expect(trigger.textContent).toBe('Beta');
    expect(beta.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
    expect(beta.querySelector(selectItemText.name)).toBe(betaText);
  });

  it('withdraws ambiguous group names and rebinds the current label without changing selection', async () => {
    vi.useFakeTimers();
    const { root, group, groupLabel, beta } = createSelect();
    await settle();
    const duplicate = document.createElement(selectLabel.name);
    duplicate.textContent = 'Duplicate';
    group.append(duplicate);
    await settle();
    expect(group.getAttribute('aria-labelledby')).toBeNull();
    duplicate.remove();
    await settle();
    expect(group.getAttribute('aria-labelledby')).toBe(groupLabel.id);
    groupLabel.remove();
    await settle();
    expect(group.getAttribute('aria-labelledby')).toBeNull();
    const replacement = document.createElement(selectLabel.name);
    replacement.textContent = 'Current choices';
    group.prepend(replacement);
    await settle();
    expect(group.getAttribute('aria-labelledby')).toBe(replacement.id);
    expect(root.getExposes().value.get()).toBe('alpha');
    beta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(root.getExposes().value.get()).toBe('beta');
  });

  it('composes FieldSelectTrigger relationships and policy on the existing Select owner', async () => {
    vi.useFakeTimers();
    const field = document.createElement(fieldRoot.name) as Host;
    const label = document.createElement(fieldLabel.name) as Host;
    const error = document.createElement(fieldError.name) as Host;
    label.textContent = 'Choice';
    error.textContent = 'Invalid choice';
    field.append(label);
    const { root, trigger } = createSelect(field, true);
    setElementProps(root, { defaultOpen: false, defaultValue: 'alpha' });
    field.append(error);
    document.body.append(field);
    await settle();

    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(trigger.getAttribute('aria-labelledby')).toBe(label.id);
    // aria-errormessage is only projected while the Field reports invalid;
    // a present-but-valid error part supplies no premature relation.
    expect(trigger.getAttribute('aria-errormessage')).toBeNull();
    expect(trigger.getAttribute('aria-invalid')).toBe('false');
    // Field binding owns invalid without rewriting Select's committed value.
    setElementProps(field, { invalid: true, errors: ['Invalid choice'] });
    await settle();
    expect(trigger.getAttribute('aria-errormessage')).toBe(error.id);
    expect(trigger.getAttribute('aria-invalid')).toBe('true');
    expect(root.getExposes().value.get()).toBe('alpha');
    setElementProps(field, { invalid: false });
    await settle();
    expect(trigger.getAttribute('aria-invalid')).toBe('false');

    // FIELD_LABEL_PAIR refuses untrusted synthetic clicks by design; the same
    // paired target still accepts its own focus route.
    label.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(document.activeElement).not.toBe(trigger);
    trigger.getExposes().focusSelf();
    await settle();
    expect(document.activeElement).toBe(trigger);

    // Local readOnly gates Root value acceptance without disabling focus.
    setElementProps(trigger, { readOnly: true });
    await settle();
    expect(trigger.getAttribute('aria-readonly')).toBe('true');
    expect(
      root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
    ).toBe(false);
    setElementProps(trigger, { readOnly: false });
    await settle();
    expect(
      root.getExposes().requestValue({ value: 'beta', textValue: 'Beta', reason: 'keyboard' })
    ).toBe(true);
    expect(root.getExposes().value.get()).toBe('beta');
  });
});
