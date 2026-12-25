type Release = () => void;

export const KEYBOARD_PRESS_OWNER = Symbol.for('@proto.ui/router/keyboard-press-owner');

const windowKeyboardResetUses = new WeakMap<Window, number>();
const resetRoots = new WeakMap<EventListenerOrEventListenerObject, HTMLElement>();

const KEYBOARD_FOCUS = Symbol.for('@proto.ui/router/keyboard-focus');
type KeyboardFacts = Event & {
  [KEYBOARD_PRESS_OWNER]?: object;
  [KEYBOARD_FOCUS]?: Element | null;
};

/** Runs at capture, before any part acts on the key. */
export function clearKeyboardPressOwner(native: Event): void {
  delete (native as KeyboardFacts)[KEYBOARD_PRESS_OWNER];
  const target = native.target as Node | Window | null;
  const doc = target && ('document' in target ? target.document : target.ownerDocument);
  (native as KeyboardFacts)[KEYBOARD_FOCUS] = doc?.activeElement;
}

/**
 * The element a key belongs to: the one that had focus when it went down. A part that acts on the
 * key may move focus, and the next part must not take the same key for its own.
 */
export function focusOfKeyboardEvent(native: Event, doc: Document): Element | null {
  const focus = (native as KeyboardFacts)[KEYBOARD_FOCUS];
  return focus === undefined ? doc.activeElement : focus;
}

export function markBridgedKeyboardReset(reset: EventListener, root: HTMLElement): void {
  resetRoots.set(reset, root);
}

export function retainBridgedKeyboardReset(
  target: EventTarget,
  listener: EventListenerOrEventListenerObject
): Release | undefined {
  const root = resetRoots.get(listener);
  return root ? retainNativeKeyboardReset(target, root) : undefined;
}

export function retainNativeKeyboardReset(
  target: EventTarget,
  root: HTMLElement
): Release | undefined {
  const view = root.ownerDocument.defaultView;
  if (
    !view ||
    target !== view ||
    view.addEventListener !== view.EventTarget.prototype.addEventListener ||
    view.removeEventListener !== view.EventTarget.prototype.removeEventListener
  )
    return undefined;

  const uses = windowKeyboardResetUses.get(view) ?? 0;
  if (uses === 0) view.addEventListener('keydown', clearKeyboardPressOwner, true);
  windowKeyboardResetUses.set(view, uses + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = windowKeyboardResetUses.get(view) ?? 0;
    if (current > 1) {
      windowKeyboardResetUses.set(view, current - 1);
    } else if (current === 1) {
      windowKeyboardResetUses.delete(view);
      view.removeEventListener('keydown', clearKeyboardPressOwner, true);
    }
  };
}
