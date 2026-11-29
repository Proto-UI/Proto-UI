import * as React from 'react';
import { act } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, it, vi } from 'vitest';
import * as combobox from '../../../prototypes/base/src/combobox';
import * as command from '../../../prototypes/base/src/command';
import { createReactAdapter } from '../src';
import {
  checkComboboxAndCommandExtensions,
  type SearchExtensionNode,
} from '../../base/test/fixtures/combobox-command-extensions-conformance';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('React Base Combobox and Command extensions', () => {
  it('supports Combobox multi-value chips/grouping and Command grouping/controlled activeValue', async () => {
    vi.useFakeTimers();
    const adapt = createReactAdapter({ ...React, createPortal });
    const components = Object.fromEntries(
      [...Object.entries(combobox), ...Object.entries(command)]
        .filter(([k]) => /^(combobox|command)[A-Z]/.test(k))
        .map(([k, p]) => [k, adapt(p as any)])
    );
    const refs: Record<string, any> = {};
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const renderNode = (node: SearchExtensionNode | string): any =>
      typeof node === 'string'
        ? node
        : React.createElement(
            components[node.part],
            {
              ...node.props,
              key: node.name,
              hostClassName: `test-sc-${node.name}`,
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
      await checkComboboxAndCommandExtensions({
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
