import {
  TOUCH,
  advanceSpring,
  isAtRest,
  touchLook,
  touchSpot,
  touchStrength,
  touchWhite,
} from '@proto.ui/core';
import type { SpringState, TouchLook } from '@proto.ui/core';

const AT_REST: SpringState = { position: 2e-3, velocity: 2e-2 };
const FULL = { position: 1, velocity: 0 };

/** The course of the light on one part. It holds no element and no clock. */
export function createTouchLight() {
  let intensity: SpringState = { position: 0, velocity: 0 };
  let extent: SpringState = FULL;
  let peak = 0;
  /** Seconds since the finger went far. */
  let farTime: number | null = null;
  /** Seconds since the press and since letting go. */
  let age = 0;
  let gone: number | null = null;
  /** Share of the light that was there when it began, and the size when it was let go. */
  let from = 0;
  let left = 1;
  let on = false;
  let appearance: TouchLook = touchLook(false, false);

  /** 1 while held, then with the spring of the light to 0. */
  function held(): number {
    if (!on || peak <= 0) return 0;
    if (gone === null) return 1;
    return advanceSpring(FULL, 0, TOUCH.spotSpring, gone).position;
  }

  const appear = () => 1 - (1 - from) * Math.exp(-age / TOUCH.appear);

  function brightness(): number {
    if (!on) return 0;
    const shown = gone === null ? appear() : 1;
    return Math.max(0, intensity.position) * shown;
  }

  return {
    get on(): boolean {
      return on;
    },

    /** The surface can change under a stationary or fading light. Keep its age and springs. */
    set look(look: TouchLook) {
      appearance = look;
    },

    press(level: number, longest: number): void {
      const target = level * touchStrength(longest);
      from = on && target > 0 ? Math.min(1, brightness() / target) : 0;
      peak = target;
      intensity = { position: target, velocity: 0 };
      extent = FULL;
      farTime = null;
      age = 0;
      gone = null;
      on = true;
    },

    /** The finger is this far from the pressed point. The change stays when it comes back. */
    reach(way: number): void {
      if (farTime !== null || gone !== null || !on || way <= TOUCH.far.way) return;
      farTime = 0;
    },

    release(): void {
      if (!on || gone !== null) return;
      intensity = { position: brightness(), velocity: 0 };
      left = extent.position;
      gone = 0;
    },

    clear(): void {
      on = false;
      gone = null;
    },

    /** Whether the next frame can look different. */
    get moves(): boolean {
      if (!on) return false;
      if (gone !== null || age < 6 * TOUCH.appear) return true;
      const { size, strength } = TOUCH.far;
      return (
        farTime !== null &&
        !(isAtRest(intensity, peak * strength, AT_REST) && isAtRest(extent, size, AT_REST))
      );
    },

    advance(seconds: number): void {
      if (!on) return;
      age += seconds;
      if (gone !== null) {
        intensity = advanceSpring(intensity, 0, TOUCH.spotSpring, seconds);
        if ((gone += seconds) >= TOUCH.evenStay + TOUCH.evenGo) this.clear();
      } else if (farTime !== null) {
        const { size, strength, delay } = TOUCH.far;
        const before = farTime;
        farTime += seconds;
        // Only the part of the frame after the delay counts, so the frame rate changes nothing.
        const since = Math.max(0, farTime - Math.max(before, delay));
        const aim = peak * strength;
        intensity = advanceSpring(intensity, aim, TOUCH.spotSpring, since);
        extent = advanceSpring(extent, size, TOUCH.spotSpring, since);
      }
    },

    /** Opacity of the label, and white in it. */
    get label(): { solid: number; white: number } {
      const { label, labelWhite } = appearance;
      return { solid: 1 - (1 - label) * held(), white: labelWhite * brightness() };
    },

    /** The white over the fill, for a spot at `x`, `y` on a shape with this shorter side, in CSS px. */
    paint(x: number, y: number, shortest: number): string {
      const { spread, evenStay, evenGo } = TOUCH;
      let size = extent.position;
      let even = appear();
      if (gone !== null) {
        size = spread.size + (left - spread.size) * Math.exp(-gone / spread.time);
        even = Math.min(1, Math.max(0, (evenStay + evenGo - gone) / evenGo));
      }
      const radius = (touchSpot(shortest) * size) / 2;
      const strength = brightness();
      const active = even * Math.min(1, peak * 1e3);
      const stops = Array.from({ length: 13 }, (_, i) => {
        const { color, opacity } = touchWhite(appearance, i / 4, strength, active);
        return `rgb(${color.map((level) => level.toFixed(1)).join(' ')} / ${opacity.toFixed(4)}) ${((i / 12) * 100).toFixed(2)}%`;
      });
      const spot = `radial-gradient(circle ${(3 * radius).toFixed(2)}px at ${x.toFixed(2)}px ${y.toFixed(2)}px, ${stops.join(', ')})`;
      if (!appearance.filled) return spot;
      // The brighter fill lies under the spot and leaves the rim of 1 px as it is.
      const fill = `rgb(${appearance.base.map((level) => level.toFixed(1)).join(' ')} / ${even.toFixed(4)})`;
      return `${spot} border-box, linear-gradient(${fill}, ${fill}) content-box`;
    },
  };
}

