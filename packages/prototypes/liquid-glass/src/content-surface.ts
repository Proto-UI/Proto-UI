import { TYPE_BODY } from './type-scale';

/**
 * Paint of the content layer. Apple keeps Liquid Glass for the controls that float
 * above the content, so fields, groups and rows have none.
 */
/**
 * The iOS 26 text field with a rounded border: 34pt high, radius 5, a hairline border
 * and text 7pt from the edge. A field of several lines keeps the same edge.
 */
export const FIELD = `rounded-[5px] border border-field-border bg-field px-[7px] py-[5px] ${TYPE_BODY} text-foreground placeholder:text-placeholder outline-none`;
export const FIELD_FOCUS = 'outline-none forced-colors-focus-outline ring-2 ring-ring';
export const FIELD_INVALID = 'border-destructive';
export const FIELD_INVALID_FOCUS =
  'border-destructive outline-none forced-colors-focus-outline ring-2 ring-destructive';
/** Apple tints the fill of a disabled field and keeps its text. */
export const FIELD_DISABLED = 'bg-field-disabled cursor-not-allowed';
/** A group of rows or controls: a card on the grouped page background. */
export const GROUP =
  'rounded-[26px] border border-transparent bg-secondary text-secondary-foreground';
