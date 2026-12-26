import { TYPE_BODY } from '../type-scale';

// Apple's slider, measured in the iOS 26.2 simulator: a rail 6 high and a white capsule knob
// 37 x 24 that never leaves the rail. The Track part is therefore only the way of the knob's
// middle: 18.5 shorter than the drawn rail at each end. Pointer and knob then agree everywhere.
//
// Rail and knob have the same middle, at rest and held, as in Apple's frames.
//
// A transparent border draws nothing. In forced colors it becomes the outline that the lost fill
// and shadow would leave out.
export const TRACK =
  'relative block h-1.5 w-[calc(100%_-_37px)] mx-[18.5px] mt-[13px] mb-[12px] touch-none select-none';
export const TRACK_VERTICAL = 'w-1.5 h-[calc(12rem_-_37px)] mt-[18.5px] mb-[18.5px] mx-[13px]';
export const RAIL =
  'absolute box-border top-0 bottom-0 left-[-18.5px] right-[-18.5px] rounded-full border border-transparent bg-slider-track pointer-events-none';
export const RAIL_VERTICAL = 'left-0 right-0 top-[-18.5px] bottom-[-18.5px]';
export const LABEL = `block w-full ${TYPE_BODY}`;
export const VALUE = `tabular-nums text-muted-foreground ${TYPE_BODY}`;

export const KNOB =
  'absolute block box-border top-[calc(50%_-_12px)] h-6 w-[37px] rounded-full border border-transparent bg-white text-black shadow-[0_0.75px_10.5px_rgb(0_0_0/13%)] cursor-pointer outline-none select-none';
export const KNOB_BASE =
  'absolute block box-border rounded-full border border-transparent bg-white text-black shadow-[0_0.75px_10.5px_rgb(0_0_0/13%)] outline-none select-none';
export const KNOB_HORIZONTAL = 'top-[calc(50%_-_12px)] h-6 w-[37px]';
export const KNOB_VERTICAL = 'left-[calc(50%_-_12px)] top-auto h-[37px] w-6';
// Where the middle of the knob is, by the variable that holds the shown value.
export const ACROSS = {
  scalar: 'left-[calc(var(--pui-display-percentage)*1%_-_18.5px)]',
  values: 'left-[calc(var(--pui-percentage)*1%_-_18.5px)]',
};
export const ACROSS_RTL = {
  scalar: 'left-auto right-[calc(var(--pui-display-percentage)*1%_-_18.5px)]',
  values: 'left-auto right-[calc(var(--pui-percentage)*1%_-_18.5px)]',
};
export const UPWARDS = {
  scalar: 'bottom-[calc(var(--pui-display-percentage)*1%_-_18.5px)]',
  values: 'bottom-[calc(var(--pui-percentage)*1%_-_18.5px)]',
};
// Held, the knob is glass of 58 x 37. Both springs are fitted to the layers of the simulator.
export const HELD = { scale: 1.55, response: 0.25, damping: 0.58, stretch: 1 };
export const LET_GO = { scale: 1, response: 0.5, damping: 0.69, stretch: 0 };
// The white leaves and returns with springs of their own.
export const FADE = { in: { response: 0.26, damping: 0.6 }, out: { response: 0.5, damping: 0.7 } };
