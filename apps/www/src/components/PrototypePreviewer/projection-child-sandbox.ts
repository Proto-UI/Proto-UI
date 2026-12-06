import { snapshotDemoValue } from './demo-dynamic-children';
import type {
  DemoBoxAttrs,
  DemoChild,
  DemoKeyedChild,
  DemoPublicInstance,
  DemoPublicInstancesListener,
  DemoSetupContext,
  DemoSurfaceStyle,
} from './demo-types';
import { REF_PREFIX } from './projection-controls';
import type { ProjectionThemeSurfaceStyle } from './projection-theme';
import {
  cloneProjectedChild,
  mergeSurfaceStyle,
  pushNestedOwnedThemeSurfaces,
  sameThemeSurfaceStyle,
} from './projection-theme-surface';

export function assertReservedRefsAvailable(node: DemoChild): void {
  if (typeof node === 'string' || node.kind === 'text') return;
  if (node.ref?.startsWith(REF_PREFIX)) {
    throw new Error(
      `[PrototypePreviewer] child demo ref "${node.ref}" uses the reserved projection prefix.`
    );
  }
  for (const child of node.children ?? []) assertReservedRefsAvailable(child);
}

/** Internal renderer handles for author Prototypes without public refs. */
function dynamicProjectionRefs(
  slotRef: string,
  key: string,
  node: DemoChild,
  path: readonly number[] = []
): DemoChild {
  if (typeof node === 'string' || node.kind === 'text') return node;
  return {
    ...node,
    ...(node.kind === 'proto' && node.ref === undefined
      ? {
          ref: `${REF_PREFIX}dynamic_${encodeURIComponent(JSON.stringify([slotRef, key, path]))}`,
        }
      : {}),
    children: node.children?.map((child, index) =>
      dynamicProjectionRefs(slotRef, key, child, [...path, index])
    ),
  };
}

function assertChildApiRef(ref: string): void {
  if (ref.startsWith(REF_PREFIX))
    throw new Error('[PrototypePreviewer] reserved projection ref is not a child API handle.');
}

function childRefsWithin(
  contentHost: HTMLElement,
  refs: Record<string, HTMLElement>
): Record<string, HTMLElement> {
  return Object.fromEntries(
    Object.entries(refs).filter(
      ([ref, element]) => !ref.startsWith(REF_PREFIX) && contentHost.contains(element)
    )
  );
}

