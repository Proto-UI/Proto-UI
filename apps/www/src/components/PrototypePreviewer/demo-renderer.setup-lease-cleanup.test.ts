import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderDemo } from './demo-renderer';
import { releaseHostMount } from './runtimes/host-mount';
import type { RuntimeId } from './runtimes/ids';

vi.mock('./runtimes/react-runtime', async (original) => {
  const actual = await original<typeof import('./runtimes/react-runtime')>();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const require = createRequire(resolve('packages/adapters/react/package.json'));
  return {
    ...actual,
    loadReact: async () => ({
      React: require('react'),
      ReactDOM: { ...require('react-dom'), ...require('react-dom/client') },
    }),
  };
});

vi.mock('./runtimes/vue-runtime', async (original) => {
  const actual = await original<typeof import('./runtimes/vue-runtime')>();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const require = createRequire(resolve('packages/adapters/vue/package.json'));
  return { ...actual, loadVue: async () => require('vue') };
});

vi.mock('./runtimes/vue2-runtime', async (original) => {
  const actual = await original<typeof import('./runtimes/vue2-runtime')>();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const require = createRequire(resolve('packages/adapters/vue2/package.json'));
  return { ...actual, loadVue2: async () => require('vue') };
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const RUNTIMES: readonly RuntimeId[] = ['wc', 'react', 'vue', 'vue2'];

describe('demo renderer setup cleanup when lease ends synchronously inside demo.setup()', () => {
  it.each(RUNTIMES)(
    '%s invokes returned setup cleanup when releaseHostMount runs synchronously inside setup()',
    async (runtime) => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const setupCleanup = vi.fn();

      const rendered = await renderDemo({
        runtime,
        host,
        demo: {
          type: 'demo',
          root: { kind: 'box', children: ['Hello'] },
          setup({ host: setupHost }) {
            releaseHostMount(setupHost);
            return setupCleanup;
          },
        },
      });

      expect(setupCleanup).toHaveBeenCalledTimes(1);
      rendered.destroy();
      expect(setupCleanup).toHaveBeenCalledTimes(1);
      expect(host.childNodes).toHaveLength(0);
    }
  );

  it.each(RUNTIMES)(
    '%s invokes returned setup cleanup and abandons lease when isCurrent flips false inside setup()',
    async (runtime) => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const setupCleanup = vi.fn();
      let current = true;

      const rendered = await renderDemo({
        runtime,
        host,
        isCurrent: () => current,
        demo: {
          type: 'demo',
          root: { kind: 'box', children: ['Hello'] },
          setup() {
            current = false;
            return setupCleanup;
          },
        },
      });

      expect(setupCleanup).toHaveBeenCalledTimes(1);
      expect(host.childNodes).toHaveLength(0);
      rendered.destroy();
      expect(setupCleanup).toHaveBeenCalledTimes(1);
    }
  );
});
