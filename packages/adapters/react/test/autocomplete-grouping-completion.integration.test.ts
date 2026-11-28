import * as React from 'react';
import { act } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, it, vi } from 'vitest';
import * as base from '../../../prototypes/base/src/autocomplete';
import { createReactAdapter } from '../src';
import {
  checkAutocompleteGroupingAndCompletion,
  type AutocompleteStructuralNode,
} from '../../base/test/fixtures/autocomplete-grouping-completion-conformance';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('React Base Autocomplete grouping and completion targets', () => {
  it('supports scoped grouping, nested isolation, inline preview, token targets, and multiline textarea', async () => {
    vi.useFakeTimers();
    const adapt = createReactAdapter({ ...React, createPortal });
    const components = Object.fromEntries(
      Object.entries(base)
        .filter(([k]) => /^autocomplete[A-Z]/.test(k))
        .map(([k, p]) => [k, adapt(p as any)])
    );
    const refs: Record<string, any> = {};
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const renderNode = (node: AutocompleteStructuralNode | string): any =>
      typeof node === 'string'
        ? node
        : React.createElement(
            components[node.part],
            {
              ...node.props,
              key: node.name,
              hostClassName: `test-ac-${node.name}`,
              ref: (value: any) => {
                refs[node.name] = value;
              },
            },
            ...(node.children ?? []).map(renderNode)
          );
    const settle = async () => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
    };
    try {
      await checkAutocompleteGroupingAndCompletion({
        render: async (tree) => {
          await act(async () => {
            root.render(renderNode(tree));
          });
          await settle();
        },
        event: async (action) => {
          await act(async () => {
            action();
          });
          await settle();
        },
        expose: (name) => refs[name].getExposes(),
      });
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.useRealTimers();
    }
  });
});
