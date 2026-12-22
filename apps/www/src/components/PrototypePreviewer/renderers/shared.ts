import { createDemoAssociationScope } from '../demo-associations';
import { createDynamicChildrenModel, type DynamicChildEntry } from '../demo-dynamic-children';
import type {
  DemoChild,
  DemoNode,
  DemoRenderOptions,
  DemoRenderResult,
  DemoSpec,
  DemoSurfaceStyle,
} from '../demo-types';
import { getPrototype } from '../registry';
import type { HostMountLease } from '../runtimes/host-mount';

export type PropsBaseType = Record<string, unknown>;

export type DemoInstance = {
  getExposes?(): Record<string, unknown>;
  update?(): void;
  invokeInCallbackScope?(fn: () => void): void;
};

export type DemoRenderContext = {
  associations: ReturnType<typeof createDemoAssociationScope>;
  dynamic: ReturnType<typeof createDynamicChildrenModel>;
  owner: string;
  dispose: () => void;
};

let nextDemoOwner = 0;

export function allocateDemoOwner(): string {
  return `demo-${++nextDemoOwner}`;
}

export function prepareDemoContext(
  demo: DemoSpec,
  options?: { isCompiled?: (prototypeId: string) => boolean }
): DemoRenderContext {
  const associations = createDemoAssociationScope();
  const dynamic = createDynamicChildrenModel(demo);
  for (const prototypeId of dynamic.prototypeIds) {
    if (!options?.isCompiled?.(prototypeId)) getPrototype(prototypeId);
  }
  const owner = allocateDemoOwner();
  return {
    associations,
    dynamic,
    owner,
    dispose() {
      dynamic.dispose();
      associations.dispose();
    },
  };
}

/** Only primitive values and identical function references can prove a no-op.
 * Object-valued props/styles may be mutable or carry identity-sensitive semantics;
 * even equal-looking objects keep the existing update path. Presence is significant.
 */
export function sameNonObjectSnapshot(
  previous: Record<string, unknown>,
  next: Record<string, unknown>
): boolean {
  const keys = Object.keys(previous);
  return (
    keys.length === Object.keys(next).length &&
    keys.every((key) => {
      const value = next[key];
      return (
        Object.hasOwn(next, key) &&
        (value === null || typeof value !== 'object') &&
        Object.is(previous[key], value)
      );
    })
  );
}

/** Authored children have already been copied, frozen and validated as data.
 * This comparison only decides the parent's render intent: every descendant is
 * still patched independently, including its identity-sensitive object props.
 */
export function sameAuthoredChildData(previous: unknown, next: unknown): boolean {
  if (Object.is(previous, next)) return true;
  if (
    !previous ||
    !next ||
    typeof previous !== 'object' ||
    typeof next !== 'object' ||
    Array.isArray(previous) !== Array.isArray(next)
  )
    return false;
  const before = previous as Record<string, unknown>;
  const after = next as Record<string, unknown>;
  const keys = Object.keys(before);
  return (
    keys.length === Object.keys(after).length &&
    keys.every((key) => Object.hasOwn(after, key) && sameAuthoredChildData(before[key], after[key]))
  );
}

export const EMPTY_DEMO_RENDER: DemoRenderResult = { destroy: () => {} };

export function unsupportedRuntime(runtime: never): Error {
  return new Error(`[PrototypePreviewer] unsupported runtime: ${String(runtime)}`);
}

export function ownsLease(opt: DemoRenderOptions, lease: HostMountLease): boolean {
  return lease.isCurrent() && opt.isCurrent?.() !== false;
}

/** Revoke failed host work without hiding either the original or cleanup error. */
export function revokeFailedDemoRender(
  lease: Pick<HostMountLease, 'release'>,
  failure: unknown
): never {
  try {
    lease.release();
  } catch (cleanupFailure) {
    throw new AggregateError(
      [failure, cleanupFailure],
      '[PrototypePreviewer] dynamic host commit failed and render cleanup also failed',
      { cause: failure }
    );
  }
  throw failure;
}

export function abandonLease(lease: HostMountLease): DemoRenderResult {
  lease.release();
  return EMPTY_DEMO_RENDER;
}

export function runCleanupSteps(steps: readonly (() => void)[]): void {
  let cleanupFailed = false;
  let cleanupFailure: unknown;
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      if (!cleanupFailed) {
        cleanupFailed = true;
        cleanupFailure = error;
      }
    }
  }
  if (cleanupFailed) throw cleanupFailure;
}

export function reactStylePropertyName(property: string): string {
  if (property.startsWith('--')) return property;
  if (property === 'float') return 'cssFloat';
  const normalized = property.startsWith('-ms-') ? property.slice(1) : property;
  return normalized.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());
}

