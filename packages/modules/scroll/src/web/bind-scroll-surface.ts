import type { MoveGestureHost, ScrollProjectionPreference, ScrollSurfaceConfig, ScrollSurfaceSnapshot } from '@proto.ui/core';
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
  const connection = { config, projection: resolveScrollProjection(config, host.support, host.preference), onFacts };
  const lease = signal.aborted ? undefined : host.attach(connection);
  if (signal.aborted) lease?.dispose();
  else signal.addEventListener('abort', () => lease?.dispose(), { once: true });

  return function connect<R>(domain: PartDomain<R>, scope: unknown, scrollbarRole: keyof R, thumbRole: keyof R, orientationExpose: string) {
    if (!lease || signal.aborted || scope == null) return () => {};
    let live = true;
    const refresh = () => {
      if (!live || signal.aborted) return;
      const thumbs = domain.surfaceEntriesOf(thumbRole);
      const controls = domain.surfaceEntriesOf(scrollbarRole).flatMap(({read, surface: trackTarget}) => {
        const thumb = thumbs.find(({surface}) => trackTarget !== surface && trackTarget.contains(surface));
        if (!thumb) return [];
        return [{trackTarget, thumbTarget: thumb.surface, getAxis: () => {
          const orientation = (read() as Record<string, () => unknown>)[orientationExpose];
          return orientation?.() === 'horizontal' ? 'horizontal' as const : 'vertical' as const;
        }}];
      });
      if (live && !signal.aborted) lease.update({...connection, composedChrome: {scope, controls}});
    };
    const offTrack = domain.subscribe(scrollbarRole, refresh);
    const offThumb = domain.subscribe(thumbRole, refresh);
    const disconnect = () => {
      if (!live) return;
      live = false;
      offTrack();
      offThumb();
      if (!signal.aborted) lease.update(connection);
    };
    try { refresh(); } catch (error) { disconnect(); throw error; }
    return disconnect;
  };
}
