import {
  authoringConformance,
  type PilotContent,
} from '../../base/test/fixtures/authoring-conformance';
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createReactAdapter } from '../src';
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;
authoringConformance('react', async (proto, opt, initial, content) => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const adapt = createReactAdapter(React);
  const Component = adapt(proto, opt);
  const components = new Map();
  const childComponent = (proto: any) => {
    if (!components.has(proto)) components.set(proto, adapt(proto));
    return components.get(proto);
  };
  const ref = React.createRef<React.ComponentRef<typeof Component>>();
  const renderContent = (value: PilotContent | undefined): React.ReactNode => {
    if (value === undefined) return null;
    if (typeof value === 'string') return React.createElement('span', null, value);
    if (Array.isArray(value))
      return value.map((child, i) =>
        React.createElement(React.Fragment, { key: i }, renderContent(child))
      );
    const node = value as Exclude<PilotContent, string | readonly PilotContent[]>;
    return React.createElement(
      node.prototype ? childComponent(node.prototype) : node.tag!,
      node.props,
      renderContent(node.children)
    );
  };
  const children = renderContent(content);
  const update = async (props: Record<string, unknown>) => {
    await act(async () => root.render(React.createElement(Component, { ...props, ref }, children)));
  };
  await update(initial);
  return {
    root: () => host.firstElementChild as HTMLElement,
    exposes: () => ref.current!.getExposes() as Record<string, (...args: unknown[]) => unknown>,
    update,
    async flush(fn) {
      await act(async () => {
        fn?.();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
    },
    async dispose() {
      await act(async () => root.unmount());
      host.remove();
    },
  };
});
