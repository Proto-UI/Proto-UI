import {
  compiledInstances,
  compiledProps,
  missingCompiledHost,
  type CompiledHost,
} from './compiled-framework';
import type {
  ReactRuntime,
  createReactAdapter as CreateReactAdapter,
} from '@proto.ui/adapter-react';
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
import type { loadReact } from '../runtimes/react-runtime';
import {
  EMPTY_DEMO_RENDER,
  abandonLease,
  associationKeys,
  callInScope,
  demoOwnerHostClass,
  getScopedComponentCache,
  normalizeReactSurfaceStyle,
  ownsLease,
  reconcileDynamicProps,
  resolvePath,
  revokeFailedDemoRender,
  runCleanupSteps,
  type DemoInstance,
  type DemoRenderContext,
  type PropsBaseType,
} from './shared';

const reactComponentCache = new WeakMap<object, Map<string, any>>();

export type ResolvedReactDemoModules = {
  compiled: Map<string, CompiledHost>;
  /** Ids this composition explicitly owns through its Adapter. */
  adapterIds: ReadonlySet<string>;
  createVisualSink?: PreviewMaterialFactory;
  createReactAdapter?: typeof CreateReactAdapter;
  runtime: Awaited<ReturnType<typeof loadReact>>;
};

export async function renderDemoReact(
  opt: DemoRenderOptions,
  lease: HostMountLease,
  context: DemoRenderContext,
  modules: ResolvedReactDemoModules
): Promise<DemoRenderResult> {
  const { host, demo } = opt;
  const { associations, dynamic, owner } = context;
  const renderedSlots = new Map<string, readonly DynamicChildEntry[]>();
  let publicInstances: ReturnType<typeof createDemoPublicInstances> | undefined;
  let dynamicQueue: ReturnType<typeof createDynamicCommitQueue> | undefined;
  const refs: Record<string, HTMLElement> = Object.create(null);
  let stopRefObservation: (() => void) | undefined;

  const { createReactAdapter, runtime } = modules;
  const { React, ReactDOM } = runtime;
  let adapter: ReturnType<NonNullable<typeof createReactAdapter>> | undefined;

  const componentRefs = new Map<string, DemoInstance>();
  const instances = compiledInstances(componentRefs, () => publicInstances?.schedule());
  const propsMap = new Map<string, Record<string, unknown>>();
  const surfaceStyles = new Map<string, DemoSurfaceStyle>();
  // DemoBoxAttrs are native string attributes, not React boolean/style props.
  // Keep presence values and native CSS declaration strings in the initial
  // commit before Demo setup. Native style preserves order and !important;
  // the Prototype surfaceStyle map converter intentionally cannot carry priority.
  const nativeStringAttributes = new Set(['hidden', 'inert', 'itemscope', 'style']);
  const boxAttributeRefs = new WeakMap<object, (element: HTMLElement | null) => void>();

  function initProps(node: DemoChild) {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.kind === 'box') {
      const nativeAttributes = Object.entries(node.attrs ?? {}).filter(([name]) =>
        nativeStringAttributes.has(name.toLowerCase())
      );
      if (nativeAttributes.length) {
        // A stable ref runs on mount, not on every prototype props update:
        // setup may subsequently own native state/style, as Copy does.
        boxAttributeRefs.set(node, (element) => {
          if (element)
            for (const [name, value] of nativeAttributes) element.setAttribute(name, value);
        });
      }
    }
    if (node.kind === 'proto' && node.ref) {
      propsMap.set(node.ref, { ...(node.props ?? {}) });
    }
    for (const child of node.children ?? []) initProps(child);
  }
  initProps(demo.root);
  const dynamicNativeAttrs = new WeakMap<HTMLElement, Set<string>>();
  function initDynamicBoxRefs(node: DemoChild) {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.kind === 'box') {
      const attrs = Object.entries(node.attrs ?? {}).filter(([name]) =>
        nativeStringAttributes.has(name.toLowerCase())
      );
      boxAttributeRefs.set(node, (element) => {
        if (!element || !ownsLease(opt, lease)) return;
        const names = new Set(attrs.map(([name]) => name));
        for (const old of dynamicNativeAttrs.get(element) ?? [])
          if (!names.has(old)) element.removeAttribute(old);
        for (const [name, value] of attrs) element.setAttribute(name, value);
        dynamicNativeAttrs.set(element, names);
      });
    }
    for (const child of node.children ?? []) initDynamicBoxRefs(child);
  }

  function childNodes(node: Exclude<DemoNode, { kind: 'text' }>): any[] {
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
      return React.createElement(
        node.tag ?? 'div',
        {
          ...Object.fromEntries(
            Object.entries(node.attrs ?? {}).filter(
              ([name]) => !nativeStringAttributes.has(name.toLowerCase())
            )
          ),
          key,
          className: node.className,
          'data-demo-ref': node.ref,
          'data-demo-owner': owner,
          ref: boxAttributeRefs.get(node),
        },
        ...kids
      );
    }

    const compiled = modules.compiled.get(node.prototypeId);
    let Component = compiled?.Component;
    if (!compiled) {
      // Only an id this composition explicitly declared Adapter-owned may build
      // an Adapter host. Everything else fails instead of falling back.
      if (!createReactAdapter || !modules.adapterIds.has(node.prototypeId))
        throw missingCompiledHost('react', node.prototypeId);
      adapter ??= createReactAdapter({
        ...React,
        createPortal: ReactDOM.createPortal,
      } as unknown as ReactRuntime);
      const proto = getPrototype(node.prototypeId);
      const scopedCache = getScopedComponentCache(reactComponentCache, adapter);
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
      ...(node.ref ? (propsMap.get(node.ref) ?? {}) : (node.props ?? {})),
    };
    if (node.ref) {
      mergedProps['data-demo-ref'] = node.ref;
      if (compiled) {
        mergedProps[compiled.facts.length ? 'ref' : 'previewRef'] = instances.bind(
          node.ref,
          compiled
        );
      } else
        mergedProps.ref = (instance: unknown) => {
          if (!ownsLease(opt, lease)) return;
          if (instance) componentRefs.set(node.ref!, instance as DemoInstance);
          else componentRefs.delete(node.ref!);
          publicInstances?.schedule();
        };
    }
    mergedProps.hostClassName = demoOwnerHostClass(mergedProps.hostClassName, owner);
    mergedProps.key = key;
    mergedProps.instanceAssociations = associations.resolve(node.associations);
    if (node.className) mergedProps.surfaceClassName = node.className;
    const surfaceStyle = (node.ref ? surfaceStyles.get(node.ref) : undefined) ?? node.surfaceStyle;
    if (surfaceStyle) {
      mergedProps.surfaceStyle = normalizeReactSurfaceStyle(surfaceStyle, host.ownerDocument);
    }
    const props = compiled
      ? compiledProps(
          compiled,
          'react',
          mergedProps,
          node.ref ? () => instances.publish(node.ref!) : undefined
        )
      : mergedProps;
    return React.createElement(Component, props as Record<string, unknown>, ...kids);
  }

  const root = (
    ReactDOM as {
      createRoot(el: HTMLElement): { render: (el: unknown) => void; unmount: () => void };
    }
  ).createRoot(host);
  let cleanup: void | (() => void);
  const pendingRefreshFrames = new Set<number>();
  if (
    !lease.commit(() => {
      for (const frame of pendingRefreshFrames) cancelAnimationFrame(frame);
      pendingRefreshFrames.clear();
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
        () => root.unmount(),
        () => {
          propsMap.clear();
          surfaceStyles.clear();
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

  const flushSync = (ReactDOM as { flushSync?: <R>(callback: () => R) => R }).flushSync;
  const flushReact = <T>(fn: () => T): T =>
    typeof flushSync === 'function' ? flushSync(fn) : fn();

  function renderTree() {
    return renderNode(demo.root);
  }

  // Demo setup reads DOM refs and Proto exposes immediately after initial
  // mount. A fixed number of animation frames is not a readiness guarantee
  // when Demo Matrix mounts many React roots concurrently.
  flushReact(() => root.render(renderTree()));
  // flushSync drains React's queued passive effects synchronously; fall back to
  // one macrotask turn when flushSync is unavailable instead of fixed frames.
  flushReact(() => {});
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  if (!ownsLease(opt, lease)) return abandonLease(lease);
  const initialRefCollection = collectOwnedDemoRefs(host, owner);
  publishDemoRefs(refs, initialRefCollection.refs);

  const api: DemoRuntimeApi = {
    subscribePublicInstances(refs, listener) {
      return publicInstances!.subscribe(refs, listener);
    },
    setChildren: (ref, children) => dynamicQueue!.setChildren(ref, children),
    setSurfaceStyle(ref, next) {
      if (!ownsLease(opt, lease) || !propsMap.has(ref)) return;
      surfaceStyles.set(ref, next);
      api.setProps(ref, {});
    },
    call(ref, path, ...args) {
      if (!ownsLease(opt, lease)) return;
      const inst = componentRefs.get(ref);
      if (!inst) return;
      const exposes = inst.getExposes?.() ?? {};
      const fn = resolvePath(exposes, path);
      if (typeof fn !== 'function') return;
      let result: unknown;
      flushReact(() => {
        result = callInScope(inst, () => fn(...args));
        inst.update?.();
      });
      return result;
    },
    getPublicInstance(ref) {
      if (!ownsLease(opt, lease) || !propsMap.has(ref)) return;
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
      if (!ownsLease(opt, lease)) return;
      const current = propsMap.get(ref);
      if (!current) return;
      const keys = [...names];
      if (!ownsLease(opt, lease)) return;
      for (const name of keys) delete current[name];
      api.setProps(ref, {});
    },
    setProps(ref, next) {
      if (!ownsLease(opt, lease)) return;
      const current = propsMap.get(ref);
      if (!current) return;
      Object.assign(current, next);
      flushReact(() => root.render(renderTree()));
      // An owner refresh can close its event gate until React commits the
      // resulting effects. Finish that commit before a materializer may
      // expose this generation, just as public calls above already do.
      flushReact(() => componentRefs.get(ref)?.update?.());
      if (typeof flushSync !== 'function') {
        // Older renderers without a synchronous commit still need the retained
        // owner refreshed after props delivery. This frame belongs to the lease.
        const frame = requestAnimationFrame(() => {
          pendingRefreshFrames.delete(frame);
          if (ownsLease(opt, lease)) componentRefs.get(ref)?.update?.();
        });
        pendingRefreshFrames.add(frame);
      }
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
          (ref) => propsMap.get(ref),
          (ref, props) => {
            propsMap.set(ref, props);
          },
          (ref) => {
            propsMap.delete(ref);
            surfaceStyles.delete(ref);
            instances.release(ref);
            componentRefs.delete(ref);
          }
        );
        for (const entry of tx.entries) initDynamicBoxRefs(entry.node);
        renderedSlots.set(tx.slotRef, tx.entries);
        if (!current()) return;
        if (typeof flushSync !== 'function')
          throw new Error('[PrototypePreviewer] dynamic React children require public flushSync');
        flushReact(() => root.render(renderTree()));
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
