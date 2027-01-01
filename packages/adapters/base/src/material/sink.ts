import { GlassSampling } from './glass-sampling';
import { advanceSpring } from '@proto.ui/core';
import type { EffectsPort, MaterialCandidate, Spring, SpringState } from '@proto.ui/core';
import type { VisualFeedbackFrame, VisualFeedbackSink } from '@proto.ui/module-feedback';
import {
  resolveMaterialPolicy,
  type Rgba as OpaqueRgba,
} from '@proto.ui/module-feedback/internal/shared-policy';
import { LIQUID_GLASS_OPTICS as K } from './liquid-glass-optics.generated';
import {
  TOUCH_LIGHT_MARK,
  meltOutline,
  offerMorphPaint,
  setGlassFill,
} from '@proto.ui/module-feedback/web';
import type {
  MorphField,
  MorphPainter,
  MorphShape,
  MorphStage,
} from '@proto.ui/module-feedback/web';
import { paintArrow } from '@proto.ui/module-positioning/web';
import { runAllSteps } from '../host/synchronous-steps';
import { observeMaterialGeometry } from './geometry-watch';
import { composeFlatBackdrop, isBlurred } from './flat-boxes';
import { createContentLens, type ContentBend } from './content-lens';
import { createLensLabels, type LensLabels } from './lens-labels';
import { canHoldGlassLayer, createGlassLayer, createOutlineShadow } from './glass-layer';
import { glassBody } from './glass-outline';
import type { LiveGlassShape } from './live-filter';
import { liveGlassFilter, seesLiveBackdrop } from './live-glass';
import {
  acquireGlassProgram,
  glassReach,
  frostedShadow,
  regularShadow,
  type GlassFrame,
  type GlassPaint,
} from './glass-program';
import { setPaintedGlass, watchPaintedGlass } from './painted-glass';
import { resolveWebMaterialPreferences, type WebMaterialPreferences } from './preferences';
import {
  inspectCanvasBackdrop,
  type CanvasBackdropFrame,
  type CanvasBackdropLease,
} from './source';
import {
  resolveMaterialStyle,
  resolvePaletteColor,
  resolveRestFill,
  rgbaCss,
  type MaterialPaletteSource,
} from '@proto.ui/module-feedback/internal/style';

export type WebMaterialOptions = {
  source: CanvasBackdropLease;
  palette: MaterialPaletteSource;
  preferences?: WebMaterialPreferences;
};

const rgbOf = (color: readonly number[]) =>
  color
    .slice(0, 3)
    .map((part) => Math.round(part * 255))
    .join(' ');
const PROFILE = 'liquid-glass-scene';
type LiquidGlass = Extract<MaterialCandidate, { intent: 'liquid-glass' }>;
const COVER = '--pui-glass-cover';
/** The fill of a fresh drop: this share of the way from the mean of its glass to white or black, as on iOS 26.2. */
const FRESH = { light: { share: 0.55, end: 1 }, dark: { share: 0.15, end: 0 } };
/** Mean colour of the solid pixels in a square of a drawing. */
function meanColour(context: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const side = Math.max(1, Math.round(size));
  const { data } = context.getImageData(
    Math.round(x - side / 2),
    Math.round(y - side / 2),
    side,
    side
  );
  const sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 250) continue;
    count++;
    for (let part = 0; part < 3; part++) sum[part]! += data[i + part]! / 255;
  }
  return count ? sum.map((part) => part / count) : null;
}
/** Less than one step of an 8 bit colour. */
const COVERED = 0.003;
/** How long the last picture outlives the glass, in ms. A reason that is still there then lasts. */
const HOLD = 250;
/** What the policy says while a part or its scene is being moved, resized, redrawn or closed. */
const PASSING = new Set([
  'source-lease-unavailable-or-mismatched',
  'geometry-or-provider-budget-unavailable',
  'webgl2-unavailable',
]);
/** The rings of an authored style stay, such as the one that marks focus; only its shadow is replaced. */
const RINGS = ['--pui-ring-offset-shadow', '--pui-ring-shadow'].map(
  (name) => `var(${name}, 0 0 #0000)`
);

/** The colours in the value of a shadow. */
const COLOUR = /#[\da-f]+|[a-z]+\([^()]*\)/gi;

const shadowCss = (
  { shape, color }: Readonly<{ shape: string; color: readonly number[] }>,
  alpha: string
) => `${shape} rgb(${color.map((channel) => channel.toFixed(1)).join(' ')} / ${alpha})`;

