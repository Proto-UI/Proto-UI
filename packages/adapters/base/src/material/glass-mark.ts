// Apart from the layer itself: every page asks this, also one without any glass.
const layers = new WeakSet<Node>();

export const markGlassLayer = (canvas: Node): void => void layers.add(canvas);

/** A canvas that shows the glass of its parent. It is no content of the part, for nobody. */
export const isGlassLayer = (node: Node): boolean => layers.has(node);
