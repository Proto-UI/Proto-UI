import type { Prototype } from '@proto.ui/core';
import { createMountedVueAdapter, flushVue } from './utils/vue';
import { viewReadinessA11yConformance } from '../../base/test/fixtures/view-readiness-a11y-conformance';

viewReadinessA11yConformance('vue', async (proto: Prototype) => {
  const mounted = createMountedVueAdapter(proto);
  await flushVue();
  return {
    root: mounted.root!,
    getExposes: () => mounted.vm.getExposes() as { setLevel(value: number): void },
    async act(callback) {
      callback();
      await flushVue();
    },
    async unmount() {
      mounted.unmount();
      await flushVue();
    },
  };
});
