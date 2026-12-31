// Shared paint of menus and of the commands that open them.
// Sizes were measured on Apple's own controls in the iOS 26.2 simulator. One point
// is one CSS pixel. Fills are the opaque fallback of the glass.
import { TYPE_BODY, TYPE_FINE_BODY, TYPE_FINE_SMALL } from './type-scale';

/** Glass command that opens a menu: the large glass button, 50px high. */
export const GLASS_COMMAND = `inline-flex box-border items-center justify-center gap-2 rounded-full px-5 py-3.5 font-sans font-normal outline-none select-none cursor-pointer ${TYPE_BODY}`;

/** Panel of an alert or dialog. Commands sit 16px from the edge. */
export const PANEL =
  'rounded-continuous-[34px] bg-secondary text-secondary-foreground px-4 pt-[21px] pb-4';
/** The same on macOS: smaller corners, and 20px above the title. */
export const PANEL_FINE = 'rounded-continuous-[26px] pt-5';
/** Text in a panel starts 14px further in than the commands. */
export const PANEL_TEXT = 'px-3.5';
export const PANEL_TEXT_FINE = 'px-1.5';
/** 面板内的胶囊按钮高度为 48px，字重为 medium。 */
export const PANEL_COMMAND = `inline-flex box-border items-center justify-center rounded-full px-4 py-[13px] min-w-0 max-w-full font-sans font-medium text-center whitespace-normal wrap-anywhere outline-none select-none cursor-pointer ${TYPE_BODY}`;
/** The same on macOS, 28px high. */
export const PANEL_COMMAND_FINE = `px-3 py-1.5 ${TYPE_FINE_BODY}`;

/** Fill of a command in a panel, and its label: grey, blue with white, grey with red. */
export const PANEL_FILL_REGULAR = 'bg-fill text-foreground';
export const PANEL_FILL_DESTRUCTIVE = 'bg-fill text-destructive-glass';
/** With more contrast it is half the fill, on macOS too: on the whole one the strong red reaches only 4.1:1. */
export const PANEL_FILL_DESTRUCTIVE_STRONG = 'bg-fill/50 text-destructive-ink';
/** macOS draws the command that deletes in pale red. */
export const PANEL_FILL_DESTRUCTIVE_FINE = 'bg-destructive/25';

/** Edge of a shape that has no glass to draw one. */
export const EDGE = 'border border-muted-foreground';

export const FILL_REGULAR = 'bg-secondary text-secondary-foreground';
export const FILL_PROMINENT = 'bg-primary text-primary-foreground';
/** Apple's colour for increased contrast. A label on it reaches 4.5:1. */
export const FILL_PROMINENT_STRONG = 'bg-primary-strong text-strong-foreground';
export const FILL_DESTRUCTIVE = 'bg-destructive text-destructive-foreground';
export const FILL_DESTRUCTIVE_STRONG = 'bg-destructive-strong text-strong-foreground';
/** Popover 的平面操作。 */
export const FILL_FLAT = 'bg-fill text-foreground';
export const FILL_FLAT_PRESSED = 'bg-fill-pressed';
export const FILL_DISABLED = 'bg-disabled-fill text-disabled-fill-foreground';
/** A disabled glass command keeps its glass and grays only its label. */
export const FILL_DISABLED_GLASS = 'bg-secondary text-disabled-foreground';

/** Menu panel. A Menu is 250px wide and its rows start 10px from every edge. */
export const MENU_SURFACE =
  'box-border rounded-continuous-[32px] shadow-xl bg-secondary text-secondary-foreground';
export const MENU = `${MENU_SURFACE} p-2.5 w-[250px]`;
/** Menu row, 42px high. Its corners are concentric with the panel. */
export const MENU_ROW = `relative flex box-border min-w-0 w-full items-center gap-4 rounded-[22px] pr-[18px] py-2.5 font-sans font-normal whitespace-normal wrap-anywhere text-start cursor-default select-none outline-none ${TYPE_BODY}`;
export const MENU_INSET = 'pl-[18px]';
/** Lines up with rows that show a 16px icon in front of their label. */
export const MENU_INSET_ICON = 'pl-[50px]';
/** The same in a menu that has a tick: every row and label keeps a column for it. */
export const MENU_INSET_TICK = 'pl-[30px]';
export const MENU_INSET_TICK_ICON = 'pl-[62px]';
export const MENU_ROW_ACTIVE = 'bg-fill';
/** Header of a group. It takes 28.5px, 2px above its text, also below a separator. */
export const MENU_LABEL =
  'pr-[18px] pt-px pb-[11.5px] font-sans font-medium text-[0.8125rem] leading-4 text-muted-foreground';
/** Apple's ink for it reaches only 3.4:1, so it needs a host where nobody asked for contrast. */
export const MENU_LABEL_INK = 'text-secondary-label';
export const MENU_SEPARATOR = 'mx-[14px] my-2.5 h-px bg-foreground/8';

// Menus of macOS 26: rows of 24px, 5px from the panel, blue under the pointer.
export const MENU_SURFACE_FINE = 'rounded-continuous-[13px]';
export const MENU_FINE = `${MENU_SURFACE_FINE} p-[5px] w-max`;
export const MENU_ROW_FINE = `gap-1.5 rounded-[8px] pr-2.5 py-1 ${TYPE_FINE_BODY}`;
export const MENU_INSET_FINE = 'pl-[11px]';
export const MENU_INSET_ICON_FINE = 'pl-[32px]';
export const MENU_INSET_TICK_FINE = 'pl-[18px]';
export const MENU_INSET_TICK_ICON_FINE = 'pl-[39px]';
export const MENU_ROW_ACTIVE_FINE = 'bg-selection-glass text-selection-foreground';
/** Apple mixes the blue with the glass, and white on it reaches only about 3:1. */
export const MENU_ROW_ACTIVE_FINE_STRONG = 'bg-selection text-selection-foreground';
/** Apple's inks on a macOS menu: labels at 85 %, headers, shortcuts and disabled rows at 26 %. */
export const MENU_INK_FINE = 'text-secondary-foreground/85';
export const MENU_INK_FAINT_FINE = 'text-secondary-foreground/26';
export const MENU_LABEL_FINE = `pr-2.5 pt-[7px] pb-[3px] font-semibold ${TYPE_FINE_SMALL}`;
export const MENU_SEPARATOR_FINE = 'mx-[11px] my-[5px] bg-foreground/12';

/** Popover panel: 300px wide, radius 34px. The room beside it is for an arrow at its left or right. */
export const POPOVER =
  'box-border w-[calc(300px_+_var(--proto-ui-arrow-room-x,0px))] rounded-continuous-[34px] shadow-xl bg-secondary text-secondary-foreground';
