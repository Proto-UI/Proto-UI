import type {
  MoveGestureHost,
  ScrollProjectionPreference,
  ScrollSurfaceConfig,
  ScrollSurfaceSnapshot,
} from '@proto.ui/core';
import type { PartDomain } from '@proto.ui/module-anatomy/web';
import { resolveScrollProjection } from '../projection';
import { createWebScrollSurfaceHost } from './create-web-scroll-host';

export function bindScrollSurface(
  root: HTMLElement,
  signal: AbortSignal,
  projection: ScrollProjectionPreference,
  moveGestureHost: MoveGestureHost,
  onFacts: (facts: ScrollSurfaceSnapshot) => void
) {
  const config: ScrollSurfaceConfig = { axes: 'both', projection, endFollow: { mode: 'off' } };
  const host = createWebScrollSurfaceHost(root, { moveGestureHost });
  const connection = {
    config,
    projection: resolveScrollProjection(config, host.support, host.preference),
    onFacts,
  };
  const lease = signal.aborted ? undefined : host.attach(connection);
  if (signal.aborted) lease?.dispose();
  else signal.addEventListener('abort', () => lease?.dispose(), { once: true });

  return function connect<R>(
    domain: PartDomain<R>,
    scopeKey: unknown,
    scrollbarRole: keyof R,
    thumbRole: keyof R,
    orientationExpose: string
  ) {
    if (!lease || signal.aborted || !domain.provides(scopeKey)) return () => {};
    let live = true;
    const members = new Set<AbortSignal>();
    const unwatch = () => {
      for (const member of members) member.removeEventListener('abort', refresh);
      members.clear();
    };
    const refresh = () => {
      if (!live || signal.aborted) return;
      unwatch();
      const thumbs = domain.surfaceEntriesOf(thumbRole);
      const controls = domain.surfaceEntriesOf(scrollbarRole).flatMap((track) => {
        const { read, surface: trackTarget } = track;
        const thumb = thumbs.find(
          ({ surface }) => trackTarget !== surface && trackTarget.contains(surface)
        );
        if (!thumb) return [];
        members.add(track.signal).add(thumb.signal);
        return [
          {
            trackTarget,
            thumbTarget: thumb.surface,
            getAxis: () => {
              const orientation = (read() as Record<string, () => unknown>)[orientationExpose];
              return orientation?.() === 'horizontal'
                ? ('horizontal' as const)
                : ('vertical' as const);
            },
          },
        ];
      });
      if (!live || signal.aborted) return;
      for (const member of members) member.addEventListener('abort', refresh);
      lease.update({ ...connection, composedChrome: { scope: domain, controls } });
    };
    const offTrack = domain.subscribe(scrollbarRole, refresh);
    const offThumb = domain.subscribe(thumbRole, refresh);
    const disconnect = () => {
      if (!live) return;
      live = false;
      unwatch();
      signal.removeEventListener('abort', disconnect);
      offTrack();
      offThumb();
      if (!signal.aborted) lease.update(connection);
    };
    signal.addEventListener('abort', disconnect, { once: true });
    try {
      refresh();
    } catch (error) {
      disconnect();
      throw error;
    }
    return disconnect;
  };
}
