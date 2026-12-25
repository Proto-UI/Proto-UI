const settledPresses = new WeakSet<Event>();

function deepActiveElement(doc: Document): Element | null {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/**
 * A touch press confirms at `pointerup` (C-EVENT-TYPE-0002-J), before the browser sends the
 * emulated `mousedown` that would focus the pressed element. Two things go wrong without help:
 * whoever opens a Focus Scope finds no previous owner to return to, and the late mouse events
 * land on whatever opened under the finger, which takes the focus away again.
 *
 * So the focus moves here, as the browser would move it, just before the confirmation. The
 * emulated mouse events may then no longer undo a focus change made by the press, nor reach an
 * element that was not pressed. A `pointerdown` that was prevented asked for no focus change,
 * and the browser sends no mouse events after it.
 */
export function settleTouchPressFocus(press: PointerEvent, root: HTMLElement): void {
  if (press.pointerType !== 'touch' || settledPresses.has(press)) return;
  settledPresses.add(press);
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  if (!view) return;

  const path = press.composedPath();
  for (const node of path) {
    if (typeof (node as HTMLElement).focus !== 'function' || node === view) continue;
    (node as HTMLElement).focus({ preventScroll: true });
    if (deepActiveElement(doc) === node) break;
  }
  const settled = deepActiveElement(doc);

  const isPressed = (event: Event) => {
    const reached = event.composedPath();
    return reached.includes(root) || (path[0] !== undefined && reached.includes(path[0]));
  };
  const stop = () => {
    view.removeEventListener('pointerdown', stop, true);
    view.removeEventListener('mousedown', onMouseDown, true);
    view.removeEventListener('click', onClick, true);
  };
  const onMouseDown = (event: Event) => {
    if (deepActiveElement(doc) !== settled || !isPressed(event)) event.preventDefault();
  };
  const onClick = (event: Event) => {
    // A programmatic click, and the click a Prototype exposes, do not end this touch.
    if (!((event as MouseEvent).detail > 0)) return;
    stop();
    if (isPressed(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  view.addEventListener('pointerdown', stop, true);
  view.addEventListener('mousedown', onMouseDown, true);
  view.addEventListener('click', onClick, true);
}
