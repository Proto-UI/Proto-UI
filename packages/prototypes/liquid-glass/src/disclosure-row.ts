import type { Renderer } from '@proto.ui/core/authoring';
import { TYPE_BODY, TYPE_FINE_BODY } from './type-scale';

// Apple shows and hides content with a row, not with a button, so a row has no glass. iOS 26.2: the
// row is 52px with its line, and a small arrow at its end turns down. macOS 26: the arrow stands
// before the label, without a card and without lines.

/** The line of a row. It takes no height, and the first one of a card is cut off by the card. */
export const ROW_LINE = 'pointer-events-none mx-4 -mt-px border-t border-border';
export const DISCLOSURE_ROW = `flex box-border w-full min-w-0 min-h-[52px] items-center gap-3 py-[15px] ps-4 pe-[13px] text-start wrap-anywhere whitespace-normal font-normal cursor-pointer select-none outline-none ${TYPE_BODY}`;
export const DISCLOSURE_ROW_FINE = `min-h-6 gap-0.5 rounded-[6px] py-1 ps-0 pe-0 ${TYPE_FINE_BODY}`;
/** Like the rows of a list, the whole row is grey while it is held. */
export const DISCLOSURE_HELD = 'bg-fill';
/** What the row shows starts 20px further in, below a line of its own. */
export const DISCLOSURE_PANEL = `relative min-w-0 box-border ps-9 pe-4 py-[15px] wrap-anywhere overflow-x-auto ${TYPE_BODY}`;
export const DISCLOSURE_PANEL_FINE = `ps-3 pe-0 py-1 ${TYPE_FINE_BODY}`;
export const PANEL_LINE = 'pointer-events-none absolute top-0 start-9 end-4 border-t border-border';

// The rows of an outline. Item and Toggle are neighbours, so the Toggle draws its arrow on the row.
export const OUTLINE_ROW = `relative flex-1 box-border w-full min-w-0 min-h-[52px] items-center gap-3 py-[15px] px-4 text-start wrap-anywhere whitespace-normal font-normal cursor-pointer select-none outline-none ${TYPE_BODY}`;
export const OUTLINE_ROW_FINE = `min-h-6 gap-1.5 rounded-[6px] py-1 ps-4 pe-2 ${TYPE_FINE_BODY}`;
export const ROW_TOP_LINE =
  'pointer-events-none absolute -top-px start-4 end-4 border-t border-border';
export const OUTLINE_ARROW =
  'relative z-10 flex shrink-0 box-border w-12 -ms-12 min-h-[52px] self-stretch items-center justify-end pe-[13px] cursor-pointer select-none outline-none';
export const OUTLINE_ARROW_FINE =
  'order-first w-4 ms-0 -me-4 min-h-6 justify-center pe-0 rounded-[4px] text-muted-foreground';

/** Points to the end of the line. An open row turns it down. */
export function disclosureArrow(renderer: Renderer, fine: boolean, rtl: boolean) {
  const size = fine ? 10 : 14;
  return renderer.svg.root(
    {
      viewBox: '0 0 14 14',
      width: size,
      height: size,
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.1,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    [renderer.svg.path({ d: rtl ? 'M9.4 2.2 4.5 7l4.9 4.8' : 'M4.6 2.2 9.5 7l-4.9 4.8' })]
  );
}
