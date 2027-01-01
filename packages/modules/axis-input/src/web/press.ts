import { normalizePointerType, readPointerSampleField } from './pointer-sample';

/** The Web counts clicks, and only after the press. These are the usual limits of a double click. */
const INTERVAL = 500;
const SLOP = { mouse: 5, pen: 10, touch: 24, unknown: 10 };

export type PressKeys = Readonly<Pick<PointerEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>>;

export const pressKeys = ({ altKey, ctrlKey, metaKey, shiftKey }: PressKeys): PressKeys => ({
  altKey,
  ctrlKey,
  metaKey,
  shiftKey,
});

/** Tells which press in a row a pointerdown is. */
export function createPressCounter() {
  let last: { at: number; x: number; y: number; type: string; count: number } | undefined;
  return (event: PointerEvent) => {
    const pointerType = normalizePointerType(readPointerSampleField(event, 'pointerType').value);
    const { timeStamp: at, clientX: x, clientY: y } = event;
    const follows =
      last?.type === pointerType &&
      at - last.at <= INTERVAL &&
      Math.hypot(x - last.x, y - last.y) <= SLOP[pointerType];
    const pressCount = follows ? last!.count + 1 : 1;
    last = { at, x, y, type: pointerType, count: pressCount };
    return { pointerType, pressCount };
  };
}
