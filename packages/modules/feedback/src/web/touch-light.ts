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
export class TouchLight {
  #strength: SpringState = { position: 0, velocity: 0 };
  #size: SpringState = FULL;
  #target = 0;
  /** Seconds since the finger went far. */
  #far: number | null = null;
  /** Seconds since the press and since letting go. */
  #age = 0;
  #gone: number | null = null;
  /** Share of the light that was there when it began, and the size when it was let go. */
  #from = 0;
  #left = 1;
  #on = false;
  #look: TouchLook = touchLook(false, false);

  get on(): boolean {
    return this.#on;
  }

  /** The surface can change under a stationary or fading light. Keep its age and springs. */
  set look(look: TouchLook) {
    this.#look = look;
  }

  press(level: number, longest: number): void {
    const target = level * touchStrength(longest);
    this.#from = this.#on && target > 0 ? Math.min(1, this.strength / target) : 0;
    this.#target = target;
    this.#strength = { position: target, velocity: 0 };
    this.#size = FULL;
    this.#far = null;
    this.#age = 0;
    this.#gone = null;
    this.#on = true;
  }

  /** The finger is this far from the pressed point. The change stays when it comes back. */
  reach(way: number): boolean {
    if (this.#far !== null || this.#gone !== null || !this.#on || way <= TOUCH.far.way)
      return false;
    this.#far = 0;
    return true;
  }

  release(): void {
    if (!this.#on || this.#gone !== null) return;
    this.#strength = { position: this.strength, velocity: 0 };
    this.#left = this.#size.position;
    this.#gone = 0;
  }

  clear(): void {
    this.#on = false;
    this.#gone = null;
  }

  /** Whether the next frame can look different. */
  get moves(): boolean {
    if (!this.#on) return false;
    if (this.#gone !== null || this.#age < 6 * TOUCH.appear) return true;
    const { size, strength } = TOUCH.far;
    return (
      this.#far !== null &&
      !(
        isAtRest(this.#strength, this.#target * strength, AT_REST) &&
        isAtRest(this.#size, size, AT_REST)
      )
    );
  }

  advance(seconds: number): void {
    if (!this.#on) return;
    this.#age += seconds;
    if (this.#gone !== null) {
      this.#strength = advanceSpring(this.#strength, 0, TOUCH.spotSpring, seconds);
      if ((this.#gone += seconds) >= TOUCH.evenStay + TOUCH.evenGo) this.clear();
    } else if (this.#far !== null) {
      const { size, strength, delay } = TOUCH.far;
      const before = this.#far;
      this.#far += seconds;
      // Only the part of the frame after the delay counts, so the frame rate changes nothing.
      const since = Math.max(0, this.#far - Math.max(before, delay));
      const aim = this.#target * strength;
      this.#strength = advanceSpring(this.#strength, aim, TOUCH.spotSpring, since);
      this.#size = advanceSpring(this.#size, size, TOUCH.spotSpring, since);
    }
  }

  get strength(): number {
    if (!this.#on) return 0;
    const shown =
      this.#gone === null ? 1 - (1 - this.#from) * Math.exp(-this.#age / TOUCH.appear) : 1;
    return Math.max(0, this.#strength.position) * shown;
  }

  /** Opacity of the label, and white in it. */
  get label(): { solid: number; white: number } {
    const { label, labelWhite } = this.#look;
    return { solid: 1 - (1 - label) * this.#held, white: labelWhite * this.strength };
  }

  /** 1 while held, then with the spring of the light to 0. */
  get #held(): number {
    if (!this.#on || this.#target <= 0) return 0;
    if (this.#gone === null) return 1;
    return advanceSpring({ position: 1, velocity: 0 }, 0, TOUCH.spotSpring, this.#gone).position;
  }

  /** The white over the fill, for a spot at `x`, `y` on a shape with this shorter side, in CSS px. */
  paint(x: number, y: number, shortest: number): string {
    const { spread, evenStay, evenGo, appear } = TOUCH;
    let size = this.#size.position;
    let even = 1 - (1 - this.#from) * Math.exp(-this.#age / appear);
    if (this.#gone !== null) {
      size = spread.size + (this.#left - spread.size) * Math.exp(-this.#gone / spread.time);
      even = Math.min(1, Math.max(0, (evenStay + evenGo - this.#gone) / evenGo));
    }
    const radius = (touchSpot(shortest) * size) / 2;
    const stops = Array.from({ length: 13 }, (_, i) => {
      const { color, opacity } = touchWhite(
        this.#look,
        i / 4,
        this.strength,
        even * Math.min(1, this.#target * 1e3)
      );
      return `rgb(${color.map((level) => level.toFixed(1)).join(' ')} / ${opacity.toFixed(4)}) ${((i / 12) * 100).toFixed(2)}%`;
    });
    const spot = `radial-gradient(circle ${(3 * radius).toFixed(2)}px at ${x.toFixed(2)}px ${y.toFixed(2)}px, ${stops.join(', ')})`;
    if (!this.#look.filled) return spot;
    // The brighter fill lies under the spot and leaves the rim of 1 px as it is.
    const fill = `rgb(${this.#look.base.map((level) => level.toFixed(1)).join(' ')} / ${even.toFixed(4)})`;
    return `${spot} border-box, linear-gradient(${fill}, ${fill}) content-box`;
  }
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
  if (previous?.color === fill?.color && previous?.tinted === fill?.tinted) return;
  if (fill) glass.set(root, fill);
  else glass.delete(root);
  lights.get(root)?.refresh();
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
  const fill = glass.get(root);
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
const RULE = `[${MARK}]::after{content:"";position:absolute;inset:0;z-index:-1;box-sizing:border-box;padding:1px;border-radius:inherit;background:var(${PAINT});pointer-events:none}`;
// Constructed sheets belong to their document. A shadow root can move to another one.
const sheets = new WeakMap<Document, CSSStyleSheet>();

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
