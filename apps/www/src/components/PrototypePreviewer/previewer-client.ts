import { observePreviewerRemoval } from './previewer-removal';
import { createPreviewProfile } from './preview-profile';
import { createPreviewSettings } from './preview-settings';
import { createRuntimeTabs, type RuntimeTabsFocusLease } from './runtime-tabs';
// src/next-www/src/components/PrototypePreviewer/previewer-client.ts
import { loadPrototype, loadPrototypes } from './preview-prototype-loader';
import { loadDemo } from './demo-modules';
import { prepareDemoRuntime, renderDemo } from './demo-renderer';
import type { DemoSpec } from './demo-types';
import { collectPrototypeIds } from './demo-types';
import { previewSources } from './preview-sources';
import { createRuntimePreviewSurface } from './runtime-preview-surface';
import { runtimePreviewFamily } from '../site-library-family';
import {
  resolveProjectionThemeSurfaceStyle,
  scheduleProjectionThemeRead,
  watchProjectionThemeSurfaceStyle,
  type ProjectionThemeSurfaceStyle,
} from './projection-theme';
import { releaseHostMount } from './runtimes/host-mount';
import type { RuntimeId } from './runtimes/ids';
import {
  isNativeComponent,
  isNativeTarget,
  nativeNames,
  nativeTargets,
  type PreviewTarget,
} from './native-targets';
import { previewCodePanel } from './preview-code';
import {
  initSiteShadcnControls,
  selectValue,
  setSiteSelectDisabled,
  setSelectValue,
  type SiteSelectRoot,
} from '../site-shadcn-controls';
import { describeLazyChunkFailure, isLazyChunkFailure } from './lazy-chunk-recovery';
import { PREVIEW_ERROR_MARKER, PREVIEW_RECOVERY_ATTRIBUTE } from './preview-error-surface';
import { deferUntilDocsHeaderPrepared } from '../docs-header-preparation';
import { createPreviewProgress } from './preview-progress';

export { preloadPreviewer } from './preview-sources';
export { demoModuleCount, warmDemoModules } from './demo-modules';

const PREFERRED_ADAPTER_KEY = 'preferred-prototypes-adapter';
// Bind our one public preference event to its initiating logical request. A
// synchronous newer request can invalidate the remaining outer event delivery.
const runtimeBroadcastRequests = new WeakMap<
  Event,
  Readonly<{ source: HTMLElement; isCurrent(): boolean }>
>();

interface PreviewerOptions {
  root: HTMLElement;
  prototypeId?: string;
  demoId?: string;
  initialRuntime: RuntimeId;
  demoProps: Record<string, unknown>;
  runtimeList: RuntimeId[];
}

