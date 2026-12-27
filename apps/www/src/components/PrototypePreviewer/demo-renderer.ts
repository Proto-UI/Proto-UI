import { loadPrototypes } from './preview-prototype-loader';
import runtimeUrls from 'virtual:proto-ui/runtime-retry-urls';
import { planMaterialStages, withMaterialStages } from './demo-material-stages';
import {
  collectPrototypeIds,
  type DemoChild,
  type DemoRenderOptions,
  type DemoRenderResult,
} from './demo-types';
import { findPreviewMaterialProvider } from './preview-material-provider';
import { clearCompiledHostCaches, planCompiledHosts } from './renderers/compiled-framework';
import { resolveHostMode, type PreviewHostMode } from './host-mode';
import {
  MissingCompiledHostsError,
  compiledHostQueryKey,
  missingHostFrameworkLabel,
} from './missing-compiled-hosts-error';
import { renderDemoReact } from './renderers/react';
import {
  EMPTY_DEMO_RENDER,
  abandonLease,
  ownsLease,
  prepareDemoContext,
  revokeFailedDemoRender,
  runCleanupSteps,
  unsupportedRuntime,
} from './renderers/shared';
import { renderDemoVue } from './renderers/vue';
import { renderDemoVue2 } from './renderers/vue2';
import { renderDemoWc } from './renderers/wc';
import { claimHostMount } from './runtimes/host-mount';
import type { RuntimeId } from './runtimes/ids';
import { retryableModule } from './runtimes/retryable-module';
import {
  clearCompiledWcHostCaches,
  planPreviewWc,
  prepareCompiledPreviewWc,
  usesCompiledWc,
} from './wc-registry';

export { revokeFailedDemoRender };

// demo-renderer.ts is the sole owner of all dynamic runtime/adapter import()
// edges (enforced by runtime-retry-urls.mjs and check-website-production-bundle.mjs).
const reactAdapter = retryableModule(
  () => import('@proto.ui/adapter-react'),
  runtimeUrls.reactAdapter
);
const reactRuntime = retryableModule(
  () => import('./runtimes/react-runtime'),
  runtimeUrls.reactRuntime
);
const vueAdapter = retryableModule(() => import('@proto.ui/adapter-vue'), runtimeUrls.vueAdapter);
const vueRuntime = retryableModule(() => import('./runtimes/vue-runtime'), runtimeUrls.vueRuntime);
const vue2Adapter = retryableModule(
  () => import('@proto.ui/adapter-vue2'),
  runtimeUrls.vue2Adapter
);
const vue2Runtime = retryableModule(
  () => import('./runtimes/vue2-runtime'),
  runtimeUrls.vue2Runtime
);
const reactModules = (canLoad: () => boolean = () => true, compiledOnly = false) =>
  Promise.all([
    compiledOnly ? undefined : reactAdapter(),
    reactRuntime().then((runtime) => (canLoad() ? runtime.loadReact() : undefined)),
  ]);
const vueModules = (compiledOnly = false) =>
  Promise.all([compiledOnly ? undefined : vueAdapter(), vueRuntime()]);
const vue2Modules = (compiledOnly = false) =>
  Promise.all([compiledOnly ? undefined : vue2Adapter(), vue2Runtime()]);

/** A single prototype with only native children has no enclosing trigger group. */
export async function isCompiledLeaf(runtime: RuntimeId, id: string): Promise<boolean> {
  return runtime === 'wc'
    ? usesCompiledWc({ kind: 'proto', prototypeId: id }, { material: true })
    : (await planCompiledHosts(runtime, [id])).compiledOnly;
}

/**
 * Resolve a framework's browser dependency before replacing the currently
 * mounted demo. The renderer still owns the host lease and performs its own
 * load so direct callers remain safe; browser module imports are cached.
 */
// Framework adapters load through dynamic import() so the static entry closure
// (and its package budget) never includes React/Vue; prepareDemoRuntime warms
// the chunk so the runtime switch does not flash a skeleton.
export async function prepareDemoRuntime(runtime: RuntimeId, compiledOnly = false): Promise<void> {
  switch (runtime) {
    case 'wc':
      return;
    case 'react':
      await reactModules(undefined, compiledOnly);
      return;
    case 'vue':
      await (await vueModules(compiledOnly))[1].loadVue();
      return;
    case 'vue2':
      await (await vue2Modules(compiledOnly))[1].loadVue2();
      return;
    default:
      throw unsupportedRuntime(runtime);
  }
}

