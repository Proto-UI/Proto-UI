import type { Spring } from './spring.ts';

type Rgb = readonly [number, number, number];

/** What the light does to one kind of glass. */
export type TouchLook = Readonly<{
  /** Share of white across the whole shape. */
  even: number;
  /** Colour of the shape while held, in sRGB levels of 255. */
  base: Rgb;
  /** Whether that colour differs from the one at rest. */
  filled: boolean;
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
  /** F. Leads the body to the finger. */
  pullSpring: { response: 0.42, damping: 0.7 } as Spring,
  /** F. Leads it back from its last speed. Measured up to 82 px and from 160 px: G between. */
  pullBack: {
    short: { response: 0.42, damping: 0.36 } as Spring,
    long: { response: 0.38, damping: 0.6 } as Spring,
    from: 120,
  },
  /** F. Share of the side per px of the way, up to the edge of the held shape and beyond it. */
  pullInside: 0.000094,
  pullOutside: 0.00041,
  /**
   * How much a shape gives way. F: 1 up to 82 px, 0.34 for 240 x 50, 0.94 for a circle, 0.37 for
   * 44 x 160. G between: a tall shape loses more with its length than a wide one.
   */
  pullSide: 82,
  pullTall: 1.49,
  pullRound: 0.94,
  /** M. Diameter of the spot, in shorter sides of the shape at rest, and its limit in px. */
  spot: 1.5,
  spotLimit: 160,
  /** F, over grey. Share of white across the whole shape. The width of the shape does not count. */
  even: { light: 0.265, dark: 0.085, tinted: 0 },
  /** F, over grey. White in the middle of the spot, per channel: `most - fall * (base / 255)^2`. */
  white: { most: 0.37, fall: 0.15 },
  /** M, over grey. Colour of glass without a tint, for a fill whose colour is not known. */
  base: { light: [202, 202, 202] as Rgb, dark: [87, 87, 87] as Rgb },
  /** F, from blue over white and over grey, in light and in dark. A held tinted fill is brighter. */
  fillGain: 1.125,
  /** M for the opacity. F for the white in it. */
  label: { light: { label: 0.75, labelWhite: 0.17 }, dark: { label: 1, labelWhite: 0 } },
  /** F. Width of the bell curve, in radii of the spot. */
  bell: 1.1,
  /** M up to 82 and at 154, about 0.29 from 240. Not measured between: G. Strength of the spot by the longer side. */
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
  /** M for tinted fills, G for the even white: both stay after letting go, then go at once. */
  evenStay: 0.67,
  evenGo: 0.07,
});

/** Share of the full way that a shape of this size at rest gives. */
export function touchGive(width: number, height: number): number {
  const share = Math.min(1, TOUCH.pullSide / Math.max(width, height, 1));
  if (Math.abs(width - height) < 1) return TOUCH.pullRound * share;
  return height > width ? share ** TOUCH.pullTall : share;
}

/** The spring of the way back. */
export function touchBack(longest: number): Spring {
  const { short, long, from } = TOUCH.pullBack;
  return longest < from ? short : long;
}

/**
 * Way of the body on one axis for a way `d` of the finger. `held` is the side while held, `from`
 * the pressed point, counted from the middle. `give` comes from the shape.
 */
export function touchPull(
  d: number,
  side: number,
  held: number,
  give: number,
  from: number
): number {
  const way = Math.abs(d);
  const inside = Math.min(way, Math.max(0, held / 2 - Math.sign(d) * from));
  return (
    Math.sign(d) * side * give * (TOUCH.pullInside * inside + TOUCH.pullOutside * (way - inside))
  );
}

/** `base` is the colour of the shape at rest. */
export function touchLook(dark: boolean, tinted: boolean, base?: Rgb | null): TouchLook {
  const scheme = dark ? 'dark' : 'light';
  const brighter = (level: number) => Math.min(255, level * TOUCH.fillGain);
  const filled = tinted && !!base;
  return {
    even: TOUCH.even[tinted ? 'tinted' : scheme],
    base: filled
      ? [brighter(base[0]), brighter(base[1]), brighter(base[2])]
      : (base ?? TOUCH.base[scheme]),
    filled,
    ...TOUCH.label[scheme],
  };
}

/** Diameter of the spot on a shape with this shorter side at rest. */
export function touchSpot(shortest: number): number {
  return Math.min(TOUCH.spot * shortest, TOUCH.spotLimit);
}

/** Strength of the spot on a shape with this longer side. */
export function touchStrength(longest: number): number {
  const { full, weak, least } = TOUCH.strength;
  const share = Math.min(1, Math.max(0, (longest - full) / (weak - full)));
  return 1 + (least - 1) * share;
}

/**
 * Paint over the shape at `r` radii from the middle of a spot of this strength. Each channel takes
 * its own share of white, so the paint is not pure white: colour in levels of 255, and opacity.
 */
export function touchWhite(
  look: TouchLook,
  r: number,
  strength: number,
  even: number
): { color: Rgb; opacity: number } {
  const bell = strength * Math.exp(-(r * r) / (2 * TOUCH.bell ** 2));
  const share = (base: number) =>
    look.even * even + bell * (TOUCH.white.most - TOUCH.white.fall * (base / 255) ** 2);
  const opacity = Math.max(...look.base.map(share));
  const channel = (base: number) =>
    opacity > 0 ? base + (share(base) / opacity) * (255 - base) : 255;
  const [red, green, blue] = look.base;
  return { color: [channel(red), channel(green), channel(blue)], opacity };
}
