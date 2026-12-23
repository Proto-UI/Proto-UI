export function dispatchPointer(el, type, extra = {}) {
  const window = el.ownerDocument.defaultView;
  const Ctor = window.PointerEvent ?? window.MouseEvent;
  el.dispatchEvent(
    new Ctor(type, {
      bubbles: type !== 'pointerenter' && type !== 'pointerleave',
      cancelable: true,
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientX: 1,
      clientY: 1,
      ...extra,
    })
  );
}

export function dispatchPressCommit(el) {
  dispatchPointer(el, 'pointerdown');
  dispatchPointer(el, 'pointerup');
  el.dispatchEvent(
    new el.ownerDocument.defaultView.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail: 1,
      clientX: 1,
      clientY: 1,
      button: 0,
    })
  );
}
