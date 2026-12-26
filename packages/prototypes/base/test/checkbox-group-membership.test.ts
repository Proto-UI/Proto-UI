import { expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { checkboxGroupRoot, checkboxGroupItem, checkboxGroupAll } from '../src/checkbox-group';

const Root = AdaptToWebComponent(checkboxGroupRoot, { registerAs: 'membership-checkbox-group' });
const Item = AdaptToWebComponent(checkboxGroupItem, { registerAs: 'membership-checkbox-item' });
const All = AdaptToWebComponent(checkboxGroupAll, { registerAs: 'membership-checkbox-all' });
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

it('resolves activation against current item identities, local policy and order', async () => {
  const root = new Root();
  const first = new Item();
  const second = new Item();
  const all = new All();
  const requests: string[][] = [];
  root.addEventListener('valueChange', (event) =>
    requests.push((event as CustomEvent).detail.value)
  );
  setElementProps(first, { value: 'a' });
  setElementProps(second, { value: 'a' });
  root.append(all, first, second);
  document.body.append(root);
  try {
    await flush();
    first.click();
    await flush();
    expect(requests).toEqual([]);
    setElementProps(second, { value: 'b', disabled: true });
    await flush();
    first.click();
    await flush();
    expect(requests).toEqual([['a']]);
    expect(all.getExposes().checked.get()).toBe(true);
    setElementProps(second, { value: 'b', disabled: false });
    await flush();
    expect(all.getExposes().indeterminate.get()).toBe(true);
    first.remove();
    await flush();
    expect(all.getExposes().indeterminate.get()).toBe(false);
    setElementProps(second, { value: 'a' });
    await flush();
    second.click();
    await flush();
    expect(requests).toEqual([['a'], []]);
    setElementProps(first, { value: 'c' });
    root.append(first);
    await flush();
    all.click();
    await flush();
    expect(requests).toEqual([['a'], [], ['a', 'c']]);
  } finally {
    root.remove();
    await flush();
  }
});
