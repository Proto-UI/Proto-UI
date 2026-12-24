/** Read only this host's committed paint: its own background, never a child or a pseudo-element.
 * Keep this function self-contained so Playwright serializes it into the page. */
export function observeOwnedMaterialPaint(element: Element) {
  const host = element as HTMLElement;
  const css = host.ownerDocument.defaultView!.getComputedStyle(host);
  const rect = host.getBoundingClientRect();
  const image = css.backgroundImage;
  return {
    image,
    committed: image.includes('data:image/png;base64,'),
    hostGeometry: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    quality: host.dataset.materialQuality,
    source: host.dataset.materialSource,
    blur: css.backdropFilter,
    canvas: host.querySelectorAll('canvas').length,
  };
}
