import type { Renderer } from '@proto.ui/core/authoring';

// Toggle and Item are neighbours in one row. The Item keeps a column free at its start, and the
// Toggle draws its arrow there, so labels with and without an arrow start at the same place.

/** Points to the end of the line. An open row turns it down. */
export function treeArrow(renderer: Renderer, rtl: boolean) {
  return renderer.svg.root(
    {
      viewBox: '0 0 8 8',
      width: 8,
      height: 8,
      'aria-hidden': 'true',
      fill: 'currentColor',
    },
    [renderer.svg.path({ d: rtl ? 'M6 0v8L2 4z' : 'M2 0v8l4-4z' })]
  );
}
