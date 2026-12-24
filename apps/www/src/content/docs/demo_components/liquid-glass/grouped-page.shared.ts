import type { DemoChild, DemoNode } from '@/components/PrototypePreviewer/demo-types';

/** Secondary text below a card, as in an iOS grouped list. */
export const GROUP_FOOTER = 'px-4 text-[13px] leading-[18px] text-muted-foreground';

/** The page background of an iOS grouped list. Add the width. */
export const GROUPED_PAGE =
  'mx-auto grid w-full min-w-0 gap-3 rounded-[34px] bg-background p-4 text-foreground';
/** An iOS grouped page: cards and footers on the page background, without glass. */
export function groupedPage(children: DemoChild[], width = 'max-w-md'): DemoNode {
  return {
    kind: 'box',
    className: `${GROUPED_PAGE} ${width}`,
    children,
  };
}

export function groupCard(children: DemoChild[], layout = 'grid gap-4 p-4'): DemoNode {
  return {
    kind: 'box',
    className: `min-w-0 rounded-[26px] bg-secondary text-secondary-foreground ${layout}`,
    children,
  };
}