export function normalizeReactSurfaceStyle(
  surfaceStyle: DemoSurfaceStyle,
  document: Document
): Record<string, string> {
  const normalized: Record<string, string> = {};
  const entries = Array.isArray(surfaceStyle) ? surfaceStyle : [surfaceStyle];
  for (const entry of entries) {
    if (typeof entry === 'string') {
      const declaration = document.createElement('span').style;
      declaration.cssText = entry;
      for (let index = 0; index < declaration.length; index += 1) {
        const property = declaration.item(index);
        normalized[reactStylePropertyName(property)] = declaration.getPropertyValue(property);
      }
      continue;
    }
    for (const [property, value] of Object.entries(entry)) {
      normalized[reactStylePropertyName(property)] = value;
    }
  }
  return normalized;
}

/** Snapshot Vue surface entries on every framework render. A retained mutable
 * theme object must not alias the previous VNode's style, and mixed string/map
 * input must never be spread as numeric CSSStyleDeclaration properties. */
export function normalizeVueSurfaceStyle(
  surfaceStyle: DemoSurfaceStyle,
  document: Document
): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const entry of Array.isArray(surfaceStyle) ? surfaceStyle : [surfaceStyle]) {
    if (typeof entry === 'string') {
      const declaration = document.createElement('span').style;
      declaration.cssText = entry;
      for (let index = 0; index < declaration.length; index++) {
        const property = declaration.item(index);
        const priority = declaration.getPropertyPriority(property);
        normalized[reactStylePropertyName(property)] =
          declaration.getPropertyValue(property) + (priority ? ' !' + priority : '');
      }
    } else {
      for (const [property, value] of Object.entries(entry))
        normalized[reactStylePropertyName(property)] = value;
    }
  }
  return normalized;
}

export function getScopedComponentCache<T extends object>(
  cache: WeakMap<object, Map<string, T>>,
  adapter: object
): Map<string, T> {
  let scopedCache = cache.get(adapter);
  if (!scopedCache) {
    scopedCache = new Map<string, T>();
    cache.set(adapter, scopedCache);
  }
  return scopedCache;
}

export function callInScope(inst: DemoInstance, fn: () => void) {
  if (typeof inst.invokeInCallbackScope === 'function') {
    let invoked = false;
    let result: unknown;
    inst.invokeInCallbackScope(() => {
      invoked = true;
      result = fn();
    });
    // Some adapters expose invokeInCallbackScope early but wire it later.
    // Fallback to direct invocation so first-click controls are not dropped.
    if (!invoked) {
      return fn();
    }
    return result;
  }
  return fn();
}

export function resolvePath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => {
    if (o != null && typeof o === 'object') {
      return (o as Record<string, unknown>)[k];
    }
    return undefined;
  }, obj);
}

export const isDemoCallbackProp = (name: string) => /^on[A-Z]/.test(name);

// The generated token contains only CSS identifier characters. It is an
// ownership marker, not a style rule or security boundary. Native boxes/WC
// retain their directly owned data marker; framework prototypes consume the
// adapters' existing generic host-class channel (not a new demo-only prop).
export function demoOwnerHostClass(authored: unknown, owner: string): string {
  return [typeof authored === 'string' ? authored : '', `pui-owner-${owner}`]
    .filter(Boolean)
    .join(' ');
}

export function associationKeys(
  root: DemoChild,
  entries: Iterable<readonly DynamicChildEntry[]>
): Set<string> {
  const keys = new Set<string>();
  const walk = (node: DemoChild) => {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.kind === 'proto' && node.associations) keys.add(node.associations.controlLabel);
    for (const child of node.children ?? []) walk(child);
  };
  walk(root);
  for (const children of entries) for (const entry of children) walk(entry.node);
  return keys;
}

export function dynamicRefs(entries: readonly DynamicChildEntry[]) {
  const refs = new Map<string, { node: Exclude<DemoNode, { kind: 'text' }>; identity: string }>();
  const walk = (node: DemoChild, owner: number) => {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.ref)
      refs.set(node.ref, {
        node,
        identity: `${owner}:${node.kind}:${node.kind === 'proto' ? node.prototypeId + ':' + (node.rootTag ?? 'div') : (node.tag ?? 'div')}`,
      });
    for (const child of node.children ?? []) walk(child, owner);
  };
  for (const entry of entries) walk(entry.node, entry.identity);
  return refs;
}

/** Retain imperative-only callback patches, replace the incoming authored snapshot. */
export function reconcileDynamicProps(
  previous: readonly DynamicChildEntry[],
  next: readonly DynamicChildEntry[],
  get: (ref: string) => Record<string, unknown> | undefined,
  put: (ref: string, props: Record<string, unknown>) => void,
  retire: (ref: string) => void
) {
  const before = dynamicRefs(previous),
    after = dynamicRefs(next);
  for (const [ref, old] of before) if (after.get(ref)?.identity !== old.identity) retire(ref);
  for (const [ref, current] of after) {
    if (current.node.kind !== 'proto') continue;
    const old = before.get(ref);
    const retained = old?.identity === current.identity && old.node.kind === 'proto';
    const props = retained ? { ...(get(ref) ?? {}) } : {};
    if (retained && old.node.kind === 'proto')
      for (const key of Object.keys(old.node.props ?? {}))
        if (!Object.hasOwn(current.node.props ?? {}, key)) delete props[key];
    Object.assign(props, current.node.props ?? {});
    put(ref, props);
  }
}
