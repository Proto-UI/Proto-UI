/**
 * Family type scale: the iOS text styles at the default size, Large.
 * Source: https://developer.apple.com/design/human-interface-guidelines/typography
 * Size / line height in points, written in rem so that text follows the
 * reader's font size: one point is one CSS pixel at a 16px root.
 */
/** Body, 17/22. Control labels, rows and editable text. */
export const TYPE_BODY = 'text-[1.0625rem] leading-[1.375rem]';
/** Headline, 17/22 semibold. Group and section titles. */
export const TYPE_HEADLINE = 'text-[1.0625rem] leading-[1.375rem] font-semibold';
/** Subhead, 15/20. Secondary titles and values. */
export const TYPE_SUBHEAD = 'text-[0.9375rem] leading-[1.25rem]';
/** Title and text of a notification banner, 15/18, measured on iOS 26.2. */
export const TYPE_BANNER = 'text-[0.9375rem] leading-[1.125rem]';
/** Footnote, 13/18. Help, status and error text below a control. */
export const TYPE_FOOTNOTE = 'text-[0.8125rem] leading-[1.125rem]';

// The macOS styles for a pointer, measured in points like the ones above.
/** Labels, rows and text, 13/16. */
export const TYPE_FINE_BODY = 'text-[0.8125rem] leading-[1rem]';
/** Title of an alert, 13/16 bold. */
export const TYPE_FINE_TITLE = 'text-[0.8125rem] leading-[1rem] font-bold';
/** Small controls, 11/14. */
export const TYPE_FINE_SMALL = 'text-[0.6875rem] leading-[0.875rem]';
