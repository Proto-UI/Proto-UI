import { describe, expect, it } from 'vitest';
import { tw, type DefHandle, type Prototype } from '@proto.ui/core';

import { createMountedVueAdapter, flushVue } from './utils/vue';

describe('adapter-vue: rule state -> style', () => {
  it('applies rule style on state change and removes it on deactivate', async () => {
    const proto: Prototype = {
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { vue3: 'block' } },
      },
      name: 'vue-rule-state-style',
      setup(def: DefHandle<any>) {
        const pressed = def.state.bool('pressed', false);

        def.rule({
          when: (w) => w.state(pressed).eq(true),
          intent: (i) => i.feedback.style.use(tw('opacity-50')),
        });

        def.lifecycle.onUpdated(() => {
          pressed.set(!pressed.get());
        });

        return (r: any) => [r.el('div', {}, ['ok'])];
      },
    } as any;

    const mounted = createMountedVueAdapter(proto);
    await flushVue();
    await flushVue();

    mounted.vm.update();
    await flushVue();
    await flushVue();
    expect(mounted.root?.classList.contains('opacity-50')).toBe(false);
    expect(mounted.root?.getAttribute('data-pui-style')).toBe('opacity-50');

    mounted.vm.update();
    await flushVue();
    await flushVue();
    expect(mounted.root?.classList.contains('opacity-50')).toBe(false);
    expect(mounted.root?.hasAttribute('data-pui-style')).toBe(false);

    mounted.unmount();
  });
});
