import { TYPE_BODY, TYPE_FINE_BODY, TYPE_FINE_SMALL, TYPE_SUBHEAD } from './type-scale';

// Apple's glass buttons in the iOS 26.2 simulator: 28, 34 and 50 px high, side
// padding 10, 12 and 20, labels 15, 17 and 17 px. Padding, not a fixed height,
// gives the height, so that a wrapped label can grow. Icon buttons are circles
// of the same heights.
export const SIZES = {
  sm: `px-2.5 py-1 gap-1.5 ${TYPE_SUBHEAD}`,
  default: `px-3 py-1.5 gap-1.5 ${TYPE_BODY}`,
  lg: `px-5 py-3.5 gap-2 ${TYPE_BODY}`,
  'icon-sm': `size-7 p-0 ${TYPE_SUBHEAD}`,
  icon: `size-[2.125rem] p-0 ${TYPE_BODY}`,
  'icon-lg': `size-[3.125rem] p-0 ${TYPE_BODY}`,
};

// Buttons of macOS 26: 20, 24 and 28 px high, side padding 10, 12 and 14. The two smaller ones
// are rounded rectangles. Icon buttons are circles of the same heights.
export const FINE_SIZES = {
  sm: `px-2.5 py-[3px] gap-1 rounded-[5px] ${TYPE_FINE_SMALL}`,
  default: `px-3 py-1 gap-1 rounded-[6px] ${TYPE_FINE_BODY}`,
  lg: `px-3.5 py-1.5 gap-1.5 ${TYPE_FINE_BODY}`,
  'icon-sm': `size-5 p-0 ${TYPE_FINE_SMALL}`,
  icon: `size-6 p-0 ${TYPE_FINE_BODY}`,
  'icon-lg': `size-7 p-0 ${TYPE_FINE_BODY}`,
};