export function createChildSandbox(params: {
  context: DemoSetupContext;
  contentHost: HTMLElement;
  isCurrent: () => boolean;
  coordinateAttrs: DemoBoxAttrs;
  allowedPrototypeIds: ReadonlySet<string>;
  componentRootPrototypeId: string | null;
  getThemeSurfaceStyle: () => ProjectionThemeSurfaceStyle | undefined;
  stampProjectionSurfaces: () => void;
}): {
  childRefs: Record<string, HTMLElement>;
  childApi: DemoSetupContext['api'];
  applyDynamicTheme: () => void;
  clearDynamicChildren: () => void;
  stopInstanceSubscriptions: () => void;
} {
  const {
    context,
    contentHost,
    isCurrent,
    coordinateAttrs,
    allowedPrototypeIds,
    componentRootPrototypeId,
    getThemeSurfaceStyle,
    stampProjectionSurfaces,
  } = params;

  const instanceSubscriptions = new Set<() => void>();
  let acceptingInstanceSubscriptions = true;
  const stopInstanceSubscriptions = () => {
    acceptingInstanceSubscriptions = false;
    const pending = [...instanceSubscriptions];
    const errors: unknown[] = [];
    for (const off of pending) {
      try {
        off();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length)
      throw new AggregateError(errors, 'Projection instance subscription cleanup failed');
  };

  type DynamicCommit = { sequence: number; children: readonly DemoKeyedChild[] };
  const committedDynamic = new Map<string, DynamicCommit>();
  const clearDynamicChildren = () => committedDynamic.clear();
  let nextDynamicSequence = 0;

  const applyDynamicTheme = (entries: Iterable<[string, DynamicCommit]> = committedDynamic) => {
    if (!isCurrent()) return;
    for (const [slotRef, value] of entries) {
      const current = () => isCurrent() && committedDynamic.get(slotRef) === value;
      const apply = (node: DemoChild, inheritTheme = false) => {
        if (!current() || typeof node === 'string' || node.kind === 'text') return;
        if (node.kind === 'proto' && !inheritTheme) {
          const authored = mergeSurfaceStyle(
            node.surfaceStyle,
            node.prototypeId === componentRootPrototypeId ? { maxWidth: '100%' } : undefined
          );
          context.api.setSurfaceStyle!(
            node.ref!,
            mergeSurfaceStyle(authored, getThemeSurfaceStyle() ?? {}) ?? {}
          );
        }
        const nested = inheritTheme || node.kind === 'proto';
        for (const child of node.children ?? []) apply(child, nested);
      };
      for (const child of value.children) {
        apply(child.node);
        if (context.api.setSurfaceStyle)
          pushNestedOwnedThemeSurfaces(child.node, context.api, getThemeSurfaceStyle() ?? {});
      }
    }
  };

  const childRefs = context.api.setChildren
    ? new Proxy(Object.create(null) as Record<string, HTMLElement>, {
        get: (_target, key) =>
          isCurrent() && typeof key === 'string' && !key.startsWith(REF_PREFIX)
            ? context.refs[key]
            : undefined,
        has: (_target, key) =>
          isCurrent() &&
          typeof key === 'string' &&
          !key.startsWith(REF_PREFIX) &&
          Object.hasOwn(context.refs, key),
        ownKeys: () =>
          isCurrent() ? Object.keys(context.refs).filter((ref) => !ref.startsWith(REF_PREFIX)) : [],
        getOwnPropertyDescriptor: (_target, key) =>
          isCurrent() &&
          typeof key === 'string' &&
          !key.startsWith(REF_PREFIX) &&
          Object.hasOwn(context.refs, key)
            ? {
                configurable: true,
                enumerable: true,
                value: context.refs[key],
                writable: false,
              }
            : undefined,
        set: () => false,
        deleteProperty: () => false,
      })
    : childRefsWithin(contentHost, context.refs);

  const childApi: DemoSetupContext['api'] = {
    // Enumerate capabilities: never spread an unfiltered reserved-ref lookup.
    ...(context.api.getPublicInstance
      ? {
          getPublicInstance(ref: string) {
            if (!isCurrent()) return undefined;
            assertChildApiRef(ref);
            return context.api.getPublicInstance!(ref);
          },
        }
      : {}),
    ...(context.api.subscribePublicInstances
      ? {
          subscribePublicInstances(refs: readonly string[], listener: DemoPublicInstancesListener) {
            if (!isCurrent() || !acceptingInstanceSubscriptions) return () => {};
            // Validate the complete batch before forwarding any private ref.
            const names = Object.freeze([...new Set(refs)]);
            for (const ref of names) assertChildApiRef(ref);
            const off = context.api.subscribePublicInstances!(names, (snapshot, revision) => {
              if (!isCurrent() || !acceptingInstanceSubscriptions) return;
              const filtered: Record<string, DemoPublicInstance | undefined> = Object.create(null);
              for (const ref of names) filtered[ref] = snapshot[ref];
              listener(Object.freeze(filtered), revision);
            });
            if (!isCurrent() || !acceptingInstanceSubscriptions) {
              off();
              return () => {};
            }
            const dispose = () => {
              if (!instanceSubscriptions.delete(dispose)) return;
              off();
            };
            instanceSubscriptions.add(dispose);
            return dispose;
          },
        }
      : {}),
    call(ref, path, ...args) {
      assertChildApiRef(ref);
      return context.api.call(ref, path, ...args);
    },
    getExposes(ref) {
      assertChildApiRef(ref);
      return context.api.getExposes(ref);
    },
    setProps(ref, props) {
      assertChildApiRef(ref);
      context.api.setProps(ref, props);
    },
    ...(context.api.removeProps
      ? {
          removeProps(ref: string, names: readonly string[]) {
            assertChildApiRef(ref);
            context.api.removeProps!(ref, names);
          },
        }
      : {}),
    ...(context.api.setSurfaceStyle
      ? {
          setSurfaceStyle(ref: string, style: DemoSurfaceStyle) {
            assertChildApiRef(ref);
            context.api.setSurfaceStyle!(ref, style);
          },
        }
      : {}),
    ...(context.api.setChildren
      ? {
          async setChildren(slotRef: string, incoming: readonly DemoKeyedChild[]) {
            if (!isCurrent()) return 'disposed' as const;
            assertChildApiRef(slotRef);
            if (!context.api.setSurfaceStyle)
              throw new Error(
                '[PrototypePreviewer] dynamic projection requires the public surface-style capability.'
              );
            // Snapshot before projection: accessors and later caller mutation
            // cannot bypass admission or mutate an in-flight update.
            const children = snapshotDemoValue(incoming).map(({ key, node }) => {
              assertReservedRefsAvailable(node);
              return { key, node: dynamicProjectionRefs(slotRef, key, node) };
            });
            const projectedTheme = getThemeSurfaceStyle();
            const projected = children.map(({ key, node }) => ({
              key,
              node: cloneProjectedChild(
                node,
                coordinateAttrs,
                projectedTheme ?? {},
                allowedPrototypeIds,
                componentRootPrototypeId
              ),
            }));
            const sequence = ++nextDynamicSequence;
            if (!isCurrent()) return 'disposed' as const;
            const status = await context.api.setChildren!(slotRef, projected);
            if (status === 'committed' && isCurrent()) {
              // A newer rejected request must not erase the last successful tree.
              if (sequence > (committedDynamic.get(slotRef)?.sequence ?? 0)) {
                const committed = { sequence, children };
                committedDynamic.set(slotRef, committed);
                // The committed nodes already carry their projected theme.
                // Only a theme change while that commit was pending needs
                // a catch-up, and only for this newly accepted slot.
                if (!sameThemeSurfaceStyle(projectedTheme, getThemeSurfaceStyle()))
                  applyDynamicTheme([[slotRef, committed]]);
              }
              stampProjectionSurfaces();
            }
            return status;
          },
        }
      : {}),
  };

  return {
    childRefs,
    childApi,
    applyDynamicTheme: () => applyDynamicTheme(),
    clearDynamicChildren,
    stopInstanceSubscriptions,
  };
}
