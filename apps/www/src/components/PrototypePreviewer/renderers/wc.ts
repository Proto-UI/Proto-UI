import type { InstanceAssociations } from '@proto.ui/core';
import { createDynamicCommitQueue } from '../demo-dynamic-commit-queue';
import { createDemoPublicInstances } from '../demo-public-instances';
import { ownedDemoRefs } from '../demo-ref-observer';
import type {
  DemoChild,
  DemoNode,
  DemoPublicInstance,
  DemoRenderOptions,
  DemoRenderResult,
  DemoRuntimeApi,
} from '../demo-types';
import { getPrototype } from '../registry';
import { planPreviewStages } from '../preview-stage-plan';
import { findPreviewMaterialProvider } from '../preview-material-provider';
import type { HostMountLease } from '../runtimes/host-mount';
import {
  applyCompiledPreviewWcProps,
  clearCompiledPreviewWcSurface,
  planPreviewWc,
  prepareCompiledPreviewWc,
  isCompiledPreviewWc,
  ensurePreviewWcRegistered,
  getPreviewAdapterWcName,
  getCompiledPreviewWcExposes,
  isShadcnPreviewProvider,
  usesCompiledWc,
  wcChildComposition,
  type WcComposition,
} from '../wc-registry';
import {
  attachCardDensityBridge,
  attachShadcnStyleScopeBridge,
  disposeCardDensityBridge,
  disposeShadcnStyleScopeBridge,
  updateCardDensityBridge,
  updateShadcnStyleScopeBridge,
} from '../shadcn-style-scope-bridge';
import {
  EMPTY_DEMO_RENDER,
  abandonLease,
  associationKeys,
  isDemoCallbackProp,
  ownsLease,
  prepareDemoContext,
  resolvePath,
  revokeFailedDemoRender,
  runCleanupSteps,
  sameAuthoredChildData,
  sameNonObjectSnapshot,
  type DemoInstance,
  type DemoRenderContext,
} from './shared';

const wcSurfaceProps = new WeakMap<HTMLElement, Record<string, unknown>>();
const wcRawProps = new WeakMap<HTMLElement, Record<string, unknown>>();
const compiledWcIds = new WeakMap<HTMLElement, string>();
const compiledWcAssociations = new WeakMap<HTMLElement, InstanceAssociations | undefined>();
const compiledWcPublicInstances = new WeakMap<HTMLElement, DemoPublicInstance>();
const childCompositions = new WeakMap<HTMLElement, WcComposition>();

type WcAdapter = typeof import('../wc-adapter');
type Material = typeof import('../preview-material-sink');
let glass: Material['previewMaterialProvider'] | undefined;

