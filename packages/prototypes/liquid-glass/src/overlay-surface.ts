// Shared paint of floating panels and of the flat commands and rows inside them.
// Sizes are measured on iOS 26 controls. One point is one CSS pixel.

/**
 * An alert or dialog panel. The glass replaces fill and shadow; both stay for the opaque
 * fallback. Commands sit 16px from the edge. Text sits 14px further in, see PANEL_TEXT.
 */
export const PANEL =
  'rounded-[34px] bg-secondary text-secondary-foreground shadow-xl p-4 pt-[22px]';
export const PANEL_TEXT = 'px-3.5';

/** A command inside a panel: a flat capsule, because glass never lies on glass. */
export const FLAT_COMMAND =
  'inline-flex items-center justify-center rounded-full min-h-12 px-4 py-2 min-w-0 max-w-full text-center whitespace-normal wrap-anywhere select-none cursor-pointer outline-none';
export const FLAT_FILL = 'bg-fill text-foreground';
export const FLAT_FILL_PRESSED = 'bg-fill-pressed';
