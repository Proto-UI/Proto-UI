import { adapterTrigger } from '../preview-trigger';
import { selectAdapterIds } from '../select-composition';
import type { DemoChild, DemoPublicInstance } from '../demo-types';
import type { RuntimeId } from '../runtimes/ids';
import type { DemoInstance } from './shared';
import type { MaterialHostProvider } from '@proto.ui/module-feedback/web';

type Framework = Exclude<RuntimeId, 'wc'>;
type Factory = (runtime: any, dom?: any) => any;
export type HostEntry = {
  trigger: boolean;
  facts: string[];
  events: string[];
  associations: boolean;
  /** The compiled part draws no element of its own. */
  fragment?: boolean;
  /** The part, or one that it composes, asks for glass. */
  material?: boolean;
  load: () => Promise<{ default: Factory }>;
};
export type CompiledHost = Omit<HostEntry, 'load'> & {
  Component: any;
  materialProvider?: MaterialHostProvider;
};
const registries = {
  react: () => import('../../../generated/compiled/react/index.mjs'),
  vue: () => import('../../../generated/compiled/vue/index.mjs'),
  vue2: () => import('../../../generated/compiled/vue2/index.mjs'),
};
// Every compiled part, families included. The parts of a family find each other only
// among compiled parts, so this list serves a demo that is compiled from end to end.
const compilers = {
  react: () => import('../../../generated/compiled/react/compiler.mjs'),
  vue: () => import('../../../generated/compiled/vue/compiler.mjs'),
  vue2: () => import('../../../generated/compiled/vue2/compiler.mjs'),
};

// Never share constructors (or React hook bindings) across runtime instances.
const caches = new WeakMap<object, Map<HostEntry, CompiledHost>>();

// Only a known non-trigger separates logical trigger groups. Adapter-only
// prototypes have no compiler metadata, so keep an adjacent trigger on that
// same adapter tree. Plain boxes do not introduce a logical parent.
export function groupedTriggerIds(
  root: DemoChild,
  registry: ReadonlyMap<string, Pick<HostEntry, 'trigger'>>
) {
  const grouped = new Set<string>();
  const participates = (id: string) => registry.get(id)?.trigger ?? adapterTrigger(id);
  function pair(parent: string, child: string) {
    const outer = participates(parent);
    const inner = participates(child);
    if (outer === false || inner === false) return;
    if (registry.get(parent)?.trigger) grouped.add(parent);
    if (registry.get(child)?.trigger) grouped.add(child);
  }
  function visit(node: DemoChild, parent?: string) {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.kind === 'proto') {
      if (parent) pair(parent, node.prototypeId);
      parent = node.prototypeId;
    } else if (node.dynamicChildren) {
      const ids = node.dynamicChildren.prototypeIds;
      for (const id of ids) {
        if (parent) pair(parent, id);
        // Declared dynamic IDs can also be nested in either direction.
        if (
          ids.length > 1 &&
          registry.get(id)?.trigger &&
          ids.some((other) => other !== id && participates(other) !== false)
        )
          grouped.add(id);
      }
    }
    for (const child of node.children ?? []) visit(child, parent);
  }
  visit(root);
  return grouped;
}

/** Whether a part without an element would lose its own text box or its caller's styles. */
function needsElement(root: DemoChild, registry: ReadonlyMap<string, HostEntry>): boolean {
  if (typeof root === 'string' || root.kind === 'text') return false;
  const children = root.children ?? [];
  return (
    (root.kind === 'proto' &&
      registry.get(root.prototypeId)?.fragment === true &&
      // `contents` asks for no box, which is what such a part gives.
      ((!!root.className && root.className !== 'contents') ||
        !!root.surfaceStyle ||
        children.some((child) => typeof child === 'string' || child.kind === 'text'))) ||
    children.some((child) => needsElement(child, registry))
  );
}

