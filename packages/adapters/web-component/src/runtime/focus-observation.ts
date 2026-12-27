import { deepestActiveElement } from '../focus-scope-targets';

/** Retain physical focus missed while a WC owner is constructing its event ingress. */
export function observeWebComponentPendingFocus(args: {
  host: HTMLElement;
  getTarget(): HTMLElement | null;
  isObserving(): boolean;
  isReady(): boolean;
  report(target: HTMLElement): void;
}) {
  let pending: HTMLElement | null = null;
  const observe = (event: Event) => {
    const target = args.getTarget();
    if (!target || (event.composedPath()[0] ?? event.target) !== target) return;
    pending = event.type === 'focus' && !args.isObserving() ? target : null;
  };
  // Capture before marker publication: a composed parent's accepted programmatic
  // request may focus this carrier before the new owner's router even exists.
  args.host.addEventListener('focus', observe, true);
  args.host.addEventListener('blur', observe, true);
  return {
    sample() {
      if (!args.isReady()) return;
      const target = pending;
      pending = null;
      // Read the actual deepest native target, not a retargeted shadow host or
      // the requesting owner's logical fact. A stale observation grants nothing.
      if (
        target &&
        target === args.getTarget() &&
        target.isConnected &&
        deepestActiveElement(target.ownerDocument) === target
      )
        args.report(target);
    },
    dispose() {
      pending = null;
      args.host.removeEventListener('focus', observe, true);
      args.host.removeEventListener('blur', observe, true);
    },
  };
}
