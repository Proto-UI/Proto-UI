import { describe, expect, it, vi } from 'vitest';
import { comboboxRoot } from '../../../prototypes/base/src/combobox';
import { definePrototype } from '@proto.ui/core';

import { createVue2Adapter } from '../src/adapt';
import { Vue2Any, Vue2RuntimeAny, flushVue2 } from './utils/vue2';

describe('adapter-vue2: props update', () => {
  it('re-reads Proto props from Vue 2 attrs after the parent updates', async () => {
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'vue2-props-update-basic',
      setup(def) {
        def.props.define({
          label: { type: 'string', default: 'fallback' },
        });
        return (r) => [r.el('div', String(r.read.props.get().label))];
      },
    });

    const Component = createVue2Adapter(Vue2RuntimeAny)(proto);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const state = Vue2Any.observable({ label: 'First' });

    const Root = Vue2Any.extend({
      render(h: any) {
        return h(Component, {
          ref: 'target',
          attrs: {
            label: state.label,
          },
        });
      },
    });

    const vm = new Root().$mount();
    host.appendChild(vm.$el);
    await flushVue2();

    expect(host.textContent).toContain('First');

    state.label = 'Second';
    vm.$forceUpdate();
    await flushVue2();
    vm.$refs.target?.update?.();
    await flushVue2();

    expect(host.textContent).toContain('Second');

    vm.$destroy();
    host.remove();
  });

  it('keeps controlled Combobox values current through in-place array edits', async () => {
    const Root = createVue2Adapter(Vue2RuntimeAny)(comboboxRoot);
    const App = Vue2Any.extend({
      data: () => ({ values: ['apple'] }),
      render(this: any, h: any) {
        return h(Root, { ref: 'root', attrs: { multiple: true, values: this.values } });
      },
    });
    const vm = new App().$mount();
    document.body.append(vm.$el);
    try {
      const values = () => vm.$refs.root.getExposes().getValues();
      await vi.waitFor(() => expect(values()).toEqual(['apple']));
      vm.values.push('carrot');
      await vi.waitFor(() => expect(values()).toEqual(['apple', 'carrot']));
      vm.values.splice(0, 1);
      await vi.waitFor(() => expect(values()).toEqual(['carrot']));
    } finally {
      vm.$destroy();
      vm.$el.remove();
    }
  });
});
