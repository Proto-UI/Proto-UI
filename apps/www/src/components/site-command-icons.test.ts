import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREFERRED_ADAPTER_EVENT, PREFERRED_ADAPTER_KEY } from './adapter-preference';
import { findRegisteredPrototype } from './PrototypePreviewer/registry';
import { initDocumentationSearchCommands, searchCommandParticipant } from './site-search-commands';

// Fail closed if any command's real loader graph evaluates the complete catalog.
// This is deliberately not a mock of the icon Prototype, renderer or Adapter.
const catalog = vi.hoisted(() => ({ evaluations: 0 }));
vi.mock('../../../../packages/prototypes/lucide/src/generated/icon-registry', () => {
  catalog.evaluations++;
  throw new Error('Command startup must not evaluate the full Lucide catalog');
});

// Replace CDN acquisition only. Installed frameworks, real Adapters, actual
// prototype loaders, composition and owner lifecycle all execute in Happy DOM.
vi.mock('./PrototypePreviewer/runtimes/react-runtime', async (original) => {
  const actual = await original<typeof import('./PrototypePreviewer/runtimes/react-runtime')>();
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
vi.mock('./PrototypePreviewer/runtimes/vue-runtime', async (original) => {
  const actual = await original<typeof import('./PrototypePreviewer/runtimes/vue-runtime')>();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const require = createRequire(resolve('packages/adapters/vue/package.json'));
  return { ...actual, loadVue: async () => require('vue') };
});
vi.mock('./PrototypePreviewer/runtimes/vue2-runtime', async (original) => {
  const actual = await original<typeof import('./PrototypePreviewer/runtimes/vue2-runtime')>();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const require = createRequire(resolve('packages/adapters/vue2/package.json'));
  return { ...actual, loadVue2: async () => require('vue') };
});
vi.mock('./PrototypePreviewer/projection-theme', async (original) => ({
  ...(await original<typeof import('./PrototypePreviewer/projection-theme')>()),
  resolveProjectionThemeSurfaceStyle: () => ({
    '--pui-background': '#fff',
    '--pui-foreground': '#111',
  }),
  applyProjectionThemeSurfaceStyle: () => {},
  watchProjectionThemeSurfaceStyle: (
    _family: unknown,
    _root: unknown,
    change: (theme: Record<string, string>) => void
  ) => {
    change({ '--pui-background': '#fff', '--pui-foreground': '#111' });
    return () => {};
  },
}));

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  document.body.replaceChildren();
  localStorage.clear();
  delete document.documentElement.dataset.siteLibraryFamily;
  vi.restoreAllMocks();
});

function expectSvg(host: Element, size: number) {
  expect(host.querySelectorAll('svg')).toHaveLength(1);
  const svg = host.querySelector('svg')!;
  expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
  expect(svg.getAttribute('width')).toBe(String(size));
  expect(svg.getAttribute('height')).toBe(String(size));
  expect(svg.getAttribute('stroke')).toBe('currentColor');
  expect(svg.getAttribute('fill')).toBe('none');
  expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
  return svg;
}

describe('bounded command icons through real loaders and Adapters (host-unit evidence)', () => {
  for (const runtime of ['wc', 'react', 'vue', 'vue2'] as const) {
    for (const family of ['shadcn', 'brutalist'] as const) {
      it(`${runtime}/${family}: compiled Search glyphs preserve command focus and identity`, async () => {
        localStorage.setItem(PREFERRED_ADAPTER_KEY, runtime);
        const root = document.createElement('site-search');
        root.dataset.searchInitialFamily = family;
        root.innerHTML =
          '<div data-search-command-mount="open"></div><div data-search-command-mount="close"></div><div data-search-command-mount="retry"></div>';
        document.body.append(root);
        const participant = searchCommandParticipant(root);
        const callbacks = { open: vi.fn(), close: vi.fn(), retry: vi.fn() };
        participant.bind(callbacks);
        const handle = initDocumentationSearchCommands(participant);
        cleanups.push(
          () => participant.dispose(),
          () => handle.destroy()
        );
        await handle.ready;
        expect(root.dataset.searchView).toBe('ready');
        expect(root.dataset.searchRuntime).toBe(runtime);
        expect(root.dataset.searchFamily).toBe(family);
        const open = root.querySelector<HTMLElement>('[data-search-command="open"]')!;
        const close = root.querySelector<HTMLElement>('[data-search-command="close"]')!;
        const retry = root.querySelector<HTMLElement>('[data-search-command="retry"]')!;
        const search = expectSvg(open, 16);
        expect(search.querySelector('path')?.getAttribute('d')).toBe('m21 21-4.34-4.34');
        expect(search.querySelector('circle')?.getAttribute('r')).toBe('8');
        expect(search.querySelector('circle')?.getAttribute('cx')).toBe('11');
        expect(search.querySelector('circle')?.getAttribute('cy')).toBe('11');
        expect(
          [...expectSvg(close, 16).querySelectorAll('path')].map((p) => p.getAttribute('d'))
        ).toEqual(['M18 6 6 18', 'm6 6 12 12']);
        expect(findRegisteredPrototype('lucide-search-icon')).toBeUndefined();
        expect(findRegisteredPrototype('lucide-x-icon')).toBeUndefined();
        expect(findRegisteredPrototype('lucide-arrow-right-icon')).toBeUndefined();
        expect(retry.querySelector('svg')).toBeNull();
        participant.focus('open');
        await vi.waitFor(() => expect(document.activeElement).toBe(open));
        await vi.waitFor(() => expect(open.getAttribute('aria-disabled')).toBe('false'));
        open.click();
        await vi.waitFor(() => expect(callbacks.open).toHaveBeenCalledTimes(1));
        participant.setRetryDisabled(true);
        await vi.waitFor(() => expect(retry.getAttribute('aria-disabled')).toBe('true'));
        expect(root.querySelector('[data-search-command="open"]')).toBe(open);
        expect(document.activeElement).toBe(open);
        expect(catalog.evaluations).toBe(0);
      }, 20_000);
    }
  }
});
