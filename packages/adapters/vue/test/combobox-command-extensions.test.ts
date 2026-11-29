import { describe, it, vi } from 'vitest';
import * as combobox from '../../../prototypes/base/src/combobox';
import * as command from '../../../prototypes/base/src/command';
import { createVueAdapter } from '../src/adapt';
import { VueAny, flushVue } from './utils/vue';
import {
  checkComboboxAndCommandExtensions,
  type SearchExtensionNode,
} from '../../base/test/fixtures/combobox-command-extensions-conformance';

describe('Vue Base Combobox and Command extensions', () => {
  it('supports Combobox multi-value chips/grouping and Command grouping/controlled activeValue', async () => {
    vi.useFakeTimers();
    const adapt = createVueAdapter(VueAny);
    const components = Object.fromEntries(
      [...Object.entries(combobox), ...Object.entries(command)]
        .filter(([k]) => /^(combobox|command)[A-Z]/.test(k))
        .map(([k, p]) => [k, adapt(p as any)])
    );
    const refs: Record<string, any> = {};
    const tree = VueAny.shallowRef(null);
    const renderNode = (node: SearchExtensionNode | string): any =>
      typeof node === 'string'
        ? node
        : VueAny.h(
            components[node.part],
            {
              ...node.props,
              key: node.name,
              hostClass: `test-sc-${node.name}`,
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
      await checkComboboxAndCommandExtensions({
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
