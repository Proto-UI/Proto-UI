import {
  compiledInstances,
  compiledVue2Data,
  missingCompiledHost,
  type CompiledHost,
} from './compiled-framework';
import type { createVue2Adapter as CreateVue2Adapter } from '@proto.ui/adapter-vue2';
import type { Prototype } from '@proto.ui/core';
import { createCanonicalMotionPalette } from '../canonical-motion-palette';
import type { DynamicChildEntry } from '../demo-dynamic-children';
import { createDynamicCommitQueue } from '../demo-dynamic-commit-queue';
import { appendDemoPublicInstanceHook, createDemoPublicInstances } from '../demo-public-instances';
import {
  collectOwnedDemoRefs,
  observeOwnedDemoRefs,
  ownedDemoRefs,
  publishDemoRefs,
} from '../demo-ref-observer';
import type {
  DemoChild,
  DemoNode,
  DemoPublicInstance,
  DemoRenderOptions,
  DemoRenderResult,
  DemoRuntimeApi,
  DemoSurfaceStyle,
} from '../demo-types';
import type { PreviewMaterialFactory } from '../preview-material-provider';
import { getPrototype } from '../registry';
import type { HostMountLease } from '../runtimes/host-mount';
import type {
  loadVue2,
  toVue2ComponentData as ToVue2ComponentData,
  toVue2Runtime as ToVue2Runtime,
} from '../runtimes/vue2-runtime';
import {
  EMPTY_DEMO_RENDER,
  abandonLease,
  associationKeys,
  callInScope,
  getScopedComponentCache,
  normalizeVueSurfaceStyle,
  ownsLease,
  reconcileDynamicProps,
  resolvePath,
  revokeFailedDemoRender,
  runCleanupSteps,
  type DemoInstance,
  type DemoRenderContext,
  type PropsBaseType,
} from './shared';

const vue2ComponentCache = new WeakMap<object, Map<string, any>>();

export type ResolvedVue2DemoModules = {
  compiled: Map<string, CompiledHost>;
  /** Ids this composition explicitly owns through its Adapter. */
  adapterIds: ReadonlySet<string>;
  createVisualSink?: PreviewMaterialFactory;
  createVue2Adapter?: typeof CreateVue2Adapter;
  Vue: Awaited<ReturnType<typeof loadVue2>>;
  toVue2ComponentData: typeof ToVue2ComponentData;
  toVue2Runtime: typeof ToVue2Runtime;
};

function nextVue2(Vue: { nextTick: (fn?: () => void) => Promise<void> | void }) {
  return new Promise<void>((resolve) => {
    const maybePromise = Vue.nextTick(resolve);
    if (maybePromise && typeof (maybePromise as Promise<void>).then === 'function') {
      void (maybePromise as Promise<void>).then(resolve);
    }
  });
}

