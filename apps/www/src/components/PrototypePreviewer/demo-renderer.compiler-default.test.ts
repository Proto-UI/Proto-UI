import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MissingCompiledHostsError } from './missing-compiled-hosts-error';
import { clearCompiledHostRetryCaches, preloadDemoWc, renderDemo } from './demo-renderer';
import type { DemoRenderResult } from './demo-types';

const state = vi.hoisted(() => ({
  loadPrototypes: vi.fn(async (_ids: string[], _signal?: AbortSignal) => {}),
  wcAdapterLoads: 0,
  adapterImports: [] as string[],
  reactRegistryLoads: 0,
  reactHosts: new Map<string, any>(),
  defaultReactHosts: new Map<string, any>(),
}));

function fakeHostMeta(load: () => Promise<any>) {
  return { trigger: false, facts: [], events: [], associations: false, load };
}

vi.mock('./preview-prototype-loader', () => ({
  loadPrototypes: (ids: string[], signal?: AbortSignal) => state.loadPrototypes(ids, signal),
}));

vi.mock('./wc-adapter', () => {
  state.wcAdapterLoads++;
  return {
    ensurePreviewAdapterRegistered: () => 'wc-mocked-adapter',
    setElementProps: () => {},
  };
});

vi.mock('@proto.ui/adapter-react', () => {
  state.adapterImports.push('@proto.ui/adapter-react');
  return {};
});
vi.mock('@proto.ui/adapter-vue', () => {
  state.adapterImports.push('@proto.ui/adapter-vue');
  return {};
});
vi.mock('@proto.ui/adapter-vue2', () => {
  state.adapterImports.push('@proto.ui/adapter-vue2');
  return {};
});

vi.mock('../../generated/compiled/react/index.mjs', () => {
  state.reactRegistryLoads++;
  return {
    get compilerHosts() {
      return state.reactHosts;
    },
    get default() {
      return state.defaultReactHosts;
    },
  };
});

vi.mock('../../generated/compiled/vue/index.mjs', () => ({
  get compilerHosts() {
    return state.vueHosts ?? new Map();
  },
  default: new Map(),
}));
vi.mock('../../generated/compiled/vue2/index.mjs', () => ({
  compilerHosts: new Map(),
  default: new Map(),
}));
vi.mock('../../generated/compiled/wc/previewer-registry.generated', () => {
  let cachedCtor: CustomElementConstructor | undefined;
  return {
    compilerPreviewWc: {
      'wc-test-button': {
        tagName: 'wc-test-compiled-button',
        propKeys: ['label'],
        trigger: false,
        load: async () => {
          if (!cachedCtor) {
            cachedCtor = class FakeCompiledButton extends HTMLElement {
              label = '';
              setProps(props: Record<string, unknown>) {
                if (typeof props.label === 'string') this.label = props.label;
                this.textContent = this.label;
              }
            };
          }
          return cachedCtor;
        },
      },
    },
    // Decoys that must never be spread into the compiler registry.
    compiledPreviewWc: {
      'wc-decoy-legacy': {
        tagName: 'wc-decoy-legacy',
        propKeys: [],
        ctor: class extends HTMLElement {},
      },
    },
    deferredPreviewWc: {
      'wc-decoy-deferred': { tagName: 'wc-decoy-deferred', propKeys: [] },
    },
  };
});

vi.mock('virtual:proto-ui/wc/base-tabs-content', () => ({
  BaseTabsContent: class extends HTMLElement {
    setProps() {}
  },
}));
vi.mock('virtual:proto-ui/wc/brutalist-tabs-content', () => ({
  BrutalistTabsContent: class extends HTMLElement {
    setProps() {}
  },
}));
vi.mock('virtual:proto-ui/wc/duostrap-tabs-content', () => ({
  DuostrapTabsContent: class extends HTMLElement {
    setProps() {}
  },
}));
vi.mock('virtual:proto-ui/wc/liquid-glass-surface-root', () => ({
  LiquidGlassSurfaceRoot: class extends HTMLElement {
    setProps() {}
  },
}));
vi.mock('virtual:proto-ui/wc/liquid-glass-tabs-content', () => ({
  LiquidGlassTabsContent: class extends HTMLElement {
    setProps() {}
  },
}));

const views: DemoRenderResult[] = [];
beforeEach(() => {
  state.loadPrototypes.mockClear();
  state.wcAdapterLoads = 0;
  state.adapterImports.length = 0;
  state.reactRegistryLoads = 0;
  state.defaultReactHosts = new Map([
    ['default-only-host', fakeHostMeta(async () => ({ default: () => ({}) }))],
  ]);
  state.reactHosts = new Map([
    [
      'test-compiled-button',
      {
        trigger: false,
        facts: [],
        events: [],
        associations: false,
        load: async () => ({
          default: (ReactLib: any) => (props: any) =>
            ReactLib.createElement('button', { className: 'compiled-btn' }, props.children),
        }),
      },
    ],
  ]);
  (state as any).vueHosts = new Map();
  clearCompiledHostRetryCaches();
});
afterEach(async () => {
  for (const view of views.splice(0)) await view.destroy();
  document.body.replaceChildren();
});

