import type {
  MoveGestureHost,
  ScrollAxis,
  ScrollProjectionPreference,
  ScrollSurfaceConfig,
  ScrollSurfaceRequestOutcome,
  ScrollSurfaceSnapshot,
} from '@proto.ui/core';
import type { PartDomain, PartParticipant } from '@proto.ui/module-anatomy/web';
import { resolveScrollProjection } from '../projection';
import type { ScrollSurfaceHostLease } from '../caps';
import { createWebScrollSurfaceHost } from './create-web-scroll-host';

type Followed = readonly [axis: string, preserveAnchor: boolean];

/** A surface with one axis, for as long as its component lives. */
export class ScrollSurface {
  #view?: {
    root: HTMLElement;
    lease: ScrollSurfaceHostLease;
    now: Followed;
    follow(next: Followed): void;
  };
  #read: () => Followed;
  #follows: boolean;
  #projection: ScrollProjectionPreference;
  #waiting?: { axis: string; position: number; behavior: 'smooth' | 'instant' };
  #waitingPause = false;
  #retired = false;

  /** `read` says what the component wants now. `follows` keeps the surface at its end. */
  constructor(
    read: () => Followed,
    follows = false,
    projection: ScrollProjectionPreference = 'system'
  ) {
    this.#projection = projection;
    this.#read = read;
    this.#follows = follows;
  }

  attach(
    root: HTMLElement,
    signal: AbortSignal,
    onFacts: (facts: ScrollSurfaceSnapshot) => void = () => {}
  ) {
    if (signal.aborted) return;
    this.#retired = false;
    const host = createWebScrollSurfaceHost(root, {});
    const connect = ([axis, preserveAnchor]: Followed) => {
      const axes = axis as ScrollAxis;
      const config: ScrollSurfaceConfig = {
        axes,
        projection: this.#projection,
        endFollow: this.#follows ? { mode: 'while-at-end', axis: axes } : { mode: 'off' },
        anchor: preserveAnchor ? { mode: 'preserve-visible', axis: axes } : { mode: 'off' },
      };
      return {
        config,
        projection: resolveScrollProjection(config, host.support, host.preference),
        onFacts,
      };
    };
    const now = this.#read();
    const lease = host.attach(connect(now));
    if (signal.aborted) return lease.dispose();
    const view = {
      root,
      lease,
      now,
      follow: (next: Followed) => {
        view.now = next;
        lease.update(connect(next));
      },
    };
    this.#view = view;
    signal.addEventListener(
      'abort',
      () => {
        if (this.#view === view) {
          this.#view = this.#waiting = undefined;
          this.#waitingPause = false;
          this.#retired = true;
        }
        lease.dispose();
      },
      { once: true }
    );
    const waiting = this.#waiting,
      pause = this.#waitingPause;
    this.#waiting = undefined;
    this.#waitingPause = false;
    if (waiting?.axis === now[0]) this.#go(waiting);
    if (pause) lease.pauseFollowing?.();
  }

  /** Follows what the component says now. */
  sync() {
    const view = this.#view;
    if (!view) return;
    const next = this.#read();
    if (next[0] !== view.now[0] || next[1] !== view.now[1]) view.follow(next);
  }

  moveTo(position: number, smooth: boolean) {
    if (this.#retired) return;
    const [axis] = this.#read();
    const move = { axis, position, behavior: smooth ? ('smooth' as const) : ('instant' as const) };
    if (!this.#view) this.#waiting = move;
    else {
      this.sync();
      this.#go(move);
    }
  }

  /** Reveal a current descendant of this exact logical surface, never a raw
   * host target. Unlike a position move, a reveal never waits for attachment. */
  reveal<Roles, K extends keyof Roles>(
    owner: PartParticipant<Roles, K>,
    part: unknown
  ): ScrollSurfaceRequestOutcome {
    const view = this.#view;
    if (!view || this.#retired) return { kind: 'rejected', reason: 'not-mounted' };
    const rejected = { kind: 'rejected', reason: 'unavailable' } as const;
    const currentView = () =>
      this.#view === view && this.#read()[0] === 'vertical' && this.#view === view;
    if (!currentView()) return rejected;
    const member = owner.resolveOwnedTarget(part, view.root);
    if (!member) return rejected;
    const current = () => currentView() && member.current() && currentView();
    if (!current()) return rejected;
    this.sync();
    if (!current()) return rejected;
    return view.lease.reveal?.(member.target, 'vertical', current) && current()
      ? { kind: 'dispatched' }
      : rejected;
  }

  /** Before the surface is there it is about to go to its end, unless something else waits. */
  toEnd() {
    this.#waiting = undefined;
    this.#waitingPause = false;
    const [axis] = this.#read();
    this.#view?.lease.request({ kind: 'to-end', axis: axis as ScrollAxis });
  }

  pauseFollowing() {
    if (this.#view) this.#view.lease.pauseFollowing?.();
    else this.#waitingPause = !this.#retired;
  }

  #go({ axis, ...move }: { axis: string; position: number; behavior: 'smooth' | 'instant' }) {
    this.#view!.lease.request({ kind: 'to', axis: axis as ScrollAxis, ...move });
  }
}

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
