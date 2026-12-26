import type { DemoChild, DemoNode } from '@/components/PrototypePreviewer/demo-types';

/** Secondary text below a card, as in an iOS grouped list. */
export const GROUP_FOOTER = 'px-4 text-[13px] leading-[18px] text-muted-foreground';

/**
 * The page background of an iOS grouped list. Add the width. The colours are Apple's own,
 * because these classes belong to the website, whose theme has other neutrals.
 */
const GROUPED_PAGE =
  'mx-auto grid w-full min-w-0 grid-cols-1 gap-3 rounded-[34px] bg-[#f2f2f7] p-4 text-foreground dark:bg-black';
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
    className: `min-w-0 rounded-[26px] bg-white text-foreground dark:bg-[#1c1c1e] ${layout}`,
    children,
  };
}

/** 编辑器直接从插画取样，分组只提供一层可降级的底色。 */
export function editorGroup(children: DemoChild[]): DemoNode {
  return {
    kind: 'box',
    className:
      'mx-auto grid w-full max-w-md min-w-0 grid-cols-1 gap-4 rounded-[26px] bg-white/65 p-4 text-foreground dark:bg-[#1c1c1e]/65 contrast-more:bg-white dark:contrast-more:bg-[#1c1c1e] [@media(prefers-reduced-transparency:reduce)]:bg-white dark:[@media(prefers-reduced-transparency:reduce)]:bg-[#1c1c1e]',
    children,
  };
}