export function initPreviewer(options: PreviewerOptions) {
  const { root, prototypeId, demoId, initialRuntime, demoProps, runtimeList } = options;

  // 防重复初始化
  if (root.dataset.inited === '1') {
    console.warn('[PrototypePreviewer] already initialized:', root.dataset.previewerId);
    return;
  }
  root.dataset.inited = '1';

  const host = root.querySelector('.host') as HTMLElement;
  const progressContainer = host.parentElement instanceof HTMLElement ? host.parentElement : host;
  const progress = createPreviewProgress(progressContainer);
  const pathLanguage = root.ownerDocument.defaultView?.location.pathname ?? '';
  const progressLanguage =
    pathLanguage.startsWith('/zh-cn/') ||
    (root.ownerDocument.documentElement.lang || '').toLowerCase().startsWith('zh')
      ? 'zh'
      : 'en';
  // The renderer owns host children, including clearing them before asynchronous
  // preparation. Keep the initial status in its application shell until publish.
  const startupStatus = host.querySelector<HTMLElement>('.proto-previewer__skeleton');
  const startupShell = host.parentElement;
  const hostWasInert = host.inert;
  const hostPriorOpacity = host.style.getPropertyValue('opacity');
  const hostPriorOpacityPriority = host.style.getPropertyPriority('opacity');
  let startupPending = Boolean(startupStatus && startupShell);
  if (startupStatus && startupShell) {
    startupShell.insertBefore(startupStatus, host);
    startupShell.setAttribute('data-previewer-startup-shell', '');
    host.setAttribute('data-previewer-startup-pending', '');
    // Match projection-materializer: opacity suppresses paint without inheriting
    // visibility:hidden into Prototype roots or portal destination checks.
    host.style.setProperty('opacity', '0', 'important');
    host.inert = true;
  }
  const finishStartup = () => {
    if (!startupPending) return;
    startupPending = false;
    startupStatus!.remove();
    startupShell?.removeAttribute('data-previewer-startup-shell');
    host.removeAttribute('data-previewer-startup-pending');
    if (hostPriorOpacity)
      host.style.setProperty('opacity', hostPriorOpacity, hostPriorOpacityPriority);
    else host.style.removeProperty('opacity');
    host.inert = hostWasInert;
  };
  const selectRoot = root.querySelector<SiteSelectRoot>(
    '[data-adapter-select-root], wc-shadcn-select-root'
  );
  // Legacy embeds may provide a native runtime selector. Controls owned by a
  // mounted demo or the preset profile toolbar are independent consumers.
  const nativeSelect = selectRoot
    ? null
    : root.querySelector<HTMLSelectElement>('select:not(.host, .host *)');

  const readSelectValue = () =>
    selectRoot ? selectValue(selectRoot) : (nativeSelect?.value ?? initialRuntime);
  const writeSelectValue = (value: string) => {
    if (selectRoot) setSelectValue(selectRoot, value);
    else if (nativeSelect) nativeSelect.value = value;
  };
  const setPreviewerSelectDisabled = (disabled: boolean) => {
    runtimeTabs?.setDisabled(disabled);
    if (selectRoot) setSiteSelectDisabled(selectRoot, disabled);
    else if (nativeSelect) nativeSelect.disabled = disabled;
  };

  function preferredRuntime(): RuntimeId {
    try {
      const preferred = localStorage.getItem(PREFERRED_ADAPTER_KEY) as RuntimeId | null;
      if (preferred && runtimeList.includes(preferred)) return preferred;
    } catch {
      // localStorage is optional (for example, in privacy-restricted embeds).
    }
    return initialRuntime;
  }

  const selectedInitialRuntime = preferredRuntime();
  const component = root.dataset.nativeComponent;
  const targets: PreviewTarget[] = [
    ...runtimeList,
    ...nativeTargets.filter(
      (id) => isNativeComponent(component) && root.dataset.nativeTargets?.split(' ').includes(id)
    ),
  ];
  let nativeOwner: AbortController | undefined;
  const profile = createPreviewProfile(root);
  const tabsMount = root.querySelector<HTMLElement>('[data-runtime-tabs-mount]');
  const previewPanel = root.querySelector<HTMLElement>('[data-panel="preview"]');
  const runtimeTabs =
    tabsMount && previewPanel
      ? createRuntimeTabs({
          mount: tabsMount,
          panel: previewPanel,
          aside: root.querySelector<HTMLElement>('[data-preview-engine]') ?? undefined,
          family: runtimePreviewFamily(root),
          runtimes: targets,
          value: selectedInitialRuntime,
          onValueChange(value) {
            // Only this local activation owns focus return. The document broadcast
            // still synchronizes other previews, without granting them a lease.
            const requestVersion = version + 1;
            void switchTo(value, { focusLease: runtimeTabs?.captureFocusLease(value) });
            // An engine is a local opt-in, never a site-wide download preference.
            if (isNativeTarget(value)) return;
            const isCurrent = () =>
              !destroyed && version === requestVersion && requestedRuntime === value;
            // destroy() can synchronously request a newer runtime before the
            // async switch returns. That winner also owns storage/broadcast.
            if (!isCurrent()) return;
            try {
              localStorage.setItem(PREFERRED_ADAPTER_KEY, value);
            } catch {
              /* optional storage */
            }
            if (!isCurrent()) return;
            const event = new CustomEvent('proto-adapter:change', { detail: { adapter: value } });
            runtimeBroadcastRequests.set(event, { source: root, isCurrent });
            document.dispatchEvent(event);
          },
        })
      : null;
  const settings = createPreviewSettings(root, runtimePreviewFamily(root), () => {
    const target = requestedRuntime ?? currentDemo?.id;
    // Flutter and GPUI have one engine. The choice counts once a framework is shown again.
    if (target && !isNativeTarget(target)) void switchTo(target, { force: true });
  });
  const nativeSelectUsesPagePreference = Boolean(nativeSelect?.closest('[data-adapter-select]'));

  let currentDemo: { id: string; destroy: () => Promise<void> | void } | null = null;
  let requestedRuntime: PreviewTarget | null = null;
  let version = 0;
  let destroyed = false;
  let mounted = false;
  let stopThemeWatcher: (() => void) | null = null;
  let activeSurface: ReturnType<typeof createRuntimePreviewSurface> | null = null;
  let stopFamilyObserver: (() => void) | null = null;
  let destroyPromise: Promise<void> | null = null;
  let activeFocusLease: RuntimeTabsFocusLease | null = null;

  const sourcePanel = previewCodePanel(root, initialRuntime, () => profile?.syncCode());

  // Populate the shared Shadcn Select composition while retaining a native
  // fallback for the isolated unit-test harness and third-party embeds.
  if (selectRoot) {
    const content = selectRoot.querySelector<HTMLElement>('wc-shadcn-select-content');
    content?.replaceChildren();
    for (const id of runtimeList) {
      const item = document.createElement('wc-shadcn-select-item');
      item.dataset.value = id;
      item.dataset.textValue =
        (
          {
            wc: 'Web Components',
            react: 'React',
            vue: 'Vue',
            vue2: 'Vue 2',
          } as Record<string, string>
        )[id] || id;
      item.textContent = item.dataset.textValue;
      content?.appendChild(item);
    }
    initSiteShadcnControls(selectRoot);
    // AdapterSelect has an SSR `wc` seed. The preference-adjusted runtime is
    // authoritative for both the first mount and the visible selector.
    writeSelectValue(selectedInitialRuntime);
  } else if (nativeSelect) {
    nativeSelect.innerHTML = '';
    for (const id of runtimeList) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent =
        (
          {
            wc: 'Web Components',
            react: 'React',
            vue: 'Vue',
            vue2: 'Vue 2',
          } as Record<string, string>
        )[id] || id;
      if (id === selectedInitialRuntime) opt.selected = true;
      nativeSelect.appendChild(opt);
    }
  }

  function dispatch(name: string, detail: any) {
    root.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
  }

  // 动态加载原型模块
  let loaderPromise: Promise<void> | null = null;
  async function ensurePrototypeLoaded() {
    if (loaderPromise) return loaderPromise; // 已在加载中

    loaderPromise = (async () => {
      try {
        if (!prototypeId) {
          throw new Error('[PrototypePreviewer] missing prototypeId');
        }
        await loadPrototype(prototypeId);
      } catch (err) {
        loaderPromise = null;
        console.error('[PrototypePreviewer] 加载原型模块失败:', prototypeId, err);
        throw err;
      }
    })();

    return loaderPromise;
  }

  const reportSwitchError = (err: unknown) => {
    host.innerHTML = '';
    const message = (err as any)?.message || String(err);
    const chunkFailure = isLazyChunkFailure(err);
    const container = document.createElement('div');
    container.setAttribute(PREVIEW_RECOVERY_ATTRIBUTE, chunkFailure ? 'chunk' : 'error');
    container.style.cssText =
      'display:flex;flex-direction:column;align-items:center;gap:0.75rem;padding:2rem;font-family:var(--font-sans,system-ui,sans-serif);';
    const title = document.createElement('p');
    title.textContent = chunkFailure ? 'Prototype module failed to load' : 'Preview error';
    title.style.cssText = 'font-size:1.1rem;font-weight:600;margin:0;';
    title.style.color = 'var(--color-foreground,#111)';
    container.appendChild(title);
    const detail = document.createElement('p');
    detail.textContent = chunkFailure ? describeLazyChunkFailure() : message;
    detail.style.cssText = 'margin:0;font-size:0.9rem;max-width:36rem;text-align:center;';
    detail.style.color = 'var(--color-muted-foreground,#555)';
    container.appendChild(detail);
    if (chunkFailure) {
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:0.5rem;';
      // A failed dynamic import is cached by URL in the browser's module map,
      // so re-importing the same build-bound URL cannot recover it. Only a
      // fresh document can, because the page itself is served from the new
      // build and therefore references the new chunk URLs. The repository's
      // fresh-URL retry mechanism covers the runtime and adapter entries and
      // does not reach the glob-loaded prototype and demo modules.
      const reload = document.createElement('button');
      reload.type = 'button';
      reload.textContent = 'Reload page';
      // Paired theme tokens keep the label readable in both themes; a fixed
      // background with an inherited foreground is unreadable in dark mode.
      reload.style.cssText =
        'padding:0.4rem 1rem;border:1px solid var(--color-border,#999);border-radius:4px;cursor:pointer;font-size:0.85rem;';
      reload.style.background = 'var(--color-background,#fff)';
      reload.style.color = 'var(--color-foreground,#111)';
      reload.addEventListener('click', () => {
        window.location.reload();
      });
      actions.appendChild(reload);
      container.appendChild(actions);
    }
    const pre = document.createElement('pre');
    // Keep the shared marker text so the demo matrix and the browser harness
    // still recognize this surface as a failed preview.
    pre.textContent = `${PREVIEW_ERROR_MARKER}\n${(err as any)?.stack || message}`;
    pre.style.whiteSpace = 'pre-wrap';
    pre.style.color = 'var(--color-muted-foreground,#888)';
    pre.style.fontSize = '0.75rem';
    pre.style.maxWidth = '100%';
    pre.style.overflow = 'auto';
    container.appendChild(pre);
    host.appendChild(container);
    finishStartup();
    console.error(err);
    dispatch('error', { error: err });
  };

  async function switchTo(
    id: string,
    options: { force?: boolean; focusLease?: RuntimeTabsFocusLease | null } = {}
  ) {
    if (destroyed) {
      options.focusLease?.cancel();
      return;
    }
    const runtime = id as PreviewTarget;
    if (!targets.includes(runtime)) {
      options.focusLease?.cancel();
      return;
    }
    const activeRuntime = currentDemo?.id ?? null;
    if (
      !options.force &&
      (requestedRuntime === runtime || (requestedRuntime === null && activeRuntime === runtime))
    ) {
      options.focusLease?.cancel();
      writeSelectValue(runtime);
      return;
    }
    activeFocusLease?.cancel();
    const focusLease = options.focusLease ?? null;
    activeFocusLease = focusLease;
    let committed = false;
    requestedRuntime = runtime;
    // Native scenes own their startup status and do not need the web recipe.
    const native = isNativeTarget(runtime);
    settings.setNative(native);
    if (native) progress.done(version);
    const myVersion = ++version;
    // Invalidate a runtime that is still awaiting its loader before this
    // switch reaches the next runtime's mount() call.
    releaseHostMount(host);
    nativeOwner?.abort();
    nativeOwner = undefined;
    sourcePanel?.cancel();
    setPreviewerSelectDisabled(!native);
    profile?.setBusy(true);

    try {
      // Share the validated surface tokens. A timer that fires before the
      // recipe resolves uses CSS defaults and never performs a second read.
      let progressTheme: ProjectionThemeSurfaceStyle | undefined;
      if (!native) {
        const family = runtimePreviewFamily(root);
        progress.begin({
          generation: myVersion,
          family,
          language: progressLanguage,
          runtime,
          theme: () => progressTheme ?? {},
        });
        // The framework runtime chunk never depends on the recipe, so start its
        // download now instead of after source acquisition. Only the runtime is
        // warmed here: the Adapter module stays unloaded until this composition's
        // plan explicitly declares an Adapter host.
        void prepareDemoRuntime(runtime, true).catch(() => {});
      }
      // Recipe acquisition is pure module work; overlap it with tearing down the
      // previous runtime tree instead of serializing network/chunk latency.
      const nativeRequest = native ? import('./native-frame') : null;
      void nativeRequest?.catch(() => {});
      const demoRequest = !native && demoId ? loadDemo(demoId) : null;
      void demoRequest?.catch(() => {});
      stopThemeWatcher?.();
      stopThemeWatcher = null;
      stopFamilyObserver?.();
      stopFamilyObserver = null;
      activeSurface = null;
      const previous = currentDemo;
      currentDemo = null;
      if (previous) {
        await previous.destroy();
      } else host.replaceChildren();
      if (destroyed || myVersion !== version) return;
      runtimeTabs?.select(runtime);

      if (native) {
        if (!isNativeComponent(component)) throw new Error('Unknown native preview');
        profile?.suspend();
        const owner = new AbortController();
        nativeOwner = owner;
        const { mountNativeFrame } = await nativeRequest!;
        if (owner.signal.aborted) return;
        await mountNativeFrame(host, runtime, nativeNames[runtime], component, owner.signal);
        if (owner.signal.aborted) return;
        finishStartup();
        currentDemo = { id, destroy: () => owner.abort() };
      } else {
        let demo: DemoSpec;
        if (demoRequest) {
          demo = await demoRequest;
        } else {
          if (!prototypeId) throw new Error('[PrototypePreviewer] missing prototypeId');
          demo = { type: 'demo', root: { kind: 'proto', prototypeId, props: { ...demoProps } } };
        }
        if (destroyed || myVersion !== version) return;
        let family = runtimePreviewFamily(root);
        const profiled = profile?.prepare(demo);
        progressTheme = resolveProjectionThemeSurfaceStyle(family, root);
        const demoParts = new Set<string>();
        collectPrototypeIds(demo.root, demoParts);
        const surface = createRuntimePreviewSurface(
          profiled?.demo ?? demo,
          family,
          progressTheme,
          runtime
        );
        const { engine } = settings;
        const { ids, stages } = await previewSources(
          surface.demo.root,
          runtime,
          engine === 'adapter'
        );
        if (destroyed || myVersion !== version) return;
        progress.update(myVersion, { plan: stages, stage: 'load' });
        // Loading below consumes the set. The shell of the page is not a part of the demo.
        const adapterParts = [...ids].filter((id) => demoParts.has(id));
        if (!demoId && prototypeId && ids.has(prototypeId)) {
          await ensurePrototypeLoaded();
          if (destroyed || myVersion !== version) return;
          ids.delete(prototypeId);
        }
        if (ids.size) await loadPrototypes(Array.from(ids));
        if (destroyed || myVersion !== version) return;
        let maxStageRank = 0;
        const result = await renderDemo({
          runtime,
          engine,
          demo: surface.demo,
          host,
          isCurrent: () => !destroyed && myVersion === version,
          onProgress: ({ plan, stage }) => {
            // The renderer owns the plan; this generation only forwards it.
            // Material-scene re-entry can restart renderDemo, so advance once per stage.
            const rank = plan.indexOf(stage);
            if (rank <= maxStageRank) return;
            maxStageRank = rank;
            progress.update(myVersion, { plan, stage });
          },
        });
        const themeWatch: {
          stop?: () => void;
          latest?: ProjectionThemeSurfaceStyle;
          applied?: ProjectionThemeSurfaceStyle;
        } = {};
        const publishTheme = (theme: ProjectionThemeSurfaceStyle) => {
          themeWatch.latest = theme;
          if (!destroyed && myVersion === version && activeSurface === surface) {
            void surface
              .setAppearance(family, theme)
              .catch((error) => console.error('[RuntimeBox] Shell family update failed.', error));
          }
        };
        const watchTheme = () => watchProjectionThemeSurfaceStyle(family, root, publishTheme);
        try {
          await surface.ready;
          if (!destroyed && myVersion === version) {
            // The renderer already owns a framework root and setup resources.
            // Keep all unpublished shell preparation inside its cleanup boundary.
            const readAppearance = () => {
              if (destroyed || myVersion !== version) return null;
              const currentFamily = runtimePreviewFamily(root);
              family = currentFamily;
              // The initial watcher read belongs to this same publication batch.
              // Observe before writes, and retain changes during shell preparation
              // instead of rereading computed style after each owner's DOM write.
              themeWatch.stop = watchTheme();
              stopThemeWatcher = themeWatch.stop;
              return {
                family: currentFamily,
                theme: themeWatch.latest!,
              };
            };
            const appearance = startupPending
              ? await scheduleProjectionThemeRead(root, readAppearance)
              : readAppearance();
            if (appearance && !destroyed && myVersion === version) {
              family = appearance.family;
              themeWatch.applied = appearance.theme;
              await surface.setAppearance(family, appearance.theme);
            }
          }
        } catch (error) {
          themeWatch.stop?.();
          await result.destroy();
          throw error;
        }
        if (destroyed || myVersion !== version) {
          themeWatch.stop?.();
          await result.destroy();
          return;
        }
        finishStartup();
        currentDemo = { id, destroy: result.destroy };
        activeSurface = surface;
        // A live input may have changed while setAppearance was pending. Its
        // watcher already owns that observation; publish the newest complete map.
        if (themeWatch.latest && themeWatch.latest !== themeWatch.applied)
          publishTheme(themeWatch.latest);
        const familyObserver = new MutationObserver(() => {
          if (destroyed || myVersion !== version || activeSurface !== surface) return;
          const nextFamily = runtimePreviewFamily(root);
          if (nextFamily === family) return;
          family = nextFamily;
          stopThemeWatcher?.();
          stopThemeWatcher = watchTheme();
        });
        for (let scope: HTMLElement | null = root; scope; scope = scope.parentElement) {
          familyObserver.observe(scope, {
            attributes: true,
            attributeFilter: [
              'data-site-library-family',
              'data-projection-family',
              'data-preview-control-family',
              'class',
            ],
          });
        }
        stopFamilyObserver = () => familyObserver.disconnect();
        profiled?.commit();
        settings.report(adapterParts);
        void sourcePanel?.select(runtime);
      }
      committed = true;
    } catch (err) {
      if (destroyed || myVersion !== version) return;
      // 如果是原型未找到的错误，不需要重试（动态加载应该已经处理了）
      // 旧的重试逻辑已被更可靠的动态加载机制取代

      // 显示错误信息
      nativeOwner?.abort();
      progress.done(myVersion);
      reportSwitchError(err);
    } finally {
      progress.done(myVersion);
      if (myVersion === version && !destroyed) {
        requestedRuntime = null;
        setPreviewerSelectDisabled(false);
        profile?.setBusy(false);
        if (activeFocusLease === focusLease) activeFocusLease = null;
        if (committed) focusLease?.restore();
        else focusLease?.cancel();
      } else {
        focusLease?.cancel();
      }
    }
    // The actual panel is inside Runtime Tabs. Complete its temporary input
    // gate and focus lease before notifying synchronous ready observers.
    // Either completion or a ready listener may supersede this generation.
    if (!committed || destroyed || myVersion !== version) return;
    try {
      dispatch('runtime:changed', { id: runtime });
      if (destroyed || myVersion !== version) return;
      if (!mounted) {
        mounted = true;
        dispatch('previewer:mounted', { runtime });
      }
    } catch (err) {
      if (destroyed || myVersion !== version) return;
      reportSwitchError(err);
    }
  }

  // 首次挂载（统一走 runtime 生命周期，避免 WC 单走一套）
  void switchTo(selectedInitialRuntime);

  // AdapterSelect synchronizes all selector instances and broadcasts the selected
  // runtime. Listen on document so the page-level selector also remounts every
  // compatible previewer; previewer-local selector changes use the same path.
  const onSelectChange = (event: Event) => {
    const detail = (event as CustomEvent<{ value?: unknown }>).detail;
    const id = typeof detail?.value === 'string' ? detail.value : readSelectValue();
    if (!runtimeList.includes(id as RuntimeId)) return;
    writeSelectValue(id);
    void switchTo(id);
  };
  // AdapterSelect already broadcasts a single document-level preference event
  // for its valueChange. Listening to that root as well would remount twice;
  // retain the local path only for isolated custom-select embeddings that do
  // not participate in the shared adapter preference bridge.
  const usesSharedAdapterSelect = selectRoot?.hasAttribute('data-adapter-select-root') ?? false;
  if (selectRoot && !usesSharedAdapterSelect) {
    selectRoot.addEventListener('valueChange', onSelectChange);
  } else if (nativeSelect && !nativeSelectUsesPagePreference) {
    nativeSelect.addEventListener('change', onSelectChange);
  }

  let pendingAdapterSwitch: { id: string; expectedVersion: number } | null = null;
  const deferredAdapterSwitch = deferUntilDocsHeaderPrepared(root, () => {
    const pending = pendingAdapterSwitch;
    pendingAdapterSwitch = null;
    if (!pending || destroyed || version !== pending.expectedVersion) return;
    return switchTo(pending.id);
  });

  const onAdapterChange = (event: Event) => {
    const request = runtimeBroadcastRequests.get(event);
    if (request && !request.isCurrent()) return;
    const id = (event as CustomEvent<{ adapter?: unknown }>).detail?.adapter;
    if (typeof id !== 'string' || !runtimeList.includes(id as RuntimeId)) return;
    const receivingVersion = version;
    writeSelectValue(id);
    if (version !== receivingVersion || (request && !request.isCurrent())) return;
    // The source already started this exact request; peers enter once here.
    if (request?.source === root) {
      pendingAdapterSwitch = null;
      return;
    }
    pendingAdapterSwitch = { id, expectedVersion: receivingVersion };
    void deferredAdapterSwitch.prepare();
  };
  document.addEventListener('proto-adapter:change', onAdapterChange);

  // 对外控制（调试/父组件可用）
  (root as any).__previewer__ = {
    switchRuntime: (id: string) => switchTo(id),
    reload: () => {
      if (currentDemo) return switchTo(currentDemo.id, { force: true });
      return null;
    },
    getCurrentRuntime: () => currentDemo?.id ?? null,
    setProps: (nextProps: Record<string, unknown>) => {
      if (demoId) {
        console.warn('[PrototypePreviewer] setProps is not supported in demo mode.');
        return;
      }
      Object.assign(demoProps, nextProps || {});
      if (currentDemo) switchTo(currentDemo.id, { force: true });
    },
    destroy: () => {
      if (destroyPromise) return destroyPromise;
      destroyed = true;
      version++;
      progress.dispose();
      pendingAdapterSwitch = null;
      deferredAdapterSwitch.cancel();
      activeFocusLease?.cancel();
      activeFocusLease = null;
      stopThemeWatcher?.();
      stopFamilyObserver?.();
      stopThemeWatcher = null;
      stopFamilyObserver = null;
      activeSurface = null;
      stopWatchingRemoval();
      sourcePanel?.cancel();
      nativeOwner?.abort();
      profile?.dispose();
      settings.dispose();
      releaseHostMount(host);
      document.removeEventListener('proto-adapter:change', onAdapterChange);
      if (selectRoot && !usesSharedAdapterSelect) {
        selectRoot.removeEventListener('valueChange', onSelectChange);
      } else if (nativeSelect && !nativeSelectUsesPagePreference) {
        nativeSelect.removeEventListener('change', onSelectChange);
      }
      const previous = currentDemo;
      currentDemo = null;
      destroyPromise = (async () => {
        try {
          await previous?.destroy();
        } finally {
          host.replaceChildren();
          finishStartup();
          runtimeTabs?.dispose();
        }
      })();
      return destroyPromise;
    },
  };

  // 组件卸载守护（如果父层会移除节点）
  const stopWatchingRemoval = observePreviewerRemoval(document.body, root, () => {
    if (!document.body.contains(root)) {
      (root as any).__previewer__?.destroy?.();
      stopWatchingRemoval();
    }
  });
}
