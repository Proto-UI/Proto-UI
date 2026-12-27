import { adapterTrigger } from '../preview-trigger';
import type { DemoChild, DemoPublicInstance } from '../demo-types';
import type { RuntimeId } from '../runtimes/ids';
import type { DemoInstance } from './shared';

type Framework = Exclude<RuntimeId, 'wc'>;
type Factory = (runtime: any, dom?: any) => any;
export type HostEntry = {
  trigger: boolean;
  facts: string[];
  events: string[];
  associations: boolean;
  load: () => Promise<{ default: Factory }>;
};
export type CompiledHost = Omit<HostEntry, 'load'> & { Component: any };
const registries = {
  react: () => import('../../../generated/compiled/react/index.mjs'),
  vue: () => import('../../../generated/compiled/vue/index.mjs'),
  vue2: () => import('../../../generated/compiled/vue2/index.mjs'),
};

const registryPromises: Partial<Record<Framework, Promise<ReadonlyMap<string, HostEntry>>>> = {};

function loadCompilerRegistry(host: Framework): Promise<ReadonlyMap<string, HostEntry>> {
  const cached = registryPromises[host];
  if (cached) return cached;
  const promise = registries[host]()
    .then((mod) => {
      // Compiler-only default consumes compilerHosts exclusively. Never fall
      // back to `default` (the adapter-compatible subset). A build without the
      // named export is treated as having no compiled registry.
      const hosts = (mod as { compilerHosts?: unknown }).compilerHosts;
      return hosts instanceof Map ? (hosts as Map<string, HostEntry>) : new Map<string, HostEntry>();
    })
    .catch((error) => {
      if (registryPromises[host] === promise) delete registryPromises[host];
      throw error;
    });
  registryPromises[host] = promise;
  return promise;
}

/** Clear failed/cached compiled host lookups before an explicit user retry. */
export function clearCompiledHostCaches(): void {
  for (const key of Object.keys(registryPromises) as Framework[]) delete registryPromises[key];
  caches = new WeakMap<object, Map<HostEntry, CompiledHost>>();
}

// Never share constructors (or React hook bindings) across runtime instances.
let caches = new WeakMap<object, Map<HostEntry, CompiledHost>>();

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

export async function planCompiledHosts(
  host: Framework,
  ids: readonly string[],
  root?: DemoChild,
  material = false
) {
  const registry = ids.length ? await loadCompilerRegistry(host) : new Map<string, HostEntry>();
  const grouped = root ? groupedTriggerIds(root, registry) : new Set<string>();
  // 预览场景通过 Adapter 的 VisualFeedbackSink 为输入框提供背景。
  const isCompiled = (id: string) =>
    !(material && id === 'liquid-glass-input-root') && !grouped.has(id) && registry.has(id);
  return {
    isCompiled,
    // A recipe with only plain boxes and text needs no framework Adapter either.
    compiledOnly: ids.every(isCompiled),
    /** Start compiled host chunk downloads without binding so they overlap runtime loading. */
    preloadModules(track?: (request: Promise<unknown>) => Promise<unknown>) {
      return Promise.all(
        ids.map((id) => {
          if (!isCompiled(id)) return undefined;
          const request = registry.get(id)!.load();
          return track ? track(request) : request;
        })
      );
    },
    async load(runtime: object, dom?: object) {
      const result = new Map<string, CompiledHost>();
      let cache = caches.get(runtime);
      if (!cache) caches.set(runtime, (cache = new Map()));
      await Promise.all(
        ids.map(async (id) => {
          if (!isCompiled(id)) return;
          const entry = registry.get(id);
          if (!entry) return;
          if (!cache.has(entry)) {
            const { default: bind } = await entry.load();
            if (!cache.has(entry)) cache.set(entry, { ...entry, Component: bind(runtime, dom) });
          }
          result.set(id, cache.get(entry)!);
        })
      );
      return result;
    },
  };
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
export function compiledInstances(refs: Map<string, DemoInstance>, changed: () => void) {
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
    // Public commands exist independently of readable facts (for example a
    // Tooltip Group handle exposing only commands). Never gate on facts.length.
    for (const key of Object.keys(handle))
      if (!Object.hasOwn(exposes, key) && typeof handle[key] === 'function')
        exposes[key] = handle[key];
    const instance = { getExposes: () => exposes };
    current.set(ref, {
      handle,
      instance,
      publish: () => facts.forEach((f) => f.publish()),
      retire: () => facts.forEach((f) => f.retire()),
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
