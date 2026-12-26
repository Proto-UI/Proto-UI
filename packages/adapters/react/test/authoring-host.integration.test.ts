import { authoringConformance } from '../../base/test/fixtures/authoring-conformance';
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createReactAdapter } from '../src';
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;
authoringConformance('react', async (proto, opt, initial) => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const Component = createReactAdapter(React)(proto, opt);
  const ref = React.createRef<React.ComponentRef<typeof Component>>();
  const update = async (props: Record<string, unknown>) => {
    await act(async () => root.render(React.createElement(Component, { ...props, ref })));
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