export async function renderDemoVue2(
  opt: DemoRenderOptions,
  lease: HostMountLease,
  context: DemoRenderContext,
  modules: ResolvedVue2DemoModules
): Promise<DemoRenderResult> {
  const { host, demo } = opt;
  const { associations, dynamic, owner } = context;
  const renderedSlots = new Map<string, readonly DynamicChildEntry[]>();
  let publicInstances: ReturnType<typeof createDemoPublicInstances> | undefined;
  let dynamicQueue: ReturnType<typeof createDynamicCommitQueue> | undefined;
  const refs: Record<string, HTMLElement> = Object.create(null);
  let stopRefObservation: (() => void) | undefined;

  const { createVue2Adapter, Vue, toVue2ComponentData, toVue2Runtime } = modules;
  let adapter: ReturnType<NonNullable<typeof createVue2Adapter>> | undefined;

  const componentRefs = new Map<string, DemoInstance>();
  const instances = compiledInstances(
    componentRefs,
    () => publicInstances?.schedule(),
    (read, publish) => {
      const observer = new (Vue.extend({}))();
      observer.$watch(read, publish);
      return () => observer.$destroy();
    }
  );
  const compiledRefs = new Map<string, CompiledHost>();
  const componentRefNames = new Set<string>();
  const surfaceStyles = new Map<string, DemoSurfaceStyle>();
  // All edits below already schedule a root render. Deep Vue observation would
  // mutate authored JSON in place and invalidate its plain data descriptors.
  const propsMap: Record<string, Record<string, unknown>> = Object.create(null);

  function initProps(node: DemoChild) {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.kind === 'proto' && node.ref) {
      propsMap[node.ref] = node.props ? structuredClone(node.props) : {};
    }
    for (const child of node.children ?? []) initProps(child);
  }
  initProps(demo.root);

  function childNodes(node: Exclude<DemoNode, { kind: 'text' }>, h: any): any[] {
    if (node.kind === 'box' && node.dynamicChildren && node.ref)
      return (renderedSlots.get(node.ref) ?? []).map((entry) =>
        renderNode(entry.node, h, entry.identity)
      );
    return (node.children ?? []).map((child, index) =>
      renderNode(
        child,
        h,
        typeof child !== 'string' && child.kind !== 'text' ? (child.ref ?? index) : index
      )
    );
  }

  function renderNode(node: DemoChild, h: any, key?: string | number): any {
    if (typeof node === 'string') return node;
    if (node.kind === 'text') return node.text;
    if (node.kind === 'box') {
      const kids = childNodes(node, h);
      return h(
        node.tag ?? 'div',
        {
          key,
          class: node.className,
          attrs: {
            ...node.attrs,
            'data-demo-ref': node.ref,
            'data-demo-owner': owner,
          },
        },
        kids
      );
    }

    const compiled = modules.compiled.get(node.prototypeId);
    let Component = compiled?.Component;
    if (!compiled) {
      // Only an id this composition explicitly declared Adapter-owned may build
      // an Adapter host. Everything else fails instead of falling back.
      if (!createVue2Adapter || !modules.adapterIds.has(node.prototypeId))
        throw missingCompiledHost('vue2', node.prototypeId);
      adapter ??= createVue2Adapter(toVue2Runtime(Vue));
      const proto = getPrototype(node.prototypeId);
      const scopedCache = getScopedComponentCache(vue2ComponentCache, adapter);
      const componentKey = `${node.prototypeId}:${node.rootTag ?? 'div'}`;
      Component = scopedCache.get(componentKey);
      if (!Component) {
        Component = adapter(proto as Prototype<PropsBaseType>, {
          rootTag: node.rootTag,
          createVisualSink: modules.createVisualSink,
          residentMotion: { palette: createCanonicalMotionPalette },
        });
        scopedCache.set(componentKey, Component);
      }
    }
    const kids = childNodes(node, h);
    // Refs are initialized with all authored props once. Reapplying node.props
    // here would resurrect a key explicitly withdrawn through removeProps.
    const mergedProps: Record<string, unknown> = {
      ...(node.ref ? (propsMap[node.ref] ?? {}) : (node.props ?? {})),
    };
    if (node.ref) {
      componentRefNames.add(node.ref);
      mergedProps['data-demo-ref'] = node.ref;
    }
    mergedProps.hostClass = [mergedProps.hostClass, `pui-owner-${owner}`];
    mergedProps.instanceAssociations = associations.resolve(node.associations);
    if (node.className) mergedProps.surfaceClass = node.className;
    const surfaceStyle = (node.ref ? surfaceStyles.get(node.ref) : undefined) ?? node.surfaceStyle;
    if (surfaceStyle !== undefined)
      mergedProps.surfaceStyle = normalizeVueSurfaceStyle(surfaceStyle, host.ownerDocument);

    const data: ReturnType<typeof toVue2ComponentData> & {
      key: string | number | undefined;
      hook?: Record<string, (...args: any[]) => void>;
    } = {
      ...(compiled
        ? compiledVue2Data(
            compiled,
            mergedProps,
            node.ref ? () => instances.publish(node.ref!) : undefined
          )
        : toVue2ComponentData(mergedProps)),
      key,
    };
    if (node.ref) {
      data.ref = node.ref;
      if (compiled) compiledRefs.set(node.ref, compiled);
      else compiledRefs.delete(node.ref);
      // Preserve existing vnode hooks; Vue2 merges its component hooks with these.
      const hooks = data.hook ?? {};
      const mergedHooks = { ...hooks };
      data.hook = mergedHooks;
      for (const phase of ['insert', 'postpatch', 'destroy']) {
        mergedHooks[phase] = appendDemoPublicInstanceHook(hooks[phase], () =>
          publicInstances?.schedule()
        );
      }
    }
    return h(Component, data, kids);
  }

  function refreshComponentRefs(rootVm: any) {
    for (const ref of componentRefNames) {
      const value = rootVm.$refs?.[ref];
      const inst = Array.isArray(value) ? value[0] : value;
      const entry = compiledRefs.get(ref);
      if (entry) {
        instances.bind(ref, entry)(entry.facts.length ? inst?.handle : inst);
      } else if (inst) componentRefs.set(ref, inst as DemoInstance);
      else componentRefs.delete(ref);
    }
  }

  const Root = Vue.extend({
    render(h: any) {
      return renderNode(demo.root, h);
    },
  });

  // Vue2 runs descendant mounted hooks inside $mount. Attach its replacement
  // point first so first-commit host capabilities see the actual owner ancestry.
  // Vue2 replaces this point with the authored root; no extra wrapper remains.
  const mountPoint = host.ownerDocument.createElement('div');
  host.appendChild(mountPoint);
  const app = new Root().$mount(mountPoint);
  let cleanup: void | (() => void);
  if (
    !lease.commit(() => {
      stopRefObservation?.();
      dynamicQueue?.dispose();
      dynamic.dispose();
      const currentCleanup = cleanup;
      cleanup = undefined;
      runCleanupSteps([
        () => publicInstances?.retire(),
        () => {
          if (typeof currentCleanup === 'function') currentCleanup();
        },
        () => app.$destroy(),
        () => {
          for (const ref of Object.keys(propsMap)) delete propsMap[ref];
          surfaceStyles.clear();
          componentRefNames.clear();
          instances.dispose();
          componentRefs.clear();
          renderedSlots.clear();
          for (const ref of Object.keys(refs)) delete refs[ref];
        },
        () => associations.dispose(),
      ]);
    })
  ) {
    return EMPTY_DEMO_RENDER;
  }

  // nextTick already resolves after Vue2 has flushed initial DOM updates.
  await nextVue2(Vue);
  if (!ownsLease(opt, lease)) return abandonLease(lease);
  refreshComponentRefs(app);
  const initialRefCollection = collectOwnedDemoRefs(host, owner);
  publishDemoRefs(refs, initialRefCollection.refs);

  const api: DemoRuntimeApi = {
    subscribePublicInstances(refs, listener) {
      return publicInstances!.subscribe(refs, listener);
    },
    setChildren: (ref, children) => dynamicQueue!.setChildren(ref, children),
    setSurfaceStyle(ref, next) {
      if (!ownsLease(opt, lease) || !propsMap[ref]) return;
      surfaceStyles.set(ref, next);
      app.$forceUpdate?.();
    },
    call(ref, path, ...args) {
      if (!ownsLease(opt, lease)) return;
      refreshComponentRefs(app);
      const inst = componentRefs.get(ref);
      if (!inst) return;
      const exposes = inst.getExposes?.() ?? {};
      const fn = resolvePath(exposes, path);
      if (typeof fn !== 'function') return;
      const result = callInScope(inst, () => fn(...args));
      inst.update?.();
      return result;
    },
    getPublicInstance(ref) {
      if (!ownsLease(opt, lease) || !Object.hasOwn(propsMap, ref)) return;
      refreshComponentRefs(app);
      const inst = componentRefs.get(ref);
      if (typeof inst?.getExposes !== 'function') return;
      return inst as DemoPublicInstance;
    },
    getExposes(ref) {
      if (!ownsLease(opt, lease)) return;
      refreshComponentRefs(app);
      const inst = componentRefs.get(ref);
      return inst?.getExposes?.();
    },
    removeProps(ref, names) {
      if (!ownsLease(opt, lease) || !Object.hasOwn(propsMap, ref)) return;
      const keys = [...names];
      if (!ownsLease(opt, lease)) return;
      for (const name of keys) delete propsMap[ref][name];
      app.$forceUpdate?.();
    },
    setProps(ref, next) {
      if (!ownsLease(opt, lease)) return;
      if (!Object.hasOwn(propsMap, ref)) return;
      propsMap[ref] = { ...propsMap[ref], ...next };
      app.$forceUpdate?.();
      // Vue2's adapter owns host-prop notification and the resulting update.
      // Public call/getExposes refresh component refs when they are consumed.
    },
  };

  publicInstances = createDemoPublicInstances({
    read: (ref) => api.getPublicInstance!(ref),
    current: () => ownsLease(opt, lease),
    fail: (error) => revokeFailedDemoRender(lease, error),
  });

  dynamicQueue = createDynamicCommitQueue(
    dynamic,
    () => ownsLease(opt, lease),
    async (tx, current) => {
      if (!current()) return;
      try {
        reconcileDynamicProps(
          renderedSlots.get(tx.slotRef) ?? [],
          tx.entries,
          (ref) => propsMap[ref],
          (ref, props) => {
            propsMap[ref] = props;
          },
          (ref) => {
            delete propsMap[ref];
            surfaceStyles.delete(ref);
            componentRefNames.delete(ref);
            instances.release(ref);
            componentRefs.delete(ref);
            compiledRefs.delete(ref);
          }
        );

        renderedSlots.set(tx.slotRef, tx.entries);
        if (!current()) return;
        app.$forceUpdate();
        await nextVue2(Vue);
        if (current()) refreshComponentRefs(app);
        if (!current()) return;
        publishDemoRefs(refs, ownedDemoRefs(host, owner));
        publicInstances?.schedule();
        if (!current()) return;
      } catch (error) {
        // A framework commit may have partially mutated its host. Fail closed:
        // never leave a partially committed tree claiming a healthy model.
        revokeFailedDemoRender(lease, error);
      }
    },
    () => {
      if (!ownsLease(opt, lease)) return;
      try {
        associations.reconcile(
          associationKeys(
            dynamic.root,
            dynamic.slotRefs.map((ref) => dynamic.getCommitted(ref))
          )
        );
      } catch (error) {
        revokeFailedDemoRender(lease, error);
      }
    }
  );

  // Physical host replacement also occurs in ordinary static compositions.
  // Share document discovery; this owner retains only its own ref index.
  stopRefObservation = observeOwnedDemoRefs(
    host,
    owner,
    refs,
    () => ownsLease(opt, lease),
    initialRefCollection.nodes
  );
  const setupCleanup = demo.setup?.({ host, refs, api });
  if (!ownsLease(opt, lease)) {
    if (typeof setupCleanup === 'function') setupCleanup();
    return abandonLease(lease);
  }
  cleanup = setupCleanup;

  return {
    destroy: () => {
      lease.release();
    },
  };
}
