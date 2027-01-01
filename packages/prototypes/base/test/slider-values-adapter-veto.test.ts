import { afterEach, expect, it } from 'vitest';
import { sliderValuesRoot } from '../src/slider';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { createMountedReactAdapter } from '../../../adapters/react/test/utils/fake-react';
import { createMountedVueAdapter, flushVue } from '../../../adapters/vue/test/utils/vue';
import { createMountedVue2Adapter, flushVue2 } from '../../../adapters/vue2/test/utils/vue2';
AdaptToWebComponent(sliderValuesRoot);
const cleanup: Array<() => void> = [];
const micro = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
afterEach(async () => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
  await micro();
  document.body.replaceChildren();
});
async function mount(host: string, controlled = false) {
  let onChange: (payload: any) => unknown = () => {},
    onCommit: (payload: any) => unknown = () => {};
  const props = {
    ...(controlled ? { value: [20, 80] } : { defaultValue: [20, 80] }),
    onValueChange: (p: any) => onChange(p),
    onValueCommit: (p: any) => onCommit(p),
  };
  let x: any, dispose: () => void;
  if (host === 'react') {
    const f = createMountedReactAdapter(sliderValuesRoot, props);
    x = f.ref.current.getExposes();
    dispose = () => f.unmount();
  } else if (host === 'vue') {
    const f = createMountedVueAdapter(sliderValuesRoot, props);
    await flushVue();
    x = f.vm.getExposes();
    dispose = () => f.unmount();
  } else if (host === 'vue2') {
    const f = createMountedVue2Adapter(sliderValuesRoot, props);
    await flushVue2();
    x = f.vm.getExposes();
    dispose = () => f.unmount();
  } else {
    const root = document.createElement(sliderValuesRoot.name) as any;
    setElementProps(root, controlled ? { value: [20, 80] } : { defaultValue: [20, 80] });
    root.addEventListener('valueChange', (e: CustomEvent) => onChange(e.detail));
    root.addEventListener('valueCommit', (e: CustomEvent) => onCommit(e.detail));
    document.body.append(root);
    await micro();
    x = root.getExposes();
    dispose = () => root.remove();
  }
  cleanup.push(dispose);
  return {
    x,
    change: (fn: typeof onChange) => {
      onChange = fn;
    },
    commit: (fn: typeof onCommit) => {
      onCommit = fn;
    },
    dispose,
  };
}
for (const host of ['react', 'vue', 'vue2', 'wc']) {
  it(`${host}: callback false and event payload mutation are not owner mutation or veto`, async () => {
    const f = await mount(host);
    f.change((p) => {
      expect(() => (p.value[0] = 999)).toThrow(TypeError);
      return false;
    });
    expect(f.x.requestValues([30, 70])).toBe(true);
    expect(f.x.getValue()).toEqual([30, 70]);
  });
  it(`${host}: controlled ignored proposal may commit without any owner echo`, async () => {
    const f = await mount(host, true),
      commits: any[] = [];
    f.commit((p) => commits.push(p.value));
    expect(f.x.requestValues([30, 70])).toBe(true);
    expect(f.x.getValue()).toEqual([20, 80]);
    expect(f.x.requestValues([20, 80])).toBe(false);
    expect(f.x.commitValue()).toBe(true);
    expect(commits).toEqual([[30, 70]]);
  });
}
it('an owner that throws is heard and is no veto', async () => {
  const f = await mount('react');
  f.change(() => {
    throw new Error('authored callback rejection is not cancellation');
  });
  expect(() => f.x.requestValues([30, 70])).toThrow('Post-commit delivery failed.');
  expect(f.x.getValue()).toEqual([30, 70]);
});
