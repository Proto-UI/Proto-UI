/** Native DOM content slot projection, including the opt-in overlay holder. */
export function bindContentSlot(el: HTMLElement, root: Element, s0: Text, s1: Text) {
  // The generated root can move between the owner and a portal. An opt-in overlay
  // holder is also a generated view boundary, never caller-provided slot content.
  const viewAnchor = () =>
    root.parentNode === el
      ? root
      : root.parentElement?.parentNode === el
        ? root.parentElement
        : null;
  const move = () => {
    const p = s1.parentNode,
      first = s0.nextSibling;
    const anchor = viewAnchor();
    let before = anchor !== null;
    if (p)
      for (let n = el.firstChild, nx: ChildNode | null; n; n = nx) {
        nx = n.nextSibling;
        n === anchor
          ? (before = false)
          : p.insertBefore(n, before && first?.parentNode === p ? first : s1);
      }
  };
  const Observer = el.ownerDocument?.defaultView?.MutationObserver ?? MutationObserver;
  const obs = new Observer(move);
  obs.observe(el, { childList: true });
  move();
  return () => {
    obs.disconnect();
    if (s0.parentNode === s1.parentNode)
      while (s0.nextSibling && s0.nextSibling !== s1) el.insertBefore(s0.nextSibling, viewAnchor());
  };
}
