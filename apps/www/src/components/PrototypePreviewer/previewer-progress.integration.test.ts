import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { retainHappyDomMutationCallbacks } from '../../../../../scripts/test/happy-dom-mutation-keepalive.mjs';

let observerKeeper: ReturnType<typeof retainHappyDomMutationCallbacks>;
beforeAll(() => {
  observerKeeper = retainHappyDomMutationCallbacks(window);
});
afterAll(() => observerKeeper.restore());

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const gates = vi.hoisted(() => ({
  adapterModuleGate: undefined as Promise<void> | undefined,
  loadReactImpl: undefined as undefined | (() => Promise<unknown>),
  compiledLoadImpl: undefined as undefined | ((id: string) => Promise<unknown>),
  protoLoadImpl: undefined as undefined | ((ids: string[]) => Promise<void>),
  reactMountImpl: undefined as undefined | ((host: HTMLElement) => Promise<void>),
  surfaceReadyImpl: undefined as undefined | (() => Promise<unknown>),
  compiledLoad: vi.fn(),
  demoLoad: vi.fn(),
  nativeMount: vi.fn(),
}));

const loadPrototypesSpy = vi.hoisted(() =>
  vi.fn(async (ids: string[]) => {
    await gates.protoLoadImpl?.(ids);
  })
);

vi.mock('@proto.ui/adapter-react', async () => {
  if (gates.adapterModuleGate) await gates.adapterModuleGate;
  return { createReactAdapter: vi.fn(() => function FakeReactAdapter() {}) };
});
vi.mock('./runtimes/react-runtime', () => ({
  loadReact: () =>
    gates.loadReactImpl ? gates.loadReactImpl() : Promise.resolve({ React: {}, ReactDOM: {} }),
}));
vi.mock('./preview-material-sink', () => ({ createPreviewMaterialSink: () => ({}) }));
vi.mock('../../generated/compiled/react/index.mjs', () => {
  const makeEntry = (id: string) => {
    return {
      trigger: false,
      facts: [],
      events: [],
      associations: false,
      load: () => {
        gates.compiledLoad(id);
        return gates.compiledLoadImpl
          ? gates.compiledLoadImpl(id)
          : Promise.resolve({ default: () => function FakeCompiledHost() {} });
      },
    };
  };
  return {
    default: new Map([
      ['test-compiled-leaf', makeEntry('test-compiled-leaf')],
      ['test-compiled-leaf-2', makeEntry('test-compiled-leaf-2')],
    ]),
  };
});
vi.mock('./preview-prototype-loader', () => ({
  loadPrototype: vi.fn(async () => true),
  loadPrototypes: (ids: string[]) => loadPrototypesSpy(ids),
}));
vi.mock('./native-frame', () => ({ mountNativeFrame: gates.nativeMount }));
vi.mock('./demo-modules', () => ({
  demoModuleCount: () => 3,
  warmDemoModules: vi.fn(),
  loadDemo: async (id: string) => {
    gates.demoLoad(id);
    if (id === 'box-demo') {
      return {
        type: 'demo',
        root: {
          kind: 'box',
          children: [{ kind: 'box', className: 'pure-box-leaf', children: ['hello box'] }],
        },
      };
    }
    if (id === 'precompiled-demo') {
      return {
        type: 'demo',
        root: {
          kind: 'box',
          children: [{ kind: 'proto', prototypeId: 'test-compiled-leaf' }],
        },
      };
    }
    return {
      type: 'demo',
      root: {
        kind: 'box',
        children: [{ kind: 'proto', prototypeId: 'test-adapter-leaf' }],
      },
    };
  },
}));
vi.mock('./preview-sources', () => ({
  preloadPreviewer: vi.fn(),
  previewSources: async (root: any, _runtime: string) => {
    const ids = new Set<string>();
    let compiled = 0;
    const visit = (node: any) => {
      if (!node || typeof node !== 'object') return;
      if (node.kind === 'proto') {
        if (node.prototypeId === 'test-compiled-leaf') compiled++;
        else ids.add(node.prototypeId);
      }
      for (const child of node.children ?? []) visit(child);
    };
    visit(root);
    const stages = ids.size
      ? (['load', 'adapt', 'render'] as const)
      : compiled
        ? (['load', 'compile', 'render'] as const)
        : (['load', 'render'] as const);
    return { ids, compiledOnly: ids.size === 0, stages };
  },
}));
vi.mock('./runtime-preview-surface', () => ({
  createRuntimePreviewSurface: (child: any) => ({
    demo: { ...child, setup: undefined },
    // Read the readiness gate lazily at await time, after mount has run.
    ready: {
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        (gates.surfaceReadyImpl ? gates.surfaceReadyImpl() : Promise.resolve()).then(
          resolve,
          reject
        ),
    },
    setAppearance: vi.fn(async () => {}),
    dispose: vi.fn(),
  }),
}));
vi.mock('./projection-theme', () => ({
  resolveProjectionThemeSurfaceStyle: () => ({}),
  scheduleProjectionThemeRead: async (_root: HTMLElement, read: () => unknown) => read(),
  watchProjectionThemeSurfaceStyle: () => () => {},
}));
vi.mock('./code-panel-client', () => ({ refreshCodePanel: vi.fn() }));
vi.mock('../site-library-family', () => ({ runtimePreviewFamily: () => 'shadcn' }));
vi.mock('../site-shadcn-controls', () => ({
  initSiteShadcnControls: () => {},
  selectValue: (root: HTMLElement) => root.dataset.value ?? 'react',
  setSelectValue: (root: HTMLElement, value: string) => {
    root.dataset.value = value;
  },
  setSiteSelectDisabled: () => {},
}));
vi.mock('./registry', () => ({ getPrototype: () => ({}) }));
vi.mock('./wc-adapter', () => ({
  ensurePreviewAdapterRegistered: () => 'div',
  setElementProps: () => {},
  setElementAssociations: () => {},
  getElementProps: () => ({}),
  getElementAssociations: () => ({}),
}));
vi.mock('./renderers/react', () => ({
  renderDemoReact: async (opt: { host: HTMLElement }) => {
    if (gates.reactMountImpl) await gates.reactMountImpl(opt.host);
    opt.host.replaceChildren();
    const marker = document.createElement('div');
    marker.setAttribute('data-test-react-mounted', '');
    opt.host.appendChild(marker);
    return { destroy: vi.fn(async () => {}) };
  },
}));

