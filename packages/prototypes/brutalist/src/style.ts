/** Source: neobrutalism-components 3306a802; see THIRD_PARTY_NOTICES.md. */
export const BRUTALIST_FOCUS_TOKENS =
  'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background';

/** Text-bearing prototypes carry their family, independently of surrounding page CSS. */
const BRUTALIST_TEXT_TOKENS = 'font-sans font-medium';

/** Common geometry; elevation belongs to the component role, not every surface. */
export const BRUTALIST_STRUCTURE_TOKENS = `rounded-base border-2 border-black shadow-[4px_4px_0_0_#000] ${BRUTALIST_TEXT_TOKENS}`;
export const BRUTALIST_CONTROL_TOKENS = `${BRUTALIST_STRUCTURE_TOKENS} bg-secondary-background text-foreground`;

/** Popup/menu surface: upstream panels do not all receive Button elevation. */
export const BRUTALIST_PANEL_TOKENS = `rounded-base border-2 border-black bg-background text-foreground ${BRUTALIST_TEXT_TOKENS}`;

/**
 * One motion vocabulary for the family (D-BRUTALIST-DEPTH-MOTION-GRAMMAR-0001-MOTION).
 *
 * CSS takes the timing of the state it is going to. The resting tokens therefore time the release
 * and the engage tokens time the hover or press.
 */

/** Release of a raised control: 200ms, and it rebounds slightly past its rest position. */
export const BRUTALIST_ACTION_MOTION_TOKENS =
  'transition-all duration-200 ease-[cubic-bezier(0.34,1.8,0.64,1)]';

/** Paint of a control that does not move. Layout and position are never interpolated. */
export const BRUTALIST_FLAT_MOTION_TOKENS =
  'transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-150';

/** Hover travels half the shadow, so the press that follows still has depth to answer with. */
export const BRUTALIST_HOVER_LIFT_TOKENS =
  'translate-x-0.5 translate-y-0.5 shadow-[2px_2px_0_0_#000] duration-100 ease-out';
/** Press travels the rest and meets the page. */
export const BRUTALIST_PRESS_TOKENS =
  'translate-x-1 translate-y-1 shadow-[0_0_0_0_#000] duration-100 ease-out';
export const BRUTALIST_DISABLED_TOKENS = 'pointer-events-none opacity-50';

/** A translated interactive body must retain the original pointer envelope.
 * The transparent pseudo-element belongs to the same host (no second event
 * owner); include its 2px border because absolute insets start at the padding
 * edge. It exists only while feedback moves the body into its hard shadow. */
export const BRUTALIST_MOTION_HIT_TOKENS = 'relative hit-envelope-translate-1';
