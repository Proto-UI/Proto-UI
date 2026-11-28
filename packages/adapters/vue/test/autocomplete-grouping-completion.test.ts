import { describe, it, vi } from 'vitest';
import * as base from '../../../prototypes/base/src/autocomplete';
import { createVueAdapter } from '../src/adapt';
import { VueAny, flushVue } from './utils/vue';
import {
  checkAutocompleteGroupingAndCompletion,
  type AutocompleteStructuralNode,
} from '../../base/test/fixtures/autocomplete-grouping-completion-conformance';

describe('Vue Base Autocomplete grouping and completion targets', () => {
  it('supports scoped grouping, nested isolation, inline preview, token targets, and multiline textarea', async () => {
    vi.useFakeTimers();
    const adapt = createVueAdapter(VueAny);
    const components = Object.fromEntries(
      Object.entries(base)
        .filter(([k]) => /^autocomplete[A-Z]/.test(k))
        .map(([k, p]) => [k, adapt(p as any)])
    );
    const refs: Record<string, any> = {};
    const tree = VueAny.shallowRef(null);
    const renderNode = (node: AutocompleteStructuralNode | string): any =>
      typeof node === 'string'
        ? node
        : VueAny.h(
            components[node.part],
            {
              ...node.props,
              key: node.name,
              hostClass: `test-ac-${node.name}`,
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
      await checkAutocompleteGroupingAndCompletion({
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
