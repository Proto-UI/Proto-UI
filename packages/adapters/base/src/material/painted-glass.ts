/** The glass that a part shows now: its picture without its shadow, or its mean colour until that is decoded. */
export type PaintedGlass = Readonly<{
  /** Another number for every picture. */
  id: number;
  image: HTMLImageElement | HTMLCanvasElement | null;
  color: string;
}>;

const painted = new WeakMap<Element, PaintedGlass>();
const readers = new Set<(changed: Element) => void>();
let pictures = 0;

export const readPaintedGlass = (part: Element) => painted.get(part) ?? null;

/** Says what a part shows, so that glass over it can refract it. Without a picture it shows no glass. */
export function setPaintedGlass(part: Element, glass: Omit<PaintedGlass, 'id'> | null): void {
  if (!glass) {
    if (!painted.delete(part)) return;
  } else painted.set(part, { ...glass, id: ++pictures });
  for (const reader of [...readers]) reader(part);
}

/** Calls back whenever a part shows another picture. The part writes its own style, which nobody else watches. */
export function watchPaintedGlass(reader: (changed: Element) => void): () => void {
  readers.add(reader);
  return () => void readers.delete(reader);
}
