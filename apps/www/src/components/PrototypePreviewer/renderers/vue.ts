import {
  compiledInstances,
  compiledProps,
  missingCompiledHost,
  type CompiledHost,
} from './compiled-framework';
import type {
  VueRuntime as AdapterVueRuntime,
  createVueAdapter as CreateVueAdapter,
} from '@proto.ui/adapter-vue';
import type { Prototype } from '@proto.ui/core';
import { createCanonicalMotionPalette } from '../canonical-motion-palette';
import type { DynamicChildEntry } from '../demo-dynamic-children';
import { createDynamicCommitQueue } from '../demo-dynamic-commit-queue';
import { createDemoPublicInstances } from '../demo-public-instances';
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
import type { loadVue } from '../runtimes/vue-runtime';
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

const vueComponentCache = new WeakMap<object, Map<string, any>>();

export type ResolvedVueDemoModules = {
  compiled: Map<string, CompiledHost>;
  /** Ids this composition explicitly owns through its Adapter. */
  adapterIds: ReadonlySet<string>;
  createVisualSink?: PreviewMaterialFactory;
  createVueAdapter?: typeof CreateVueAdapter;
  Vue: Awaited<ReturnType<typeof loadVue>>;
};

export async function renderDemoVue(
  opt: DemoRenderOptions,
  lease: HostMountLease,
  context: DemoRenderContext,
  modules: ResolvedVueDemoModules
): Promise<DemoRenderResult> {
  const { host, demo } = opt;
  const { associations, dynamic, owner } = context;
  const renderedSlots = new Map<string, readonly DynamicChildEntry[]>();
  let publicInstances: ReturnType<typeof createDemoPublicInstances> | undefined;
  let dynamicQueue: ReturnType<typeof createDynamicCommitQueue> | undefined;
  const refs: Record<string, HTMLElement> = Object.create(null);
  let stopRefObservation: (() => void) | undefined;

  const { createVueAdapter, Vue } = modules;
  let adapter: ReturnType<NonNullable<typeof createVueAdapter>> | undefined;

  const componentRefs = new Map<string, DemoInstance>();
  const instances = compiledInstances(
    componentRefs,
    () => publicInstances?.schedule(),
    (read, publish) => Vue.watch(read, publish, { flush: 'post' }) as () => void
  );
  const propsMap = Vue.reactive<Record<string, Record<string, unknown>>>(Object.create(null));
  const surfaceStyles = Vue.reactive<Record<string, DemoSurfaceStyle>>(Object.create(null));
  const pendingEqualValueUpdates = new Map<string, object>();

  function initProps(node: DemoChild) {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.kind === 'proto' && node.ref) {
      propsMap[node.ref] = { ...(node.props ?? {}) };
    }
    for (const child of node.children ?? []) initProps(child);
  }
  initProps(demo.root);

  const slotEpoch = Vue.reactive({ value: 0 });
  function childNodes(node: Exclude<DemoNode, { kind: 'text' }>): any[] {
    void slotEpoch.value;
    if (node.kind === 'box' && node.dynamicChildren && node.ref)
      return (renderedSlots.get(node.ref) ?? []).map((entry) =>
        renderNode(entry.node, entry.identity)
      );
    return (node.children ?? []).map((child, index) =>
      renderNode(
        child,
        typeof child !== 'string' && child.kind !== 'text' ? (child.ref ?? index) : index
      )
    );
  }

  function renderNode(node: DemoChild, key?: string | number): any {
    if (typeof node === 'string') return node;
    if (node.kind === 'text') return node.text;
    if (node.kind === 'box') {
      const kids = childNodes(node);
      return Vue.h(
        node.tag ?? 'div',
        {
          ...node.attrs,
          key,
          class: node.className,
          'data-demo-ref': node.ref,
          'data-demo-owner': owner,
          ref: node.ref
            ? (el: unknown) => {
                if (!ownsLease(opt, lease)) return;
                if (el) componentRefs.set(node.ref!, el as DemoInstance);
                else componentRefs.delete(node.ref!);
                publicInstances?.schedule();
              }
            : undefined,
        },
        kids
      );
    }

    const compiled = modules.compiled.get(node.prototypeId);
    let Component = compiled?.Component;
    if (!compiled) {
      // Only an id this composition explicitly declared Adapter-owned may build
      // an Adapter host. Everything else fails instead of falling back.
      if (!createVueAdapter || !modules.adapterIds.has(node.prototypeId))
        throw missingCompiledHost('vue', node.prototypeId);
      adapter ??= createVueAdapter(Vue as unknown as AdapterVueRuntime);
      const proto = getPrototype(node.prototypeId);
      const scopedCache = getScopedComponentCache(vueComponentCache, adapter);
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
    const kids = childNodes(node);
    // Refs are initialized with all authored props once. Reapplying node.props
    // here would resurrect a key explicitly withdrawn through removeProps.
    const mergedProps: Record<string, unknown> = {
      ...(node.ref ? (propsMap[node.ref] ?? {}) : (node.props ?? {})),
    };
    if (node.ref) {
      mergedProps['data-demo-ref'] = node.ref;
      if (compiled) {
        mergedProps.ref = instances.bind(node.ref, compiled);
      } else
        mergedProps.ref = (el: unknown) => {
          if (!ownsLease(opt, lease)) return;
          if (el) componentRefs.set(node.ref!, el as DemoInstance);
          else componentRefs.delete(node.ref!);
          publicInstances?.schedule();
        };
    }
    mergedProps.hostClass = [mergedProps.hostClass, `pui-owner-${owner}`];
    mergedProps.key = key;
    mergedProps.instanceAssociations = associations.resolve(node.associations);
    if (node.className) mergedProps.surfaceClass = node.className;
    const surfaceStyle = (node.ref ? surfaceStyles[node.ref] : undefined) ?? node.surfaceStyle;
    if (surfaceStyle !== undefined)
      mergedProps.surfaceStyle = normalizeVueSurfaceStyle(surfaceStyle, host.ownerDocument);
    const props = compiled
      ? compiledProps(
          compiled,
          'vue',
          mergedProps,
          node.ref ? () => instances.publish(node.ref!) : undefined
        )
      : mergedProps;
    return Vue.h(Component, props, () => kids);
  }

  const app = Vue.createApp({
    setup() {
      return () => renderNode(demo.root);
    },
  });

  app.mount(host);
  let cleanup: void | (() => void);
  if (
    !lease.commit(() => {
      stopRefObservation?.();
      pendingEqualValueUpdates.clear();
      dynamicQueue?.dispose();
      dynamic.dispose();
      const currentCleanup = cleanup;
      cleanup = undefined;
      runCleanupSteps([
        () => publicInstances?.retire(),
        () => {
          if (typeof currentCleanup === 'function') currentCleanup();
        },
        () => app.unmount(),
        () => {
          for (const ref of Object.keys(propsMap)) delete propsMap[ref];
          for (const ref of Object.keys(surfaceStyles)) delete surfaceStyles[ref];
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

  // app.mount commits synchronously; nextTick drains Vue's post-flush queue.
  await Vue.nextTick();
  if (!ownsLease(opt, lease)) return abandonLease(lease);
  const initialRefCollection = collectOwnedDemoRefs(host, owner);
  publishDemoRefs(refs, initialRefCollection.refs);

  const api: DemoRuntimeApi = {
    subscribePublicInstances(refs, listener) {
      return publicInstances!.subscribe(refs, listener);
    },
    setChildren: (ref, children) => dynamicQueue!.setChildren(ref, children),
    setSurfaceStyle(ref, next) {
      if (!ownsLease(opt, lease) || !propsMap[ref]) return;
      surfaceStyles[ref] = next;
    },
    call(ref, path, ...args) {
      if (!ownsLease(opt, lease)) return;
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
      const inst = componentRefs.get(ref);
      if (typeof inst?.getExposes !== 'function') return;
      return inst as DemoPublicInstance;
    },
    getExposes(ref) {
      if (!ownsLease(opt, lease)) return;
      const inst = componentRefs.get(ref);
      return inst?.getExposes?.();
    },
    removeProps(ref, names) {
      if (!ownsLease(opt, lease) || !Object.hasOwn(propsMap, ref)) return;
      const keys = [...names];
      if (!ownsLease(opt, lease)) return;
      pendingEqualValueUpdates.delete(ref);
      for (const name of keys) delete propsMap[ref][name];
      // Vue owns the reactive deletion commit just as it owns setProps.
    },
    setProps(ref, next) {
      if (!ownsLease(opt, lease)) return;
      const current = propsMap[ref];
      if (!current) return;
      const patch = { ...next };
      if (!ownsLease(opt, lease)) return;
      const equalValues = Object.keys(patch).every(
        (key) =>
          Object.hasOwn(current, key) &&
          Object.is(current[key], patch[key]) &&
          (patch[key] === null || typeof patch[key] !== 'object')
      );
      pendingEqualValueUpdates.delete(ref);
      Object.assign(current, patch);
      // The actual Vue adapter reconciles changed host props after its commit.
      // An additional controller update can replace that pending feedback
      // commit with an unchanged one and lose a later controlled prop's paint.
      if (!equalValues || !ownsLease(opt, lease)) return;
      // Equal public props still request projection onto a rematerialized view.
      // Vue emits no prop notification for them, so replay only after its own
      // commit; any newer props or owner/instance replacement cancels this work.
      const instance = componentRefs.get(ref);
      if (typeof instance?.update !== 'function') return;
      const request = {};
      pendingEqualValueUpdates.set(ref, request);
      void Vue.nextTick()
        .then(() => {
          if (pendingEqualValueUpdates.get(ref) !== request) return;
          pendingEqualValueUpdates.delete(ref);
          if (
            !ownsLease(opt, lease) ||
            componentRefs.get(ref) !== instance ||
            propsMap[ref] !== current
          )
            return;
          instance.update?.();
        })
        .catch((error) => revokeFailedDemoRender(lease, error));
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
            delete surfaceStyles[ref];
            instances.release(ref);
            componentRefs.delete(ref);
          }
        );

        renderedSlots.set(tx.slotRef, tx.entries);
        if (!current()) return;
        slotEpoch.value++;
        await Vue.nextTick();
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
