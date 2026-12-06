import type { FocusRequestOptions } from '@proto.ui/core';
import { bindPress } from './elements.ts';
export { mergeTwTokensV0, type FocusRequestOptions } from '@proto.ui/core';

type PressHandlers = Parameters<typeof bindPress>[2];

/** 只有编译期确认的直接 Trigger 子组件才收到父路由。原生手势始终由当前表面识别一次。 */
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
    enabled?: () => boolean
  ): void {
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
    if (leaf) {
      const deliver = (phase: keyof PressHandlers) => (sample: Event) => {
        for (
          let route: TriggerRoute | undefined = this;
          route && !signal.aborted;
          route = route.#parent
        ) {
          if (!route.#root || route.surface !== root) continue;
          if ((phase === 'start' || phase === 'commit') && route.#enabled?.() === false) continue;
          for (const handler of route.#handlers[phase] ?? []) {
            if (signal.aborted || !route.#root || route.surface !== root) break;
            try {
              handler(sample);
            } catch (error) {
              reportError(error);
            }
          }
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

export function focusElement(
  target: HTMLElement | null | undefined,
  options?: FocusRequestOptions
): boolean {
  if (
    !target?.isConnected ||
    target.matches(':disabled,[aria-disabled="true"]') ||
    target.closest('[inert]')
  )
    return false;
  target.focus({ preventScroll: options?.preventScroll });
  return target.matches(':focus');
}
/** 请求只操作当前宿主表面。两个事实从原生焦点事件一起发布。 */
export function createFocusTarget() {
  let target: HTMLElement | null = null;
  let observe: (() => void) | undefined;
  let enabled: (() => boolean) | undefined;
  return {
    attach(
      root: HTMLElement,
      signal: AbortSignal,
      publish: (focused: boolean, visible: boolean) => void,
      eligible?: () => boolean,
      route?: TriggerRoute
    ) {
      let listeners: AbortController | undefined;
      let observed: HTMLElement | null = null;
      let focused = false;
      const clear = () => {
        if (focused) {
          focused = false;
          publish(false, false);
        }
      };
      let visible = false;
      const sample = () => {
        if (
          signal.aborted ||
          !observed?.matches(':focus') ||
          eligible?.() === false ||
          observed.matches(':disabled,[aria-disabled="true"]')
        ) {
          clear();
          return;
        }
        const next = observed.matches(':focus-visible');
        if (focused && visible === next) return;
        focused = true;
        visible = next;
        publish(true, next);
      };
      const refresh = () => {
        target = signal.aborted ? null : route ? route.surface : root;
        const next = target === root ? target : null;
        if (observed === next) return;
        listeners?.abort();
        clear();
        observed = next;
        if (next) {
          listeners = new AbortController();
          for (const event of ['focus', 'keydown', 'pointerdown'])
            next.addEventListener(event, sample, { signal: listeners.signal });
          next.addEventListener('blur', clear, { signal: listeners.signal });
          const attributes = new MutationObserver(sample);
          attributes.observe(next, {
            attributes: true,
            attributeFilter: ['disabled', 'aria-disabled', 'tabindex'],
          });
          listeners.signal.addEventListener('abort', () => attributes.disconnect(), { once: true });
          sample();
        }
      };
      observe = sample;
      enabled = eligible;
      signal.addEventListener(
        'abort',
        () => {
          refresh();
          observe = undefined;
          enabled = undefined;
        },
        { once: true }
      );
      if (route) route.subscribe(refresh, signal);
      else refresh();
    },
    focusSelf(options?: FocusRequestOptions): void {
      if (enabled?.() === false || !focusElement(target, options)) return;
      observe?.();
    },
  };
}
