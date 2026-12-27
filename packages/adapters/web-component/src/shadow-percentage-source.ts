import { isExposeStateExternalHandle, type ExposeStatePort } from '@proto.ui/module-expose-state';
import type { ExposeStateWebPort } from '@proto.ui/module-expose-state-web';

export type ShadowPercentageSource = Readonly<{
  /** Acquire a geometry companion only after the complete pending effect validates. */
  activate?(): void;
  isCurrent(): boolean;
}>;

/**
 * A view-local receipt for the current owner's existing percentage channel.
 * Capture precedes Web capability installation; publication validates the live
 * map and the actual canonical Web projection. Inherited CSS is never evidence.
 */
export function captureShadowPercentageSource({
  host,
  exposeState,
  exposeStateWeb,
  isOwnerCurrent,
}: {
  host: HTMLElement;
  exposeState: ExposeStatePort | undefined;
  exposeStateWeb: ExposeStateWebPort | undefined;
  isOwnerCurrent(): boolean;
}): ShadowPercentageSource | null {
  if (!exposeState || !exposeStateWeb || !isOwnerCurrent()) return null;
  const handle = exposeState.get('percentage');
  if (!isExposeStateExternalHandle(handle)) return null;
  const { spec } = handle;
  if (spec.kind !== 'number.range' || spec.min !== 0 || spec.max !== 100) return null;
  const stateId = '__stateId' in handle ? handle.__stateId : undefined;
  const semantic = '__stateSemantic' in handle ? handle.__stateSemantic : undefined;
  if (typeof stateId !== 'number' || !Number.isInteger(stateId) || stateId <= 0) return null;
  if (semantic !== 'percentage') return null;

  return {
    isCurrent() {
      try {
        if (!isOwnerCurrent() || exposeState.get('percentage') !== handle) return false;
        if (!exposeStateWeb.isActive()) return false;
        const bindings = exposeStateWeb.getExposedStateMap();
        const binding = bindings.get(String(stateId));
        if (
          binding?.stateId !== String(stateId) ||
          binding.key !== 'percentage' ||
          binding.semantic !== 'percentage' ||
          binding.kind !== 'number.range' ||
          binding.cssVar !== '--pui-percentage'
        )
          return false;
        // A second mapped source is a collision, even if it currently emits
        // the same number. The map alone is not proof of actual emission.
        if (
          [...bindings.values()].some(
            (other) => other !== binding && other.cssVar === '--pui-percentage'
          )
        )
          return false;
        const value = handle.get();
        return (
          typeof value === 'number' &&
          Number.isFinite(value) &&
          value >= 0 &&
          value <= 100 &&
          host.style.getPropertyValue('--pui-percentage') === String(value) &&
          host.style.getPropertyPriority('--pui-percentage') === '' &&
          exposeStateWeb.isCurrentCssVarProjection?.(handle, host, '--pui-percentage') === true &&
          isOwnerCurrent() &&
          exposeStateWeb.isActive() &&
          bindings.get(String(stateId)) === binding
        );
      } catch {
        // A retired owner/handle cannot authorize a queued view publication.
        return false;
      }
    },
  };
}

type GeometryValue = { value: string; priority: string };
type GeometryLease = {
  baseline: GeometryValue;
  last?: GeometryValue;
  isOwnerCurrent(): boolean;
};
const geometryOwners = new WeakMap<HTMLElement, GeometryLease>();

/** The finite whole-Root recipe's boundary operand, not a second Root/selector owner. */
export function captureShadowPercentageGeometrySource(args: {
  host: HTMLElement;
  surface: HTMLElement;
  exposeState: ExposeStatePort | undefined;
  exposeStateWeb: ExposeStateWebPort | undefined;
  isOwnerCurrent(): boolean;
}): (ShadowPercentageSource & { activate(): void; dispose(): void }) | null {
  const source = captureShadowPercentageSource({ ...args, host: args.surface });
  if (!source) return null;
  if (args.host === args.surface) return { ...source, activate() {}, dispose() {} };
  const handle = args.exposeState!.get('percentage');
  if (!isExposeStateExternalHandle(handle)) return null;
  const name = '--pui-percentage';
  const read = () => ({
    value: args.host.style.getPropertyValue(name),
    priority: args.host.style.getPropertyPriority(name),
  });
  const same = (a: ReturnType<typeof read>, b: ReturnType<typeof read>) =>
    a.value === b.value && a.priority === b.priority;
  const unbound = read();
  let active = false;
  let disposed = false;
  let off: (() => void) | undefined;
  let resampleQueued = false;
  const lease: GeometryLease = {
    baseline: unbound,
    isOwnerCurrent: () => !disposed && args.isOwnerCurrent(),
  };
  const ownerCurrent = () =>
    !disposed &&
    geometryOwners.get(args.host) === lease &&
    args.isOwnerCurrent() &&
    args.exposeState!.get('percentage') === handle &&
    args.exposeStateWeb!.isActive();
  const project = () => {
    if (!active || !ownerCurrent() || !source.isCurrent()) return;
    const value = handle.get();
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) return;
    const current = read();
    if (!active || !ownerCurrent()) return;
    if (lease.last && !same(current, lease.last)) lease.baseline = current;
    lease.last = { value: String(value), priority: '' };
    // Publish ownership before a host write can synchronously withdraw the view.
    if (!same(current, lease.last)) args.host.style.setProperty(name, lease.last.value);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    active = false;
    const release = off;
    off = undefined;
    try {
      release?.();
    } finally {
      // An old view's cleanup cannot release a successor's same-valued operand.
      if (geometryOwners.get(args.host) === lease) {
        geometryOwners.delete(args.host);
        if (lease.last && same(read(), lease.last))
          args.host.style.setProperty(name, lease.baseline.value, lease.baseline.priority);
      }
    }
  };
  return {
    activate() {
      if (active || disposed || !source.isCurrent() || !same(read(), unbound)) return;
      const previous = geometryOwners.get(args.host);
      if (previous?.isOwnerCurrent()) return;
      if (previous?.last && same(unbound, previous.last)) lease.baseline = previous.baseline;
      geometryOwners.set(args.host, lease);
      active = true;
      try {
        project();
        if (!active) return;
        const unsubscribe = handle.subscribe((event) => {
          if (event.type === 'disconnect' || !active || !ownerCurrent()) return;
          if (source.isCurrent()) project();
          else if (!resampleQueued) {
            // A Web binding refresh can reorder State subscriptions. Sample
            // once after that delivery, never publish ahead of canonical proof.
            resampleQueued = true;
            queueMicrotask(() => {
              resampleQueued = false;
              project();
            });
          }
        });
        const release = () => handle.unsubscribe(unsubscribe);
        if (active) off = release;
        else release();
        if (!ownerCurrent() || !source.isCurrent()) dispose();
      } catch (error) {
        try {
          dispose();
        } catch {
          /* Preserve the acquisition failure. */
        }
        throw error;
      }
    },
    isCurrent() {
      try {
        return (
          active &&
          ownerCurrent() &&
          source.isCurrent() &&
          !!lease.last &&
          lease.last.value === String(handle.get()) &&
          same(read(), lease.last) &&
          ownerCurrent()
        );
      } catch {
        return false;
      }
    },
    dispose,
  };
}