function createDemoWcElement(
  adapter: WcAdapter | undefined,
  node: Exclude<DemoNode, { kind: 'text' }>,
  parent: HTMLElement,
  instances: HTMLElement[],
  associations: DemoRenderContext['associations'],
  owner: string
) {
  // Authored ancestors can be detached while their children are constructed,
  // or projected into a portal before a keyed slot is filled.
  const scope = childCompositions.get(parent) ?? {
    material: !!findPreviewMaterialProvider(parent),
  };
  const compiled = node.kind === 'proto' && usesCompiledWc(node, scope);
  const tag =
    node.kind === 'box'
      ? (node.tag ?? 'div')
      : compiled
        ? ensurePreviewWcRegistered(node.prototypeId)
        : adapter!.ensurePreviewAdapterRegistered(
            getPreviewAdapterWcName(node.prototypeId),
            getPrototype(node.prototypeId)
          );
  const el = parent.ownerDocument.createElement(tag);
  if (node.children?.length || (node.kind === 'box' && node.dynamicChildren)) {
    childCompositions.set(el, wcChildComposition(node, scope, compiled));
  }
  if (node.kind === 'box') {
    for (const [name, value] of Object.entries(node.attrs ?? {})) el.setAttribute(name, value);
    if (node.className) el.className = node.className;
  }
  if (node.ref) el.setAttribute('data-demo-ref', node.ref);
  el.setAttribute('data-demo-owner', owner);
  if (node.kind === 'box') return el;

  instances.push(el);
  const surface = { surfaceClassName: node.className, surfaceStyle: node.surfaceStyle };
  const props = { ...node.props };
  const resolved = associations.resolve(node.associations);
  wcSurfaceProps.set(el, surface);
  wcRawProps.set(el, props);
  if (compiled) {
    compiledWcIds.set(el, node.prototypeId);
    compiledWcAssociations.set(el, resolved);
    if (scope.material && 'materialProvider' in el) el.materialProvider = glass;
    applyCompiledPreviewWcProps(el, node.prototypeId, props, surface, resolved);
  } else {
    // Shared compiler products already own their Context responses. Only a
    // mixed Adapter provider needs a DOM bridge for its compiled descendants.
    if (isShadcnPreviewProvider(node.prototypeId)) {
      attachShadcnStyleScopeBridge(el, props);
    }
    if (node.prototypeId === 'shadcn-card-root') {
      attachCardDensityBridge(el, 'shadcn-card-density-04', props);
    }
    adapter!.setElementAssociations(el, resolved ?? {});
    adapter!.setElementProps(el, { ...props, ...surface });
  }
  return el;
}

function renderDemoNodeWc(
  adapter: WcAdapter | undefined,
  node: DemoChild,
  parent: HTMLElement,
  instances: HTMLElement[],
  associations: DemoRenderContext['associations'],
  owner: string,
  isCurrent: () => boolean,
  slotRefs?: Map<string, HTMLElement>
) {
  if (!isCurrent()) return;
  if (typeof node === 'string') {
    parent.appendChild(parent.ownerDocument.createTextNode(node));
    return;
  }
  if (node.kind === 'text') {
    parent.appendChild(parent.ownerDocument.createTextNode(node.text));
    return;
  }
  const el = createDemoWcElement(adapter, node, parent, instances, associations, owner);
  if (!isCurrent()) return;
  if (node.kind === 'box') {
    // Presence can park the authored box before the first document ref scan.
    if (node.dynamicChildren && node.ref) slotRefs?.set(node.ref, el);
    parent.appendChild(el);
  }
  // Materialize authored children before connecting the custom element so the
  // Web Component adapter can project slots or reject contentless children.
  const kids = node.children ?? [];
  for (const child of kids)
    renderDemoNodeWc(adapter, child, el, instances, associations, owner, isCurrent, slotRefs);
  if (node.kind === 'proto' && isCurrent()) parent.appendChild(el);
}

