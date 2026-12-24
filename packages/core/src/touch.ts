import type { Spring } from './spring.ts';

/** What the light does to one kind of glass. */
export type TouchLook = Readonly<{
  /** Share of white across the whole shape, and in the middle of the spot. */
  even: number;
  spot: number;
  /** Opacity of the label while held, and white in it under a full spot. */
  label: number;
  labelWhite: number;
}>;

/**
 * How glass answers a finger. All numbers are in this table, in CSS px and seconds.
 * Source: experiments/apple-glass-reference/controls.md. M: read from the recording. F: fitted.
 * G: a guess that a later recording can change.
 */
export const TOUCH = Object.freeze({
  /** F. Leads the body to the finger. Letting go uses the spring of the size. */
  pullSpring: { response: 0.42, damping: 0.7 } as Spring,
  /** F. Share of the side per px of the way, up to the edge of the held shape and beyond it. */
  pullInside: 0.000094,
  pullOutside: 0.00041,
  /** F to 240 px, G between. Longer shapes give way less. */
  pullSide: 80,
  /** M. Diameter of the spot, in heights of the shape at rest, and its limit in px. */
  spot: 1.5,
  spotLimit: 160,
  /**
   * F, all from a button of 82 x 50 px. Coloured glass is a rough reading of a blue button in the
   * light look. In the dark look it was not measured, so it takes the numbers beside it: G.
   */
  looks: {
    light: { even: 0.27, spot: 0.26, label: 0.75, labelWhite: 0.17 },
    coloured: { even: 0.13, spot: 0.32, label: 0.75, labelWhite: 0.17 },
    dark: { even: 0.07, spot: 0.37, label: 1, labelWhite: 0 },
  } satisfies Record<string, TouchLook>,
  /** F. Width of the bell curve, in radii of the spot. */
  bell: 1.1,
  /** M at both ends, G between. Strength of the spot by the longer side. */
  strength: { full: 82, weak: 154, least: 0.3 },
  /** F. The spot appears in place. */
  appear: 0.02,
  /**
   * M, from bars, a menu and a sheet: once the finger is this far from the pressed point, the spot
   * goes to this size and strength. F: it begins late. The delay rests on two values of the course.
   */
  far: { way: 68, size: 4, strength: 0.5, delay: 0.08 },
  /** F. Leads strength and size of the spot. */
  spotSpring: { response: 0.5, damping: 1 } as Spring,
  /** F. After letting go the spot grows to this size while it fades. */
  spread: { size: 4, time: 0.135 },
  /** M for the end, G for the shape: the even white stays, then goes. */
  evenStay: 0.67,
  evenGo: 0.07,
});

/**
 * Way of the body on one axis for a way `d` of the finger. `held` is the side while held, `from`
 * the pressed point, counted from the middle.
 */
export function touchPull(
  d: number,
  side: number,
  held: number,
  longest: number,
  from: number
): number {
  const way = Math.abs(d);
  const inside = Math.min(way, Math.max(0, held / 2 - Math.sign(d) * from));
  const give = longest > 0 ? Math.min(1, TOUCH.pullSide / longest) : 0;
  return (
    Math.sign(d) * side * give * (TOUCH.pullInside * inside + TOUCH.pullOutside * (way - inside))
  );
}

/** Glass without colour has a dark label in the light look. */
export function touchLook(dark: boolean, darkLabel: boolean): TouchLook {
  return dark ? TOUCH.looks.dark : darkLabel ? TOUCH.looks.light : TOUCH.looks.coloured;
}

/** Diameter of the spot on a shape with this height at rest. */
export function touchSpot(height: number): number {
  return Math.min(TOUCH.spot * height, TOUCH.spotLimit);
}

/** Strength of the spot on a shape with this longer side. */
export function touchStrength(longest: number): number {
  const { full, weak, least } = TOUCH.strength;
  const share = Math.min(1, Math.max(0, (longest - full) / (weak - full)));
  return 1 + (least - 1) * share;
}

/** Share of white at `r` radii from the middle of a spot of this strength. */
export function touchWhite(look: TouchLook, r: number, strength: number, even: number): number {
  return look.even * even + look.spot * strength * Math.exp(-(r * r) / (2 * TOUCH.bell ** 2));
}
