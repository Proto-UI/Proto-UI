import { runAllSteps, type AdapterWindowLeaf } from '@proto.ui/core/internal';
import type { ScrollSurfaceHost } from '@proto.ui/module-scroll';
import { ElementWindowRows, WindowCoordinator } from '@proto.ui/module-scroll/web';
import { ViewGeometry } from '@proto.ui/module-positioning/web';

export type WindowScrollBinding = Readonly<{
  host: ScrollSurfaceHost;
  target(): HTMLElement | null;
  ready(): boolean;
}>;
export type WindowRenderer = (key: string) => HTMLElement;
export type WindowOwnerInput = Readonly<{
  binding(): WindowScrollBinding | undefined;
  renderer(): WindowRenderer | undefined;
  subscribe(listener: () => void): () => void;
}>;

// Only the existing template commit may publish a physical track here. The row
// coordinator never inserts a track or acquires another scroll surface.
export function createWindowOwner(input: WindowOwnerInput) {
  let state: { track: HTMLElement; leaf: AdapterWindowLeaf } | undefined;
  let observed: WindowScrollBinding | undefined;
  let offBinding: (() => void) | undefined;
  let offHost: (() => void) | undefined;
  let queued = false;
  let active:
    | {
        life: AbortController;
        rows: ElementWindowRows;
        win: WindowCoordinator;
        geometry: ViewGeometry;
        binding: object;
        scroll: WindowScrollBinding;
        target: HTMLElement;
        track: HTMLElement;
        generation: number;
        owner: object;
        renderer?: WindowRenderer;
      }
    | undefined;
  const stop = () => {
    const old = active;
    active = undefined;
    if (old) runAllSteps([() => old.life.abort(), () => old.rows.clear()]);
  };
  function schedule() {
    if (!state || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      sync();
    });
  }
  function sync() {
    const current = state;
    if (!current) return;
    const scroll = input.binding();
    if (observed !== scroll) {
      offBinding?.();
      observed = scroll;
      offBinding = scroll?.host.availability?.subscribe(schedule);
    }
    const availability = scroll?.host.availability?.get();
    const target = scroll?.target();
    if (
      !scroll ||
      !scroll.ready() ||
      !target ||
      !current.leaf.current() ||
      availability?.kind !== 'available' ||
      current.track.parentNode !== target ||
      target.firstElementChild !== current.track ||
      !target.isConnected
    ) {
      stop();
      return;
    }
    if (
      !active ||
      active.binding !== availability.binding ||
      active.scroll !== scroll ||
      active.target !== target ||
      active.track !== current.track ||
      active.owner !== current.leaf.owner ||
      active.generation !== current.leaf.generation
    ) {
      stop();
      const life = new AbortController();
      const rows = new ElementWindowRows();
      const geometry = new ViewGeometry();
      const win = new WindowCoordinator();
      const created = {
        life,
        rows,
        geometry,
        win,
        binding: availability.binding,
        scroll,
        target,
        track: current.track,
        generation: current.leaf.generation,
        owner: current.leaf.owner,
      };
      active = created;
      geometry.attach(target, life.signal);
      win.attach(
        geometry,
        target,
        life.signal,
        current.leaf.axis,
        () => state!.leaf.inputs,
        schedule,
        (sample) => {
          if (live(created) && state) state.leaf.sample(sample);
        }
      );
    }
    const now = active;
    const renderer = input.renderer();
    if (now.renderer !== renderer) {
      now.rows.clear();
      now.win.retry();
      now.renderer = renderer;
    }
    const { keys, itemExtent, overscan, limit } = current.leaf.inputs;
    now.geometry.commitRender([keys, itemExtent, overscan, limit, renderer]);
    if (!live(now) || state !== current) return;
    const request = now.win.request;
    now.rows.render(current.track, now.win, renderer);
    if (live(now) && state === current) now.win.commitDOM(request, !!renderer);
  }
  function live(candidate: NonNullable<typeof active>) {
    const availability = candidate.scroll.host.availability?.get();
    return (
      active === candidate &&
      !candidate.life.signal.aborted &&
      state?.track === candidate.track &&
      state.leaf.current() &&
      state.leaf.generation === candidate.generation &&
      state.leaf.owner === candidate.owner &&
      input.binding() === candidate.scroll &&
      input.renderer() === candidate.renderer &&
      candidate.scroll.ready() &&
      candidate.scroll.target() === candidate.target &&
      candidate.target.isConnected &&
      candidate.track.parentNode === candidate.target &&
      candidate.target.firstElementChild === candidate.track &&
      availability?.kind === 'available' &&
      availability.binding === candidate.binding
    );
  }
  return {
    track(leaf: AdapterWindowLeaf) {
      const old = state;
      return old?.leaf.owner === leaf.owner && old.leaf.generation === leaf.generation
        ? old.track
        : undefined;
    },
    publish(track: HTMLElement, leaf: AdapterWindowLeaf) {
      if (
        !state ||
        state.track !== track ||
        state.leaf.generation !== leaf.generation ||
        state.leaf.owner !== leaf.owner
      )
        stop();
      state = { track, leaf };
      offHost ??= input.subscribe(schedule);
      schedule();
    },
    clear() {
      state = undefined;
      const releaseBinding = offBinding,
        releaseHost = offHost;
      offBinding = undefined;
      observed = undefined;
      offHost = undefined;
      runAllSteps([stop, () => releaseBinding?.(), () => releaseHost?.()]);
    },
  };
}
