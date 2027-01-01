import type { Renderer } from '@proto.ui/core/authoring';

// Toggle and Item are neighbours in one row. The Item keeps a column free at its start, and the
// Toggle draws its arrow there, so labels with and without an arrow start at the same place.

/** Points to the end of the line. An open row turns it down. */
export function treeArrow(renderer: Renderer, rtl: boolean) {
  return renderer.svg.root(
    {
      viewBox: '0 0 24 24',
      width: 16,
      height: 16,
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 3,
      strokeLinecap: 'square',
      strokeLinejoin: 'miter',
    },
    [renderer.svg.path({ d: rtl ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6' })]
  );
}
