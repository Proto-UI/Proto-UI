import type { FocusRequestOptions } from '@proto.ui/core';

export interface FocusTargetRoute {
  readonly surface: HTMLElement | null;
  subscribe(change: () => void, signal: AbortSignal): void;
}

/**
 * A browser may show the keyboard focus ring for a scripted focus, even during
 * a pointer press. A request that a pointer caused therefore says so.
 */
export function nativeFocusOptions(
  options?: FocusRequestOptions
): (FocusOptions & { focusVisible?: boolean }) | undefined {
  const pointer = options?.reason === 'pointer';
  if (!pointer && typeof options?.preventScroll !== 'boolean') return undefined;
  return {
    ...(typeof options?.preventScroll === 'boolean' && { preventScroll: options.preventScroll }),
    ...(pointer && { focusVisible: false }),
  };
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
  target.focus(nativeFocusOptions(options));
  return target.matches(':focus');
}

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
      route?: FocusTargetRoute
    ) {
      let listeners: AbortController | undefined;
      let observed: HTMLElement | null = null;
      let focused = false;
      let visible = false;
      const clear = () => {
        if (focused) {
          focused = false;
          publish(false, false);
        }
      };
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
          const Observer = next.ownerDocument?.defaultView?.MutationObserver ?? MutationObserver;
          const attributes = new Observer(() => {
            // A target that becomes disabled gives up the focus of the host, not only its fact.
            if (focused && eligible?.() === false) next.blur();
            sample();
          });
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
          observe = enabled = undefined;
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
    blurSelf(): void {
      if (!target) return;
      target.blur();
      observe?.();
    },
  };
}

export {
  FocusEntryTarget,
  isWebNativelyFocusable,
  projectWebFocusable,
  resolveWebFocusEntryTarget,
} from './entry.ts';
export { createFocusRovingMember, createRegisteredFocusRovingProvider } from './roving.ts';
export type {
  RovingConfig,
  RovingEntry,
  RovingMemberStatus,
  RovingNavigation,
  RovingOrientation,
} from './roving.ts';
export { settleTouchPressFocus } from './touch-press-focus.ts';