/** Both native products and the WC Adapter deliver outward CustomEvents. */
export function createWcDemoCallbacks(isCurrent: () => boolean) {
  type Binding = { callback: (payload: unknown) => void; listener: EventListener };
  const bindings = new Map<HTMLElement, Map<string, Binding>>();
  let live = true;

  return {
    patch(el: HTMLElement, next: Record<string, unknown>) {
      if (!live || !isCurrent()) return;
      for (const [prop, value] of Object.entries(next)) {
        if (!live || !isCurrent()) return;
        if (!isDemoCallbackProp(prop)) continue;
        // Match the existing React/Vue callback convention: only the first
        // character after `on` is lowercased; the rest of the key is exact.
        const key = prop[2]!.toLowerCase() + prop.slice(3);
        const owned = bindings.get(el) ?? new Map<string, Binding>();
        const existing = owned.get(key);
        if (typeof value !== 'function') {
          if (existing) {
            owned.delete(key);
            el.removeEventListener(key, existing.listener);
          }
          if (owned.size === 0) bindings.delete(el);
          continue;
        }
        const callback = value as Binding['callback'];
        if (existing) {
          existing.callback = callback;
          continue;
        }
        const binding: Binding = {
          callback,
          listener(event) {
            if (!live || !isCurrent() || !el.isConnected) return;
            // A native click and an outward click may share a name. The brand
            // works across realms without relying on window.CustomEvent.
            const CustomEventCtor = el.ownerDocument.defaultView?.CustomEvent;
            if (!CustomEventCtor) return;
            if (
              !(event instanceof CustomEventCtor) &&
              Object.prototype.toString.call(event) !== '[object CustomEvent]'
            )
              return;
            // The native detail getter performs the WebIDL brand check across
            // realms. A forged toStringTag alone must not identify a signal.
            const readDetail = Object.getOwnPropertyDescriptor(
              CustomEventCtor.prototype,
              'detail'
            )?.get;
            if (!readDetail) return;
            let payload: unknown;
            try {
              payload = readDetail.call(event);
            } catch {
              return;
            }
            // `target` alone can be retargeted across a shadow boundary. Only
            // the persistent owner itself emits this instance's outward signal.
            if (event.composedPath()[0] !== el) return;
            if (!live || !isCurrent()) return;
            const current = binding.callback;
            current(payload);
          },
        };
        owned.set(key, binding);
        bindings.set(el, owned);
        el.addEventListener(key, binding.listener);
        if (!live || !isCurrent()) {
          el.removeEventListener(key, binding.listener);
          return;
        }
      }
    },
    release(element: HTMLElement) {
      const owned = bindings.get(element);
      if (!owned) return;
      bindings.delete(element);
      runCleanupSteps(
        [...owned].map(
          ([key, binding]) =>
            () =>
              element.removeEventListener(key, binding.listener)
        )
      );
    },
    dispose() {
      if (!live) return;
      live = false;
      const steps: Array<() => void> = [];
      for (const [el, owned] of bindings)
        for (const [key, binding] of owned)
          steps.push(() => el.removeEventListener(key, binding.listener));
      bindings.clear();
      runCleanupSteps(steps);
    },
  };
}

