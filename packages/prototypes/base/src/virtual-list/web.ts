import type { WindowedCollection, WindowRequest } from './model';
/** Explicit Web host boundary. Pixel geometry, observers and nodes never become portable props or state. */
export function attachWebVirtualList(options: {
  viewport: HTMLElement;
  content: HTMLElement;
  collection: WindowedCollection;
  renderItem: (key: string) => HTMLElement;
  estimateSize?: number;
}): {
  refresh(): void;
  ensureVisible(key: string, align?: 'nearest' | 'start' | 'center' | 'end'): boolean;
  dispose(): void;
} {
  const { viewport, content, collection, renderItem } = options,
    estimate = options.estimateSize ?? 36;
  if (!Number.isFinite(estimate) || estimate <= 0)
    throw new Error('Virtual list host estimate must be positive');
  let disposed = false,
    refreshing = false,
    queued = false,
    epoch = 0;
  const views = new Map<string, HTMLElement>(),
    measurements = new Map<string, number>(),
    measuredThisTurn = new Set<string>();
  let observer: ResizeObserver | null = null;
  let unsubscribe = () => {};
  const leading = content.ownerDocument.createElement('div'),
    trailing = content.ownerDocument.createElement('div');
  const geometry = () => {
    const keys = collection.snapshot().keys,
      offsets = [0];
    for (const key of keys) offsets.push(offsets.at(-1)! + (measurements.get(key) ?? estimate));
    return { keys, offsets };
  };
  const clearMaterialization = () => {
    const previous = [...views.values()];
    views.clear();
    leading.style.height = '0px';
    trailing.style.height = '0px';
    for (const node of previous) {
      observer?.unobserve(node);
      node.remove();
    }
  };
  const queueRefresh = () => {
    if (queued || disposed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!disposed) refreshNow();
    });
  };
  const refresh = () => {
    if (!refreshing) measuredThisTurn.clear();
    refreshNow();
  };
  const refreshNow = () => {
    if (disposed || !lease.isCurrent()) return;
    if (refreshing) {
      queueRefresh();
      return;
    }
    refreshing = true;
    const currentEpoch = epoch;
    const isCurrent = (request: WindowRequest) => {
      // Root exposes are callback-scoped. Retirement revokes those callables,
      // so test this host's lifetime before consulting the former owner.
      if (disposed || currentEpoch !== epoch || !lease.isCurrent()) return false;
      const current = collection.isRequestCurrent?.(request);
      if (current !== undefined) return current;
      const snapshot = collection.snapshot();
      return (
        snapshot.generation === request.generation &&
        snapshot.revision === request.revision &&
        snapshot.status === 'requesting'
      );
    };
    try {
      if (!collection.snapshot().committed) clearMaterialization();
      const { keys, offsets } = geometry(),
        top = Math.max(0, viewport.scrollTop),
        bottom = top + Math.max(1, viewport.clientHeight);
      let start = 0;
      while (start < keys.length && offsets[start + 1]! <= top) start++;
      let end = start;
      while (end < keys.length && offsets[end]! < bottom) end++;
      const request = collection.propose(start, end);
      // Resize-only unavailability can retain a still-valid committed window.
      // An invalidated generation has no committed projection to retain.
      if (!request) {
        if (!collection.snapshot().committed) clearMaterialization();
        return;
      }
      const wanted = new Set(request.keys);
      const staged: HTMLElement[] = [];
      const created = new Set<HTMLElement>();
      let projecting = false,
        measurementsChanged = false,
        discoveredMeasurement = false;
      const abort = () => {
        if (!disposed && lease.isCurrent()) {
          collection.reject(request);
          if (projecting || !collection.snapshot().committed) clearMaterialization();
        } else {
          // A render callback can dispose the actual Root synchronously. Only
          // physical resources owned by this host remain legal to clean here.
          clearMaterialization();
        }
        for (const node of created) if (![...views.values()].includes(node)) node.remove();
      };
      try {
        for (const key of request.keys) {
          const existing = views.get(key),
            node = existing ?? renderItem(key);
          if (!(node instanceof content.ownerDocument.defaultView!.HTMLElement))
            throw new Error('Materializer must return a Web element');
          if (staged.includes(node) || (!existing && [...views.values()].includes(node)))
            throw new Error('Distinct logical keys need distinct views');
          if (!existing) created.add(node);
          staged.push(node);
          if (!isCurrent(request)) {
            abort();
            return;
          }
        }
        if (!isCurrent(request)) {
          abort();
          return;
        }
        projecting = true;
        for (const [key, node] of views) {
          if (!wanted.has(key)) {
            observer?.unobserve(node);
            node.remove();
            views.delete(key);
          }
        }
        let cursor: ChildNode | null = leading.nextSibling;
        for (let index = 0; index < request.keys.length; index++) {
          if (!isCurrent(request)) {
            abort();
            return;
          }
          const key = request.keys[index]!,
            node = staged[index]!;
          views.set(key, node);
          node.setAttribute('role', 'listitem');
          node.setAttribute('aria-posinset', String(request.start + index + 1));
          node.setAttribute('aria-setsize', String(keys.length));
          if (!isCurrent(request)) {
            abort();
            return;
          }
          if (node === cursor) cursor = node.nextSibling;
          else content.insertBefore(node, cursor ?? trailing);
          if (!isCurrent(request)) {
            abort();
            return;
          }
          if (created.has(node)) observer?.observe(node);
          if (!isCurrent(request)) {
            abort();
            return;
          }
          const height = node.getBoundingClientRect().height;
          if (!isCurrent(request)) {
            abort();
            return;
          }
          if (height > 0 && Number.isFinite(height)) {
            if (height !== (measurements.get(key) ?? estimate)) measurementsChanged = true;
            if (!measuredThisTurn.has(key)) discoveredMeasurement = true;
            measuredThisTurn.add(key);
            measurements.set(key, height);
          }
        }
        const measured = geometry().offsets;
        leading.style.height = `${measured[request.start] ?? 0}px`;
        trailing.style.height = `${Math.max(0, (measured.at(-1) ?? 0) - (measured[request.end] ?? 0))}px`;
        if (!collection.commit(request, request.keys)) abort();
        // Re-evaluate the range after measurement, including newly revealed rows.
        // Stop repeated known-key layout oscillations instead of starving the host
        // with an endless microtask chain. A later host signal can retry them.
        else if (measurementsChanged && discoveredMeasurement) queueRefresh();
      } catch (error) {
        abort();
        throw error;
      }
    } finally {
      refreshing = false;
    }
  };
  const retire = () => {
    if (disposed) return;
    disposed = true;
    epoch++;
    unsubscribe();
    observer?.disconnect();
    viewport.removeEventListener('scroll', refresh);
    clearMaterialization();
    measurements.clear();
    measuredThisTurn.clear();
    leading.remove();
    trailing.remove();
  };
  const lease = collection.acquireMaterializer(retire);
  try {
    leading.setAttribute('aria-hidden', 'true');
    trailing.setAttribute('aria-hidden', 'true');
    content.append(leading, trailing);
    observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (!disposed) refresh();
          });
    // Host construction/observation may synchronously retire this owner. Do not
    // install subscriptions after that retirement, even during initial attach.
    if (disposed) observer?.disconnect();
    else observer?.observe(viewport);
    if (!disposed) {
      viewport.addEventListener('scroll', refresh, { passive: true });
      unsubscribe = collection.subscribe(() => {
        if (disposed || !lease.isCurrent()) return;
        epoch++;
        measuredThisTurn.clear();
        // setItems/configure/invalidate have revoked the old model commitment.
        // Revoke its physical views even if the next proposal is unavailable.
        if (!collection.snapshot().committed) clearMaterialization();
        const set = new Set(collection.snapshot().keys);
        for (const key of measurements.keys()) if (!set.has(key)) measurements.delete(key);
        refresh();
      });
      if (disposed) unsubscribe();
      else refresh();
    }
  } catch (error) {
    if (!disposed) lease.release();
    throw error;
  }
  return {
    refresh,
    ensureVisible(key, align = 'nearest') {
      if (disposed || !lease.isCurrent()) return false;
      const currentEpoch = epoch;
      const { keys, offsets } = geometry(),
        index = keys.indexOf(key);
      if (index < 0) return false;
      const start = offsets[index]!,
        end = offsets[index + 1]!,
        height = viewport.clientHeight;
      let target: number | undefined;
      if (align === 'start') target = start;
      else if (align === 'end') target = end - height;
      else if (align === 'center') target = (start + end - height) / 2;
      else if (start < viewport.scrollTop) target = start;
      else if (end > viewport.scrollTop + height) target = end - height;
      // Owner snapshots and host measurements can synchronously replace the
      // collection generation or revoke this physical materializer.
      if (disposed || epoch !== currentEpoch || !lease.isCurrent()) return false;
      if (target !== undefined) viewport.scrollTop = target;
      refresh();
      if (disposed || !lease.isCurrent()) return false;
      return collection.snapshot().materializedKeys.includes(key);
    },
    dispose() {
      // A Root expose wraps the lease in its callback scope. Retirement may
      // precede this host cleanup, so do not re-enter a terminally disposed Root.
      if (!disposed) lease.release();
    },
  };
}
