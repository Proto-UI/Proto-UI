/**
 * Checkbox and radio button of macOS 26.7: 16 wide, a grey fill without an outline, blue with a
 * white mark when chosen. iOS has neither. Apple draws them on the content, so they have no glass.
 *
 * The grey is about 1.3:1 on the page. With increased contrast an empty box gets an edge and a
 * chosen one takes the strong blue.
 */
const CHOICE =
  'inline-flex size-4 shrink-0 items-center justify-center border border-transparent bg-slider-track text-foreground outline-none select-none cursor-pointer';
export const CHECKBOX = `${CHOICE} rounded-[5px]`;
export const RADIO = `${CHOICE} rounded-full`;
export const CHOICE_STRONG = 'border-foreground';
export const CHOICE_ON = 'bg-primary text-primary-foreground';
export const CHOICE_ON_STRONG = 'bg-primary-strong text-strong-foreground';
/** Apple fades the whole control, mark included. */
export const CHOICE_DISABLED = 'opacity-40 cursor-not-allowed';

/** Centre lines of Apple's marks in the 16 box. */
export const CHECK_MARK = 'M3.8 8.7 6.7 11.9 12 4.6';
export const MIXED_MARK = 'M6 8h4';
