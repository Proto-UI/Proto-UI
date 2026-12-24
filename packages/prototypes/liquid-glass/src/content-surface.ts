import { TYPE_BODY } from './type-scale';

/**
 * Paint of the content layer. Apple keeps Liquid Glass for the controls that float
 * above the content, so fields, groups and rows have none.
 */
/**
 * The iOS 26 text field with a rounded border: 34pt high, radius 5, a border of a third of
 * a point, which is one pixel of the screen, and text 7pt from the edge. A field of several lines keeps the same edge.
 */
export const FIELD = `rounded-[5px] border-[0.33px] border-field-border bg-field px-[7px] py-[5px] ${TYPE_BODY} text-foreground placeholder:text-placeholder outline-none`;
/** With increased contrast the border is thicker and reaches 3:1. */
export const FIELD_STRONG = 'border border-muted-foreground';
export const FIELD_FOCUS = 'outline-none forced-colors-focus-outline ring-2 ring-ring';
export const FIELD_INVALID = 'border border-destructive';
export const FIELD_INVALID_FOCUS =
  'border border-destructive outline-none forced-colors-focus-outline ring-2 ring-destructive';
/** Apple tints the fill of a disabled field and keeps its text. */
export const FIELD_DISABLED = 'bg-field-disabled cursor-not-allowed';
/** A group of rows or controls: a card on the grouped page background. */
export const GROUP =
  'rounded-[26px] border border-transparent bg-secondary text-secondary-foreground';
