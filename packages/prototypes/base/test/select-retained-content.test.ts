import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { selectContent, selectItem, selectRoot, selectTrigger, selectValue } from '../src/select';
import retainedContent from './fixtures/select-retained-content';
import { webRetainedSelectContent } from '@proto.ui/prototypes-base/select/content/proto';

for (const part of [
  selectRoot,
  selectTrigger,
  selectValue,
  selectContent,
  selectItem,
  retainedContent,
  webRetainedSelectContent,
])
  AdaptToWebComponent(part as any);

const part = (name: string, props: Record<string, unknown> = {}) => {
  const element = document.createElement(name) as any;
  setElementProps(element, props);
  return element;
};
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
  for (let n = 0; n < 10; n++) await Promise.resolve();
};

afterEach(async () => {
  document.body.replaceChildren();
  await settle();
  vi.useRealTimers();
});

it.each([selectContent.name, retainedContent.name, webRetainedSelectContent.name])(
  '%s preserves closed logical items, their label changes and identity through entry and retirement',
  async (contentName) => {
    vi.useFakeTimers();
    const root = part(selectRoot.name, { defaultValue: 'alpha' });
    const trigger = part(selectTrigger.name, { accessibleLabel: 'Choose' });
    const value = part(selectValue.name, { placeholder: 'Pick one' });
    const content = part(contentName);
    const alpha = part(selectItem.name, { value: 'alpha', textValue: 'Alpha' });
    const beta = part(selectItem.name, { value: 'beta', textValue: 'Beta' });
    alpha.textContent = 'Alpha';
    beta.textContent = 'Beta';
    content.append(alpha, beta);
    trigger.append(value);
    root.append(trigger, content);
    document.body.append(root);
    await settle();

    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().isPresent.get()).toBe(false);
    expect(value.getExposes().displayValue.get()).toBe('Alpha');
    expect([alpha.isConnected, beta.isConnected]).toEqual([true, true]);
    expect(
      root
        .getExposes()
        .getCollectionItems()
        .map((row: any) => row.value)
    ).toEqual(['alpha', 'beta']);
    setElementProps(alpha, { value: 'alpha', textValue: 'Alpha revised' });
    await settle();
    expect(value.getExposes().displayValue.get()).toBe('Alpha revised');

    trigger.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    expect(content.getExposes().isPresent.get()).toBe(true);
    beta.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().isPresent.get()).toBe(false);
    expect(value.getExposes().displayValue.get()).toBe('Beta');
    expect([alpha.isConnected, beta.isConnected]).toEqual([true, true]);
    trigger.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    expect(
      root
        .getExposes()
        .getCollectionItems()
        .map((row: any) => row.value)
    ).toEqual(['alpha', 'beta']);
    root.remove();
    await settle();
    expect([content.isConnected, alpha.isConnected, beta.isConnected]).toEqual([
      false,
      false,
      false,
    ]);
  }
);