describe('renderDemo compiler-only default', () => {
  for (const runtime of ['react', 'vue', 'vue2', 'wc'] as const) {
    it(`${runtime}: pure box renders without adapter, prototypes or host registry module`, async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const view = await renderDemo({
        runtime,
        host,
        demo: { type: 'demo', root: { kind: 'box', children: ['Plain box text'] } },
      });
      views.push(view);
      expect(host.textContent).toContain('Plain box text');
      expect(state.adapterImports).toEqual([]);
      expect(state.loadPrototypes).not.toHaveBeenCalled();
      if (runtime === 'react') expect(state.reactRegistryLoads).toBe(0);
    });

    it(`${runtime}: missing compiled host rejects with MissingCompiledHostsError and zero adapter/prototype loads`, async () => {
      const host = document.createElement('div');
      document.body.append(host);
      await expect(
        renderDemo({
          runtime,
          host,
          demo: { type: 'demo', root: { kind: 'proto', prototypeId: 'unregistered-prototype-id' } },
        })
      ).rejects.toBeInstanceOf(MissingCompiledHostsError);
      expect(state.adapterImports).toEqual([]);
      expect(state.loadPrototypes).not.toHaveBeenCalled();
      expect(state.wcAdapterLoads).toBe(0);
    });
  }

  it('treats a registry module without compilerHosts as empty even if default has entries', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    await expect(
      renderDemo({
        runtime: 'react',
        host,
        demo: { type: 'demo', root: { kind: 'proto', prototypeId: 'default-only-host' } },
      })
    ).rejects.toMatchObject({
      name: 'MissingCompiledHostsError',
      missingIds: ['default-only-host'],
      framework: 'React',
    });
  });

  it('mounts a compilerHosts React entry without loading any adapter', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({
      runtime: 'react',
      host,
      demo: {
        type: 'demo',
        root: { kind: 'proto', prototypeId: 'test-compiled-button', children: ['Compiled label'] },
      },
    });
    views.push(view);
    expect(host.querySelector('button.compiled-btn')?.textContent).toBe('Compiled label');
    expect(state.adapterImports).toEqual([]);
    expect(state.loadPrototypes).not.toHaveBeenCalled();
  });

  it('renders compilerPreviewWc WC entries and never implicitly spreads compiledPreviewWc', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({
      runtime: 'wc',
      host,
      demo: {
        type: 'demo',
        root: { kind: 'proto', prototypeId: 'wc-test-button', props: { label: 'WC compiled' } },
      },
    });
    views.push(view);
    const el = host.querySelector('wc-test-compiled-button');
    expect(el).toBeTruthy();
    expect(el?.textContent).toBe('WC compiled');

    await expect(
      renderDemo({
        runtime: 'wc',
        host,
        demo: { type: 'demo', root: { kind: 'proto', prototypeId: 'wc-decoy-legacy' } },
      })
    ).rejects.toMatchObject({
      name: 'MissingCompiledHostsError',
      framework: 'Web Components',
    });
    expect(state.wcAdapterLoads).toBe(0);
    expect(state.loadPrototypes).not.toHaveBeenCalled();
  });

  it('does not inherit adapter authorization from an ancestor attribute in renderDemo', async () => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-preview-host-mode', 'adapter');
    const host = document.createElement('div');
    wrapper.append(host);
    document.body.append(wrapper);
    await expect(
      renderDemo({
        runtime: 'react',
        host,
        demo: { type: 'demo', root: { kind: 'proto', prototypeId: 'default-only-host' } },
      })
    ).rejects.toBeInstanceOf(MissingCompiledHostsError);
    expect(state.adapterImports).toEqual([]);
  });
});

describe('preloadDemoWc authorization', () => {
  it('never loads the WC adapter or prototype modules in compiler mode, even with adapter-routed IDs', async () => {
    await preloadDemoWc(
      { kind: 'proto', prototypeId: 'wc-decoy-legacy' },
      new AbortController().signal
    );
    expect(state.wcAdapterLoads).toBe(0);
    expect(state.loadPrototypes).not.toHaveBeenCalled();
  });

  it('loads the WC adapter and prototypes only for explicit adapter mode', async () => {
    await preloadDemoWc(
      { kind: 'proto', prototypeId: 'wc-decoy-legacy' },
      new AbortController().signal,
      'adapter'
    );
    expect(state.wcAdapterLoads).toBe(1);
    expect(state.loadPrototypes).toHaveBeenCalledWith(['wc-decoy-legacy'], expect.any(AbortSignal));
  });
});
