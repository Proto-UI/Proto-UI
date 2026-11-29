import { describe, it, vi } from 'vitest';
import * as dropdown from '../../../prototypes/base/src/dropdown';
import * as menubar from '../../../prototypes/base/src/menubar';
import * as contextMenu from '../../../prototypes/base/src/context-menu';
import { createVue2Adapter } from '../src/adapt';
import { Vue2Any, Vue2RuntimeAny } from './utils/vue2';
import {
  checkMenuExtensions,
  type MenuExtensionNode,
} from '../../base/test/fixtures/menu-extensions-conformance';

describe('Vue 2 Base Dropdown, Menubar, and ContextMenu extensions', () => {
  it('supports Grouping, CheckboxItem, RadioGroup/RadioItem, and Submenus across all three menu families', async () => {
    vi.useFakeTimers();
    const adapt = createVue2Adapter(Vue2RuntimeAny);
    const components = Object.fromEntries(
      [...Object.entries(dropdown), ...Object.entries(menubar), ...Object.entries(contextMenu)]
        .filter(([k]) => /^(dropdown|menubar|contextMenu)[A-Z]/.test(k))
        .map(([k, p]) => [k, adapt(p as any)])
    );
    const renderNode = (h: any, node: MenuExtensionNode | string): any =>
      typeof node === 'string'
        ? node
        : h(
            components[node.part],
            {
              attrs: node.props,
              key: node.name,
              props: { ...(node.props ?? {}), hostClass: `test-me-${node.name}` },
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
      await checkMenuExtensions({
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
