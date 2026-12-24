import { TYPE_BODY } from '../type-scale';

// Apple's slider, measured in the iOS 26.2 simulator: a rail 6 high, a white
// capsule knob 37 x 24 and, while a pointer holds it, 58 x 38. The knob never
// leaves the rail, so the Track part is only the knob's travel: 18.5 shorter
// than the drawn rail at each end. Pointer and knob then agree everywhere.
// Apple's held knob turns into clear glass. Ours stays opaque white until that
// optical model exists.
//
// The rail lies half a pixel above the knob's middle.
//
// A transparent border draws nothing. In forced colors it becomes the outline
// that the lost fill and shadow would leave out.
export const TRACK =
  'relative block h-1.5 w-[calc(100%_-_37px)] mx-[18.5px] mt-[13px] mb-[12px] touch-none select-none';
export const TRACK_VERTICAL = 'w-1.5 h-[calc(12rem_-_37px)] mt-[18.5px] mb-[18.5px] mx-[13px]';
export const RAIL =
  'absolute box-border top-[-0.5px] bottom-[0.5px] left-[-18.5px] right-[-18.5px] rounded-full border border-transparent bg-slider-track pointer-events-none';
export const RAIL_VERTICAL = 'left-0 right-0 top-[-18.5px] bottom-[-18.5px]';
export const KNOB =
  'absolute block box-border top-1/2 h-6 w-[37px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-transparent bg-white shadow-[0_0.75px_10.5px_rgb(0_0_0/13%)] cursor-pointer outline-none select-none';
export const KNOB_VERTICAL = 'top-auto left-1/2 h-[37px] w-6 translate-y-1/2';
export const KNOB_HELD = 'h-[38px] w-[58px]';
export const KNOB_HELD_VERTICAL = 'h-[58px] w-[38px]';
export const LABEL = `block w-full ${TYPE_BODY}`;
export const VALUE = `tabular-nums text-muted-foreground ${TYPE_BODY}`;
// Apple's knob reaches its held size in under 0.1 s, slightly past it, and
// settles. The spring is not fitted yet; the timing lives only here.
export const KNOB_MOTION = 'transition-[width,height] duration-100 ease-out';
