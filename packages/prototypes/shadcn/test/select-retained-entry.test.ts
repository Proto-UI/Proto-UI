import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  selectRoot,
  selectTrigger,
  selectValue,
  selectContent,
  selectItem,
  webRetainedSelectContent,
} from '../src/select';

for (const prototype of [
  selectRoot,
  selectTrigger,
  selectValue,
  selectContent,
  selectItem,
  webRetainedSelectContent,
])
  AdaptToWebComponent(prototype as any);

const part = (name: string, props: Record<string, unknown> = {}) => {
  const element = document.createElement(name) as any;
  setElementProps(element, props);
  return element;
};
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

afterEach(async () => {
  document.body.replaceChildren();
  if (vi.isFakeTimers()) await settle();
  vi.useRealTimers();
});

it('exposes separate standard and explicit retained Web prototypes through the Select package', () => {
  expect(selectContent.name).toBe('shadcn-select-content');
  expect(webRetainedSelectContent.name).toBe('shadcn-select-content-web-retained');
  expect(selectContent).not.toBe(webRetainedSelectContent);
  expect(customElements.get(selectContent.name)).toBeDefined();
  expect(customElements.get(webRetainedSelectContent.name)).toBeDefined();
  expect(customElements.get(selectContent.name)).not.toBe(
    customElements.get(webRetainedSelectContent.name)
  );
});

it.each([selectContent, webRetainedSelectContent])(
  '$name preserves the selected option and child identity in the Adapter',
  async (contentPrototype) => {
    vi.useFakeTimers();
    const root = part(selectRoot.name, { defaultValue: 'apple', styleProfile: 'new-york-v4' });
    const trigger = part(selectTrigger.name, { accessibleLabel: 'Choose fruit' });
    const value = part(selectValue.name, { placeholder: 'Pick one' });
    const content = part(contentPrototype.name, { position: 'popper' });
    const apple = part(selectItem.name, { value: 'apple', textValue: 'Apple' });
    const banana = part(selectItem.name, { value: 'banana', textValue: 'Banana' });
    apple.textContent = 'Apple';
    banana.textContent = 'Banana';
    content.append(apple, banana);
    trigger.append(value);
    root.append(trigger, content);
    document.body.append(root);
    await settle();

    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().isPresent.get()).toBe(false);
    expect(value.getExposes().displayValue.get()).toBe('Apple');
    expect([apple.isConnected, banana.isConnected]).toEqual([true, true]);

    setElementProps(apple, { value: 'apple', textValue: 'Apple revised' });
    await settle();
    expect(value.getExposes().displayValue.get()).toBe('Apple revised');
    trigger.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    banana.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(false);
    expect(value.getExposes().displayValue.get()).toBe('Banana');

    trigger.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    expect(
      root
        .getExposes()
        .getCollectionItems()
        .map((row: any) => row.value)
    ).toEqual(['apple', 'banana']);
    root.remove();
    await settle();
    expect([content.isConnected, apple.isConnected, banana.isConnected]).toEqual([
      false,
      false,
      false,
    ]);
  }
);
