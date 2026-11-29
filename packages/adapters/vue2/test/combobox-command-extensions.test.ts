import { describe, it, vi } from 'vitest';
import * as combobox from '../../../prototypes/base/src/combobox';
import * as command from '../../../prototypes/base/src/command';
import { createVue2Adapter } from '../src/adapt';
import { Vue2Any, Vue2RuntimeAny } from './utils/vue2';
import {
  checkComboboxAndCommandExtensions,
  type SearchExtensionNode,
} from '../../base/test/fixtures/combobox-command-extensions-conformance';

describe('Vue 2 Base Combobox and Command extensions', () => {
  it('supports Combobox multi-value chips/grouping and Command grouping/controlled activeValue', async () => {
    vi.useFakeTimers();
    const adapt = createVue2Adapter(Vue2RuntimeAny);
    const components = Object.fromEntries(
      [...Object.entries(combobox), ...Object.entries(command)]
        .filter(([k]) => /^(combobox|command)[A-Z]/.test(k))
        .map(([k, p]) => [k, adapt(p as any)])
    );
    const renderNode = (h: any, node: SearchExtensionNode | string): any =>
      typeof node === 'string'
        ? node
        : h(
            components[node.part],
            {
              attrs: node.props,
              key: node.name,
              props: { ...(node.props ?? {}), hostClass: `test-sc-${node.name}` },
              ref: node.name,
            },
            (node.children ?? []).map((child) => renderNode(h, child))
          );
    const App = Vue2Any.extend({
      data: () => ({ tree: null }),
      render(this: any, h: any) {
        return this.tree ? renderNode(h, this.tree) : h('div');
      },
    });
    const vm = new App().$mount();
    const host = document.createElement('div');
    document.body.append(host);
    host.append(vm.$el);
    const settle = async () => {
      await Vue2Any.nextTick();
      await vi.advanceTimersByTimeAsync(0);
      await Vue2Any.nextTick();
      await Promise.resolve();
      await Vue2Any.nextTick();
    };
    try {
      await checkComboboxAndCommandExtensions({
        render: async (tree) => {
          vm.tree = tree;
          await settle();
        },
        event: async (action) => {
          action();
          await settle();
        },
        expose: (name) => vm.$refs[name].getExposes(),
      });
    } finally {
      vm.$destroy();
      host.remove();
      vi.useRealTimers();
    }
  });
});