export async function renderDemoWc(
  opt: DemoRenderOptions,
  lease: HostMountLease
): Promise<DemoRenderResult> {
  const { host, demo } = opt;
  const material = !!findPreviewMaterialProvider(host);
  const { ids, deferred } = planPreviewWc(demo.root, material, opt.engine === 'adapter');
  childCompositions.set(host, { material, adapter: opt.engine === 'adapter' });
  // Compiled WC chunks stay in the load stage; registering those constructors is
  // the compile stage, WC adapter preparation is the adapt stage and element
  // creation reports the render stage. Only a stage this composition runs is
  // part of its plan.
  const hasAdaptStage = ids.size > 0;
  const hasCompileStage = deferred.size > 0;
  const stagePlan = planPreviewStages({
    adapter: hasAdaptStage,
    compiled: hasCompileStage,
  });
  let pendingCompiledModules = 0;
  let mountStarted = false;
  let lastStage: string | undefined;
  const syncStage = () => {
    const stage = mountStarted
      ? 'render'
      : pendingCompiledModules > 0
        ? 'load'
        : hasAdaptStage
          ? 'adapt'
          : hasCompileStage
            ? 'compile'
            : 'load';
    if (stage === lastStage) return;
    lastStage = stage;
    opt.onProgress?.({ plan: stagePlan, stage });
  };
  const trackCompiledWc = (id: string) => {
    pendingCompiledModules++;
    return prepareCompiledPreviewWc(id).then(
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
  const loading = Promise.all([
    ids.size ? import('../wc-adapter') : undefined,
    material ? import('../preview-material-sink') : undefined,
    ...Array.from(deferred, trackCompiledWc),
  ] as const);
  syncStage();
  const [adapter, scene] = await loading;
  glass = scene?.previewMaterialProvider ?? glass;
  // Registering the downloaded constructors is this composition's compile
  // boundary; report it before the adapter/element work continues.
  syncStage();
  if (!ownsLease(opt, lease)) return abandonLease(lease);
  if (material !== !!findPreviewMaterialProvider(host)) {
    // Losing an inherited provider can require an automatic scene. Hand the
    // uncommitted lease back to renderDemo before choosing a scene-free WC.
    if (material && opt.automaticMaterialScene !== false) return EMPTY_DEMO_RENDER;
    return renderDemoWc(opt, lease);
  }
  // A declared slot that is never filled must not require its source, so this
  // keeps the compiled-constructor predicate rather than the Adapter-owned set.
  const { associations, dynamic, owner } = prepareDemoContext(demo, {
    isCompiled: isCompiledPreviewWc,
  });
  let publicInstances: ReturnType<typeof createDemoPublicInstances> | undefined;
  let dynamicQueue: ReturnType<typeof createDynamicCommitQueue> | undefined;
  let dynamicCleanup = () => dynamic.dispose();
  let refs: Record<string, HTMLElement> = Object.create(null);
  const slotRefs = dynamic.slotRefs.length ? new Map<string, HTMLElement>() : undefined;
  const instances: HTMLElement[] = [];
  const callbacks = createWcDemoCallbacks(() => ownsLease(opt, lease));
  let cleanup: ReturnType<NonNullable<typeof demo.setup>>;

  // Own resources before connecting instances or calling setup: either can
  // fail or reenter the host, including after moving a portal out of its tree.
  if (
    !lease.commit(() => {
      const currentCleanup = cleanup;
      cleanup = undefined;
      const cleanupSteps: Array<() => void> = [
        () => publicInstances?.retire(),
        () => dynamicCleanup(),
        () => callbacks.dispose(),
        () => {
          if (typeof currentCleanup === 'function') currentCleanup();
        },
      ];
      // A globally mounted overlay is no longer a physical descendant of the
      // preview host. Remove every rendered instance explicitly so portaled
      // parts disconnect and dispose together with their logical demo tree.
      for (let index = instances.length - 1; index >= 0; index -= 1) {
        const instance = instances[index];
        if (instance) {
          cleanupSteps.push(() => disposeShadcnStyleScopeBridge(instance));
          cleanupSteps.push(() => disposeCardDensityBridge(instance));
          cleanupSteps.push(() => clearCompiledPreviewWcSurface(instance));
          cleanupSteps.push(() => instance.remove());
        }
      }
      cleanupSteps.push(() => associations.dispose());
      cleanupSteps.push(() => {
        slotRefs?.clear();
        for (const ref of Object.keys(refs)) delete refs[ref];
      });
      runCleanupSteps(cleanupSteps);
    })
  )
    return EMPTY_DEMO_RENDER;

  mountStarted = true;
  syncStage();
  renderDemoNodeWc(
    adapter,
    demo.root,
    host,
    instances,
    associations,
    owner,
    () => ownsLease(opt, lease),
    slotRefs
  );
  if (!ownsLease(opt, lease)) return abandonLease(lease);
  refs = ownedDemoRefs(host, owner);
  slotRefs?.forEach((element, ref) => {
    refs[ref] = element;
  });
  const api: DemoRuntimeApi = {
    subscribePublicInstances(refs, listener) {
      return publicInstances!.subscribe(refs, listener);
    },
    setChildren: (ref, children) => dynamicQueue!.setChildren(ref, children),
    setSurfaceStyle(ref, next) {
      if (!ownsLease(opt, lease)) return;
      const el = refs[ref];
      const surface = el && wcSurfaceProps.get(el);
      if (!surface) return;
      surface.surfaceStyle = next;
      api.setProps(ref, {});
    },
    call(ref, path, ...args) {
      if (!ownsLease(opt, lease)) return;
      const el = refs[ref] as DemoInstance & HTMLElement;
      if (!el) return;
      const compiledId = compiledWcIds.get(el);
      const exposes = compiledId
        ? (getCompiledPreviewWcExposes(el, compiledId) ?? {})
        : (el.getExposes?.() ?? {});
      const fn = resolvePath(exposes, path);
      if (typeof fn !== 'function') return;
      return fn(...args);
    },
    getPublicInstance(ref) {
      if (!ownsLease(opt, lease)) return;
      const el = refs[ref] as (DemoInstance & HTMLElement) | undefined;
      if (!el || !wcRawProps.has(el)) return;
      const compiledId = compiledWcIds.get(el);
      if (compiledId) {
        let handle = compiledWcPublicInstances.get(el);
        if (!handle) {
          handle = { getExposes: () => getCompiledPreviewWcExposes(el, compiledId) };
          compiledWcPublicInstances.set(el, handle);
        }
        return handle;
      }
      if (typeof el.getExposes !== 'function') return;
      return el as DemoPublicInstance;
    },
    getExposes(ref) {
      if (!ownsLease(opt, lease)) return;
      const el = refs[ref] as DemoInstance & HTMLElement;
      if (!el) return undefined;
      const compiledId = compiledWcIds.get(el);
      if (compiledId) return getCompiledPreviewWcExposes(el, compiledId);
      return el.getExposes?.();
    },
    removeProps(ref, names) {
      if (!ownsLease(opt, lease)) return;
      const el = refs[ref];
      const current = el && wcRawProps.get(el);
      if (!current) return;
      const keys = [...names];
      if (!ownsLease(opt, lease)) return;
      // Authored callbacks are owned listeners in WC, so withdrawal retires
      // those bindings before projecting the full raw snapshot.
      callbacks.patch(el, Object.fromEntries(keys.map((name) => [name, undefined])));
      if (!ownsLease(opt, lease)) return;
      for (const name of keys) delete current[name];
      if (keys.length > 0 && keys.every(isDemoCallbackProp)) {
        // Removing only outward callbacks still withdraws their raw keys, but
        // does not request a Template commit on an unpresented portal view.
        if (!compiledWcIds.has(el)) {
          adapter!.setElementProps(el, { ...current, ...(wcSurfaceProps.get(el) ?? {}) });
          updateShadcnStyleScopeBridge(el, current);
        }
        return;
      }
      api.setProps(ref, {});
    },
    setProps(ref, next) {
      if (!ownsLease(opt, lease)) return;
      const el = refs[ref] as DemoInstance & HTMLElement & { update?(): void };
      if (!el) return;
      const current = wcRawProps.get(el);
      if (!current) return;
      // Keep every original prop, including ordinary function-valued props.
      // The additive callback projection does not inspect private declarations
      // or reinterpret getExposes(), which intentionally omits event metadata.
      // Read caller-owned getters once, then recheck before acquiring resources.
      const patch = { ...next };
      if (!ownsLease(opt, lease)) return;
      callbacks.patch(el, patch);
      if (!ownsLease(opt, lease)) return;
      // DemoRuntimeApi updates are patches. The WC adapter deliberately accepts
      // full snapshots, so retain the authored props before projecting one.
      Object.assign(current, patch);
      const compiledId = compiledWcIds.get(el);
      if (compiledId) {
        applyCompiledPreviewWcProps(
          el,
          compiledId,
          current,
          wcSurfaceProps.get(el) ?? {},
          compiledWcAssociations.get(el)
        );
        return;
      }
      // Use the same public props channel as initial and keyed-child projection.
      // The instance's convenience setProps also requests an update; following
      // it with update would commit twice and could update a lease retired by
      // a synchronous props watcher before this ownership check.
      adapter!.setElementProps(el, { ...current, ...(wcSurfaceProps.get(el) ?? {}) });
      updateShadcnStyleScopeBridge(el, current);
      updateCardDensityBridge(el, current);
      const keys = Object.keys(patch);
      // onX registration is owned by callbacks.patch above. Preserve the full
      // raw snapshot and Props notifications without forcing unrelated Template
      // reuse before its portal epoch commits. Mixed/empty patches keep update.
      if (ownsLease(opt, lease) && !(keys.length > 0 && keys.every(isDemoCallbackProp)))
        el.update?.();
    },
  };

  publicInstances = createDemoPublicInstances({
    read: (ref) => api.getPublicInstance!(ref),
    current: () => ownsLease(opt, lease),
    fail: (error) => revokeFailedDemoRender(lease, error),
  });

  type WcOwnedNode = { authored: DemoChild; node: Node; children: WcOwnedNode[] };
  const managed = new Map<string, Map<number, WcOwnedNode>>();
  const dynamicRefsOwned = new Set<string>();
  const kind = (node: DemoChild): string =>
    typeof node === 'string' || node.kind === 'text'
      ? 'text'
      : node.kind === 'box'
        ? `box:${node.tag ?? 'div'}`
        : `proto:${node.prototypeId}:${node.rootTag ?? 'div'}`;
  const textValue = (node: DemoChild) =>
    typeof node === 'string' ? node : node.kind === 'text' ? node.text : '';
  const childKey = (node: DemoChild, index: number) =>
    typeof node !== 'string' && node.kind !== 'text' && node.ref
      ? `ref:${node.ref}`
      : `index:${index}`;
  function retireOwned(record: WcOwnedNode) {
    const authored = record.authored;
    const steps: Array<() => void> = record.children.map((child) => () => retireOwned(child));
    if (typeof authored !== 'string' && authored.kind !== 'text') {
      if (authored.ref)
        steps.push(() => {
          if (refs[authored.ref!] === record.node) delete refs[authored.ref!];
        });
      if (authored.kind === 'proto') {
        const element = record.node as HTMLElement;
        steps.push(() => callbacks.release(element));
        steps.push(() => {
          wcRawProps.delete(element);
          wcSurfaceProps.delete(element);
          compiledWcIds.delete(element);
          compiledWcAssociations.delete(element);
          clearCompiledPreviewWcSurface(element);
          disposeShadcnStyleScopeBridge(element);
          disposeCardDensityBridge(element);
          const index = instances.indexOf(element);
          if (index >= 0) instances.splice(index, 1);
        });
      }
    }
    steps.push(() => {
      record.node.parentNode?.removeChild(record.node);
    });
    runCleanupSteps(steps);
  }

  function createOwned(authored: DemoChild, parent: HTMLElement): WcOwnedNode {
    const document = host.ownerDocument;
    if (typeof authored === 'string' || authored.kind === 'text')
      return { authored, node: document.createTextNode(textValue(authored)), children: [] };
    const element = createDemoWcElement(adapter, authored, parent, instances, associations, owner);
    const record: WcOwnedNode = { authored, node: element, children: [] };
    for (const child of authored.children ?? []) {
      const rendered = createOwned(child, element);
      record.children.push(rendered);
      element.appendChild(rendered.node);
    }
    return record;
  }

  function placeOwned(
    parent: HTMLElement,
    ordered: readonly WcOwnedNode[],
    current: () => boolean
  ) {
    if (!current()) return;
    // Existing nested authored slots retain shape in this first public version.
    // A same-order list (including Adapter-projected children) needs no moves.
    const present = ordered.filter((record) => parent.contains(record.node));
    if (
      present.length === ordered.length &&
      present.every(
        (record, index) =>
          index === 0 ||
          !!(
            present[index - 1]!.node.compareDocumentPosition(record.node) &
            Node.DOCUMENT_POSITION_FOLLOWING
          )
      )
    )
      return;
    let anchor: Node | null = null;
    for (let index = ordered.length - 1; index >= 0; index--) {
      if (!current()) return;
      const node = ordered[index]!.node;
      // Portaled descendants remain owned for disposal, never reclaimed.
      if (node.isConnected && !parent.contains(node)) continue;
      if (node.parentNode === parent && node.nextSibling === anchor) {
        anchor = node;
        continue;
      }
      if (anchor && anchor.parentNode !== parent)
        throw new Error('[PrototypePreviewer] nested dynamic structure changes require a new key');
      const move = (
        parent as HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }
      ).moveBefore;
      if (typeof move === 'function' && node.isConnected && parent.isConnected)
        move.call(parent, node, anchor);
      else parent.insertBefore(node, anchor);
      if (!current()) return;
      anchor = node;
    }
  }

  function patchOwned(
    record: WcOwnedNode,
    next: DemoChild,
    current: () => boolean,
    parent: HTMLElement
  ): WcOwnedNode {
    if (!current()) return record;
    if (kind(record.authored) !== kind(next)) {
      const replacement = createOwned(next, parent);
      retireOwned(record);
      return replacement;
    }
    const previous = record.authored;
    if (typeof next === 'string' || next.kind === 'text') {
      if (record.node.textContent !== textValue(next)) record.node.textContent = textValue(next);
      record.authored = next;
      return record;
    }
    if (typeof previous === 'string' || previous.kind === 'text')
      throw new Error('Unexpected dynamic node identity');
    const element = record.node as HTMLElement;
    if (previous.ref !== next.ref) {
      if (previous.ref && refs[previous.ref] === element) delete refs[previous.ref];
      if (next.ref) element.setAttribute('data-demo-ref', next.ref);
      else element.removeAttribute('data-demo-ref');
    }
    if (next.kind === 'box' && previous.kind === 'box') {
      for (const name of Object.keys(previous.attrs ?? {}))
        if (!Object.hasOwn(next.attrs ?? {}, name)) element.removeAttribute(name);
      for (const [name, value] of Object.entries(next.attrs ?? {}))
        element.setAttribute(name, value);
      if (next.className) element.className = next.className;
      else element.removeAttribute('class');
    } else if (next.kind === 'proto' && previous.kind === 'proto') {
      const sameRef = previous.ref === next.ref;
      if (!sameRef) callbacks.release(element);
      const props = sameRef ? { ...(wcRawProps.get(element) ?? {}) } : {};
      for (const name of Object.keys(previous.props ?? {}))
        if (!Object.hasOwn(next.props ?? {}, name)) delete props[name];
      Object.assign(props, next.props ?? {});
      const previousSurface = wcSurfaceProps.get(element);
      const surface = {
        surfaceClassName: next.className,
        surfaceStyle:
          sameRef && previousSurface?.surfaceStyle !== previous.surfaceStyle
            ? previousSurface?.surfaceStyle
            : next.surfaceStyle,
      };
      const previousProps = wcRawProps.get(element) ?? {};
      const compiledId = compiledWcIds.get(element);
      const resolved = associations.resolve(next.associations);
      const needsUpdate =
        !compiledId &&
        (!sameRef ||
          !sameNonObjectSnapshot(previousProps, props) ||
          // Public Adapter handles can change the same owner outside this API.
          // Restoring authored values after such a write still needs a render.
          !sameNonObjectSnapshot(adapter!.getElementProps(element) ?? {}, props) ||
          !sameNonObjectSnapshot(previousSurface ?? {}, surface) ||
          !sameNonObjectSnapshot(previous.associations ?? {}, next.associations ?? {}) ||
          !Object.is(
            adapter!.getElementAssociations(element).controlLabel ?? null,
            resolved?.controlLabel ?? null
          ) ||
          !sameAuthoredChildData(previous.children ?? [], next.children ?? []));
      callbacks.patch(element, {
        ...props,
        ...Object.fromEntries(
          Object.keys(previousProps)
            .filter((name) => !Object.hasOwn(props, name))
            .map((name) => [name, undefined])
        ),
      });
      if (!current()) return record;
      wcRawProps.set(element, props);
      wcSurfaceProps.set(element, surface);
      if (compiledId) {
        compiledWcAssociations.set(element, resolved);
        applyCompiledPreviewWcProps(element, compiledId, props, surface, resolved);
      } else {
        adapter!.setElementAssociations(element, resolved ?? {});
        if (!current()) return record;
        adapter!.setElementProps(element, { ...props, ...surface });
        updateShadcnStyleScopeBridge(element, props);
        updateCardDensityBridge(element, props);
        // setChildren is a keyed author-value commit, not a forced render API.
        // Keep delivery, association/style synchronization and descendant patching;
        // omit only this redundant host update intent. Explicit public update/call
        // paths and any independently scheduled Runtime work remain untouched.
        if (current() && needsUpdate) (element as HTMLElement & DemoInstance).update?.();
      }
    }
    if (!current()) return record;
    element.setAttribute('data-demo-owner', owner);
    if (next.ref) element.setAttribute('data-demo-ref', next.ref);
    else element.removeAttribute('data-demo-ref');
    const oldChildren = new Map(
      record.children.map((child, index) => [childKey(child.authored, index), child])
    );
    const children: WcOwnedNode[] = [];
    for (const [index, child] of (next.children ?? []).entries()) {
      if (!current()) return record;
      const key = childKey(child, index),
        old = oldChildren.get(key);
      if (old) oldChildren.delete(key);
      children.push(old ? patchOwned(old, child, current, element) : createOwned(child, element));
    }
    for (const old of oldChildren.values()) retireOwned(old);
    if (!current()) return record;
    placeOwned(element, children, current);
    if (!current()) return record;
    record.children = children;
    record.authored = next;
    return record;
  }

  const publishDynamicRefs = () => {
    for (const ref of dynamicRefsOwned) delete refs[ref];
    dynamicRefsOwned.clear();
    const visit = (record: WcOwnedNode) => {
      const node = record.authored;
      if (typeof node !== 'string' && node.kind !== 'text' && node.ref) {
        refs[node.ref] = record.node as HTMLElement;
        dynamicRefsOwned.add(node.ref);
      }
      for (const child of record.children) visit(child);
    };
    for (const slot of managed.values()) for (const record of slot.values()) visit(record);
  };

  dynamicQueue = createDynamicCommitQueue(
    dynamic,
    () => ownsLease(opt, lease),
    async (tx, current) => {
      try {
        if (!current()) return;
        const parent = slotRefs?.get(tx.slotRef);
        if (!parent) throw new Error(`[PrototypePreviewer] missing dynamic slot ${tx.slotRef}`);
        const old = managed.get(tx.slotRef) ?? new Map<number, WcOwnedNode>();
        const next = new Map<number, WcOwnedNode>();
        for (const entry of tx.entries) {
          if (!current()) return;
          const record = old.get(entry.identity);
          next.set(
            entry.identity,
            record
              ? patchOwned(record, entry.node, current, parent)
              : createOwned(entry.node, parent)
          );
        }
        for (const [identity, record] of old) if (!next.has(identity)) retireOwned(record);
        if (!current()) return;
        managed.set(tx.slotRef, next);
        placeOwned(parent, [...next.values()], current);
        if (!current()) return;
        // Let the existing Adapter project newly authored slot children; this is
        // not an assertion that every asynchronous Prototype effect has settled.
        await Promise.resolve();
        if (!current()) return;
        publishDynamicRefs();
        publicInstances?.schedule();
      } catch (error) {
        // A host failure is terminal for this render, never a partially healthy
        // committed tree. Invalid authored updates were rejected before mutation.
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

  dynamicCleanup = () => {
    dynamicQueue?.dispose();
    const steps: Array<() => void> = [];
    for (const slot of managed.values())
      for (const record of slot.values()) steps.push(() => retireOwned(record));
    steps.push(() => {
      managed.clear();
      for (const ref of dynamicRefsOwned) delete refs[ref];
      dynamicRefsOwned.clear();
      dynamic.dispose();
    });
    runCleanupSteps(steps);
  };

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
