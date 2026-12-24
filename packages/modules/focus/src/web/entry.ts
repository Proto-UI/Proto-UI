import type { FocusEntryFallback, FocusEntryStrategy } from '@proto.ui/core';

/**
 * Native focus candidate policy. Reads only current DOM facts;
 * neither samples style nor invokes a supplied callback.
 */
export function isWebNativelyFocusable(el: HTMLElement): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === 'button' || tag === 'select' || tag === 'textarea' || tag === 'iframe') {
    return true;
  }
  if (tag === 'input') return (el as HTMLInputElement).type !== 'hidden';
  if (tag === 'a') return el.hasAttribute('href');
  if (tag === 'area') {
    const map = el.closest('map');
    if (!el.hasAttribute('href') || !map?.name || !el.isConnected) return false;
    for (const image of el.ownerDocument.querySelectorAll('img[usemap]')) {
      if (
        image.getAttribute('usemap') === `#${map.name}` &&
        !image.closest('[hidden],[inert],[aria-hidden="true"]')
      )
        return true;
    }
    return false;
  }
  if (tag === 'audio' || tag === 'video') return el.hasAttribute('controls');
  if (tag === 'summary') {
    const parent = el.parentElement;
    if (parent?.tagName.toLowerCase() !== 'details') return false;
    for (const child of parent.children) {
      if (child.tagName.toLowerCase() === 'summary') return child === el;
    }
  }
  return false;
}

export function projectWebFocusable(
  target: HTMLElement,
  enabled: boolean,
  options?: { programmatic?: boolean }
): void {
  const tabIndex = enabled
    ? '0'
    : options?.programmatic || isWebNativelyFocusable(target)
      ? '-1'
      : null;
  // Repeated policy projection must not emit another DOM mutation or author
  // reaction. Read the current value so a later host write is still repaired.
  if (target.getAttribute('tabindex') === tabIndex) return;
  if (tabIndex === null) target.removeAttribute('tabindex');
  else target.setAttribute('tabindex', tabIndex);
}

export function resolveWebFocusEntryTarget(
  container: HTMLElement,
  config: { strategy: FocusEntryStrategy; fallback: FocusEntryFallback },
  isNativelyFocusable: (target: HTMLElement) => boolean
): HTMLElement | null {
  if (config.strategy === 'descendant-first') {
    const descendant = findFirstTabbableDescendant(container, isNativelyFocusable);
    if (descendant) return descendant;
  }

  if (config.fallback === 'self') return container;
  return null;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]',
  '[tabindex]',
].join(',');

function findFirstTabbableDescendant(
  container: HTMLElement,
  isNativelyFocusable: (target: HTMLElement) => boolean
): HTMLElement | null {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return (
    candidates.find((candidate) =>
      isTabbableDescendant(container, candidate, isNativelyFocusable)
    ) ?? null
  );
}

function isTabbableDescendant(
  container: HTMLElement,
  el: HTMLElement,
  isNativelyFocusable: (target: HTMLElement) => boolean
): boolean {
  if (el === container) return false;
  if (!container.contains(el)) return false;
  if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  if (el.hasAttribute('disabled') || el.matches(':disabled')) return false;
  // tabindex cannot make a hidden input or an unassociated image-map area usable.
  if (el.tagName.toLowerCase() === 'input' && (el as HTMLInputElement).type === 'hidden')
    return false;
  if (el.tagName.toLowerCase() === 'area' && !isNativelyFocusable(el)) return false;
  const ariaDisabled = el.getAttribute('aria-disabled');
  if (ariaDisabled === 'true') return false;
  const tabIndexAttr = el.getAttribute('tabindex');
  if (tabIndexAttr !== null) {
    const parsed = Number.parseInt(tabIndexAttr, 10);
    if (!Number.isNaN(parsed)) return parsed >= 0;
  }
  return isNativelyFocusable(el) || el.isContentEditable;
}

/** Attributes that decide whether an element inside the region can take sequential focus. */
const ENTRY_ATTRIBUTES = [
  'tabindex',
  'disabled',
  'aria-disabled',
  'hidden',
  'aria-hidden',
  'inert',
  'href',
  'type',
  'controls',
  'contenteditable',
];

/** Keeps a region reachable by keyboard: it joins the tab order itself only while nothing
 * inside it can, and leaves again once something can. */
export class FocusEntryTarget {
  #root: HTMLElement | undefined;
  #disabled = false;

  constructor(
    readonly strategy: FocusEntryStrategy = 'self',
    readonly fallback: FocusEntryFallback = 'self'
  ) {}

  attach(root: HTMLElement, signal: AbortSignal): void {
    if (signal.aborted) return;
    this.#root = root;
    // The root can be the caller's own element, so it gets back the tab stop it had.
    const own = root.getAttribute('tabindex');
    const update = () => this.#update();
    if (this.strategy === 'descendant-first' && this.fallback === 'self') {
      const Observer = root.ownerDocument.defaultView?.MutationObserver ?? MutationObserver;
      const observer = new Observer(update);
      observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ENTRY_ATTRIBUTES,
      });
      signal.addEventListener('abort', () => observer.disconnect(), { once: true });
      // Removing tabindex from the focused region would drop focus to the document.
      root.addEventListener('blur', update, { signal });
    }
    signal.addEventListener(
      'abort',
      () => {
        if (this.#root === root) this.#root = undefined;
        if (own === null) root.removeAttribute('tabindex');
        else root.setAttribute('tabindex', own);
      },
      { once: true }
    );
    update();
  }

  sync(disabled: boolean): void {
    if (this.#disabled === disabled) return;
    this.#disabled = disabled;
    this.#update();
  }

  #update(): void {
    const root = this.#root;
    if (!root) return;
    const enabled =
      !this.#disabled &&
      (root.matches(':focus') ||
        resolveWebFocusEntryTarget(root, this, isWebNativelyFocusable) === root);
    projectWebFocusable(root, enabled);
  }
}