export async function planCompiledHosts(
  host: Framework,
  ids: readonly string[],
  root?: DemoChild,
  material = false,
  adapter = false
) {
  let registry: ReadonlyMap<string, HostEntry> = new Map();
  let grouped = new Set<string>();
  // The glass of an editor is on its native control, which only the Adapter can reach so far.
  const needsAdapter = (id: string) => material && id === 'liquid-glass-input-root';
  if (ids.length && !adapter) {
    registry = (await registries[host]()).default;
    if (root) grouped = groupedTriggerIds(root, registry);
    if (ids.some((id) => grouped.has(id) || !registry.has(id)) && !ids.some(needsAdapter)) {
      const all = (await compilers[host]()).compilerHosts(registry);
      if (ids.every((id) => all.has(id)) && !(root && needsElement(root, all))) {
        registry = all;
        grouped = new Set();
      }
    }
  }
  const selectAdapter = selectAdapterIds(
    root,
    ids,
    (id) => registry.has(id) && !grouped.has(id) && !needsAdapter(id),
    (id) => (registry.get(id)?.trigger ?? adapterTrigger(id)) === true
  );
  const isCompiled = (id: string) =>
    !needsAdapter(id) && !grouped.has(id) && !selectAdapter.has(id) && registry.has(id);
  // Reuse the imports started for this plan. A new render gets a fresh plan
  // so a rejected request cannot poison a later switch or a different host.
  const modules = new Map<HostEntry, ReturnType<HostEntry['load']>>();
  function loadModule(entry: HostEntry) {
    let request = modules.get(entry);
    if (!request) {
      request = entry.load();
      modules.set(entry, request);
    }
    return request;
  }
  // Adapter ownership is explicit for this composition. A renderer may build an
  // Adapter host only for an id listed here; every other id without a bound
  // compiler artifact fails instead of silently falling back.
  const adapterIds = new Set(ids.filter((id) => !isCompiled(id)));
  const compiledIds = ids.filter(isCompiled);
  return {
    isCompiled,
    adapterIds,
    compiledIds,
    // A recipe with only plain boxes and text needs no framework Adapter either.
    compiledOnly: adapterIds.size === 0,
    /** Start compiled host chunk downloads without binding so they overlap runtime loading. */
    preloadModules(track?: (request: Promise<unknown>) => Promise<unknown>) {
      return Promise.all(
        ids.map((id) => {
          if (!isCompiled(id)) return undefined;
          const request = loadModule(registry.get(id)!);
          return track ? track(request) : request;
        })
      );
    },
    async load(runtime: object, dom?: object, materialProvider?: MaterialHostProvider) {
      const result = new Map<string, CompiledHost>();
      let cache = caches.get(runtime);
      if (!cache) caches.set(runtime, (cache = new Map()));
      await Promise.all(
        ids.map(async (id) => {
          if (!isCompiled(id)) return;
          const entry = registry.get(id);
          if (!entry) return;
          if (!cache.has(entry)) {
            const { default: bind } = await loadModule(entry);
            if (!cache.has(entry)) cache.set(entry, { ...entry, Component: bind(runtime, dom) });
          }
          const compiled = cache.get(entry)!;
          result.set(id, entry.material ? { ...compiled, materialProvider } : compiled);
        })
      );
      return result;
    },
  };
}

/**
 * A node reached the renderer with neither a bound compiler artifact nor an
 * explicit Adapter owner for this composition. Implicit Adapter fallback is
 * forbidden, so this fails loudly instead of downloading an Adapter chunk.
 */
export function missingCompiledHost(host: Framework, id: string) {
  return new Error(
    `[PrototypePreviewer] ${host} preview has no compiler artifact for "${id}" and this composition declares no Adapter host for it.`
  );
}

export async function loadCompiledHost(host: Framework, id: string, runtime: object, dom?: object) {
  const plan = await planCompiledHosts(host, [id]);
  return (await plan.load(runtime, dom)).get(id);
}

// The native targets expose getters, while demo bindings expect a stable
// { get, subscribe } per fact. Deduplicate signal and render notifications.
type Listener = (
  event: { type: 'next'; next: unknown; prev: unknown } | { type: 'disconnect'; reason: 'unmount' }
) => void;
/** A demo gets the value of an action, as from an Adapter, and else what became of it. */
function actionResult(result: unknown): unknown {
  const value =
    typeof result === 'object' && result !== null && 'status' in result && 'value' in result
      ? result.value
      : undefined;
  return value === undefined ? result : value;
}