function hasLiquidSurface(node: DemoChild): boolean {
  return (
    typeof node !== 'string' &&
    node.kind !== 'text' &&
    ((node.kind === 'proto' && node.prototypeId.startsWith('liquid-glass-')) ||
      (node.children ?? []).some(hasLiquidSurface))
  );
}

/** Warm modules only. Material attachment and host registration require a lease. */
export async function preloadDemoWc(
  root: DemoChild,
  signal: AbortSignal,
  hostMode: PreviewHostMode = 'compiler'
) {
  if (signal.aborted) return;
  const { ids, deferred } = planPreviewWc(root, true);
  await Promise.all([
    ...Array.from(deferred, prepareCompiledPreviewWc),
    hasLiquidSurface(root) || planMaterialStages(root).length
      ? import('./preview-material-scene')
      : undefined,
    hostMode === 'adapter' && ids.size ? import('./wc-adapter') : undefined,
    hostMode === 'adapter' && ids.size ? loadPrototypes([...ids], signal) : undefined,
  ]);
}

/** Clear failed compiled-host caches before an explicit MissingCompiledHosts retry. */
export function clearCompiledHostRetryCaches(): void {
  clearCompiledHostCaches();
  clearCompiledWcHostCaches();
}

export async function renderDemo(opt: DemoRenderOptions): Promise<DemoRenderResult> {
  if (opt.isCurrent?.() === false) return EMPTY_DEMO_RENDER;
  opt = { ...opt, hostMode: resolveHostMode(opt.hostMode, opt.host) };
  const stages = planMaterialStages(opt.demo.root);
  let lease = claimHostMount(opt.host);
  let scene: ReturnType<
    typeof import('./preview-material-scene').createPreviewMaterialScene
  > | null = null;
  try {
    if (stages.length) {
      const { attachPreviewMaterialScene } = await import('./preview-material-scene');
      if (!ownsLease(opt, lease)) return abandonLease(lease);
      const originalOptions = opt;
      opt = {
        ...opt,
        demo: withMaterialStages(opt.demo, stages, attachPreviewMaterialScene, () =>
          ownsLease(originalOptions, lease)
        ),
      };
    }
    const automaticScene =
      opt.automaticMaterialScene !== false && !stages.length && hasLiquidSurface(opt.demo.root);
    for (;;) {
      if (automaticScene && !scene && !findPreviewMaterialProvider(opt.host)) {
        // Keep the browser canvas runtime and its CSS out of previews that inherit a scene.
        const { createPreviewMaterialScene } = await import('./preview-material-scene');
        if (!ownsLease(opt, lease)) return abandonLease(lease);
        // A host can inherit a provider during the import without losing its lease.
        if (findPreviewMaterialProvider(opt.host)) continue;
        scene = createPreviewMaterialScene(opt.host, { presentation: 'preview' });
        const original = lease;
        lease = {
          ...original,
          commit(cleanup) {
            return original.commit(() => {
              try {
                cleanup();
              } finally {
                scene?.dispose();
              }
            });
          },
        };
        const retiringScene = scene;
        original.commit(() => retiringScene.dispose());
        opt = { ...opt, host: scene.mount };
      }
      if (opt.runtime !== 'wc') break;
      const view = await renderDemoWc(opt, lease);
      // An empty result on a live lease returns scene selection to us before
      // any WC mounts. A superseded generation must never create a backdrop.
      if (view !== EMPTY_DEMO_RENDER || !lease.isCurrent()) return view;
      if (!ownsLease(opt, lease)) return abandonLease(lease);
    }
    // Dynamic slots declare their complete set of IDs up front. A compiled-only
    // demo therefore needs neither an adapter module nor a prototype lookup.
    const ids = new Set<string>();
    collectPrototypeIds(opt.demo.root, ids);
    const plan = await planCompiledHosts(
      opt.runtime,
      [...ids],
      opt.demo.root,
      !!findPreviewMaterialProvider(opt.host)
    );
    if (!ownsLease(opt, lease)) return abandonLease(lease);
    if (opt.hostMode === 'compiler') {
      // Compiler-only default never loads prototypes or Adapters and never
      // falls back to them on missing compiled products.
      const missing = [...ids].filter((id) => !plan.isCompiled(id)).sort();
      if (missing.length) {
        throw new MissingCompiledHostsError(
          missingHostFrameworkLabel(opt.runtime),
          missing.map((id) => ({ queryKey: compiledHostQueryKey(id), prototypeId: id }))
        );
      }
    } else {
      const adapterIds = [...ids].filter((id) => !plan.isCompiled(id));
      if (adapterIds.length) {
        await loadPrototypes(adapterIds);
        if (!ownsLease(opt, lease)) return abandonLease(lease);
      }
    }
    // Stage reporting observes real module, adapter-binding and mount boundaries
    // without reordering or serializing any load.
    const hasAdaptStage = opt.hostMode === 'adapter' && !plan.compiledOnly;
    const stagePlan = hasAdaptStage
      ? (['load', 'adapt', 'render'] as const)
      : (['load', 'render'] as const);
    let pendingCompiledModules = 0;
    let mountStarted = false;
    let lastStage: string | undefined;
    const syncStage = () => {
      const stage = mountStarted
        ? 'render'
        : pendingCompiledModules === 0 && hasAdaptStage
          ? 'adapt'
          : 'load';
      if (stage === lastStage) return;
      lastStage = stage;
      opt.onProgress?.({ plan: stagePlan, stage });
    };
    const trackModule = (request: Promise<unknown>): Promise<unknown> => {
      pendingCompiledModules++;
      return request.then(
        (value) => {
          pendingCompiledModules--;
          syncStage();
          return value;
        },
        (error) => {
          pendingCompiledModules--;
          throw error;
        }
      );
    };
    // Compiled chunks download concurrently with runtime and adapter modules.
    const compiledModulesReady = plan.preloadModules(trackModule);
    syncStage();
    const prepareFramework = async (runtime: object, dom?: object) => {
      const [compiled, material] = await Promise.all([
        plan.load(runtime, dom),
        hasAdaptStage ? import('./preview-material-sink') : undefined,
      ]);
      syncStage();
      return {
        compiled,
        createVisualSink: material?.createPreviewMaterialSink,
        context: prepareDemoContext(opt.demo, { isCompiled: (id) => compiled.has(id) }),
      };
    };
    const enterMount = () => {
      mountStarted = true;
      syncStage();
    };
    switch (opt.runtime) {
      case 'react': {
        const [[adapter, runtime]] = await Promise.all([
          reactModules(() => ownsLease(opt, lease), !hasAdaptStage),
          compiledModulesReady,
        ]);
        if (!runtime || !ownsLease(opt, lease)) {
          return abandonLease(lease);
        }
        const { compiled, context, createVisualSink } = await prepareFramework(
          runtime.React,
          runtime.ReactDOM
        );
        if (!ownsLease(opt, lease)) {
          context.dispose();
          return abandonLease(lease);
        }
        enterMount();
        return await renderDemoReact(opt, lease, context, {
          compiled,
          createVisualSink,
          createReactAdapter: adapter?.createReactAdapter,
          runtime,
        });
      }
      case 'vue': {
        const [[adapter, { loadVue }]] = await Promise.all([
          vueModules(!hasAdaptStage),
          compiledModulesReady,
        ]);
        if (!ownsLease(opt, lease)) {
          return abandonLease(lease);
        }
        const Vue = await loadVue();
        if (!ownsLease(opt, lease)) {
          return abandonLease(lease);
        }
        const { compiled, context, createVisualSink } = await prepareFramework(Vue);
        if (!ownsLease(opt, lease)) {
          context.dispose();
          return abandonLease(lease);
        }
        enterMount();
        return await renderDemoVue(opt, lease, context, {
          compiled,
          createVisualSink,
          createVueAdapter: adapter?.createVueAdapter,
          Vue,
        });
      }
      case 'vue2': {
        const [[adapter, { loadVue2, toVue2ComponentData, toVue2Runtime }]] = await Promise.all([
          vue2Modules(!hasAdaptStage),
          compiledModulesReady,
        ]);
        if (!ownsLease(opt, lease)) {
          return abandonLease(lease);
        }
        const Vue = await loadVue2();
        if (!ownsLease(opt, lease)) {
          return abandonLease(lease);
        }
        const { compiled, context, createVisualSink } = await prepareFramework(Vue);
        if (!ownsLease(opt, lease)) {
          context.dispose();
          return abandonLease(lease);
        }
        enterMount();
        return await renderDemoVue2(opt, lease, context, {
          compiled,
          createVisualSink,
          createVue2Adapter: adapter?.createVue2Adapter,
          Vue,
          toVue2ComponentData,
          toVue2Runtime,
        });
      }
      default:
        lease.release();
        throw unsupportedRuntime(opt.runtime);
    }
  } catch (error) {
    try {
      runCleanupSteps([
        () => scene?.dispose(),
        () => {
          lease.release();
        },
      ]);
    } catch {
      // A secondary teardown failure must not replace the initiating error,
      // including a falsy thrown value from demo setup or instance creation.
    }
    throw error;
  }
}