/** The mean colour of a picture whose edge can be clear, from its middle. */
function meanColor(picture: HTMLCanvasElement): string {
  const canvas = picture.ownerDocument.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  const { width, height } = picture;
  context.drawImage(picture, 0.3 * width, 0.3 * height, 0.4 * width, 0.4 * height, 0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${red}, ${green}, ${blue})`;
}

/** How much smaller the lens shows its backdrop while the part has this size, as reading distances. */
function lensView(
  candidate: MaterialCandidate | null,
  size: number
): readonly [number, number] | undefined {
  if (candidate?.intent !== 'liquid-glass' || !candidate.minify) return undefined;
  const { x, y, rest } = candidate.minify;
  const growth = (size - 1) / (1 / rest - 1);
  // A thin lens begins with the picture as it is and shrinks it as it grows. In Apple's slow film of
  // a tab the picture is still at its smallest while the lens loses its first quarter of growth.
  if (candidate.thickness) {
    const share = Math.min(1, Math.max(0, growth) / 0.75);
    return [1 / (1 - (1 - x) * share), 1 / (1 - (1 - y) * share)];
  }
  // Fitted to seven pictures of Apple's switch: the height follows the growth, the width half of it.
  const tall = Math.min(1, Math.max(0.25, y * growth));
  return [1 / (1 - ((1 - x) / (1 - y)) * (1 - tall)), 1 / tall];
}

/** How far the edge of a melting glass shifts its content, in px. */
const CONTENT_REACH = 28;

/** The bend of glass at the edge of an outline that is given as distances. */
function bendAtOutline(
  { x, y, step, columns, rows, values }: MorphField,
  { panel, scale, bend, haze }: MorphShape,
  at: Readonly<{ x: number; y: number }>
): ContentBend {
  const reach = Math.min(CONTENT_REACH, 1.1 * bend) / scale;
  const read = (px: number, py: number) => {
    const across = Math.min(columns - 1.001, Math.max(0, (px - x) / step));
    const down = Math.min(rows - 1.001, Math.max(0, (py - y) / step));
    const [i, j] = [Math.floor(across), Math.floor(down)];
    const [u, v] = [across - i, down - j];
    const k = j * columns + i;
    const upper = values[k]! + (values[k + 1]! - values[k]!) * u;
    const lower = values[k + columns]! + (values[k + columns + 1]! - values[k + columns]!) * u;
    return upper + (lower - upper) * v;
  };
  const margin = 4;
  return {
    x: (panel.x - margin - at.x) / scale,
    y: (panel.y - margin - at.y) / scale,
    width: (panel.width + 2 * margin) / scale,
    height: (panel.height + 2 * margin) / scale,
    step: 3 / scale,
    most: reach,
    blur: haze,
    from(px, py, shift) {
      const [X, Y] = [at.x + px * scale, at.y + py * scale];
      const value = read(X, Y);
      shift[0] = shift[1] = 0;
      if (-value >= bend) return;
      const right = read(X + step, Y) - read(X - step, Y);
      const down = read(X, Y + step) - read(X, Y - step);
      const steep = Math.hypot(right, down);
      if (steep < 1e-4) return;
      const depth = -value / Math.min(1, Math.max(0.4, steep / (2 * step)));
      const near = Math.min(1, Math.max(0, 1 - depth / bend));
      const way = (reach * (1 - Math.sqrt(1 - near * near))) / steep;
      shift[0] = -right * way;
      shift[1] = -down * way;
    },
  };
}

/**
 * Paints the glass of one part over the visible canvas of its scene. The picture is on a canvas under
 * the content, or the background of the part if that cannot hold one. It takes no events and no room.
 * Everything else stays with the ordinary style, which is also the complete opaque fallback.
 */
export function createWebMaterialSink(
  host: HTMLElement,
  effects: EffectsPort,
  options: WebMaterialOptions
): VisualFeedbackSink {
  let last: VisualFeedbackFrame | null = null;
  let document = host.ownerDocument;
  let binding: VisualFeedbackSink | null = null;
  let operations = 0;
  let rebinding = false;
  let retired = false;
  // Who owns the paint belongs to the part, not to the document that it is in.
  const foreignPaint = new Set<string>();
  const revisions = { source: -1, palette: -1 };

  function bind() {
    // Releasing the old binding may commit a newer frame; the end of this call replays it.
    if (rebinding) return;
    rebinding = true;
    const operation = ++operations;
    try {
      const previous = binding;
      binding = null;
      previous?.release(last?.view ?? 0);
      if (retired || operations !== operation) return;
      document = host.ownerDocument;
      const next = bindDocument(host, effects, options, foreignPaint, revisions, () => {
        if (!retired && host.ownerDocument !== document) bind();
      });
      if (retired || operations !== operation) return void next.release(last?.view ?? 0);
      binding = next;
    } finally {
      rebinding = false;
    }
    if (last) binding?.commit(last);
  }
  bind();
  return {
    commit(frame) {
      if (retired) return;
      if (![frame.view, frame.revision].every((value) => Number.isSafeInteger(value) && value >= 0))
        throw new Error('Invalid material frame identity');
      if (last && (frame.view !== last.view || frame.revision <= last.revision))
        throw new Error('Stale or cross-view material frame');
      last = frame;
      if (!binding || host.ownerDocument !== document) bind();
      else binding.commit(frame);
    },
    release(view) {
      if (retired || (last && last.view !== view)) return;
      retired = true;
      operations++;
      const previous = binding;
      binding = null;
      previous?.release(view);
    },
  };
}

/** What one look at the part allows. `ordinary` leaves the authored style alone. */
type Admission =
  | Readonly<{ kind: 'ordinary'; reason?: string; passing?: boolean }>
  | Readonly<{ kind: 'fallback'; fill: OpaqueRgba; reason: string; passing: boolean }>
  | Readonly<{
      /** The browser draws the glass over what it paints behind the part. */
      kind: 'live';
      fill: OpaqueRgba;
      shape: LiveGlassShape;
      /** Why no script can read the backdrop. */
      reason: string;
      look: string;
      colors: string;
      key: string;
      hairline: boolean;
      veil: ReturnType<typeof resolveRestFill>;
      notes: readonly string[];
    }>
  | Readonly<{
      kind: 'glass';
      fill: OpaqueRgba;
      frame: GlassFrame;
      place: Extract<ReturnType<typeof inspectCanvasBackdrop>, { valid: true }>;
      revision: number;
      /** The part and its look. A picture of another revision of the source may stay until the next one. */
      look: string;
      /** The authored colours that the picture stands for. */
      colors: string;
      /** Everything that decides the pixels. */
      key: string;
      hairline: boolean;
      /** The style fill, if it fades over the glass. */
      veil: ReturnType<typeof resolveRestFill>;
      notes: readonly string[];
      /** The colour and the growth under the lens of what it bends over it, if it does, and the share of its full size at rest. */
      labels: Readonly<{ ink: string; grow: number; rest: number }> | null;
    }>;

function bindDocument(
  host: HTMLElement,
  effects: EffectsPort,
  options: WebMaterialOptions,
  foreignPaint: Set<string>,
  revisions: { source: number; palette: number },
  adopted: () => void
): VisualFeedbackSink {
  const document = host.ownerDocument;
  const window = document.defaultView;
  if (!window) throw new Error('Material owner document unavailable');
  const sampling = new GlassSampling();
  const preferences = resolveWebMaterialPreferences(options.preferences, window);
  const program = acquireGlassProgram(document, () => refresh());
  let retired = false;
  let last: VisualFeedbackFrame | null = null;
  let desiredTokens: readonly string[] = [];
  let ownStyle: string | null = null;
  let ownTokens: string | null = null;
  let painting = false;
  let again = false;
  type Picture = HTMLImageElement | HTMLCanvasElement;
  type Ticket = { look: string; colors: string; key: string; image?: Picture };
  /** The canvas that shows the glass, if the part can hold one. */
  let layer: ReturnType<typeof createGlassLayer> | undefined;
  /** The arrow beside the anchor is part of the glass, if the part can show it. */
  const pointer = paintArrow(host, () => queueMicrotask(() => refresh()));
  let outlined: ReturnType<typeof createOutlineShadow> | undefined;
  let painted: Ticket | null = null;
  let pending: Ticket | null = null;
  /** The other glasses that this one refracts. */
  let under: readonly Element[] = [];
  /** How much of the style fill lies over the glass. */
  let cover: SpringState = { position: 0, velocity: 0 };
  /** The picture holds the fill, so each step of the fade needs a new one and nothing else fades. */
  let emerging = false;
  /** Whether the part has shown its own fill since it was last hidden. */
  let filled = true;
  let fading: { to: 0 | 1; spring: Spring; since: number; frame: number } | null = null;
  /** The glass that nobody asks for any more, until the fill covers it. */
  let leaving: LiquidGlass | null = null;
  /** The style with the glass, and the one before or after it. */
  let glassTokens: readonly string[] = [];
  let restTokens: readonly string[] = [];
  /** The last picture kept its glass although the style of this moment has no opaque fill. */
  let borrowed = false;
  /** Since when the picture stays although the part could not be drawn now. */
  let held: number | null = null;
  let holding: number | undefined;
  /** A picture that did not decode is not asked for again with the same inputs. */
  let failed: string | null = null;
  let paints = 0;
  /** Another layer shows this glass now, in an outline that changes with every frame. */
  let melting = false;
  let shadow: GlassPaint['shadow'] = null;
  /** What lies over this lens, and how it shows it. */
  let labels: LensLabels | null | undefined;
  let bend: { radius: number; ink: string; grow: number; rest: number; veil: boolean } | null =
    null;

  const owned = new Map<string, { before: [string, string]; applied: [string, string] }>();
  const reported = new Map<string, { before?: string; applied?: string }>();
  const inline = (name: string): [string, string] => [
    host.style.getPropertyValue(name),
    host.style.getPropertyPriority(name),
  ];
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((value, index) => value === b[index]);

  function own(name: string, value: string) {
    const current = inline(name);
    const prior = owned.get(name);
    const before = prior && same(current, prior.applied) ? prior.before : current;
    if (current[0] !== value || current[1]) host.style.setProperty(name, value);
    owned.set(name, { before, applied: inline(name) });
  }
  /** Shows what lies over the lens as the lens bends it. It grows with the glass that comes out. */
  function bendLabels() {
    if (!bend || !labels || !painted) return;
    const { radius, ink, grow, rest, veil } = bend;
    labels.update({
      lens: host.getBoundingClientRect(),
      radius,
      full: host.offsetHeight / rest,
      grow,
      share: veil ? 1 - cover.position : 1,
      ink,
      ground: () => meanColor(painted!.image as HTMLCanvasElement),
      plain: window!.getComputedStyle(host.parentElement ?? host).color,
    });
  }
  function restore() {
    painted = null;
    leaving = null;
    if (fading) window!.cancelAnimationFrame(fading.frame);
    fading = null;
    setGlassFill(host, null);
    setPaintedGlass(host, null);
    bend = null;
    labels?.clear();
    layer?.remove();
    outlined?.remove();
    pointer.paints = false;
    for (const [name, value] of owned)
      if (!same(inline(name), value.applied)) foreignPaint.add(name);
      else if (value.before[0]) host.style.setProperty(name, ...value.before);
      else host.style.removeProperty(name);
    owned.clear();
  }
  /** Whether someone else writes the background of this part. It then stays theirs until they clear it. */
  function painterChanged() {
    for (const name of foreignPaint) if (!inline(name)[0]) foreignPaint.delete(name);
    for (const [name, prior] of owned)
      if (!same(inline(name), prior.applied)) foreignPaint.add(name);
    return (
      foreignPaint.size > 0 ||
      ['background-color', 'background-image', 'backdrop-filter'].some(
        (name) => inline(name)[0] !== '' && !owned.has(name)
      )
    );
  }
  function report(key: string, value: string | undefined) {
    const current = host.dataset[key];
    const old = reported.get(key);
    const before = old && current === old.applied ? old.before : current;
    if (value === undefined) delete host.dataset[key];
    else if (current !== value) host.dataset[key] = value;
    reported.set(key, { before, applied: value });
  }
  function clearReports() {
    for (const [key, value] of reported)
      if (host.dataset[key] === value.applied) {
        if (value.before === undefined) delete host.dataset[key];
        else host.dataset[key] = value.before;
      }
    reported.clear();
  }
  function style(tokens: readonly string[]) {
    if (same(tokens, desiredTokens)) return;
    desiredTokens = [...tokens];
    effects.queueStyle({ kind: 'tw', tokens: [...tokens] });
    effects.requestFlush();
  }
  function current() {
    if (retired) return false;
    if (host.ownerDocument === document) return true;
    adopted();
    return false;
  }

  /** Reads everything that decides whether and how this part is glass. Paints nothing. */
  function admit(frame: VisualFeedbackFrame, room = 0): Admission {
    if (!frame.material.slot) return { kind: 'ordinary' };
    const palette = options.palette.current();
    if (
      !Number.isSafeInteger(palette.revision) ||
      palette.revision < Math.max(0, revisions.palette)
    )
      return { kind: 'ordinary', reason: 'palette-revision-stale', passing: true };
    revisions.palette = palette.revision;
    if (painterChanged()) return { kind: 'ordinary', reason: 'external-paint-conflict' };
    const { tokens } = frame.style;
    const candidates =
      leaving && !frame.material.candidates.length ? [leaving] : frame.material.candidates;
    const candidate = candidates.length === 1 ? candidates[0]! : null;
    const tinted = candidate?.intent === 'liquid-glass' && candidate.tint === 'style-fill';
    // WCAG asks nothing of the label of an inactive control. The fill of tinted glass is its
    // opaque fallback, at most a little darker, so refusing it would not help the label.
    const inactive = host.matches(':disabled, [aria-disabled="true"]');
    // The colour of bent labels is that of a selected control, with its icon.
    const accent = candidate?.intent === 'liquid-glass' && !!candidate.labels;
    const contrast = inactive ? 1 : tinted || accent ? 3 : 4.5;
    const read = (of: readonly string[]) => resolveMaterialStyle(of, palette.colors, contrast);
    const plain = read(tokens);
    // The rest style may be see-through. It comes just before the glass is given up, or after it.
    borrowed = !!painted && !plain.fill && !leaving;
    const resolved = painted && !plain.fill ? read(glassTokens) : plain;
    const { fill, foreground } = resolved;
    if (
      resolved.provenance !== 'post-patch-complete' ||
      !fill ||
      !foreground ||
      resolved.competingPaint.length
    )
      return { kind: 'ordinary', reason: 'unresolved-owned-opaque-fallback' };
    // A framework may apply the style later. Geometry read before that belongs to the old style.
    const applied = (host.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);
    if (applied.length !== tokens.length || !tokens.every((token) => applied.includes(token)))
      return { kind: 'ordinary', reason: 'final-style-host-commit-pending', passing: true };
    for (let node: Element | null = host; node; node = node.parentElement) {
      const css = window!.getComputedStyle(node);
      if (
        (css.filter && css.filter !== 'none' && !(node === host && isBlurred(css))) ||
        (css.mixBlendMode && css.mixBlendMode !== 'normal')
      )
        return { kind: 'ordinary', reason: 'external-compositing-unavailable', passing: true };
    }
    const css = window!.getComputedStyle(host);
    const prefs = preferences.current();
    const text = resolvePaletteColor(css.color, {});
    // Forced colours replace the text colour; the policy below then keeps the opaque fallback.
    const forced = prefs.forcedColors === 'active' && css.forcedColorAdjust === 'auto';
    // On its way to another colour the label has neither; its end is what the style asks for. The
    // light under a finger makes it paler and gives it back.
    const recolouring =
      host.hasAttribute(TOUCH_LIGHT_MARK) ||
      running().some((animation) => (animation as CSSTransition).transitionProperty === 'color');
    // Glass that leaves already has the text colour of the style that comes after it.
    if (
      !forced &&
      !recolouring &&
      !leaving &&
      !text?.every((value, i) => Math.abs(value - foreground[i]!) <= 1 / 255)
    )
      return { kind: 'ordinary', reason: 'external-foreground-mismatch', passing: true };

    const corners = [
      css.borderTopLeftRadius,
      css.borderTopRightRadius,
      css.borderBottomRightRadius,
      css.borderBottomLeftRadius,
    ];
    const round = corners.every(
      (corner) => corner === corners[0] && /^\d+(\.\d+)?px$/.test(corner)
    );
    // Such a box is larger than the radius of its corner, by the same factor that the style used.
    const continuous =
      css.getPropertyValue('corner-top-left-shape') === `superellipse(${K.cornerCssShape})`;
    const shown = host.getBoundingClientRect();
    const dpr = window!.devicePixelRatio;
    const colors = JSON.stringify([fill, foreground]);
    // Nobody asks for glass now, so what lies behind the part does not matter.
    if (!candidates.length) {
      report('materialIntent', undefined);
      report('materialMotion', undefined);
      const reason = 'no-active-material-candidate';
      // A part that closes withdraws its glass before it is gone, and keeps its colours.
      // Once the fill covers the glass there is nothing left to keep.
      const passing = painted?.colors === colors && cover.position !== 1;
      return { kind: 'fallback', fill, reason, passing };
    }
    const source: CanvasBackdropFrame | null = options.source.current();
    const variant = (candidate?.intent === 'liquid-glass' && candidate.variant) || 'regular';
    const view = lensView(candidate, shown.width / (host.offsetWidth || shown.width));
    const place = inspectCanvasBackdrop(
      host,
      source,
      ({ width, height }) => glassReach(width, height, variant, view) + room,
      // A held lens may lie over one glass anywhere below; z-layered deck siblings
      // (e.g. stacked notification banners) may composite strictly lower sibling glass cards.
      variant === 'lens' ? true : { siblings: 4 },
      source?.scope ?? options.source.scope
    );
    const rect = place.valid ? place.target : shown;
    under = place.valid ? place.glasses : [];
    const newest =
      !!source && Number.isSafeInteger(source.revision) && source.revision >= revisions.source;
    if (newest) revisions.source = source.revision;
    // A box that covers the part needs no scene.
    const fresh = newest || (place.valid && place.covered);
    // The box is measured as it is shown; its corners are read as they were laid out.
    const larger = place.valid ? Math.min(...place.scale) : 1;
    const outline = pointer.paints ? pointer.arrow : null;
    const arrow = outline && {
      ...outline,
      at: larger * outline.at,
      width: larger * outline.width,
      height: larger * outline.height,
      radius: larger * outline.radius,
    };
    const body = glassBody({ width: rect.width, height: rect.height, ...(arrow ? { arrow } : {}) });
    const radius = round
      ? // CSS first fits the box of the corner into the part. The outline lies inside that box.
        Math.min(larger * parseFloat(corners[0]!), body.width / 2, body.height / 2) /
        (continuous ? K.cornerCssBox : 1)
      : NaN;
    const plainGlass =
      candidate?.intent === 'liquid-glass' &&
      (variant === 'regular' || variant === 'frosted') &&
      !tinted &&
      !candidate.minify;
    const live = !place.valid && round && plainGlass && seesLiveBackdrop(host, place.reason);
    const refusal =
      !program.ready && !live
        ? 'webgl2-unavailable'
        : palette.scheme
          ? undefined
          : 'scheme-missing';
    const policy = resolveMaterialPolicy({
      slot: frame.material.slot,
      candidates,
      finalStyle: resolved,
      geometry: { width: rect.width, height: rect.height, radius, dpr, axisAligned: round },
      preferences: prefs,
      source:
        source || place.valid || live
          ? {
              kind: 'in-app-backdrop',
              current: live || (fresh && place.valid),
              sameScope: live || place.valid,
              excludesOwnOutput: live || place.valid,
            }
          : null,
      provider: {
        backend: 'self-optical',
        profile: PROFILE,
        ready: !refusal,
        ...(refusal ? { refusal } : {}),
        sourceKind: 'in-app-backdrop',
        staticSupported: true,
        // Pressed glass has not been measured yet.
        pressDeformationSupported: false,
        fadeSupported: true,
        variants: ['regular', 'clear', 'frosted', 'lens'],
        styleTintVariants: ['regular'],
        tones: [],
        maxSurfacePixels: 2048 * 2048,
      },
    });
    report('materialIntent', policy.requestedIntent ?? undefined);
    report('materialMotion', policy.effectiveMotion ?? undefined);
    const level = preferences.level?.() ?? 'full';
    const density =
      level === 'off'
        ? sampling.configure()
        : sampling.configure(preferences.quality?.(), preferences.adaptive?.());
    const outputDpr = (level === 'light' ? Math.min(dpr, 1) : dpr) * density;
    if (level === 'off' && policy.requestedIntent)
      return { kind: 'fallback', fill, reason: 'glass-level-off', passing: false };
    const glass = candidate?.intent === 'liquid-glass' ? candidate : null;
    if (live && policy.decision === 'eligible' && palette.scheme) {
      // The filter lies in the box as it was laid out; the browser scales the result.
      const [width, height] = [host.offsetWidth, host.offsetHeight];
      const box = parseFloat(corners[0]!);
      const own = glassBody({ width, height, ...(outline ? { arrow: outline } : {}) });
      const shape = {
        width,
        height,
        radius: Math.min(box, own.width / 2, own.height / 2) / (continuous ? K.cornerCssBox : 1),
        ...(continuous ? { continuous } : {}),
        ...(outline ? { arrow: outline } : {}),
        ...(variant === 'frosted' ? { frosted: true } : {}),
        dpr: outputDpr,
        scheme: palette.scheme,
        plate: rgbaCss(fill),
      };
      const look = JSON.stringify([frame.view, 'live', shape]);
      return {
        kind: 'live',
        fill,
        shape,
        reason: place.reason,
        look,
        colors,
        key: look,
        hairline: tokens.includes('border-border'),
        veil: glass?.fade ? (resolveRestFill(restTokens, palette.colors) ?? fill) : null,
        notes: policy.diagnostics,
      };
    }
    if (policy.decision !== 'eligible' || !place.valid || !glass || !palette.scheme)
      return {
        kind: 'fallback',
        fill,
        reason: !place.valid ? place.reason : (policy.diagnostics[0] ?? 'material-unavailable'),
        passing: PASSING.has(policy.diagnostics[0]!),
      };
    const optical: GlassFrame = {
      source: source!,
      bounds: place.bounds,
      width: rect.width,
      height: rect.height,
      radius,
      ...(continuous ? { continuous } : {}),
      ...(arrow ? { arrow } : {}),
      dpr: outputDpr,
      density,
      ratio: source?.ratio ?? dpr,
      variant,
      zoom: larger,
      ...(view ? { view } : {}),
      ...(glass.thickness ? { thin: true } : {}),
      scheme: palette.scheme,
      ...(tinted ? { tint: [fill[0], fill[1], fill[2]] as const } : {}),
    };
    // Lets a picture outlive a move, a resize or a new source, but not a change of its appearance.
    const { scheme, tint } = optical;
    const look = JSON.stringify([frame.view, variant, glass.thickness, scheme, tint]);
    return {
      kind: 'glass',
      fill,
      frame: optical,
      place,
      revision: place.covered ? 0 : source!.revision,
      look,
      colors,
      key: JSON.stringify([
        look,
        place.covered ? place.reason : source!.revision,
        place.signature,
        { ...optical, source: null },
      ]),
      // The rim takes the place of the neutral hairline that separates the opaque fallback.
      hairline: tokens.includes('border-border'),
      notes: policy.diagnostics,
      labels: glass.labels
        ? { ink: rgbaCss(foreground), grow: glass.labels.grow, rest: glass.minify?.rest ?? 1 }
        : null,
      veil: glass.fade ? (resolveRestFill(restTokens, palette.colors) ?? fill) : null,
    };
  }

  /** The animations of the part itself that come to an end. */
  function running() {
    return (host.getAnimations?.() ?? []).filter(
      (animation) =>
        animation.playState === 'running' &&
        Number.isFinite(animation.effect?.getComputedTiming().endTime)
    );
  }
  function settle() {
    held = null;
    window!.clearTimeout(holding);
    holding = undefined;
  }
  /** Keeps the last picture while its reason passes. Says no once the reason lasts. */
  function hold(reason: string) {
    if (!painted) return false;
    held ??= window!.performance.now();
    if (window!.performance.now() - held >= HOLD && !running().length) return false;
    holding ??= window!.setTimeout(() => {
      holding = undefined;
      refresh();
    }, HOLD);
    report('materialNotes', `picture-held ${reason}`);
    return true;
  }
  /** Notes whether the fill gets on the screen. A panel that opens asks for its glass before that. */
  function see() {
    const visible = () => host.checkVisibility?.() ?? true;
    filled &&= visible();
    if (filled) return;
    const next = (then: () => void) => window!.requestAnimationFrame(then);
    next(() =>
      next(() => {
        if (current() && last && !last.material.candidates.length) filled = visible();
      })
    );
  }
  function ordinary(reason?: string) {
    pending = null;
    settle();
    restore();
    if (last) style(last.style.tokens);
    clearReports();
    if (reason) {
      report('materialQuality', 'unavailable');
      report('materialReason', reason);
    }
  }
  function fallback(fill: OpaqueRgba, reason: string) {
    pending = null;
    settle();
    restore();
    own('background-color', rgbaCss(fill));
    own('background-image', 'none');
    report('materialQuality', 'opaque-fallback');
    report('materialReason', reason);
    for (const key of ['materialBackend', 'materialProfile', 'materialSource', 'materialNotes'])
      report(key, undefined);
  }
  /** The shadow of a part with an arrow. Says no for a box, which has the one of the style. */
  function castOutline(
    dpr: number,
    { radius, continuous, zoom = 1 }: Pick<GlassFrame, 'radius' | 'continuous' | 'zoom'>,
    cast: Pick<GlassPaint, 'shadow' | 'line'>
  ) {
    const { arrow } = pointer;
    if (!arrow || !pointer.paints || (outlined ??= createOutlineShadow(host)) === null) {
      outlined?.remove();
      return false;
    }
    // Laid out sizes, because the canvas is scaled with the part.
    const { offsetWidth: width, offsetHeight: height } = host;
    outlined.show(
      { width, height, radius: radius / zoom, ...(continuous ? { continuous } : {}), arrow },
      dpr,
      cast
    );
    return true;
  }
  /** `image` is the picture once it is decoded. Until then its mean colour lies under it. */
  function install(
    admission: Extract<Admission, { kind: 'glass' }>,
    paint: GlassPaint,
    image: Picture | null
  ) {
    shadow = paint.shadow;
    const { veil } = admission;
    if (veil) own(COVER, String(cover.position));
    const rgb = veil && rgbOf(veil);
    const solid = veil?.[3] ?? 1;
    if (owned.has('backdrop-filter')) own('backdrop-filter', 'none');
    const direct = image && image === layer?.canvas;
    const color = direct ? undefined : paint.color;
    setGlassFill(host, {
      get color() {
        return color ?? meanColor(image as HTMLCanvasElement);
      },
      tinted: !!admission.frame.tint,
    });
    if (direct) {
      const css = window!.getComputedStyle(host);
      own('background-image', 'none');
      // The fill lies under the canvas, which fades. At the edge it must be gone with the fade.
      own(
        'background-color',
        veil && !emerging
          ? `rgb(${rgb} / calc(${solid} * min(1, 1000 * var(${COVER}))))`
          : 'transparent'
      );
      layer!.show(css, veil && !emerging ? `calc(1 - var(${COVER}))` : '1');
    } else {
      layer?.remove();
      own(
        'background-image',
        (veil ? `linear-gradient(rgb(${rgb} / calc(${solid} * var(${COVER}))) 0 0), ` : '') +
          `url("${paint.image}")`
      );
      // A see-through fill hides nothing, so the mean colour would flash under it.
      const bare = image || (solid < 1 && cover.position === 1);
      own('background-color', bare ? 'transparent' : paint.color);
      own('background-origin', 'border-box');
      own('background-clip', 'border-box');
      own('background-size', '100% 100%');
      own('background-repeat', 'no-repeat');
    }
    const shadows = [...RINGS];
    const { frame: optical } = admission;
    const cast = castOutline(optical.dpr * (optical.zoom ?? 1), optical, paint)
      ? []
      : [
          paint.line ? { shape: '0 0 0 1px', color: [0, 0, 0], alpha: paint.line } : null,
          paint.shadow,
        ];
    for (const part of cast) {
      if (!part) continue;
      const share = part.alpha.toFixed(4);
      shadows.push(shadowCss(part, veil ? `calc(${share} * (1 - var(${COVER})))` : share));
    }
    // The shadow of the style goes and comes back with its fill.
    if (veil)
      shadows.push(
        window!
          .getComputedStyle(host)
          .getPropertyValue('--pui-shadow')
          .replace(COLOUR, `color-mix(in srgb, $& calc(100% * var(${COVER})), transparent)`)
      );
    own('box-shadow', shadows.filter(Boolean).join(', '));
    if (admission.hairline) own('border-color', 'transparent');
    report('materialQuality', 'self-optical');
    report('materialReason', 'rendered');
    report('materialNotes', noted(admission));
    report('materialBackend', 'self-optical');
    report('materialProfile', PROFILE);
    report('materialSource', admission.place.reason);
    report('materialSourceRevision', String(admission.revision));
    publish(admission, paint, image);
  }

  function publish(
    admission: Extract<Admission, { kind: 'glass' }>,
    paint: GlassPaint,
    image: Picture | null
  ) {
    report('materialFrame', String(++paints));
    // No glass may lie over a lens, so a third layer stays refused.
    if (admission.frame.variant !== 'lens')
      setPaintedGlass(host, { image, color: paint.color || 'transparent' });
  }

  function noted({ notes, labels: asked }: Extract<Admission, { kind: 'glass' }>) {
    return [...notes, ...(asked && !labels ? ['labels-unavailable'] : [])].join(' ') || undefined;
  }
  /** Lets the style fill fade away from the glass that is asked for, or over the one that is not. */
  function fade() {
    const glass = leaving ?? last?.material.candidates[0];
    if (glass?.intent !== 'liquid-glass' || !glass.fade || !painted) return;
    // The fill hides a first picture until that is decoded.
    if (!leaving && pending === painted) return;
    const to = leaving ? 1 : 0;
    if (fading ? fading.to === to : cover.position === to) return;
    if (fading) window!.cancelAnimationFrame(fading.frame);
    fading = {
      to,
      spring: glass.fade[leaving ? 'out' : 'in'],
      since: window!.performance.now(),
      frame: window!.requestAnimationFrame(step),
    };
  }
  function step() {
    if (!current() || !fading) return;
    const now = window!.performance.now();
    const { to, spring, since } = fading;
    const next = advanceSpring(cover, to, spring, Math.max(0, now - since) / 1000);
    const there =
      preferences.current().reducedMotion !== 'no-preference' ||
      (to ? next.position >= 1 - COVERED : next.position <= COVERED);
    cover = there ? { position: to, velocity: 0 } : next;
    // A change that someone else has made to the style must still be noticed.
    const mine = host.getAttribute('style') === ownStyle;
    own(COVER, String(cover.position));
    if (mine) remember();
    // The next picture has the fill of this moment.
    if (emerging) refresh();
    bendLabels();
    if (!there) {
      fading = { to, spring, since: now, frame: window!.requestAnimationFrame(step) };
      return;
    }
    fading = null;
    if (!leaving) return;
    leaving = null;
    refresh();
  }

  /** The browser runs the same optical model over what it paints behind the part. No script follows. */
  function live(admission: Extract<Admission, { kind: 'live' }>) {
    pending = null;
    settle();
    if (painted?.key === admission.key) return;
    const { look, colors, key, shape, fill } = admission;
    const known = painted?.colors === colors;
    const { veil } = admission;
    if (!veil) cover = { position: 0, velocity: 0 };
    else if (!painted) cover = { position: filled ? 1 : 0, velocity: 0 };
    painted = { look, colors, key };
    bend = null;
    labels?.clear();
    layer?.remove();
    setPaintedGlass(host, null);
    setGlassFill(host, { color: rgbaCss(fill), tinted: false });
    const start = sampling.start();
    own('backdrop-filter', liveGlassFilter(document, shape));
    sampling.finish(start);
    own('background-image', 'none');
    if (veil) own(COVER, String(cover.position));
    own(
      'background-color',
      veil ? `rgb(${rgbOf(veil)} / calc(${veil[3]} * var(${COVER})))` : 'transparent'
    );
    // Nobody can say what colour is behind the part, so its shadow is that over a middle grey, or the
    // one that it had when a script could still see the backdrop.
    const small = Math.min(shape.width, shape.height) < K.turnSide;
    const even = frostedShadow(shape.scheme);
    const cast = shape.frosted
      ? even.shadow
      : ((known ? shadow : null) ?? regularShadow(shape.scheme, small ? 0.5 : [128, 128, 128]));
    const line = shape.frosted ? even.line : 0;
    shadow = cast;
    const shadows = [...RINGS];
    if (!castOutline(shape.dpr, shape, { shadow: cast, line })) {
      shadows.push(shadowCss(cast, cast.alpha.toFixed(4)));
      if (line) shadows.push(`0 0 0 1px rgb(0 0 0 / ${line})`);
    }
    own('box-shadow', shadows.join(', '));
    if (admission.hairline) own('border-color', 'transparent');
    report('materialQuality', 'self-optical');
    report('materialReason', 'rendered');
    report('materialNotes', admission.notes.join(' ') || undefined);
    report('materialBackend', 'live-filter');
    report('materialProfile', PROFILE);
    report('materialSource', admission.reason);
    report('materialSourceRevision', undefined);
    report('materialFrame', String(++paints));
    fade();
  }

  /** Draws what lies between the scene and the part into the picture that the glass reads. */
  function withFlatBoxes({ frame, place }: Extract<Admission, { kind: 'glass' }>): GlassFrame {
    if (!place.covered && !place.boxes.length) return frame;
    const { target, limit, area, boxes, covered } = place;
    const scene = covered ? null : frame.source.canvas!;
    const ratio = frame.ratio!;
    const drawn = composeFlatBackdrop(document, scene, limit, area, boxes, ratio);
    const [across, down] = [ratio / drawn.width, ratio / drawn.height];
    return {
      ...frame,
      source: { ...drawn, composed: true },
      bounds: [
        (target.left - drawn.left) * across,
        (target.top - drawn.top) * down,
        target.width * across,
        target.height * down,
      ],
    };
  }

  function show(frame: VisualFeedbackFrame, known?: Admission) {
    if (!known) style(frame.style.tokens);
    if (!current() || last !== frame) return;
    let admission = known ?? admit(frame);
    if (!current() || last !== frame) return;
    // The box of the part takes the arrow in just before its glass is drawn.
    if (admission.kind === 'glass' || admission.kind === 'live') {
      const css = window!.getComputedStyle(host);
      const holds = !!pointer.arrow && canHoldGlassLayer(host, css, admission.hairline);
      if (holds !== pointer.paints) {
        pointer.paints = holds;
        admission = admit(frame);
      }
    }
    if (admission.kind === 'live') {
      // A part on its way in passes the edge of its scene. The two pictures differ a little, so the
      // change waits until it rests. A new theme does not wait: its ink is not for the old picture.
      if (painted?.image && painted.colors === admission.colors && hold(admission.reason)) return;
      return live(admission);
    }
    if (admission.kind !== 'glass') {
      const reason = admission.reason;
      if (reason && admission.passing && hold(reason)) return;
      return admission.kind === 'ordinary' ? ordinary(reason) : fallback(admission.fill, reason!);
    }
    if (admission.labels && labels === undefined)
      labels = createLensLabels(host, (color) => resolvePaletteColor(color, {}));
    const { veil, frame: optical } = admission;
    bend = admission.labels && { ...admission.labels, radius: optical.radius, veil: !!veil };
    const refuse = (reason: string) => void (hold(reason) || fallback(admission.fill, reason));
    if (failed === admission.key) return refuse('optical-image-decode-failed');
    const resume = () => {
      if (held === null) return;
      settle();
      report('materialNotes', noted(admission));
    };
    const direct =
      canHoldGlassLayer(host, window!.getComputedStyle(host), admission.hairline) &&
      (layer = layer === undefined ? createGlassLayer(host) : layer);
    // A thin lens does not turn transparent under its fill. It bends as far as it has come out.
    emerging = !!direct && !!optical.thin && !!veil;
    const covered = painted ? cover.position : filled ? 1 : 0;
    const key = emerging ? `${admission.key} ${covered}` : admission.key;
    // New content can make a part scroll, which would take the canvas along.
    if (painted?.key === key && (direct || painted.image !== layer?.canvas)) {
      resume();
      if (pending !== painted) pending = null;
      return bendLabels();
    }
    // One picture at a time. A part that never rests would otherwise drop each one for the next.
    if (pending?.look === admission.look) return;
    let paint: GlassPaint;
    try {
      const start = sampling.start();
      const flat = withFlatBoxes(admission);
      paint = program.render(
        emerging
          ? { ...flat, out: 1 - covered, fill: [veil![0], veil![1], veil![2], veil![3] * covered] }
          : flat,
        direct ? direct.draw : undefined
      );
      sampling.finish(start);
    } catch (error) {
      pending = null;
      return refuse(error instanceof Error ? error.message : 'optical-render-failed');
    }
    resume();
    const { look, colors } = admission;
    if (direct) {
      if (!painted) cover = { position: admission.veil && filled ? 1 : 0, velocity: 0 };
      pending = null;
      painted = { look, colors, key, image: direct.canvas };
      install(admission, paint, direct.canvas);
      bendLabels();
      return fade();
    }
    const image = new window!.Image();
    image.src = paint.image!;
    const ticket = { look, colors, key, image };
    pending = ticket;
    // The browser paints a background only once it is decoded; until then the last picture stays.
    // The first one has none before it, and one of another look has the wrong colours for the label:
    // such a picture is set at once, over the colour of the glass.
    if (painted?.look !== look) {
      if (!painted) cover = { position: admission.veil && filled ? 1 : 0, velocity: 0 };
      painted = ticket;
      install(admission, paint, null);
    }
    image.decode().then(
      () => {
        if (pending !== ticket || !current() || !last) return;
        pending = null;
        const now = admit(last);
        if (now.kind === 'glass' && now.look === ticket.look) {
          // The first picture is already installed over its mean colour. Recheck
          // ownership above, then only reveal it if its presentation is unchanged.
          const reveal =
            painted === ticket &&
            now.key === ticket.key &&
            !now.veil &&
            !admission.veil &&
            now.hairline === admission.hairline &&
            same(now.notes, admission.notes);
          painted = ticket;
          if (reveal) {
            own('background-color', 'transparent');
            publish(now, paint, image);
          } else install(now, paint, image);
          remember();
          bendLabels();
          fade();
        }
        if (now.kind !== 'glass' || now.key !== ticket.key) refresh(now);
      },
      () => {
        if (pending !== ticket) return;
        pending = null;
        if (painted === ticket) painted = null;
        failed = ticket.key;
        refresh();
      }
    );
  }
  function remember() {
    ownStyle = host.getAttribute('style');
    ownTokens = host.getAttribute('data-pui-style');
  }
  /** `known` is what `admit` has just said, so that it is not asked twice. */
  function refresh(known?: Admission) {
    if (!current() || !last || melting) return;
    if (painting) {
      again = true;
      return;
    }
    painting = true;
    try {
      do {
        again = false;
        show(last, known);
        known = undefined;
      } while (again && current() && last);
    } catch (error) {
      ordinary(error instanceof Error ? error.message : 'material-frame-failed');
    } finally {
      painting = false;
      remember();
    }
  }

  /** The same glass for a body that melts out of the anchor of this part. Its picture at rest waits below. */
  function melt({ rest, area }: MorphStage): MorphPainter | null {
    refresh();
    if (!last || !painted || melting) return null;
    const { left, top, right, bottom } = {
      left: rest.x - area.x,
      top: rest.y - area.y,
      right: area.x + area.width - rest.x - rest.width,
      bottom: area.y + area.height - rest.y - rest.height,
    };
    const admission = admit(last, Math.max(left, top, right, bottom));
    if (admission.kind !== 'glass' || admission.frame.variant === 'lens') return null;
    if (admission.frame.arrow) return null;
    const still = withFlatBoxes(admission);
    const [x, y, width, height] = still.bounds;
    const [across, down] = [width / rest.width, height / rest.height];
    const element = document.createElement('canvas');
    const { zoom = 1 } = still;
    const dpr = still.dpr * zoom;
    element.width = Math.round(area.width * dpr);
    element.height = Math.round(area.height * dpr);
    const context = element.getContext('2d');
    if (!context) return null;
    const lens = createContentLens(document);
    const holder = document.createElement('div');
    element.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    holder.append(element);
    if (lens) holder.append(lens.element);
    // Before it is glass, the drop shows only the mean of what the glass would show.
    let fresh: string | null | undefined;
    const freshFill = (panel: MorphShape['panel']) => {
      const mean = meanColour(
        context,
        (panel.x + panel.width / 2 - area.x) * dpr,
        (panel.y + panel.height / 2 - area.y) * dpr,
        Math.min(panel.width, panel.height, 48) * dpr
      );
      const { share, end } = FRESH[still.scheme];
      return mean && `rgb(${rgbOf(mean.map((part) => part + (end - part) * share))})`;
    };
    melting = true;
    // The part is cut, faded and blurred on its way, so its own layer cannot carry the body.
    layer?.hide(true);
    return {
      element: holder,
      bend: (field, shape, at) =>
        lens && shape.bend > 0.5 ? lens.bend(bendAtOutline(field, shape, at)) : null,
      paint(field, { panel, fill }) {
        const { values, columns, rows, step } = field;
        if (!program.ready) return;
        try {
          const picture: GlassFrame = {
            ...still,
            width: area.width,
            height: area.height,
            dpr,
            bounds: [x - left * across, y - top * down, area.width * across, area.height * down],
            melt: {
              values,
              columns,
              rows,
              step,
              shadow,
              rest: Math.min(rest.width, rest.height),
              body: [
                panel.x + panel.width / 2 - area.x,
                panel.y + panel.height / 2 - area.y,
                panel.width,
                panel.height,
              ],
            },
          };
          const start = sampling.start();
          program.render(picture, (drawn) => {
            context.globalCompositeOperation = 'copy';
            context.drawImage(drawn, 0, 0, element.width, element.height);
            if (fill < 0.01) return;
            if (fresh === undefined) fresh = freshFill(panel);
            if (!fresh) return;
            // Only the body, because the drawing holds the shadow as well.
            const middle = { x: panel.x + panel.width / 2, y: panel.y + panel.height / 2 };
            context.beginPath();
            for (const { x, y } of meltOutline(field, middle))
              context.lineTo((x - area.x) * dpr, (y - area.y) * dpr);
            context.globalCompositeOperation = 'source-atop';
            context.globalAlpha = fill;
            context.fillStyle = fresh;
            context.fill();
            context.globalAlpha = 1;
          });
          sampling.finish(start);
        } catch {
          // The last drawing stays until the picture at rest takes over.
        }
      },
      release() {
        melting = false;
        layer?.hide(false);
        refresh();
      },
    };
  }

  const disposers: Array<() => void> = [];
  try {
    disposers.push(
      observeMaterialGeometry(
        host,
        () => refresh(),
        () => ownStyle,
        () => ownTokens,
        () => options.source.current()?.scope ?? options.source.scope ?? null
      )
    );
    disposers.push(offerMorphPaint(host, melt));
    disposers.push(watchPaintedGlass((changed) => under.includes(changed) && refresh()));
    disposers.push(options.source.subscribe(() => refresh()));
    disposers.push(options.palette.subscribe(() => refresh()));
    disposers.push(preferences.subscribe(() => refresh()));
  } catch (error) {
    retired = true;
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        // The first failure is the one to report.
      }
    }
    program.release();
    pointer.release();
    throw error;
  }
  return {
    commit(frame) {
      if (!current()) return;
      const [before] = last?.material.candidates ?? [];
      const lit = frame.material.candidates.length > 0;
      // The style can arrive just before the glass that it belongs to, or before the glass goes.
      // Nobody has seen it then.
      queueMicrotask(() => {
        if (last !== frame) return;
        if (!lit) restTokens = frame.style.tokens;
        else {
          glassTokens = frame.style.tokens;
          if (borrowed) refresh();
        }
      });
      if (!lit) see();
      if (lit) leaving = null;
      else if (painted && before?.intent === 'liquid-glass' && before.fade) leaving = before;
      last = frame;
      fade();
      refresh();
    },
    release(view) {
      if (retired || (last && view !== last.view)) return;
      retired = true;
      last = null;
      pending = null;
      settle();
      runAllSteps([...disposers, program.release, restore, pointer.release, clearReports]);
    },
  };
}