import { initPreviewer } from './previewer-client';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function progressRoot(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[data-preview-progress]');
}

function progressLabel(container: HTMLElement) {
  return container.querySelector<HTMLElement>('.pui-preview-progress__label')?.textContent ?? null;
}

function progressCount(container: HTMLElement) {
  const count = container.querySelector<HTMLElement>('.pui-preview-progress__count');
  return count && !count.hidden ? count.textContent : null;
}

async function waitForLabel(container: HTMLElement, expected: string) {
  await vi.waitFor(() => expect(progressLabel(container)).toBe(expected), { timeout: 2000 });
}

describe('previewer progress stage alignment integration', () => {
  const created: HTMLElement[] = [];

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    document.documentElement.lang = 'zh-CN';
    gates.adapterModuleGate = undefined;
    gates.loadReactImpl = undefined;
    gates.compiledLoadImpl = undefined;
    gates.protoLoadImpl = undefined;
    gates.reactMountImpl = undefined;
    gates.surfaceReadyImpl = undefined;
    gates.compiledLoad.mockClear();
    gates.demoLoad.mockClear();
    gates.nativeMount.mockReset();
    loadPrototypesSpy.mockClear();
  });

  afterEach(async () => {
    for (const root of created.splice(0)) {
      (root as any).__previewer__?.destroy?.();
      root.remove();
    }
    await sleep(0);
  });

  function mountPreviewer(options: { initialRuntime: 'react' | 'wc'; demoId: string }) {
    const root = document.createElement('div');
    root.dataset.nativeTargets = 'gpui flutter';
    root.dataset.nativeComponent = 'button';
    root.innerHTML = '<select></select><div class="host"></div>';
    document.body.appendChild(root);
    created.push(root);
    initPreviewer({
      root,
      demoId: options.demoId,
      initialRuntime: options.initialRuntime,
      demoProps: {},
      runtimeList: ['react', 'wc'],
    });
    return root;
  }

  it('keeps prototype downloads in load, adapter module preparation in adapt, and render only at mount', async () => {
    // First adapter-module import in this file: pause the real dynamic import edge.
    const adapterGate = deferred();
    gates.adapterModuleGate = adapterGate.promise;
    const protoGate = deferred();
    gates.protoLoadImpl = () => protoGate.promise;

    const root = mountPreviewer({ initialRuntime: 'react', demoId: 'adapter-demo' });
    expect(root.querySelector('.host')).toBeTruthy();

    // 1. Prototype download pending: progress is in load with a 3-step plan, not adapt.
    await sleep(150);
    expect(progressLabel(root)).toBe('正在加载组件');
    expect(progressCount(root)).toBe('1/3');
    expect(loadPrototypesSpy).toHaveBeenCalledWith(['test-adapter-leaf']);

    // 2. Release prototype download: adapter module download is pending -> adapt.
    const surfaceGate = deferred();
    gates.surfaceReadyImpl = () => surfaceGate.promise;
    protoGate.resolve();
    await vi.waitFor(() => expect(progressLabel(root)).toBe('正在适配 React'));
    expect(progressCount(root)).toBe('2/3');

    // 3. Release adapter module: mount runs -> render, and stays render until surface.ready.
    adapterGate.resolve();
    await waitForLabel(root, '正在渲染组件');
    expect(progressCount(root)).toBe('3/3');
    expect(root.querySelector('[data-test-react-mounted]')).toBeTruthy();

    surfaceGate.resolve();
    await vi.waitFor(() => expect((root as any).__previewer__?.getCurrentRuntime()).toBe('react'));
    await vi.waitFor(() => expect(progressRoot(root)).toBeNull());
  });

  it('keeps compiled chunk downloads in load and skips adapt for precompiled and pure box paths', async () => {
    const chunkGate = deferred();
    gates.compiledLoadImpl = () =>
      chunkGate.promise.then(() => ({ default: () => function FakeCompiledHost() {} }));

    const root = mountPreviewer({ initialRuntime: 'react', demoId: 'precompiled-demo' });
    await sleep(150);
    expect(progressLabel(root)).toBe('正在加载组件');
    // A compiled-only composition plans its own compile stage and never an adapt one.
    expect(progressCount(root)).toBe('1/3');
    expect(
      progressRoot(root)?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuemax')
    ).toBe('3');

    // Chunk finishes: binding the artifact is compile, mount reports render.
    const readyGate = deferred();
    gates.surfaceReadyImpl = () => readyGate.promise;
    chunkGate.resolve();
    await waitForLabel(root, '正在渲染组件');
    expect(progressCount(root)).toBe('3/3');
    expect(root.querySelector('[data-test-react-mounted]')).toBeTruthy();
    expect(gates.compiledLoad.mock.calls).toEqual([['test-compiled-leaf']]);
    readyGate.resolve();
    await vi.waitFor(() => expect(progressRoot(root)).toBeNull());
    expect(loadPrototypesSpy).not.toHaveBeenCalled();

    // Pure box on WC: only plain DOM, skips adapt, reports render at mount.
    const boxReady = deferred();
    gates.surfaceReadyImpl = () => boxReady.promise;
    const boxRoot = mountPreviewer({ initialRuntime: 'wc', demoId: 'box-demo' });
    await vi.waitFor(() => expect(boxRoot.textContent).toContain('hello box'));
    await sleep(150);
    expect(progressLabel(boxRoot)).toBe('正在渲染组件');
    expect(progressCount(boxRoot)).toBe('2/2');
    boxReady.resolve();
    await vi.waitFor(() => expect(progressRoot(boxRoot)).toBeNull());
    expect(loadPrototypesSpy).not.toHaveBeenCalled();
  });

  it('never shows progress for switches that complete within 120ms', async () => {
    const root = mountPreviewer({ initialRuntime: 'wc', demoId: 'box-demo' });
    await vi.waitFor(() => expect((root as any).__previewer__?.getCurrentRuntime()).toBe('wc'));
    await sleep(160);
    expect(progressRoot(root)).toBeNull();
    expect(root.textContent).toContain('hello box');
  });

  it('keeps only the newest generation in charge of progress during rapid switches', async () => {
    const slowProto = deferred();
    gates.protoLoadImpl = () => slowProto.promise;
    const root = mountPreviewer({ initialRuntime: 'react', demoId: 'adapter-demo' });
    await sleep(150);
    expect(progressLabel(root)).toBe('正在加载组件');

    // Switch to WC while the React prototype download is still pending.
    gates.protoLoadImpl = async () => {};
    (root as any).__previewer__.switchRuntime('wc');
    await vi.waitFor(() => expect((root as any).__previewer__.getCurrentRuntime()).toBe('wc'));

    slowProto.resolve();
    await sleep(160);
    expect(progressRoot(root)).toBeNull();
    expect((root as any).__previewer__.getCurrentRuntime()).toBe('wc');
  });

  it('hands progress to native startup without requesting the web recipe again', async () => {
    const slow = deferred();
    gates.protoLoadImpl = () => slow.promise;
    const root = mountPreviewer({ initialRuntime: 'react', demoId: 'adapter-demo' });
    await waitForLabel(root, '正在加载组件');

    const frame = deferred();
    gates.nativeMount.mockReturnValue(frame.promise);
    const preview = (root as any).__previewer__;
    const switching = preview.switchRuntime('gpui');
    await vi.waitFor(() => expect(gates.nativeMount).toHaveBeenCalledOnce());
    expect(gates.nativeMount.mock.calls[0]![3]).toBe('button');
    slow.resolve();
    await sleep(150);
    expect(progressRoot(root)).toBeNull();
    expect(gates.demoLoad).toHaveBeenCalledOnce();
    frame.resolve();
    await switching;
    expect(preview.getCurrentRuntime()).toBe('gpui');
  });

  it('clears progress and surfaces the original error when a gated stage rejects', async () => {
    const chunkGate = deferred();
    gates.compiledLoadImpl = () => chunkGate.promise;
    // Force the precompiled recipe to also carry a prototype so loadPrototypes passes first.
    const root = mountPreviewer({ initialRuntime: 'react', demoId: 'precompiled-demo' });
    await sleep(150);
    expect(progressLabel(root)).toBe('正在加载组件');

    const failure = new Error('compiled chunk offline');
    chunkGate.reject(failure);
    await vi.waitFor(() =>
      expect(root.querySelector('.host')!.textContent).toContain('compiled chunk offline')
    );
    expect(progressRoot(root)).toBeNull();
  });

  it('reports the English stage copy when the document language is English', async () => {
    document.documentElement.lang = 'en';
    const loadReactGate = deferred<unknown>();
    gates.loadReactImpl = () => loadReactGate.promise;
    const mountGate = deferred();
    gates.reactMountImpl = () => mountGate.promise;

    const root = mountPreviewer({ initialRuntime: 'react', demoId: 'adapter-demo' });
    await waitForLabel(root, 'Adapting to React');
    expect(progressCount(root)).toBe('2/3');

    loadReactGate.resolve({ React: {}, ReactDOM: {} });
    await waitForLabel(root, 'Rendering component');
    expect(progressCount(root)).toBe('3/3');

    mountGate.resolve();
    await vi.waitFor(() => expect(progressRoot(root)).toBeNull());
  });
});