type GlassFill = Readonly<{ color: string; tinted: boolean }>;
const glass = new WeakMap<object, GlassFill>();
type ActiveLight = { refresh(): void; unlitColor(): string | undefined };
const lights = new WeakMap<object, ActiveLight>();

/** Only the root motion that currently paints a light needs changes to the optical fill. */
export function watchGlassFill(root: object, light: ActiveLight): () => void {
  lights.set(root, light);
  return () => {
    if (lights.get(root) === light) lights.delete(root);
  };
}

/** A light may lend its own inline colour back for a fresh reading of the cascade. */
export function unlitForeground(root: HTMLElement, css: CSSStyleDeclaration): string {
  return lights.get(root)?.unlitColor() ?? css.color;
}

/** The painter of the glass says which colour its picture has. No CSS property shows it. */
export function setGlassFill(root: object, fill: GlassFill | null): void {
  const previous = glass.get(root);
  const light = lights.get(root);
  // Reading a colour can be slow, so only a light that is on asks for it. The picture behind it is
  // drawn over later, so what is compared is what was read then.
  const next = fill && light ? { color: fill.color, tinted: fill.tinted } : fill;
  if (next) glass.set(root, next);
  else glass.delete(root);
  if (light && (previous?.color !== next?.color || previous?.tinted !== next?.tinted))
    light.refresh();
}

/** Levels of a computed colour that can be seen, or null. */
function levels(color: string): [number, number, number] | null {
  const unit = /^color\(srgb /.test(color) ? 255 : /^rgb/.test(color) ? 1 : 0;
  const [r, g, b, alpha = 1] = (color.replace(/^\w+\((srgb )?/, '').match(/[\d.]+/g) ?? []).map(
    Number
  );
  if (!unit || r === undefined || g === undefined || b === undefined || alpha === 0) return null;
  return [r * unit, g * unit, b * unit];
}

/** What the light does to this root, by the colour that it shows at rest. */
export function readTouchLook(root: object, background: string, dark: boolean): TouchLook {
  const asked = glass.get(root);
  const fill = asked && { color: asked.color, tinted: asked.tinted };
  if (fill) glass.set(root, fill);
  const base = levels(fill?.color ?? background);
  // Greys of the system differ by up to 12 levels between their channels, a tint by far more.
  const tinted = fill ? fill.tinted : !!base && Math.max(...base) - Math.min(...base) > 48;
  return touchLook(dark, tinted, base);
}

/** On the root while its light is on. Its label is then paler than its style asks for. */
export const TOUCH_LIGHT_MARK = 'data-touch-light';
const MARK = TOUCH_LIGHT_MARK;
const PAINT = '--proto-ui-touch-light';
/** Between the fill and the content. The `scale` of the root makes it the frame of this layer. */
const RULE = `[${MARK}]::after{content:"";position:absolute;inset:0;z-index:-1;box-sizing:border-box;padding:1px;border-radius:inherit;corner-shape:inherit;background:var(${PAINT});pointer-events:none}`;
// Constructed sheets belong to their document. A shadow root can move to another one.
const sheets = new WeakMap<Document, CSSStyleSheet>();

/** The light that a root shows now, in its own CSS px, for glass that lies over it. */
export type ShownTouchLight = Readonly<{
  x: number;
  y: number;
  radius: number;
  stops: ReadonlyArray<Readonly<{ at: number; color: string }>>;
  /** The brighter fill under the spot. It leaves the outermost 1 px as it is. */
  fill: string | null;
}>;

/** Reads back what `paint` wrote on this root. */
export function shownTouchLight(root: HTMLElement): ShownTouchLight | null {
  if (!root.hasAttribute(MARK)) return null;
  const text = root.style.getPropertyValue(PAINT);
  const [, radius, x, y] = /circle (\S+)px at (\S+)px (\S+)px/.exec(text) ?? [];
  if (y === undefined) return null;
  return {
    x: Number(x),
    y: Number(y),
    radius: Number(radius),
    stops: [...text.matchAll(/(rgb\([^)]*\)) ([\d.]+)%/g)].map(([, color, at]) => ({
      at: Number(at) / 100,
      color: color!,
    })),
    fill: /linear-gradient\((rgb\([^)]*\))/.exec(text)?.[1] ?? null,
  };
}

/** Shows this paint on the root, or takes it away. */
export function showTouchLight(root: HTMLElement | SVGElement, paint: string | null): void {
  if (paint === null) {
    root.removeAttribute(MARK);
    root.style.removeProperty(PAINT);
    return;
  }
  const doc = root.ownerDocument;
  const Sheet = doc.defaultView?.CSSStyleSheet;
  // A disconnected element may have neither a document nor a shadow root as its tree root.
  const scope = root.getRootNode() as Node & Partial<DocumentOrShadowRoot>;
  if (!Sheet?.prototype.replaceSync || !scope.adoptedStyleSheets) return;
  let sheet = sheets.get(doc);
  if (!sheet) {
    sheet = new Sheet();
    sheet.replaceSync(RULE);
    sheets.set(doc, sheet);
  }
  if (!scope.adoptedStyleSheets.includes(sheet))
    scope.adoptedStyleSheets = [...scope.adoptedStyleSheets, sheet];
  root.style.setProperty(PAINT, paint);
  if (!root.hasAttribute(MARK)) root.setAttribute(MARK, '');
}
