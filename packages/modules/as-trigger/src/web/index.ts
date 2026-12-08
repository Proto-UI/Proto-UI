export interface PressHandlers {
  readonly start?: readonly ((event: Event) => void)[];
  readonly end?: readonly ((event: Event) => void)[];
  readonly cancel?: readonly ((event: Event) => void)[];
  readonly commit?: readonly ((event: Event) => void)[];
}

export type PressBinder = (
  root: HTMLElement,
  signal: AbortSignal,
  handlers: PressHandlers,
  enabled?: () => boolean
) => void;

export class TriggerRoute {
  #parent?: TriggerRoute;
  #child?: TriggerRoute;
  #root: HTMLElement | null = null;
  #handlers: PressHandlers = {};
  #enabled?: () => boolean;
  #leaf = false;
  #changes = new Set<() => void>();

  constructor() {
    Object.freeze(this);
  }
  get surface(): HTMLElement | null {
    if (!this.#root) return null;
    return this.#leaf ? this.#root : (this.#child?.surface ?? null);
  }
  subscribe(change: () => void, signal: AbortSignal): void {
    if (signal.aborted) return;
    this.#changes.add(change);
    signal.addEventListener('abort', () => this.#changes.delete(change), { once: true });
    change();
  }
  #changed(): void {
    for (const refresh of this.#changes) refresh();
    if (this.#parent) this.#parent.#changed();
  }
  attach(
    root: HTMLElement,
    signal: AbortSignal,
    parent: TriggerRoute | undefined,
    leaf: boolean,
    handlers: PressHandlers,
    enabled?: () => boolean,
    bindPress?: PressBinder
  ): void {
    if (signal.aborted) return;
    if (parent && parent.#child && parent.#child !== this)
      throw new Error('A trigger group cannot branch into sibling triggers.');
    this.#root = root;
    this.#parent = parent;
    if (parent) parent.#child = this;
    this.#leaf = leaf;
    this.#handlers = handlers;
    this.#enabled = enabled;
    signal.addEventListener(
      'abort',
      () => {
        if (parent && parent.#child === this) parent.#child = undefined;
        this.#root = null;
        this.#parent = undefined;
        this.#handlers = {};
        this.#changed();
        if (parent) parent.#changed();
      },
      { once: true }
    );
    if (leaf && bindPress) {
      let gesture = false;
      const active = new Set<TriggerRoute>();
      const invoke = (route: TriggerRoute, phase: keyof PressHandlers, sample: Event) => {
        for (const handler of route.#handlers[phase] ?? []) {
          if (signal.aborted || !route.#root || route.surface !== root) break;
          try {
            handler(sample);
          } catch (error) {
            reportError(error);
          }
        }
      };
      const deliver = (phase: keyof PressHandlers) => (sample: Event) => {
        if (phase === 'start') {
          gesture = true;
          active.clear();
          for (
            let route: TriggerRoute | undefined = this;
            route && !signal.aborted;
            route = route.#parent
          ) {
            if (!route.#root || route.surface !== root || route.#enabled?.() === false) continue;
            active.add(route);
            invoke(route, 'start', sample);
          }
          return;
        }
        if (phase === 'end') {
          for (const route of [...active]) {
            if (signal.aborted) break;
            if (!route.#root || route.surface !== root) continue;
            invoke(route, 'end', sample);
          }
          return;
        }
        if (phase === 'cancel') {
          gesture = false;
          const participating = [...active];
          active.clear();
          for (const route of participating) {
            if (signal.aborted) break;
            if (!route.#root || route.surface !== root) continue;
            invoke(route, 'cancel', sample);
          }
          return;
        }
        if (gesture) {
          gesture = false;
          const participating = [...active];
          active.clear();
          for (const route of participating) {
            if (signal.aborted) break;
            if (!route.#root || route.surface !== root) continue;
            invoke(route, route.#enabled?.() === false ? 'cancel' : 'commit', sample);
          }
          return;
        }
        for (
          let route: TriggerRoute | undefined = this;
          route && !signal.aborted;
          route = route.#parent
        ) {
          if (!route.#root || route.surface !== root || route.#enabled?.() === false) continue;
          invoke(route, 'commit', sample);
        }
      };
      bindPress(
        root,
        signal,
        {
          start: [deliver('start')],
          end: [deliver('end')],
          cancel: [deliver('cancel')],
          commit: [deliver('commit')],
        },
        enabled
      );
    }
    this.#changed();
  }
}
