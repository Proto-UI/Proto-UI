import { TYPE_BODY } from './type-scale';

/**
 * Paint of the content layer. Apple keeps Liquid Glass for the controls that float
 * above the content, so fields, groups and rows have none.
 */
/**
 * A text field on its own is the field of an iOS 26 alert: a grey capsule 48px high without an
 * outline, text 15px from the edge. The clear border keeps the text still when a rule draws one.
 */
export const FIELD = `rounded-[24px] border border-transparent bg-field px-[14px] py-3 ${TYPE_BODY} text-foreground placeholder:text-placeholder outline-none`;
/** With increased contrast the field gets an outline of at least 3:1. */
export const FIELD_STRONG = 'border border-muted-foreground';
export const FIELD_FOCUS = 'outline-none forced-colors-focus-outline ring-2 ring-ring';
export const FIELD_INVALID = 'border border-destructive';
export const FIELD_INVALID_FOCUS =
  'border border-destructive outline-none forced-colors-focus-outline ring-2 ring-destructive';
/** The fill of a disabled field is paler. Its text stays readable. */
export const FIELD_DISABLED = 'bg-field-disabled cursor-not-allowed';
/** A group of rows or controls: a card on the grouped page background. */
export const GROUP =
  'rounded-[26px] border border-transparent bg-secondary text-secondary-foreground';

/** A row of a form: 52px with its line, which starts and ends 16px from the edges of the card. */
export const ROW =
  '-mt-px mx-4 w-auto min-h-[52px] flex-row flex-wrap items-center justify-between gap-x-4 gap-y-0 border-t border-border';
/** The field of a row is only its text at the end of the row; the card is its fill. */
export const ROW_FIELD = 'h-[50px] w-auto flex-1 rounded-[10px] bg-transparent px-1 text-right';
/** Longer text takes the whole width below the label. */
export const ROW_TEXTAREA = 'h-auto w-full flex-none bg-transparent px-0 pb-3 text-left';
/** Label and message of an invalid row are red, so its field needs no box. */
export const ROW_FIELD_INVALID = 'border-transparent';
