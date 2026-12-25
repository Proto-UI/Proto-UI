import { tw, type Renderer } from '@proto.ui/core/authoring';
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

const ARROW = 'pointer-events-none flex shrink-0 items-center transition-transform duration-200';

/** The arrow: 7 by 12px at the end of an iOS row, 5 by 8px before the label on macOS. */
export function renderDisclosureArrow(
  r: Renderer,
  look: { open: boolean; rtl: boolean; fine: boolean }
) {
  const size = look.fine ? 10 : 14;
  const turn = !look.open ? 'rotate-0' : look.rtl ? '-rotate-90' : 'rotate-90';
  return r.el(
    'span',
    {
      style: tw(
        ARROW,
        'motion-reduce:transition-none',
        look.fine ? 'text-muted-foreground' : 'ms-auto',
        turn
      ),
    },
    [
      r.svg.root(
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
        [r.svg.path({ d: look.rtl ? 'M9.4 2.2 4.5 7l4.9 4.8' : 'M4.6 2.2 9.5 7l-4.9 4.8' })]
      ),
    ]
  );
}
