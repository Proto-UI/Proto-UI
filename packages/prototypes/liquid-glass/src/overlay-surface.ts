// Shared paint of floating panels, their triggers and the flat commands inside
// them. Sizes were measured on Apple's own controls in the iOS 26.2 simulator.
// One point is one CSS pixel. Fills are the opaque fallback of the glass.
import { TYPE_BODY, TYPE_SUBHEAD } from './type-scale';

/** Panel of an alert or dialog. Commands sit 16px from the edge. */
export const PANEL = 'rounded-[34px] bg-secondary text-secondary-foreground px-4 pt-[21px] pb-4';
/** Text in a panel starts 14px further in than the commands. */
export const PANEL_TEXT = 'px-3.5';

/** Glass command that opens a panel: the large glass button, 50px high. */
export const GLASS_COMMAND = `inline-flex box-border items-center justify-center gap-2 rounded-full px-5 py-3.5 font-sans font-normal outline-none select-none cursor-pointer ${TYPE_BODY}`;
/** Command inside a panel: a flat capsule, 48px high, with a medium label. Glass
 * never lies on glass. */
export const FLAT_COMMAND = `inline-flex box-border items-center justify-center rounded-full px-4 py-[13px] min-w-0 max-w-full font-sans font-medium text-center whitespace-normal wrap-anywhere outline-none select-none cursor-pointer ${TYPE_BODY}`;

/** Edge of a shape that has no glass to draw one. */
export const EDGE = 'border border-muted-foreground';

export const FILL_REGULAR = 'bg-secondary text-secondary-foreground';
export const FILL_PROMINENT = 'bg-primary text-primary-foreground';
export const FILL_DESTRUCTIVE = 'bg-destructive text-destructive-foreground';
/** Apple's colours for increased contrast. A label on them reaches 4.5:1. */
export const FILL_PROMINENT_STRONG = 'bg-primary-strong text-strong-foreground';
export const FILL_DESTRUCTIVE_STRONG = 'bg-destructive-strong text-strong-foreground';
export const FILL_DISABLED = 'bg-disabled-fill text-disabled-fill-foreground';
/** A disabled glass command keeps its glass and grays only its label. */
export const FILL_DISABLED_GLASS = 'bg-secondary text-disabled-foreground';
export const FILL_FLAT = 'bg-fill text-foreground';
export const FILL_FLAT_DESTRUCTIVE = 'bg-fill text-destructive-ink';
export const FILL_FLAT_PRESSED = 'bg-fill-pressed';

/** Menu panel. A Menu is 250px wide and its rows start 10px from every edge. */
export const MENU_SURFACE =
  'box-border rounded-[32px] shadow-xl bg-secondary text-secondary-foreground';
export const MENU = `${MENU_SURFACE} p-2.5 w-[250px]`;
/** Menu row, 42px high. Its corners are concentric with the panel. */
export const MENU_ROW = `relative flex box-border min-w-0 w-full items-center gap-4 rounded-[22px] pr-[18px] py-2.5 font-sans font-normal whitespace-normal wrap-anywhere text-start cursor-default select-none outline-none ${TYPE_BODY}`;
export const MENU_INSET = 'pl-[18px]';
/** Lines up with rows that show a 16px mark in front of their label. */
export const MENU_INSET_MARK = 'pl-[50px]';
export const MENU_ROW_ACTIVE = 'bg-fill';
export const MENU_LABEL = `pr-[18px] py-1.5 font-sans font-normal text-muted-foreground ${TYPE_SUBHEAD}`;
export const MENU_SEPARATOR = 'mx-[18px] my-2.5 h-px bg-fill';

/** Popover panel. Apple's radius is 27px; the text sits 16px from the edge. */
export const POPOVER =
  'box-border rounded-[27px] shadow-xl bg-secondary text-secondary-foreground p-4';
