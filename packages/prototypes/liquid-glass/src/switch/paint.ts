/**
 * The switch of iOS 26.2, measured in the simulator: a track of 63 x 28 and a knob of
 * 37 x 24, 2 from the edge, that travels 22. The track has no glass. The knob turns to glass
 * only while it is held.
 *
 * White on Apple's green is about 2.2:1, so the state also shows in the place of the knob.
 * With increased contrast the track takes Apple's strong green, the knob on it reaches
 * 4.5:1, and the off track gets an edge.
 */
/** The track takes the colour of the half that the knob is in, so it turns under a drag too. */
export const SHOWN_ON = 50;
// 1px inside the edge, so that the way of the finger is the 22 of the knob.
// Apple's track blends from grey to green evenly in about 380 ms, read from one film.
export const TRACK =
  'relative inline-flex px-[1px] h-7 w-[63px] shrink-0 items-center rounded-full border border-transparent text-foreground outline-none select-none cursor-pointer transition-colors duration-380 ease-linear';
export const TRACK_OFF = 'bg-switch-off';
export const TRACK_ON = 'bg-switch-on';
export const TRACK_ON_DISABLED = 'bg-switch-on-disabled';
export const TRACK_OFF_STRONG = 'border-foreground';
export const TRACK_ON_STRONG = 'bg-switch-on-strong';
