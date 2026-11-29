import { describe, it, vi } from 'vitest';
import * as dropdown from '../../../prototypes/base/src/dropdown';
import * as menubar from '../../../prototypes/base/src/menubar';
import * as contextMenu from '../../../prototypes/base/src/context-menu';
import { createVueAdapter } from '../src/adapt';
import { VueAny, flushVue } from './utils/vue';
import {
  checkMenuExtensions,
  type MenuExtensionNode,
} from '../../base/test/fixtures/menu-extensions-conformance';

describe('Vue Base Dropdown, Menubar, and ContextMenu extensions', () => {
  it('supports Grouping, CheckboxItem, RadioGroup/RadioItem, and Submenus across all three menu families', async () => {
    vi.useFakeTimers();
    const adapt = createVueAdapter(VueAny);
    const components = Object.fromEntries(
      [...Object.entries(dropdown), ...Object.entries(menubar), ...Object.entries(contextMenu)]
        .filter(([k]) => /^(dropdown|menubar|contextMenu)[A-Z]/.test(k))
        .map(([k, p]) => [k, adapt(p as any)])
    );
    const refs: Record<string, any> = {};
    const tree = VueAny.shallowRef(null);
    const renderNode = (node: MenuExtensionNode | string): any =>
      typeof node === 'string'
        ? node
        : VueAny.h(
            components[node.part],
            {
              ...node.props,
              key: node.name,
              hostClass: `test-me-${node.name}`,
              ref: (value: any) => {
                refs[node.name] = value;
              },
            },
            () => (node.children ?? []).map(renderNode)
          );
    const host = document.createElement('div');
    document.body.append(host);
    const app = VueAny.createApp({
      setup: () => () => (tree.value ? renderNode(tree.value) : null),
    });
    app.mount(host);
    const settle = async () => {
      await flushVue();
      await vi.advanceTimersByTimeAsync(0);
      await flushVue();
      await flushVue();
    };
    try {
      await checkMenuExtensions({
        render: async (next) => {
          tree.value = next;
          await settle();
        },
        event: async (action) => {
          action();
          await settle();
        },
        expose: (name) => refs[name].getExposes(),
      });
    } finally {
      app.unmount();
      host.remove();
      vi.useRealTimers();
    }
  });
});
