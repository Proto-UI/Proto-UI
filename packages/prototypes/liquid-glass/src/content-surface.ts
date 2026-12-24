import { TYPE_BODY } from './type-scale';

/**
 * Paint of the content layer. Apple keeps Liquid Glass for the controls that float
 * above the content, so fields, groups and rows are flat fills without an outline.
 * The transparent border shows in forced colors, where the system removes fills.
 */
export const FIELD = `rounded-xl border border-transparent bg-muted ${TYPE_BODY} text-foreground placeholder:text-muted-foreground outline-none`;
export const FIELD_FOCUS = 'outline-none forced-colors-focus-outline ring-2 ring-ring';
export const FIELD_INVALID = 'border-destructive';
export const FIELD_INVALID_FOCUS =
  'border-destructive outline-none forced-colors-focus-outline ring-2 ring-destructive';
export const FIELD_DISABLED = 'text-muted-foreground cursor-not-allowed';
/** A group of rows or controls: a card on the grouped page background. */
export const GROUP =
  'rounded-[26px] border border-transparent bg-secondary text-secondary-foreground';
