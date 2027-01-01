/**
 * The anchor's own paint translation, not an ancestor's. `transform` matrices
 * do not include the independent CSS `translate` property, which still shifts
 * `getBoundingClientRect` and would otherwise move the popper basis.
 */
export function ownAnchorTranslation(anchor: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  const view = anchor.ownerDocument?.defaultView;
  const readStyle =
    view?.getComputedStyle ?? (typeof getComputedStyle === 'function' ? getComputedStyle : null);
  if (typeof readStyle !== 'function') return { x, y };
  const style = readStyle(anchor);
  const transform = style.transform;
  const Matrix =
    view?.DOMMatrixReadOnly ??
    (typeof DOMMatrixReadOnly !== 'undefined' ? DOMMatrixReadOnly : undefined);
  if (transform && transform !== 'none' && Matrix) {
    const matrix = new Matrix(transform);
    x += matrix.m41;
    y += matrix.m42;
  }
  const translate = style.translate;
  if (translate && translate !== 'none') {
    const [tx, ty] = translate.trim().split(/\s+/);
    x += cssLengthToPx(tx, rectBasis(anchor, 'x'));
    y += cssLengthToPx(ty ?? '0px', rectBasis(anchor, 'y'));
  }
  return { x, y };
}

function rectBasis(anchor: HTMLElement, axis: 'x' | 'y'): number {
  const rect = anchor.getBoundingClientRect();
  return axis === 'x' ? rect.width : rect.height;
}

function cssLengthToPx(value: string | undefined, basis: number): number {
  const text = value?.trim();
  if (!text || text === 'none') return 0;
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? (text.endsWith('%') ? (n / 100) * basis : n) : 0;
}
