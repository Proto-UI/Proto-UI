import * as React from 'react';
import { act } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, it, vi } from 'vitest';
import * as dropdown from '../../../prototypes/base/src/dropdown';
import * as menubar from '../../../prototypes/base/src/menubar';
import * as contextMenu from '../../../prototypes/base/src/context-menu';
import { createReactAdapter } from '../src';
import {
  checkMenuExtensions,
  type MenuExtensionNode,
} from '../../base/test/fixtures/menu-extensions-conformance';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('React Base Dropdown, Menubar, and ContextMenu extensions', () => {
  it('supports Grouping, CheckboxItem, RadioGroup/RadioItem, and Submenus across all three menu families', async () => {
    vi.useFakeTimers();
    const adapt = createReactAdapter({ ...React, createPortal });
    const components = Object.fromEntries(
      [...Object.entries(dropdown), ...Object.entries(menubar), ...Object.entries(contextMenu)]
        .filter(([k]) => /^(dropdown|menubar|contextMenu)[A-Z]/.test(k))
        .map(([k, p]) => [k, adapt(p as any)])
    );
    const refs: Record<string, any> = {};
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const renderNode = (node: MenuExtensionNode | string): any =>
      typeof node === 'string'
        ? node
        : React.createElement(
            components[node.part],
            {
              ...node.props,
              key: node.name,
              hostClassName: `test-me-${node.name}`,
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
      await checkMenuExtensions({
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