/** `watch` follows a reactive handle, whose facts can change without a new render. */
export function compiledInstances(
  refs: Map<string, DemoInstance>,
  changed: () => void,
  watch?: (read: () => unknown[], publish: () => void) => () => void
) {
  const current = new Map<
    string,
    { handle: object; instance: DemoPublicInstance; publish: () => void; retire: () => void }
  >();
  function release(ref: string) {
    const old = current.get(ref);
    if (!old) return;
    current.delete(ref);
    if (refs.get(ref) === old.instance) refs.delete(ref);
    old.retire();
    changed();
  }
  function attach(ref: string, host: CompiledHost, handle: Record<string, unknown> | null) {
    if (!handle) {
      release(ref);
      return;
    }
    if (current.get(ref)?.handle === handle) return;
    release(ref);
    const exposes: Record<string, unknown> = {};
    const facts = host.facts.map((name) => {
      const listeners = new Set<Listener>();
      let previous = handle[name];
      exposes[name] = {
        get: () => handle[name],
        subscribe(listener: Listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
      return {
        publish() {
          const next = handle[name];
          if (Object.is(next, previous)) return;
          const prev = previous;
          previous = next;
          for (const listener of [...listeners]) listener({ type: 'next', next, prev });
        },
        retire() {
          for (const listener of [...listeners])
            listener({ type: 'disconnect', reason: 'unmount' });
          listeners.clear();
        },
      };
    });
    if (host.facts.length)
      for (const key of Object.keys(handle))
        if (!Object.hasOwn(exposes, key) && typeof handle[key] === 'function')
          exposes[key] = (...args: unknown[]) =>
            actionResult((handle[key] as (...args: unknown[]) => unknown)(...args));
    const instance = { getExposes: () => exposes };
    const publish = () => facts.forEach((f) => f.publish());
    const unwatch = facts.length
      ? watch?.(() => host.facts.map((name) => handle[name]), publish)
      : undefined;
    current.set(ref, {
      handle,
      instance,
      publish,
      retire() {
        unwatch?.();
        facts.forEach((f) => f.retire());
      },
    });
    refs.set(ref, instance);
    changed();
  }
  // Inline callback refs are detached and reattached within a render. Keep
  // one ref function per mounted name to avoid spurious identity changes.
  const bindings = new Map<string, { host: CompiledHost; ref: (value: any) => void }>();
  return {
    bind(name: string, host: CompiledHost) {
      const old = bindings.get(name);
      if (old?.host === host) return old.ref;
      const ref = (value: any) => attach(name, host, value);
      bindings.set(name, { host, ref });
      return ref;
    },
    publish(name: string) {
      current.get(name)?.publish();
    },
    release(name: string) {
      bindings.delete(name);
      release(name);
    },
    dispose() {
      bindings.clear();
      for (const name of current.keys()) release(name);
    },
  };
}

type Props = Record<string, unknown>;
function eventCallback(event: string) {
  return `on${event[0].toUpperCase()}${event.slice(1)}`;
}

export function compiledProps(
  host: CompiledHost,
  framework: Framework,
  input: Props,
  publish?: () => void
): Props {
  const {
    hostClassName,
    surfaceClassName,
    className,
    hostClass,
    surfaceClass,
    hostStyle,
    surfaceStyle,
    style,
    instanceAssociations,
    'data-demo-ref': ref,
    ...props
  } = input;
  // Signals run after the native state commit and before a caller can trigger
  // another action in the same tick. Render hooks also cover silent prop updates.
  if (publish && host.facts.length) {
    for (const event of host.events) {
      const key = eventCallback(event);
      const callback = props[key];
      if (callback !== undefined && typeof callback !== 'function') continue;
      props[key] = (...args: unknown[]) => {
        publish();
        return callback?.(...args);
      };
    }
  }
  if (host.materialProvider) props.materialProvider = host.materialProvider;
  if (host.associations && instanceAssociations) props.instanceAssociations = instanceAssociations;
  const attrs = {
    'data-disabled': props.disabled === true ? '' : undefined,
    'data-pui-root': '',
    'data-demo-ref': ref,
  };
  if (framework === 'react') {
    const merged = { ...(surfaceStyle as Props), ...(hostStyle as Props), ...(style as Props) };
    props.className = [surfaceClassName, hostClassName, className].filter(Boolean).join(' ');
    props.previewRoot = { ...attrs, style: merged, dir: props.dir };
    if (host.facts.length) {
      const projection = props.styleProjection;
      props.styleProjection = (snapshot: unknown) => ({
        ...merged,
        ...(typeof projection === 'function' ? projection(snapshot) : {}),
      });
      props.previewCommit = publish && (() => queueMicrotask(publish));
    }
  } else {
    Object.assign(props, attrs, {
      class: [props.class, surfaceClass, hostClass],
      style: [surfaceStyle, hostStyle, style],
    });
    if (framework === 'vue' && publish) props.onVnodeUpdated = publish;
  }
  return props;
}

export function compiledVue2Data(host: CompiledHost, input: Props, publish?: () => void) {
  const {
    class: classes,
    style,
    'data-disabled': disabled,
    'data-pui-root': root,
    'data-demo-ref': ref,
    ...props
  } = compiledProps(host, 'vue2', input, publish);
  const on: Record<string, any> = {};
  if (publish) on['hook:updated'] = publish;
  for (const event of host.events) {
    const callback = eventCallback(event);
    if (typeof props[callback] === 'function')
      on[event.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()] = props[callback];
    delete props[callback];
  }
  // Vue 2 hands the class and attributes of a component without an element to its only child.
  if (host.fragment) return { props, on, attrs: {} };
  return {
    props,
    on,
    class: classes,
    style,
    attrs: {
      'data-disabled': disabled,
      'data-pui-root': root,
      'data-demo-ref': ref,
    },
  };
}
