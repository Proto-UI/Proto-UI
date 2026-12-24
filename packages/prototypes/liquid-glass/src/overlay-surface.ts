// Shared paint of floating panels, their triggers and the flat commands inside
// them. Sizes were measured on Apple's own controls in the iOS 26.2 simulator.
// One point is one CSS pixel. Fills are the opaque fallback of the glass.
import { TYPE_BODY, TYPE_HEADLINE } from './type-scale';

/** Panel of an alert or dialog. Commands sit 16px from the edge. */
export const PANEL = 'rounded-[34px] bg-secondary text-secondary-foreground px-4 pt-[22px] pb-4';
/** Text in a panel starts 14px further in than the commands. */
export const PANEL_TEXT = 'px-3.5';

/** Glass command that opens a panel: the large glass button, 50px high. */
export const GLASS_COMMAND = `inline-flex box-border items-center justify-center gap-2 rounded-full px-5 py-3.5 font-sans font-normal outline-none select-none cursor-pointer ${TYPE_BODY}`;
/** Command inside a panel: a flat capsule, 48px high. Glass never lies on glass. */
export const FLAT_COMMAND = `inline-flex box-border items-center justify-center rounded-full px-4 py-[13px] min-w-0 max-w-full font-sans text-center whitespace-normal wrap-anywhere outline-none select-none cursor-pointer ${TYPE_HEADLINE}`;

/** Edge of a shape that has no glass to draw one. */
export const EDGE = 'border border-muted-foreground';

export const FILL_REGULAR = 'bg-secondary text-secondary-foreground';
export const FILL_PROMINENT = 'bg-primary text-primary-foreground';
export const FILL_DESTRUCTIVE = 'bg-destructive text-destructive-foreground';
export const FILL_DISABLED = 'bg-disabled-fill text-disabled-fill-foreground';
export const FILL_FLAT = 'bg-fill text-foreground';
export const FILL_FLAT_DESTRUCTIVE = 'bg-fill text-destructive-ink';
export const FILL_FLAT_PRESSED = 'bg-fill-pressed';
